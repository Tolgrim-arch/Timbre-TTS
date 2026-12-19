import { AlertCircle, AlertTriangle, Check, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';

export interface ToastItem {
  id: string;
  text: string;
  tone: 'ok' | 'warn' | 'err';
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
}

export interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  /** Bottom offset class so toasts never cover bottom player/transport bar */
  bottomClassName?: string;
}

const SingleToast: React.FC<{
  item: ToastItem;
  onDismiss: (id: string) => void;
}> = ({ item, onDismiss }) => {
  const { t } = useI18n();
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef(Date.now());
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (paused) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(800, remainingRef.current - elapsed);
      return;
    }

    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismiss(item.id);
    }, remainingRef.current);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [paused, item.id, onDismiss]);

  const accentColor =
    item.tone === 'err'
      ? 'var(--vf-error)'
      : item.tone === 'warn'
        ? 'var(--vf-warning)'
        : 'var(--vf-accent)';

  const Icon =
    item.tone === 'err'
      ? AlertCircle
      : item.tone === 'warn'
        ? AlertTriangle
        : Check;

  const isError = item.tone === 'err';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="vf-enter-toast pointer-events-auto w-full max-w-[420px] rounded-[6px] border px-3.5 py-2.5 flex items-start gap-2.5 text-[12.5px] leading-snug"
      style={{
        backgroundColor: 'var(--vf-bg-elevated)',
        borderColor: 'var(--vf-border-subtle)',
        borderLeft: `3px solid ${accentColor}`,
        boxShadow: 'var(--vf-shadow-popover)',
        color: 'var(--vf-text-primary)',
      }}
    >
      <Icon
        size={15}
        className="shrink-0 mt-[1px]"
        style={{ color: accentColor }}
        aria-hidden="true"
      />

      <div className="min-w-0 flex-1 flex flex-col gap-1.5">
        <span className="break-words">{item.text}</span>
        {item.actionLabel && item.onAction && (
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => {
                const fn = item.onAction;
                onDismiss(item.id);
                fn?.();
              }}
              className="vf-pressable h-7 px-2.5 rounded-[4px] text-[11.5px] font-semibold cursor-pointer transition-colors hover:opacity-90"
              style={{
                backgroundColor: isError ? 'var(--vf-error)' : 'var(--vf-accent)',
                color: 'var(--vf-accent-text-on)',
              }}
            >
              {item.actionLabel}
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label={t('notice.hideAria')}
        className="w-6 h-6 -mr-1 -mt-0.5 rounded-[4px] flex items-center justify-center shrink-0 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-secondary)] transition-colors cursor-pointer"
      >
        <X size={13} />
      </button>
    </div>
  );
};

/**
 * Non-intrusive stacking toast notification host (max 3 visible).
 * Anchored strictly ABOVE the bottom player/transport bar so Play/Pause and
 * waveform scrubbing are never obstructed.
 */
export const ToastStack: React.FC<ToastStackProps> = ({
  toasts,
  onDismiss,
  bottomClassName = 'bottom-[76px]',
}) => {
  if (toasts.length === 0) return null;
  const visible = toasts.slice(-3);

  return (
    <div
      aria-label="Notifications"
      className={`pointer-events-none fixed ${bottomClassName} right-3 sm:right-5 z-[95] flex flex-col items-end gap-2 max-w-[calc(100vw-24px)]`}
    >
      {visible.map((item) => (
        <SingleToast key={item.id} item={item} onDismiss={onDismiss} />
      ))}
    </div>
  );
};
