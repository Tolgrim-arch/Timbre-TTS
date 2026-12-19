import React, { useEffect, useRef, useState } from 'react';
import {
  AnalyzerTapMode,
  ChainParitySummary,
  FftSizeOption,
  getAudioCore,
} from '../audio/core';
import { THEME } from '../constants';
import { useI18n } from '../i18n';
import { DESIGN_TOKENS } from '../styles/designTokens';
import { clamp, gameAudio } from '../utils/helper';
import { InfoHint } from './ui';

export interface AudioMonitorPanelProps {
  isPlaying: boolean;
  paritySummary: ChainParitySummary;
  compact?: boolean;
  onClose?: () => void;
}

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const LOG_MIN = Math.log10(MIN_FREQ);
const LOG_MAX = Math.log10(MAX_FREQ);
const MIN_FFT_DB = -90;
const MAX_FFT_DB = 0;

function dbToBarPct(db: number, minDb = -60, maxDb = 0): number {
  if (!Number.isFinite(db) || db <= minDb) return 0;
  return clamp(((db - minDb) / (maxDb - minDb)) * 100, 0, 100);
}

/**
 * Real-Time Audio Monitoring Suite for Timbre TTS.
 *
 * Uses the single shared `AudioContext` via `AudioCore.analyzer` + `AudioCore.transport`:
 * - Dual Pre-FX (Entrada) & Post-FX (Salida) real Peak dBFS + RMS dBFS meters with
 *   smooth ballistic falloff and 1.5 s peak-hold ticks.
 * - Latched muted-red (`#C46666`) `CLIP` indicator (`>= -0.05 dBFS`) + clipped sample counter.
 * - Crisp Canvas 2D logarithmic FFT Frequency Spectrum (`20 Hz – 20 kHz`, `-90..0 dB`)
 *   with selectable FFT size (`1024/2048/4096`), smoothing, Pre/Post tap, Peak-Hold trace,
 *   and interactive frequency cursor readout on hover.
 * - Real Gain Reduction (`GR`) meter (amber `#C9A25B`) combining Compressor, Limiter,
 *   De-esser, and Noise Gate telemetry + Max GR Hold.
 * - Live ↔ Offline Export DSP chain parity confirmation badge.
 */
