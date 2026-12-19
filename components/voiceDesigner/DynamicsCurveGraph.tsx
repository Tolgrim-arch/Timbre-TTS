import React, { useEffect, useRef } from 'react';
import { getAudioCore } from '../../audio/core';
import { DESIGN_TOKENS } from '../../styles/designTokens';
import { clamp } from '../../utils/helper';

export interface DynamicsCurveGraphProps {
  mode: 'compressor' | 'limiter' | 'noise_gate';
  // Compressor params
  thresholdDb?: number;
  ratio?: number;
  kneeDb?: number;
  makeupGainDb?: number;
  // Limiter params
  ceilingDb?: number;
  inputDriveDb?: number;
  // Noise gate params
  rangeDb?: number;
  isPlaying: boolean;
}

const MIN_DB = -60;
const MAX_DB = 0;

function computeCompressorOutputDb(
  inDb: number,
  threshold: number,
  ratio: number,
  knee: number,
  makeup: number,
): number {
  const halfKnee = knee / 2;
  let outDb = inDb;
  if (knee > 0.1 && inDb > threshold - halfKnee && inDb < threshold + halfKnee) {
    const over = inDb - threshold + halfKnee;
    outDb = inDb + ((1 / ratio - 1) * over * over) / (2 * knee);
  } else if (inDb >= threshold + halfKnee) {
    outDb = threshold + (inDb - threshold) / ratio;
  }
  return clamp(outDb + makeup, MIN_DB, MAX_DB);
}

function computeLimiterOutputDb(
  inDb: number,
  ceilingDb: number,
  driveDb: number,
): number {
  const driven = inDb + driveDb;
  return clamp(Math.min(driven, ceilingDb), MIN_DB, MAX_DB);
}

function computeGateOutputDb(
  inDb: number,
  thresholdDb: number,
  rangeDb: number,
): number {
  if (inDb >= thresholdDb) return clamp(inDb, MIN_DB, MAX_DB);
  return clamp(inDb + rangeDb, MIN_DB, MAX_DB);
}

/**
 * Interactive Canvas 2D Transfer Curve (-60..0 dBFS Input vs Output) + Live GR Meter
 * for Compresor, Limitador, and Puerta de Ruido.
 */
