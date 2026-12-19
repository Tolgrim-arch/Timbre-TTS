/**
 * Deterministic Versioned Project Schema Migration Pipeline (`v0` -> `v1` -> `v2`).
 *
 * - Migrates unversioned legacy `v0` VoiceForge saves (with `segments`, flat DSP params,
 *   or legacy `version: 1..6` payloads from `studioStorage.ts`) cleanly to `v2`.
 * - Migrates `v1` structured documents to `v2` (upgrading Master BS.1770 loudness, A/B DSP
 *   slots, 4-category presets snapshot, waveform edit docs, and TTS provider refs).
 * - Rejects unknown future major versions (`schemaVersion > 2`) or corrupted files with
 *   clear Spanish diagnostics.
 * - Strips any accidental Base64 audio payloads during import so project documents stay pure.
 */

import {
  AbSnapshotSlot,
  EffectChainConfig,
  FadeCurveType,
  MultitrackClip,
  MultitrackMarker,
  MultitrackProject,
  MultitrackTrack,
  WaveformEditDocument,
  WaveformMarker,
  WaveformMarkerKind,
  WaveformRegion,
  createDefaultDuckingConfig,
  createDefaultEffectChainConfig,
  createDefaultMasterChannel,
  createDefaultMultitrackProject,
  createMultitrackTrackRecord,
  sanitizeEffectChainConfig,
} from '../audio/core';
import { createDefaultMasterLoudnessConfig } from '../audio/core/dsp/loudnessNormalizer';
import { BUILT_IN_PRESETS, ScriptSegment, VocalPreset } from '../constants';
import { FACTORY_MASTERING_PRESETS } from '../presets/factoryPresets';
import {
  sanitizeMasteringConfig,
  sanitizeStudioPreset,
} from '../presets/presetSchema';
import type { StudioPreset } from '../presets/presetTypes';
import { sanitizePronunciationRule } from '../script/pronunciationDictionary';
import {
  PronunciationRule,
  ScriptBlock,
  ScriptEditorViewMode,
  createDefaultScriptBlocks,
  migrateLegacySegmentToBlock,
} from '../script/scriptTypes';
import {
  DEFAULT_STUDIO_PREFERENCES,
  sanitizeStudioPreferences,
} from './preferencesStorage';
import {
  PROJECT_SCHEMA_VERSION,
  ProjectAudioAssetRef,
  ProjectMigrationReport,
  ProjectPreferencesSnapshot,
  ProjectTtsProviderRef,
  VoiceForgeProjectDocument,
  extractTtsProviderRefs,
  generateProjectId,
} from './projectSchema';

function isRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeProviderInitOptions(
  raw: unknown,
): Record<string, Record<string, string | number>> {
  const out: Record<string, Record<string, string | number>> = {};
  if (!isRecord(raw)) return out;
  for (const [providerId, opts] of Object.entries(raw)) {
    if (!isRecord(opts)) continue;
    const clean: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(opts)) {
      if (typeof v === 'string' || typeof v === 'number') {
        clean[k] = v;
      }
    }
    out[providerId] = clean;
  }
  return out;
}

