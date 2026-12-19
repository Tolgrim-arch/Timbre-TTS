import { AudioAsset } from '../AudioAsset';
import { clampNum, dbToLinear, linearToDb } from '../types';

export type FadeCurveType = 'linear' | 'equal_power' | 'exponential';
export type WaveformMarkerKind = 'cue' | 'note' | 'loop';

export interface WaveformRegion {
  id: string;
  assetId: string;
  /** Inclusive start sample index in the immutable original `AudioAsset`. */
  sourceStartSample: number;
  /** Exclusive end sample index in the immutable original `AudioAsset`. */
  sourceEndSample: number;
  fadeInSec: number;
  fadeOutSec: number;
  fadeInCurve: FadeCurveType;
  fadeOutCurve: FadeCurveType;
  gainDb: number;
  label?: string;
}

export interface WaveformMarker {
  id: string;
  timeSec: number;
  label: string;
  color?: string;
  kind: WaveformMarkerKind;
}

export interface WaveformEditDocument {
  assetId: string;
  sampleRate: number;
  regions: WaveformRegion[];
  markers: WaveformMarker[];
  version: number;
}

export interface PlacedWaveformRegion {
  region: WaveformRegion;
  index: number;
  timelineStartSec: number;
  timelineEndSec: number;
  durationSec: number;
  sourceStartSec: number;
  sourceEndSec: number;
  sampleCount: number;
}

export interface SilenceDetectionOptions {
  /** Threshold in dBFS below which a window is classified as silence (e.g., -42 dB). */
  thresholdDb: number;
  /** Minimum contiguous silence duration in ms to qualify (e.g., 250 ms). */
  minSilenceMs: number;
  /** Safety padding kept on each side of non-silent speech in ms (e.g., 40 ms). */
  paddingMs: number;
  /** Anti-click micro-fade applied to newly cut edges in ms (default: 8 ms). */
  microFadeMs?: number;
}

export interface DetectedSilenceInterval {
  startSec: number;
  endSec: number;
  durationSec: number;
  avgRmsDb: number;
}

export interface SetRegionFadesPatch {
  fadeInSec?: number;
  fadeOutSec?: number;
  fadeInCurve?: FadeCurveType;
  fadeOutCurve?: FadeCurveType;
  gainDb?: number;
  label?: string;
}

let edlIdCounter = 0;

