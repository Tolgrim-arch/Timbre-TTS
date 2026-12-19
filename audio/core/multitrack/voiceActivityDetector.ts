import type { AudioBufferManager } from '../AudioBufferManager';
import { clampNum, dbToLinear, linearToDb } from '../types';
import {
  evaluateTrackAutomationDb,
  getClipDurationSec,
  getClipEndSec,
  isTrackAudible,
} from './multitrackModel';
import type {
  DuckingEnvelopePoint,
  MultitrackProject,
  VoiceActivityInterval,
  VoiceDuckingAnalysis,
} from './multitrackTypes';

const VAD_HOP_SEC = 0.02; // 20 ms PCM analysis hop window

/**
 * Real PCM Voice Activity Detector & Music Ducking Envelope Builder.
 *
 * Strictly zero TTS dependency and zero fake speech activity:
 * - Reads real mono PCM frames directly from `AudioBufferManager.getAsset(clip.assetId)`.
 * - Respects track mute/solo, track fader + volume automation, clip gain, clip trim
 *   (`sourceStartSec`..`sourceEndSec`), and exact timeline placement (`startTimeSec`).
 * - Detects contiguous vocal intervals above `thresholdDb` lasting `>= minSpeechMs`,
 *   merges short pauses `< holdMs`, and builds a smooth piecewise-linear attenuation
 *   envelope (`attackMs` -> `duckingDb` -> `holdMs` -> `releaseMs` -> `0 dB`).
 */