function sanitizeWaveformEditDocs(
  raw: unknown,
): Record<string, WaveformEditDocument> {
  const out: Record<string, WaveformEditDocument> = {};
  if (!isRecord(raw)) return out;

  for (const [blockId, val] of Object.entries(raw)) {
    if (!isRecord(val)) continue;
    const assetId = typeof val.assetId === 'string' ? val.assetId.trim() : '';
    if (!assetId) continue;
    const sampleRate = clampNum(val.sampleRate, 8000, 192000, 44100);
    const toFadeCurve = (v: unknown): FadeCurveType =>
      v === 'linear' || v === 'exponential' || v === 'equal_power'
        ? v
        : 'equal_power';

    const regions: WaveformRegion[] = Array.isArray(val.regions)
      ? val.regions
          .filter(isRecord)
          .map((r, idx): WaveformRegion => ({
            id: typeof r.id === 'string' && r.id.trim() ? r.id : `reg_${idx}`,
            assetId:
              typeof r.assetId === 'string' && r.assetId.trim()
                ? r.assetId
                : assetId,
            sourceStartSample: Math.max(
              0,
              Math.round(clampNum(r.sourceStartSample, 0, 1e9, 0)),
            ),
            sourceEndSample: Math.max(
              0,
              Math.round(clampNum(r.sourceEndSample, 0, 1e9, 0)),
            ),
            fadeInSec: clampNum(r.fadeInSec, 0, 600, 0),
            fadeOutSec: clampNum(r.fadeOutSec, 0, 600, 0),
            fadeInCurve: toFadeCurve(r.fadeInCurve),
            fadeOutCurve: toFadeCurve(r.fadeOutCurve),
            gainDb: clampNum(r.gainDb, -24, 24, 0),
            label: typeof r.label === 'string' ? r.label : undefined,
          }))
          .filter((r) => r.sourceEndSample > r.sourceStartSample)
      : [];

    const toMarkerKind = (v: unknown): WaveformMarkerKind =>
      v === 'note' || v === 'loop' || v === 'cue' ? v : 'cue';

    const markers: WaveformMarker[] = Array.isArray(val.markers)
      ? val.markers.filter(isRecord).map((m, idx): WaveformMarker => ({
          id: typeof m.id === 'string' && m.id.trim() ? m.id : `mrk_${idx}`,
          timeSec: Math.max(0, clampNum(m.timeSec, 0, 36000, 0)),
          label:
            typeof m.label === 'string' && m.label.trim()
              ? m.label.trim()
              : `M${idx + 1}`,
          color: typeof m.color === 'string' ? m.color : undefined,
          kind: toMarkerKind(m.kind),
        }))
      : [];

    out[blockId] = {
      assetId,
      sampleRate,
      regions,
      markers,
      version: Math.max(1, Math.round(clampNum(val.version, 1, 1e6, 1))),
    };
  }
  return out;
}

