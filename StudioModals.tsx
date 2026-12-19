import React from 'react';
import { Activity, HelpCircle, Package, Shield, X, Zap } from 'lucide-react';
import type { AudioCoreDiagnostics } from './audio/core';
import { IconGitHub } from './components/ui';
import { THEME } from './constants';
import {
  ENGINE_STATE_LABELS,
  EngineAvailabilityState,
  TTSProvider,
} from './engine/ttsProvider';
import { useI18n, type TranslationKey } from './i18n';
import { MenuOverlay } from './utils/helper';

export function formatEngineStateStyle(engineState: EngineAvailabilityState): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (engineState) {
    case 'available':
      return {
        label: ENGINE_STATE_LABELS.available,
        color: THEME.accentLight,
        bg: THEME.accentTint,
        border: THEME.accentPrimary,
      };
    case 'disconnected':
      return {
        label: ENGINE_STATE_LABELS.disconnected,
        color: THEME.warningAmber,
        bg: 'rgba(201, 162, 91, 0.12)',
        border: 'rgba(201, 162, 91, 0.5)',
      };
    case 'not_installed':
    default:
      return {
        label: ENGINE_STATE_LABELS.not_installed,
        color: THEME.warningAmber,
        bg: 'rgba(201, 162, 91, 0.10)',
        border: 'rgba(201, 162, 91, 0.42)',
      };
  }
}

interface ProviderInitConfirmModalProps {
  provider: TTSProvider;
  actionDescription: string;
  onConfirmInitialize: () => void;
  onOpenProvidersManager: () => void;
  onCancel: () => void;
}

export const ProviderInitConfirmModal: React.FC<
  ProviderInitConfirmModalProps