function makeEdlId(prefix: 'reg' | 'mrk'): string {
  edlIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${edlIdCounter.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

const MIN_REGION_SEC = 0.015; // 15 ms minimum region span

/**
 * Evaluates a normalized fade gain in `[0, 1]` at progress `t` in `[0, 1]`.
 * - For fade-in: `t = 0` at start (gain `0`) -> `t = 1` at end (gain `1`).
 * - For fade-out: `t = 0` at start of fade-out (gain `1`) -> `t = 1` at region end (gain `0`).
 */
export function evaluateFadeGain(
  progress01: number,
  curve: FadeCurveType,
  isFadeOut = false,
): number {
  const t = clampNum(progress01, 0, 1);
  if (!isFadeOut) {
    switch (curve) {
      case 'equal_power':
        return Math.sin(t * Math.PI * 0.5);
      case 'exponential': {
        const k = 4.2;
        return (Math.exp(k * t) - 1) / (Math.exp(k) - 1);
      }
      case 'linear':
      default:
        return t;
    }
  } else {
    switch (curve) {
      case 'equal_power':
        return Math.cos(t * Math.PI * 0.5);
      case 'exponential': {
        const k = 4.2;
        const u = 1 - t;
        return (Math.exp(k * u) - 1) / (Math.exp(k) - 1);
      }
      case 'linear':
      default:
        return 1 - t;
    }
  }
}

/**
 * Builds a typed `Float32Array` curve suitable for Web Audio `AudioParam.setValueCurveAtTime`.
 */
export function buildFadeCurveArray(
  curve: FadeCurveType,
  isFadeOut: boolean,
  baseGain = 1.0,
  steps = 64,
): Float32Array {
  const n = Math.max(2, Math.floor(steps));
  const arr = new Float32Array(n);
  const safeBase = Math.max(0, Number.isFinite(baseGain) ? baseGain : 1);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    arr[i] = evaluateFadeGain(t, curve, isFadeOut) * safeBase;
  }
  return arr;
}

/**
 * Evaluates the composite non-destructive gain multiplier of a `WaveformRegion`
 * at `localSec` from region start (combining region `gainDb`, `fadeInSec`, and `fadeOutSec`).
 */
export function evaluateRegionGainAtLocalSec(
  region: WaveformRegion,
  regionDurationSec: number,
  localSec: number,
): number {
  const baseGain = dbToLinear(region.gainDb);
  if (regionDurationSec <= 0) return baseGain;
  let env = 1.0;
  if (region.fadeInSec > 0 && localSec < region.fadeInSec) {
    env *= evaluateFadeGain(localSec / region.fadeInSec, region.fadeInCurve, false);
  }
  const fromEnd = regionDurationSec - localSec;
  if (region.fadeOutSec > 0 && fromEnd < region.fadeOutSec) {
    const progress = 1 - fromEnd / region.fadeOutSec;
    env *= evaluateFadeGain(progress, region.fadeOutCurve, true);
  }
  return baseGain * env;
}

function clampRegionFades(
  region: WaveformRegion,
  sampleRate: number,
): WaveformRegion {
  const sr = Math.max(8000, sampleRate);
  const dur = Math.max(0, (region.sourceEndSample - region.sourceStartSample) / sr);
  let fadeIn = clampNum(region.fadeInSec, 0, dur);
  let fadeOut = clampNum(region.fadeOutSec, 0, dur);
  if (fadeIn + fadeOut > dur && dur > 0) {
    const scale = dur / (fadeIn + fadeOut);
    fadeIn *= scale;
    fadeOut *= scale;
  }
  return {
    ...region,
    fadeInSec: fadeIn,
    fadeOutSec: fadeOut,
    gainDb: clampNum(region.gainDb, -24, 24),
  };
}

/**
 * Lightweight metadata-only deep clone of a `WaveformEditDocument` (zero PCM buffers!).
 */
export function cloneEditDocument(doc: WaveformEditDocument): WaveformEditDocument {
  return {
    assetId: doc.assetId,
    sampleRate: doc.sampleRate,
    version: doc.version,
    regions: doc.regions.map((r) => ({ ...r })),
    markers: doc.markers.map((m) => ({ ...m })),
  };
}

/**
 * Creates the initial single full-range non-destructive region referencing `[0, asset.length]`.
 */
export function createDefaultEditDocument(asset: AudioAsset): WaveformEditDocument {
  return {
    assetId: asset.id,
    sampleRate: asset.sampleRate,
    version: 1,
    regions:
      asset.length > 0
        ? [
            {
              id: makeEdlId('reg'),
              assetId: asset.id,
              sourceStartSample: 0,
              sourceEndSample: asset.length,
              fadeInSec: 0,
              fadeOutSec: 0,
              fadeInCurve: 'equal_power',
              fadeOutCurve: 'equal_power',
              gainDb: 0,
              label: 'Región 1',
            },
          ]
        : [],
    markers: [],
  };
}

/**
 * Instant non-destructive restore to the full immutable original `AudioAsset`.
 */
export function resetDocumentToOriginal(asset: AudioAsset): WaveformEditDocument {
  return createDefaultEditDocument(asset);
}

/**
 * Computes sequential timeline placements for every region in the EDL.
 */
export function getPlacedRegions(doc: WaveformEditDocument): PlacedWaveformRegion[] {
  const sr = Math.max(8000, doc.sampleRate);
  const out: PlacedWaveformRegion[] = [];
  let cursorSec = 0;

  for (let i = 0; i < doc.regions.length; i++) {
    const region = doc.regions[i];
    const sampleCount = Math.max(0, region.sourceEndSample - region.sourceStartSample);
    const durationSec = sampleCount / sr;
    if (sampleCount <= 0 || durationSec <= 0) continue;
    const timelineStartSec = cursorSec;
    const timelineEndSec = cursorSec + durationSec;
    out.push({
      region,
      index: out.length,
      timelineStartSec,
      timelineEndSec,
      durationSec,
      sourceStartSec: region.sourceStartSample / sr,
      sourceEndSec: region.sourceEndSample / sr,
      sampleCount,
    });
    cursorSec = timelineEndSec;
  }
  return out;
}

export function getDocumentDurationSec(doc: WaveformEditDocument): number {
  const placed = getPlacedRegions(doc);
  return placed.length > 0 ? placed[placed.length - 1].timelineEndSec : 0;
}

export function isDocumentEdited(
  doc: WaveformEditDocument,
  assetLength: number,
): boolean {
  if (doc.markers.length > 0) return true;
  if (doc.regions.length !== 1) return true;
  const r = doc.regions[0];
  if (!r) return true;
  return (
    r.sourceStartSample !== 0 ||
    r.sourceEndSample !== assetLength ||
    r.fadeInSec > 0.0005 ||
    r.fadeOutSec > 0.0005 ||
    Math.abs(r.gainDb) > 0.01
  );
}

export function findRegionAtTime(
  doc: WaveformEditDocument,
  timeSec: number,
): PlacedWaveformRegion | null {
  const placed = getPlacedRegions(doc);
  if (placed.length === 0) return null;
  const t = clampNum(timeSec, 0, placed[placed.length - 1].timelineEndSec);
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    if (t >= p.timelineStartSec && (t < p.timelineEndSec || i === placed.length - 1)) {
      return p;
    }
  }
  return placed[placed.length - 1];
}

