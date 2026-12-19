import React, { useEffect, useRef } from 'react';
import { DESIGN_TOKENS } from '../../styles/designTokens';
import { clamp, prepareCanvas } from '../../utils/helper';

export interface ChannelLevelMeterProps {
  mode: 'mono' | 'stereo';
  peakLeftDbfs: number;
  rmsLeftDbfs: number;
  peakHoldLeftDbfs: number;
  peakRightDbfs?: number;
  rmsRightDbfs?: number;
  peakHoldRightDbfs?: number;
  heightPx?: number;
  widthPx?: number;
  showScale?: boolean;
}

const MIN_DB = -60;
const MAX_DB = 0;
const SCALE_TICKS_DB = [0, -6, -12, -24, -48];

function dbToNorm01(db: number): number {
  if (!Number.isFinite(db) || db <= MIN_DB) return 0;
  return clamp((db - MIN_DB) / (MAX_DB - MIN_DB), 0, 1);
}

/**
 * High-DPI Canvas 2D Vertical Peak + RMS Signal Meter.
 *
 * Strictly reflects REAL `AnalyserNode` dBFS levels:
 * - Zero fake animation or idle wobble: when inactive or <= -60 dBFS, bars stay completely dark.
 * - Desaturated sage (-60..-12 dBFS), muted amber (-12..-3 dBFS), muted studio red (-3..0 dBFS).
 */
export const ChannelLevelMeter: React.FC<ChannelLevelMeterProps> = ({
  mode,
  peakLeftDbfs,
  rmsLeftDbfs,
  peakHoldLeftDbfs,
  peakRightDbfs = -Infinity,
  rmsRightDbfs = -Infinity,
  peakHoldRightDbfs = -Infinity,
  heightPx = 164,
  widthPx,
  showScale = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resolvedW =
    widthPx ?? (mode === 'stereo' ? (showScale ? 46 : 26) : showScale ? 34 : 16);
  const resolvedH = Math.max(80, Math.round(heightPx));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    prepareCanvas(ctx, resolvedW, resolvedH);
    ctx.clearRect(0, 0, resolvedW, resolvedH);

    const padY = 4;
    const meterH = Math.max(10, resolvedH - padY * 2);
    const scaleW = showScale ? 18 : 0;
    const barAreaX = scaleW + 1;
    const barAreaW = Math.max(8, resolvedW - barAreaX - 1);

    const drawBar = (
      x: number,
      w: number,
      peakDb: number,
      rmsDb: number,
      holdDb: number,
    ) => {
      // Recessed flat matte meter well (zero gradients)
      ctx.fillStyle = DESIGN_TOKENS.bgPrimary;
      ctx.fillRect(x, padY, w, meterH);
      ctx.strokeStyle = DESIGN_TOKENS.borderSubtle;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, padY + 0.5, Math.max(0, w - 1), Math.max(0, meterH - 1));

      const peakNorm = dbToNorm01(peakDb);
      const rmsNorm = dbToNorm01(rmsDb);
      const holdNorm = dbToNorm01(holdDb);

      const drawSteppedBands = (normVal: number, alpha: number) => {
        if (normVal <= 0) return;
        const innerW = Math.max(1, w - 2);
        const topLimit = padY + (1 - normVal) * meterH;
        const bands: Array<{ from: number; to: number; color: string }> = [
          { from: 0.0, to: 0.8, color: DESIGN_TOKENS.accent },
          { from: 0.8, to: 0.94, color: DESIGN_TOKENS.warning },
          { from: 0.94, to: 1.0, color: DESIGN_TOKENS.error },
        ];
        ctx.save();
        ctx.globalAlpha = alpha;
        for (const band of bands) {
          const bBot = padY + (1 - band.from) * meterH;
          const bTop = Math.max(topLimit, padY + (1 - band.to) * meterH);
          const h = bBot - bTop;
          if (h > 0.5) {
            ctx.fillStyle = band.color;
            ctx.fillRect(x + 1, bTop, innerW, h);
          }
        }
        ctx.restore();
      };

      if (peakNorm > 0) {
        drawSteppedBands(peakNorm, 0.48);
        if (rmsNorm > 0) {
          drawSteppedBands(Math.min(peakNorm, rmsNorm), 1);
        }

        // Crisp segmented meter ticks
        ctx.fillStyle = DESIGN_TOKENS.bgPrimary;
        const segStep = 4;
        for (let sy = padY + segStep; sy < padY + meterH; sy += segStep) {
          ctx.fillRect(x + 1, sy, Math.max(1, w - 2), 1);
        }
      }

      // Peak hold indicator line
      if (holdNorm > 0.005) {
        const hy = Math.round(padY + (1 - holdNorm) * meterH);
        ctx.fillStyle =
          holdDb >= -0.2
            ? DESIGN_TOKENS.error
            : holdDb >= -6
              ? DESIGN_TOKENS.warning
              : DESIGN_TOKENS.textPrimary;
        ctx.fillRect(x + 1, clamp(hy, padY, padY + meterH - 2), Math.max(1, w - 2), 2);
      }
    };

    if (mode === 'stereo') {
      const gap = 2;
      const singleW = Math.max(5, Math.floor((barAreaW - gap) / 2));
      drawBar(barAreaX, singleW, peakLeftDbfs, rmsLeftDbfs, peakHoldLeftDbfs);
      drawBar(
        barAreaX + singleW + gap,
        singleW,
        peakRightDbfs,
        rmsRightDbfs,
        peakHoldRightDbfs,
      );
    } else {
      drawBar(barAreaX, barAreaW, peakLeftDbfs, rmsLeftDbfs, peakHoldLeftDbfs);
    }

    // dB scale ticks
    if (showScale) {
      ctx.font = `8px ${DESIGN_TOKENS.fontMono}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const tickDb of SCALE_TICKS_DB) {
        const norm = dbToNorm01(tickDb);
        const y = Math.round(padY + (1 - norm) * meterH);
        ctx.fillStyle =
          tickDb === 0
            ? DESIGN_TOKENS.error
            : tickDb === -6
              ? DESIGN_TOKENS.warning
              : DESIGN_TOKENS.textTertiary;
        ctx.fillText(String(tickDb), scaleW - 2, clamp(y, padY + 3, padY + meterH - 3));
      }
    }
  }, [
    mode,
    peakLeftDbfs,
    rmsLeftDbfs,
    peakHoldLeftDbfs,
    peakRightDbfs,
    rmsRightDbfs,
    peakHoldRightDbfs,
    resolvedW,
    resolvedH,
    showScale,
  ]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: resolvedW, height: resolvedH }}
      className="block shrink-0 select-none pointer-events-none"
      aria-hidden="true"
    />
  );
};