function sanitizeMultitrackProject(
  raw: unknown,
  fallbackName: string,
): MultitrackProject {
  if (!isRecord(raw)) {
    return createDefaultMultitrackProject(fallbackName);
  }

  const validTypes = new Set(['voice', 'character', 'music', 'sfx']);
  const tracks: MultitrackTrack[] = Array.isArray(raw.tracks)
    ? raw.tracks.filter(isRecord).map((t, idx) => {
        const type = validTypes.has(String(t.type))
          ? (t.type as MultitrackTrack['type'])
          : 'voice';
        const base = createMultitrackTrackRecord(
          type,
          typeof t.name === 'string' && t.name.trim()
            ? t.name
            : `Pista ${idx + 1}`,
          typeof t.color === 'string' ? t.color : undefined,
        );
        return {
          ...base,
          id: typeof t.id === 'string' && t.id.trim() ? t.id : base.id,
          volumeDb: clampNum(t.volumeDb, -60, 12, base.volumeDb),
          pan: clampNum(t.pan, -1, 1, 0),
          muted: Boolean(t.muted),
          solo: Boolean(t.solo),
          effectChain: t.effectChain
            ? sanitizeEffectChainConfig(t.effectChain)
            : createDefaultEffectChainConfig(),
          bypassEffects: Boolean(t.bypassEffects),
          automation: Array.isArray(t.automation)
            ? t.automation
                .filter(isRecord)
                .map((pt, pIdx) => ({
                  id:
                    typeof pt.id === 'string' && pt.id.trim()
                      ? pt.id
                      : `aut_${idx}_${pIdx}`,
                  timeSec: Math.max(0, clampNum(pt.timeSec, 0, 36000, 0)),
                  gainDb: clampNum(pt.gainDb, -24, 12, 0),
                }))
                .sort((a, b) => a.timeSec - b.timeSec)
            : [],
          automationEnabled:
            typeof t.automationEnabled === 'boolean'
              ? t.automationEnabled
              : true,
          showAutomationLane: Boolean(t.showAutomationLane),
          duckingEnabled:
            typeof t.duckingEnabled === 'boolean'
              ? t.duckingEnabled
              : type === 'music',
          heightPx: clampNum(t.heightPx, 52, 180, 84),
          collapsed: Boolean(t.collapsed),
        };
      })
    : createDefaultMultitrackProject(fallbackName).tracks;

  const finalTracks =
    tracks.length > 0
      ? tracks
      : createDefaultMultitrackProject(fallbackName).tracks;
  const trackIds = new Set(finalTracks.map((t) => t.id));
  const firstTrackId = finalTracks[0].id;

  const clips: MultitrackClip[] = Array.isArray(raw.clips)
    ? raw.clips
        .filter(isRecord)
        .filter((c) => typeof c.assetId === 'string' && c.assetId.trim().length > 0)
        .map((c, idx) => {
          const srcStart = Math.max(0, clampNum(c.sourceStartSec, 0, 36000, 0));
          const srcEnd = Math.max(
            srcStart + 0.04,
            clampNum(c.sourceEndSec, srcStart + 0.04, 36000, srcStart + 1),
          );
          return {
            id: typeof c.id === 'string' && c.id.trim() ? c.id : `clp_${idx}`,
            trackId:
              typeof c.trackId === 'string' && trackIds.has(c.trackId)
                ? c.trackId
                : firstTrackId,
            assetId: String(c.assetId).trim(),
            name:
              typeof c.name === 'string' && c.name.trim()
                ? c.name.trim()
                : `Clip ${idx + 1}`,
            sourceOrigin:
              c.sourceOrigin === 'generated' ? 'generated' : 'imported',
            scriptBlockId:
              typeof c.scriptBlockId === 'string' ? c.scriptBlockId : null,
            startTimeSec: Math.max(0, clampNum(c.startTimeSec, 0, 36000, 0)),
            sourceStartSec: srcStart,
            sourceEndSec: srcEnd,
            gainDb: clampNum(c.gainDb, -24, 24, 0),
            fadeInSec: clampNum(c.fadeInSec, 0, 60, 0.01),
            fadeOutSec: clampNum(c.fadeOutSec, 0, 60, 0.01),
            fadeInCurve:
              c.fadeInCurve === 'linear' ||
              c.fadeInCurve === 'exponential' ||
              c.fadeInCurve === 'equal_power'
                ? c.fadeInCurve
                : 'equal_power',
            fadeOutCurve:
              c.fadeOutCurve === 'linear' ||
              c.fadeOutCurve === 'exponential' ||
              c.fadeOutCurve === 'equal_power'
                ? c.fadeOutCurve
                : 'equal_power',
            effectChain: c.effectChain
              ? sanitizeEffectChainConfig(c.effectChain)
              : createDefaultEffectChainConfig(),
            bypassEffects: Boolean(c.bypassEffects),
          };
        })
    : [];

  const markers: MultitrackMarker[] = Array.isArray(raw.markers)
    ? raw.markers
        .filter(isRecord)
        .map((m, idx) => ({
          id: typeof m.id === 'string' && m.id.trim() ? m.id : `mt_m_${idx}`,
          timeSec: Math.max(0, clampNum(m.timeSec, 0, 36000, 0)),
          label:
            typeof m.label === 'string' && m.label.trim()
              ? m.label.trim()
              : `M${idx + 1}`,
          color: typeof m.color === 'string' ? m.color : '#C9A25B',
        }))
        .sort((a, b) => a.timeSec - b.timeSec)
    : [];

  const defaultDuck = createDefaultDuckingConfig();
  const rawDuck = isRecord(raw.ducking) ? raw.ducking : {};
  const srcTypes = Array.isArray(rawDuck.sourceTrackTypes)
    ? rawDuck.sourceTrackTypes.filter(
        (x): x is 'voice' | 'character' => x === 'voice' || x === 'character',
      )
    : [];

  const defaultMaster = createDefaultMasterChannel();
  const rawMaster = isRecord(raw.master) ? raw.master : {};
  const defaultLoud = createDefaultMasterLoudnessConfig();
  const rawLoud = isRecord(rawMaster.loudness) ? rawMaster.loudness : {};

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `mt_${Date.now()}`,
    name:
      typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : fallbackName,
    tracks: finalTracks,
    clips,
    markers,
    ducking: {
      enabled:
        typeof rawDuck.enabled === 'boolean'
          ? rawDuck.enabled
          : defaultDuck.enabled,
      thresholdDb: clampNum(rawDuck.thresholdDb, -65, -12, defaultDuck.thresholdDb),
      duckingDb: clampNum(rawDuck.duckingDb, -30, -1, defaultDuck.duckingDb),
      attackMs: clampNum(rawDuck.attackMs, 10, 400, defaultDuck.attackMs),
      holdMs: clampNum(rawDuck.holdMs, 30, 1200, defaultDuck.holdMs),
      releaseMs: clampNum(rawDuck.releaseMs, 50, 2000, defaultDuck.releaseMs),
      minSpeechMs: clampNum(rawDuck.minSpeechMs, 20, 500, defaultDuck.minSpeechMs),
      sourceTrackTypes:
        srcTypes.length > 0 ? srcTypes : defaultDuck.sourceTrackTypes,
    },
    master: {
      volumeDb: clampNum(rawMaster.volumeDb, -60, 12, defaultMaster.volumeDb),
      muted: Boolean(rawMaster.muted),
      effectChain: rawMaster.effectChain
        ? sanitizeEffectChainConfig(rawMaster.effectChain)
        : createDefaultEffectChainConfig(),
      bypassEffects: Boolean(rawMaster.bypassEffects),
      loudness: {
        normalizationEnabled:
          typeof rawLoud.normalizationEnabled === 'boolean'
            ? rawLoud.normalizationEnabled
            : defaultLoud.normalizationEnabled,
        targetLufs: clampNum(rawLoud.targetLufs, -30, -6, defaultLoud.targetLufs),
        computedGainDb: clampNum(
          rawLoud.computedGainDb,
          -24,
          24,
          defaultLoud.computedGainDb,
        ),
        measuredPreLufs:
          typeof rawLoud.measuredPreLufs === 'number' &&
          Number.isFinite(rawLoud.measuredPreLufs)
            ? rawLoud.measuredPreLufs
            : null,
        measuredPostLufs:
          typeof rawLoud.measuredPostLufs === 'number' &&
          Number.isFinite(rawLoud.measuredPostLufs)
            ? rawLoud.measuredPostLufs
            : null,
        measuredTruePeakDbtp:
          typeof rawLoud.measuredTruePeakDbtp === 'number' &&
          Number.isFinite(rawLoud.measuredTruePeakDbtp)
            ? rawLoud.measuredTruePeakDbtp
            : null,
        peakLimiterEnabled:
          typeof rawLoud.peakLimiterEnabled === 'boolean'
            ? rawLoud.peakLimiterEnabled
            : defaultLoud.peakLimiterEnabled,
        peakCeilingDb: clampNum(
          rawLoud.peakCeilingDb,
          -6,
          -0.1,
          defaultLoud.peakCeilingDb,
        ),
        limiterReleaseMs: clampNum(
          rawLoud.limiterReleaseMs,
          10,
          300,
          defaultLoud.limiterReleaseMs,
        ),
      },
    },
    version: Math.max(1, Math.round(clampNum(raw.version, 1, 1e6, 1))),
  };
}