export function mapTimelineSecToSourceSample(
  doc: WaveformEditDocument,
  timeSec: number,
): { placed: PlacedWaveformRegion; sourceSample: number } | null {
  const placed = findRegionAtTime(doc, timeSec);
  if (!placed) return null;
  const localSec = clampNum(timeSec - placed.timelineStartSec, 0, placed.durationSec);
  const sampleOffset = Math.floor(localSec * doc.sampleRate);
  const sourceSample = Math.min(
    placed.region.sourceEndSample - 1,
    placed.region.sourceStartSample + Math.max(0, sampleOffset),
  );
  return { placed, sourceSample };
}

/**
 * **Recorte (Trim):** Non-destructively slices region sample references to keep ONLY `[startSec, endSec]`.
 * Zero PCM buffer copying.
 */
export function trimDocumentToRange(
  doc: WaveformEditDocument,
  startSec: number,
  endSec: number,
): WaveformEditDocument {
  const sr = Math.max(8000, doc.sampleRate);
  const totalDur = getDocumentDurationSec(doc);
  const t0 = clampNum(Math.min(startSec, endSec), 0, totalDur);
  const t1 = clampNum(Math.max(startSec, endSec), 0, totalDur);
  if (t1 - t0 < MIN_REGION_SEC) return doc;

  const placed = getPlacedRegions(doc);
  const nextRegions: WaveformRegion[] = [];

  for (const p of placed) {
    const overlapStart = Math.max(t0, p.timelineStartSec);
    const overlapEnd = Math.min(t1, p.timelineEndSec);
    if (overlapEnd - overlapStart < 0.002) continue;

    const cutStartOffsetSamples = Math.round((overlapStart - p.timelineStartSec) * sr);
    const cutEndOffsetSamples = Math.round((overlapEnd - p.timelineStartSec) * sr);
    const newStart = Math.min(
      p.region.sourceEndSample,
      p.region.sourceStartSample + Math.max(0, cutStartOffsetSamples),
    );
    const newEnd = Math.min(
      p.region.sourceEndSample,
      p.region.sourceStartSample + Math.max(0, cutEndOffsetSamples),
    );
    if (newEnd - newStart < Math.floor(MIN_REGION_SEC * sr * 0.25)) continue;

    const trimmedLeft = overlapStart > p.timelineStartSec + 0.0005;
    const trimmedRight = overlapEnd < p.timelineEndSec - 0.0005;

    nextRegions.push(
      clampRegionFades(
        {
          ...p.region,
          id: trimmedLeft || trimmedRight ? makeEdlId('reg') : p.region.id,
          sourceStartSample: newStart,
          sourceEndSample: newEnd,
          fadeInSec: trimmedLeft ? Math.min(p.region.fadeInSec, 0.008) : p.region.fadeInSec,
          fadeOutSec: trimmedRight ? Math.min(p.region.fadeOutSec, 0.008) : p.region.fadeOutSec,
        },
        sr,
      ),
    );
  }

  if (nextRegions.length === 0) return doc;

  // Shift markers inside the kept range to their new relative timeline positions
  const nextMarkers: WaveformMarker[] = doc.markers
    .filter((m) => m.timeSec >= t0 - 0.001 && m.timeSec <= t1 + 0.001)
    .map((m) => ({
      ...m,
      timeSec: clampNum(m.timeSec - t0, 0, t1 - t0),
    }));

  return {
    ...doc,
    regions: nextRegions,
    markers: nextMarkers,
    version: doc.version + 1,
  };
}

