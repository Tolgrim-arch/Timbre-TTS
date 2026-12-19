import type { AudioAsset } from '../AudioAsset';
import {
  MasterLoudnessConfig,
  createDefaultMasterLoudnessConfig,
} from '../dsp/loudnessNormalizer';
import {
  cloneEffectChainConfig,
  createDefaultEffectChainConfig,
} from '../effects/effectRegistry';
import type { EffectChainConfig } from '../effects/effectTypes';
import { clampNum } from '../types';
import {
  CrossfadeCurveType,
  MultitrackClip,
  MultitrackCrossfade,
  MultitrackMarker,
  MultitrackMasterChannel,
  MultitrackProject,
  MultitrackTrack,
  SnapResult,
  TRACK_COLOR_PALETTE,
  TRACK_TYPE_META,
  TrackColorSwatch,
  TrackType,
  VoiceDuckingConfig,
  VolumeAutomationPoint,
} from './multitrackTypes';

const MIN_CLIP_DURATION_SEC = 0.04;
const MIN_CROSSFADE_SEC = 0.015;

let mtIdSeq = 0;

function makeMtId(prefix: 'trk' | 'clp' | 'aut' | 'mrk' | 'prj'): string {
  mtIdSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${mtIdSeq.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

export function createDefaultDuckingConfig(): VoiceDuckingConfig {
  return {
    enabled: true,
    thresholdDb: -42,
    duckingDb: -10,
    attackMs: 60,
    holdMs: 220,
    releaseMs: 450,
    minSpeechMs: 80,
    sourceTrackTypes: ['voice', 'character'],
  };
}

/**
 * Returns true if the chain has at least one enabled implemented module and is not bypassed.
 */
export function hasActiveEffectModules(
  chain: EffectChainConfig,
  bypassEffects: boolean,
): boolean {
  if (bypassEffects) return false;
  return chain.modules.some(
    (m) => m.enabled && m.availability === 'implemented',
  );
}

export function countActiveEffectModules(
  chain: EffectChainConfig,
  bypassEffects: boolean,
): number {
  if (bypassEffects) return 0;
  let count = 0;
  for (const m of chain.modules) {
    if (m.enabled && m.availability === 'implemented') count += 1;
  }
  return count;
}

export function resolveTrackColorSwatch(
  colorHex: string | undefined,
  fallbackType: TrackType,
): TrackColorSwatch {
  if (colorHex) {
    const normalized = colorHex.trim().toLowerCase();
    const matched = TRACK_COLOR_PALETTE.find(
      (s) => s.hex.toLowerCase() === normalized,
    );
    if (matched) return matched;
  }
  const typeMeta = TRACK_TYPE_META[fallbackType];
  const fromType = TRACK_COLOR_PALETTE.find(
    (s) => s.hex.toLowerCase() === typeMeta.accent.toLowerCase(),
  );
  if (fromType) return fromType;
  return {
    id: fallbackType,
    label: typeMeta.label,
    hex: colorHex || typeMeta.accent,
    light: typeMeta.light,
    tint: typeMeta.tint,
    border: typeMeta.border,
  };
}

export function createDefaultMasterChannel(): MultitrackMasterChannel {
  return {
    volumeDb: 0,
    muted: false,
    effectChain: createDefaultEffectChainConfig(),
    bypassEffects: false,
    loudness: createDefaultMasterLoudnessConfig(),
  };
}

export function createMultitrackTrackRecord(
  type: TrackType,
  name?: string,
  color?: string,
): MultitrackTrack {
  return {
    id: makeMtId('trk'),
    name: name?.trim() || TRACK_TYPE_META[type].label,
    type,
    color: color || TRACK_TYPE_META[type].accent,
    volumeDb: type === 'music' ? -4 : 0,
    pan: 0,
    muted: false,
    solo: false,
    effectChain: createDefaultEffectChainConfig(),
    bypassEffects: false,
    automation: [],
    automationEnabled: true,
    showAutomationLane: false,
    duckingEnabled: type === 'music',
    heightPx: 84,
    collapsed: false,
  };
}

export function createDefaultMultitrackProject(
  name = 'Escena Multipista',
): MultitrackProject {
  return {
    id: makeMtId('prj'),
    name,
    tracks: [
      createMultitrackTrackRecord('voice', 'Voz / Narración'),
      createMultitrackTrackRecord('character', 'Personaje 1'),
      createMultitrackTrackRecord('music', 'Música de fondo'),
      createMultitrackTrackRecord('sfx', 'Efectos SFX'),
    ],
    clips: [],
    markers: [],
    ducking: createDefaultDuckingConfig(),
    master: createDefaultMasterChannel(),
    version: 1,
  };
}

/**
 * Lightweight metadata deep-clone for Undo/Redo history (ZERO PCM buffers copied).
 */
export function cloneMultitrackProject(
  project: MultitrackProject,
): MultitrackProject {
  return {
    id: project.id,
    name: project.name,
    version: project.version,
    ducking: {
      ...project.ducking,
      sourceTrackTypes: [...project.ducking.sourceTrackTypes],
    },
    master: {
      ...project.master,
      effectChain: cloneEffectChainConfig(project.master.effectChain),
      loudness: { ...project.master.loudness },
    },
    tracks: project.tracks.map((t) => ({
      ...t,
      effectChain: cloneEffectChainConfig(t.effectChain),
      automation: t.automation.map((pt) => ({ ...pt })),
    })),
    clips: project.clips.map((c) => ({
      ...c,
      effectChain: cloneEffectChainConfig(c.effectChain),
    })),
    markers: project.markers.map((m) => ({ ...m })),
  };
}

export function updateMasterChannel(
  project: MultitrackProject,
  patch: Partial<
    Omit<MultitrackMasterChannel, 'effectChain' | 'loudness'> & {
      effectChain?: EffectChainConfig;
      loudness?: MasterLoudnessConfig;
    }
  >,
): MultitrackProject {
  return {
    ...project,
    master: {
      ...project.master,
      ...patch,
      volumeDb:
        patch.volumeDb !== undefined
          ? clampNum(patch.volumeDb, -60, 12)
          : project.master.volumeDb,
      effectChain: patch.effectChain
        ? cloneEffectChainConfig(patch.effectChain)
        : project.master.effectChain,
      loudness: patch.loudness
        ? { ...patch.loudness }
        : project.master.loudness,
    },
    version: project.version + 1,
  };
}

export function updateMasterLoudness(
  project: MultitrackProject,
  patch: Partial<MasterLoudnessConfig>,
): MultitrackProject {
  const cur = project.master.loudness;
  return {
    ...project,
    master: {
      ...project.master,
      loudness: {
        ...cur,
        ...patch,
        targetLufs: clampNum(patch.targetLufs ?? cur.targetLufs, -30, -6),
        computedGainDb: clampNum(
          patch.computedGainDb ?? cur.computedGainDb,
          -24,
          24,
        ),
        peakCeilingDb: clampNum(
          patch.peakCeilingDb ?? cur.peakCeilingDb,
          -6.0,
          -0.1,
        ),
        limiterReleaseMs: clampNum(
          patch.limiterReleaseMs ?? cur.limiterReleaseMs,
          10,
          300,
        ),
      },
    },
    version: project.version + 1,
  };
}

export function getClipDurationSec(clip: MultitrackClip): number {
  return Math.max(0, clip.sourceEndSec - clip.sourceStartSec);
}

export function getClipEndSec(clip: MultitrackClip): number {
  return clip.startTimeSec + getClipDurationSec(clip);
}

export function getProjectDurationSec(
  project: MultitrackProject,
  minDurationSec = 12,
): number {
  let maxSec = minDurationSec;
  for (const clip of project.clips) {
    const end = getClipEndSec(clip);
    if (end > maxSec) maxSec = end;
  }
  for (const m of project.markers) {
    if (m.timeSec + 1 > maxSec) maxSec = m.timeSec + 1;
  }
  return maxSec;
}

export function getProjectContentEndSec(project: MultitrackProject): number {
  let maxSec = 0;
  for (const clip of project.clips) {
    const end = getClipEndSec(clip);
    if (end > maxSec) maxSec = end;
  }
  return maxSec;
}

/**
 * Standard DAW Mute/Solo audibility rule:
 * - If ANY track has `solo === true`, only tracks with `solo && !muted` are audible.
 * - Otherwise, every track with `!muted` is audible.
 */
export function isTrackAudible(
  track: MultitrackTrack,
  allTracks: readonly MultitrackTrack[],
): boolean {
  if (track.muted) return false;
  const anySolo = allTracks.some((t) => t.solo);
  if (anySolo) return track.solo;
  return true;
}

function clampClipFades(clip: MultitrackClip): MultitrackClip {
  const dur = getClipDurationSec(clip);
  let fadeIn = clampNum(clip.fadeInSec, 0, dur);
  let fadeOut = clampNum(clip.fadeOutSec, 0, dur);
  if (fadeIn + fadeOut > dur && dur > 0) {
    const scale = dur / (fadeIn + fadeOut);
    fadeIn *= scale;
    fadeOut *= scale;
  }
  return {
    ...clip,
    fadeInSec: fadeIn,
    fadeOutSec: fadeOut,
    gainDb: clampNum(clip.gainDb, -24, 24),
  };
}

/**
 * Automatically detects overlapping clip pairs on the same track and computes
 * smooth complementary crossfade windows without mutating source PCM.
 */
export function computeTrackCrossfades(
  clips: readonly MultitrackClip[],
  trackId: string,
  curve: CrossfadeCurveType = 'equal_power',
): MultitrackCrossfade[] {
  const trackClips = clips
    .filter((c) => c.trackId === trackId)
    .sort((a, b) => a.startTimeSec - b.startTimeSec);

  const crossfades: MultitrackCrossfade[] = [];
  for (let i = 0; i < trackClips.length - 1; i++) {
    const first = trackClips[i];
    const firstEnd = getClipEndSec(first);
    for (let j = i + 1; j < trackClips.length; j++) {
      const second = trackClips[j];
      if (second.startTimeSec >= firstEnd - MIN_CROSSFADE_SEC) break;
      const overlapStartSec = Math.max(first.startTimeSec, second.startTimeSec);
      const overlapEndSec = Math.min(firstEnd, getClipEndSec(second));
      const durationSec = overlapEndSec - overlapStartSec;
      if (durationSec >= MIN_CROSSFADE_SEC) {
        crossfades.push({
          id: `xf_${first.id}_${second.id}`,
          trackId,
          outClipId: first.id,
          inClipId: second.id,
          overlapStartSec,
          overlapEndSec,
          durationSec,
          curve,
        });
      }
    }
  }
  return crossfades;
}

// ============================================================================
// TRACK OPERATIONS
// ============================================================================

export function createTrack(
  project: MultitrackProject,
  type: TrackType,
  name?: string,
): { project: MultitrackProject; track: MultitrackTrack } {
  const sameTypeCount = project.tracks.filter((t) => t.type === type).length;
  const baseLabel = TRACK_TYPE_META[type].label;
  const resolvedName =
    name?.trim() ||
    (sameTypeCount === 0 ? baseLabel : `${baseLabel} ${sameTypeCount + 1}`);
  const track = createMultitrackTrackRecord(type, resolvedName);
  return {
    project: {
      ...project,
      tracks: [...project.tracks, track],
      version: project.version + 1,
    },
    track,
  };
}

export function removeTrack(
  project: MultitrackProject,
  trackId: string,
): MultitrackProject {
  if (project.tracks.length <= 1) return project;
  const nextTracks = project.tracks.filter((t) => t.id !== trackId);
  if (nextTracks.length === project.tracks.length) return project;
  return {
    ...project,
    tracks: nextTracks,
    clips: project.clips.filter((c) => c.trackId !== trackId),
    version: project.version + 1,
  };
}

export function updateTrack(
  project: MultitrackProject,
  trackId: string,
  patch: Partial<
    Omit<MultitrackTrack, 'id' | 'effectChain' | 'automation'> & {
      effectChain?: EffectChainConfig;
      automation?: VolumeAutomationPoint[];
    }
  >,
): MultitrackProject {
  let changed = false;
  const nextTracks = project.tracks.map((t) => {
    if (t.id !== trackId) return t;
    changed = true;
    return {
      ...t,
      ...patch,
      name:
        patch.name !== undefined ? patch.name.trim() || t.name : t.name,
      volumeDb:
        patch.volumeDb !== undefined
          ? clampNum(patch.volumeDb, -60, 12)
          : t.volumeDb,
      pan: patch.pan !== undefined ? clampNum(patch.pan, -1, 1) : t.pan,
      heightPx:
        patch.heightPx !== undefined
          ? clampNum(patch.heightPx, 52, 180)
          : t.heightPx,
      effectChain: patch.effectChain
        ? cloneEffectChainConfig(patch.effectChain)
        : t.effectChain,
      automation: patch.automation
        ? [...patch.automation].sort((a, b) => a.timeSec - b.timeSec)
        : t.automation,
    };
  });
  if (!changed) return project;
  return {
    ...project,
    tracks: nextTracks,
    version: project.version + 1,
  };
}

// ============================================================================
// NON-DESTRUCTIVE CLIP OPERATIONS (ZERO PCM DUPLICATION)
// ============================================================================

export function addClipFromAsset(
  project: MultitrackProject,
  trackId: string,
  asset: AudioAsset,
  startTimeSec: number,
  opts?: {
    name?: string;
    sourceOrigin?: 'imported' | 'generated';
    scriptBlockId?: string | null;
    sourceStartSec?: number;
    sourceEndSec?: number;
    gainDb?: number;
    fadeInSec?: number;
    fadeOutSec?: number;
    effectChain?: EffectChainConfig;
    bypassEffects?: boolean;
  },
): { project: MultitrackProject; clip: MultitrackClip } {
  const targetTrack =
    project.tracks.find((t) => t.id === trackId) ?? project.tracks[0];
  const srcStart = clampNum(opts?.sourceStartSec ?? 0, 0, asset.durationSec);
  const srcEnd = clampNum(
    opts?.sourceEndSec ?? asset.durationSec,
    Math.min(asset.durationSec, srcStart + MIN_CLIP_DURATION_SEC),
    asset.durationSec,
  );
  const clip = clampClipFades({
    id: makeMtId('clp'),
    trackId: targetTrack.id,
    assetId: asset.id,
    name: opts?.name?.trim() || asset.name || 'Clip de audio',
    sourceOrigin:
      opts?.sourceOrigin ??
      (asset.origin === 'generated' ? 'generated' : 'imported'),
    scriptBlockId: opts?.scriptBlockId ?? null,
    startTimeSec: Math.max(0, startTimeSec),
    sourceStartSec: srcStart,
    sourceEndSec: srcEnd,
    gainDb: opts?.gainDb ?? 0,
    fadeInSec: opts?.fadeInSec ?? 0.01,
    fadeOutSec: opts?.fadeOutSec ?? 0.01,
    fadeInCurve: 'equal_power',
    fadeOutCurve: 'equal_power',
    effectChain: opts?.effectChain
      ? cloneEffectChainConfig(opts.effectChain)
      : createDefaultEffectChainConfig(),
    bypassEffects: opts?.bypassEffects ?? false,
  });

  return {
    project: {
      ...project,
      clips: [...project.clips, clip],
      version: project.version + 1,
    },
    clip,
  };
}

export function updateClip(
  project: MultitrackProject,
  clipId: string,
  patch: Partial<
    Omit<MultitrackClip, 'id' | 'effectChain'> & {
      effectChain?: EffectChainConfig;
    }
  >,
): MultitrackProject {
  let changed = false;
  const nextClips = project.clips.map((c) => {
    if (c.id !== clipId) return c;
    changed = true;
    return clampClipFades({
      ...c,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() || c.name : c.name,
      startTimeSec:
        patch.startTimeSec !== undefined
          ? Math.max(0, patch.startTimeSec)
          : c.startTimeSec,
      effectChain: patch.effectChain
        ? cloneEffectChainConfig(patch.effectChain)
        : c.effectChain,
    });
  });
  if (!changed) return project;
  return {
    ...project,
    clips: nextClips,
    version: project.version + 1,
  };
}

export function removeClip(
  project: MultitrackProject,
  clipId: string,
): MultitrackProject {
  const nextClips = project.clips.filter((c) => c.id !== clipId);
  if (nextClips.length === project.clips.length) return project;
  return {
    ...project,
    clips: nextClips,
    version: project.version + 1,
  };
}

export function moveClip(
  project: MultitrackProject,
  clipId: string,
  newTrackId: string,
  newStartTimeSec: number,
): MultitrackProject {
  if (!project.tracks.some((t) => t.id === newTrackId)) return project;
  return updateClip(project, clipId, {
    trackId: newTrackId,
    startTimeSec: Math.max(0, newStartTimeSec),
  });
}

/**
 * Non-destructively trims the left edge of a clip on the timeline,
 * shifting `startTimeSec` and `sourceStartSec` together and clamping strictly
 * inside `[0, assetDurationSec]` without copying PCM.
 */
export function trimClipLeft(
  project: MultitrackProject,
  clipId: string,
  newStartTimeSec: number,
  assetDurationSec: number,
): MultitrackProject {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) return project;

  const clipEndSec = getClipEndSec(clip);
  const maxStartFromEnd = clipEndSec - MIN_CLIP_DURATION_SEC;
  // Cannot trim left earlier than sourceStartSec = 0 (nor earlier than timeline 0)
  const minTimelineStart = Math.max(0, clip.startTimeSec - clip.sourceStartSec);
  const clampedStart = clampNum(
    newStartTimeSec,
    minTimelineStart,
    Math.max(minTimelineStart, maxStartFromEnd),
  );
  const delta = clampedStart - clip.startTimeSec;
  const nextSourceStart = clampNum(
    clip.sourceStartSec + delta,
    0,
    Math.min(assetDurationSec, clip.sourceEndSec - MIN_CLIP_DURATION_SEC),
  );
  const actualDelta = nextSourceStart - clip.sourceStartSec;

  return updateClip(project, clipId, {
    startTimeSec: Math.max(0, clip.startTimeSec + actualDelta),
    sourceStartSec: nextSourceStart,
  });
}

/**
 * Non-destructively trims the right edge of a clip on the timeline,
 * clamping `sourceEndSec` strictly inside `[sourceStartSec + MIN, assetDurationSec]`.
 */
export function trimClipRight(
  project: MultitrackProject,
  clipId: string,
  newEndTimeSec: number,
  assetDurationSec: number,
): MultitrackProject {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) return project;

  const desiredDur = newEndTimeSec - clip.startTimeSec;
  const maxAvailDur = Math.max(
    MIN_CLIP_DURATION_SEC,
    assetDurationSec - clip.sourceStartSec,
  );
  const clampedDur = clampNum(desiredDur, MIN_CLIP_DURATION_SEC, maxAvailDur);
  const nextSourceEnd = clampNum(
    clip.sourceStartSec + clampedDur,
    clip.sourceStartSec + MIN_CLIP_DURATION_SEC,
    assetDurationSec,
  );

  return updateClip(project, clipId, {
    sourceEndSec: nextSourceEnd,
  });
}