function sanitizeAudioAssetRefs(
  raw: unknown,
  warnings: string[],
): ProjectAudioAssetRef[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectAudioAssetRef[] = [];
  const seen = new Set<string>();
  const now = Date.now();

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const assetId = typeof item.assetId === 'string' ? item.assetId.trim() : '';
    if (!assetId || seen.has(assetId)) continue;

    // Strip any accidental Base64 fields if a legacy/external JSON attempted to embed one
    if (
      typeof item.base64 === 'string' ||
      typeof item.dataUrl === 'string' ||
      typeof item.audioBase64 === 'string'
    ) {
      warnings.push(
        `Se descartó una carga Base64 embebida en el recurso «${assetId}» para mantener almacenamiento binario limpio.`,
      );
    }

    seen.add(assetId);
    out.push({
      assetId,
      name:
        typeof item.name === 'string' && item.name.trim()
          ? item.name.trim()
          : assetId,
      origin: item.origin === 'generated' ? 'generated' : 'imported',
      sampleRate: Math.round(clampNum(item.sampleRate, 8000, 192000, 44100)),
      numberOfChannels: Math.round(clampNum(item.numberOfChannels, 1, 8, 1)),
      length: Math.max(0, Math.round(clampNum(item.length, 0, 1e9, 0))),
      durationSec: Math.max(0, clampNum(item.durationSec, 0, 86400, 0)),
      byteLength: Math.max(0, Math.round(clampNum(item.byteLength, 0, 2e9, 0))),
      mimeType:
        typeof item.mimeType === 'string' && item.mimeType.trim()
          ? item.mimeType.trim()
          : 'audio/wav',
      sourceFileName:
        typeof item.sourceFileName === 'string' ? item.sourceFileName : undefined,
      formatLabel:
        typeof item.formatLabel === 'string' ? item.formatLabel : undefined,
      originalChannels:
        typeof item.originalChannels === 'number'
          ? Math.round(item.originalChannels)
          : undefined,
      fileSizeBytes:
        typeof item.fileSizeBytes === 'number'
          ? Math.round(item.fileSizeBytes)
          : undefined,
      providerId:
        typeof item.providerId === 'string' ? item.providerId : undefined,
      providerName:
        typeof item.providerName === 'string' ? item.providerName : undefined,
      modelId: typeof item.modelId === 'string' ? item.modelId : undefined,
      voiceId: typeof item.voiceId === 'string' ? item.voiceId : undefined,
      voiceName: typeof item.voiceName === 'string' ? item.voiceName : undefined,
      backendLabel:
        typeof item.backendLabel === 'string' ? item.backendLabel : undefined,
      isNeuralTts:
        typeof item.isNeuralTts === 'boolean' ? item.isNeuralTts : undefined,
      createdAt:
        typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
          ? item.createdAt
          : now,
      updatedAt:
        typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
          ? item.updatedAt
          : now,
    });
  }
  return out;
}

