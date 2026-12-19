import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioAsset } from '../audio/core/AudioAsset';
import {
  addMarker,
  createDefaultEditDocument,
  deleteRangeFromDocument,
  detectSilencesInDocument,
  getDocumentDurationSec,
  moveMarker,
  removeMarker,
  removeSilencesFromDocument,
  setRegionFades,
  splitDocumentAtTime,
  trimDocumentToRange,
  updateMarker,
} from '../audio/core/waveform/WaveformEditModel';
import { WaveformPeakPyramid } from '../audio/core/waveform/WaveformPeakPyramid';

function makeSpeechWithSilenceAsset(sampleRate = 16000): AudioAsset {
  // 0.5s tone + 0.5s silence + 0.5s tone = 1.5s total
  const len = Math.round(sampleRate * 1.5);
  const pcm = new Float32Array(len);
  const part = Math.round(sampleRate * 0.5);
  for (let i = 0; i < part; i++) {
    pcm[i] = 0.5 * Math.sin((2 * Math.PI * 300 * i) / sampleRate);
    pcm[part * 2 + i] = 0.5 * Math.sin((2 * Math.PI * 300 * i) / sampleRate);
  }
  return new AudioAsset({
    id: 'asset_wf_test',
    name: 'prueba_onda',
    origin: 'imported',
    sampleRate,
    channels: [pcm],
  });
}

test('WaveformEditModel trim, split, deleteRange, and fade clamping preserve immutable PCM reference', () => {
  const asset = makeSpeechWithSilenceAsset(16000);
  const originalCopy = asset.getOriginalChannelCopy(0);
  const doc0 = createDefaultEditDocument(asset);

  assert.equal(doc0.regions.length, 1);
  assert.ok(Math.abs(getDocumentDurationSec(doc0) - 1.5) < 0.001);

  // Split at 0.75s -> 2 regions referencing same assetId
  const splitDoc = splitDocumentAtTime(doc0, 0.75);
  assert.equal(splitDoc.regions.length, 2);
  assert.equal(splitDoc.regions[0].assetId, asset.id);
  assert.equal(splitDoc.regions[1].assetId, asset.id);
  assert.ok(Math.abs(getDocumentDurationSec(splitDoc) - 1.5) < 0.001);

  // Fade clamping ensures fadeIn + fadeOut <= region duration
  const fadedDoc = setRegionFades(splitDoc, splitDoc.regions[0].id, {
    fadeInSec: 2.0,
    fadeOutSec: 2.0,
    gainDb: 30, // clamped to +24 dB
  });
  const r0 = fadedDoc.regions[0];
  const r0Dur = (r0.sourceEndSample - r0.sourceStartSample) / fadedDoc.sampleRate;
  assert.ok(r0.fadeInSec + r0.fadeOutSec <= r0Dur + 1e-6);
  assert.equal(r0.gainDb, 24);

  // Trim to [0.2, 1.0] -> duration ~0.8s
  const trimmedDoc = trimDocumentToRange(doc0, 0.2, 1.0);
  assert.ok(Math.abs(getDocumentDurationSec(trimmedDoc) - 0.8) < 0.002);

  // Delete middle [0.5, 1.0] -> duration ~1.0s
  const deletedDoc = deleteRangeFromDocument(doc0, 0.5, 1.0);
  assert.ok(Math.abs(getDocumentDurationSec(deletedDoc) - 1.0) < 0.002);

  // Original AudioAsset PCM must remain completely unchanged
  assert.deepEqual(asset.getOriginalChannelCopy(0), originalCopy);
});

test('WaveformEditModel marker CRUD maintains sorted order and bounds', () => {
  const asset = makeSpeechWithSilenceAsset(16000);
  const doc0 = createDefaultEditDocument(asset);

  const added1 = addMarker(doc0, { timeSec: 1.1, label: 'Final', kind: 'cue' });
  const added2 = addMarker(added1.document, { timeSec: 0.3, label: 'Inicio', kind: 'note' });
  assert.equal(added2.document.markers.length, 2);
  assert.equal(added2.document.markers[0].label, 'Inicio');
  assert.equal(added2.document.markers[1].label, 'Final');

  const updated = updateMarker(added2.document, added2.marker.id, {
    label: 'Arranque',
  });
  assert.equal(updated.markers[0].label, 'Arranque');

  const moved = moveMarker(updated, added2.marker.id, 99.0);
  assert.ok(Math.abs(moved.markers[1].timeSec - 1.5) < 0.001);

  const removed = removeMarker(moved, added1.marker.id);
  assert.equal(removed.markers.length, 1);
  assert.equal(removed.markers[0].id, added2.marker.id);
});

test('detectSilencesInDocument and removeSilencesFromDocument excise real PCM silence non-destructively', () => {
  const asset = makeSpeechWithSilenceAsset(16000);
  const doc0 = createDefaultEditDocument(asset);

  const silences = detectSilencesInDocument(doc0, asset, {
    thresholdDb: -40,
    minSilenceMs: 250,
    paddingMs: 40,
  });
  assert.equal(silences.length, 1);
  assert.ok(silences[0].startSec > 0.45 && silences[0].endSec < 1.05);

  const removed = removeSilencesFromDocument(doc0, asset, {
    thresholdDb: -40,
    minSilenceMs: 250,
    paddingMs: 40,
    microFadeMs: 8,
  });
  assert.equal(removed.removedCount, 1);
  assert.ok(removed.removedSec > 0.3);
  assert.ok(getDocumentDurationSec(removed.document) < 1.2);
  assert.ok(removed.document.regions.length >= 2);
  for (const r of removed.document.regions) {
    assert.equal(r.assetId, asset.id);
  }
});

test('WaveformPeakPyramid computes exact min, max, and rms summaries across levels', () => {
  const len = 4096;
  const pcm = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    pcm[i] = i % 2 === 0 ? 0.5 : -0.5;
  }
  const asset = new AudioAsset({
    id: 'asset_pyr',
    name: 'pyr',
    origin: 'imported',
    sampleRate: 16000,
    channels: [pcm],
  });
  const pyramid = new WaveformPeakPyramid(asset);
  assert.ok(pyramid.getLevels().length >= 5);

  const summary = pyramid.queryRangeSummary(0, len);
  assert.ok(Math.abs(summary.min - -0.5) < 1e-5);
  assert.ok(Math.abs(summary.max - 0.5) < 1e-5);
  assert.ok(Math.abs(summary.rms - 0.5) < 1e-5);
  assert.equal(pyramid.pickLevelForSamplesPerPixel(1), null);
  assert.ok(pyramid.pickLevelForSamplesPerPixel(128) !== null);

  pyramid.dispose();
  assert.equal(pyramid.isDisposed(), true);
});
