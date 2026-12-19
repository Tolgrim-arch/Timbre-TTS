import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { clamp } from '../../utils/helper';
import { IconCheck } from './StudioIcons';

export interface StudioContextMenuItem {
  id: string;
  label?: string;
  shortcut?: string;
  icon?: React.ReactNode;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
  onSelect?: () => void;
}

export interface StudioContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: StudioContextMenuItem[];
  ariaLabel?: string;
  onClose: () => void;
}

/**
 * Unified flat matte desktop context menu rendered in a fixed portal with
 * viewport clamping and full keyboard navigation (ArrowUp/Down/Enter/Escape).
 */
export const StudioContextMenu: React.FC<StudioContextMenuProps> = ({
  open,
  x,
  y,
  items,
  ariaLabel,
  onClose,
}) => {
  const { tr } = useI18n();
  const resolvedAriaLabel = ariaLabel ?? tr('Menú contextual', 'Context menu', '上下文菜单', 'コンテキストメニュー');
  const menuRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const el = menuRef.current;
    const w = el?.offsetWidth ?? 220;
    const h = el?.offsetHeight ?? 200;
    setPos({
      left: clamp(x, 6, Math.max(6, window.innerWidth - w - 6)),
      top: clamp(y, 6, Math.max(6, window.innerHeight - h - 6)),
    });
    setActiveIndex(-1);
  }, [open, x, y, items.length]);

  useEffect(() => {
    if (!open) return;
    if (!previousFocusRef.current) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
          ? document.activeElement
          : null;
    }

    const restoreFocus = () => {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        requestAnimationFrame(() => prev.focus());
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      previousFocusRef.current = null;
      onClose();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const selectable = items
        .map((it, idx) => (!it.separator && !it.disabled ? idx : -1))
        .filter((i) => i >= 0);

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
          e.stopImmediatePropagation();
        }
        onClose();
        restoreFocus();
        return;
      }
      if (e.key === 'ArrowDown' && selectable.length > 0) {
        e.preventDefault();
        const curPos = selectable.indexOf(activeIndex);
        setActiveIndex(selectable[(curPos + 1) % selectable.length]);
        return;
      }
      if (e.key === 'ArrowUp' && selectable.length > 0) {
        e.preventDefault();
        const curPos = selectable.indexOf(activeIndex);
        const nextPos = curPos <= 0 ? selectable.length - 1 : curPos - 1;
        setActiveIndex(selectable[nextPos]);
        return;
      }
      if (e.key === 'Enter' && activeIndex >= 0) {
        const target = items[activeIndex];
        if (target && !target.separator && !target.disabled) {
          e.preventDefault();
          previousFocusRef.current = null;
          onClose();
          target.onSelect?.();
        }
      }
    };

    const onWindowBlur = () => onClose();

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [open, items, activeIndex, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={resolvedAriaLabel}
      className="vf-enter-popover fixed z-[110] min-w-[216px] max-w-[308px] py-1.5 px-1 flex flex-col select-none rounded-[6px]"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        backgroundColor: 'var(--vf-bg-elevated)',
        border: '1px solid var(--vf-border-subtle)',
        color: 'var(--vf-text-primary)',
        boxShadow: 'var(--vf-shadow-popover)',
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, idx) => {
        if (item.separator) {
          return (
            <div
              key={item.id}
              role="separator"
              className="my-1.5 mx-2 h-px"
              style={{ backgroundColor: '#252A32' }}
            />
          );
        }

        const isActive = idx === activeIndex;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onPointerEnter={() => {
              if (!item.disabled) setActiveIndex(idx);
            }}
            onClick={() => {
              if (item.disabled) return;
              onClose();
              item.onSelect?.();
            }}
            className="w-full px-2.5 py-1.5 rounded-[4px] text-left text-[12.5px] flex items-center justify-between gap-3 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            style={{
              backgroundColor: isActive ? '#242932' : 'transparent',
              color: item.danger
                ? THEME.dangerRed
                : item.checked
                  ? THEME.accentLight
                  : isActive
                    ? '#ECEFF3'
                    : '#C6CDD5',
            }}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                {item.checked ? (
                  <IconCheck size={12} />
                ) : item.icon ? (
                  item.icon
                ) : null}
              </span>
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <span
                className="font-mono text-[11px] shrink-0 whitespace-nowrap"
                style={{
                  color: 'var(--vf-text-secondary)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {item.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>,
    document.body,
  );
};
