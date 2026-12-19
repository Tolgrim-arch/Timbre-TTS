import React, { useRef, useState } from 'react';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { clamp } from '../../utils/helper';
import { InfoHint, StudioTooltip } from '../ui';

export interface PrecisionSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  unit?: string;
  bipolar?: boolean;
  disabled?: boolean;
  precision?: number;
  /** Optional custom value formatter for plain-language display (e.g. "1,00×" or "+2,0 semitonos") */
  formatValue?: (val: number) => string;
  /** Plain-language explanation shown on hover/focus via StudioTooltip and subtle Info icon */
  tooltip?: string;
  /** Optional subtle helper line rendered below the slider only when needed (e.g., disabled reason) */
  helperText?: string;
  /** Visual comfort variant: 'essential' gives larger 14px Inter labels & generous track spacing */
  variant?: 'default' | 'essential';
  onChange: (next: number) => void;
}

/**
 * High-precision horizontal studio slider with:
 * - Desaturated sage active track fill
 * - Shift = 0.1x fine precision drag / wheel / arrow keys
 * - Alt+Click or Double-click track resets to `defaultValue`
 * - Double-click (or click) numeric readout opens inline edit
 * - Optional plain-language tooltip via StudioTooltip / InfoHint
 */
export const PrecisionSlider: React.FC<PrecisionSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.1,
  defaultValue,
  unit = '',
  bipolar = false,
  disabled = false,
  precision = 1,
  formatValue,
  tooltip,
  helperText,
  variant = 'default',
  onChange,
}) => {
  const { locale, tr } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number | null;
    startX: number;
    startVal: number;
    width: number;
  }>({ pointerId: null, startX: 0, startVal: defaultValue, width: 120 });

  const safeVal = Number.isFinite(value) ? clamp(value, min, max) : defaultValue;
  const range = Math.max(1e-6, max - min);
  const pct = clamp(((safeVal - min) / range) * 100, 0, 100);
  const zeroPct = bipolar ? clamp(((0 - min) / range) * 100, 0, 100) : 0;

  const fillLeft = bipolar ? Math.min(zeroPct, pct) : 0;
  const fillWidth = bipolar ? Math.abs(pct - zeroPct) : pct;

  const isEssential = variant === 'essential';

  const formattedNumber = (() => {
    const str = safeVal.toLocaleString(locale, {
      minimumFractionDigits:
        precision > 0 && Math.abs(safeVal) < 1000 ? Math.min(precision, 2) : 0,
      maximumFractionDigits: Math.abs(safeVal) >= 1000 ? 0 : precision,
    });
    return bipolar && safeVal > 0 ? `+${str}` : str;
  })();

  const displayReadout = formatValue
    ? formatValue(safeVal)
    : `${formattedNumber}${unit ? ` ${unit}` : ''}`;

  const gestureHint = tr(
    'Arrastra para ajustar · Doble clic en el valor para escribir · Shift para ajuste fino · Alt+clic para restablecer.',
    'Drag to adjust · Double-click value to type · Shift for fine tune · Alt+click to reset.',
    '拖动调节 · 双击数值直接输入 · Shift 微调 · Alt+点击重置。',
    'ドラッグで調整 · 値をダブルクリックで入力 · Shift で微調整 · Alt+クリックでリセット。',
    '드래그하여 조정 · 값 더블 클릭으로 직접 입력 · Shift 미세 조정 · Alt+클릭 초기화.',
    'Перетащите для настройки · Двойной клик для ввода · Shift для точности · Alt+клик для сброса.',
  );
  const combinedTooltip = tooltip ? `${tooltip} ${gestureHint}` : undefined;

  const snapAndClamp = (raw: number, fine = false): number => {
    const effStep = fine ? step * 0.1 : step;
    const snapped = effStep > 0 ? Math.round(raw / effStep) * effStep : raw;
    return clamp(Number(snapped.toFixed(Math.max(precision + (fine ? 1 : 0), 3))), min, max);
  };

  const commit = () => {
    setEditing(false);
    const cleaned = draft.trim().replace(',', '.').replace(/[^0-9eE.+-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      onChange(clamp(parsed, min, max));
    }
  };

  const labelNode = (
    <span
      className={`${isEssential ? 'text-[14px]' : 'text-[13px]'} font-medium truncate`}
      style={{ color: isEssential ? 'var(--vf-text-primary)' : 'var(--vf-text-secondary)' }}
    >
      {label}
    </span>
  );

  return (
    <div
      data-dragging={isDragging ? 'true' : undefined}
      className={`flex flex-col ${isEssential ? 'gap-1.5' : 'gap-1'} w-full min-w-0`}
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {tooltip ? (
            <StudioTooltip content={tooltip} side="top" delayMs={220}>
              <span className="inline-flex items-center min-w-0 cursor-help">
                {labelNode}
              </span>
            </StudioTooltip>
          ) : (
            labelNode
          )}
          {combinedTooltip && (
            <InfoHint
              content={combinedTooltip}
              side="top"
              size={isEssential ? 15 : 14}
              label={tr(`Ayuda sobre ${label}`, `Help for ${label}`, `${label} 帮助`, `${label} のヘルプ`, `${label} 도움말`, `Справка: ${label}`)}
            />
          )}
        </div>

        {editing && !disabled ? (
          <input
            type="text"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setEditing(false);
            }}
            aria-label={tr(`Valor numérico de ${label}`, `${label} numeric value`, `${label} 数值`, `${label} の数値`, `${label} 숫자 값`, `Числовое значение: ${label}`)}
            className="w-24 text-right font-mono text-[12px] border px-1.5 py-0.5 rounded-[4px] focus:outline-none shrink-0"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              borderColor: THEME.accentPrimary,
              color: THEME.textPrimary,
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
              setEditing(true);
            }}
            onDoubleClick={() => {
              if (disabled) return;
              setDraft(String(Number(safeVal.toFixed(Math.max(precision, 2)))));
              setEditing(true);
            }}
            title={
              disabled
                ? undefined
                :                  tr(
                    'Doble clic: escribir valor · Alt+clic: restablecer',
                    'Double-click: type value · Alt+click: reset',
                    '双击：输入数值 · Alt+点击：重置',
                    'ダブルクリック: 数値入力 · Alt+クリック: リセット',
                    '더블 클릭: 값 입력 · Alt+클릭: 초기화',
                    'Двойной клик: ввод · Alt+клик: сброс',
                  )
            }
            className={`vf-slider-value font-mono ${isEssential ? 'text-[12.5px]' : 'text-[12px]'} px-1.5 py-0.5 rounded-[4px] hover:bg-[var(--vf-bg-elevated)] hover:text-[var(--vf-text-primary)] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed shrink-0 transition-colors`}
            style={{
              color: disabled
                ? 'var(--vf-text-tertiary)'
                : isEssential
                  ? 'var(--vf-accent)'
                  : 'var(--vf-text-secondary)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {displayReadout}
          </button>
        )}
      </div>

      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={safeVal}
        aria-valuetext={displayReadout}
        aria-disabled={disabled}
        className={`relative ${isEssential ? 'h-7' : 'h-6'} flex items-center cursor-pointer touch-none select-none focus:outline-none`}
        onDoubleClick={() => {
          if (!disabled) onChange(defaultValue);
        }}
        onWheel={(e) => {
          if (disabled) return;
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          const mult = e.shiftKey ? 0.1 : 1;
          onChange(snapAndClamp(safeVal + dir * step * mult, e.shiftKey));
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          const mult = e.shiftKey ? 0.1 : 1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(snapAndClamp(safeVal + step * mult, e.shiftKey));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(snapAndClamp(safeVal - step * mult, e.shiftKey));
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
          const rect = e.currentTarget.getBoundingClientRect();
          const width = Math.max(40, rect.width);
          const clickedNorm = clamp((e.clientX - rect.left) / width, 0, 1);
          const clickedVal = e.shiftKey ? safeVal : snapAndClamp(min + clickedNorm * range, false);
          if (!e.shiftKey) {
            onChange(clickedVal);
          }
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startVal: clickedVal,
            width,
          };
          setIsDragging(true);
          if (e.currentTarget.isConnected) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic capture error
            }
          }
        }}
        onPointerMove={(e) => {
          if (disabled || dragRef.current.pointerId !== e.pointerId) return;
          const dx = e.clientX - dragRef.current.startX;
          const mult = e.shiftKey ? 0.1 : 1;
          const nextVal = dragRef.current.startVal + (dx / dragRef.current.width) * range * mult;
          onChange(snapAndClamp(nextVal, e.shiftKey));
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
        onPointerCancel={() => {
          dragRef.current.pointerId = null;
          setIsDragging(false);
        }}
        onLostPointerCapture={() => {
          dragRef.current.pointerId = null;
          setIsDragging(false);
        }}
      >
        {/* Background rail */}
        <div
          className={`pointer-events-none w-full ${isEssential ? 'h-[6px]' : 'h-[5px]'} relative overflow-hidden border`}
          style={{
            backgroundColor: 'var(--vf-bg-elevated)',
            borderColor: 'var(--vf-border-subtle)',
            borderRadius: '4px',
          }}
        >
          <div
            className="absolute top-0 bottom-0"
            style={{
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
              backgroundColor: disabled ? 'var(--vf-text-tertiary)' : 'var(--vf-accent)',
            }}
          />
        </div>

        {/* Center zero marker for bipolar sliders */}
        {bipolar && (
          <div
            className="pointer-events-none absolute top-1 bottom-1 w-px"
            style={{
              left: `${zeroPct}%`,
              backgroundColor: 'var(--vf-border-strong)',
            }}
          />
        )}

        {/* Custom thumb visual */}
        <div
          className={`vf-slider-thumb pointer-events-none absolute ${isEssential ? 'w-3.5 h-4' : 'w-2.5 h-3.5'} border -translate-x-1/2`}
          style={{
            left: `${pct}%`,
            backgroundColor: disabled ? 'var(--vf-bg-elevated)' : 'var(--vf-accent-hover)',
            borderColor: 'var(--vf-bg-primary)',
            borderRadius: '4px',
          }}
        />
      </div>

      {helperText && (
        <span
          className="text-[11.5px] leading-snug"
          style={{ color: 'var(--vf-text-secondary)' }}
        >
          {helperText}
        </span>
      )}
    </div>
  );
};