function sanitizeAbSlots(
  raw: unknown,
): Record<string, { A: EffectChainConfig; B: EffectChainConfig }> {
  const out: Record<string, { A: EffectChainConfig; B: EffectChainConfig }> = {};
  if (!isRecord(raw)) return out;
  for (const [blockId, pair] of Object.entries(raw)) {
    if (!isRecord(pair)) continue;
    out[blockId] = {
      A: pair.A
        ? sanitizeEffectChainConfig(pair.A)
        : createDefaultEffectChainConfig(),
      B: pair.B
        ? sanitizeEffectChainConfig(pair.B)
        : createDefaultEffectChainConfig(),
    };
  }
  return out;
}

function sanitizePreferencesSnapshot(raw: unknown): ProjectPreferencesSnapshot {
  const rec = isRecord(raw) ? raw : {};
  const base = sanitizeStudioPreferences(rec as Partial<typeof DEFAULT_STUDIO_PREFERENCES>);
  const rawSr = rec.exportSampleRate;
  const exportSampleRate: 24000 | 44100 | 48000 =
    rawSr === 24000 || rawSr === 44100 || rawSr === 48000 ? rawSr : 44100;
  return {
    ...base,
    exportSampleRate,
    exportNormalize:
      typeof rec.exportNormalize === 'boolean' ? rec.exportNormalize : true,
    exportIncludeRms:
      typeof rec.exportIncludeRms === 'boolean' ? rec.exportIncludeRms : true,
    scriptFontSize: rec.scriptFontSize === 'base' ? 'base' : 'sm',
  };
}

function sanitizeCustomPresets(raw: unknown): StudioPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: StudioPreset[] = [];
  for (const item of raw) {
    const res = sanitizeStudioPreset(item);
    if (res.preset) {
      out.push({ ...res.preset, isFactory: false });
    }
  }
  return out;
}