/**
 * **Eliminar selección (Delete):** Excises `[startSec, endSec]` by trimming/splitting region references cleanly.
 * Preserves at least one short region if user tries to delete the entire audio.
 */
export function deleteRangeFromDocument(
  doc: WaveformEditDocument,
  startSec: number,
  endSec: number,
): WaveformEditDocument {
  const sr = Math.max(8000, doc.sampleRate);
  const totalDur = getDocumentDurationSec(doc);
  const t0 = clampNum(Math.min(startSec, endSec), 0, totalDur);
  const t1 = clampNum(Math.max(startSec, endSec), 0, totalDur);
  const removedSpan = t1 - t0;
  if (removedSpan < 0.005 || removedSpan >= totalDur - MIN_REGION_SEC) {
    return doc;
  }

  const placed = getPlacedRegions(doc);
  const nextRegions: WaveformRegion[] = [];
  const microFadeSec = 0.006;

  for (const p of placed) {
    // Completely outside deleted range
    if (p.timelineEndSec <= t0 || p.timelineStartSec >= t1) {
      nextRegions.push({ ...p.region });
      continue;
    }

    // Completely inside deleted range -> drop
    if (p.timelineStartSec >= t0 && p.timelineEndSec <= t1) {
      continue;
    }

    // Left survivor
    if (p.timelineStartSec < t0) {
      const keepSamples = Math.round((t0 - p.timelineStartSec) * sr);
      const newEnd = Math.min(p.region.sourceEndSample, p.region.sourceStartSample + keepSamples);
      if (newEnd - p.region.sourceStartSample >= Math.floor(MIN_REGION_SEC * sr * 0.35)) {
        nextRegions.push(
          clampRegionFades(
            {
              ...p.region,
              id: makeEdlId('reg'),
              sourceEndSample: newEnd,
              fadeOutSec: Math.max(p.region.fadeOutSec, microFadeSec),
            },
            sr,
          ),
        );
      }
    }

    // Right survivor
    if (p.timelineEndSec > t1) {
      const skipSamples = Math.round((t1 - p.timelineStartSec) * sr);
      const newStart = Math.min(
        p.region.sourceEndSample,
        p.region.sourceStartSample + Math.max(0, skipSamples),
      );
      if (p.region.sourceEndSample - newStart >= Math.floor(MIN_REGION_SEC * sr * 0.35)) {
        nextRegions.push(
          clampRegionFades(
            {
              ...p.region,
              id: makeEdlId('reg'),
              sourceStartSample: newStart,
              fadeInSec: Math.max(p.region.fadeInSec, microFadeSec),
            },
            sr,
          ),
        );
      }
    }
  }

  if (nextRegions.length === 0) return doc;

  const nextDur = nextRegions.reduce(
    (acc, r) => acc + (r.sourceEndSample - r.sourceStartSample) / sr,
    0,
  );

  // Drop markers inside deleted range, pull subsequent markers left by removedSpan
  const nextMarkers: WaveformMarker[] = doc.markers
    .filter((m) => m.timeSec < t0 || m.timeSec > t1)
    .map((m) => ({
      ...m,
      timeSec: clampNum(
        m.timeSec > t1 ? m.timeSec - removedSpan : m.timeSec,
        0,
        nextDur,
      ),
    }));

  return {
    ...doc,
    regions: nextRegions,
    markers: nextMarkers,
    version: doc.version + 1,
  };
}

/**
 * **División (Split):** Splits the region under `timeSec` into two independent adjacent `WaveformRegion` references.
 */
