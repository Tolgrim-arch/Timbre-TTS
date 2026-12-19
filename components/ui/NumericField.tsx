import React, { useEffect, useState } from 'react';
import { THEME } from '../../constants';
import { clamp } from '../../utils/helper';

export interface NumericFieldProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  precision?: number;
  unit?: string;
  defaultValue?: number;
  disabled?: boolean;
  ariaLabel: string;
  className?: string;
  onChange: (next: number) => void;
}

/**
 * Recessed flat matte numeric input (`#14171B` well, crisp 1px border, sage
 * focus border, `tabular-nums` monospaced readout) shared across workstation controls.
 */
export const NumericField: React.FC<NumericFieldProps> = ({
  value,
  min,
  max,
  step = 0.1,
  precision = 1,
  unit = '',
  defaultValue,
  disabled = false,
  ariaLabel,
  className = '',
  onChange,
}) => {
  const safeVal = Number.isFinite(value) ? clamp(value, min, max) : min;
  const formatVal = (v: number) =>
    v.toLocaleString('es', {
      minimumFractionDigits: Math.abs(v) < 1000 ? Math.min(precision, 2) : 0,
      maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : precision,
    });

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!isEditing) {
      setDraft(String(Number(safeVal.toFixed(Math.max(precision, 2)))));
    }
  }, [safeVal, precision, isEditing]);

  const commit = () => {
    setIsEditing(false);
    const cleaned = draft.trim().replace(',', '.').replace(/[^0-9eE.+-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      const snapped = step > 0 ? Math.round(parsed / step) * step : parsed;
      onChange(clamp(Number(snapped.toFixed(Math.max(precision, 3))), min, max));
    }
  };

  if (isEditing && !disabled) {
    return (
      <input
        type="text"
        autoFocus
        aria-label={ariaLabel}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setIsEditing(false);
        }}
        className={`w-[68px] text-center font-mono text-[11.5px] px-1.5 py-1 border focus:outline-none ${className}`}
        style={{
          backgroundColor: 'var(--vf-bg-primary)',
          borderColor: 'var(--vf-accent)',
          borderRadius: '4px',
          color: 'var(--vf-text-primary)',
          fontVariantNumeric: 'tabular-nums',
        }}
      />
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${ariaLabel}: ${formatVal(safeVal)}${unit ? ` ${unit}` : ''}`}
      title="Doble clic: editar · Alt+clic: restablecer"
      onClick={(e) => {
        if (disabled) return;
        if (e.altKey && defaultValue !== undefined) {
          onChange(clamp(defaultValue, min, max));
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
      className={`font-mono text-[11.5px] px-1.5 py-1 border hover:border-[var(--vf-accent)] whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${className}`}
      style={{
        backgroundColor: 'var(--vf-bg-primary)',
        borderColor: 'var(--vf-border-subtle)',
        borderRadius: '4px',
        color: disabled ? 'var(--vf-text-tertiary)' : 'var(--vf-text-primary)',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {formatVal(safeVal)}
      {unit ? ` ${unit}` : ''}
    </button>
  );
};
