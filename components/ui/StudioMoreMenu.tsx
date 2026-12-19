import React, { useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { gameAudio } from '../../utils/helper';
import { StudioContextMenu, StudioContextMenuItem } from './StudioContextMenu';
import { IconMoreDots } from './StudioIcons';

export interface StudioMoreMenuProps {
  items: StudioContextMenuItem[];
  ariaLabel?: string;
  title?: string;
  label?: string;
  align?: 'left' | 'right';
  size?: 'sm' | 'md';
  className?: string;
  stopPropagation?: boolean;
}

/**
 * Discreet borderless `⋯` overflow menu button that opens the unified
 * viewport-clamped `StudioContextMenu`. Keeps toolbars & rows calm by moving
 * secondary/infrequent operations out of permanent chrome.
 */
export const StudioMoreMenu: React.FC<StudioMoreMenuProps> = ({
  items,
  ariaLabel,
  title,
  label,
  align = 'right',
  size = 'sm',
  className = '',
  stopPropagation = true,
}) => {
  const { tr } = useI18n();
  const resolvedAriaLabel = ariaLabel ?? tr('Más acciones', 'More actions', '更多操作', 'その他の操作');
  const resolvedTitle = title ?? tr('Más acciones', 'More actions', '更多操作', 'その他の操作');
  const btnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  const openMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) e.stopPropagation();
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    gameAudio.playCrispClick();
    if (menuPos) {
      setMenuPos(null);
      return;
    }
    setMenuPos({
      x: align === 'right' ? Math.max(8, rect.right - 220) : rect.left,
      y: rect.bottom + 4,
    });
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={resolvedAriaLabel}
        aria-haspopup="menu"
        aria-expanded={menuPos !== null}
        title={resolvedTitle}
        onClick={openMenu}
        className={`inline-flex items-center justify-center gap-1 rounded-[6px] transition-colors text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0 ${
          label
            ? 'h-9 px-3 text-[13.5px] font-medium'
            : size === 'md'
              ? 'w-8 h-8'
              : 'w-7 h-7'
        } ${menuPos ? 'bg-[var(--vf-bg-elevated)] text-[var(--vf-text-primary)]' : ''} ${className}`}
      >
        <IconMoreDots size={size === 'md' ? 16 : 14} />
        {label && <span>{label}</span>}
      </button>

      {menuPos && (
        <StudioContextMenu
          open
          x={menuPos.x}
          y={menuPos.y}
          items={items}
          ariaLabel={resolvedAriaLabel}
          onClose={() => setMenuPos(null)}
        />
      )}
    </>
  );
};
