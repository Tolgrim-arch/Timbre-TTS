import { Clock, RotateCw, X } from 'lucide-react';
import React from 'react';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { AutosaveSnapshotRecord } from '../../storage/projectSchema';

interface SessionRecoveryBannerProps {
  snapshot: AutosaveSnapshotRecord;
  isRestoring: boolean;
  onRestore: () => void;
  onDiscard: () => void;
}

export const SessionRecoveryBanner: React.FC<SessionRecoveryBannerProps> = ({
  snapshot,
  isRestoring,
  onRestore,
  onDiscard,
}) => {
  const { t, formatDateTime } = useI18n();
  const blockCount = snapshot.document.script.blocks.length;
  const trackCount = snapshot.document.multitrack.tracks.length;
  const audioCount = snapshot.document.audioAssets.length;
  const audioSuffix =
    audioCount > 0 ? t('recovery.audioSuffix', { count: audioCount }) : '';

  return (
    <div
      role="region"
      aria-label={t('recovery.aria')}
      className="w-full px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-[13.5px] shrink-0 z-20 border-b"
      style={{
        backgroundColor: 'var(--vf-warning-soft)',
        borderColor: 'var(--vf-border-subtle)',
        borderLeft: '2px solid var(--vf-warning)',
        color: 'var(--vf-text-primary)',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Clock size={16} className="shrink-0" style={{ color: 'var(--vf-warning)' }} />
        <div className="min-w-0">
          <span className="font-medium" style={{ color: 'var(--vf-warning)' }}>
            {t('recovery.label')}
          </span>{' '}
          <span>
            {t('recovery.summary', {
              name: snapshot.projectName,
              date: formatDateTime(snapshot.savedAt, {
                dateStyle: 'short',
                timeStyle: 'medium',
              }),
              blocks: blockCount,
              tracks: trackCount,
              audio: audioSuffix,
            })}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={isRestoring}
          onClick={onRestore}
          className="h-9 px-3 rounded-[6px] text-[13.5px] font-semibold flex items-center gap-1.5 bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] disabled:opacity-50 cursor-pointer"
          style={{
            color: 'var(--vf-accent-text-on)',
          }}
        >
          <RotateCw size={16} />
          <span>{isRestoring ? t('recovery.restoring') : t('recovery.restore')}</span>
        </button>

        <button
          type="button"
          disabled={isRestoring}
          onClick={onDiscard}
          className="h-9 px-3 rounded-[6px] text-[13.5px] font-medium flex items-center gap-1.5 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
        >
          <X size={16} />
          <span>{t('recovery.discard')}</span>
        </button>
      </div>
    </div>
  );
};
