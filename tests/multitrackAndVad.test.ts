import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioAsset } from '../audio/core/AudioAsset';
import type { AudioBufferManager } from '../audio/core/AudioBufferManager';
import {
  addClipFromAsset,
  computeTrackCrossfades,
  createDefaultMultitrackProject,
  duplicateClip,
  getClipDurationSec,
  replaceClipAudio,
  snapTime,
  splitClipAtTime,
  trimClipLeft,
  trimClipRight,
  updateClip,
} from '../audio/core/multitrack/multitrackModel';
import {
  analyzeVoiceActivityAndDucking,
  evaluateDuckingGainLinearAtTime,
} from '../audio/core/multitrack/voiceActivityDetector';

function makeAsset(
  id: string,
  pcm: Float32Array,
  sampleRate = 16000,
): AudioAsset {
  return new AudioAsset({
    id,
    name: id,
    origin: 'imported',
    sampleRate,
    channels: [pcm],
  });
}

test('multitrack clip trim, split, duplicate, and non-destructive replaceClipAudio preserve position/track/effects', () => {
  const sr = 16000;
  const asset1 = makeAsset('a1', new Float32Array(sr * 2).fill(0.3), sr);
  const asset2 = makeAsset('a2', new Float32Array(sr * 3).fill(0.2), sr);

  let proj = createDefaultMultitrackProject('Escena Test');
  const voiceTrack = proj.tracks.find((t) => t.type === 'voice')!;

  const added = addClipFromAsset(proj, voiceTrack.id, asset1, 1.0, {
    name: 'Diálogo 1',
    gainDb: -2,
    fadeInSec: 0.05,
    fadeOutSec: 0.08,
  });
  proj = added.project;

  // Toggle reverb on clip to verify preservation during replaceClipAudio
  const customChain = {
    ...added.clip.effectChain,
    modules: added.clip.effectChain.modules.map((m) =>
      m.type === 'reverb' ? { ...m, enabled: true } : m,
    ),
  };
  proj = updateClip(proj, added.clip.id, { effectChain: customChain });

  // Trim left (+0.25s) and right (-0.25s) -> 1.5s clip at 1.25s
  proj = trimClipLeft(proj, added.clip.id, 1.25, asset1.durationSec);
  proj = trimClipRight(proj, added.clip.id, 2.75, asset1.durationSec);
  const trimmed = proj.clips.find((c) => c.id === added.clip.id)!;
  assert.ok(Math.abs(trimmed.startTimeSec - 1.25) < 0.001);
  assert.ok(Math.abs(getClipDurationSec(trimmed) - 1.5) < 0.001);

  // Split at 2.0s -> 2 clips sharing asset1
  const splitRes = splitClipAtTime(proj, added.clip.id, 2.0);
  proj = splitRes.project;
  assert.equal(proj.clips.length, 2);
  assert.ok(splitRes.rightClip);
  assert.equal(splitRes.rightClip!.assetId, 'a1');

  // Duplicate
  const dupRes = duplicateClip(proj, added.clip.id);
  proj = dupRes.project;
  assert.equal(proj.clips.length, 3);
  assert.ok(dupRes.duplicatedClip);
  assert.equal(dupRes.duplicatedClip!.assetId, 'a1');

  // Non-destructive audio replacement keeps track, startTimeSec, gainDb, fades, and enabled reverb
  proj = replaceClipAudio(proj, added.clip.id, asset2);
  const replaced = proj.clips.find((c) => c.id === added.clip.id)!;
  assert.equal(replaced.assetId, 'a2');
  assert.equal(replaced.trackId, voiceTrack.id);
  assert.ok(Math.abs(replaced.startTimeSec - 1.25) < 0.001);
  assert.equal(replaced.gainDb, -2);
  assert.equal(
    replaced.effectChain.modules.find((m) => m.type === 'reverb')?.enabled,
    true,
  );
});

test('computeTrackCrossfades detects overlapping clip windows on same track', () => {
  const sr = 16000;
  const asset = makeAsset('xf_a', new Float32Array(sr * 2), sr);
  let proj = createDefaultMultitrackProject('XF');
  const voiceTrack = proj.tracks[0];

  proj = addClipFromAsset(proj, voiceTrack.id, asset, 0.0).project;
  proj = addClipFromAsset(proj, voiceTrack.id, asset, 1.5).project;

  const xfs = computeTrackCrossfades(proj.clips, voiceTrack.id, 'equal_power');
  assert.equal(xfs.length, 1);
  assert.ok(Math.abs(xfs[0].overlapStartSec - 1.5) < 0.001);
  assert.ok(Math.abs(xfs[0].overlapEndSec - 2.0) < 0.001);
  assert.ok(Math.abs(xfs[0].durationSec - 0.5) < 0.001);
});

test('snapTime snaps to nearest clip edge or grid inside threshold', () => {
  const snappedEdge = snapTime(
    2.03,
    { clipEdgesSec: [2.0], gridStepSec: 0.25 },
    0.08,
  );
  assert.equal(snappedEdge.snappedSec, 2.0);
  assert.equal(snappedEdge.snapGuideSec, 2.0);

  const unsnapped = snapTime(2.13, { gridStepSec: 0.5 }, 0.05);
  assert.equal(unsnapped.snappedSec, 2.13);
  assert.equal(unsnapped.snapGuideSec, null);
});

test('analyzeVoiceActivityAndDucking detects real PCM speech intervals and builds attenuation envelope', () => {
  const sr = 16000;
  const pcm = new Float32Array(sr * 3);
  // Active speech tone between 1.0s and 2.0s only
  for (let i = sr; i < sr * 2; i++) {
    pcm[i] = 0.4 * Math.sin((2 * Math.PI * 250 * i) / sr);
  }
  const asset = makeAsset('vad_voice', pcm, sr);
  const assets = new Map<string, AudioAsset>([[asset.id, asset]]);
  const mockBuf = {
    getAsset: (id: string) => assets.get(id),
  } as unknown as AudioBufferManager;

  let proj = createDefaultMultitrackProject('VAD Test');
  const voiceTrack = proj.tracks.find((t) => t.type === 'voice')!;
  proj = addClipFromAsset(proj, voiceTrack.id, asset, 0.0).project;

  const analysis = analyzeVoiceActivityAndDucking(proj, mockBuf);
  assert.equal(analysis.analyzedClipCount, 1);
  assert.equal(analysis.intervals.length, 1);
  assert.ok(analysis.intervals[0].startSec >= 0.9 && analysis.intervals[0].startSec <= 1.1);
  assert.ok(analysis.intervals[0].endSec >= 1.9 && analysis.intervals[0].endSec <= 2.1);

  // Gain before speech ~ 1.0 (0 dB), gain during speech attenuated (~ -10 dB = ~0.316)
  const gainBefore = evaluateDuckingGainLinearAtTime(analysis.envelope, 0.2);
  const gainDuring = evaluateDuckingGainLinearAtTime(analysis.envelope, 1.5);
  assert.ok(gainBefore > 0.95);
  assert.ok(gainDuring < 0.4, `Expected ducked gain < 0.4, got ${gainDuring}`);
});
