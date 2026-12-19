import {
  Activity,
  Clock,
  Info,
  Package,
  RotateCw,
  Settings,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { THEME } from '../../constants';
import { validateLocalBackendUrl } from '../../engine/clients/localBackendClient';
import {
  ENGINE_STATE_LABELS,
  LIFECYCLE_STATE_LABELS,
  TTSAvailabilityCheckResult,
  TTSCatalogRefreshResult,
  TTSModelDescriptor,
  TTSProvider,
  TTSProviderConfigField,
  TTSProviderLifecycleState,
  TTSProviderStatusDetail,
  TTS_MODEL_STATUS_LABELS,
  TTS_PROVIDER_KIND_LABELS,
} from '../../engine/ttsProvider';
import {
  ExecutionAccelerationPreference,
  StudioPreferences,
} from '../../storage/preferencesStorage';
import { useI18n, type TranslationKey } from '../../i18n';
import { gameAudio } from '../../utils/helper';

function formatBytesHuman(
  bytes: number | undefined,
  locale = 'en',
): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const mbFormatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const pctFormatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  });
  if (bytes >= 1024 * 1024 * 1024) {
    return `${mbFormatter.format(bytes / (1024 * 1024 * 1024))} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${mbFormatter.format(bytes / (1024 * 1024))} MB`;
  }
  return `${pctFormatter.format(bytes / 1024)} KB`;
}

function formatSampleRate(sr: number | undefined, locale = 'en'): string {
  if (!sr || sr <= 0) {
    if (locale === 'ru') return 'Вживую / Нативно';
    if (locale === 'ko') return '라이브 / 네이티브';
    if (locale === 'ja') return 'ライブ / ネイティブ';
    if (locale === 'zh-CN') return '实时 / 原生';
    return locale === 'en' ? 'Live / Native' : 'En vivo / Nativa';
  }
  const khzFormatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  });
  return `${khzFormatter.format(sr / 1000)} kHz`;
}

export function formatLifecycleStyle(state: TTSProviderLifecycleState): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (state) {
    case 'available':
      return {
        label: LIFECYCLE_STATE_LABELS.available,
        color: THEME.accentLight,
        bg: THEME.accentTint,
        border: THEME.accentPrimary,
      };
    case 'connecting':
    case 'installing':
    case 'initializing':
      return {
        label: LIFECYCLE_STATE_LABELS[state],
        color: THEME.warningAmber,
        bg: 'rgba(201, 162, 91, 0.16)',
        border: THEME.warningAmber,
      };
    case 'error':
      return {
        label: LIFECYCLE_STATE_LABELS.error,
        color: THEME.dangerRed,
        bg: 'rgba(196, 102, 102, 0.16)',
        border: THEME.dangerRed,
      };
    case 'disconnected':
      return {
        label: LIFECYCLE_STATE_LABELS.disconnected,
        color: THEME.warningAmber,
        bg: 'rgba(201, 162, 91, 0.12)',
        border: 'rgba(201, 162, 91, 0.45)',
      };
    case 'not_installed':
    default:
      return {
        label: LIFECYCLE_STATE_LABELS.not_installed,
        color: THEME.textSecondary,
        bg: THEME.bgDeep,
        border: THEME.borderStrong,
      };
  }
}

function formatModelStatusStyle(status: TTSModelDescriptor['status']): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'loaded':
      return {
        label: TTS_MODEL_STATUS_LABELS.loaded,
        color: THEME.accentLight,
        bg: THEME.accentTint,
        border: THEME.accentPrimary,
      };
    case 'installed':
      return {
        label: TTS_MODEL_STATUS_LABELS.installed,
        color: THEME.importedLight,
        bg: THEME.importedTint,
        border: THEME.importedBorder,
      };
    case 'installing':
      return {
        label: TTS_MODEL_STATUS_LABELS.installing,
        color: THEME.warningAmber,
        bg: 'rgba(201, 162, 91, 0.16)',
        border: THEME.warningAmber,
      };
    case 'error':
      return {
        label: TTS_MODEL_STATUS_LABELS.error,
        color: THEME.dangerRed,
        bg: 'rgba(196, 102, 102, 0.16)',
        border: THEME.dangerRed,
      };
    case 'not_installed':
    default:
      return {
        label: TTS_MODEL_STATUS_LABELS.not_installed,
        color: THEME.textSecondary,
        bg: THEME.bgPanel,
        border: THEME.borderSubtle,
      };
  }
}

export interface TtsEngineManagerPanelProps {
  providers: TTSProvider[];
  providerSnapshots: Record<string, TTSProviderStatusDetail>;
  activeProviderId: string;
  preferences: StudioPreferences;
  onUpdateGlobalExecutionPrefs: (patch: {
    executionAcceleration?: ExecutionAccelerationPreference;
    preferWebWorker?: boolean;
  }) => void;
  onSelectActiveProvider: (providerId: string) => void;
  onConnectProvider: (
    providerId: string,
    overrideParams?: Record<string, string | number>,
  ) => Promise<void>;
  onDisconnectProvider: (providerId: string) => Promise<void>;
  onCancelProvider: (providerId: string) => void;
  onCheckAvailability: (
    providerId: string,
  ) => Promise<TTSAvailabilityCheckResult | null>;
  onRefreshCatalog: (
    providerId: string,
  ) => Promise<TTSCatalogRefreshResult | null>;
  onUpdateProviderConfig: (
    providerId: string,
    config: Record<string, unknown>,
  ) => Promise<void>;
  onDownloadModel: (providerId: string, modelId: string) => Promise<void>;
  onLoadModel: (providerId: string, modelId: string) => Promise<void>;
  onUnloadModel: (providerId: string, modelId: string) => Promise<void>;
  onDeleteModel: (providerId: string, modelId: string) => Promise<void>;
  onOpenDiagnostics?: () => void;
  onOpenLocalBackend?: () => void;
  onOpenModels?: () => void;
  hideGlobalExecution?: boolean;
  onTriggerImportLocalSamples: () => void;
}

type ProviderCardSubTab = 'models' | 'voices' | 'config';

const GROUP_LABELS: Record<TTSProviderConfigField['group'], string> = {
  connection: 'Conexión',
  execution: 'Ejecución',
  general: 'General',
};

interface ProviderCardProps {
  provider: TTSProvider;
  detail: TTSProviderStatusDetail;
  isActive: boolean;
  onSelectActiveProvider: (providerId: string) => void;
  onConnectProvider: (
    providerId: string,
    overrideParams?: Record<string, string | number>,
  ) => Promise<void>;
  onDisconnectProvider: (providerId: string) => Promise<void>;
  onCancelProvider: (providerId: string) => void;
  onCheckAvailability: (
    providerId: string,
  ) => Promise<TTSAvailabilityCheckResult | null>;
  onRefreshCatalog: (
    providerId: string,
  ) => Promise<TTSCatalogRefreshResult | null>;
  onUpdateProviderConfig: (
    providerId: string,
    config: Record<string, unknown>,
  ) => Promise<void>;
  onDownloadModel: (providerId: string, modelId: string) => Promise<void>;
  onLoadModel: (providerId: string, modelId: string) => Promise<void>;
  onUnloadModel: (providerId: string, modelId: string) => Promise<void>;
  onDeleteModel: (providerId: string, modelId: string) => Promise<void>;
  onTriggerImportLocalSamples: () => void;
}

/**
 * Purely metadata- and capability-driven card for ANY registered `TTSProvider`.
 * Contains ZERO hardcoded model names and ZERO provider-ID conditionals.
 */