/**
 * Non-destructively splits a clip at `timelineSec` into two clips sharing the
 * same immutable `assetId` and preserving clip `effectChain`, `bypassEffects`, and `gainDb`.
 */
export function splitClipAtTime(
  project: MultitrackProject,
  clipId: string,
  timelineSec: number,
): { project: MultitrackProject; rightClip: MultitrackClip | null } {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) return { project, rightClip: null };

  const clipEnd = getClipEndSec(clip);
  if (
    timelineSec <= clip.startTimeSec + MIN_CLIP_DURATION_SEC ||
    timelineSec >= clipEnd - MIN_CLIP_DURATION_SEC
  ) {
    return { project, rightClip: null };
  }

  const offsetInClip = timelineSec - clip.startTimeSec;
  const splitSourceSec = clip.sourceStartSec + offsetInClip;

  const leftClip = clampClipFades({
    ...clip,
    sourceEndSec: splitSourceSec,
    fadeOutSec: Math.min(clip.fadeOutSec, 0.008),
  });

  const rightClip = clampClipFades({
    ...clip,
    id: makeMtId('clp'),
    name: `${clip.name} (2)`,
    startTimeSec: timelineSec,
    sourceStartSec: splitSourceSec,
    fadeInSec: Math.min(clip.fadeInSec, 0.008),
    effectChain: cloneEffectChainConfig(clip.effectChain),
  });

  const nextClips = project.clips.flatMap((c) =>
    c.id === clipId ? [leftClip, rightClip] : [c],
  );

  return {
    project: {
      ...project,
      clips: nextClips,
      version: project.version + 1,
    },
    rightClip,
  };
}

