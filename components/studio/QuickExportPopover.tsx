import { Download, Sliders } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { gameAudio } from '../../utils/helper';

export interface QuickExportPopoverProps {
  open: boolean;
  canExportActiveWav: boolean;
  canExportMixdownWav: boolean;
  mixdownLabel?: string;
  isExporting?: boolean;
  anchor?: 'above' | 'below';
  onExportActiveWav: () => void;
  onExportMixdownWav: () => void;
  onOpenAdvancedExport: () => void;
  onClose: () => void;
}

/**
 * Contextual Quick Export popover triggered by any `Exportar` button across the studio.
 * Keeps daily WAV export immediate and one-click while opening the full `ExportWorkspace`
 * only on demand.
 */
export const QuickExportPopover: React.FC<QuickExportPopoverProps> = ({
  open,
  canExportActiveWav,
  canExportMixdownWav,
  mixdownLabel,
  isExporting = false,
  anchor = 'above',
  onExportActiveWav,
  onExportMixdownWav,
  onOpenAdvancedExport,
  onClose,
}) => {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const resolvedMixdownLabel = mixdownLabel ?? t('player.mixdownDefault');

  useEffect(() => {
    if (!open) return;
    const getItems = () =>
      ref.current
        ? Array.from(
            ref.current.querySelectorAll<HTMLButtonElement>(
              '[role="menuitem"]:not([disabled])',
            ),
          )
        : [];
    const raf = requestAnimationFrame(() => {
      getItems()[0]?.focus();
    });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-export-toggle="true"]')) return;
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
          e.stopImmediatePropagation();
        }
        onClose();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = getItems();
        if (items.length === 0) return;
        e.preventDefault();
        const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = curIdx < 0 ? 0 : (curIdx + step + items.length) % items.length;
        items[nextIdx]?.focus();
      }
    };
    const timer = window.setTimeout(() => {
      window.addEventListener('pointerdown', onPointerDown, true);
    }, 0);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t('player.exportMenuAria')}
      className={`absolute right-0 z-50 w-[276px] rounded-[6px] p-1.5 flex flex-col gap-0.5 ${
        anchor === 'above'
          ? 'vf-enter-popover-up bottom-[calc(100%+10px)]'
          : 'vf-enter-popover top-[calc(100%+8px)]'
      }`}
      style={{
        backgroundColor: 'var(--vf-bg-elevated)',
        border: '1px solid var(--vf-border-subtle)',
        boxShadow: 'var(--vf-shadow-popover)',
      }}
    >
      <div
        className="px-2.5 pt-1.5 pb-1 text-[11.5px] font-medium"
        style={{ color: 'var(--vf-text-secondary)' }}
      >
        {t('player.quickExport')}
      </div>

      <button
        type="button"
        role="menuitem"
        disabled={!canExportActiveWav || isExporting}
        onClick={() => {
          gameAudio.playCrispClick();
          onExportActiveWav();
        }}
        className="w-full px-2.5 py-2 rounded-[4px] text-left flex items-start gap-2.5 transition-colors hover:bg-[var(--vf-bg-secondary)] disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed"
        style={{ color: 'var(--vf-text-primary)' }}
      >
        <Download
          size={16}
          className="shrink-0 mt-0.5"
          style={{
            color: canExportActiveWav
              ? 'var(--vf-text-primary)'
              : 'var(--vf-text-tertiary)',
          }}
        />
        <div className="min-w-0 flex flex-col">
          <span className="text-[13.5px] font-medium leading-tight">
            {isExporting ? t('player.generatingFile') : t('player.exportWav')}
          </span>
          <span className="text-[11.5px] leading-snug" style={{ color: 'var(--vf-text-secondary)' }}>
            {canExportActiveWav
              ? t('player.activeReady')
              : t('player.noSavedAudio')}
          </span>
        </div>
      </button>

      <button
        type="button"
        role="menuitem"
        disabled={!canExportMixdownWav || isExporting}
        onClick={() => {
          gameAudio.playCrispClick();
          onExportMixdownWav();
        }}
        className="w-full px-2.5 py-2 rounded-[4px] text-left flex items-start gap-2.5 transition-colors hover:bg-[var(--vf-bg-secondary)] disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed"
        style={{ color: 'var(--vf-text-primary)' }}
      >
        <Download
          size={16}
          className="shrink-0 mt-0.5"
          style={{
            color: canExportMixdownWav
              ? 'var(--vf-text-primary)'
              : 'var(--vf-text-tertiary)',
          }}
        />
        <div className="min-w-0 flex flex-col">
          <span className="text-[13.5px] font-medium leading-tight">
            {resolvedMixdownLabel}
          </span>
          <span className="text-[11.5px] leading-snug" style={{ color: 'var(--vf-text-secondary)' }}>
            {canExportMixdownWav
              ? t('player.mixReady')
              : t('player.addClipHint')}
          </span>
        </div>
      </button>

      <div className="my-1 mx-2 h-px" style={{ backgroundColor: 'var(--vf-border-subtle)' }} />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          gameAudio.playCrispClick();
          onOpenAdvancedExport();
        }}
        className="w-full px-2.5 py-2 rounded-[4px] text-left flex items-center gap-2.5 transition-colors hover:bg-[var(--vf-bg-secondary)] cursor-pointer"
        style={{ color: 'var(--vf-text-primary)' }}
      >
        <Sliders size={16} className="shrink-0" style={{ color: 'var(--vf-text-secondary)' }} />
        <span className="text-[13.5px] font-medium">
          {t('player.advancedExport')}
        </span>
      </button>
    </div>
  );
};
