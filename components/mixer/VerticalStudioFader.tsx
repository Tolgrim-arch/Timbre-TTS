import React, { useEffect, useRef, useState } from 'react';
import { THEME } from '../../constants';
import { clamp } from '../../utils/helper';

export interface VerticalStudioFaderProps {
  label: string;
  valueDb: number;
  minDb?: number;
  maxDb?: number;
  defaultDb?: number;
  heightPx?: number;
  accentColor?: string;
  muted?: boolean;
  onChange: (nextDb: number) => void;
  onCommit?: () => void;
}

const FADER_TICKS_DB = [12, 6, 0, -6, -12, -24, -48];

/**
 * Piecewise studio console fader taper:
 * Maps [-60 .. +12 dB] -> [0 .. 1] with high resolution around 0 dB unity (0.76).
 */
function dbToFaderPos01(db: number, minDb: number, maxDb: number): number {
  const c = clamp(db, minDb, maxDb);
  if (c <= minDb + 0.05) return 0;
  if (c >= 0) {
    // 0 .. +12 dB -> 0.76 .. 1.00
    return 0.76 + (c / Math.max(0.1, maxDb)) * 0.24;
  }
  if (c >= -12) {
    // -12 .. 0 dB -> 0.52 .. 0.76
    return 0.52 + ((c + 12) / 12) * 0.24;
  }
  if (c >= -24) {
    // -24 .. -12 dB -> 0.32 .. 0.52
    return 0.32 + ((c + 24) / 12) * 0.2;
  }
  // -60 .. -24 dB -> 0.00 .. 0.32
  return ((c - minDb) / Math.max(1, -24 - minDb)) * 0.32;
}

function faderPos01ToDb(pos: number, minDb: number, maxDb: number): number {
  const p = clamp(pos, 0, 1);
  let raw: number;
  if (p >= 0.76) {
    raw = ((p - 0.76) / 0.24) * maxDb;
  } else if (p >= 0.52) {
    raw = -12 + ((p - 0.52) / 0.24) * 12;
  } else if (p >= 0.32) {
    raw = -24 + ((p - 0.32) / 0.2) * 12;
  } else {
    raw = minDb + (p / 0.32) * (-24 - minDb);
  }
  // Snap gently near 0 dB unity
  if (Math.abs(raw) < 0.18) return 0;
  return clamp(Math.round(raw * 10) / 10, minDb, maxDb);
}