function sanitizeProviderRefs(raw: unknown): ProjectTtsProviderRef[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectTtsProviderRef[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const providerId =
      typeof item.providerId === 'string' ? item.providerId.trim() : '';
    if (!providerId) continue;
    out.push({
      providerId,
      providerName:
        typeof item.providerName === 'string' && item.providerName.trim()
          ? item.providerName.trim()
          : providerId,
      modelId: typeof item.modelId === 'string' ? item.modelId : null,
      voiceIds: Array.isArray(item.voiceIds)
        ? item.voiceIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : [],
      languages: Array.isArray(item.languages)
        ? item.languages.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
        : [],
      wasNeural: Boolean(item.wasNeural),
    });
  }
  return out;
}

function preserveBlockAudioRef(
  migrated: ScriptBlock,
  raw: Record<string, unknown>,
): ScriptBlock {
  const assetId =
    typeof raw.audioAssetId === 'string' && raw.audioAssetId.trim()
      ? raw.audioAssetId.trim()
      : null;
  if (!assetId) return migrated;
  const origin: 'imported' | 'generated' =
    raw.audioOrigin === 'imported' ? 'imported' : 'generated';
  return {
    ...migrated,
    audioAssetId: assetId,
    audioOrigin: origin,
    sourceFileName:
      typeof raw.sourceFileName === 'string' ? raw.sourceFileName : null,
    generationState: origin,
    realDurationSec:
      typeof raw.realDurationSec === 'number' &&
      Number.isFinite(raw.realDurationSec) &&
      raw.realDurationSec > 0
        ? raw.realDurationSec
        : null,
    neuralSnapshotSignature:
      typeof raw.neuralSnapshotSignature === 'string'
        ? raw.neuralSnapshotSignature
        : null,
  };
}

/**
 * Migrates any supported VoiceForge project format (`v0` legacy unversioned / `studioStorage`,
 * `v1`, or `v2`) deterministically to `PROJECT_SCHEMA_VERSION = 2`.
 */
