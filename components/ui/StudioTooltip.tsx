import { Info } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { clamp } from '../../utils/helper';

export interface StudioTooltipProps {
  content: React.ReactNode;
  shortcut?: string;
  delayMs?: number;
  side?: 'top' | 'bottom' | 'left' | 'right';
  disabled?: boolean;
  children: React.ReactElement;
}

/**
 * Fast, flat matte workstation tooltip rendered via fixed portal so it is never
 * clipped by `overflow: hidden` dock containers. Zero blur, zero bounce.
 */
export const StudioTooltip: React.FC<StudioTooltipProps> = ({
  content,
  shortcut,
  delayMs = 320,
  side = 'bottom',
  disabled = false,
  children,
}) => {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });
  const triggerRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const estW = 220;
    const estH = 30;
    let left = rect.left + rect.width / 2;
    let top = rect.bottom + gap;

    if (side === 'top') {
      top = rect.top - estH - gap;
    } else if (side === 'left') {
      left = rect.left - estW - gap;
      top = rect.top + rect.height / 2 - estH / 2;
    } else if (side === 'right') {
      left = rect.right + gap;
      top = rect.top + rect.height / 2 - estH / 2;
    }

    if (side === 'top' || side === 'bottom') {
      left = clamp(left - estW / 2, 8, Math.max(8, window.innerWidth - estW - 8));
      top = clamp(top, 8, Math.max(8, window.innerHeight - estH - 8));
    } else {
      left = clamp(left, 8, Math.max(8, window.innerWidth - estW - 8));
      top = clamp(top, 8, Math.max(8, window.innerHeight - estH - 8));
    }

    setCoords({ left, top });
  }, [side]);

  const scheduleShow = useCallback(() => {
    if (disabled || !content) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      updatePosition();
      setVisible(true);
    }, delayMs);
  }, [disabled, content, clearTimer, updatePosition, delayMs]);

  const hide = useCallback(() => {
    clearTimer();
    setVisible(false);
  }, [clearTimer]);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  useEffect(() => {
    if (!visible) return;
    const onHide = () => hide();
    window.addEventListener('pointerdown', onHide, true);
    window.addEventListener('scroll', onHide, true);
    window.addEventListener('keydown', onHide, true);
    return () => {
      window.removeEventListener('pointerdown', onHide, true);
      window.removeEventListener('scroll', onHide, true);
      window.removeEventListener('keydown', onHide, true);
    };
  }, [visible, hide]);

  const childProps = children.props as Record<string, unknown>;
  const cloned = React.cloneElement(children, {
    ref: (node: HTMLElement | null) => {
      triggerRef.current = node;
      const origRef = (children as unknown as { ref?: React.Ref<HTMLElement> }).ref;
      if (typeof origRef === 'function') origRef(node);
      else if (origRef && typeof origRef === 'object' && 'current' in origRef) {
        (origRef as React.MutableRefObject<HTMLElement | null>).current = node;
      }
    },
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') scheduleShow();
      if (typeof childProps.onPointerEnter === 'function') {
        childProps.onPointerEnter(e);
      }
    },
    onPointerLeave: (e: React.PointerEvent) => {
      hide();
      if (typeof childProps.onPointerLeave === 'function') {
        childProps.onPointerLeave(e);
      }
    },
    onFocus: (e: React.FocusEvent) => {
      scheduleShow();
      if (typeof childProps.onFocus === 'function') {
        childProps.onFocus(e);
      }
    },
    onBlur: (e: React.FocusEvent) => {
      hide();
      if (typeof childProps.onBlur === 'function') {
        childProps.onBlur(e);
      }
    },
    onPointerDown: (e: React.PointerEvent) => {
      hide();
      if (typeof childProps.onPointerDown === 'function') {
        childProps.onPointerDown(e);
      }
    },
  } as React.Attributes);

  return (
    <>
      {cloned}
      {visible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[120] px-2.5 py-1.5 border flex items-center gap-2 text-[12px] leading-snug max-w-[300px] rounded-[6px]"
            style={{
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              backgroundColor: 'var(--vf-bg-elevated)',
              borderColor: 'var(--vf-border-subtle)',
              color: 'var(--vf-text-primary)',
              boxShadow: 'var(--vf-shadow-popover)',
            }}
          >
            <span className="break-words">{content}</span>
            {shortcut && (
              <kbd
                className="font-mono text-[11px] px-1.5 py-0.5 shrink-0 whitespace-nowrap rounded-[4px]"
                style={{
                  backgroundColor: 'var(--vf-bg-primary)',
                  color: 'var(--vf-text-secondary)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {shortcut}
              </kbd>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};

/**
 * Subtle neutral info icon that reveals technical explanations or disclaimers
 * strictly on hover/focus via `StudioTooltip` instead of permanent UI text.
 */
export const InfoHint: React.FC<{
  content: React.ReactNode;
  shortcut?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  size?: number;
  label?: string;
}> = ({
  content,
  shortcut,
  side = 'top',
  size = 16,
  label,
}) => {
  const { tr } = useI18n();
  const resolvedLabel = label ?? tr('Más información', 'More info');
  return (
    <StudioTooltip content={content} shortcut={shortcut} side={side} delayMs={180}>
      <span
        tabIndex={0}
        role="img"
        aria-label={resolvedLabel}
        className="inline-flex items-center justify-center rounded-full text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] focus:outline-none cursor-help shrink-0"
      >
        <Info size={size} />
      </span>
    </StudioTooltip>
  );
};