/**
 * Duplicates a clip non-destructively (sharing `assetId` and cloning its `effectChain`),
 * placing the clone immediately after the original clip on the same track.
 */
export function duplicateClip(
  project: MultitrackProject,
  clipId: string,
): { project: MultitrackProject; duplicatedClip: MultitrackClip | null } {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) return { project, duplicatedClip: null };

  const duplicatedClip = clampClipFades({
    ...clip,
    id: makeMtId('clp'),
    name: `${clip.name} (Copia)`,
    startTimeSec: getClipEndSec(clip) + 0.05,
    effectChain: cloneEffectChainConfig(clip.effectChain),
  });

  return {
    project: {
      ...project,
      clips: [...project.clips, duplicatedClip],
      version: project.version + 1,
    },
    duplicatedClip,
  };
}

/**
 * **Sustituir audio sin perder posición ni efectos:**
 * Swaps `assetId`, `name`, and `sourceOrigin` while strictly preserving
 * `trackId`, `startTimeSec`, `gainDb`, `fadeInSec`, `fadeOutSec`, fade curves,
 * `effectChain`, and `bypassEffects`.
 */
export function replaceClipAudio(
  project: MultitrackProject,
  clipId: string,
  newAsset: AudioAsset,
  options?: { preserveDuration?: boolean; keepName?: boolean },
): MultitrackProject {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip || newAsset.durationSec <= 0) return project;

  const prevDur = getClipDurationSec(clip);
  const nextSourceStart = 0;
  const nextSourceEnd = options?.preserveDuration
    ? clampNum(
        prevDur,
        Math.min(MIN_CLIP_DURATION_SEC, newAsset.durationSec),
        newAsset.durationSec,
      )
    : newAsset.durationSec;

  return updateClip(project, clipId, {
    assetId: newAsset.id,
    name: options?.keepName ? clip.name : newAsset.name || clip.name,
    sourceOrigin:
      newAsset.origin === 'generated' ? 'generated' : 'imported',
    sourceStartSec: nextSourceStart,
    sourceEndSec: nextSourceEnd,
    // Position, trackId, gainDb, fades, effectChain, bypassEffects are preserved untouched!
  });
}

