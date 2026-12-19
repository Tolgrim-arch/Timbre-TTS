import React, { useRef, useState } from 'react';
import { THEME } from '../../constants';
import { clamp } from '../../utils/helper';

export interface DockSplitHandleProps {
  orientation: 'vertical' | 'horizontal';
  currentSizePx: number;
  minPx: number;
  maxPx: number;
  /** Invert drag direction (e.g. right dock widens when dragging left, bottom widens when dragging up) */
  invert?: boolean;
  ariaLabel: string;
  onResize: (nextSizePx: number) => void;
  onReset: () => void;
}

/**
 * Crisp 4px resizable splitter bar for desktop docking zones.
 * - Uses `setPointerCapture` for silky mouse & touch resizing
 * - Highlights with a muted `#7E9A84` hairline on hover/active
 * - Double-click resets zone size to workspace default
 * - Full keyboard accessibility (`ArrowLeft`/`Right`/`Up`/`Down`, Shift = 40px)
 */
export const DockSplitHandle: React.FC<DockSplitHandleProps> = ({
  orientation,
  currentSizePx,
  minPx,
  maxPx,
  invert = false,
  ariaLabel,
  onResize,
  onReset,
}) => {
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number | null;
    startPos: number;
    startSize: number;
  }>({ pointerId: null, startPos: 0, startSize: currentSizePx });

  const isVertical = orientation === 'vertical';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      pointerId: e.pointerId,
      startPos: isVertical ? e.clientX : e.clientY,
      startSize: currentSizePx,
    };
    setDragging(true);
    if (e.currentTarget.isConnected) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return;
    const curPos = isVertical ? e.clientX : e.clientY;
    const delta = (curPos - dragRef.current.startPos) * (invert ? -1 : 1);
    onResize(Math.round(clamp(dragRef.current.startSize + delta, minPx, maxPx)));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.pointerId !== e.pointerId) return;
    dragRef.current.pointerId = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 12;
    if (isVertical) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onResize(clamp(currentSizePx + (invert ? step : -step), minPx, maxPx));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onResize(clamp(currentSizePx + (invert ? -step : step), minPx, maxPx));
      }
    } else {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        onResize(clamp(currentSizePx + (invert ? step : -step), minPx, maxPx));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onResize(clamp(currentSizePx + (invert ? -step : step), minPx, maxPx));
      }
    }
    if (e.key === 'Home') {
      e.preventDefault();
      onReset();
    }
  };

  const active = hovered || dragging;

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-orientation={orientation}
      aria-valuenow={Math.round(currentSizePx)}
      aria-valuemin={minPx}
      aria-valuemax={maxPx}
      title={`${ariaLabel} (doble clic para restablecer)`}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={() => {
        dragRef.current.pointerId = null;
        setDragging(false);
      }}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      className={`shrink-0 select-none touch-none relative flex items-center justify-center focus:outline-none ${
        isVertical ? 'w-[4px] h-full cursor-col-resize' : 'h-[4px] w-full cursor-row-resize'
      }`}
      style={{
        backgroundColor: THEME.bgDeep,
      }}
    >
      <div
        className={isVertical ? 'w-[1px] h-full' : 'h-[1px] w-full'}
        style={{
          backgroundColor: active ? THEME.accentPrimary : THEME.borderSubtle,
          transition: dragging ? 'none' : 'background-color 120ms ease',
        }}
      />
    </div>
  );
};