export function analyzeVoiceActivityAndDucking(
  project: MultitrackProject,
  bufferManager: AudioBufferManager,
): VoiceDuckingAnalysis {
  const cfg = project.ducking;
  const sourceTypes = new Set(cfg.sourceTrackTypes);

  const audibleVoiceTracks = project.tracks.filter(
    (t) =>
      sourceTypes.has(t.type as 'voice' | 'character') &&
      isTrackAudible(t, project.tracks),
  );
  const trackMap = new Map(audibleVoiceTracks.map((t) => [t.id, t]));

  const voiceClips = project.clips.filter((c) => trackMap.has(c.trackId));
  if (voiceClips.length === 0) {
    return {
      intervals: [],
      envelope: [{ timeSec: 0, gainLinear: 1, gainDb: 0 }],
      activeSpeechSec: 0,
      analyzedClipCount: 0,
    };
  }

  let maxVoiceEndSec = 0;
  for (const clip of voiceClips) {
    const end = getClipEndSec(clip);
    if (end > maxVoiceEndSec) maxVoiceEndSec = end;
  }
  if (maxVoiceEndSec <= 0.01) {
    return {
      intervals: [],
      envelope: [{ timeSec: 0, gainLinear: 1, gainDb: 0 }],
      activeSpeechSec: 0,
      analyzedClipCount: 0,
    };
  }

  const totalFrames = Math.max(1, Math.ceil(maxVoiceEndSec / VAD_HOP_SEC));
  // Accumulate real RMS energy (sum of mean-squared amplitudes) and peak across overlapping voice clips
  const frameEnergy = new Float32Array(totalFrames);
  const framePeak = new Float32Array(totalFrames);
  let analyzedClipCount = 0;

  for (const clip of voiceClips) {
    const track = trackMap.get(clip.trackId);
    if (!track) continue;
    const asset = bufferManager.getAsset(clip.assetId);
    if (!asset || asset.isDisposed() || asset.length === 0) continue;

    const pcm = asset.getMonoPreviewPcm();
    if (pcm.length === 0) continue;
    analyzedClipCount += 1;

    const sr = Math.max(8000, asset.sampleRate);
    const clipDur = getClipDurationSec(clip);
    if (clipDur <= 0.005) continue;

    const startFrame = Math.max(0, Math.floor(clip.startTimeSec / VAD_HOP_SEC));
    const endFrame = Math.min(
      totalFrames,
      Math.ceil((clip.startTimeSec + clipDur) / VAD_HOP_SEC),
    );
    const baseClipLinear = dbToLinear(clip.gainDb) * dbToLinear(track.volumeDb);

    for (let f = startFrame; f < endFrame; f++) {
      const fStartSec = f * VAD_HOP_SEC;
      const fEndSec = fStartSec + VAD_HOP_SEC;
      const localStart = Math.max(0, fStartSec - clip.startTimeSec);
      const localEnd = Math.min(clipDur, fEndSec - clip.startTimeSec);
      if (localEnd <= localStart) continue;

      const s0 = Math.max(
        0,
        Math.min(
          pcm.length - 1,
          Math.floor((clip.sourceStartSec + localStart) * sr),
        ),
      );
      const s1 = Math.max(
        s0 + 1,
        Math.min(pcm.length, Math.ceil((clip.sourceStartSec + localEnd) * sr)),
      );

      const autoDb = evaluateTrackAutomationDb(track, fStartSec);
      const gain = baseClipLinear * dbToLinear(autoDb);
      if (gain <= 1e-5) continue;

      let sumSq = 0;
      let peak = 0;
      const count = s1 - s0;
      for (let i = s0; i < s1; i++) {
        const s = pcm[i] * gain;
        const a = Math.abs(s);
        if (a > peak) peak = a;
        sumSq += s * s;
      }
      const meanSq = sumSq / Math.max(1, count);
      frameEnergy[f] += meanSq;
      if (peak > framePeak[f]) framePeak[f] = peak;
    }
  }

  const thresholdLin = dbToLinear(clampNum(cfg.thresholdDb, -65, -12));
  const minSpeechSec = Math.max(0.02, cfg.minSpeechMs / 1000);
  const holdSec = Math.max(0.02, cfg.holdMs / 1000);
  const attackSec = Math.max(0.008, cfg.attackMs / 1000);
  const releaseSec = Math.max(0.03, cfg.releaseMs / 1000);

  // Step 1: extract raw above-threshold intervals
  const rawIntervals: VoiceActivityInterval[] = [];
  let inSpeech = false;
  let speechStartFrame = 0;
  let accumEnergy = 0;
  let maxPeak = 0;
  let countFrames = 0;

  const flushRaw = (endFrame: number) => {
    if (!inSpeech) return;
    inSpeech = false;
    const startSec = speechStartFrame * VAD_HOP_SEC;
    const endSec = endFrame * VAD_HOP_SEC;
    const dur = endSec - startSec;
    if (dur >= minSpeechSec) {
      const avgRms = Math.sqrt(accumEnergy / Math.max(1, countFrames));
      rawIntervals.push({
        startSec,
        endSec,
        durationSec: dur,
        peakDb: linearToDb(maxPeak),
        avgRmsDb: linearToDb(avgRms),
      });
    }
    accumEnergy = 0;
    maxPeak = 0;
    countFrames = 0;
  };

  for (let f = 0; f < totalFrames; f++) {
    const rms = Math.sqrt(frameEnergy[f]);
    const isActive = rms >= thresholdLin || framePeak[f] >= thresholdLin * 2.2;
    if (isActive) {
      if (!inSpeech) {
        inSpeech = true;
        speechStartFrame = f;
        accumEnergy = 0;
        maxPeak = 0;
        countFrames = 0;
      }
      accumEnergy += frameEnergy[f];
      if (framePeak[f] > maxPeak) maxPeak = framePeak[f];
      countFrames += 1;
    } else {
      flushRaw(f);
    }
  }
  flushRaw(totalFrames);

  if (rawIntervals.length === 0) {
    return {
      intervals: [],
      envelope: [{ timeSec: 0, gainLinear: 1, gainDb: 0 }],
      activeSpeechSec: 0,
      analyzedClipCount,
    };
  }

  // Step 2: merge intervals separated by gaps shorter than `holdSec + attackSec`
  const merged: VoiceActivityInterval[] = [{ ...rawIntervals[0] }];
  const mergeGapSec = holdSec + attackSec * 0.5;
  for (let i = 1; i < rawIntervals.length; i++) {
    const cur = rawIntervals[i];
    const prev = merged[merged.length - 1];
    if (cur.startSec - prev.endSec <= mergeGapSec) {
      prev.endSec = Math.max(prev.endSec, cur.endSec);
      prev.durationSec = prev.endSec - prev.startSec;
      prev.peakDb = Math.max(prev.peakDb, cur.peakDb);
      prev.avgRmsDb = Math.max(prev.avgRmsDb, cur.avgRmsDb);
    } else {
      merged.push({ ...cur });
    }
  }

  // Step 3: construct clean monotonic piecewise-linear attenuation envelope
  const duckDb = clampNum(cfg.duckingDb, -30, -0.5);
  const duckLinear = dbToLinear(duckDb);
  const envelope: DuckingEnvelopePoint[] = [];

  const pushPoint = (timeSec: number, gainDb: number) => {
    const t = Math.max(0, timeSec);
    const lin = dbToLinear(gainDb);
    const last = envelope[envelope.length - 1];
    if (last && Math.abs(last.timeSec - t) < 0.002) {
      // Keep the deeper attenuation when two ramps meet closely
      if (gainDb < last.gainDb) {
        last.gainDb = gainDb;
        last.gainLinear = lin;
      }
      return;
    }
    envelope.push({ timeSec: t, gainLinear: lin, gainDb });
  };

  pushPoint(0, 0);

  for (let i = 0; i < merged.length; i++) {
    const seg = merged[i];
    const nextSeg = merged[i + 1];

    // Look-ahead attack ramp slightly before speech onset for transparent vocal clarity
    const rampStart = Math.max(0, seg.startSec - attackSec * 0.65);
    const duckReached = rampStart + attackSec;
    const holdEnd = seg.endSec + holdSec;
    const releaseEnd = holdEnd + releaseSec;

    const last = envelope[envelope.length - 1];
    if (!last || rampStart > last.timeSec + 0.002) {
      pushPoint(rampStart, last ? last.gainDb : 0);
    }
    pushPoint(duckReached, duckDb);
    pushPoint(holdEnd, duckDb);

    // If next speech interval starts before full release completes, interpolate partial recovery cleanly
    if (nextSeg) {
      const nextRampStart = Math.max(0, nextSeg.startSec - attackSec * 0.65);
      if (nextRampStart < releaseEnd) {
        if (nextRampStart > holdEnd + 0.004) {
          const frac = clampNum(
            (nextRampStart - holdEnd) / Math.max(0.005, releaseSec),
            0,
            1,
          );
          const partialDb = duckDb * (1 - frac);
          pushPoint(nextRampStart, partialDb);
        }
        continue;
      }
    }

    pushPoint(releaseEnd, 0);
  }

  const activeSpeechSec = merged.reduce((sum, it) => sum + it.durationSec, 0);
  void duckLinear;

  return {
    intervals: merged,
    envelope,
    activeSpeechSec,
    analyzedClipCount,
  };
}

/**
 * Evaluates linear gain `[0..1]` of a `DuckingEnvelopePoint[]` curve at `timeSec`.
 */
export function evaluateDuckingGainLinearAtTime(
  envelope: readonly DuckingEnvelopePoint[],
  timeSec: number,
): number {
  if (envelope.length === 0) return 1.0;
  if (timeSec <= envelope[0].timeSec) return envelope[0].gainLinear;
  const last = envelope[envelope.length - 1];
  if (timeSec >= last.timeSec) return last.gainLinear;

  for (let i = 0; i < envelope.length - 1; i++) {
    const a = envelope[i];
    const b = envelope[i + 1];
    if (timeSec >= a.timeSec && timeSec <= b.timeSec) {
      const span = Math.max(1e-6, b.timeSec - a.timeSec);
      const frac = (timeSec - a.timeSec) / span;
      return a.gainLinear + (b.gainLinear - a.gainLinear) * frac;
    }
  }
  return 1.0;
}