// ============================================================================
// MAGNETIC SNAPPING
// ============================================================================

export function snapTime(
  candidateSec: number,
  targets: {
    gridStepSec?: number;
    playheadSec?: number;
    markers?: readonly MultitrackMarker[];
    clipEdgesSec?: readonly number[];
  },
  thresholdSec: number,
): SnapResult {
  const safeCandidate = Math.max(0, candidateSec);
  const safeThresh = Math.max(0.005, thresholdSec);

  let bestDist = safeThresh + 1e-6;
  let bestTarget: number | null = null;

  const tryTarget = (t: number) => {
    if (!Number.isFinite(t) || t < 0) return;
    const dist = Math.abs(safeCandidate - t);
    if (dist <= safeThresh && dist < bestDist) {
      bestDist = dist;
      bestTarget = t;
    }
  };

  // Priority 1: timeline start, playhead, markers, and clip edges
  tryTarget(0);
  if (typeof targets.playheadSec === 'number') {
    tryTarget(targets.playheadSec);
  }
  if (targets.markers) {
    for (const m of targets.markers) {
      tryTarget(m.timeSec);
    }
  }
  if (targets.clipEdgesSec) {
    for (const edge of targets.clipEdgesSec) {
      tryTarget(edge);
    }
  }

  // Priority 2: nearest grid line
  if (targets.gridStepSec && targets.gridStepSec > 0) {
    const nearestGrid =
      Math.round(safeCandidate / targets.gridStepSec) * targets.gridStepSec;
    tryTarget(nearestGrid);
  }

  if (bestTarget !== null) {
    return {
      snappedSec: Math.max(0, bestTarget),
      snapGuideSec: Math.max(0, bestTarget),
    };
  }
  return {
    snappedSec: safeCandidate,
    snapGuideSec: null,
  };
}

