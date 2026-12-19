import { Clock, X } from 'lucide-react';
import React from 'react';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { CommandHistorySnapshot } from '../../history/commandHistory';

interface CommandHistoryPopoverProps {
  snapshot: CommandHistorySnapshot;
  onUndo: () => void;
  onRedo: () => void;
  onJumpTo: (targetUndoCount: number) => void;
  onClose: () => void;
}

export const CommandHistoryPopover: React.FC<CommandHistoryPopoverProps> = ({
  snapshot,
  onUndo,
  onRedo,
  onJumpTo,
  onClose,
}) => {
  const { t, formatDateTime } = useI18n();
  const timeOpts: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  };
  // Combine undoStack (applied) + reversed redoStack (future) to show a unified timeline
  const futureChronological = [...snapshot.redoStack].reverse();
  const totalSteps = snapshot.undoStack.length + futureChronological.length;

  return (
    <div
      role="dialog"
      aria-label={t('lib.history.title')}
      className="vf-enter-popover absolute top-2 right-2 z-40 w-[min(328px,calc(100vw-16px))] max-h-[68%] rounded-[6px] p-3.5 flex flex-col gap-3 overflow-hidden"
      style={{
        backgroundColor: 'var(--vf-bg-elevated)',
        border: '1px solid var(--vf-border-subtle)',
        color: 'var(--vf-text-primary)',
        boxShadow: 'var(--vf-shadow-popover)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock size={14} style={{ color: '#9BA4AE' }} />
          <span
            className="text-[13.5px] font-semibold truncate"
            style={{ color: '#E6EAEF' }}
          >
            {t('lib.history.title')}
          </span>
          <span className="text-[11.5px] font-mono" style={{ color: '#7D8694' }}>
            {snapshot.undoCount}/{snapshot.maxHistory}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1 rounded-[4px] text-[#8A93A0] hover:text-[#ECEFF3] hover:bg-[#242932] cursor-pointer"
        >
          <X size={14} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={!snapshot.canUndo}
          onClick={onUndo}
          className="py-1.5 px-2.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#242932] disabled:opacity-35 cursor-pointer"
          style={{ backgroundColor: '#15181C' }}
        >
          ↶ {t('common.undo')}
        </button>
        <button
          type="button"
          disabled={!snapshot.canRedo}
          onClick={onRedo}
          className="py-1.5 px-2.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#242932] disabled:opacity-35 cursor-pointer"
          style={{ backgroundColor: '#15181C' }}
        >
          ↷ {t('common.redo')}
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-0.5 text-[12.5px] touch-auto">
        {totalSteps === 0 ? (
          <div
            className="py-5 text-center text-[12.5px]"
            style={{ color: '#7D8694' }}
          >
            {t('lib.history.empty')}
          </div>
        ) : (
          <>
            {[...futureChronological].reverse().map((entry, idx) => {
              const targetStep =
                snapshot.undoStack.length + (futureChronological.length - idx);
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onJumpTo(targetStep)}
                  className="w-full text-left px-2.5 py-1.5 rounded-[4px] flex items-center justify-between gap-2 opacity-50 hover:opacity-90 hover:bg-[#222730] transition-opacity cursor-pointer"
                  style={{ color: '#9BA4AE' }}
                >
                  <span className="truncate">{entry.label}</span>
                  <span className="font-mono text-[11px] shrink-0" style={{ color: '#6D7684' }}>
                    {formatDateTime(entry.timestamp, timeOpts)}
                  </span>
                </button>
              );
            })}

            {[...snapshot.undoStack].reverse().map((entry, revIdx) => {
              const stepNumber = snapshot.undoStack.length - revIdx;
              const isCurrent = revIdx === 0;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onJumpTo(stepNumber)}
                  className="w-full text-left px-2.5 py-1.5 rounded-[4px] flex items-center justify-between gap-2 hover:bg-[#242932] transition-colors cursor-pointer"
                  style={{
                    backgroundColor: isCurrent ? '#212A24' : 'transparent',
                    color: isCurrent ? THEME.accentLight : '#C6CDD5',
                  }}
                >
                  <span className="truncate font-medium">{entry.label}</span>
                  <span className="font-mono text-[11px] shrink-0" style={{ color: '#7D8694' }}>
                    {formatDateTime(entry.timestamp, timeOpts)}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onJumpTo(0)}
              className="w-full text-left px-2.5 py-1.5 rounded-[4px] text-[12px] hover:bg-[#222730] cursor-pointer"
              style={{
                color: snapshot.undoCount === 0 ? THEME.accentLight : '#7D8694',
              }}
            >
              {t('lib.history.initial')}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
