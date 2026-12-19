import {
  Activity,
  Database,
  HardDrive,
  Keyboard,
  Palette,
  RotateCw,
  Server,
  Shield,
  Sliders,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { AudioCoreDiagnostics, CodecCapabilityInfo } from '../../audio/core';
import { THEME } from '../../constants';
import {
  ENGINE_STATE_LABELS,
  LIFECYCLE_STATE_LABELS,
  TTSAvailabilityCheckResult,
  TTSCatalogRefreshResult,
  TTSProvider,
  TTSProviderStatusDetail,
} from '../../engine/ttsProvider';
import {
  DEFAULT_STUDIO_PREFERENCES,
  ExecutionAccelerationPreference,
  StudioPreferences,
} from '../../storage/preferencesStorage';
import type { StorageDiagnosticsReport } from '../../storage/projectDatabase';
import { SUPPORTED_LOCALES, useI18n, type TranslationKey } from '../../i18n';
import { MenuOverlay, gameAudio } from '../../utils/helper';
import { IconGitHub } from '../ui';
import { KeyboardShortcutsTab } from './KeyboardShortcutsTab';
import {
  LocalBackendConfigPanel,
  NeuralModelsCatalogPanel,
  TtsEngineManagerPanel,
} from './TtsEngineManagerPanel';

export type PreferencesTabId =
  | 'engines'
  | 'local_backend'
  | 'models'
  | 'audio'
  | 'performance'
  | 'storage'
  | 'diagnostics'
  | 'shortcuts'
  | 'appearance';

interface NavGroup {
  title: string;
  items: {
    id: PreferencesTabId;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
  }[];
}

const PREF_NAV_GROUPS: NavGroup[] = [
  {
    title: 'Motores y modelos',
    items: [
      {
        id: 'engines',
        label: 'Motores TTS',
        subtitle: 'Proveedores registrados, conexión y motor activo.',
        icon: <Zap size={15} />,
      },
      {
        id: 'local_backend',
        label: 'Backend local',
        subtitle: 'URL del servidor local, pruebas de conexión y guía CORS.',
        icon: <Server size={15} />,
      },
      {
        id: 'models',
        label: 'Modelos neuronales',
        subtitle: 'Catálogo dinámico de modelos bajo demanda explícita.',
        icon: <Database size={15} />,
      },
    ],
  },
  {
    title: 'Sistema y audio',
    items: [
      {
        id: 'audio',
        label: 'Configuración de audio',
        subtitle: 'Frecuencia de salida, sonoridad estándar y fundidos por defecto.',
        icon: <Volume2 size={15} />,
      },
      {
        id: 'performance',
        label: 'Rendimiento',
        subtitle: 'Aceleración de cálculo, segundo plano y calidad visual.',
        icon: <Sliders size={15} />,
      },
      {
        id: 'storage',
        label: 'Almacenamiento',
        subtitle: 'Uso de IndexedDB / OPFS, limpieza de huérfanos y autoguardados.',
        icon: <HardDrive size={15} />,
      },
      {
        id: 'diagnostics',
        label: 'Diagnóstico',
        subtitle: 'Telemetría del núcleo de audio, memoria y capacidades técnicas.',
        icon: <Activity size={15} />,
      },
    ],
  },
  {
    title: 'Personalización',
    items: [
      {
        id: 'shortcuts',
        label: 'Atajos de teclado',
        subtitle: 'Configuración, búsqueda y detección de conflictos.',
        icon: <Keyboard size={15} />,
      },
      {
        id: 'appearance',
        label: 'Apariencia',
        subtitle: 'Tamaño de texto del editor, animaciones y distribución visual.',
        icon: <Palette size={15} />,
      },
    ],
  },
];

const FLAT_NAV_ITEMS = PREF_NAV_GROUPS.flatMap((g) => g.items);

function resolvePreferencesTab(tab: string | undefined): PreferencesTabId {
  const match = FLAT_NAV_ITEMS.find((item) => item.id === tab);
  return match ? match.id : 'engines';
}

function formatBytesMb(bytes: number, locale: string): string {
  const fmt = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (!Number.isFinite(bytes) || bytes <= 0) return `${fmt.format(0)} MB`;
  return `${fmt.format(bytes / (1024 * 1024))} MB`;
}

function formatBytesAuto(
  bytes: number | null | undefined,
  locale: string,
): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const mbFmt = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const kbFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (bytes >= 1024 * 1024 * 1024) {
    return `${mbFmt.format(bytes / (1024 * 1024 * 1024))} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${mbFmt.format(bytes / (1024 * 1024))} MB`;
  }
  if (bytes >= 1024) {
    return `${kbFmt.format(bytes / 1024)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

export interface PreferencesModalProps {
  initialTab?: PreferencesTabId;
  providers: TTSProvider[];
  providerSnapshots: Record<string, TTSProviderStatusDetail>;
  activeProviderId: string;
  preferences: StudioPreferences;
  audioDiagnostics?: AudioCoreDiagnostics;
  storageDiagnostics?: StorageDiagnosticsReport | null;
  codecs?: CodecCapabilityInfo[];
  onRefreshDiagnostics?: () => void;
  onUpdateGlobalExecutionPrefs: (patch: {
    executionAcceleration?: ExecutionAccelerationPreference;
    preferWebWorker?: boolean;
  }) => void;
  onUpdateStudioPrefs?: (patch: Partial<StudioPreferences>) => void;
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
  onPruneUnusedAudioMemory?: () => void;
  onCollectOrphanAudio?: () => Promise<void>;
  onClearOldAutosaves?: () => Promise<void>;
  onResetUiLayouts?: () => void;
  scriptFontSize?: 'sm' | 'base';
  onChangeScriptFontSize?: (size: 'sm' | 'base') => void;
  onOpenProjectsManager?: () => void;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
  onClose: () => void;
}

interface HardwareProbeState {
  checked: boolean;
  webGpuAvailable: boolean;
  wasmAvailable: boolean;
  workerAvailable: boolean;
  webCodecsAvailable: boolean;
}

/**
 * Unified Timbre TTS Preferences dialog consolidating ALL infrastructure
 * and system settings cleanly inside 9 calm left-sidebar sections.
 */
export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  initialTab = 'engines',
  providers,
  providerSnapshots,
  activeProviderId,
  preferences,
  audioDiagnostics,
  storageDiagnostics,
  codecs,
  onRefreshDiagnostics,
  onUpdateGlobalExecutionPrefs,
  onUpdateStudioPrefs,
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
  onPruneUnusedAudioMemory,
  onCollectOrphanAudio,
  onClearOldAutosaves,
  onResetUiLayouts,
  scriptFontSize,
  onChangeScriptFontSize,
  onOpenProjectsManager,
  onNotify,
  onClose,
}) => {
  const { locale, setLocale, t, tr, formatNumber } = useI18n();
  const [activeTab, setActiveTab] = useState<PreferencesTabId>(() =>
    resolvePreferencesTab(initialTab),
  );
  const [isCleaningStorage, setIsCleaningStorage] = useState(false);
  const [hwProbe, setHwProbe] = useState<HardwareProbeState>(() => ({
    checked: false,
    webGpuAvailable: false,
    wasmAvailable: typeof WebAssembly !== 'undefined',
    workerAvailable: typeof Worker !== 'undefined',
    webCodecsAvailable:
      typeof globalThis !== 'undefined' && 'AudioEncoder' in globalThis,
  }));

  useEffect(() => {
    setActiveTab(resolvePreferencesTab(initialTab));
  }, [initialTab]);

  // Passive storage/hardware refresh only when Diagnostics or Storage tab is viewed
  useEffect(() => {
    if (activeTab === 'storage' || activeTab === 'diagnostics') {
      onRefreshDiagnostics?.();
    }
    if (activeTab !== 'diagnostics') return;
    let cancelled = false;
    void (async () => {
      let gpuOk = false;
      try {
        const nav = navigator as unknown as {
          gpu?: { requestAdapter: () => Promise<unknown | null> };
        };
        if (nav?.gpu) {
          const adapter = await nav.gpu.requestAdapter();
          gpuOk = Boolean(adapter);
        }
      } catch {
        gpuOk = false;
      }
      if (!cancelled) {
        setHwProbe({
          checked: true,
          webGpuAvailable: gpuOk,
          wasmAvailable: typeof WebAssembly !== 'undefined',
          workerAvailable: typeof Worker !== 'undefined',
          webCodecsAvailable:
            typeof globalThis !== 'undefined' && 'AudioEncoder' in globalThis,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTab, onRefreshDiagnostics]);

  const navGroups: NavGroup[] = [
    {
      title: t('pref.group.engines'),
      items: [
        {
          id: 'engines',
          label: t('pref.tab.engines.label'),
          subtitle: t('pref.tab.engines.sub'),
          icon: <Zap size={15} />,
        },
        {
          id: 'local_backend',
          label: t('pref.tab.local_backend.label'),
          subtitle: t('pref.tab.local_backend.sub'),
          icon: <Server size={15} />,
        },
        {
          id: 'models',
          label: t('pref.tab.models.label'),
          subtitle: t('pref.tab.models.sub'),
          icon: <Database size={15} />,
        },
      ],
    },
    {
      title: t('pref.group.system'),
      items: [
        {
          id: 'audio',
          label: t('pref.tab.audio.label'),
          subtitle: t('pref.tab.audio.sub'),
          icon: <Volume2 size={15} />,
        },
        {
          id: 'performance',
          label: t('pref.tab.performance.label'),
          subtitle: t('pref.tab.performance.sub'),
          icon: <Sliders size={15} />,
        },
        {
          id: 'storage',
          label: t('pref.tab.storage.label'),
          subtitle: t('pref.tab.storage.sub'),
          icon: <HardDrive size={15} />,
        },
        {
          id: 'diagnostics',
          label: t('pref.tab.diagnostics.label'),
          subtitle: t('pref.tab.diagnostics.sub'),
          icon: <Activity size={15} />,
        },
      ],
    },
    {
      title: t('pref.group.custom'),
      items: [
        {
          id: 'shortcuts',
          label: t('pref.tab.shortcuts.label'),
          subtitle: t('pref.tab.shortcuts.sub'),
          icon: <Keyboard size={15} />,
        },
        {
          id: 'appearance',
          label: t('pref.tab.appearance.label'),
          subtitle: t('pref.tab.appearance.sub'),
          icon: <Palette size={15} />,
        },
      ],
    },
  ];
  const flatNavItems = navGroups.flatMap((g) => g.items);
  const currentNavItem =
    flatNavItems.find((i) => i.id === activeTab) ?? flatNavItems[0];

  const effectiveScriptFontSize = scriptFontSize ?? preferences.scriptFontSize;

  const usagePercent =
    storageDiagnostics?.estimateSupported &&
    storageDiagnostics.quotaBytes &&
    storageDiagnostics.quotaBytes > 0 &&
    typeof storageDiagnostics.usageBytes === 'number'
      ? Math.min(
          100,
          Math.max(
            0.5,
            (storageDiagnostics.usageBytes / storageDiagnostics.quotaBytes) *
              100,
          ),
        )
      : 0;

  return (
    <MenuOverlay
      tone="neutral"
      zIndex={46}
      layout="fill"
      backdropClassName="bg-black/80"
    >
      <div className="min-h-full w-full flex flex-col items-center justify-center p-2 sm:p-4">
        <div
          className="vf-enter-popover w-full max-w-5xl h-[min(680px,calc(100dvh-32px))] max-h-[calc(100dvh-16px)] flex flex-col border overflow-hidden rounded-[8px]"
          style={{
            backgroundColor: 'var(--vf-bg-secondary)',
            borderColor: 'var(--vf-border-subtle)',
            color: 'var(--vf-text-primary)',
            boxShadow: 'var(--vf-shadow-popover)',
          }}
        >
          {/* MODAL HEADER */}
          <div
            className="flex items-center justify-between gap-2 px-5 py-3 [@media(max-height:450px)]:py-2 shrink-0 border-b"
            style={{
              backgroundColor: 'var(--vf-bg-secondary)',
              borderColor: 'var(--vf-border-subtle)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <h2
                className="text-[18px] sm:text-[20px] font-semibold leading-tight truncate"
                style={{ color: 'var(--vf-text-primary)' }}
              >
                {t('pref.title')}
              </h2>
              <span
                className="hidden sm:inline text-[12.5px] truncate"
                style={{ color: 'var(--vf-text-secondary)' }}
              >
                · {currentNavItem.label}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                gameAudio.playCrispClick();
                onClose();
              }}
              aria-label={t('pref.closeAria')}
              className="w-8 h-8 rounded-[6px] flex items-center justify-center shrink-0 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {/* MOBILE / COMPACT HORIZONTAL CATEGORY BAR (< md) */}
          <nav
            aria-label={t('pref.title')}
            className="flex md:hidden items-center gap-1 px-3 py-2 border-b overflow-x-auto touch-auto shrink-0"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              borderColor: 'var(--vf-border-subtle)',
            }}
          >
            {flatNavItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setActiveTab(item.id);
                    gameAudio.playCrispClick();
                  }}
                  className="h-8 px-2.5 rounded-[5px] text-[12px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? 'var(--vf-accent-soft)'
                      : 'transparent',
                    color: active
                      ? 'var(--vf-accent)'
                      : 'var(--vf-text-secondary)',
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* MAIN BODY: LEFT SIDEBAR (md+) + SCROLLABLE OPEN MATTE CONTENT */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* LEFT SIDEBAR NAVIGATION */}
            <aside
              aria-label={t('pref.title')}
              className="hidden md:flex flex-col w-[224px] shrink-0 border-r overflow-y-auto touch-auto p-3 gap-5"
              style={{
                backgroundColor: 'var(--vf-bg-primary)',
                borderColor: 'var(--vf-border-subtle)',
              }}
            >
              {navGroups.map((group) => (
                <div key={group.title} className="flex flex-col gap-1">
                  <div
                    className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--vf-text-tertiary)' }}
                  >
                    {group.title}
                  </div>
                  {group.items.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={active ? 'page' : undefined}
                        onClick={() => {
                          setActiveTab(item.id);
                          gameAudio.playCrispClick();
                        }}
                        className="w-full h-9 px-2.5 rounded-[6px] text-[13px] font-medium flex items-center gap-2.5 text-left transition-colors cursor-pointer hover:bg-[var(--vf-bg-secondary)]"
                        style={{
                          backgroundColor: active
                            ? 'var(--vf-accent-soft)'
                            : 'transparent',
                          color: active
                            ? 'var(--vf-accent)'
                            : 'var(--vf-text-secondary)',
                        }}
                      >
                        <span className="shrink-0 opacity-90">{item.icon}</span>
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}

              {/* Subtle Brand & Repository Footer */}
              <div
                className="mt-auto pt-3 border-t flex flex-col gap-1.5 px-1"
                style={{ borderColor: 'var(--vf-border-subtle)' }}
              >
                <div className="flex items-baseline gap-1 leading-none">
                  <span
                    className="text-[12.5px] font-bold tracking-tight"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    timbre<span style={{ color: 'var(--vf-accent)' }}>.</span>
                  </span>
                  <span
                    className="text-[10px] font-medium uppercase tracking-[0.1em]"
                    style={{ color: 'var(--vf-text-secondary)' }}
                  >
                    {t('brand.suffix')} · {t('brand.developer')}
                  </span>
                </div>
                <a
                  href={t('brand.repoUrl')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] transition-colors"
                >
                  <IconGitHub size={13} />
                  <span>{t('brand.repoName')}</span>
                </a>
              </div>
            </aside>

            {/* SCROLLABLE CONTENT AREA */}
            <div className="flex-1 min-w-0 min-h-0 overflow-y-auto touch-auto p-4 sm:p-6 [@media(max-height:450px)]:p-3">
              {/* Calm section title & subtitle */}
              <div className="mb-5 pb-3 border-b" style={{ borderColor: 'var(--vf-border-subtle)' }}>
                <h3
                  className="text-[16px] font-semibold"
                  style={{ color: 'var(--vf-text-primary)' }}
                >
                  {currentNavItem.label}
                </h3>
                <p
                  className="text-[12.5px] mt-0.5"
                  style={{ color: 'var(--vf-text-secondary)' }}
                >
                  {currentNavItem.subtitle}
                </p>
              </div>

              {/* 1. MOTORES TTS */}
              {activeTab === 'engines' && (
                <TtsEngineManagerPanel
                  hideGlobalExecution
                  providers={providers}
                  providerSnapshots={providerSnapshots}
                  activeProviderId={activeProviderId}
                  preferences={preferences}
                  onUpdateGlobalExecutionPrefs={onUpdateGlobalExecutionPrefs}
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
                  onOpenLocalBackend={() => {
                    setActiveTab('local_backend');
                    gameAudio.playCrispClick();
                  }}
                  onOpenModels={() => {
                    setActiveTab('models');
                    gameAudio.playCrispClick();
                  }}
                  onOpenDiagnostics={() => {
                    setActiveTab('diagnostics');
                    gameAudio.playCrispClick();
                  }}
                  onTriggerImportLocalSamples={() => {
                    onClose();
                    onTriggerImportLocalSamples();
                  }}
                />
              )}

              {/* 2. BACKEND LOCAL */}
              {activeTab === 'local_backend' && (
                <LocalBackendConfigPanel
                  providers={providers}
                  providerSnapshots={providerSnapshots}
                  onCheckAvailability={onCheckAvailability}
                  onUpdateProviderConfig={onUpdateProviderConfig}
                  onConnectProvider={onConnectProvider}
                  onDisconnectProvider={onDisconnectProvider}
                />
              )}

              {/* 3. MODELOS NEURONALES */}
              {activeTab === 'models' && (
                <NeuralModelsCatalogPanel
                  providers={providers}
                  providerSnapshots={providerSnapshots}
                  onRefreshCatalog={onRefreshCatalog}
                  onDownloadModel={onDownloadModel}
                  onLoadModel={onLoadModel}
                  onUnloadModel={onUnloadModel}
                  onDeleteModel={onDeleteModel}
                />
              )}

              {/* 4. CONFIGURACIÓN DE AUDIO */}
              {activeTab === 'audio' && (
                <div className="flex flex-col gap-5 max-w-2xl">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.audio.activeCtx')}
                      </span>
                      <div
                        className="h-9 px-3 rounded-[6px] border flex items-center justify-between text-[12.5px] font-mono"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      >
                        <span>
                          {audioDiagnostics && audioDiagnostics.sampleRate > 0
                            ? `${formatNumber(audioDiagnostics.sampleRate / 1000, { maximumFractionDigits: 1 })} kHz`
                            : t('common.standby')}
                        </span>
                        <span style={{ color: 'var(--vf-text-tertiary)' }}>
                          {audioDiagnostics?.contextState === 'running'
                            ? tr('activo', 'running', '运行中', '稼働中', '실행 중', 'активен')
                            : audioDiagnostics?.contextState === 'closed'
                              ? tr('cerrado', 'closed', '已关闭', '終了済み', '종료됨', 'закрыт')
                              : t('common.standby').toLowerCase()}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="vf-pref-exp-sr" className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.audio.exportSr')}
                      </label>
                      <select
                        id="vf-pref-exp-sr"
                        value={preferences.exportSampleRate}
                        onChange={(e) => {
                          const sr = Number(e.target.value) as StudioPreferences['exportSampleRate'];
                          onUpdateStudioPrefs?.({ exportSampleRate: sr });
                          gameAudio.playCrispClick();
                        }}
                        className="h-9 rounded-[6px] border px-3 text-[13px] focus:outline-none"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      >
                        <option value={24000}>
                          {tr('24 kHz (Voz compacta)', '24 kHz (Compact voice)', '24 kHz（紧凑人声）', '24 kHz（軽量・音声向け）', '24 kHz (경량 음성)', '24 kHz (Компактная речь)')}
                        </option>
                        <option value={44100}>
                          {tr('44,1 kHz (Estándar música / juegos)', '44.1 kHz (Music / games standard)', '44.1 kHz（音乐/游戏标准）', '44.1 kHz（音楽・ゲーム標準）', '44.1 kHz (음악 / 게임 표준)', '44,1 kHz (Стандарт для музыки / игр)')}
                        </option>
                        <option value={48000}>
                          {tr('48 kHz (Producción audiovisual)', '48 kHz (Broadcast / video)', '48 kHz（影视/广播标准）', '48 kHz（映像・配信向け）', '48 kHz (영상 / 방송 표준)', '48 kHz (Видео и трансляции)')}
                        </option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="vf-pref-exp-bd" className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.audio.exportBd')}
                      </label>
                      <select
                        id="vf-pref-exp-bd"
                        value={preferences.exportBitDepth}
                        onChange={(e) => {
                          const bd = Number(e.target.value) as 16 | 24 | 32;
                          onUpdateStudioPrefs?.({ exportBitDepth: bd });
                          gameAudio.playCrispClick();
                        }}
                        className="h-9 rounded-[6px] border px-3 text-[13px] focus:outline-none"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      >
                        <option value={16}>
                          {tr('16-bit PCM (Máxima compatibilidad)', '16-bit PCM (Best compatibility)', '16-bit PCM（最佳兼容性）', '16-bit PCM（高い互換性）', '16-bit PCM (최고 호환성)', '16-bit PCM (Макс. совместимость)')}
                        </option>
                        <option value={24}>
                          {tr('24-bit PCM (Estudio)', '24-bit PCM (Studio)', '24-bit PCM（工作室）', '24-bit PCM（スタジオ品質）', '24-bit PCM (스튜디오)', '24-bit PCM (Студия)')}
                        </option>
                        <option value={32}>
                          {tr('32-bit Float (Masterización)', '32-bit Float (Mastering)', '32-bit Float（母带级）', '32-bit Float（マスタリング）', '32-bit Float (마스터링)', '32-bit Float (Мастеринг)')}
                        </option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="vf-pref-exp-ch" className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.audio.exportCh')}
                      </label>
                      <select
                        id="vf-pref-exp-ch"
                        value={preferences.exportChannels}
                        onChange={(e) => {
                          onUpdateStudioPrefs?.({
                            exportChannels: e.target.value === 'stereo' ? 'stereo' : 'mono',
                          });
                          gameAudio.playCrispClick();
                        }}
                        className="h-9 rounded-[6px] border px-3 text-[13px] focus:outline-none"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      >
                        <option value="mono">
                          {tr('Mono (Ideal para diálogos)', 'Mono (Best for dialogue)', '单声道（适合对白）', 'モノラル（セリフ向け）', '모노 (대사 권장)', 'Моно (Для диалогов)')}
                        </option>
                        <option value="stereo">{t('common.stereo')}</option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="vf-pref-lufs" className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.audio.lufs')}
                      </label>
                      <input
                        id="vf-pref-lufs"
                        type="number"
                        min={-24}
                        max={-8}
                        step={1}
                        value={preferences.defaultLoudnessTargetLufs}
                        onChange={(e) =>
                          onUpdateStudioPrefs?.({
                            defaultLoudnessTargetLufs: Number(e.target.value) || -16,
                          })
                        }
                        className="h-9 rounded-[6px] border px-3 text-[13px] font-mono focus:outline-none"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      />
                      <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.audio.lufsHint')}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="vf-pref-fade" className="text-[12px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.audio.fade')}
                      </label>
                      <input
                        id="vf-pref-fade"
                        type="number"
                        min={0}
                        max={2000}
                        step={5}
                        value={preferences.defaultFadeMs}
                        onChange={(e) =>
                          onUpdateStudioPrefs?.({
                            defaultFadeMs: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="h-9 rounded-[6px] border px-3 text-[13px] font-mono focus:outline-none"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--vf-border-subtle)' }}>
                    <span className="text-[12px]" style={{ color: 'var(--vf-text-secondary)' }}>
                      {t('pref.audio.autoSavedNote')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateStudioPrefs?.({
                          exportSampleRate: DEFAULT_STUDIO_PREFERENCES.exportSampleRate,
                          exportBitDepth: DEFAULT_STUDIO_PREFERENCES.exportBitDepth,
                          exportChannels: DEFAULT_STUDIO_PREFERENCES.exportChannels,
                          defaultLoudnessTargetLufs: DEFAULT_STUDIO_PREFERENCES.defaultLoudnessTargetLufs,
                          defaultFadeMs: DEFAULT_STUDIO_PREFERENCES.defaultFadeMs,
                        });
                        gameAudio.playConfirmSelect();
                        onNotify?.(t('pref.audio.restoredToast'), 'ok');
                      }}
                      className="h-8 px-3 rounded-[6px] border text-[12px] font-medium flex items-center gap-1.5 cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
                      style={{
                        backgroundColor: 'var(--vf-bg-primary)',
                        borderColor: 'var(--vf-border-subtle)',
                        color: 'var(--vf-text-secondary)',
                      }}
                    >
                      <RotateCw size={12} />
                      <span>{t('pref.audio.restoreDefaults')}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 5. RENDIMIENTO */}
              {activeTab === 'performance' && (
                <div className="flex flex-col gap-5 max-w-2xl">
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="vf-gen-accel"
                        className="text-[12.5px] font-medium"
                        style={{ color: 'var(--vf-text-secondary)' }}
                      >
                        {t('pref.perf.accel')}
                      </label>
                      <select
                        id="vf-gen-accel"
                        value={preferences.executionAcceleration}
                        onChange={(e) => {
                          const nextVal: ExecutionAccelerationPreference =
                            e.target.value === 'wasm' ? 'wasm' : 'auto';
                          onUpdateGlobalExecutionPrefs({
                            executionAcceleration: nextVal,
                          });
                          gameAudio.playCrispClick();
                        }}
                        className="w-full h-9 rounded-[6px] border px-3 text-[13px] focus:outline-none"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      >
                        <option value="auto">{t('pref.perf.accelAuto')}</option>
                        <option value="wasm">{t('pref.perf.accelWasm')}</option>
                      </select>
                      <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.perf.accelHint')}
                      </span>
                    </div>

                    <label
                      htmlFor="vf-gen-worker"
                      className="flex items-center justify-between gap-3 rounded-[6px] border px-3.5 py-2.5 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--vf-bg-primary)',
                        borderColor: preferences.preferWebWorker
                          ? THEME.accentMuted
                          : 'var(--vf-border-subtle)',
                      }}
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[13px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                          {t('pref.perf.worker')}
                        </span>
                        <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                          {t('pref.perf.workerDesc')}
                        </span>
                      </div>
                      <input
                        id="vf-gen-worker"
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

                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="vf-perf-wave-quality"
                        className="text-[12.5px] font-medium"
                        style={{ color: 'var(--vf-text-secondary)' }}
                      >
                        {t('pref.perf.waveQuality')}
                      </label>
                      <select
                        id="vf-perf-wave-quality"
                        value={preferences.waveformQuality}
                        onChange={(e) => {
                          onUpdateStudioPrefs?.({
                            waveformQuality:
                              e.target.value === 'standard' ? 'standard' : 'high',
                          });
                          gameAudio.playCrispClick();
                        }}
                        className="w-full h-9 rounded-[6px] border px-3 text-[13px] focus:outline-none"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-primary)',
                        }}
                      >
                        <option value="high">{t('pref.perf.waveHigh')}</option>
                        <option value="standard">{t('pref.perf.waveStd')}</option>
                      </select>
                    </div>

                    <label
                      htmlFor="vf-perf-reduce-anim"
                      className="flex items-center justify-between gap-3 rounded-[6px] border px-3.5 py-2.5 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--vf-bg-primary)',
                        borderColor: 'var(--vf-border-subtle)',
                      }}
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[13px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                          {t('pref.perf.reduceAnim')}
                        </span>
                        <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                          {t('pref.perf.reduceAnimDesc')}
                        </span>
                      </div>
                      <input
                        id="vf-perf-reduce-anim"
                        type="checkbox"
                        checked={preferences.reduceAnimations}
                        onChange={(e) => {
                          onUpdateStudioPrefs?.({ reduceAnimations: e.target.checked });
                          gameAudio.playCrispClick();
                        }}
                        className="w-4 h-4 shrink-0 cursor-pointer"
                        style={{ accentColor: THEME.accentPrimary }}
                      />
                    </label>
                  </div>

                  {onPruneUnusedAudioMemory && (
                    <div
                      className="pt-4 border-t flex flex-wrap items-center justify-between gap-3"
                      style={{ borderColor: 'var(--vf-border-subtle)' }}
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[13px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                          {t('pref.perf.tempMemory')}
                        </span>
                        <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                          {audioDiagnostics
                            ? `${audioDiagnostics.memory.assetCount} ${tr('recurso(s)', 'asset(s)', '个素材', '件の素材', '개 리소스', 'ресурс(ов)')} · ${formatBytesMb(audioDiagnostics.memory.totalPcmBytes, locale)}`
                            : tr('Sin datos en memoria', 'No data in memory', '内存中无数据', 'メモリ内データなし', '메모리 데이터 없음', 'Нет данных в памяти')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={onPruneUnusedAudioMemory}
                        className="h-8 px-3 rounded-[6px] border text-[12px] font-medium cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: THEME.accentMuted,
                          color: THEME.accentLight,
                        }}
                      >
                        {t('pref.perf.pruneMemory')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 6. ALMACENAMIENTO */}
              {activeTab === 'storage' && (
                <div className="flex flex-col gap-5 max-w-2xl">
                  <div
                    className="rounded-[6px] border p-4 flex flex-col gap-3"
                    style={{
                      backgroundColor: 'var(--vf-bg-primary)',
                      borderColor: 'var(--vf-border-subtle)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                        {t('pref.storage.quotaTitle')}
                      </span>
                      {onRefreshDiagnostics && (
                        <button
                          type="button"
                          onClick={() => {
                            onRefreshDiagnostics();
                            gameAudio.playCrispClick();
                          }}
                          className="h-7 px-2.5 rounded border text-[11.5px] font-medium cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
                          style={{
                            backgroundColor: 'var(--vf-bg-secondary)',
                            borderColor: 'var(--vf-border-subtle)',
                            color: 'var(--vf-text-secondary)',
                          }}
                        >
                          {t('pref.storage.refresh')}
                        </button>
                      )}
                    </div>

                    {storageDiagnostics ? (
                      <>
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between text-[12px] font-mono">
                            <span style={{ color: 'var(--vf-text-primary)' }}>
                              {storageDiagnostics.estimateSupported
                                ? `${formatBytesAuto(storageDiagnostics.usageBytes, locale)} ${tr('usados', 'used', '已使用', '使用中', '사용 중', 'занято')}`
                                : tr('Cuota no reportada por el navegador', 'Quota not reported by browser', '浏览器未报告存储配额', 'ブラウザから容量情報が返されていません', '브라우저에서 용량 정보를 제공하지 않습니다', 'Браузер не сообщает квоту')}
                            </span>
                            <span style={{ color: 'var(--vf-text-tertiary)' }}>
                              {storageDiagnostics.estimateSupported
                                ? `${tr('de', 'of', '/', '/', '/', 'из')} ${formatBytesAuto(storageDiagnostics.quotaBytes, locale)}`
                                : '—'}
                            </span>
                          </div>
                          <div
                            className="w-full h-2 rounded-full overflow-hidden"
                            style={{ backgroundColor: 'var(--vf-bg-secondary)' }}
                          >
                            <div
                              className="h-full"
                              style={{
                                width: `${usagePercent}%`,
                                backgroundColor: THEME.accentPrimary,
                              }}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[12px] font-mono pt-1">
                          <div className="rounded p-2.5 border" style={{ backgroundColor: 'var(--vf-bg-secondary)', borderColor: 'var(--vf-border-subtle)' }}>
                            <div className="text-[10px] uppercase font-sans" style={{ color: 'var(--vf-text-tertiary)' }}>
                              {t('pref.storage.projects')}
                            </div>
                            <div className="text-[14px] font-semibold mt-0.5">
                              {storageDiagnostics.projectsCount}
                            </div>
                          </div>
                          <div className="rounded p-2.5 border" style={{ backgroundColor: 'var(--vf-bg-secondary)', borderColor: 'var(--vf-border-subtle)' }}>
                            <div className="text-[10px] uppercase font-sans" style={{ color: 'var(--vf-text-tertiary)' }}>
                              {t('pref.storage.binaryAudios')}
                            </div>
                            <div className="text-[14px] font-semibold mt-0.5">
                              {storageDiagnostics.audioBlobsCount}{' '}
                              <span className="text-[11px] font-normal" style={{ color: 'var(--vf-text-secondary)' }}>
                                ({formatBytesAuto(storageDiagnostics.audioBlobsBytes, locale)})
                              </span>
                            </div>
                          </div>
                          <div className="rounded p-2.5 border" style={{ backgroundColor: 'var(--vf-bg-secondary)', borderColor: 'var(--vf-border-subtle)' }}>
                            <div className="text-[10px] uppercase font-sans" style={{ color: 'var(--vf-text-tertiary)' }}>
                              {t('pref.storage.orphanAudios')}
                            </div>
                            <div
                              className="text-[14px] font-semibold mt-0.5"
                              style={{
                                color:
                                  storageDiagnostics.orphanAudioBlobsCount > 0
                                    ? THEME.warningAmber
                                    : THEME.accentLight,
                              }}
                            >
                              {storageDiagnostics.orphanAudioBlobsCount}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-[11.5px] font-mono pt-1" style={{ color: 'var(--vf-text-secondary)' }}>
                          <span>
                            IndexedDB: {storageDiagnostics.indexedDbAvailable ? t('modal.diagnostics.available') : t('modal.diagnostics.unavailable')}
                          </span>
                          <span>
                            OPFS: {storageDiagnostics.opfsAvailable ? t('modal.diagnostics.available') : t('modal.diagnostics.notExposed')}
                          </span>
                          <span>
                            localStorage audio: {formatBytesAuto(storageDiagnostics.localStorageAudioBytes, locale)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="text-[12px]" style={{ color: 'var(--vf-text-tertiary)' }}>
                        {tr('Recopilando métricas de almacenamiento…', 'Collecting storage metrics…', '正在收集存储指标…', 'ストレージ情報を収集中…', '저장소 정보를 수집하는 중…', 'Сбор данных о хранилище…')}
                      </div>
                    )}
                  </div>

                  {/* Cleanup & Projects Shortcut */}
                  <div className="flex flex-wrap items-center gap-2">
                    {onCollectOrphanAudio && (
                      <button
                        type="button"
                        disabled={isCleaningStorage}
                        onClick={() => {
                          setIsCleaningStorage(true);
                          void onCollectOrphanAudio().finally(() =>
                            setIsCleaningStorage(false),
                          );
                        }}
                        className="h-9 px-3.5 rounded-[6px] border text-[12.5px] font-medium disabled:opacity-45 cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-strong)',
                          color: 'var(--vf-text-primary)',
                        }}
                      >
                        {t('pref.storage.cleanOrphans')}
                      </button>
                    )}

                    {onClearOldAutosaves && (
                      <button
                        type="button"
                        disabled={isCleaningStorage}
                        onClick={() => {
                          setIsCleaningStorage(true);
                          void onClearOldAutosaves().finally(() =>
                            setIsCleaningStorage(false),
                          );
                        }}
                        className="h-9 px-3.5 rounded-[6px] border text-[12.5px] font-medium disabled:opacity-45 cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-secondary)',
                        }}
                      >
                        {t('pref.storage.cleanAutosaves')}
                      </button>
                    )}

                    {onOpenProjectsManager && (
                      <button
                        type="button"
                        onClick={() => {
                          gameAudio.playCrispClick();
                          onClose();
                          onOpenProjectsManager();
                        }}
                        className="h-9 px-3.5 rounded-[6px] text-[12.5px] font-medium cursor-pointer hover:opacity-90"
                        style={{
                          backgroundColor: 'var(--vf-accent-soft)',
                          color: 'var(--vf-accent)',
                        }}
                      >
                        {t('pref.storage.goProjects')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 7. DIAGNÓSTICO */}
              {activeTab === 'diagnostics' && (
                <div className="flex flex-col gap-3">
                  {/* AudioCore */}
                  <section
                    aria-label={t('pref.diag.coreTitle')}
                    className="rounded-[6px] border p-3.5 flex flex-col gap-2.5"
                    style={{
                      backgroundColor: 'var(--vf-bg-primary)',
                      borderColor: 'var(--vf-border-subtle)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Activity size={15} style={{ color: THEME.accentLight }} />
                        <h4 className="text-[13.5px] font-semibold">
                          {t('pref.diag.coreTitle')}
                        </h4>
                      </div>
                      {audioDiagnostics && (
                        <span
                          className="text-[10.5px] font-mono px-2 py-0.5 rounded border"
                          style={{
                            backgroundColor:
                              audioDiagnostics.workletState === 'active'
                                ? THEME.accentTint
                                : audioDiagnostics.workletState === 'fallback'
                                  ? 'rgba(201, 162, 91, 0.14)'
                                  : 'var(--vf-bg-secondary)',
                            borderColor:
                              audioDiagnostics.workletState === 'active'
                                ? THEME.accentPrimary
                                : audioDiagnostics.workletState === 'fallback'
                                  ? THEME.warningAmber
                                  : 'var(--vf-border-subtle)',
                            color:
                              audioDiagnostics.workletState === 'active'
                                ? THEME.accentLight
                                : audioDiagnostics.workletState === 'fallback'
                                  ? THEME.warningAmber
                                  : 'var(--vf-text-tertiary)',
                          }}
                        >
                          {audioDiagnostics.workletState === 'active'
                            ? tr('AudioWorklet activo', 'AudioWorklet active', 'AudioWorklet 已启用', 'AudioWorklet 有効', 'AudioWorklet 활성', 'AudioWorklet активен')
                            : audioDiagnostics.workletState === 'fallback'
                              ? t('modal.diagnostics.workletFallback')
                              : t('common.standby')}
                        </span>
                      )}
                    </div>

                    {audioDiagnostics ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono">
                          <div className="rounded border p-2.5 flex flex-col gap-0.5" style={{ backgroundColor: 'var(--vf-bg-secondary)', borderColor: 'var(--vf-border-subtle)' }}>
                            <span className="text-[10px] uppercase" style={{ color: 'var(--vf-text-tertiary)' }}>
                              {tr('AudioContext compartido', 'Shared AudioContext', '共享 AudioContext', '共有 AudioContext', '공유 AudioContext', 'Общий AudioContext')}
                            </span>
                            <span>
                              {audioDiagnostics.sampleRate > 0
                                ? `${formatNumber(audioDiagnostics.sampleRate / 1000, { maximumFractionDigits: 1 })} kHz`
                                : tr('Sin inicializar', 'Uninitialized', '未初始化', '未初期化', '초기화되지 않음', 'Не инициализирован')}
                            </span>
                            <span className="text-[10px]" style={{ color: 'var(--vf-text-secondary)' }}>
                              {tr('Estado', 'State', '状态', '状態', '상태', 'Состояние')}: {audioDiagnostics.contextState}
                            </span>
                          </div>

                          <div className="rounded border p-2.5 flex flex-col gap-0.5" style={{ backgroundColor: 'var(--vf-bg-secondary)', borderColor: 'var(--vf-border-subtle)' }}>
                            <span className="text-[10px] uppercase" style={{ color: 'var(--vf-text-tertiary)' }}>
                              {tr('Búferes PCM en memoria', 'PCM buffers in memory', '内存中的 PCM 缓冲', 'メモリ内 PCM バッファ', '메모리 내 PCM 버퍼', 'Буферы PCM в памяти')}
                            </span>
                            <span>
                              {formatBytesMb(audioDiagnostics.memory.totalPcmBytes, locale)}
                            </span>
                            <span className="text-[10px]" style={{ color: 'var(--vf-text-secondary)' }}>
                              {audioDiagnostics.memory.assetCount} {tr('recurso(s) PCM', 'PCM asset(s)', '个 PCM 素材', '件の PCM 素材', '개 PCM 리소스', 'ресурс(ов) PCM')}
                            </span>
                          </div>

                          <div className="rounded border p-2.5 flex flex-col gap-0.5" style={{ backgroundColor: 'var(--vf-bg-secondary)', borderColor: 'var(--vf-border-subtle)' }}>
                            <span className="text-[10px] uppercase" style={{ color: 'var(--vf-text-tertiary)' }}>
                              {tr('Procesamiento DSP', 'DSP Processing', 'DSP 处理', 'DSP 処理', 'DSP 처리', 'Обработка DSP')}
                            </span>
                            <span style={{ color: THEME.accentLight }}>
                              {tr('No destructivo', 'Non-destructive', '非破坏性', '非破壊', '비파괴', 'Недеструктивная')}
                            </span>
                            <span className="text-[10px] truncate" style={{ color: 'var(--vf-text-secondary)' }} title={audioDiagnostics.workletDetail}>
                              {audioDiagnostics.workletDetail}
                            </span>
                          </div>
                        </div>

                        {onPruneUnusedAudioMemory && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                              {tr(
                                'Libera de memoria los búferes PCM que ya no referencia ningún bloque ni pista.',
                                'Releases PCM buffers that are no longer referenced by any block or track.',
                                '释放不再被任何段落或轨道引用的 PCM 内存缓冲。',
                                'ブロックやトラックから参照されていない PCM バッファをメモリから解放します。',
                                '어느 블록이나 트랙에서도 참조하지 않는 PCM 버퍼를 메모리에서 해제합니다.',
                                'Освобождает из памяти буферы PCM, на которые больше не ссылается ни один блок или дорожка.',
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={onPruneUnusedAudioMemory}
                              className="h-8 px-3 rounded border text-[11.5px] font-medium shrink-0 hover:opacity-90 cursor-pointer"
                              style={{
                                backgroundColor: 'var(--vf-bg-secondary)',
                                borderColor: THEME.accentMuted,
                                color: THEME.accentLight,
                              }}
                            >
                              {t('pref.perf.pruneMemory')}
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-xs" style={{ color: 'var(--vf-text-tertiary)' }}>
                        {tr('Información del núcleo de audio no disponible.', 'Audio core info unavailable.')}
                      </div>
                    )}
                  </section>

                  {/* Browser Capabilities */}
                  <section
                    aria-label={t('pref.diag.browserTitle')}
                    className="rounded-[6px] border p-3.5 flex flex-col gap-2"
                    style={{
                      backgroundColor: 'var(--vf-bg-primary)',
                      borderColor: 'var(--vf-border-subtle)',
                    }}
                  >
                    <h4 className="text-[13.5px] font-semibold">
                      {t('pref.diag.browserTitle')}
                    </h4>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
                      <span
                        className="px-2 py-0.5 rounded border"
                        style={{
                          backgroundColor: hwProbe.webGpuAvailable ? THEME.accentTint : 'var(--vf-bg-secondary)',
                          borderColor: hwProbe.webGpuAvailable ? THEME.accentPrimary : 'var(--vf-border-subtle)',
                          color: hwProbe.webGpuAvailable ? THEME.accentLight : 'var(--vf-text-tertiary)',
                        }}
                      >
                        WebGPU: {!hwProbe.checked ? tr('Comprobando…', 'Checking…', '检测中…', '確認中…', '확인 중…', 'Проверка…') : hwProbe.webGpuAvailable ? t('modal.diagnostics.available') : t('modal.diagnostics.unavailable')}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded border"
                        style={{
                          backgroundColor: hwProbe.wasmAvailable ? THEME.accentTint : 'rgba(196, 102, 102, 0.14)',
                          borderColor: hwProbe.wasmAvailable ? THEME.accentMuted : THEME.dangerRed,
                          color: hwProbe.wasmAvailable ? THEME.accentLight : THEME.dangerRed,
                        }}
                      >
                        WASM: {hwProbe.wasmAvailable ? t('modal.diagnostics.available') : t('common.no')}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded border"
                        style={{
                          backgroundColor: hwProbe.workerAvailable ? THEME.accentTint : 'var(--vf-bg-secondary)',
                          borderColor: hwProbe.workerAvailable ? THEME.accentMuted : 'var(--vf-border-subtle)',
                          color: hwProbe.workerAvailable ? THEME.accentLight : 'var(--vf-text-tertiary)',
                        }}
                      >
                        Web Workers: {hwProbe.workerAvailable ? t('common.yes') : t('common.no')}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded border"
                        style={{
                          backgroundColor: hwProbe.webCodecsAvailable ? THEME.accentTint : 'var(--vf-bg-secondary)',
                          borderColor: hwProbe.webCodecsAvailable ? THEME.accentMuted : 'var(--vf-border-subtle)',
                          color: hwProbe.webCodecsAvailable ? THEME.accentLight : 'var(--vf-text-tertiary)',
                        }}
                      >
                        WebCodecs: {hwProbe.webCodecsAvailable ? t('common.yes') : t('common.no')}
                      </span>
                    </div>

                    {codecs && codecs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-mono">
                        {codecs.map((c) => (
                          <span
                            key={c.format}
                            title={c.reason}
                            className="px-2 py-0.5 rounded border"
                            style={{
                              backgroundColor: c.available ? 'var(--vf-bg-secondary)' : 'rgba(201, 162, 91, 0.08)',
                              borderColor: c.available ? 'var(--vf-border-subtle)' : 'rgba(201, 162, 91, 0.35)',
                              color: c.available ? 'var(--vf-text-primary)' : THEME.warningAmber,
                            }}
                          >
                            {c.label}: {c.available ? 'OK' : t('exp.unsupported')}
                          </span>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Registered Providers Technical Telemetry */}
                  <section
                    aria-label={t('pref.diag.providersTitle', { count: providers.length })}
                    className="rounded-[6px] border p-3.5 flex flex-col gap-2"
                    style={{
                      backgroundColor: 'var(--vf-bg-primary)',
                      borderColor: 'var(--vf-border-subtle)',
                    }}
                  >
                    <h4 className="text-[13.5px] font-semibold">
                      {t('pref.diag.providersTitle', { count: providers.length })}
                    </h4>
                    <div className="flex flex-col gap-1.5">
                      {providers.map((p) => {
                        const d = providerSnapshots[p.id] ?? p.getStatusDetail();
                        const isActive = activeProviderId === p.id;
                        return (
                          <div
                            key={p.id}
                            className="rounded border px-2.5 py-2 flex flex-col gap-1 text-[11px]"
                            style={{
                              backgroundColor: 'var(--vf-bg-secondary)',
                              borderColor: isActive ? THEME.accentPrimary : 'var(--vf-border-subtle)',
                            }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="font-semibold">{p.name}</span>
                                <span className="font-mono text-[10px]" style={{ color: 'var(--vf-text-tertiary)' }}>
                                  id: {p.id} · v{d.engineVersion || p.version}
                                </span>
                              </div>
                              <span
                                className="font-mono text-[10px]"
                                style={{
                                  color: d.engineState === 'available' ? THEME.accentLight : THEME.warningAmber,
                                }}
                              >
                                {t(`engine.${d.engineState}` as TranslationKey)} ({t(`lifecycle.${d.lifecycleState}` as TranslationKey)})
                              </span>
                            </div>
                            <div className="font-mono text-[10px] flex flex-wrap gap-x-3 gap-y-0.5" style={{ color: 'var(--vf-text-secondary)' }}>
                              <span>Backend: {d.backend || '—'}</span>
                              <span>PCM: {p.capabilities.outputsPcmBuffer ? t('common.yes') : t('common.no')}</span>
                              <span>DSP: {p.capabilities.supportsDspProcessing ? t('common.yes') : t('common.no')}</span>
                              <span>Worker: {d.runsOffMainThread ? t('common.yes') : tr('Hilo principal', 'Main thread', '主线程', 'メインスレッド', '메인 스레드', 'Основной поток')}</span>
                              <span>{tr('Voces', 'Voices', '声音', '音声数', '음성 수', 'Голосов')}: {p.getVoices().length}</span>
                            </div>
                            {d.diagnostics.length > 0 && (
                              <div className="font-mono text-[10px] leading-snug pt-0.5" style={{ color: 'var(--vf-text-tertiary)' }}>
                                {d.diagnostics[0]}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Technical Docs Reference */}
                  <section
                    className="rounded-[6px] border p-3 text-[11.5px] flex items-start gap-2.5"
                    style={{
                      backgroundColor: 'var(--vf-bg-primary)',
                      borderColor: 'var(--vf-border-subtle)',
                      color: 'var(--vf-text-secondary)',
                    }}
                  >
                    <Shield size={15} style={{ color: THEME.accentLight }} className="shrink-0 mt-0.5" />
                    <span className="font-mono text-[10.5px]">
                      {tr('Especificación', 'Spec')}: docs/TTS_PROVIDER_API.md · {tr('Registro de motores', 'Engine registration')}: docs/REGISTERING_TTS_PROVIDER.md
                    </span>
                  </section>
                </div>
              )}

              {/* 8. ATAJOS DE TECLADO */}
              {activeTab === 'shortcuts' && (
                <KeyboardShortcutsTab onNotify={onNotify} />
              )}

              {/* 9. APARIENCIA */}
              {activeTab === 'appearance' && (
                <div className="flex flex-col gap-5 max-w-2xl">
                  {/* Interface Language Selector (en default primary, es secondary, zh-CN third, ja fourth, ko fifth, ru sixth) */}
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-col gap-0.5">
                      <span
                        className="text-[12.5px] font-medium"
                        style={{ color: 'var(--vf-text-primary)' }}
                      >
                        {t('pref.appearance.languageLabel')}
                      </span>
                      <span
                        className="text-[11.5px]"
                        style={{ color: 'var(--vf-text-secondary)' }}
                      >
                        {t('pref.appearance.languageDesc')}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label={t('pref.appearance.languageLabel')}
                      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2"
                    >
                      {SUPPORTED_LOCALES.map((opt) => {
                        const active = locale === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setLocale(opt.id);
                              gameAudio.playCrispClick();
                              onNotify?.(t(opt.switchedKey), 'ok');
                            }}
                            className="h-9 px-2.5 rounded-[6px] border text-[13px] font-medium cursor-pointer transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
                            style={{
                              backgroundColor: active
                                ? 'var(--vf-accent-soft)'
                                : 'var(--vf-bg-primary)',
                              borderColor: active
                                ? THEME.accentPrimary
                                : 'var(--vf-border-subtle)',
                              color: active
                                ? THEME.accentLight
                                : 'var(--vf-text-secondary)',
                            }}
                          >
                            <span>{t(opt.prefOptionKey)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <span className="text-[12.5px] font-medium" style={{ color: 'var(--vf-text-secondary)' }}>
                      {t('pref.appearance.fontSize')}
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'sm', label: t('pref.appearance.fontCompact') },
                          { id: 'base', label: t('pref.appearance.fontComfort') },
                        ] as const
                      ).map((opt) => {
                        const active = effectiveScriptFontSize === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              onChangeScriptFontSize?.(opt.id);
                              onUpdateStudioPrefs?.({ scriptFontSize: opt.id });
                              gameAudio.playCrispClick();
                            }}
                            className="h-9 rounded-[6px] border text-[13px] font-medium cursor-pointer transition-colors"
                            style={{
                              backgroundColor: active
                                ? 'var(--vf-accent-soft)'
                                : 'var(--vf-bg-primary)',
                              borderColor: active
                                ? THEME.accentPrimary
                                : 'var(--vf-border-subtle)',
                              color: active
                                ? THEME.accentLight
                                : 'var(--vf-text-secondary)',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label
                    htmlFor="vf-app-reduce-anim"
                    className="flex items-center justify-between gap-3 rounded-[6px] border px-3.5 py-2.5 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--vf-bg-primary)',
                      borderColor: 'var(--vf-border-subtle)',
                    }}
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                        {t('pref.appearance.reduceAnim')}
                      </span>
                      <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                        {t('pref.appearance.reduceAnimDesc')}
                      </span>
                    </div>
                    <input
                      id="vf-app-reduce-anim"
                      type="checkbox"
                      checked={preferences.reduceAnimations}
                      onChange={(e) => {
                        onUpdateStudioPrefs?.({ reduceAnimations: e.target.checked });
                        gameAudio.playCrispClick();
                      }}
                      className="w-4 h-4 shrink-0 cursor-pointer"
                      style={{ accentColor: THEME.accentPrimary }}
                    />
                  </label>

                  {/* Palette confirmation */}
                  <div
                    className="rounded-[6px] border p-3.5 flex flex-col gap-2"
                    style={{
                      backgroundColor: 'var(--vf-bg-primary)',
                      borderColor: 'var(--vf-border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                        {t('pref.appearance.themeTitle')}
                      </span>
                      <span className="text-[11.5px] font-mono" style={{ color: THEME.accentLight }}>
                        {t('pref.appearance.themeName')}
                      </span>
                    </div>
                    <p className="text-[12px]" style={{ color: 'var(--vf-text-secondary)' }}>
                      {t('pref.appearance.themeDesc')}
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      {[
                        { hex: '#181A1D', label: tr('Fondo principal', 'Primary background', '主背景色', 'メイン背景色', '기본 배경색', 'Основной фон') },
                        { hex: '#202226', label: tr('Superficie secundaria', 'Secondary surface', '次级面板色', 'サブパネル色', '보조 패널색', 'Вторичная поверхность') },
                        { hex: '#282B30', label: tr('Superficie elevada', 'Elevated surface', '浮层表面色', 'ポップオーバー色', '상위 표면색', 'Приподнятая поверхность') },
                        { hex: '#A6C4AE', label: tr('Acento salvia', 'Sage accent', '鼠尾草绿强调色', 'セージアクセント', '세이지 강조색', 'Шалфейный акцент') },
                      ].map((sw) => (
                        <div
                          key={sw.hex}
                          title={`${sw.label} (${sw.hex})`}
                          className="w-7 h-7 rounded-[5px] border"
                          style={{
                            backgroundColor: sw.hex,
                            borderColor: 'var(--vf-border-strong)',
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {onResetUiLayouts && (
                    <div
                      className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
                      style={{ borderColor: 'var(--vf-border-subtle)' }}
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[13px] font-medium" style={{ color: 'var(--vf-text-primary)' }}>
                          {t('pref.appearance.panelLayout')}
                        </span>
                        <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                          {t('pref.appearance.panelLayoutDesc')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onResetUiLayouts();
                          gameAudio.playConfirmSelect();
                        }}
                        className="h-8 px-3 rounded-[6px] border text-[12px] font-medium cursor-pointer hover:bg-[var(--vf-bg-elevated)]"
                        style={{
                          backgroundColor: 'var(--vf-bg-primary)',
                          borderColor: 'var(--vf-border-subtle)',
                          color: 'var(--vf-text-secondary)',
                        }}
                      >
                        {t('pref.appearance.resetPanels')}
                      </button>
                    </div>
                  )}

                  {/* Subtle Brand & Repository Footer inside Appearance */}
                  <div
                    className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                    style={{ borderColor: 'var(--vf-border-subtle)' }}
                  >
                    <div className="flex flex-wrap items-baseline gap-1.5">
                      <span
                        className="text-[13px] font-bold tracking-tight"
                        style={{ color: 'var(--vf-text-primary)' }}
                      >
                        timbre<span style={{ color: 'var(--vf-accent)' }}>.</span>
                      </span>
                      <span
                        className="text-[11px] font-medium uppercase tracking-[0.1em]"
                        style={{ color: 'var(--vf-text-secondary)' }}
                      >
                        {t('brand.suffix')} · {t('brand.developer')}
                      </span>
                      <span
                        className="text-[11.5px] max-[420px]:hidden"
                        style={{ color: 'var(--vf-text-tertiary)' }}
                      >
                        — {t('brand.tagline')}
                      </span>
                    </div>
                    <a
                      href={t('brand.repoUrl')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-2.5 rounded-[5px] border inline-flex items-center gap-1.5 text-[12px] font-medium transition-colors hover:bg-[var(--vf-bg-elevated)] hover:text-[var(--vf-text-primary)]"
                      style={{
                        backgroundColor: 'var(--vf-bg-primary)',
                        borderColor: 'var(--vf-border-subtle)',
                        color: 'var(--vf-text-secondary)',
                      }}
                    >
                      <IconGitHub size={13} />
                      <span>{t('brand.repoName')}</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* QUIET FOOTER */}
          <div
            className="px-5 py-2.5 border-t flex items-center justify-end shrink-0 [@media(max-height:450px)]:hidden"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              borderColor: 'var(--vf-border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => {
                gameAudio.playCrispClick();
                onClose();
              }}
              className="h-9 px-3 rounded-[6px] text-[13.5px] font-medium text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>
    </MenuOverlay>
  );
};