// ============================================================================
// VOLUME AUTOMATION CRUD & EVALUATION
// ============================================================================

export function evaluateTrackAutomationDb(
  track: MultitrackTrack,
  timeSec: number,
): number {
  if (!track.automationEnabled || track.automation.length === 0) return 0;
  const pts = track.automation;
  if (timeSec <= pts[0].timeSec) return pts[0].gainDb;
  if (timeSec >= pts[pts.length - 1].timeSec) {
    return pts[pts.length - 1].gainDb;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = Math.max(1e-6, b.timeSec - a.timeSec);
      const frac = (timeSec - a.timeSec) / span;
      return a.gainDb + (b.gainDb - a.gainDb) * frac;
    }
  }
  return 0;
}

export function addAutomationPoint(
  project: MultitrackProject,
  trackId: string,
  timeSec: number,
  gainDb: number,
): { project: MultitrackProject; point: VolumeAutomationPoint | null } {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track) return { project, point: null };

  const pt: VolumeAutomationPoint = {
    id: makeMtId('aut'),
    timeSec: Math.max(0, timeSec),
    gainDb: clampNum(gainDb, -24, 12),
  };
  const nextAuto = [...track.automation, pt].sort(
    (a, b) => a.timeSec - b.timeSec,
  );
  return {
    project: updateTrack(project, trackId, {
      automation: nextAuto,
      automationEnabled: true,
    }),
    point: pt,
  };
}