export const AudioMonitorPanel: React.FC<AudioMonitorPanelProps> = ({
  isPlaying,
  paritySummary,
  compact = false,
  onClose,
}) => {
  const { locale, t, tr } = useI18n();
  const audioCore = getAudioCore();
  const [fftSize, setFftSize] = useState<FftSizeOption>(() =>
    audioCore.analyzer.getFftSize(),
  );
  const [tapMode, setTapMode] = useState<AnalyzerTapMode>('post');
  const [smoothing, setSmoothing] = useState<number>(() =>
    audioCore.analyzer.getFftSmoothing(),
  );
  const [showPeakHold, setShowPeakHold] = useState<boolean>(true);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const peakHoldBinsRef = useRef<Float32Array>(new Float32Array(0));
  const hoverPosRef = useRef<{ x: number; y: number } | null>(null);

  // High-frequency 60 FPS DOM refs (zero React re-renders per frame)
  const inPeakBarRef = useRef<HTMLDivElement>(null);
  const inRmsBarRef = useRef<HTMLDivElement>(null);
  const inHoldTickRef = useRef<HTMLDivElement>(null);
  const inPeakTxtRef = useRef<HTMLSpanElement>(null);
  const inRmsTxtRef = useRef<HTMLSpanElement>(null);

  const outPeakBarRef = useRef<HTMLDivElement>(null);
  const outRmsBarRef = useRef<HTMLDivElement>(null);
  const outHoldTickRef = useRef<HTMLDivElement>(null);
  const outPeakTxtRef = useRef<HTMLSpanElement>(null);
  const outRmsTxtRef = useRef<HTMLSpanElement>(null);

  const clipLedBtnRef = useRef<HTMLButtonElement>(null);
  const clipCountTxtRef = useRef<HTMLSpanElement>(null);

  const grBarRef = useRef<HTMLDivElement>(null);
  const grHoldTickRef = useRef<HTMLDivElement>(null);
  const grTotalTxtRef = useRef<HTMLSpanElement>(null);
  const grMaxTxtRef = useRef<HTMLSpanElement>(null);
  const grCompTxtRef = useRef<HTMLSpanElement>(null);
  const grLimTxtRef = useRef<HTMLSpanElement>(null);
  const grDeTxtRef = useRef<HTMLSpanElement>(null);
  const grGateTxtRef = useRef<HTMLSpanElement>(null);

  // Ballistic smoothed display values
  const ballisticRef = useRef({
    inPeak: -96,
    inRms: -96,
    outPeak: -96,
    outRms: -96,
    totalGr: 0,
  });

  const configRef = useRef({
    tapMode,
    showPeakHold,
    isPlaying,
    locale,
    t,
    tr,
  });
  configRef.current = { tapMode, showPeakHold, isPlaying, locale, t, tr };

  const handleChangeFftSize = (nextSize: FftSizeOption) => {
    setFftSize(nextSize);
    audioCore.analyzer.setFftSize(nextSize);
    peakHoldBinsRef.current = new Float32Array(0);
    gameAudio.playCrispClick();
  };

  const handleChangeSmoothing = (nextVal: number) => {
    setSmoothing(nextVal);
    audioCore.analyzer.setFftSmoothing(nextVal);
  };

  const handleResetClip = () => {
    audioCore.analyzer.resetClipLatch();
    gameAudio.playCrispClick();
  };

  const handleResetPeakHolds = () => {
    audioCore.analyzer.resetPeakHolds();
    peakHoldBinsRef.current = new Float32Array(0);
    gameAudio.playCrispClick();
  };

  useEffect(() => {
    let rafId = 0;
    let lastTimeMs = performance.now();

    const drawSpectrum = (nowMs: number, dtSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(180, Math.floor(rect.width));
      const height = Math.max(compact ? 92 : 114, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const padL = 30;
      const padR = 10;
      const padT = 10;
      const padB = 18;
      const usableW = Math.max(1, width - padL - padR);
      const usableH = Math.max(1, height - padT - padB);

      const freqToX = (f: number) =>
        padL +
        ((Math.log10(clamp(f, MIN_FREQ, MAX_FREQ)) - LOG_MIN) /
          (LOG_MAX - LOG_MIN)) *
          usableW;
      const xToFreq = (x: number) =>
        Math.pow(
          10,
          LOG_MIN + clamp((x - padL) / usableW, 0, 1) * (LOG_MAX - LOG_MIN),
        );
      const dbToY = (db: number) =>
        padT +
        ((MAX_FFT_DB - clamp(db, MIN_FFT_DB, MAX_FFT_DB)) /
          (MAX_FFT_DB - MIN_FFT_DB)) *
          usableH;
      const yToDb = (y: number) =>
        MAX_FFT_DB - clamp((y - padT) / usableH, 0, 1) * (MAX_FFT_DB - MIN_FFT_DB);

      // Deep studio well
      ctx.fillStyle = DESIGN_TOKENS.canvasBg;
      ctx.fillRect(0, 0, width, height);

      // Vertical frequency grid (20 Hz - 20 kHz)
      const gridFreqs = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
      ctx.lineWidth = 1;
      ctx.font = `10px ${DESIGN_TOKENS.fontMono}`;
      ctx.textAlign = 'center';
      for (const f of gridFreqs) {
        const x = Math.round(freqToX(f)) + 0.5;
        ctx.strokeStyle = DESIGN_TOKENS.canvasGrid;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, height - padB);
        ctx.stroke();

        ctx.fillStyle = DESIGN_TOKENS.textTertiary;
        const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
        if (x > padL + 8 && x < width - 6) {
          ctx.fillText(lbl, x, height - 5);
        }
      }

      // Horizontal dB grid (-90 dB to 0 dB)
      const gridDbs = [-72, -48, -24, -12, 0];
      ctx.textAlign = 'right';
      for (const db of gridDbs) {
        const y = Math.round(dbToY(db)) + 0.5;
        ctx.strokeStyle = db === 0 ? DESIGN_TOKENS.canvasGridZero : DESIGN_TOKENS.canvasGrid;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(width - padR, y);
        ctx.stroke();
        ctx.fillStyle = DESIGN_TOKENS.textTertiary;
        ctx.fillText(`${db}`, padL - 4, y + 3);
      }

      // Real-time FFT spectrum curve
      const { tapMode: tap, showPeakHold: peakOn, isPlaying: playing } =
        configRef.current;
      const floatBins = audioCore.analyzer.getFloatFrequencyData(tap);
      const binCount = floatBins.length;
      const sr = audioCore.buffers.getSampleRate() || 48000;

      if (binCount > 8) {
        if (peakHoldBinsRef.current.length !== binCount) {
          peakHoldBinsRef.current = new Float32Array(binCount).fill(MIN_FFT_DB);
        }
        const holdBins = peakHoldBinsRef.current;
        const binHz = sr / 2 / binCount;
        const decayPerFrame = dtSec * 14; // gentle ~14 dB/s peak-hold release

        // Sample across pixel columns for ultra-crisp logarithmic density without jagged aliasing
        const cols = Math.min(240, Math.max(80, Math.floor(usableW / 2)));
        const curveX = new Float32Array(cols);
        const curveY = new Float32Array(cols);
        const holdY = new Float32Array(cols);

        for (let i = 0; i < binCount; i++) {
          const val = playing && Number.isFinite(floatBins[i])
            ? clamp(floatBins[i], MIN_FFT_DB, MAX_FFT_DB)
            : MIN_FFT_DB;
          if (val > holdBins[i]) {
            holdBins[i] = val;
          } else {
            holdBins[i] = Math.max(MIN_FFT_DB, holdBins[i] - decayPerFrame);
          }
        }

        for (let c = 0; c < cols; c++) {
          const frac = c / (cols - 1);
          const f = Math.pow(10, LOG_MIN + frac * (LOG_MAX - LOG_MIN));
          const fNext = Math.pow(
            10,
            LOG_MIN + Math.min(1, (c + 1) / (cols - 1)) * (LOG_MAX - LOG_MIN),
          );
          const b0 = clamp(Math.floor(f / binHz), 1, binCount - 1);
          const b1 = clamp(Math.ceil(fNext / binHz), b0, binCount - 1);

          let maxDb = MIN_FFT_DB;
          let maxHold = MIN_FFT_DB;
          for (let b = b0; b <= b1; b++) {
            const v = playing && Number.isFinite(floatBins[b])
              ? clamp(floatBins[b], MIN_FFT_DB, MAX_FFT_DB)
              : MIN_FFT_DB;
            if (v > maxDb) maxDb = v;
            if (holdBins[b] > maxHold) maxHold = holdBins[b];
          }
          curveX[c] = padL + frac * usableW;
          curveY[c] = dbToY(maxDb);
          holdY[c] = dbToY(maxHold);
        }

        // Flat matte desaturated spectrum fill (no decorative gradients)
        ctx.beginPath();
        ctx.moveTo(padL, height - padB);
        for (let c = 0; c < cols; c++) {
          ctx.lineTo(curveX[c], curveY[c]);
        }
        ctx.lineTo(width - padR, height - padB);
        ctx.closePath();

        ctx.fillStyle =
          tap === 'pre'
            ? 'rgba(111, 147, 168, 0.18)'
            : 'rgba(126, 154, 132, 0.20)';
        ctx.fill();

        // Crisp live spectrum stroke
        ctx.beginPath();
        for (let c = 0; c < cols; c++) {
          if (c === 0) ctx.moveTo(curveX[c], curveY[c]);
          else ctx.lineTo(curveX[c], curveY[c]);
        }
        ctx.strokeStyle = tap === 'pre' ? THEME.importedLight : THEME.accentLight;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Optional Peak-Hold trace
        if (peakOn) {
          ctx.beginPath();
          for (let c = 0; c < cols; c++) {
            if (c === 0) ctx.moveTo(curveX[c], holdY[c]);
            else ctx.lineTo(curveX[c], holdY[c]);
          }
          ctx.strokeStyle =
            tap === 'pre'
              ? 'rgba(151, 184, 204, 0.42)'
              : 'rgba(201, 162, 91, 0.55)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Interactive hover frequency + dB cursor
      const hover = hoverPosRef.current;
      if (
        hover &&
        hover.x >= padL &&
        hover.x <= width - padR &&
        hover.y >= padT &&
        hover.y <= height - padB
      ) {
        const hz = xToFreq(hover.x);
        const db = yToDb(hover.y);

        ctx.strokeStyle = 'rgba(230, 234, 239, 0.28)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(hover.x, padT);
        ctx.lineTo(hover.x, height - padB);
        ctx.moveTo(padL, hover.y);
        ctx.lineTo(width - padR, hover.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const loc = configRef.current.locale;
        const dbFmt = new Intl.NumberFormat(loc, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        });
        const intFmt = new Intl.NumberFormat(loc, { maximumFractionDigits: 0 });
        const khzFmt = new Intl.NumberFormat(loc, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 2,
        });
        const freqLbl =
          hz >= 1000
            ? `${khzFmt.format(hz / 1000)} kHz`
            : `${intFmt.format(Math.round(hz))} Hz`;
        const badge = `${freqLbl} · ${dbFmt.format(db)} dB`;
        ctx.font = '600 9.5px JetBrains Mono, monospace';
        const tw = ctx.measureText(badge).width + 10;
        const bx = clamp(hover.x + 8, padL + 2, width - padR - tw - 2);
        const by = clamp(hover.y - 20, padT + 2, height - padB - 18);
        ctx.fillStyle = 'rgba(18, 20, 23, 0.9)';
        ctx.fillRect(bx, by, tw, 16);
        ctx.strokeStyle = THEME.accentMuted;
        ctx.strokeRect(bx + 0.5, by + 0.5, tw - 1, 15);
        ctx.fillStyle = THEME.textPrimary;
        ctx.textAlign = 'left';
        ctx.fillText(badge, bx + 5, by + 11);
      }

      // Subtle standby label when stopped
      if (!playing && nowMs > 0) {
        ctx.fillStyle = 'rgba(164, 174, 188, 0.48)';
        ctx.font = '10px JetBrains Mono, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(
          configRef.current.t('mon.spectrumLabel', {
            fft: audioCore.analyzer.getFftSize(),
            tap:
              tap === 'pre'
                ? configRef.current.t('mon.pre')
                : configRef.current.t('mon.post'),
          }),
          width - padR - 4,
          padT + 10,
        );
      }
    };

    const tick = (nowMs: number) => {
      const dtSec = clamp((nowMs - lastTimeMs) / 1000, 0.001, 0.06);
      lastTimeMs = nowMs;

      if (typeof document === 'undefined' || !document.hidden) {
        const { locale: loc, t: tFn, tr: trFn } = configRef.current;
        const dbFmt = new Intl.NumberFormat(loc, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        });
        const intFmt = new Intl.NumberFormat(loc, { maximumFractionDigits: 0 });
        const fmtDb = (db: number) => {
          if (!Number.isFinite(db) || db <= -89) return '-∞ dB';
          return `${db > 0 ? '+' : ''}${dbFmt.format(db)} dB`;
        };
        const snap = audioCore.getMonitorSnapshot();
        const bal = ballisticRef.current;

        // Fast attack, smooth ballistic falloff (~28 dB/s)
        const fallDb = dtSec * 32;
        bal.inPeak =
          snap.inputPeakDb >= bal.inPeak
            ? snap.inputPeakDb
            : Math.max(snap.inputPeakDb, bal.inPeak - fallDb);
        bal.inRms =
          snap.inputRmsDb >= bal.inRms
            ? snap.inputRmsDb
            : Math.max(snap.inputRmsDb, bal.inRms - fallDb * 0.75);
        bal.outPeak =
          snap.outputPeakDb >= bal.outPeak
            ? snap.outputPeakDb
            : Math.max(snap.outputPeakDb, bal.outPeak - fallDb);
        bal.outRms =
          snap.outputRmsDb >= bal.outRms
            ? snap.outputRmsDb
            : Math.max(snap.outputRmsDb, bal.outRms - fallDb * 0.75);
        bal.totalGr =
          snap.totalGrDb <= bal.totalGr
            ? snap.totalGrDb
            : Math.min(snap.totalGrDb, bal.totalGr + dtSec * 24);

        // Update Pre-FX Entrada bars
        if (inPeakBarRef.current) {
          inPeakBarRef.current.style.width = `${dbToBarPct(bal.inPeak).toFixed(1)}%`;
        }
        if (inRmsBarRef.current) {
          inRmsBarRef.current.style.width = `${dbToBarPct(bal.inRms).toFixed(1)}%`;
        }
        if (inHoldTickRef.current) {
          const holdPct = dbToBarPct(snap.inputPeakHoldDb);
          inHoldTickRef.current.style.left = `${holdPct.toFixed(1)}%`;
          inHoldTickRef.current.style.opacity = holdPct > 1 ? '1' : '0';
        }
        if (inPeakTxtRef.current) {
          inPeakTxtRef.current.textContent = fmtDb(snap.inputPeakDb);
        }
        if (inRmsTxtRef.current) {
          inRmsTxtRef.current.textContent = fmtDb(snap.inputRmsDb);
        }

        // Update Post-FX Salida bars
        if (outPeakBarRef.current) {
          const pct = dbToBarPct(bal.outPeak);
          outPeakBarRef.current.style.width = `${pct.toFixed(1)}%`;
          outPeakBarRef.current.style.backgroundColor =
            bal.outPeak >= -0.05
              ? THEME.dangerRed
              : bal.outPeak > -3
                ? THEME.warningAmber
                : THEME.accentPrimary;
        }
        if (outRmsBarRef.current) {
          outRmsBarRef.current.style.width = `${dbToBarPct(bal.outRms).toFixed(1)}%`;
        }
        if (outHoldTickRef.current) {
          const holdPct = dbToBarPct(snap.outputPeakHoldDb);
          outHoldTickRef.current.style.left = `${holdPct.toFixed(1)}%`;
          outHoldTickRef.current.style.opacity = holdPct > 1 ? '1' : '0';
          outHoldTickRef.current.style.backgroundColor =
            snap.outputPeakHoldDb >= -0.05 ? THEME.dangerRed : THEME.accentLight;
        }
        if (outPeakTxtRef.current) {
          outPeakTxtRef.current.textContent = fmtDb(snap.outputPeakDb);
          outPeakTxtRef.current.style.color =
            snap.outputPeakDb >= -0.05
              ? THEME.dangerRed
              : snap.outputPeakDb > -3
                ? THEME.warningAmber
                : THEME.accentLight;
        }
        if (outRmsTxtRef.current) {
          outRmsTxtRef.current.textContent = fmtDb(snap.outputRmsDb);
        }

        // Update Latched CLIP LED
        if (clipLedBtnRef.current) {
          const lit = snap.clipLatched || snap.isCurrentlyClipping;
          clipLedBtnRef.current.style.backgroundColor = lit
            ? 'rgba(196, 102, 102, 0.24)'
            : THEME.bgDeep;
          clipLedBtnRef.current.style.borderColor = lit
            ? THEME.dangerRed
            : THEME.borderSubtle;
          clipLedBtnRef.current.style.color = lit
            ? THEME.dangerRed
            : THEME.textMuted;
        }
        if (clipCountTxtRef.current) {
          clipCountTxtRef.current.textContent =
            snap.totalClippedSamples > 0
              ? tFn('mon.clipped', {
                  count: intFmt.format(snap.totalClippedSamples),
                })
              : tFn('mon.clipping');
        }

        // Update Gain Reduction (GR) meter & per-stage breakdown
        const grMaxRange = 24;
        if (grBarRef.current) {
          const grPct = clamp((Math.abs(bal.totalGr) / grMaxRange) * 100, 0, 100);
          grBarRef.current.style.width = `${grPct.toFixed(1)}%`;
        }
        if (grHoldTickRef.current) {
          const holdPct = clamp(
            (Math.abs(snap.maxGrHoldDb) / grMaxRange) * 100,
            0,
            100,
          );
          grHoldTickRef.current.style.right = `${holdPct.toFixed(1)}%`;
          grHoldTickRef.current.style.opacity = holdPct > 1 ? '1' : '0';
        }
        if (grTotalTxtRef.current) {
          grTotalTxtRef.current.textContent = `${dbFmt.format(snap.totalGrDb)} dB`;
        }
        if (grMaxTxtRef.current) {
          grMaxTxtRef.current.textContent = `${trFn('Máx.', 'Max')} ${dbFmt.format(snap.maxGrHoldDb)} dB`;
        }
        if (grCompTxtRef.current) {
          grCompTxtRef.current.textContent = `${dbFmt.format(snap.compressorGrDb)} dB`;
        }
        if (grLimTxtRef.current) {
          grLimTxtRef.current.textContent = `${dbFmt.format(snap.limiterGrDb)} dB`;
        }
        if (grDeTxtRef.current) {
          grDeTxtRef.current.textContent = `${dbFmt.format(snap.deEsserGrDb)} dB`;
        }
        if (grGateTxtRef.current) {
          grGateTxtRef.current.textContent = `${dbFmt.format(snap.noiseGateGrDb)} dB`;
        }

        drawSpectrum(nowMs, dtSec);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [audioCore, compact]);

  return (
    <div
      className="border-t px-4 sm:px-6 py-3 flex flex-col gap-3 shrink-0"
      style={{
        backgroundColor: 'var(--vf-bg-secondary)',
        borderColor: 'var(--vf-border-subtle)',
      }}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-[14.5px] font-semibold whitespace-nowrap"
            style={{ color: 'var(--vf-text-primary)' }}
          >
            {t('mon.title')}
          </span>
          <InfoHint
            content={tr(
              'Muestra en vivo el volumen de entrada y salida, el espectro de frecuencias (graves a la izquierda, agudos a la derecha) y cuánta compresión o limitación está actuando.',
              'Displays live input/output volume, frequency spectrum (lows on the left, highs on the right), and active compression or limiting.',
            )}
            side="top"
            size={14}
          />
          <span
            title={tr(
              `La escucha en vivo usa los mismos efectos que la exportación (${paritySummary.summaryLabel})`,
              `Live preview uses the same effects chain as export (${paritySummary.summaryLabel})`,
            )}
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor: paritySummary.globalBypass
                ? 'var(--vf-warning)'
                : isPlaying
                  ? 'var(--vf-accent)'
                  : 'var(--vf-text-tertiary)',
            }}
          />
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className="flex items-center rounded-[4px] p-0.5 text-[12px]"
            style={{ backgroundColor: '#1B1F25' }}
            title={tr(
              'Elige si el espectro muestra el audio antes (Original) o después (Procesada) de los efectos.',
              'Choose whether the spectrum shows audio before (Pre) or after (Post) effects.',
            )}
          >
            <button
              type="button"
              onClick={() => {
                setTapMode('pre');
                peakHoldBinsRef.current = new Float32Array(0);
                gameAudio.playCrispClick();
              }}
              className="px-2 py-0.5 rounded-[3px] cursor-pointer"
              style={{
                backgroundColor: tapMode === 'pre' ? '#242B32' : 'transparent',
                color: tapMode === 'pre' ? '#ECEFF3' : '#8A93A0',
              }}
            >
              {t('mon.pre')}
            </button>
            <button
              type="button"
              onClick={() => {
                setTapMode('post');
                peakHoldBinsRef.current = new Float32Array(0);
                gameAudio.playCrispClick();
              }}
              className="px-2 py-0.5 rounded-[3px] cursor-pointer"
              style={{
                backgroundColor: tapMode === 'post' ? '#222B25' : 'transparent',
                color: tapMode === 'post' ? THEME.accentLight : '#8A93A0',
              }}
            >
              {t('mon.post')}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <select
              aria-label={tr(
                'Detalle del análisis de frecuencias',
                'Frequency analysis resolution',
              )}
              title={tr(
                'Detalle del análisis de frecuencias (FFT): valores mayores muestran tonos más precisos.',
                'Frequency analysis detail (FFT): higher values show sharper pitch detail.',
              )}
              value={fftSize}
              onChange={(e) =>
                handleChangeFftSize(Number(e.target.value) as FftSizeOption)
              }
              className="rounded-[4px] px-2 py-1 text-[12px] font-mono cursor-pointer"
              style={{
                backgroundColor: '#1B1F25',
                color: '#C6CDD5',
              }}
            >
              <option value={1024}>1024</option>
              <option value={2048}>2048</option>
              <option value={4096}>4096</option>
            </select>
            <InfoHint
              content={tr(
                'Resolución del análisis de frecuencias (FFT). Un número mayor dibuja el espectro con más detalle en los graves.',
                'Frequency analysis resolution (FFT). Higher numbers draw low frequencies with more detail.',
              )}
              size={13}
            />
          </div>

          <label
            className="hidden sm:flex items-center gap-1.5 px-2 text-[12px]"
            style={{ color: '#8A93A0' }}
            title={tr(
              'Suaviza el movimiento del espectro para facilitar su lectura.',
              'Smooths spectrum motion for easier reading.',
            )}
          >
            <span>{t('mon.smoothing')}</span>
            <input
              type="range"
              min={0.15}
              max={0.92}
              step={0.05}
              value={smoothing}
              onChange={(e) => handleChangeSmoothing(Number(e.target.value))}
              aria-label={tr(
                'Suavizado del espectro de frecuencias',
                'Spectrum smoothing',
              )}
              className="w-12 h-1 cursor-pointer"
              style={{ accentColor: THEME.accentPrimary }}
            />
          </label>

          <button
            type="button"
            onClick={() => {
              setShowPeakHold((v) => !v);
              gameAudio.playCrispClick();
            }}
            title={tr(
              'Muestra una línea discontinua con el pico máximo alcanzado recientemente.',
              'Shows a dashed line marking the recent peak level.',
            )}
            className="px-2 py-1 rounded-[4px] text-[12px] hover:bg-[#1E2228] cursor-pointer"
            style={{
              color: showPeakHold ? THEME.accentLight : '#8A93A0',
            }}
          >
            {t('mon.peakHold')}
          </button>

          <button
            type="button"
            onClick={handleResetPeakHolds}
            title={t('common.reset')}
            className="px-2 py-1 rounded-[4px] text-[12px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
          >
            {t('common.reset')}
          </button>

          <button
            ref={clipLedBtnRef}
            type="button"
            onClick={handleResetClip}
            title={t('mon.clipping')}
            className="px-2 py-1 rounded-[4px] text-[12px] font-mono font-semibold transition-colors cursor-pointer"
            style={{
              backgroundColor: 'transparent',
              color: '#7D8694',
            }}
          >
            <span ref={clipCountTxtRef}>{t('mon.clipping')}</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={tr('Ocultar monitorización', 'Hide monitoring')}
              className="px-2 py-1 rounded-[4px] text-[14px] text-[#8A93A0] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Main Content Grid: Flattened Meters + Clean FFT Canvas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Real Peak/RMS + GR Meters (zero nested boxes) */}
        <div className="xl:col-span-5 flex flex-col justify-between gap-3">
          {/* ENTRADA */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <div className="flex items-center gap-1.5">
                <span style={{ color: '#A7B0BA' }}>{t('mon.input')}</span>
                <InfoHint
                  content={tr(
                    'Volumen del audio original antes de aplicar efectos. Promedio (RMS) mide el cuerpo general y pico máximo (dB) los instantes más fuertes.',
                    'Dry audio volume before effects. Average (RMS) measures overall loudness and peak (dB) shows the loudest transients.',
                  )}
                  size={12}
                />
              </div>
              <div className="flex items-center gap-3 font-mono">
                <span style={{ color: '#7D8694' }}>
                  {t('mon.avg')} <strong ref={inRmsTxtRef} className="font-normal" style={{ color: '#A7B0BA' }}>-∞ dB</strong>
                </span>
                <strong ref={inPeakTxtRef} className="font-normal" style={{ color: '#C6CDD5' }}>-∞ dB</strong>
              </div>
            </div>
            <div className="relative h-2 rounded-full overflow-hidden bg-[#1D2228]">
              <div ref={inPeakBarRef} className="absolute inset-y-0 left-0 opacity-45" style={{ width: '0%', backgroundColor: THEME.importedLight }} />
              <div ref={inRmsBarRef} className="absolute inset-y-0 left-0" style={{ width: '0%', backgroundColor: THEME.importedSlate }} />
              <div ref={inHoldTickRef} className="absolute top-0 bottom-0 w-[2px]" style={{ left: '0%', opacity: 0, backgroundColor: THEME.importedLight }} />
            </div>
          </div>

          {/* SALIDA */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <div className="flex items-center gap-1.5">
                <span style={{ color: '#C6CDD5' }}>{t('mon.output')}</span>
                <InfoHint
                  content={tr(
                    'Volumen final después de todos los efectos. Si llega a 0 decibelios (dB), el sonido puede recortarse o distorsionar.',
                    'Final output volume after all effects. Reaching 0 dB can cause clipping or distortion.',
                  )}
                  size={12}
                />
              </div>
              <div className="flex items-center gap-3 font-mono">
                <span style={{ color: '#7D8694' }}>
                  {t('mon.avg')} <strong ref={outRmsTxtRef} className="font-normal" style={{ color: '#A7B0BA' }}>-∞ dB</strong>
                </span>
                <strong ref={outPeakTxtRef} className="font-normal" style={{ color: THEME.accentLight }}>-∞ dB</strong>
              </div>
            </div>
            <div className="relative h-2 rounded-full overflow-hidden bg-[#1D2228]">
              <div ref={outPeakBarRef} className="absolute inset-y-0 left-0 opacity-45" style={{ width: '0%', backgroundColor: THEME.accentLight }} />
              <div ref={outRmsBarRef} className="absolute inset-y-0 left-0" style={{ width: '0%', backgroundColor: THEME.accentPrimary }} />
              <div ref={outHoldTickRef} className="absolute top-0 bottom-0 w-[2px]" style={{ left: '0%', opacity: 0, backgroundColor: THEME.accentLight }} />
            </div>
          </div>

          {/* GAIN REDUCTION (GR) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <div className="flex items-center gap-1.5">
                <span style={{ color: THEME.warningAmber }}>{t('mon.gainReduction')}</span>
                <InfoHint
                  content={tr(
                    'Muestra cuántos decibelios (dB) están bajando el compresor, el limitador, el suavizador de eses o la puerta de ruido (reducción de ganancia, GR).',
                    'Shows how many decibels (dB) the compressor, limiter, de-esser, or noise gate are reducing (gain reduction, GR).',
                  )}
                  size={12}
                />
              </div>
              <div className="flex items-center gap-3 font-mono">
                <span
                  ref={grMaxTxtRef}
                  onClick={handleResetPeakHolds}
                  title={tr(
                    'Pulsa para reiniciar la reducción máxima',
                    'Click to reset maximum reduction',
                  )}
                  className="cursor-pointer"
                  style={{ color: '#7D8694' }}
                >
                  {tr('Máx.', 'Max')} 0.0 dB
                </span>
                <strong ref={grTotalTxtRef} className="font-normal" style={{ color: THEME.warningAmber }}>0.0 dB</strong>
              </div>
            </div>
            <div className="relative h-1.5 rounded-full overflow-hidden bg-[#1D2228]">
              <div ref={grBarRef} className="absolute inset-y-0 right-0" style={{ width: '0%', backgroundColor: THEME.warningAmber }} />
              <div ref={grHoldTickRef} className="absolute top-0 bottom-0 w-[2px]" style={{ right: '0%', opacity: 0, backgroundColor: '#E8C988' }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono" style={{ color: '#7D8694' }}>
              <span>{t('mon.comp')} <span ref={grCompTxtRef} style={{ color: '#C6CDD5' }}>0,0 dB</span></span>
              <span>{t('mon.lim')} <span ref={grLimTxtRef} style={{ color: '#C6CDD5' }}>0,0 dB</span></span>
              <span>{t('mon.deEss')} <span ref={grDeTxtRef} style={{ color: '#C6CDD5' }}>0,0 dB</span></span>
              <span>{t('mon.gate')} <span ref={grGateTxtRef} style={{ color: '#C6CDD5' }}>0,0 dB</span></span>
            </div>
          </div>
        </div>

        {/* Right: Borderless Logarithmic FFT Spectrum */}
        <div
          className="xl:col-span-7 rounded-[6px] overflow-hidden relative flex flex-col"
          style={{ backgroundColor: '#101215' }}
        >
          <canvas
            ref={canvasRef}
            aria-label={tr(
              'Analizador FFT y espectro de frecuencias en tiempo real',
              'Real-time FFT frequency spectrum analyzer',
            )}
            className={`w-full block cursor-crosshair ${
              compact ? 'h-[108px]' : 'h-[132px]'
            }`}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              hoverPosRef.current = {
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
              };
            }}
            onPointerLeave={() => {
              hoverPosRef.current = null;
            }}
          />
        </div>
      </div>
    </div>
  );
};
