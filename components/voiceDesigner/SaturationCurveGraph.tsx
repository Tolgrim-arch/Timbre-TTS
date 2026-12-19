import React, { useEffect, useRef } from 'react';
import { SaturationMode, evaluateSaturationSample } from '../../audio/core';
import { DESIGN_TOKENS } from '../../styles/designTokens';

export interface SaturationCurveGraphProps {
  mode: SaturationMode;
  driveDb: number;
  mix: number; // 0..100
}

const MODE_NAMES: Record<SaturationMode, string> = {
  tanh: 'Tangente hiperbólica (tanh)',
  cubic: 'Polinomio cúbico suave',
  tube: 'Válvula asimétrica (armónicos pares)',
};

/**
 * Exact mathematical transfer curve (-1..+1 Input vs Output) using the shared
 * `evaluateSaturationSample()` function executed by `WaveShaperNode`.
 */
export const SaturationCurveGraph: React.FC<SaturationCurveGraphProps> = ({
  mode,
  driveDb,
  mix,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(180, Math.floor(rect.width));
    const height = Math.max(120, Math.floor(rect.height));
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

    const pad = 16;
    const w = width - pad * 2;
    const h = height - pad * 2;
    const toX = (v: number) => pad + ((v + 1) / 2) * w;
    const toY = (v: number) => pad + ((1 - v) / 2) * h;

    ctx.fillStyle = DESIGN_TOKENS.canvasBg;
    ctx.fillRect(0, 0, width, height);

    // Axes
    ctx.strokeStyle = DESIGN_TOKENS.canvasGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, toY(0));
    ctx.lineTo(pad + w, toY(0));
    ctx.moveTo(toX(0), pad);
    ctx.lineTo(toX(0), pad + h);
    ctx.stroke();

    // Linear dry reference
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = DESIGN_TOKENS.canvasGridZero;
    ctx.beginPath();
    ctx.moveTo(toX(-1), toY(-1));
    ctx.lineTo(toX(1), toY(1));
    ctx.stroke();
    ctx.restore();

    // Pure wet curve (subtle)
    ctx.beginPath();
    const n = 160;
    for (let i = 0; i <= n; i++) {
      const x = (i / n) * 2 - 1;
      const y = evaluateSaturationSample(x, mode, driveDb);
      if (i === 0) ctx.moveTo(toX(x), toY(y));
      else ctx.lineTo(toX(x), toY(y));
    }
    ctx.strokeStyle = 'rgba(201, 166, 107, 0.42)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Effective wet/dry blended curve
    const wetFrac = Math.max(0, Math.min(1, mix / 100));
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const x = (i / n) * 2 - 1;
      const wet = evaluateSaturationSample(x, mode, driveDb);
      const y = x * (1 - wetFrac) + wet * wetFrac;
      if (i === 0) ctx.moveTo(toX(x), toY(y));
      else ctx.lineTo(toX(x), toY(y));
    }
    ctx.strokeStyle = DESIGN_TOKENS.accent;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = DESIGN_TOKENS.textSecondary;
    ctx.font = `10px ${DESIGN_TOKENS.fontSans}`;
    ctx.textAlign = 'left';
    ctx.fillText(MODE_NAMES[mode], pad + 4, pad + 10);
  }, [mode, driveDb, mix]);

  return (
    <div
      className="w-full rounded-[6px] border overflow-hidden"
      style={{
        borderColor: 'var(--vf-border-subtle)',
        backgroundColor: 'var(--vf-canvas-bg)',
      }}
    >
      <canvas ref={canvasRef} className="w-full h-[148px] block" />
    </div>
  );
};