export function splitDocumentAtTime(
  doc: WaveformEditDocument,
  timeSec: number,
): WaveformEditDocument {
  const sr = Math.max(8000, doc.sampleRate);
  const placed = getPlacedRegions(doc);
  const nextRegions: WaveformRegion[] = [];
  let didSplit = false;

  for (const p of placed) {
    if (
      !didSplit &&
      timeSec > p.timelineStartSec + MIN_REGION_SEC &&
      timeSec < p.timelineEndSec - MIN_REGION_SEC
    ) {
      const offsetSamples = Math.round((timeSec - p.timelineStartSec) * sr);
      const splitSample = Math.max(
        p.region.sourceStartSample + 1,
        Math.min(p.region.sourceEndSample - 1, p.region.sourceStartSample + offsetSamples),
      );

      const left: WaveformRegion = clampRegionFades(
        {
          ...p.region,
          id: p.region.id,
          sourceEndSample: splitSample,
          fadeOutSec: 0,
        },
        sr,
      );
      const right: WaveformRegion = clampRegionFades(
        {
          ...p.region,
          id: makeEdlId('reg'),
          sourceStartSample: splitSample,
          fadeInSec: 0,
          label: `Región ${doc.regions.length + 1}`,
        },
        sr,
      );
      nextRegions.push(left, right);
      didSplit = true;
    } else {
      nextRegions.push({ ...p.region });
    }
  }

  if (!didSplit) return doc;
  return {
    ...doc,
    regions: nextRegions,
    version: doc.version + 1,
  };
}

/**
 * **Fades & Gain:** Updates non-destructive fade lengths, curves, gain, or label for a specific region.
 */
export function setRegionFades(
  doc: WaveformEditDocument,
  regionId: string,
  patch: SetRegionFadesPatch,
): WaveformEditDocument {
  const sr = Math.max(8000, doc.sampleRate);
  let changed = false;

  const nextRegions = doc.regions.map((r) => {
    if (r.id !== regionId) return r;
    changed = true;
    return clampRegionFades(
      {
        ...r,
        fadeInSec: patch.fadeInSec ?? r.fadeInSec,
        fadeOutSec: patch.fadeOutSec ?? r.fadeOutSec,
        fadeInCurve: patch.fadeInCurve ?? r.fadeInCurve,
        fadeOutCurve: patch.fadeOutCurve ?? r.fadeOutCurve,
        gainDb: patch.gainDb ?? r.gainDb,
        label: patch.label !== undefined ? patch.label : r.label,
      },
      sr,
    );
  });

  if (!changed) return doc;
  return {
    ...doc,
    regions: nextRegions,
    version: doc.version + 1,
  };
}

/**
 * **Detección real de silencios:** Scans real PCM RMS/peak windows across active region references
 * on the edited timeline and returns exact silent intervals for visual preview shading or removal.
 */
export function detectSilencesInDocument(
  doc: WaveformEditDocument,
  asset: AudioAsset,
  options: SilenceDetectionOptions,
): DetectedSilenceInterval[] {
  if (asset.isDisposed() || asset.length === 0 || doc.regions.length === 0) {
    return [];
  }

  const sr = Math.max(8000, doc.sampleRate);
  const thresholdDb = clampNum(options.thresholdDb, -75, -6);
  const thresholdLin = dbToLinear(thresholdDb);
  const minSilenceSec = Math.max(0.04, options.minSilenceMs / 1000);
  const paddingSec = Math.max(0, options.paddingMs / 1000);

  const pcm = asset.getMonoPreviewPcm();
  const placed = getPlacedRegions(doc);
  const windowSec = 0.01; // 10 ms analysis hop
  const windowSamples = Math.max(16, Math.round(sr * windowSec));

  const intervals: DetectedSilenceInterval[] = [];

  let inSilence = false;
  let silenceStartSec = 0;
  let silenceRmsSqSum = 0;
  let silenceWindowCount = 0;

  const flushSilence = (endSec: number) => {
    if (!inSilence) return;
    inSilence = false;
    const rawDur = endSec - silenceStartSec;
    const trimmedStart = silenceStartSec + paddingSec;
    const trimmedEnd = endSec - paddingSec;
    if (rawDur >= minSilenceSec && trimmedEnd - trimmedStart >= 0.025) {
      const avgRms = Math.sqrt(silenceRmsSqSum / Math.max(1, silenceWindowCount));
      intervals.push({
        startSec: trimmedStart,
        endSec: trimmedEnd,
        durationSec: trimmedEnd - trimmedStart,
        avgRmsDb: linearToDb(avgRms),
      });
    }
    silenceRmsSqSum = 0;
    silenceWindowCount = 0;
  };

  for (const p of placed) {
    const regLen = p.region.sourceEndSample - p.region.sourceStartSample;
    const regGain = dbToLinear(p.region.gainDb);

    for (let offset = 0; offset < regLen; offset += windowSamples) {
      const s0 = p.region.sourceStartSample + offset;
      const s1 = Math.min(p.region.sourceEndSample, s0 + windowSamples);
      let sumSq = 0;
      let peak = 0;
      const count = s1 - s0;
      for (let i = s0; i < s1; i++) {
        const val = (pcm[i] ?? 0) * regGain;
        const abs = Math.abs(val);
        if (abs > peak) peak = abs;
        sumSq += val * val;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, count));
      const winTimelineStart = p.timelineStartSec + offset / sr;
      const isSilentWindow = rms < thresholdLin && peak < thresholdLin * 1.65;

      if (isSilentWindow) {
        if (!inSilence) {
          inSilence = true;
          silenceStartSec = winTimelineStart;
          silenceRmsSqSum = 0;
          silenceWindowCount = 0;
        }
        silenceRmsSqSum += rms * rms;
        silenceWindowCount += 1;
      } else {
        flushSilence(winTimelineStart);
      }
    }
  }

  const totalDur = getDocumentDurationSec(doc);
  flushSilence(totalDur);
  return intervals;
}