export function moveAutomationPoint(
  project: MultitrackProject,
  trackId: string,
  pointId: string,
  timeSec: number,
  gainDb: number,
): MultitrackProject {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track) return project;
  const nextAuto = track.automation
    .map((pt) =>
      pt.id === pointId
        ? {
            ...pt,
            timeSec: Math.max(0, timeSec),
            gainDb: clampNum(gainDb, -24, 12),
          }
        : pt,
    )
    .sort((a, b) => a.timeSec - b.timeSec);
  return updateTrack(project, trackId, { automation: nextAuto });
}

export function removeAutomationPoint(
  project: MultitrackProject,
  trackId: string,
  pointId: string,
): MultitrackProject {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track) return project;
  return updateTrack(project, trackId, {
    automation: track.automation.filter((pt) => pt.id !== pointId),
  });
}

export function clearAutomation(
  project: MultitrackProject,
  trackId: string,
): MultitrackProject {
  return updateTrack(project, trackId, { automation: [] });
}

// ============================================================================
// TIMELINE MARKERS CRUD
// ============================================================================

export function addMultitrackMarker(
  project: MultitrackProject,
  timeSec: number,
  label?: string,
  color?: string,
): { project: MultitrackProject; marker: MultitrackMarker } {
  const marker: MultitrackMarker = {
    id: makeMtId('mrk'),
    timeSec: Math.max(0, timeSec),
    label: label?.trim() || `M${project.markers.length + 1}`,
    color: color ?? '#C9A25B',
  };
  const nextMarkers = [...project.markers, marker].sort(
    (a, b) => a.timeSec - b.timeSec,
  );
  return {
    project: {
      ...project,
      markers: nextMarkers,
      version: project.version + 1,
    },
    marker,
  };
}