const numEs = new Intl.NumberFormat('es', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * Tactile Studio Console Vertical Fader (-60 dB to +12 dB).
 * - Logarithmic console taper with 0 dB unity detent
 * - Guarded pointer capture drag (hold Shift for 4x precision), mouse wheel, keyboard
 * - Double-click resets to 0.0 dB unity
 * - Clickable inline numeric dB input
 */
export const VerticalStudioFader: React.FC<VerticalStudioFaderProps> = ({
  label,
  valueDb,
  minDb = -60,
  maxDb = 12,
  defaultDb = 0,
  heightPx = 164,
  accentColor = THEME.accentPrimary,
  muted = false,
  onChange,
  onCommit,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number | null;
    startY: number;
    startPos: number;
  }>({ pointerId: null, startY: 0, startPos: 0 });

  const safeDb = Number.isFinite(valueDb) ? clamp(valueDb, minDb, maxDb) : defaultDb;
  const pos01 = dbToFaderPos01(safeDb, minDb, maxDb);
  const capHeight = 24;
  const usableTrackH = Math.max(40, heightPx - capHeight);
  const capTopPx = (1 - pos01) * usableTrackH;

  useEffect(() => {
    if (!isDragging) return;
    const onBlur = () => {
      dragRef.current.pointerId = null;
      setIsDragging(false);
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [isDragging]);

  const commitDraft = () => {
    setIsEditing(false);
    const cleaned = draft.trim().replace(',', '.').replace(/[^0-9.+-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      onChange(clamp(Math.round(parsed * 10) / 10, minDb, maxDb));
      onCommit?.();
    }
  };

  const formattedDb =
    safeDb <= minDb + 0.05
      ? '−∞ dB'
      : `${safeDb > 0 ? '+' : ''}${numEs.format(safeDb)} dB`;

  const releaseDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return;
    dragRef.current.pointerId = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore stale capture release
      }
    }
    onCommit?.();
  };

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={minDb}
        aria-valuemax={maxDb}
        aria-valuenow={safeDb}
        title={`${label} · Doble clic: editar · Shift: ajuste fino (0,1 dB) · Alt+clic: restablecer`}
        className="relative w-12 flex items-center justify-center touch-none rounded focus:outline-none focus:ring-1"
        style={{
          height: heightPx,
          cursor: isDragging ? 'ns-resize' : 'grab',
          WebkitTouchCallout: 'none',
          opacity: muted ? 0.55 : 1,
        }}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={() => {
          onChange(defaultDb);
          onCommit?.();
        }}
        onWheel={(e) => {
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          if (e.shiftKey) {
            onChange(clamp(Math.round((safeDb + dir * 0.1) * 10) / 10, minDb, maxDb));
          } else {
            onChange(faderPos01ToDb(pos01 + dir * 0.024, minDb, maxDb));
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(
              e.shiftKey
                ? clamp(Math.round((safeDb + 0.1) * 10) / 10, minDb, maxDb)
                : faderPos01ToDb(pos01 + 0.03, minDb, maxDb),
            );
            onCommit?.();
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(
              e.shiftKey
                ? clamp(Math.round((safeDb - 0.1) * 10) / 10, minDb, maxDb)
                : faderPos01ToDb(pos01 - 0.03, minDb, maxDb),
            );
            onCommit?.();
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(defaultDb);
            onCommit?.();
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.altKey) {
            onChange(defaultDb);
            onCommit?.();
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          // Jump smoothly if user clicks outside the cap, or drag relative from current pos
          const localY = e.clientY - rect.top - capHeight / 2;
          const clickedPos = clamp(1 - localY / usableTrackH, 0, 1);
          const distFromCap = Math.abs(e.clientY - (rect.top + capTopPx + capHeight / 2));
          const initPos = distFromCap > 16 && !e.shiftKey ? clickedPos : pos01;
          if (distFromCap > 16 && !e.shiftKey) {
            onChange(faderPos01ToDb(initPos, minDb, maxDb));
          }

          dragRef.current = {
            pointerId: e.pointerId,
            startY: e.clientY,
            startPos: initPos,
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
          if (dragRef.current.pointerId !== e.pointerId) return;
          const dy = dragRef.current.startY - e.clientY;
          const scale = e.shiftKey ? usableTrackH * 10 : usableTrackH;
          const nextPos = clamp(dragRef.current.startPos + dy / Math.max(1, scale), 0, 1);
          onChange(faderPos01ToDb(nextPos, minDb, maxDb));
        }}
        onPointerUp={releaseDrag}
        onPointerCancel={releaseDrag}
        onLostPointerCapture={releaseDrag}
      >
        {/* Console Scale Ticks (Left side of slot) */}
        <div className="pointer-events-none absolute inset-y-0 left-0 right-0">
          {FADER_TICKS_DB.map((tk) => {
            const p = dbToFaderPos01(tk, minDb, maxDb);
            const y = (1 - p) * usableTrackH + capHeight / 2;
            const isUnity = tk === 0;
            return (
              <div
                key={tk}
                className="absolute left-0 right-0 flex items-center justify-between"
                style={{ top: y }}
              >
                <div
                  style={{
                    width: isUnity ? 11 : 6,
                    height: isUnity ? 1.5 : 1,
                    backgroundColor: isUnity
                      ? THEME.accentLight
                      : '#363C46',
                  }}
                />
                <div
                  style={{
                    width: isUnity ? 11 : 6,
                    height: isUnity ? 1.5 : 1,
                    backgroundColor: isUnity
                      ? THEME.accentLight
                      : '#363C46',
                  }}
                />
              </div>
            );
          })}
        </div>

        {/* Recessed Flat Matte Fader Track Slot */}
        <div
          className="pointer-events-none relative w-[6px] rounded-sm overflow-hidden border"
          style={{
            height: heightPx - 12,
            backgroundColor: 'var(--vf-bg-primary)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          {/* Active level fill below cap */}
          <div
            className="absolute left-0 right-0 bottom-0"
            style={{
              height: `${Math.round(pos01 * 100)}%`,
              backgroundColor: muted ? 'var(--vf-text-tertiary)' : accentColor,
              opacity: 0.55,
            }}
          />
        </div>

        {/* Flat Matte Studio Fader Cap (zero gradients, zero heavy shadows) */}
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-8 rounded-[4px] border flex flex-col items-center justify-center"
          style={{
            top: capTopPx,
            height: capHeight,
            backgroundColor: 'var(--vf-bg-elevated)',
            borderColor: isDragging ? 'var(--vf-accent)' : 'var(--vf-border-strong)',
            boxShadow: isDragging ? '0 0 0 1px var(--vf-accent)' : 'none',
          }}
        >
          <div
            className="w-5 h-[2px] rounded-sm"
            style={{
              backgroundColor: muted
                ? 'var(--vf-text-tertiary)'
                : safeDb === 0
                  ? 'var(--vf-accent)'
                  : 'var(--vf-text-primary)',
            }}
          />
        </div>
      </div>

      {/* Inline Editable dB Numeric Readout */}
      {isEditing ? (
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
          aria-label={`Valor dB de ${label}`}
          className="w-[62px] text-center font-mono text-[10px] rounded border px-1 py-0.5 focus:outline-none"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.accentPrimary,
            color: THEME.textPrimary,
          }}
        />
      ) : (
        <button
          type="button"
          onClick={(e) => {
            if (e.altKey) {
              onChange(defaultDb);
              onCommit?.();
              return;
            }
            setDraft(safeDb <= minDb + 0.05 ? '-60' : String(safeDb));
            setIsEditing(true);
          }}
          onDoubleClick={() => {
            setDraft(safeDb <= minDb + 0.05 ? '-60' : String(safeDb));
            setIsEditing(true);
          }}
          title="Doble clic: editar · Shift: ajuste fino (0,1 dB) · Alt+clic: restablecer"
          className="w-[62px] text-center font-mono text-[10px] px-1 py-0.5 rounded border hover:border-[#7E9A84] whitespace-nowrap"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor:
              safeDb > 0
                ? 'rgba(201, 162, 91, 0.55)'
                : THEME.borderSubtle,
            color:
              muted
                ? THEME.textMuted
                : safeDb > 0
                  ? THEME.warningAmber
                  : THEME.textPrimary,
          }}
        >
          {formattedDb}
        </button>
      )}
    </div>
  );
};