/**
 * **Eliminación de silencios (Zero-Copy):** Converts non-silent intervals into clean
 * non-destructive `WaveformRegion[]` references with anti-click micro-fades (`5–10 ms`).
 */
export function removeSilencesFromDocument(
  doc: WaveformEditDocument,
  asset: AudioAsset,
  options: SilenceDetectionOptions,
): {
  document: WaveformEditDocument;
  removedCount: number;
  removedSec: number;
} {
  const silences = detectSilencesInDocument(doc, asset, options);
  if (silences.length === 0) {
    return { document: doc, removedCount: 0, removedSec: 0 };
  }

  const sr = Math.max(8000, doc.sampleRate);
  const totalDur = getDocumentDurationSec(doc);
  const microFadeSec = clampNum((options.microFadeMs ?? 8) / 1000, 0.004, 0.025);

  // Build complementary kept timeline spans
  const keptSpans: Array<{ startSec: number; endSec: number }> = [];
  let cursor = 0;
  for (const sil of silences) {
    if (sil.startSec > cursor + 0.004) {
      keptSpans.push({ startSec: cursor, endSec: sil.startSec });
    }
    cursor = Math.max(cursor, sil.endSec);
  }
  if (cursor < totalDur - 0.004) {
    keptSpans.push({ startSec: cursor, endSec: totalDur });
  }

  if (keptSpans.length === 0) {
    return { document: doc, removedCount: 0, removedSec: 0 };
  }

  const placed = getPlacedRegions(doc);
  const nextRegions: WaveformRegion[] = [];

  for (const span of keptSpans) {
    for (const p of placed) {
      const ovStart = Math.max(span.startSec, p.timelineStartSec);
      const ovEnd = Math.min(span.endSec, p.timelineEndSec);
      if (ovEnd - ovStart < 0.01) continue;

      const offset0 = Math.round((ovStart - p.timelineStartSec) * sr);
      const offset1 = Math.round((ovEnd - p.timelineStartSec) * sr);
      const newStart = Math.min(
        p.region.sourceEndSample,
        p.region.sourceStartSample + Math.max(0, offset0),
      );
      const newEnd = Math.min(
        p.region.sourceEndSample,
        p.region.sourceStartSample + Math.max(0, offset1),
      );
      if (newEnd - newStart < Math.floor(MIN_REGION_SEC * sr * 0.4)) continue;

      const cutLeft = ovStart > p.timelineStartSec + 0.001;
      const cutRight = ovEnd < p.timelineEndSec - 0.001;

      nextRegions.push(
        clampRegionFades(
          {
            ...p.region,
            id: makeEdlId('reg'),
            sourceStartSample: newStart,
            sourceEndSample: newEnd,
            fadeInSec: cutLeft ? Math.max(p.region.fadeInSec, microFadeSec) : p.region.fadeInSec,
            fadeOutSec: cutRight ? Math.max(p.region.fadeOutSec, microFadeSec) : p.region.fadeOutSec,
            fadeInCurve: cutLeft ? 'equal_power' : p.region.fadeInCurve,
            fadeOutCurve: cutRight ? 'equal_power' : p.region.fadeOutCurve,
            label: `Región ${nextRegions.length + 1}`,
          },
          sr,
        ),
      );
    }
  }

  if (nextRegions.length === 0) {
    return { document: doc, removedCount: 0, removedSec: 0 };
  }

  // Remap existing markers outside removed silences onto the compacted timeline
  const nextDur = nextRegions.reduce(
    (acc, r) => acc + (r.sourceEndSample - r.sourceStartSample) / sr,
    0,
  );
  const nextMarkers: WaveformMarker[] = [];
  for (const m of doc.markers) {
    let insideSilence = false;
    let shiftLeft = 0;
    for (const sil of silences) {
      if (m.timeSec >= sil.startSec && m.timeSec <= sil.endSec) {
        insideSilence = true;
        break;
      }
      if (m.timeSec > sil.endSec) {
        shiftLeft += sil.durationSec;
      }
    }
    if (!insideSilence) {
      nextMarkers.push({
        ...m,
        timeSec: clampNum(m.timeSec - shiftLeft, 0, nextDur),
      });
    }
  }

  const removedSec = silences.reduce((acc, s) => acc + s.durationSec, 0);
  return {
    document: {
      ...doc,
      regions: nextRegions,
      markers: nextMarkers,
      version: doc.version + 1,
    },
    removedCount: silences.length,
    removedSec,
  };
}