export const DynamicsCurveGraph: React.FC<DynamicsCurveGraphProps> = ({
  mode,
  thresholdDb = -18,
  ratio = 3.5,
  kneeDb = 12,
  makeupGainDb = 0,
  ceilingDb = -0.5,
  inputDriveDb = 0,
  rangeDb = -36,
  isPlaying,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const propsRef = useRef({
    mode,
    thresholdDb,
    ratio,
    kneeDb,
    makeupGainDb,
    ceilingDb,
    inputDriveDb,
    rangeDb,
  });
  propsRef.current = {
    mode,
    thresholdDb,
    ratio,
    kneeDb,
    makeupGainDb,
    ceilingDb,
    inputDriveDb,
    rangeDb,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    const audioCore = getAudioCore();

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(200, Math.floor(rect.width));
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

      const p = propsRef.current;
      const padL = 32;
      const padR = 54; // Dedicated right-hand Gain Reduction bar column
      const padT = 12;
      const padB = 22;
      const plotW = Math.max(40, width - padL - padR);
      const plotH = Math.max(40, height - padT - padB);

      const dbToX = (db: number) =>
        padL + ((clamp(db, MIN_DB, MAX_DB) - MIN_DB) / (MAX_DB - MIN_DB)) * plotW;
      const dbToY = (db: number) =>
        padT + ((MAX_DB - clamp(db, MIN_DB, MAX_DB)) / (MAX_DB - MIN_DB)) * plotH;

      ctx.fillStyle = DESIGN_TOKENS.canvasBg;
      ctx.fillRect(0, 0, width, height);

      // Grid
      ctx.lineWidth = 1;
      ctx.font = `10px ${DESIGN_TOKENS.fontMono}`;
      for (const db of [-48, -36, -24, -12, 0]) {
        const x = Math.round(dbToX(db)) + 0.5;
        const y = Math.round(dbToY(db)) + 0.5;
        ctx.strokeStyle = DESIGN_TOKENS.canvasGrid;
        ctx.beginPath();
        ctx.moveTo(x, padT);
        ctx.lineTo(x, padT + plotH);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = DESIGN_TOKENS.textTertiary;
        ctx.textAlign = 'center';
        ctx.fillText(String(db), x, height - 7);
        ctx.textAlign = 'right';
        ctx.fillText(String(db), padL - 5, y + 3);
      }

      // Unity 1:1 diagonal
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = DESIGN_TOKENS.canvasGridZero;
      ctx.beginPath();
      ctx.moveTo(dbToX(MIN_DB), dbToY(MIN_DB));
      ctx.lineTo(dbToX(MAX_DB), dbToY(MAX_DB));
      ctx.stroke();
      ctx.restore();

      // Threshold / Ceiling marker line
      if (p.mode === 'compressor' || p.mode === 'noise_gate') {
        const tx = dbToX(p.thresholdDb);
        ctx.strokeStyle = 'rgba(201, 162, 91, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tx, padT);
        ctx.lineTo(tx, padT + plotH);
        ctx.stroke();
      } else if (p.mode === 'limiter') {
        const cy = dbToY(p.ceilingDb);
        ctx.strokeStyle = 'rgba(196, 102, 102, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, cy);
        ctx.lineTo(padL + plotW, cy);
        ctx.stroke();
      }

      // Transfer curve
      ctx.beginPath();
      const steps = 120;
      for (let i = 0; i <= steps; i++) {
        const inDb = MIN_DB + (i / steps) * (MAX_DB - MIN_DB);
        let outDb = inDb;
        if (p.mode === 'compressor') {
          outDb = computeCompressorOutputDb(
            inDb,
            p.thresholdDb,
            p.ratio,
            p.kneeDb,
            p.makeupGainDb,
          );
        } else if (p.mode === 'limiter') {
          outDb = computeLimiterOutputDb(inDb, p.ceilingDb, p.inputDriveDb);
        } else {
          outDb = computeGateOutputDb(inDb, p.thresholdDb, p.rangeDb);
        }
        const x = dbToX(inDb);
        const y = dbToY(outDb);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = DESIGN_TOKENS.accent;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Live Telemetry Overlay (Input operating dot + GR meter column)
      const tel = audioCore.transport.getEffectsTelemetry();
      const grDb =
        p.mode === 'compressor'
          ? tel.compressorReductionDb
          : p.mode === 'limiter'
            ? tel.limiterReductionDb
            : tel.noiseGateReductionDb;

      if (isPlaying && tel.inputPeakDb > MIN_DB) {
        const inDb = clamp(tel.inputPeakDb, MIN_DB, MAX_DB);
        const outDb =
          p.mode === 'compressor'
            ? computeCompressorOutputDb(
                inDb,
                p.thresholdDb,
                p.ratio,
                p.kneeDb,
                p.makeupGainDb,
              )
            : p.mode === 'limiter'
              ? computeLimiterOutputDb(inDb, p.ceilingDb, p.inputDriveDb)
              : computeGateOutputDb(inDb, p.thresholdDb, p.rangeDb);
        ctx.beginPath();
        ctx.arc(dbToX(inDb), dbToY(outDb), 4.5, 0, Math.PI * 2);
        ctx.fillStyle =
          p.mode === 'limiter' && tel.limiterCeilingHit
            ? DESIGN_TOKENS.error
            : DESIGN_TOKENS.warning;
        ctx.fill();
      }

      // GR Meter Column on right
      const grX = padL + plotW + 12;
      const grW = 14;
      ctx.fillStyle = DESIGN_TOKENS.bgSecondary;
      ctx.fillRect(grX, padT, grW, plotH);
      ctx.strokeStyle = DESIGN_TOKENS.borderSubtle;
      ctx.strokeRect(grX + 0.5, padT + 0.5, grW - 1, plotH - 1);

      const maxGrScale = p.mode === 'noise_gate' ? 40 : 20;
      const grMag = clamp(Math.abs(grDb), 0, maxGrScale);
      const grH = (grMag / maxGrScale) * plotH;
      if (grH > 0.5) {
        ctx.fillStyle =
          p.mode === 'limiter' && tel.limiterCeilingHit
            ? DESIGN_TOKENS.error
            : DESIGN_TOKENS.warning;
        ctx.fillRect(grX + 1, padT + 1, grW - 2, Math.max(1, grH - 1));
      }

      ctx.fillStyle = DESIGN_TOKENS.textSecondary;
      ctx.font = `bold 8px ${DESIGN_TOKENS.fontMono}`;
      ctx.textAlign = 'center';
      ctx.fillText('Red.', grX + grW / 2, padT - 2);
      ctx.fillStyle = grMag > 0.2 ? DESIGN_TOKENS.warning : DESIGN_TOKENS.textTertiary;
      ctx.fillText(`${grDb.toFixed(1)}`, grX + grW / 2, height - 7);

      if (p.mode === 'noise_gate') {
        ctx.textAlign = 'left';
        ctx.font = `bold 9px ${DESIGN_TOKENS.fontMono}`;
        ctx.fillStyle = tel.noiseGateOpen ? DESIGN_TOKENS.accent : DESIGN_TOKENS.warning;
        ctx.fillText(
          tel.noiseGateOpen ? 'ABIERTA' : 'CERRADA',
          padL + 6,
          padT + 12,
        );
      }

      if (isPlaying) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    mode,
    thresholdDb,
    ratio,
    kneeDb,
    makeupGainDb,
    ceilingDb,
    inputDriveDb,
    rangeDb,
    isPlaying,
  ]);

  return (
    <div
      className="w-full rounded-[6px] border overflow-hidden"
      style={{
        borderColor: 'var(--vf-border-subtle)',
        backgroundColor: 'var(--vf-canvas-bg)',
      }}
    >
      <canvas ref={canvasRef} className="w-full h-[156px] sm:h-[168px] block" />
    </div>
  );
};