> = ({
  provider,
  actionDescription,
  onConfirmInitialize,
  onOpenProvidersManager,
  onCancel,
}) => {
  const { t } = useI18n();
  const engineStateKeyMap: Record<EngineAvailabilityState, TranslationKey> = {
    available: 'engine.available',
    disconnected: 'engine.disconnected',
    not_installed: 'engine.not_installed',
  };
  const stateLabel = t(
    engineStateKeyMap[provider.getEngineState()] ?? 'engine.not_installed',
  );
  return (
    <MenuOverlay
      tone="neutral"
      zIndex={48}
      backdropClassName="bg-black/75"
    >
      <div
        className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col border p-5 [@media(max-height:450px)]:p-3 gap-4 [@media(max-height:450px)]:gap-2 rounded-[8px]"
        style={{
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
          color: 'var(--vf-text-primary)',
          boxShadow: 'var(--vf-shadow-popover)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Package
              size={20}
              style={{ color: 'var(--vf-warning)' }}
              className="shrink-0"
            />
            <h2 className="text-[15px] font-semibold truncate">
              {t('modal.providerInit.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('common.cancel')}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center shrink-0 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <p
          className="text-xs leading-relaxed"
          style={{ color: THEME.textSecondary }}
        >
          {t('modal.providerInit.desc', {
            provider: provider.name,
            state: stateLabel,
            action: actionDescription,
          })}
        </p>

        <div
          className="border px-3 py-2 text-[12px] rounded-[5px]"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            color: THEME.textSecondary,
          }}
        >
          {t('modal.providerInit.note')}
        </div>

        <button
          type="button"
          autoFocus
          onClick={onConfirmInitialize}
          className="w-full min-h-[40px] px-4 py-1.5 font-semibold text-xs flex items-center justify-center gap-2"
          style={{
            backgroundColor: THEME.accentPrimary,
            borderRadius: '2px',
            color: THEME.bgDeep,
          }}
        >
          <Zap size={14} />
          <span>{t('modal.providerInit.confirm')}</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenProvidersManager}
            className="min-h-[36px] px-3 py-1.5 border text-xs font-medium hover:bg-[#262B33]"
            style={{
              backgroundColor: THEME.bgSurface,
              borderColor: THEME.borderSubtle,
              borderRadius: '2px',
              color: THEME.textPrimary,
            }}
          >
            {t('common.openPreferences')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[36px] px-3 py-1.5 border text-xs font-medium hover:bg-[#20242A]"
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: THEME.borderSubtle,
              borderRadius: '2px',
              color: THEME.textSecondary,
            }}
          >
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </MenuOverlay>
  );
};

interface HowToPlayModalProps {
  onClose: () => void;
}

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ onClose }) => {
  const { t } = useI18n();
  return (
    <MenuOverlay
      tone="neutral"
      zIndex={50}
      backdropClassName="bg-black/80"
    >
      <div
        className="w-full max-w-lg max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col border p-5 [@media(max-height:450px)]:p-3 gap-4 [@media(max-height:450px)]:gap-2 rounded-[8px]"
        style={{
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
          color: 'var(--vf-text-primary)',
          boxShadow: 'var(--vf-shadow-popover)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HelpCircle size={20} style={{ color: 'var(--vf-text-secondary)' }} />
            <h2 className="text-[15px] font-semibold">
              {t('modal.guide.title')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('modal.guide.closeAria')}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <ol
          className="text-xs space-y-1.5 leading-relaxed"
          style={{ color: THEME.textSecondary }}
        >
          <li>
            <strong style={{ color: THEME.textPrimary }}>
              {t('modal.guide.step1Title')}
            </strong>{' '}
            {t('modal.guide.step1Body')}
          </li>
          <li>
            <strong style={{ color: THEME.textPrimary }}>
              {t('modal.guide.step2Title')}
            </strong>{' '}
            {t('modal.guide.step2Body')}
          </li>
          <li>
            <strong style={{ color: THEME.textPrimary }}>
              {t('modal.guide.step3Title')}
            </strong>{' '}
            {t('modal.guide.step3Body')}
          </li>
        </ol>

        <div
          className="border p-2.5 text-[11px] grid grid-cols-2 gap-x-3 gap-y-1 font-mono"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            borderRadius: '2px',
            color: THEME.textSecondary,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>{t('modal.guide.k1')}</span>
          <span>{t('modal.guide.k2')}</span>
          <span>{t('modal.guide.k3')}</span>
          <span>{t('modal.guide.k4')}</span>
          <span>{t('modal.guide.k5')}</span>
          <span>{t('modal.guide.k6')}</span>
          <span>{t('modal.guide.k7')}</span>
          <span>{t('modal.guide.k8')}</span>
          <span>{t('modal.guide.k9')}</span>
          <span>{t('modal.guide.k10')}</span>
        </div>

        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="w-full min-h-[38px] font-semibold text-xs hover:opacity-95"
          style={{
            backgroundColor: THEME.accentPrimary,
            borderRadius: '2px',
            color: THEME.bgDeep,
          }}
        >
          {t('common.close')}
        </button>
      </div>
    </MenuOverlay>
  );
};

interface SystemDiagnosticsModalProps {
  audioDiagnostics: AudioCoreDiagnostics;
  indexedDbAvailable: boolean;
  opfsAvailable: boolean;
  localStorageAudioBytes: number;
  providersCount: number;
  availableProvidersCount: number;
  onClose: () => void;
}

export const SystemDiagnosticsModal: React.FC<SystemDiagnosticsModalProps> = ({
  audioDiagnostics,
  indexedDbAvailable,
  opfsAvailable,
  localStorageAudioBytes,
  providersCount,
  availableProvidersCount,
  onClose,
}) => {
  const { locale, t } = useI18n();
  const khz = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const mb = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <MenuOverlay tone="neutral" zIndex={50} backdropClassName="bg-black/80">
      <div
        className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col border p-5 gap-4 rounded-[8px]"
        style={{
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
          color: 'var(--vf-text-primary)',
          boxShadow: 'var(--vf-shadow-popover)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity size={20} style={{ color: 'var(--vf-text-secondary)' }} />
            <h2 className="text-[15px] font-semibold">{t('modal.diagnostics.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('modal.diagnostics.closeAria')}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div
          className="border p-2.5 flex flex-col gap-1.5 text-[11px] font-mono"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            borderRadius: '2px',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <div className="flex justify-between gap-2">
            <span style={{ color: THEME.textMuted }}>{t('modal.diagnostics.audioContext')}</span>
            <span>
              {audioDiagnostics.sampleRate > 0
                ? `${khz.format(audioDiagnostics.sampleRate / 1000)} kHz (${audioDiagnostics.contextState})`
                : t('common.standby')}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: THEME.textMuted }}>{t('modal.diagnostics.worklet')}</span>
            <span
              style={{
                color:
                  audioDiagnostics.workletState === 'active'
                    ? THEME.accentLight
                    : THEME.warningAmber,
              }}
            >
              {audioDiagnostics.workletState === 'active'
                ? t('modal.diagnostics.workletActive')
                : audioDiagnostics.workletState === 'fallback'
                  ? t('modal.diagnostics.workletFallback')
                  : t('common.standby')}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: THEME.textMuted }}>{t('modal.diagnostics.pcmMemory')}</span>
            <span>
              {audioDiagnostics.memory.assetCount} ·{' '}
              {mb.format(audioDiagnostics.memory.totalPcmBytes / (1024 * 1024))} MB
            </span>
          </div>
          <div className="flex justify-between gap-2 border-t pt-1.5" style={{ borderColor: THEME.borderSubtle }}>
            <span style={{ color: THEME.textMuted }}>{t('modal.diagnostics.indexedDb')}</span>
            <span style={{ color: indexedDbAvailable ? THEME.accentLight : THEME.dangerRed }}>
              {indexedDbAvailable ? t('modal.diagnostics.available') : t('modal.diagnostics.unavailable')}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: THEME.textMuted }}>OPFS</span>
            <span style={{ color: opfsAvailable ? THEME.accentLight : THEME.textSecondary }}>
              {opfsAvailable ? t('modal.diagnostics.available') : t('modal.diagnostics.notExposed')}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span style={{ color: THEME.textMuted }}>{t('modal.diagnostics.localStorageAudio')}</span>
            <span style={{ color: localStorageAudioBytes === 0 ? THEME.accentLight : THEME.dangerRed }}>
              {localStorageAudioBytes} B{' '}
              {localStorageAudioBytes === 0 ? '(0 Base64)' : '(Base64)'}
            </span>
          </div>
          <div className="flex justify-between gap-2 border-t pt-1.5" style={{ borderColor: THEME.borderSubtle }}>
            <span style={{ color: THEME.textMuted }}>{t('modal.diagnostics.providers')}</span>
            <span>
              {t('modal.diagnostics.providersVal', {
                avail: availableProvidersCount,
                total: providersCount,
              })}
            </span>
          </div>
        </div>

        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="w-full min-h-[36px] font-semibold text-xs"
          style={{
            backgroundColor: THEME.accentPrimary,
            borderRadius: '2px',
            color: THEME.bgDeep,
          }}
        >
          {t('common.close')}
        </button>
      </div>
    </MenuOverlay>
  );
};

