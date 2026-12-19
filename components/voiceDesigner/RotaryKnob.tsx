import React, { useEffect, useRef, useState } from 'react';
import { THEME } from '../../constants';
import { clamp } from '../../utils/helper';

export interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  unit?: string;
  bipolar?: boolean;
  logarithmic?: boolean;
  disabled?: boolean;
  size?: number;
  precision?: number;
  onChange: (next: number) => void;
}

function polarToCartesian(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number,
): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const diff = Math.abs(endAngle - startAngle);
  if (diff < 0.25) return '';
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = diff > 180 ? 1 : 0;
  const sweep = endAngle > startAngle ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const START_ANGLE = -135;
const END_ANGLE = 135;
const SWEEP_DEG = END_ANGLE - START_ANGLE;

/**
 * Studio Plugin Rotary Knob with:
 * - Desaturated sage SVG value arc (unipolar or bipolar center-zero)
 * - Smooth vertical pointer drag (hold Shift for 5x fine precision)
 * - Mouse wheel adjustment & double-click reset to `defaultValue`
 * - Inline editable numeric input field with unit
 */
export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 0.1,
  defaultValue,
  unit = '',
  bipolar = false,
  logarithmic = false,
  disabled = false,
  size = 58,
  precision = 1,
  onChange,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number | null;
    startY: number;
    startNorm: number;
  }>({ pointerId: null, startY: 0, startNorm: 0 });

  const safeVal = Number.isFinite(value) ? clamp(value, min, max) : defaultValue;

  const valueToNorm = (v: number): number => {
    if (logarithmic && min > 0 && max > min) {
      const logMin = Math.log(min);
      const logMax = Math.log(max);
      return clamp((Math.log(Math.max(min, v)) - logMin) / (logMax - logMin), 0, 1);
    }
    return clamp((v - min) / Math.max(1e-6, max - min), 0, 1);
  };

  const normToValue = (n: number): number => {
    const cn = clamp(n, 0, 1);
    let raw: number;
    if (logarithmic && min > 0 && max > min) {
      const logMin = Math.log(min);
      const logMax = Math.log(max);
      raw = Math.exp(logMin + cn * (logMax - logMin));
    } else {
      raw = min + cn * (max - min);
    }
    if (step > 0) {
      raw = Math.round(raw / step) * step;
    }
    return clamp(Number(raw.toFixed(Math.max(precision, 3))), min, max);
  };

  const norm = valueToNorm(safeVal);
  const angle = START_ANGLE + norm * SWEEP_DEG;
  const zeroNorm = bipolar ? valueToNorm(0) : 0;
  const zeroAngle = START_ANGLE + zeroNorm * SWEEP_DEG;

  const cx = size / 2;
  const cy = size / 2;
  const arcR = size / 2 - 5;
  const bodyR = size / 2 - 11;

  const bgArcPath = describeArc(cx, cy, arcR, START_ANGLE, END_ANGLE);
  const activeArcPath = bipolar
    ? describeArc(cx, cy, arcR, zeroAngle, angle)
    : describeArc(cx, cy, arcR, START_ANGLE, angle);

  const pointerInner = polarToCartesian(cx, cy, bodyR * 0.28, angle);
  const pointerOuter = polarToCartesian(cx, cy, bodyR - 2.5, angle);

  const formattedNumber = (() => {
    const numStr = safeVal.toLocaleString('es', {
      minimumFractionDigits: precision > 0 && Math.abs(safeVal) < 1000 ? Math.min(precision, 2) : 0,
      maximumFractionDigits: Math.abs(safeVal) >= 1000 ? 0 : precision,
    });
    return bipolar && safeVal > 0 ? `+${numStr}` : numStr;
  })();

  const commitDraft = () => {
    setIsEditing(false);
    const cleaned = draft.trim().replace(',', '.').replace(/[^0-9eE.+-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      onChange(clamp(parsed, min, max));
    }
  };

  useEffect(() => {
    if (!isDragging) return;
    const onBlur = () => {
      dragRef.current.pointerId = null;
      setIsDragging(false);
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [isDragging]);

  return (
    <div
      className="flex flex-col items-center gap-1.5 select-none min-w-[76px]"
      style={{ opacity: disabled ? 0.45 : 1 }}
    >
      <span
        className="text-[12px] font-medium text-center leading-tight truncate max-w-[100px]"
        style={{ color: '#A7B0BA' }}
        title={label}
      >
        {label}
      </span>

      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={safeVal}
        aria-disabled={disabled}
        title={
          disabled
            ? `${label} (no disponible)`
            : `${label} · Doble clic: editar · Shift: ajuste fino · Alt+clic: restablecer`
        }
        className="relative touch-none flex items-center justify-center rounded-full focus:outline-none focus-visible:outline-1 focus-visible:outline-[#7E9A84]"
        style={{
          width: Math.max(48, size),
          height: Math.max(48, size),
          cursor: disabled ? 'not-allowed' : isDragging ? 'ns-resize' : 'grab',
          WebkitTouchCallout: 'none',
        }}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={() => {
          if (disabled) return;
          onChange(defaultValue);
        }}
        onWheel={(e) => {
          if (disabled) return;
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          const mult = e.shiftKey ? 0.0025 : 0.025;
          onChange(normToValue(norm + dir * mult));
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          const mult = e.shiftKey ? 0.003 : 0.03;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(normToValue(norm + mult));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(normToValue(norm - mult));
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(defaultValue);
          }
        }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.stopPropagation();
          if (e.altKey) {
            onChange(defaultValue);
            return;
          }
          dragRef.current = {
            pointerId: e.pointerId,
            startY: e.clientY,
            startNorm: norm,
          };
          setIsDragging(true);
          if (e.currentTarget.isConnected) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic pointer capture error
            }
          }
        }}
        onPointerMove={(e) => {
          if (disabled || dragRef.current.pointerId !== e.pointerId) return;
          const dy = dragRef.current.startY - e.clientY;
          const sensitivity = e.shiftKey ? 1450 : 145;
          onChange(normToValue(dragRef.current.startNorm + dy / sensitivity));
        }}
        onPointerUp={(e) => {
          if (dragRef.current.pointerId !== e.pointerId) return;
          dragRef.current.pointerId = null;
          setIsDragging(false);
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }
        }}
        onPointerCancel={(e) => {
          if (dragRef.current.pointerId !== e.pointerId) return;
          dragRef.current.pointerId = null;
          setIsDragging(false);
        }}
        onLostPointerCapture={() => {
          dragRef.current.pointerId = null;
          setIsDragging(false);
        }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          {/* Track arc */}
          <path
            d={bgArcPath}
            fill="none"
            stroke="var(--vf-border-subtle)"
            strokeWidth={3.5}
            strokeLinecap="round"
          />
          {/* Value arc */}
          {activeArcPath && (
            <path
              d={activeArcPath}
              fill="none"
              stroke={
                disabled
                  ? 'var(--vf-text-tertiary)'
                  : isDragging
                    ? 'var(--vf-accent-hover)'
                    : 'var(--vf-accent)'
              }
              strokeWidth={3.5}
              strokeLinecap="round"
            />
          )}
          {/* Flat matte dial body */}
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(4, bodyR)}
            fill="var(--vf-bg-elevated)"
          />
          {/* Pointer line */}
          <line
            x1={pointerInner.x}
            y1={pointerInner.y}
            x2={pointerOuter.x}
            y2={pointerOuter.y}
            stroke={disabled ? 'var(--vf-text-tertiary)' : 'var(--vf-accent)'}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* Borderless inline editable numeric readout */}
      {isEditing && !disabled ? (
        <input
          type="text"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitDraft();
            if (e.key === 'Escape') setIsEditing(false);
          }}
          aria-label={`Valor numérico de ${label}`}
          className="w-[74px] text-center font-mono text-[12px] border px-1.5 py-0.5 rounded-[4px] focus:outline-none"
          style={{
            backgroundColor: '#101215',
            borderColor: THEME.accentPrimary,
            color: '#E6EAEF',
            fontVariantNumeric: 'tabular-nums',
          }}
        />
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            if (disabled) return;
            if (e.altKey) {
              onChange(defaultValue);
              return;
            }
            setDraft(String(Number(safeVal.toFixed(Math.max(precision, 2)))));
            setIsEditing(true);
          }}
          onDoubleClick={() => {
            if (disabled) return;
            setDraft(String(Number(safeVal.toFixed(Math.max(precision, 2)))));
            setIsEditing(true);
          }}
          title={
            disabled
              ? undefined
              : 'Doble clic: editar · Shift: ajuste fino · Alt+clic: restablecer'
          }
          className="font-mono text-[12px] px-1.5 py-0.5 rounded-[4px] transition-colors hover:bg-[#1E2228] hover:text-[#ECEFF3] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          style={{
            color: disabled ? '#6D7684' : '#C6CDD5',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {formattedNumber}
          {unit ? ` ${unit}` : ''}
        </button>
      )}
    </div>
  );
};