export function moveMultitrackMarker(
  project: MultitrackProject,
  markerId: string,
  timeSec: number,
): MultitrackProject {
  const nextMarkers = project.markers
    .map((m) =>
      m.id === markerId ? { ...m, timeSec: Math.max(0, timeSec) } : m,
    )
    .sort((a, b) => a.timeSec - b.timeSec);
  return {
    ...project,
    markers: nextMarkers,
    version: project.version + 1,
  };
}

export function renameMultitrackMarker(
  project: MultitrackProject,
  markerId: string,
  label: string,
): MultitrackProject {
  const trimmed = label.trim();
  if (!trimmed) return project;
  return {
    ...project,
    markers: project.markers.map((m) =>
      m.id === markerId ? { ...m, label: trimmed } : m,
    ),
    version: project.version + 1,
  };
}

export function removeMultitrackMarker(
  project: MultitrackProject,
  markerId: string,
): MultitrackProject {
  const nextMarkers = project.markers.filter((m) => m.id !== markerId);
  if (nextMarkers.length === project.markers.length) return project;
  return {
    ...project,
    markers: nextMarkers,
    version: project.version + 1,
  };
}

export function updateDuckingConfig(
  project: MultitrackProject,
  patch: Partial<VoiceDuckingConfig>,
): MultitrackProject {
  return {
    ...project,
    ducking: {
      ...project.ducking,
      ...patch,
      thresholdDb: clampNum(
        patch.thresholdDb ?? project.ducking.thresholdDb,
        -65,
        -12,
      ),
      duckingDb: clampNum(
        patch.duckingDb ?? project.ducking.duckingDb,
        -30,
        -1,
      ),
      attackMs: clampNum(patch.attackMs ?? project.ducking.attackMs, 10, 400),
      holdMs: clampNum(patch.holdMs ?? project.ducking.holdMs, 30, 1200),
      releaseMs: clampNum(
        patch.releaseMs ?? project.ducking.releaseMs,
        50,
        2000,
      ),
      minSpeechMs: clampNum(
        patch.minSpeechMs ?? project.ducking.minSpeechMs,
        20,
        500,
      ),
      sourceTrackTypes:
        patch.sourceTrackTypes && patch.sourceTrackTypes.length > 0
          ? [...patch.sourceTrackTypes]
          : project.ducking.sourceTrackTypes,
    },
    version: project.version + 1,
  };
}
