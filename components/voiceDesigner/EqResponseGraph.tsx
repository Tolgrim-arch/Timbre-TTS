import React, { useEffect, useRef } from 'react';
import {
  EffectChainConfig,
  computeCompositeEqResponseDb,
  getAudioCore,
  getModuleByType,
} from '../../audio/core';
import { DESIGN_TOKENS } from '../../styles/designTokens';
import { clamp } from '../../utils/helper';

export interface EqResponseGraphProps {
  chain: EffectChainConfig;
  selectedBandIndex: number; // 0..3 for parametric EQ bands
  onSelectBand: (bandIndex: number) => void;
  onUpdateEqBand: (
    bandIndex: number,
    patch: { freqHz?: number; gainDb?: number; q?: number },
  ) => void;
  isPlaying: boolean;
}

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_DB = -18;
const MAX_DB = 18;
const LOG_MIN = Math.log10(MIN_FREQ);
const LOG_MAX = Math.log10(MAX_FREQ);

const BAND_COLORS = [
  DESIGN_TOKENS.wavePeak,
  DESIGN_TOKENS.accent,
  DESIGN_TOKENS.importedLight,
  DESIGN_TOKENS.warning,
];
const BAND_LABELS = ['B1', 'B2', 'B3', 'B4'];

function freqToX(freq: number, width: number, padL: number, padR: number): number {
  const usableW = Math.max(1, width - padL - padR);
  const t = (Math.log10(clamp(freq, MIN_FREQ, MAX_FREQ)) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  return padL + t * usableW;
}

function xToFreq(x: number, width: number, padL: number, padR: number): number {
  const usableW = Math.max(1, width - padL - padR);
  const t = clamp((x - padL) / usableW, 0, 1);
  return Math.pow(10, LOG_MIN + t * (LOG_MAX - LOG_MIN));
}

function dbToY(db: number, height: number, padT: number, padB: number): number {
  const usableH = Math.max(1, height - padT - padB);
  const t = (MAX_DB - clamp(db, MIN_DB, MAX_DB)) / (MAX_DB - MIN_DB);
  return padT + t * usableH;
}

function yToDb(y: number, height: number, padT: number, padB: number): number {
  const usableH = Math.max(1, height - padT - padB);
  const t = clamp((y - padT) / usableH, 0, 1);
  return MAX_DB - t * (MAX_DB - MIN_DB);
}

/**
 * Interactive Canvas 2D Logarithmic Frequency Response Graph (20 Hz – 20 kHz, -18..+18 dB).
 *
 * - Evaluates genuine Web Audio `BiquadFilterNode.getFrequencyResponse()` combining
 *   HPF/LPF Filters + 4-band Parametric EQ + Vocal Presence + Warmth.
 * - Overlays real-time live FFT spectrum from `AudioCore.analyzer.getFrequencyData()`.
 * - Supports dragging all 4 Parametric EQ band nodes directly on canvas (X = freq, Y = gain, Wheel = Q).
 */
export const EqResponseGraph: React.FC<EqResponseGraphProps> = ({
  chain,
  selectedBandIndex,
  onSelectBand,
  onUpdateEqBand,
  isPlaying,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragBandRef = useRef<{ pointerId: number | null; bandIdx: number }>({
    pointerId: null,
    bandIdx: -1,
  });

  const chainRef = useRef(chain);
  chainRef.current = chain;
  const selectedBandRef = useRef(selectedBandIndex);
  selectedBandRef.current = selectedBandIndex;

  // Precomputed logarithmic frequency grid (200 bins)
  const freqGridRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  if (!freqGridRef.current) {
    const n = 200;
    const grid = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      grid[i] = Math.pow(10, LOG_MIN + t * (LOG_MAX - LOG_MIN));
    }
    freqGridRef.current = grid;
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    const audioCore = getAudioCore();
    const padL = 34;
    const padR = 12;
    const padT = 12;
    const padB = 22;

    const drawFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(220, Math.floor(rect.width));
      const height = Math.max(130, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (
        canvas.width !== Math.floor(width * dpr) ||
        canvas.height !== Math.floor(height * dpr)
      ) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Background
      ctx.fillStyle = DESIGN_TOKENS.canvasBg;
      ctx.fillRect(0, 0, width, height);

      // Grid lines: vertical frequencies
      const gridFreqs = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
      ctx.lineWidth = 1;
      ctx.font = `10px ${DESIGN_TOKENS.fontMono}`;
      ctx.textAlign = 'center';

      for (const f of gridFreqs) {
        const x = Math.round(freqToX(f, width, padL, padR)) + 0.5;
        ctx.strokeStyle = DESIGN_TOKENS.canvasGrid;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, height - padB);
        ctx.stroke();

        ctx.fillStyle = DESIGN_TOKENS.textTertiary;
        const label = f >= 1000 ? `${f / 1000}k` : String(f);
        ctx.fillText(label, x, height - 7);
      }

      // Grid lines: horizontal dB
      const gridDbs = [-12, -6, 0, 6, 12];
      ctx.textAlign = 'right';
      for (const db of gridDbs) {
        const y = Math.round(dbToY(db, height, padT, padB)) + 0.5;
        ctx.strokeStyle = db === 0 ? DESIGN_TOKENS.canvasGridZero : DESIGN_TOKENS.canvasGrid;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(width - padR, y);
        ctx.stroke();

        ctx.fillStyle = db === 0 ? DESIGN_TOKENS.textSecondary : DESIGN_TOKENS.textTertiary;
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, padL - 5, y + 3);
      }

      // Real-time FFT Spectrum overlay (when audio is playing)
      const fft = audioCore.analyzer.getFrequencyData();
      if (fft.length > 4 && audioCore.transport.isPlaying()) {
        const sr = audioCore.buffers.getSampleRate() || 48000;
        const binHz = sr / 2 / fft.length;
        ctx.beginPath();
        ctx.moveTo(padL, height - padB);
        for (let i = 1; i < fft.length; i++) {
          const f = i * binHz;
          if (f < MIN_FREQ || f > MAX_FREQ) continue;
          const x = freqToX(f, width, padL, padR);
          const normAmp = fft[i] / 255;
          const y = height - padB - normAmp * (height - padT - padB) * 0.92;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width - padR, height - padB);
        ctx.closePath();
        ctx.fillStyle = 'rgba(126, 154, 132, 0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(147, 176, 153, 0.32)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Composite Biquad Frequency Response curve (real getFrequencyResponse)
      const freqGrid = freqGridRef.current!;
      const audioCtx = audioCore.buffers.getContext();
      const respDb = computeCompositeEqResponseDb(
        chainRef.current,
        freqGrid,
        audioCtx,
      );

      const zeroY = dbToY(0, height, padT, padB);
      ctx.beginPath();
      for (let i = 0; i < freqGrid.length; i++) {
        const x = freqToX(freqGrid[i], width, padL, padR);
        const y = dbToY(respDb[i], height, padT, padB);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      // Subtle shaded fill toward 0 dB
      ctx.save();
      ctx.lineTo(width - padR, zeroY);
      ctx.lineTo(padL, zeroY);
      ctx.closePath();
      ctx.fillStyle = 'rgba(126, 154, 132, 0.15)';
      ctx.fill();
      ctx.restore();

      // Main crisp response stroke
      ctx.beginPath();
      for (let i = 0; i < freqGrid.length; i++) {
        const x = freqToX(freqGrid[i], width, padL, padR);
        const y = dbToY(respDb[i], height, padT, padB);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = DESIGN_TOKENS.accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Draw draggable 4-Band Parametric EQ control nodes
      const eqMod = getModuleByType(chainRef.current, 'parametric_eq');
      if (eqMod) {
        for (let i = 0; i < 4; i++) {
          const b = i + 1;
          const bOn = Boolean(eqMod.params[`b${b}Enabled`]) && eqMod.enabled;
          const freq = Number(eqMod.params[`b${b}FreqHz`]) || 1000;
          const gain = Number(eqMod.params[`b${b}GainDb`]) || 0;
          const x = freqToX(freq, width, padL, padR);
          const y = dbToY(gain, height, padT, padB);
          const isSel = selectedBandRef.current === i;
          const color = bOn ? BAND_COLORS[i] : DESIGN_TOKENS.waveInactive;

          if (isSel) {
            ctx.beginPath();
            ctx.arc(x, y, 11, 0, Math.PI * 2);
            ctx.fillStyle = DESIGN_TOKENS.accentSoft;
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(x, y, isSel ? 7.5 : 6, 0, Math.PI * 2);
          ctx.fillStyle = isSel ? color : DESIGN_TOKENS.bgSecondary;
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8;
          ctx.stroke();

          ctx.fillStyle = isSel ? DESIGN_TOKENS.accentTextOn : color;
          ctx.font = `bold 8px ${DESIGN_TOKENS.fontMono}`;
          ctx.textAlign = 'center';
          ctx.fillText(BAND_LABELS[i], x, y + 2.8);
        }
      }

      if (isPlaying) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [chain, selectedBandIndex, isPlaying]);

  const padL = 34;
  const padR = 12;
  const padT = 12;
  const padB = 22;

  const findNearestBand = (clientX: number, clientY: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return -1;
    const eqMod = getModuleByType(chain, 'parametric_eq');
    if (!eqMod) return -1;
    const rect = canvas.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;

    let bestIdx = -1;
    let bestDist = 28; // Hit radius in CSS px
    for (let i = 0; i < 4; i++) {
      const b = i + 1;
      const bx = freqToX(Number(eqMod.params[`b${b}FreqHz`]) || 1000, rect.width, padL, padR);
      const by = dbToY(Number(eqMod.params[`b${b}GainDb`]) || 0, rect.height, padT, padB);
      const d = Math.hypot(lx - bx, ly - by);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const applyPointerToBand = (bandIdx: number, clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || bandIdx < 0 || bandIdx > 3) return;
    const rect = canvas.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const nextFreq = Math.round(xToFreq(lx, rect.width, padL, padR));
    const nextGain = Number(yToDb(ly, rect.height, padT, padB).toFixed(1));
    onUpdateEqBand(bandIdx, {
      freqHz: clamp(nextFreq, 30, 18000),
      gainDb: clamp(nextGain, -18, 18),
    });
  };

  return (
    <div
      className="w-full rounded-[6px] border overflow-hidden relative"
      style={{
        borderColor: 'var(--vf-border-subtle)',
        backgroundColor: 'var(--vf-canvas-bg)',
      }}
    >
      <canvas
        ref={canvasRef}
        className="w-full h-[156px] sm:h-[172px] block touch-none select-none cursor-crosshair"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          const hit = findNearestBand(e.clientX, e.clientY);
          const targetIdx = hit >= 0 ? hit : selectedBandIndex;
          onSelectBand(targetIdx);
          dragBandRef.current = { pointerId: e.pointerId, bandIdx: targetIdx };
          if (e.currentTarget.isConnected) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }
          if (hit >= 0) {
            applyPointerToBand(targetIdx, e.clientX, e.clientY);
          }
        }}
        onPointerMove={(e) => {
          if (dragBandRef.current.pointerId !== e.pointerId) return;
          applyPointerToBand(dragBandRef.current.bandIdx, e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (dragBandRef.current.pointerId !== e.pointerId) return;
          dragBandRef.current = { pointerId: null, bandIdx: -1 };
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }
        }}
        onPointerCancel={() => {
          dragBandRef.current = { pointerId: null, bandIdx: -1 };
        }}
        onLostPointerCapture={() => {
          dragBandRef.current = { pointerId: null, bandIdx: -1 };
        }}
        onWheel={(e) => {
          const eqMod = getModuleByType(chain, 'parametric_eq');
          if (!eqMod) return;
          e.preventDefault();
          const b = selectedBandIndex + 1;
          const curQ = Number(eqMod.params[`b${b}Q`]) || 1.0;
          const dir = e.deltaY < 0 ? 1 : -1;
          const nextQ = clamp(Number((curQ * (dir > 0 ? 1.12 : 0.89)).toFixed(2)), 0.3, 12.0);
          onUpdateEqBand(selectedBandIndex, { q: nextQ });
        }}
      />
      <div
        className="pointer-events-none absolute top-1.5 right-2 text-[11px] px-1.5 py-0.5 rounded-[4px]"
        style={{
          backgroundColor: 'rgba(24, 26, 29, 0.85)',
          color: 'var(--vf-text-secondary)',
        }}
      >
        Arrastra puntos 1–4 (frecuencia/volumen) · Rueda = anchura
      </div>
    </div>
  );
};