export function migrateProjectDocument(input: unknown): ProjectMigrationReport {
  if (!isRecord(input)) {
    throw new Error(
      'Archivo de proyecto inválido o dañado: se esperaba un objeto JSON estructurado.',
    );
  }

  const warnings: string[] = [];

  // Detect schemaVersion vs legacy unversioned `version`
  const hasSchemaVersion = typeof input.schemaVersion === 'number';
  const rawSchemaVersion = hasSchemaVersion ? Number(input.schemaVersion) : 0;

  if (hasSchemaVersion && !Number.isInteger(rawSchemaVersion)) {
    throw new Error(
      'Versión de esquema inválida en el archivo de proyecto.',
    );
  }

  if (rawSchemaVersion > PROJECT_SCHEMA_VERSION) {
    throw new Error(
      `Este proyecto utiliza el esquema v${rawSchemaVersion}, superior a la versión soportada (v${PROJECT_SCHEMA_VERSION}). Actualiza VoiceForge Studio para abrirlo.`,
    );
  }

  const now = Date.now();

  // --- STEP 1: Migrate legacy v0 (flat `segments` / `studioStorage` / old JSON) -> v1 shape ---
  let working: Record<string, unknown> = input;
  let migratedFromVersion = rawSchemaVersion;

  if (rawSchemaVersion === 0) {
    migratedFromVersion = 0;
    const rawSegments = Array.isArray(input.segments)
      ? input.segments
      : isRecord(input.script) && Array.isArray(input.script.blocks)
        ? input.script.blocks
        : null;

    if (!rawSegments || rawSegments.length === 0) {
      throw new Error(
        'El archivo no contiene bloques de guion ni estructura reconocible de proyecto VoiceForge.',
      );
    }

    const legacyPresets: VocalPreset[] = Array.isArray(input.presets)
      ? (input.presets as VocalPreset[])
      : BUILT_IN_PRESETS;

    const blocks: ScriptBlock[] = rawSegments
      .filter(isRecord)
      .map((seg) =>
        preserveBlockAudioRef(
          migrateLegacySegmentToBlock(
            seg as Partial<ScriptBlock> & Partial<ScriptSegment>,
            legacyPresets.length > 0 ? legacyPresets : BUILT_IN_PRESETS,
          ),
          seg,
        ),
      );

    if (blocks.length === 0) {
      throw new Error(
        'No se pudieron recuperar bloques válidos del archivo heredado.',
      );
    }

    const rawPron = Array.isArray(input.pronunciationRules)
      ? input.pronunciationRules
      : [];
    const pronunciationDictionary: PronunciationRule[] = rawPron
      .filter(isRecord)
      .map((r) => sanitizePronunciationRule(r as Partial<PronunciationRule>))
      .filter((r): r is PronunciationRule => r !== null);

    const projectName =
      typeof input.projectName === 'string' && input.projectName.trim()
        ? input.projectName.trim()
        : typeof input.name === 'string' && input.name.trim()
          ? input.name.trim()
          : 'Proyecto Migrado';

    const savedAt =
      typeof input.savedAt === 'number' && Number.isFinite(input.savedAt)
        ? input.savedAt
        : now;

    warnings.push(
      'Proyecto heredado (v0) migrado automáticamente al esquema estructurado v2.',
    );

    working = {
      schemaVersion: 1,
      id:
        typeof input.id === 'string' && input.id.trim()
          ? input.id.trim()
          : generateProjectId(),
      name: projectName,
      description:
        typeof input.description === 'string'
          ? input.description
          : 'Migrado desde formato anterior de VoiceForge Studio.',
      createdAt: savedAt,
      updatedAt: savedAt,
      lastOpenedAt: now,
      script: {
        blocks,
        activeBlockId: blocks[0].id,
        viewMode:
          input.scriptEditorMode === 'continuous' ? 'continuous' : 'blocks',
        pronunciationDictionary,
      },
      audioAssets: Array.isArray(input.audioAssets) ? input.audioAssets : [],
      waveformEditDocs: isRecord(input.waveformEditDocs)
        ? input.waveformEditDocs
        : {},
      multitrack: isRecord(input.multitrack)
        ? input.multitrack
        : createDefaultMultitrackProject(projectName),
      effects: isRecord(input.effects) ? input.effects : {},
      presets: isRecord(input.presets) ? input.presets : {},
      preferences: isRecord(input.preferences) ? input.preferences : {},
      ttsProviderRefs: Array.isArray(input.ttsProviderRefs)
        ? input.ttsProviderRefs
        : [],
      activeProviderId:
        typeof input.activeProviderId === 'string' &&
        input.activeProviderId.trim()
          ? input.activeProviderId.trim()
          : 'web_speech',
      providerInitOptions: sanitizeProviderInitOptions(
        input.providerInitOptions,
      ),
    };
  }

  // --- STEP 2: Migrate v1 -> v2 (and sanitize v2 strictly) ---
  if (migratedFromVersion === 1) {
    warnings.push(
      'Proyecto v1 actualizado automáticamente al esquema v2 (Canal Master BS.1770, ranuras A/B y referencias TTS).',
    );
  }

  const name =
    typeof working.name === 'string' && working.name.trim()
      ? working.name.trim().slice(0, 120)
      : 'Proyecto VoiceForge';
  const id =
    typeof working.id === 'string' && working.id.trim()
      ? working.id.trim()
      : generateProjectId();
  const description =
    typeof working.description === 'string'
      ? working.description.slice(0, 600)
      : '';
  const createdAt =
    typeof working.createdAt === 'number' && Number.isFinite(working.createdAt)
      ? working.createdAt
      : now;
  const updatedAt =
    typeof working.updatedAt === 'number' && Number.isFinite(working.updatedAt)
      ? working.updatedAt
      : createdAt;
  const lastOpenedAt =
    typeof working.lastOpenedAt === 'number' &&
    Number.isFinite(working.lastOpenedAt)
      ? working.lastOpenedAt
      : updatedAt;

  // Script section
  const rawScript = isRecord(working.script) ? working.script : {};
  const rawBlocks = Array.isArray(rawScript.blocks) ? rawScript.blocks : [];
  const blocks: ScriptBlock[] =
    rawBlocks.length > 0
      ? rawBlocks
          .filter(isRecord)
          .map((blk) =>
            preserveBlockAudioRef(
              migrateLegacySegmentToBlock(
                blk as Partial<ScriptBlock> & Partial<ScriptSegment>,
                BUILT_IN_PRESETS,
              ),
              blk,
            ),
          )
      : createDefaultScriptBlocks(BUILT_IN_PRESETS);

  const activeBlockId =
    typeof rawScript.activeBlockId === 'string' &&
    blocks.some((b) => b.id === rawScript.activeBlockId)
      ? rawScript.activeBlockId
      : blocks[0].id;
  const viewMode: ScriptEditorViewMode =
    rawScript.viewMode === 'continuous' ? 'continuous' : 'blocks';
  const pronunciationDictionary: PronunciationRule[] = Array.isArray(
    rawScript.pronunciationDictionary,
  )
    ? rawScript.pronunciationDictionary
        .filter(isRecord)
        .map((r) => sanitizePronunciationRule(r as Partial<PronunciationRule>))
        .filter((r): r is PronunciationRule => r !== null)
    : [];

  // Audio references, waveform docs & multitrack
  const audioAssets = sanitizeAudioAssetRefs(working.audioAssets, warnings);
  const waveformEditDocs = sanitizeWaveformEditDocs(working.waveformEditDocs);
  const multitrack = sanitizeMultitrackProject(working.multitrack, name);

  // Effects A/B slots section
  const rawEffects = isRecord(working.effects) ? working.effects : {};
  const activeSlot: AbSnapshotSlot = rawEffects.activeSlot === 'B' ? 'B' : 'A';
  const effects = {
    activeSlot,
    globalBypass: Boolean(rawEffects.globalBypass),
    abSlotsByBlock: sanitizeAbSlots(rawEffects.abSlotsByBlock),
    assistLimiterOn: Boolean(rawEffects.assistLimiterOn),
  };

  // Presets snapshot section
  const rawPresets = isRecord(working.presets) ? working.presets : {};
  const defaultMasterPreset = FACTORY_MASTERING_PRESETS[0];
  const presets = {
    customPresets: sanitizeCustomPresets(rawPresets.customPresets),
    activeMasteringPresetId:
      typeof rawPresets.activeMasteringPresetId === 'string' &&
      rawPresets.activeMasteringPresetId.trim()
        ? rawPresets.activeMasteringPresetId.trim()
        : defaultMasterPreset.id,
    activeMasteringConfig: sanitizeMasteringConfig(
      rawPresets.activeMasteringConfig,
    ),
  };

  // Preferences snapshot
  const preferences = sanitizePreferencesSnapshot(working.preferences);

  // TTS Provider references (combining explicit refs + derived refs from blocks & assets)
  const explicitRefs = sanitizeProviderRefs(working.ttsProviderRefs);
  const ttsProviderRefs = extractTtsProviderRefs({
    blocks,
    audioAssets,
    existingRefs: explicitRefs,
  });

  const document: VoiceForgeProjectDocument = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id,
    name,
    description,
    createdAt,
    updatedAt,
    lastOpenedAt,
    script: {
      blocks,
      activeBlockId,
      viewMode,
      pronunciationDictionary,
    },
    audioAssets,
    waveformEditDocs,
    multitrack,
    effects,
    presets,
    preferences,
    ttsProviderRefs,
    activeProviderId:
      typeof working.activeProviderId === 'string' &&
      working.activeProviderId.trim()
        ? working.activeProviderId.trim()
        : 'web_speech',
    providerInitOptions: sanitizeProviderInitOptions(
      working.providerInitOptions,
    ),
  };

  return {
    document,
    migratedFromVersion,
    warnings,
  };
}