interface AboutStudioModalProps {
  onClose: () => void;
}

export const AboutStudioModal: React.FC<AboutStudioModalProps> = ({ onClose }) => {
  const { t } = useI18n();
  return (
    <MenuOverlay tone="neutral" zIndex={50} backdropClassName="bg-black/80">
      <div
        className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col border p-5 [@media(max-height:450px)]:p-3 gap-4 [@media(max-height:450px)]:gap-2 rounded-[8px]"
        style={{
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
          color: 'var(--vf-text-primary)',
          boxShadow: 'var(--vf-shadow-popover)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield size={18} style={{ color: 'var(--vf-text-secondary)' }} />
            <h2 className="text-[14px] font-semibold">{t('modal.about.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Official Brand Identity Card */}
        <div
          className="rounded-[6px] border p-4 [@media(max-height:450px)]:p-3 flex flex-col gap-2"
          style={{
            backgroundColor: 'var(--vf-bg-primary)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          <span
            className="text-[10px] font-medium uppercase tracking-[0.14em]"
            style={{ color: 'var(--vf-text-tertiary)' }}
          >
            {t('brand.eyebrow')}
          </span>

          <div className="flex items-baseline gap-1.5 leading-none">
            <span
              className="text-[24px] font-bold tracking-tight"
              style={{ color: 'var(--vf-text-primary)' }}
            >
              timbre<span style={{ color: 'var(--vf-accent)' }}>.</span>
            </span>
            <span
              className="text-[14px] font-medium uppercase tracking-[0.12em]"
              style={{ color: 'var(--vf-text-secondary)' }}
            >
              {t('brand.suffix')}
            </span>
          </div>

          <div
            className="text-[13px] font-medium"
            style={{ color: 'var(--vf-accent)' }}
          >
            {t('brand.tagline')}
          </div>

          <p
            className="text-[12.5px] leading-relaxed"
            style={{ color: 'var(--vf-text-secondary)' }}
          >
            {t('brand.description')}
          </p>

          <div
            className="pt-2.5 mt-1 border-t flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: 'var(--vf-border-subtle)' }}
          >
            <div className="text-[11.5px]" style={{ color: 'var(--vf-text-tertiary)' }}>
              {t('brand.developedBy')}{' '}
              <span
                className="font-semibold tracking-[0.06em]"
                style={{ color: 'var(--vf-text-primary)' }}
              >
                {t('brand.developer')}
              </span>
            </div>

            <a
              href={t('brand.repoUrl')}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 rounded-[5px] border text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors hover:bg-[var(--vf-bg-elevated)] hover:text-[var(--vf-text-primary)]"
              style={{
                backgroundColor: 'var(--vf-bg-secondary)',
                borderColor: 'var(--vf-border-subtle)',
                color: 'var(--vf-text-primary)',
              }}
            >
              <IconGitHub size={14} />
              <span>{t('brand.repoName')}</span>
            </a>
          </div>
        </div>

        <div
          className="border p-2.5 text-[11px] font-mono space-y-0.5 rounded-[4px] [@media(max-height:450px)]:hidden"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            color: THEME.textMuted,
          }}
        >
          <div>{t('modal.about.core')}</div>
          <div>{t('modal.about.persistence')}</div>
          <div>{t('modal.about.interface')}</div>
        </div>

        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="w-full min-h-[38px] font-semibold text-xs rounded-[5px] cursor-pointer hover:opacity-95"
          style={{
            backgroundColor: 'var(--vf-accent)',
            color: 'var(--vf-accent-text-on)',
          }}
        >
          {t('common.close')}
        </button>
      </div>
    </MenuOverlay>
  );
};