// ============================================================================
// TIMELINE MARKERS CRUD (NON-DESTRUCTIVE METADATA)
// ============================================================================

export function addMarker(
  doc: WaveformEditDocument,
  params: {
    timeSec: number;
    label?: string;
    color?: string;
    kind?: WaveformMarkerKind;
  },
): { document: WaveformEditDocument; marker: WaveformMarker } {
  const totalDur = getDocumentDurationSec(doc);
  const safeTime = clampNum(params.timeSec, 0, totalDur);
  const marker: WaveformMarker = {
    id: makeEdlId('mrk'),
    timeSec: safeTime,
    label: params.label?.trim() || `M${doc.markers.length + 1}`,
    color: params.color,
    kind: params.kind ?? 'cue',
  };
  const nextMarkers = [...doc.markers, marker].sort(
    (a, b) => a.timeSec - b.timeSec,
  );
  return {
    document: {
      ...doc,
      markers: nextMarkers,
      version: doc.version + 1,
    },
    marker,
  };
}

export function updateMarker(
  doc: WaveformEditDocument,
  markerId: string,
  patch: Partial<Pick<WaveformMarker, 'label' | 'color' | 'kind' | 'timeSec'>>,
): WaveformEditDocument {
  const totalDur = getDocumentDurationSec(doc);
  let changed = false;
  const nextMarkers = doc.markers
    .map((m) => {
      if (m.id !== markerId) return m;
      changed = true;
      return {
        ...m,
        label: patch.label !== undefined ? patch.label.trim() || m.label : m.label,
        color: patch.color !== undefined ? patch.color : m.color,
        kind: patch.kind ?? m.kind,
        timeSec:
          patch.timeSec !== undefined
            ? clampNum(patch.timeSec, 0, totalDur)
            : m.timeSec,
      };
    })
    .sort((a, b) => a.timeSec - b.timeSec);

  if (!changed) return doc;
  return {
    ...doc,
    markers: nextMarkers,
    version: doc.version + 1,
  };
}

export function moveMarker(
  doc: WaveformEditDocument,
  markerId: string,
  timeSec: number,
): WaveformEditDocument {
  return updateMarker(doc, markerId, { timeSec });
}

export function removeMarker(
  doc: WaveformEditDocument,
  markerId: string,
): WaveformEditDocument {
  const nextMarkers = doc.markers.filter((m) => m.id !== markerId);
  if (nextMarkers.length === doc.markers.length) return doc;
  return {
    ...doc,
    markers: nextMarkers,
    version: doc.version + 1,
  };
}