const ProviderEngineCard: React.FC<ProviderCardProps> = ({
  provider,
  detail,
  isActive,
  onSelectActiveProvider,
  onConnectProvider,
  onDisconnectProvider,
  onCancelProvider,
  onCheckAvailability,
  onRefreshCatalog,
  onUpdateProviderConfig,
  onDownloadModel,
  onLoadModel,
  onUnloadModel,
  onDeleteModel,
  onTriggerImportLocalSamples,
}) => {
  const { locale, t, tr, formatNumber, formatDateTime } = useI18n();
  const caps = provider.capabilities;
  const models = provider.getModels();
  const voices = provider.getVoices();
  const languages = provider.getSupportedLanguages();
  const configSchema = caps.supportsConfig ? provider.getConfigSchema() : [];
  const liveConfig = caps.supportsConfig ? provider.getConfig() : {};
  const liveConfigSerialized = JSON.stringify(liveConfig);

  const [expandedTab, setExpandedTab] = useState<ProviderCardSubTab | null>(
    null,
  );
  const [voiceFilter, setVoiceFilter] = useState('');
  const [configDraft, setConfigDraft] = useState<Record<string, unknown>>(
    () => ({ ...liveConfig }),
  );
  const [configDirty, setConfigDirty] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyModelId, setBusyModelId] = useState<string | null>(null);
  const [localProbeResult, setLocalProbeResult] =
    useState<TTSAvailabilityCheckResult | null>(
      detail.lastAvailabilityCheck ?? null,
    );
  const [lastRefreshResult, setLastRefreshResult] =
    useState<TTSCatalogRefreshResult | null>(null);

  useEffect(() => {
    if (!configDirty) {
      setConfigDraft({ ...liveConfig });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveConfigSerialized, configDirty]);

  useEffect(() => {
    if (detail.lastAvailabilityCheck) {
      setLocalProbeResult(detail.lastAvailabilityCheck);
    }
  }, [detail.lastAvailabilityCheck]);

  const lifecycleState = detail.lifecycleState;
  const lifecycleStyle = formatLifecycleStyle(lifecycleState);
  const isBusyLifecycle =
    lifecycleState === 'connecting' ||
    lifecycleState === 'installing' ||
    lifecycleState === 'initializing';
  const isAvailable = lifecycleState === 'available';
  const isTestEnv = Boolean(caps.isTestEnvironment);
  const anyModelInstalled = models.some((m) => m.installed || m.loaded);

  // Validate any 'url' fields dynamically from schema
  const urlValidationByKey = useMemo(() => {
    const map: Record<string, ReturnType<typeof validateLocalBackendUrl>> = {};
    for (const field of configSchema) {
      if (field.type === 'url') {
        const val = String(configDraft[field.key] ?? field.defaultValue ?? '');
        map[field.key] = validateLocalBackendUrl(val);
      }
    }
    return map;
  }, [configSchema, configDraft]);

  const hasInvalidConfig = Object.values(urlValidationByKey).some(
    (v) => !v.valid,
  );

  // Dynamically derive capability chips strictly from provider.capabilities
  const capabilityChips = useMemo(() => {
    const chips: {
      label: string;
      tone?: 'accent' | 'imported' | 'warn' | 'muted';
    }[] = [];

    if (caps.isTestEnvironment) {
      chips.push({ label: tr('Entorno de pruebas', 'Testing environment'), tone: 'imported' });
    }
    if (caps.generatesSpeechFromText === false) {
      chips.push({ label: tr('No sintetiza desde texto', 'No text-to-speech'), tone: 'warn' });
    }
    if (caps.outputsPcmBuffer) {
      chips.push({
        label: tr('Audio exportable (WAV)', 'Exportable audio (WAV)'),
        tone: isTestEnv ? 'imported' : 'accent',
      });
    } else {
      chips.push({ label: tr('Solo vista previa en vivo', 'Live preview only'), tone: 'muted' });
    }
    if (caps.supportsDspProcessing) {
      chips.push({
        label: tr('Compatible con efectos de voz', 'Supports voice effects'),
        tone: isTestEnv ? 'imported' : 'accent',
      });
    }
    if (caps.supportsCancellation) {
      chips.push({ label: tr('Permite cancelar', 'Supports cancellation'), tone: 'muted' });
    }
    if (caps.runsOffMainThread) {
      chips.push({
        label: caps.isLocalHttpServer
          ? tr('Servidor externo', 'External server')
          : tr('Segundo plano', 'Background thread'),
        tone: 'muted',
      });
    }
    if (caps.supportsWebGPU) {
      chips.push({ label: tr('Aceleración gráfica', 'GPU acceleration'), tone: 'accent' });
    }
    if (caps.supportsStreaming) {
      chips.push({ label: tr('Reproducción progresiva', 'Streaming'), tone: 'muted' });
    }
    if (caps.canDownloadModels) {
      chips.push({ label: tr('Descarga de modelos', 'Model download'), tone: 'warn' });
    }
    if (caps.canDeleteModels) {
      chips.push({ label: tr('Borrado de caché', 'Cache deletion'), tone: 'muted' });
    }
    if (caps.canManageModels) {
      chips.push({ label: tr('Gestión de modelos', 'Model management'), tone: 'muted' });
    }
    if (caps.supportsConfig) {
      chips.push({ label: tr('Configurable', 'Configurable'), tone: 'muted' });
    }
    return chips;
  }, [caps, isTestEnv, tr]);

  const filteredVoices = useMemo(() => {
    const q = voiceFilter.trim().toLowerCase();
    if (!q) return voices;
    return voices.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.id.toLowerCase().includes(q) ||
        v.language.toLowerCase().includes(q) ||
        v.languageLabel.toLowerCase().includes(q),
    );
  }, [voices, voiceFilter]);

  const handleSaveConfig = async () => {
    if (hasInvalidConfig) return;
    setIsSavingConfig(true);
    try {
      const normalizedPatch: Record<string, unknown> = { ...configDraft };
      for (const field of configSchema) {
        if (field.type === 'url') {
          const check = urlValidationByKey[field.key];
          if (check?.valid) {
            normalizedPatch[field.key] = check.normalizedUrl;
          }
        }
      }
      await onUpdateProviderConfig(provider.id, normalizedPatch);
      setConfigDraft(normalizedPatch);
      setConfigDirty(false);
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleRunCheck = async () => {
    setIsChecking(true);
    try {
      const res = await onCheckAvailability(provider.id);
      if (res) setLocalProbeResult(res);
    } finally {
      setIsChecking(false);
    }
  };

  const handleRunRefresh = async () => {
    setIsRefreshing(true);
    try {
      const res = await onRefreshCatalog(provider.id);
      if (res) setLastRefreshResult(res);
    } finally {
      setIsRefreshing(false);
    }
  };

  const toggleSubTab = (tab: ProviderCardSubTab) => {
    setExpandedTab((prev) => (prev === tab ? null : tab));
    gameAudio.playCrispClick();
  };

  const groupedConfigFields = useMemo(() => {
    const groups: {
      group: TTSProviderConfigField['group'];
      fields: TTSProviderConfigField[];
    }[] = [];
    for (const grp of ['connection', 'execution', 'general'] as const) {
      const fields = configSchema.filter((f) => f.group === grp);
      if (fields.length > 0) {
        groups.push({ group: grp, fields });
      }
    }
    return groups;
  }, [configSchema]);

  const connectButtonLabel = isBusyLifecycle
    ? t(`lifecycle.${lifecycleState}` as TranslationKey)
    : caps.requiresModelDownload && !anyModelInstalled
      ? tr('Inicializar (descarga bajo demanda)', 'Initialize (on-demand download)')
      : lifecycleState === 'disconnected' && anyModelInstalled
        ? t('pref.engines.reconnect')
        : t('pref.engines.connect');

  return (
    <article
      className="rounded-[6px] p-4 flex flex-col gap-3 transition-colors"
      style={{
        backgroundColor: isActive ? '#1C2220' : '#181C21',
        borderLeft: isActive
          ? `2px solid ${THEME.accentPrimary}`
          : '2px solid transparent',
      }}
    >
      {/* CALM HEADER: Name + honest subtitle/state + Active selector */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3
              className="text-[14.5px] font-semibold leading-snug"
              style={{ color: '#E6EAEF' }}
            >
              {provider.name}
            </h3>

            <span
              className="text-[12px] flex items-center gap-1.5"
              style={{ color: lifecycleStyle.color }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: lifecycleStyle.color }}
              />
              {t(`lifecycle.${lifecycleState}` as TranslationKey)}
            </span>

            {isActive && (
              <span
                className="text-[12px] font-medium"
                style={{ color: THEME.accentLight }}
              >
                · {t('common.active')}
              </span>
            )}
          </div>

          <div
            className="text-[12px]"
            style={{ color: 'var(--vf-text-secondary)' }}
          >
            {isTestEnv
              ? tr('Entorno de pruebas (sin voz desde texto)', 'Testing environment (no text-to-speech)')
              : t(`providerKind.${provider.kind}` as TranslationKey) ||
                TTS_PROVIDER_KIND_LABELS[provider.kind]}
            {' · '}
            {formatSampleRate(provider.sampleRate, locale)}
            {detail.engineVersion ? ` · ${detail.engineVersion}` : ''}
          </div>

          <p
            className="text-[13px] leading-relaxed pt-0.5"
            style={{ color: 'var(--vf-text-secondary)' }}
          >
            {provider.description}
          </p>

          {capabilityChips.length > 0 && (
            <div className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
              {capabilityChips.map((c) => c.label).join(' · ')}
            </div>
          )}
        </div>

        {/* Active provider selector (only when available) */}
        {!isActive && isAvailable && (
          <button
            type="button"
            onClick={() => onSelectActiveProvider(provider.id)}
            className="px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#ECEFF3] hover:bg-[#242B32] shrink-0 cursor-pointer"
            style={{ backgroundColor: '#1E242B' }}
          >
            {t('pref.engines.useAsActive')}
          </button>
        )}
      </div>

      {/* LIVE PROGRESS BAR (connecting / installing / initializing) */}
      {isBusyLifecycle && detail.downloadProgress && (
        <div
          className="rounded-md border p-2.5 flex flex-col gap-1.5"
          style={{
            backgroundColor: THEME.bgPanel,
            borderColor: THEME.accentPrimary,
          }}
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span
              className="font-semibold flex items-center gap-1.5 min-w-0 truncate"
              style={{ color: THEME.accentLight }}
            >
              <Activity size={13} className="animate-pulse shrink-0" />
              <span className="truncate">
                {detail.downloadProgress.statusText}
              </span>
            </span>
            <span className="font-mono font-bold shrink-0">
              {formatNumber(detail.downloadProgress.percent, { maximumFractionDigits: 0 })}%
            </span>
          </div>
          <div
            className="w-full h-2 rounded-full overflow-hidden"
            style={{ backgroundColor: THEME.bgDeep }}
          >
            <div
              className="h-full transition-all duration-150"
              style={{
                width: `${Math.max(2, Math.min(100, detail.downloadProgress.percent))}%`,
                backgroundColor: THEME.accentPrimary,
              }}
            />
          </div>
          <div
            className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono"
            style={{ color: THEME.textMuted }}
          >
            <span className="truncate max-w-[260px]">
              {t('vp.file')}: {detail.downloadProgress.activeFile}
            </span>
            <span>
              {detail.downloadProgress.totalBytes > 0
                ? `${formatBytesHuman(detail.downloadProgress.loadedBytes, locale)} / ${formatBytesHuman(detail.downloadProgress.totalBytes, locale)}`
                : `${detail.downloadProgress.completedFiles ?? 0}/${Math.max(1, detail.downloadProgress.totalTrackedFiles ?? 1)}`}
            </span>
          </div>
        </div>
      )}

      {/* STRUCTURED ERROR & RECOVERY BANNER */}
      {detail.error && (
        <div
          className="rounded-md border p-2.5 flex flex-col gap-1.5 text-xs"
          style={{
            backgroundColor: 'rgba(196, 102, 102, 0.12)',
            borderColor: THEME.dangerRed,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <strong style={{ color: THEME.dangerRed }}>
              {detail.error.title}
            </strong>
            <span
              className="text-[10px] font-mono uppercase"
              style={{ color: THEME.textMuted }}
            >
              {detail.error.category}
            </span>
          </div>
          <p className="text-[12px] leading-snug" style={{ color: THEME.textPrimary }}>
            {detail.error.message}
          </p>
          <p className="text-[12px] leading-snug" style={{ color: THEME.textSecondary }}>
            {detail.error.suggestion}
          </p>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {caps.canConnect && (
              <button
                type="button"
                disabled={isBusyLifecycle}
                onClick={() => void onConnectProvider(provider.id)}
                className="px-3 py-1 rounded font-semibold text-xs min-h-[32px] disabled:opacity-45"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
                Reintentar
              </button>
            )}
            {detail.error.recoveryOptions && detail.error.recoveryLabel && (
              <button
                type="button"
                disabled={isBusyLifecycle}
                onClick={() =>
                  void onConnectProvider(
                    provider.id,
                    detail.error?.recoveryOptions,
                  )
                }
                className="px-3 py-1 rounded border font-semibold text-xs min-h-[32px] disabled:opacity-45"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.warningAmber,
                  color: THEME.warningAmber,
                }}
              >
                {detail.error.recoveryLabel}
              </button>
            )}
          </div>
        </div>
      )}

      {/* INLINE AVAILABILITY PROBE RESULT */}
      {localProbeResult && (
        <div
          className="rounded-md border px-2.5 py-2 text-[11px] flex flex-col gap-1"
          style={{
            backgroundColor: localProbeResult.error
              ? 'rgba(196, 102, 102, 0.10)'
              : localProbeResult.available
                ? 'rgba(126, 154, 132, 0.12)'
                : THEME.bgDeep,
            borderColor: localProbeResult.error
              ? THEME.dangerRed
              : localProbeResult.available
                ? THEME.accentMuted
                : THEME.borderStrong,
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="font-semibold"
              style={{
                color: localProbeResult.error
                  ? THEME.dangerRed
                  : localProbeResult.available
                    ? THEME.accentLight
                    : THEME.textPrimary,
              }}
            >
              {localProbeResult.summary}
            </span>
            <span
              className="text-[10px] font-mono flex items-center gap-1 shrink-0"
              style={{ color: THEME.textMuted }}
            >
              <Clock size={10} />
              <span>
                {formatDateTime(localProbeResult.checkedAt, {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
              {typeof localProbeResult.latencyMs === 'number' && (
                <span>· {localProbeResult.latencyMs} ms</span>
              )}
            </span>
          </div>
          {localProbeResult.details.map((line, i) => (
            <div
              key={`${provider.id}_probe_${i}`}
              className="text-[10px] font-mono leading-snug"
              style={{ color: THEME.textSecondary }}
            >
              • {line}
            </div>
          ))}
        </div>
      )}

      {/* INLINE CATALOG REFRESH RESULT */}
      {lastRefreshResult && (
        <div
          className="rounded-md border px-2.5 py-1.5 text-[10px] font-mono flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: lastRefreshResult.error
              ? 'rgba(196, 102, 102, 0.10)'
              : THEME.bgDeep,
            borderColor: lastRefreshResult.error
              ? THEME.dangerRed
              : THEME.borderSubtle,
            color: lastRefreshResult.error
              ? THEME.dangerRed
              : THEME.accentLight,
          }}
        >
          <span>{lastRefreshResult.summary}</span>
          <span style={{ color: THEME.textMuted }}>
            {formatDateTime(lastRefreshResult.refreshedAt, {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        </div>
      )}

      {/* STRICTLY CAPABILITY-GATED ACTION TOOLBAR */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {caps.usesImportedAudio && (
          <button
            type="button"
            onClick={onTriggerImportLocalSamples}
            className="min-h-[36px] px-3 py-1 rounded-md font-bold text-xs flex items-center gap-1.5 hover:opacity-95"
            style={{
              backgroundColor: THEME.importedSlate,
              color: THEME.bgDeep,
            }}
          >
            <span>
              {tr('+ Importar muestras (WAV/MP3/OGG)', '+ Import samples (WAV/MP3/OGG)')}
            </span>
          </button>
        )}

        {caps.canConnect && !isAvailable && detail.status !== 'unavailable' && (
          <button
            type="button"
            disabled={isBusyLifecycle}
            onClick={() => void onConnectProvider(provider.id)}
            className="min-h-[36px] px-3 py-1 rounded-md font-bold text-xs flex items-center gap-1.5 disabled:opacity-45 hover:opacity-95"
            style={{
              backgroundColor: THEME.accentPrimary,
              color: THEME.bgDeep,
            }}
          >
            {isBusyLifecycle ? (
              <Activity size={13} className="animate-pulse" />
            ) : (
              <Sparkles size={13} />
            )}
            <span>{connectButtonLabel}</span>
          </button>
        )}

        {caps.canDisconnect && isAvailable && (
          <button
            type="button"
            disabled={isBusyLifecycle}
            onClick={() => void onDisconnectProvider(provider.id)}
            className="min-h-[36px] px-2.5 py-1 rounded-md border font-semibold text-xs disabled:opacity-45 hover:opacity-90"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: 'rgba(201, 162, 91, 0.5)',
              color: THEME.warningAmber,
            }}
          >
            {t('pref.engines.disconnect')}
          </button>
        )}

        {(isBusyLifecycle || detail.isSynthesizing) &&
          caps.supportsCancellation && (
            <button
              type="button"
              onClick={() => onCancelProvider(provider.id)}
              className="min-h-[36px] px-2.5 py-1 rounded-md border font-semibold text-xs hover:opacity-90"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.dangerRed,
                color: THEME.dangerRed,
              }}
            >
              {t('common.cancel')}
            </button>
          )}

        {caps.canCheckAvailability && (
          <button
            type="button"
            disabled={isChecking || isBusyLifecycle}
            onClick={() => void handleRunCheck()}
            className="min-h-[36px] px-2.5 py-1 rounded-md border font-semibold text-xs flex items-center gap-1.5 disabled:opacity-45 hover:opacity-90"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderStrong,
              color: THEME.textPrimary,
            }}
          >
            <Zap size={12} style={{ color: THEME.accentLight }} />
            <span>
              {isChecking ? t('pref.engines.checking') : t('pref.engines.checkAvail')}
            </span>
          </button>
        )}

        {caps.canRefreshCatalog && (
          <button
            type="button"
            disabled={isRefreshing || isBusyLifecycle}
            onClick={() => void handleRunRefresh()}
            className="min-h-[36px] px-2.5 py-1 rounded-md border font-semibold text-xs flex items-center gap-1.5 disabled:opacity-45 hover:opacity-90"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderSubtle,
              color: THEME.textSecondary,
            }}
          >
            <RotateCw
              size={12}
              className={isRefreshing ? 'animate-spin' : ''}
            />
            <span>
              {isRefreshing ? t('pref.engines.refreshing') : t('pref.engines.refreshCatalog')}
            </span>
          </button>
        )}
      </div>

      {/* EXPANDABLE SECTION TABS INSIDE PROVIDER CARD */}
      <div
        className="flex flex-wrap items-center gap-1.5 pt-2 border-t"
        style={{ borderColor: THEME.borderSubtle }}
      >
        <button
          type="button"
          onClick={() => toggleSubTab('models')}
          className="px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1.5"
          style={{
            backgroundColor:
              expandedTab === 'models' ? THEME.accentTint : THEME.bgDeep,
            borderColor:
              expandedTab === 'models'
                ? THEME.accentPrimary
                : THEME.borderSubtle,
            color:
              expandedTab === 'models'
                ? THEME.accentLight
                : THEME.textSecondary,
          }}
        >
          <Package size={12} />
          <span>{tr('Modelos', 'Models')} ({models.length})</span>
        </button>

        <button
          type="button"
          onClick={() => toggleSubTab('voices')}
          className="px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1.5"
          style={{
            backgroundColor:
              expandedTab === 'voices' ? THEME.accentTint : THEME.bgDeep,
            borderColor:
              expandedTab === 'voices'
                ? THEME.accentPrimary
                : THEME.borderSubtle,
            color:
              expandedTab === 'voices'
                ? THEME.accentLight
                : THEME.textSecondary,
          }}
        >
          <span>
            {tr(
              `Idiomas (${languages.length}) y Voces (${voices.length})`,
              `Languages (${languages.length}) & Voices (${voices.length})`,
            )}
          </span>
        </button>

        {caps.supportsConfig && configSchema.length > 0 && (
          <button
            type="button"
            onClick={() => toggleSubTab('config')}
            className="px-2.5 py-1 rounded border text-[11px] font-semibold flex items-center gap-1.5"
            style={{
              backgroundColor:
                expandedTab === 'config' ? THEME.accentTint : THEME.bgDeep,
              borderColor:
                expandedTab === 'config'
                  ? THEME.accentPrimary
                  : THEME.borderSubtle,
              color:
                expandedTab === 'config'
                  ? THEME.accentLight
                  : THEME.textSecondary,
            }}
          >
            <Settings size={12} />
            <span>{tr('Configuración', 'Config')} ({configSchema.length})</span>
            {configDirty && (
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: THEME.warningAmber }}
              />
            )}
          </button>
        )}
      </div>

      {/* EXPANDED SUB-TAB: MODELS */}
      {expandedTab === 'models' && (
        <div
          className="rounded-md border p-2.5 flex flex-col gap-2"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
          }}
        >
          {!caps.canDownloadModels &&
            !caps.canDeleteModels &&
            !caps.canManageModels && (
              <div
                className="rounded border px-2.5 py-1.5 text-[11px] flex items-center gap-1.5"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textMuted,
                }}
              >
                <Info size={12} className="shrink-0" />
                <span>
                  Este proveedor no admite descarga ni gestión directa de
                  modelos.
                </span>
              </div>
            )}

          {models.length === 0 ? (
            <div
              className="text-[11px] py-2 text-center"
              style={{ color: THEME.textMuted }}
            >
              {caps.isLocalHttpServer && !isAvailable
                ? 'Conecta el servidor o pulsa «Actualizar catálogo» para listar los modelos remotos disponibles.'
                : 'Este proveedor no expone modelos descargables o gestionables individualmente.'}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {models.map((model) => {
                const mStyle = formatModelStatusStyle(model.status);
                const isModelBusy =
                  busyModelId === model.id || model.status === 'installing';
                const showDownloadBtn =
                  caps.canDownloadModels &&
                  model.canDownload !== false &&
                  !model.installed &&
                  model.status !== 'installing';
                const showLoadBtn =
                  caps.canManageModels &&
                  model.canLoad !== false &&
                  !model.loaded &&
                  model.status !== 'installing' &&
                  (model.installed || !caps.canDownloadModels);
                const showUnloadBtn = caps.canManageModels && model.loaded;
                const showDeleteBtn =
                  caps.canDeleteModels &&
                  model.canDelete !== false &&
                  (model.installed || model.loaded);

                return (
                  <div
                    key={model.id}
                    className="rounded-md border p-2.5 flex flex-col gap-1.5"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: model.loaded
                        ? THEME.accentPrimary
                        : THEME.borderSubtle,
                    }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="text-xs font-bold"
                            style={{ color: THEME.textPrimary }}
                          >
                            {model.name}
                          </span>
                          {model.version && (
                            <span
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                              style={{
                                backgroundColor: THEME.bgDeep,
                                borderColor: THEME.borderSubtle,
                                color: THEME.textSecondary,
                              }}
                            >
                              {model.version}
                            </span>
                          )}
                          <span
                            className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border"
                            style={{
                              backgroundColor: mStyle.bg,
                              borderColor: mStyle.border,
                              color: mStyle.color,
                            }}
                          >
                            {mStyle.label}
                          </span>
                        </div>
                        <div
                          className="text-[10px] font-mono mt-0.5 truncate"
                          style={{ color: THEME.textMuted }}
                        >
                          ID: {model.id}
                          {model.engine ? ` · ${model.engine}` : ''}
                        </div>
                      </div>

                      {/* Strictly capability-gated per-model buttons */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {showDownloadBtn && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyModelId(model.id);
                              void onDownloadModel(
                                provider.id,
                                model.id,
                              ).finally(() => setBusyModelId(null));
                            }}
                            className="px-2.5 py-1 rounded text-[11px] font-bold min-h-[32px] disabled:opacity-45"
                            style={{
                              backgroundColor: THEME.accentPrimary,
                              color: THEME.bgDeep,
                            }}
                          >
                            Descargar
                          </button>
                        )}

                        {showLoadBtn && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyModelId(model.id);
                              void onLoadModel(provider.id, model.id).finally(
                                () => setBusyModelId(null),
                              );
                            }}
                            className="px-2.5 py-1 rounded border text-[11px] font-semibold min-h-[32px] disabled:opacity-45"
                            style={{
                              backgroundColor: THEME.accentTint,
                              borderColor: THEME.accentPrimary,
                              color: THEME.accentLight,
                            }}
                          >
                            Cargar
                          </button>
                        )}

                        {showUnloadBtn && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyModelId(model.id);
                              void onUnloadModel(provider.id, model.id).finally(
                                () => setBusyModelId(null),
                              );
                            }}
                            className="px-2.5 py-1 rounded border text-[11px] font-semibold min-h-[32px] disabled:opacity-45"
                            style={{
                              backgroundColor: THEME.bgSurface,
                              borderColor: 'rgba(201, 162, 91, 0.5)',
                              color: THEME.warningAmber,
                            }}
                          >
                            Liberar
                          </button>
                        )}

                        {showDeleteBtn && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyModelId(model.id);
                              void onDeleteModel(provider.id, model.id).finally(
                                () => setBusyModelId(null),
                              );
                            }}
                            className="px-2.5 py-1 rounded border text-[11px] font-semibold min-h-[32px] disabled:opacity-45"
                            style={{
                              backgroundColor: THEME.bgDeep,
                              borderColor: 'rgba(196, 102, 102, 0.45)',
                              color: THEME.dangerRed,
                            }}
                          >
                            Eliminar caché
                          </button>
                        )}
                      </div>
                    </div>

                    {model.description && (
                      <p
                        className="text-[11px] leading-snug"
                        style={{ color: THEME.textSecondary }}
                      >
                        {model.description}
                      </p>
                    )}

                    <div
                      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] font-mono"
                      style={{ color: THEME.textMuted }}
                    >
                      <span>
                        Tamaño:{' '}
                        <strong style={{ color: THEME.textSecondary }}>
                          {model.approxSizeLabel ||
                            formatBytesHuman(model.sizeBytes)}
                        </strong>
                      </span>
                      {model.sampleRate && (
                        <span>
                          Frecuencia:{' '}
                          <strong style={{ color: THEME.textSecondary }}>
                            {formatSampleRate(model.sampleRate)}
                          </strong>
                        </span>
                      )}
                      {model.quantization && (
                        <span>
                          Precisión:{' '}
                          <strong style={{ color: THEME.textSecondary }}>
                            {model.quantization}
                          </strong>
                        </span>
                      )}
                      {model.license && (
                        <span>
                          Licencia:{' '}
                          <strong style={{ color: THEME.textSecondary }}>
                            {model.license}
                          </strong>
                        </span>
                      )}
                      {model.languages.length > 0 && (
                        <span>
                          Idiomas: {model.languages.slice(0, 6).join(', ')}
                          {model.languages.length > 6
                            ? ` +${model.languages.length - 6}`
                            : ''}
                        </span>
                      )}
                    </div>

                    {model.status === 'installing' &&
                      detail.downloadProgress && (
                        <div className="pt-1 flex flex-col gap-1">
                          <div
                            className="w-full h-1.5 rounded-full overflow-hidden"
                            style={{ backgroundColor: THEME.bgDeep }}
                          >
                            <div
                              className="h-full transition-all duration-150"
                              style={{
                                width: `${Math.max(2, Math.min(100, detail.downloadProgress.percent))}%`,
                                backgroundColor: THEME.accentPrimary,
                              }}
                            />
                          </div>
                          <div
                            className="flex justify-between text-[10px] font-mono"
                            style={{ color: THEME.accentLight }}
                          >
                            <span className="truncate">
                              {detail.downloadProgress.activeFile}
                            </span>
                            <span>
                              {formatNumber(detail.downloadProgress.percent, {
                                maximumFractionDigits: 0,
                              })}
                              %
                            </span>
                          </div>
                        </div>
                      )}

                    {model.errorMessage && (
                      <div
                        className="text-[10px] font-mono"
                        style={{ color: THEME.dangerRed }}
                      >
                        Error: {model.errorMessage}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* EXPANDED SUB-TAB: LANGUAGES & VOICES */}
      {expandedTab === 'voices' && (
        <div
          className="rounded-md border p-2.5 flex flex-col gap-2"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
          }}
        >
          <div className="flex flex-wrap items-center gap-1">
            <span
              className="text-[10px] font-mono uppercase mr-1"
              style={{ color: THEME.textMuted }}
            >
              Idiomas:
            </span>
            {languages.length === 0 ? (
              <span
                className="text-[10px] font-mono"
                style={{ color: THEME.textMuted }}
              >
                No documentados
              </span>
            ) : (
              languages.map((lang) => (
                <span
                  key={lang}
                  className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                  style={{
                    backgroundColor: THEME.bgPanel,
                    borderColor: THEME.borderSubtle,
                    color: THEME.accentLight,
                  }}
                >
                  {lang}
                </span>
              ))
            )}
          </div>

          {voices.length > 5 && (
            <input
              type="text"
              value={voiceFilter}
              onChange={(e) => setVoiceFilter(e.target.value)}
              placeholder="Filtrar voces por nombre, ID o idioma..."
              aria-label={`Filtrar voces de ${provider.name}`}
              className="w-full rounded border px-2.5 py-1 text-xs focus:outline-none"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />
          )}

          {filteredVoices.length === 0 ? (
            <div
              className="text-[11px] py-2 text-center"
              style={{ color: THEME.textMuted }}
            >
              {voices.length === 0
                ? 'Sin voces o muestras descubiertas todavía.'
                : 'Ninguna voz coincide con el filtro.'}
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto touch-auto flex flex-col gap-1 pr-0.5">
              {filteredVoices.map((voice) => (
                <div
                  key={`${provider.id}_${voice.id}`}
                  className="rounded border px-2 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  style={{
                    backgroundColor: THEME.bgPanel,
                    borderColor: THEME.borderSubtle,
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="font-semibold truncate"
                        style={{ color: THEME.textPrimary }}
                      >
                        {voice.name}
                      </span>
                      <span
                        className="text-[9px] font-mono px-1 py-0.5 rounded"
                        style={{
                          backgroundColor: THEME.bgDeep,
                          color: THEME.textMuted,
                        }}
                      >
                        {voice.id}
                      </span>
                    </div>
                  </div>
                  <div
                    className="flex items-center gap-2 text-[10px] font-mono shrink-0"
                    style={{ color: THEME.textSecondary }}
                  >
                    <span>{voice.languageLabel || voice.language || '—'}</span>
                    <span>
                      {voice.sampleMetadata?.sampleRate
                        ? formatSampleRate(voice.sampleMetadata.sampleRate)
                        : formatSampleRate(provider.sampleRate)}
                    </span>
                    <span
                      style={{
                        color: voice.verified
                          ? THEME.accentLight
                          : THEME.textMuted,
                      }}
                    >
                      {voice.verified ? 'Verificada' : 'Referencia'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* EXPANDED SUB-TAB: DECLARATIVE PROVIDER CONFIG SCHEMA */}
      {expandedTab === 'config' &&
        caps.supportsConfig &&
        configSchema.length > 0 && (
          <div
            className="rounded-md border p-3 flex flex-col gap-3"
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: THEME.borderSubtle,
            }}
          >
            {groupedConfigFields.map(({ group, fields }) => (
              <div key={group} className="flex flex-col gap-2">
                <div
                  className="text-[10px] font-mono font-bold uppercase tracking-wider"
                  style={{ color: THEME.textMuted }}
                >
                  {GROUP_LABELS[group]}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {fields.map((field) => {
                    const currentVal =
                      configDraft[field.key] ?? field.defaultValue;
                    const inputId = `vf-cfg-${provider.id}-${field.key}`;

                    if (field.type === 'boolean') {
                      const checked = Boolean(currentVal);
                      return (
                        <label
                          key={field.key}
                          htmlFor={inputId}
                          className="sm:col-span-2 flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 cursor-pointer"
                          style={{
                            backgroundColor: THEME.bgPanel,
                            borderColor: checked
                              ? THEME.accentMuted
                              : THEME.borderSubtle,
                          }}
                        >
                          <div className="min-w-0">
                            <div
                              className="text-xs font-semibold"
                              style={{ color: THEME.textPrimary }}
                            >
                              {field.label}
                            </div>
                            {field.description && (
                              <div
                                className="text-[10px] leading-snug"
                                style={{ color: THEME.textMuted }}
                              >
                                {field.description}
                              </div>
                            )}
                          </div>
                          <input
                            id={inputId}
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setConfigDraft((prev) => ({
                                ...prev,
                                [field.key]: e.target.checked,
                              }));
                              setConfigDirty(true);
                            }}
                            className="w-4 h-4 shrink-0 cursor-pointer"
                            style={{ accentColor: THEME.accentPrimary }}
                          />
                        </label>
                      );
                    }

                    if (field.type === 'select') {
                      return (
                        <div
                          key={field.key}
                          className="flex flex-col gap-1"
                        >
                          <label
                            htmlFor={inputId}
                            className="text-[11px] font-semibold"
                            style={{ color: THEME.textPrimary }}
                          >
                            {field.label}
                          </label>
                          <select
                            id={inputId}
                            value={String(currentVal)}
                            onChange={(e) => {
                              setConfigDraft((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }));
                              setConfigDirty(true);
                            }}
                            className="w-full rounded-md border px-2.5 py-1.5 text-xs focus:outline-none"
                            style={{
                              backgroundColor: THEME.bgPanel,
                              borderColor: THEME.borderStrong,
                              color: THEME.textPrimary,
                            }}
                          >
                            {(field.options ?? []).map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          {field.description && (
                            <span
                              className="text-[10px] leading-snug"
                              style={{ color: THEME.textMuted }}
                            >
                              {field.description}
                            </span>
                          )}
                        </div>
                      );
                    }

                    if (field.type === 'url') {
                      const check = urlValidationByKey[field.key];
                      return (
                        <div
                          key={field.key}
                          className="sm:col-span-2 flex flex-col gap-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <label
                              htmlFor={inputId}
                              className="text-[11px] font-semibold"
                              style={{ color: THEME.textPrimary }}
                            >
                              {field.label}
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setConfigDraft((prev) => ({
                                  ...prev,
                                  [field.key]: field.defaultValue,
                                }));
                                setConfigDirty(true);
                              }}
                              className="text-[10px] font-mono px-2 py-0.5 rounded border hover:opacity-90"
                              style={{
                                backgroundColor: THEME.bgPanel,
                                borderColor: THEME.borderSubtle,
                                color: THEME.accentLight,
                              }}
                            >
                              Restablecer ({String(field.defaultValue)})
                            </button>
                          </div>
                          <input
                            id={inputId}
                            type="url"
                            value={String(currentVal)}
                            placeholder={field.placeholder}
                            onChange={(e) => {
                              setConfigDraft((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }));
                              setConfigDirty(true);
                            }}
                            className="w-full rounded-md border px-2.5 py-1.5 text-xs font-mono focus:outline-none"
                            style={{
                              backgroundColor: THEME.bgPanel,
                              borderColor:
                                check && !check.valid
                                  ? THEME.dangerRed
                                  : THEME.accentPrimary,
                              color: THEME.textPrimary,
                            }}
                          />
                          {check && !check.valid && (
                            <span
                              className="text-[10px] font-mono"
                              style={{ color: THEME.dangerRed }}
                            >
                              {check.errorMessage}
                            </span>
                          )}
                          {check?.valid && check.securityNotice && (
                            <span
                              className="text-[10px] leading-snug"
                              style={{
                                color: check.isMixedContentBlocked
                                  ? THEME.dangerRed
                                  : THEME.warningAmber,
                              }}
                            >
                              {check.securityNotice}
                            </span>
                          )}
                          {field.description && (
                            <span
                              className="text-[10px] leading-snug"
                              style={{ color: THEME.textMuted }}
                            >
                              {field.description}
                            </span>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div key={field.key} className="flex flex-col gap-1">
                        <label
                          htmlFor={inputId}
                          className="text-[11px] font-semibold"
                          style={{ color: THEME.textPrimary }}
                        >
                          {field.label}
                          {field.unit ? ` (${field.unit})` : ''}
                        </label>
                        <input
                          id={inputId}
                          type={field.type === 'number' ? 'number' : 'text'}
                          min={field.min}
                          max={field.max}
                          step={field.step}
                          placeholder={field.placeholder}
                          value={String(currentVal)}
                          onChange={(e) => {
                            const nextVal =
                              field.type === 'number'
                                ? Number(e.target.value)
                                : e.target.value;
                            setConfigDraft((prev) => ({
                              ...prev,
                              [field.key]: nextVal,
                            }));
                            setConfigDirty(true);
                          }}
                          className="w-full rounded-md border px-2.5 py-1.5 text-xs font-mono focus:outline-none"
                          style={{
                            backgroundColor: THEME.bgPanel,
                            borderColor: THEME.borderStrong,
                            color: THEME.textPrimary,
                          }}
                        />
                        {field.description && (
                          <span
                            className="text-[10px] leading-snug"
                            style={{ color: THEME.textMuted }}
                          >
                            {field.description}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t" style={{ borderColor: THEME.borderSubtle }}>
              <span
                className="text-[10px] flex items-center gap-1.5"
                style={{ color: configDirty ? THEME.warningAmber : THEME.textMuted }}
              >
                {configDirty && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: THEME.warningAmber }}
                  />
                )}
                {configDirty
                  ? 'Cambios sin guardar en la configuración del proveedor.'
                  : configSchema.some((f) => f.requiresReconnect)
                    ? 'Algunos ajustes de conexión o inferencia aplican al reconectar el motor.'
                    : 'Los cambios se aplican inmediatamente.'}
              </span>
              <button
                type="button"
                disabled={hasInvalidConfig || isSavingConfig}
                onClick={() => void handleSaveConfig()}
                className="min-h-[34px] px-3 py-1 rounded-md font-bold text-xs disabled:opacity-45"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
              {isSavingConfig ? t('common.saving') : t('pref.engines.saveConfig')}
              </button>
            </div>
          </div>
        )}
    </article>
  );
};

export const TtsEngineManagerPanel: React.FC<TtsEngineManagerPanelProps> = ({
  providers,
  providerSnapshots,
  activeProviderId,
  preferences,
  onUpdateGlobalExecutionPrefs,
  onSelectActiveProvider,
  onConnectProvider,
  onDisconnectProvider,
  onCancelProvider,
  onCheckAvailability,
  onRefreshCatalog,
  onUpdateProviderConfig,
  onDownloadModel,
  onLoadModel,
  onUnloadModel,
  onDeleteModel,
  onOpenDiagnostics,
  onOpenLocalBackend,
  onOpenModels,
  hideGlobalExecution = false,
  onTriggerImportLocalSamples,
}) => {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3">
      {/* GLOBAL EXECUTION PREFERENCES (optional; consolidated in Rendimiento tab) */}
      {!hideGlobalExecution && (
        <section
          aria-label="Opciones de generación y descarga"
          className="pb-4 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold" style={{ color: '#E6EAEF' }}>
              Ejecución y descarga
            </h3>
            <span className="text-[12px]" style={{ color: '#8A93A0' }}>
              Ningún modelo se descarga automáticamente
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="vf-global-accel"
                className="text-[11px] font-semibold"
                style={{ color: THEME.textSecondary }}
              >
                Aceleración al generar voz
              </label>
              <select
                id="vf-global-accel"
                value={preferences.executionAcceleration}
                onChange={(e) => {
                  const nextVal: ExecutionAccelerationPreference =
                    e.target.value === 'wasm' ? 'wasm' : 'auto';
                  onUpdateGlobalExecutionPrefs({
                    executionAcceleration: nextVal,
                  });
                  gameAudio.playCrispClick();
                }}
                className="w-full rounded-md border px-2.5 py-1.5 text-xs focus:outline-none"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderStrong,
                  color: THEME.textPrimary,
                }}
              >
                <option value="auto">Automática (WebGPU → WASM)</option>
                <option value="wasm">Solo procesador (CPU / WASM)</option>
              </select>
            </div>

            <label
              htmlFor="vf-global-worker"
              className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 cursor-pointer self-end min-h-[34px]"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: preferences.preferWebWorker
                  ? THEME.accentMuted
                  : THEME.borderSubtle,
              }}
            >
              <span
                className="text-xs font-medium leading-snug"
                style={{ color: THEME.textPrimary }}
              >
                Ejecutar en segundo plano (Web Worker)
              </span>
              <input
                id="vf-global-worker"
                type="checkbox"
                checked={preferences.preferWebWorker}
                onChange={(e) => {
                  onUpdateGlobalExecutionPrefs({
                    preferWebWorker: e.target.checked,
                  });
                  gameAudio.playCrispClick();
                }}
                className="w-4 h-4 shrink-0 cursor-pointer"
                style={{ accentColor: THEME.accentPrimary }}
              />
            </label>
          </div>
        </section>
      )}

      {/* Calm policy & quick section links */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex flex-col gap-0.5">
          <span
            className="text-[12px] font-semibold uppercase tracking-wider"
            style={{ color: THEME.textSecondary }}
          >
            {t('pref.engines.registered', { count: providers.length })}
          </span>
          <span className="text-[12px]" style={{ color: THEME.textSecondary }}>
            {t('pref.engines.policy')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          {onOpenLocalBackend && (
            <button
              type="button"
              onClick={onOpenLocalBackend}
              className="font-medium hover:underline cursor-pointer"
              style={{ color: THEME.accentLight }}
            >
              {t('pref.tab.local_backend.label')} →
            </button>
          )}
          {onOpenModels && (
            <button
              type="button"
              onClick={onOpenModels}
              className="font-medium hover:underline cursor-pointer"
              style={{ color: THEME.accentLight }}
            >
              {t('pref.tab.models.label')} →
            </button>
          )}
          {onOpenDiagnostics && (
            <button
              type="button"
              onClick={onOpenDiagnostics}
              className="font-medium hover:underline cursor-pointer"
              style={{ color: THEME.textSecondary }}
            >
              {t('pref.tab.diagnostics.label')} →
            </button>
          )}
        </div>
      </div>

      {/* DYNAMIC REGISTERED TTS PROVIDERS LIST */}
      <div className="flex flex-col gap-3">
        {providers.map((provider) => {
          const detail =
            providerSnapshots[provider.id] ?? provider.getStatusDetail();
          return (
            <ProviderEngineCard
              key={provider.id}
              provider={provider}
              detail={detail}
              isActive={activeProviderId === provider.id}
              onSelectActiveProvider={onSelectActiveProvider}
              onConnectProvider={onConnectProvider}
              onDisconnectProvider={onDisconnectProvider}
              onCancelProvider={onCancelProvider}
              onCheckAvailability={onCheckAvailability}
              onRefreshCatalog={onRefreshCatalog}
              onUpdateProviderConfig={onUpdateProviderConfig}
              onDownloadModel={onDownloadModel}
              onLoadModel={onLoadModel}
              onUnloadModel={onUnloadModel}
              onDeleteModel={onDeleteModel}
              onTriggerImportLocalSamples={onTriggerImportLocalSamples}
            />
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// DEDICATED SCHEMA-DRIVEN LOCAL BACKEND CONFIG PANEL (Zero Hardcoded Models!)
// ============================================================================

export interface LocalBackendConfigPanelProps {
  providers: TTSProvider[];
  providerSnapshots: Record<string, TTSProviderStatusDetail>;
  onCheckAvailability: (
    providerId: string,
  ) => Promise<TTSAvailabilityCheckResult | null>;
  onUpdateProviderConfig: (
    providerId: string,
    config: Record<string, unknown>,
  ) => Promise<void>;
  onConnectProvider: (
    providerId: string,
    overrideParams?: Record<string, string | number>,
  ) => Promise<void>;
  onDisconnectProvider: (providerId: string) => Promise<void>;
}

const LocalBackendProviderForm: React.FC<{
  provider: TTSProvider;
  detail: TTSProviderStatusDetail;
  onCheckAvailability: LocalBackendConfigPanelProps['onCheckAvailability'];
  onUpdateProviderConfig: LocalBackendConfigPanelProps['onUpdateProviderConfig'];
  onConnectProvider: LocalBackendConfigPanelProps['onConnectProvider'];
  onDisconnectProvider: LocalBackendConfigPanelProps['onDisconnectProvider'];
}> = ({
  provider,
  detail,
  onCheckAvailability,
  onUpdateProviderConfig,
  onConnectProvider,
  onDisconnectProvider,
}) => {
  const { t, tr, formatDateTime } = useI18n();
  const schema = provider.capabilities.supportsConfig
    ? provider.getConfigSchema()
    : [];
  const liveConfig = provider.capabilities.supportsConfig
    ? provider.getConfig()
    : {};
  const liveSerialized = JSON.stringify(liveConfig);

  const [draft, setDraft] = useState<Record<string, unknown>>(() => ({
    ...liveConfig,
  }));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [probeResult, setProbeResult] =
    useState<TTSAvailabilityCheckResult | null>(
      detail.lastAvailabilityCheck ?? null,
    );

  useEffect(() => {
    if (!dirty) {
      setDraft({ ...liveConfig });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSerialized, dirty]);

  useEffect(() => {
    if (detail.lastAvailabilityCheck) {
      setProbeResult(detail.lastAvailabilityCheck);
    }
  }, [detail.lastAvailabilityCheck]);

  const urlChecks = useMemo(() => {
    const out: Record<string, ReturnType<typeof validateLocalBackendUrl>> = {};
    for (const f of schema) {
      if (f.type === 'url') {
        out[f.key] = validateLocalBackendUrl(
          String(draft[f.key] ?? f.defaultValue ?? ''),
        );
      }
    }
    return out;
  }, [schema, draft]);

  const hasInvalid = Object.values(urlChecks).some((c) => !c.valid);
  const lifecycleStyle = formatLifecycleStyle(detail.lifecycleState);
  const isAvailable = detail.lifecycleState === 'available';

  const handleSave = async () => {
    if (hasInvalid) return;
    setSaving(true);
    try {
      const normalized: Record<string, unknown> = { ...draft };
      for (const f of schema) {
        if (f.type === 'url' && urlChecks[f.key]?.valid) {
          normalized[f.key] = urlChecks[f.key].normalizedUrl;
        }
      }
      await onUpdateProviderConfig(provider.id, normalized);
      setDraft(normalized);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (dirty && !hasInvalid) {
      await handleSave();
    }
    setChecking(true);
    try {
      const res = await onCheckAvailability(provider.id);
      if (res) setProbeResult(res);
    } finally {
      setChecking(false);
    }
  };

  return (
    <section
      className="rounded-[6px] border p-4 flex flex-col gap-4"
      style={{
        backgroundColor: 'var(--vf-bg-primary)',
        borderColor: 'var(--vf-border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className="text-[14.5px] font-semibold"
              style={{ color: 'var(--vf-text-primary)' }}
            >
              {provider.name}
            </h3>
            <span
              className="text-[12px] flex items-center gap-1.5"
              style={{ color: lifecycleStyle.color }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: lifecycleStyle.color }}
              />
              {t(`lifecycle.${detail.lifecycleState}` as TranslationKey)}
            </span>
          </div>
          <p className="text-[12.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
            {provider.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={checking || hasInvalid}
            onClick={() => void handleTest()}
            className="h-8 px-3 rounded-[6px] border text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45 cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
            style={{
              backgroundColor: 'var(--vf-bg-secondary)',
              borderColor: 'var(--vf-border-strong)',
              color: 'var(--vf-text-primary)',
            }}
          >
            <Zap size={12} style={{ color: THEME.accentLight }} />
            <span>{checking ? t('pref.engines.testing') : t('pref.engines.testConnection')}</span>
          </button>

          {provider.capabilities.canConnect && !isAvailable && (
            <button
              type="button"
              onClick={() => void onConnectProvider(provider.id)}
              className="h-8 px-3 rounded-[6px] text-[12px] font-semibold cursor-pointer"
              style={{
                backgroundColor: THEME.accentPrimary,
                color: THEME.accentTextOn,
              }}
            >
              {t('pref.engines.connect')}
            </button>
          )}

          {provider.capabilities.canDisconnect && isAvailable && (
            <button
              type="button"
              onClick={() => void onDisconnectProvider(provider.id)}
              className="h-8 px-3 rounded-[6px] border text-[12px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--vf-bg-secondary)',
                borderColor: 'rgba(201, 162, 91, 0.5)',
                color: THEME.warningAmber,
              }}
            >
              {t('pref.engines.disconnect')}
            </button>
          )}
        </div>
      </div>

      {/* Schema-driven configuration fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {schema.map((field) => {
          const val = draft[field.key] ?? field.defaultValue;
          const id = `vf-local-backend-${provider.id}-${field.key}`;

          if (field.type === 'boolean') {
            return (
              <label
                key={field.key}
                htmlFor={id}
                className="sm:col-span-2 flex items-center justify-between gap-2 rounded-[6px] border px-3 py-2 cursor-pointer"
                style={{
                  backgroundColor: 'var(--vf-bg-secondary)',
                  borderColor: 'var(--vf-border-subtle)',
                }}
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                    {field.label}
                  </div>
                  {field.description && (
                    <div className="text-[11px]" style={{ color: 'var(--vf-text-tertiary)' }}>
                      {field.description}
                    </div>
                  )}
                </div>
                <input
                  id={id}
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => {
                    setDraft((p) => ({ ...p, [field.key]: e.target.checked }));
                    setDirty(true);
                  }}
                  className="w-4 h-4 shrink-0 cursor-pointer"
                  style={{ accentColor: THEME.accentPrimary }}
                />
              </label>
            );
          }

          if (field.type === 'select') {
            return (
              <div key={field.key} className="flex flex-col gap-1">
                <label htmlFor={id} className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                  {field.label}
                </label>
                <select
                  id={id}
                  value={String(val)}
                  onChange={(e) => {
                    setDraft((p) => ({ ...p, [field.key]: e.target.value }));
                    setDirty(true);
                  }}
                  className="h-9 rounded-[6px] border px-2.5 text-[12.5px] focus:outline-none"
                  style={{
                    backgroundColor: 'var(--vf-bg-secondary)',
                    borderColor: 'var(--vf-border-subtle)',
                    color: 'var(--vf-text-primary)',
                  }}
                >
                  {(field.options ?? []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {field.description && (
                  <span className="text-[11px]" style={{ color: 'var(--vf-text-tertiary)' }}>
                    {field.description}
                  </span>
                )}
              </div>
            );
          }

          if (field.type === 'url') {
            const check = urlChecks[field.key];
            return (
              <div key={field.key} className="sm:col-span-2 flex flex-col gap-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={id} className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                    {field.label}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((p) => ({ ...p, [field.key]: field.defaultValue }));
                      setDirty(true);
                    }}
                    className="text-[11px] font-mono hover:underline cursor-pointer"
                    style={{ color: THEME.accentLight }}
                  >
                    Restablecer ({String(field.defaultValue)})
                  </button>
                </div>
                <input
                  id={id}
                  type="url"
                  value={String(val)}
                  placeholder={field.placeholder}
                  onChange={(e) => {
                    setDraft((p) => ({ ...p, [field.key]: e.target.value }));
                    setDirty(true);
                  }}
                  className="h-9 rounded-[6px] border px-3 text-[12.5px] font-mono focus:outline-none"
                  style={{
                    backgroundColor: 'var(--vf-bg-secondary)',
                    borderColor:
                      check && !check.valid ? THEME.dangerRed : 'var(--vf-border-strong)',
                    color: 'var(--vf-text-primary)',
                  }}
                />
                {check && !check.valid && (
                  <span className="text-[11px] font-mono" style={{ color: THEME.dangerRed }}>
                    {check.errorMessage}
                  </span>
                )}
                {check?.valid && check.securityNotice && (
                  <span
                    className="text-[11px]"
                    style={{
                      color: check.isMixedContentBlocked
                        ? THEME.dangerRed
                        : THEME.warningAmber,
                    }}
                  >
                    {check.securityNotice}
                  </span>
                )}
                {field.description && (
                  <span className="text-[11px]" style={{ color: 'var(--vf-text-tertiary)' }}>
                    {field.description}
                  </span>
                )}
              </div>
            );
          }

          return (
            <div key={field.key} className="flex flex-col gap-1">
              <label htmlFor={id} className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                {field.label}
                {field.unit ? ` (${field.unit})` : ''}
              </label>
              <input
                id={id}
                type={field.type === 'number' ? 'number' : 'text'}
                min={field.min}
                max={field.max}
                step={field.step}
                placeholder={field.placeholder}
                value={String(val)}
                onChange={(e) => {
                  setDraft((p) => ({
                    ...p,
                    [field.key]:
                      field.type === 'number'
                        ? Number(e.target.value)
                        : e.target.value,
                  }));
                  setDirty(true);
                }}
                className="h-9 rounded-[6px] border px-3 text-[12.5px] font-mono focus:outline-none"
                style={{
                  backgroundColor: 'var(--vf-bg-secondary)',
                  borderColor: 'var(--vf-border-subtle)',
                  color: 'var(--vf-text-primary)',
                }}
              />
              {field.description && (
                <span className="text-[11px]" style={{ color: 'var(--vf-text-tertiary)' }}>
                  {field.description}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Probe result */}
      {probeResult && (
        <div
          className="rounded-[6px] border px-3 py-2 text-[11.5px] flex flex-col gap-1"
          style={{
            backgroundColor: 'var(--vf-bg-secondary)',
            borderColor: probeResult.error
              ? THEME.dangerRed
              : probeResult.available
                ? THEME.accentMuted
                : 'var(--vf-border-subtle)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="font-semibold"
              style={{
                color: probeResult.error
                  ? THEME.dangerRed
                  : probeResult.available
                    ? THEME.accentLight
                    : 'var(--vf-text-primary)',
              }}
            >
              {probeResult.summary}
            </span>
            <span className="text-[10.5px] font-mono" style={{ color: 'var(--vf-text-tertiary)' }}>
              {formatDateTime(probeResult.checkedAt, {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
              {typeof probeResult.latencyMs === 'number'
                ? ` · ${probeResult.latencyMs} ms`
                : ''}
            </span>
          </div>
          {probeResult.details.map((line, i) => (
            <div key={i} className="text-[10.5px] font-mono" style={{ color: 'var(--vf-text-secondary)' }}>
              • {line}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--vf-border-subtle)' }}>
        <span className="text-[11.5px]" style={{ color: dirty ? THEME.warningAmber : 'var(--vf-text-secondary)' }}>
          {dirty
            ? tr('Cambios sin guardar.', 'Unsaved changes.')
            : tr('Configuración guardada.', 'Configuration saved.')}
        </span>
        <button
          type="button"
          disabled={hasInvalid || saving || !dirty}
          onClick={() => void handleSave()}
          className="h-8 px-3.5 rounded-[6px] text-[12px] font-semibold disabled:opacity-40 cursor-pointer"
          style={{
            backgroundColor: THEME.accentPrimary,
            color: THEME.accentTextOn,
          }}
        >
          {saving ? t('common.saving') : t('pref.engines.saveConfig')}
        </button>
      </div>
    </section>
  );
};

export const LocalBackendConfigPanel: React.FC<LocalBackendConfigPanelProps> = ({
  providers,
  providerSnapshots,
  onCheckAvailability,
  onUpdateProviderConfig,
  onConnectProvider,
  onDisconnectProvider,
}) => {
  const { tr } = useI18n();
  const localProviders = useMemo(
    () =>
      providers.filter(
        (p) => p.capabilities.isLocalHttpServer && p.capabilities.supportsConfig,
      ),
    [providers],
  );

  return (
    <div className="flex flex-col gap-4">
      {localProviders.length === 0 ? (
        <div
          className="rounded-[6px] border p-4 text-[13px]"
          style={{
            backgroundColor: 'var(--vf-bg-primary)',
            borderColor: 'var(--vf-border-subtle)',
            color: 'var(--vf-text-secondary)',
          }}
        >
          {tr(
            'No hay ningún proveedor de servidor HTTP local registrado.',
            'No local HTTP server provider is registered.',
          )}
        </div>
      ) : (
        localProviders.map((provider) => (
          <LocalBackendProviderForm
            key={provider.id}
            provider={provider}
            detail={providerSnapshots[provider.id] ?? provider.getStatusDetail()}
            onCheckAvailability={onCheckAvailability}
            onUpdateProviderConfig={onUpdateProviderConfig}
            onConnectProvider={onConnectProvider}
            onDisconnectProvider={onDisconnectProvider}
          />
        ))
      )}

      {/* CORS & Private Network Access Guidance */}
      <section
        aria-label={tr('Guía de red local y CORS', 'Local network & CORS guide')}
        className="rounded-[6px] border p-3.5 text-[12px] leading-relaxed flex items-start gap-2.5"
        style={{
          backgroundColor: 'var(--vf-bg-primary)',
          borderColor: 'var(--vf-border-subtle)',
          color: 'var(--vf-text-secondary)',
        }}
      >
        <Shield size={16} style={{ color: THEME.accentLight }} className="shrink-0 mt-0.5" />
        <div className="min-w-0 flex flex-col gap-1.5">
          <strong style={{ color: 'var(--vf-text-primary)' }}>
            {tr(
              'Guía de conexión local (CORS y red privada)',
              'Local connection guide (CORS & private network)',
            )}
          </strong>
          <p>
            {tr(
              'Si «Probar conexión» falla, confirma primero que tu servidor local esté encendido en esa URL y puerto. Mientras tanto puedes seguir importando y editando audio sin conexión.',
              'If "Test connection" fails, make sure your local server is running at that URL and port. Meanwhile, you can continue importing and editing audio offline.',
            )}
          </p>
          <p>
            {tr('Para desarrollo web hacia', 'For web development against')}{' '}
            <span className="font-mono">127.0.0.1</span>{' '}
            {tr('(desde HTTPS o distinto origen), el servidor usa', '(from HTTPS or a different origin), the client uses')}{' '}
            <span className="font-mono">mode: cors</span> {tr('y', 'and')}{' '}
            <span className="font-mono">credentials: omit</span>
            {tr(', y debe responder con', ', and the server must respond with')}{' '}
            <span className="font-mono">Access-Control-Allow-Origin</span>,{' '}
            <span className="font-mono">Access-Control-Allow-Methods</span>,{' '}
            <span className="font-mono">Access-Control-Allow-Headers</span> {tr('y', 'and')}{' '}
            <span className="font-mono">Access-Control-Allow-Private-Network: true</span>.
          </p>
        </div>
      </section>
    </div>
  );
};

// ============================================================================
// AGGREGATED DYNAMIC NEURAL MODELS CATALOG (Capability-Gated, Zero Hardcoding)
// ============================================================================

export interface NeuralModelsCatalogPanelProps {
  providers: TTSProvider[];
  providerSnapshots: Record<string, TTSProviderStatusDetail>;
  onRefreshCatalog: (
    providerId: string,
  ) => Promise<TTSCatalogRefreshResult | null>;
  onDownloadModel: (providerId: string, modelId: string) => Promise<void>;
  onLoadModel: (providerId: string, modelId: string) => Promise<void>;
  onUnloadModel: (providerId: string, modelId: string) => Promise<void>;
  onDeleteModel: (providerId: string, modelId: string) => Promise<void>;
}

export const NeuralModelsCatalogPanel: React.FC<NeuralModelsCatalogPanelProps> = ({
  providers,
  providerSnapshots,
  onRefreshCatalog,
  onDownloadModel,
  onLoadModel,
  onUnloadModel,
  onDeleteModel,
}) => {
  const { locale, t, tr } = useI18n();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div
        className="rounded-[6px] border px-3.5 py-2.5 flex items-center gap-2 text-[12.5px]"
        style={{
          backgroundColor: 'var(--vf-bg-primary)',
          borderColor: 'var(--vf-border-subtle)',
          color: 'var(--vf-text-secondary)',
        }}
      >
        <Info size={15} style={{ color: THEME.accentLight }} className="shrink-0" />
        <span>
          <strong style={{ color: 'var(--vf-text-primary)' }}>
            {tr(
              'Ningún modelo se descarga automáticamente.',
              'No model downloads automatically.',
            )}
          </strong>{' '}
          {tr(
            'Todas las descargas, cargas o eliminaciones requieren una acción explícita.',
            'All downloads, loads, or removals require explicit user action.',
          )}
        </span>
      </div>

      {providers.map((provider) => {
        const detail =
          providerSnapshots[provider.id] ?? provider.getStatusDetail();
        const caps = provider.capabilities;
        const models = provider.getModels();
        const supportsDirectModels =
          caps.canDownloadModels ||
          caps.canManageModels ||
          caps.canDeleteModels;
        const isBusyLifecycle =
          detail.lifecycleState === 'connecting' ||
          detail.lifecycleState === 'installing' ||
          detail.lifecycleState === 'initializing';

        return (
          <section
            key={provider.id}
            className="rounded-[6px] border p-3.5 flex flex-col gap-2.5"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              borderColor: 'var(--vf-border-subtle)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h3
                  className="text-[13.5px] font-semibold truncate"
                  style={{ color: 'var(--vf-text-primary)' }}
                >
                  {provider.name}
                </h3>
                <span className="text-[11px] font-mono" style={{ color: 'var(--vf-text-tertiary)' }}>
                  {models.length} {tr('modelo(s)', 'model(s)')} ·{' '}
                  {t(`engine.${detail.engineState}` as TranslationKey)}
                </span>
              </div>

              {caps.canRefreshCatalog && (
                <button
                  type="button"
                  disabled={refreshingId === provider.id || isBusyLifecycle}
                  onClick={() => {
                    setRefreshingId(provider.id);
                    void onRefreshCatalog(provider.id).finally(() =>
                      setRefreshingId(null),
                    );
                  }}
                  className="h-7 px-2.5 rounded-[5px] border text-[11.5px] font-medium flex items-center gap-1.5 disabled:opacity-45 cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
                  style={{
                    backgroundColor: 'var(--vf-bg-secondary)',
                    borderColor: 'var(--vf-border-subtle)',
                    color: 'var(--vf-text-secondary)',
                  }}
                >
                  <RotateCw
                    size={11}
                    className={refreshingId === provider.id ? 'animate-spin' : ''}
                  />
                  <span>{t('pref.storage.refresh')}</span>
                </button>
              )}
            </div>

            {!supportsDirectModels && (
              <div
                className="text-[12px] py-1"
                style={{ color: 'var(--vf-text-tertiary)' }}
              >
                {tr(
                  'Este proveedor no admite gestión directa de modelos.',
                  'This provider does not support direct model management.',
                )}
              </div>
            )}

            {supportsDirectModels && models.length === 0 && (
              <div
                className="text-[12px] py-1"
                style={{ color: 'var(--vf-text-tertiary)' }}
              >
                {caps.isLocalHttpServer && detail.lifecycleState !== 'available'
                  ? tr(
                      'Conecta el backend local o pulsa «Actualizar» para listar los modelos expuestos.',
                      'Connect the local backend or click "Refresh" to list exposed models.',
                    )
                  : tr(
                      'No hay modelos registrados en este momento.',
                      'No models registered right now.',
                    )}
              </div>
            )}

            {models.length > 0 && (
              <div className="flex flex-col gap-2">
                {models.map((model) => {
                  const mStyle = formatModelStatusStyle(model.status);
                  const rowKey = `${provider.id}::${model.id}`;
                  const isModelBusy =
                    busyKey === rowKey || model.status === 'installing';
                  const showDownload =
                    caps.canDownloadModels &&
                    model.canDownload !== false &&
                    !model.installed &&
                    model.status !== 'installing';
                  const showLoad =
                    caps.canManageModels &&
                    model.canLoad !== false &&
                    !model.loaded &&
                    model.status !== 'installing' &&
                    (model.installed || !caps.canDownloadModels);
                  const showUnload = caps.canManageModels && model.loaded;
                  const showDelete =
                    caps.canDeleteModels &&
                    model.canDelete !== false &&
                    (model.installed || model.loaded);

                  return (
                    <div
                      key={rowKey}
                      className="rounded-[5px] border p-2.5 flex flex-wrap items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'var(--vf-bg-secondary)',
                        borderColor: model.loaded
                          ? THEME.accentPrimary
                          : 'var(--vf-border-subtle)',
                      }}
                    >
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold" style={{ color: 'var(--vf-text-primary)' }}>
                            {model.name}
                          </span>
                          <span
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                            style={{
                              backgroundColor: mStyle.bg,
                              borderColor: mStyle.border,
                              color: mStyle.color,
                            }}
                          >
                            {mStyle.label}
                          </span>
                        </div>
                        <span className="text-[10.5px] font-mono truncate" style={{ color: 'var(--vf-text-tertiary)' }}>
                          {model.approxSizeLabel || formatBytesHuman(model.sizeBytes, locale)}
                          {model.languages.length > 0
                            ? ` · ${model.languages.slice(0, 5).join(', ')}${model.languages.length > 5 ? ` +${model.languages.length - 5}` : ''}`
                            : ''}
                          {model.license ? ` · ${model.license}` : ''}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {showDownload && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyKey(rowKey);
                              void onDownloadModel(provider.id, model.id).finally(
                                () => setBusyKey(null),
                              );
                            }}
                            className="h-7 px-2.5 rounded text-[11px] font-semibold disabled:opacity-45 cursor-pointer"
                            style={{
                              backgroundColor: THEME.accentPrimary,
                              color: THEME.accentTextOn,
                            }}
                          >
                            Descargar
                          </button>
                        )}
                        {showLoad && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyKey(rowKey);
                              void onLoadModel(provider.id, model.id).finally(
                                () => setBusyKey(null),
                              );
                            }}
                            className="h-7 px-2.5 rounded border text-[11px] font-medium disabled:opacity-45 cursor-pointer"
                            style={{
                              backgroundColor: THEME.accentTint,
                              borderColor: THEME.accentPrimary,
                              color: THEME.accentLight,
                            }}
                          >
                            Cargar
                          </button>
                        )}
                        {showUnload && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyKey(rowKey);
                              void onUnloadModel(provider.id, model.id).finally(
                                () => setBusyKey(null),
                              );
                            }}
                            className="h-7 px-2.5 rounded border text-[11px] font-medium disabled:opacity-45 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vf-bg-primary)',
                              borderColor: 'rgba(201, 162, 91, 0.5)',
                              color: THEME.warningAmber,
                            }}
                          >
                            Liberar
                          </button>
                        )}
                        {showDelete && (
                          <button
                            type="button"
                            disabled={isModelBusy || isBusyLifecycle}
                            onClick={() => {
                              setBusyKey(rowKey);
                              void onDeleteModel(provider.id, model.id).finally(
                                () => setBusyKey(null),
                              );
                            }}
                            className="h-7 px-2.5 rounded border text-[11px] font-medium disabled:opacity-45 cursor-pointer"
                            style={{
                              backgroundColor: 'var(--vf-bg-primary)',
                              borderColor: 'rgba(196, 102, 102, 0.45)',
                              color: THEME.dangerRed,
                            }}
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};
