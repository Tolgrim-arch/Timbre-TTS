import test from 'node:test';
import assert from 'node:assert/strict';
import {
  measureLoudnessBs1770,
  verifyBs1770Compliance,
} from '../audio/core/dsp/loudnessBs1770';
import { applyLoudnessNormalizationAndLimiting } from '../audio/core/dsp/loudnessNormalizer';

function makeSine(
  freqHz: number,
  amplitude: number,
  sampleRate: number,
  durationSec: number,
  phaseRad = 0,
): Float32Array {
  const len = Math.max(1, Math.round(sampleRate * durationSec));
  const out = new Float32Array(len);
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  for (let i = 0; i < len; i++) {
    out[i] = amplitude * Math.sin(phaseRad + omega * i);
  }
  return out;
}

test('verifyBs1770Compliance passes all ITU-R BS.1770-4 calibration cases within tolerance', () => {
  const report = verifyBs1770Compliance();
  assert.equal(report.passed, true, `Expected compliance pass, max error ${report.maxAbsErrorLu}`);
  assert.ok(report.maxAbsErrorLu <= 0.15, `Expected maxAbsErrorLu <= 0.15, got ${report.maxAbsErrorLu}`);
  assert.ok(report.cases.length >= 5);
  for (const c of report.cases) {
    assert.equal(c.passed, true, `Calibration case failed: ${c.id} (delta=${c.delta})`);
  }
});

test('1 kHz -20 dBFS stereo sine measures -20.00 LUFS ± 0.15 LU at 48 kHz and 44.1 kHz', () => {
  const amp = Math.pow(10, -20 / 20);
  for (const sr of [48000, 44100]) {
    const ch = makeSine(1000, amp, sr, 3.0);
    const report = measureLoudnessBs1770([ch, new Float32Array(ch)], sr);
    assert.notEqual(report.integratedLufs, null);
    assert.ok(
      Math.abs((report.integratedLufs ?? 0) - -20.0) <= 0.15,
      `At ${sr} Hz expected -20 LUFS ± 0.15, got ${report.integratedLufs}`,
    );
    assert.ok(report.maxMomentaryLufs !== null);
    assert.ok(report.maxShortTermLufs !== null);
  }
});

test('silence and sub-gate signals (< -70 LKFS) return null integratedLufs', () => {
  const silent = new Float32Array(48000 * 2);
  const silentReport = measureLoudnessBs1770([silent], 48000);
  assert.equal(silentReport.integratedLufs, null);
  assert.equal(silentReport.samplePeakDbfs, -Infinity);
  assert.equal(silentReport.truePeakDbtp, -Infinity);

  // -80 dBFS sine sits strictly below -70 LKFS absolute gate
  const subGateAmp = Math.pow(10, -80 / 20);
  const subGate = makeSine(1000, subGateAmp, 48000, 2.0);
  const subGateReport = measureLoudnessBs1770([subGate], 48000);
  assert.equal(subGateReport.integratedLufs, null);
  assert.equal(subGateReport.absoluteGatedBlocks, 0);
});

test('4x oversampled True Peak catches inter-sample peaks at fs/4 shifted by pi/4', () => {
  const wave = makeSine(12000, 1.0, 48000, 0.05, Math.PI / 4);
  const report = measureLoudnessBs1770([wave], 48000);
  assert.ok(report.samplePeakDbfs < -2.9, `Expected sample peak ~ -3.01 dBFS, got ${report.samplePeakDbfs}`);
  assert.ok(Math.abs(report.truePeakDbtp - 0.0) <= 0.2, `Expected true peak ~ 0.0 dBTP, got ${report.truePeakDbtp}`);
});

test('applyLoudnessNormalizationAndLimiting enforces ceiling without clipping or mutating input', () => {
  const sampleRate = 48000;
  // Use hot 1.35 amplitude so the -1.0 dBFS brickwall limiter genuinely engages
  const src = makeSine(440, 1.35, sampleRate, 1.5);
  const snapshot = new Float32Array(src);

  const res = applyLoudnessNormalizationAndLimiting([src], sampleRate, {
    normalizationEnabled: false,
    targetLufs: -16,
    peakLimiterEnabled: true,
    peakCeilingDb: -1.0,
    limiterReleaseMs: 65,
  });

  // Original input must remain strictly untouched
  assert.deepEqual(src, snapshot);
  assert.ok(
    res.maxLimiterGrDb > 2.0,
    `Expected brickwall limiter GR > 2.0 dB, got ${res.maxLimiterGrDb}`,
  );

  const ceilingLin = Math.pow(10, -1.0 / 20);
  let maxAbs = 0;
  for (let i = 0; i < res.channels[0].length; i++) {
    const s = res.channels[0][i];
    assert.ok(Number.isFinite(s), 'Output contains non-finite sample');
    const a = Math.abs(s);
    if (a > maxAbs) maxAbs = a;
  }
  assert.ok(
    maxAbs <= ceilingLin + 1e-5,
    `Expected sample peak <= ${ceilingLin.toFixed(5)}, got ${maxAbs.toFixed(5)}`,
  );
  assert.ok(res.after.samplePeakDbfs <= -0.99);
});
