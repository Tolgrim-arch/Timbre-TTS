// tslint:disable
/* eslint-disable */
import {
  Activity,
  Clock,
  Download,
  HelpCircle,
  Info,
  Menu,
  Package,
  Pause,
  Play,
  RotateCw,
  Settings,
  Shield,
  Star,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ASSETS_MANIFEST,
  BUILT_IN_PRESETS,
  THEME,
  VocalPreset,
  VoiceDspParams,
  getConfig,
} from './constants';
import {
  I18nProvider,
  SUPPORTED_LOCALES,
  readInitialLocale,
  useI18n,
} from './i18n';
import { VOICEFORGE_TOKENS_CSS } from './styles/designTokens';
import {
  developmentAudioProvider,
  localBackendProvider,
  ttsRegistry,
} from './engine/registerProviders';
import {
  CLIP_AUDIO_STATE_LABELS,
  ClipAudioState,
  ENGINE_STATE_LABELS,
  EngineAvailabilityState,
  TTSAvailabilityCheckResult,
  TTSCatalogRefreshResult,
  TTSProvider,
  TTSProviderStatusDetail,
  TTSVoice,
} from './engine/ttsProvider';
import {
  AboutStudioModal,
  HowToPlayModal,
  ProviderInitConfirmModal,
  SystemDiagnosticsModal,
  formatEngineStateStyle,
} from './StudioModals';
import {
  ALL_WORKSPACE_IDS,
  DOCK_SIZE_CONSTRAINTS,
  DockLayoutPersistState,
  DockSplitHandle,
  DockZone,
  DockZoneId,
  PANEL_META,
  PanelId,
  StudioMenuBar,
  StudioStatusBar,
  WORKSPACE_DEFINITIONS,
  WorkspaceId,
  clampDockSize,
  clearDockLayoutState,
  createDefaultPersistState,
  loadDockLayoutState,
  movePanelToZone,
  openOrFocusPanel,
  reorderPanelInZone,
  resetWorkspaceLayout,
  saveDockLayoutState,
  setActivePanelInZone,
  toggleZoneCollapsed,
} from './components/layout';
import {
  PreferencesModal,
  PreferencesTabId,
} from './components/preferences';
import {
  CommandHistoryPopover,
  ProjectManagerModal,
  ProjectManagerPanel,
  ProjectManagerTab,
  SessionRecoveryBanner,
} from './components/projects';
import {
  CompactAudioPlayerBar,
  GenerateVoiceView,
  QuickExportPopover,
} from './components/studio';
import {
  CommandPalette,
  CommandPaletteAction,
  IconGitHub,
  StudioContextMenu,
  StudioContextMenuItem,
  StudioMoreMenu,
  StudioTooltip,
  ToastItem,
  ToastStack,
} from './components/ui';
import {
  EditAudioInspector,
  EditAudioTransportBar,
  IconDuplicateClip,
  IconFitView,
  IconMagnetSnap,
  IconMarkerFlag,
  IconMixerConsole,
  IconPanelRight,
  IconPlusSimple,
  IconSplitCut,
  IconTrash,
  IconTrimRange,
  IconZoomIn,
  IconZoomOut,
} from './components/edit';
import {
  isTextEditingTarget,
  shortcutRegistry,
} from './shortcuts/shortcutRegistry';
import {
  CommandHistoryManager,
  CommandHistorySnapshot,
  StudioCommandCategory,
  createSnapshotCommand,
} from './history/commandHistory';
import {
  ExecutionAccelerationPreference,
  StudioPreferences,
  loadStudioPreferences,
  saveProviderConfigPreference,
  saveStudioPreferences,
} from './storage/preferencesStorage';
import {
  exportPortableProjectZip,
  importPortableProjectFile,
  remapDocumentAssetIds,
} from './storage/portableProject';
import {
  StorageDiagnosticsReport,
  clearOldAutosaves,
  collectOrphanAudioBlobs,
  deleteAutosaveSnapshot,
  deleteProjectFromDb,
  getAudioBlobFromDb,
  getLastActiveProjectId,
  getProjectFromDb,
  getStorageDiagnostics,
  hydrateAudioAssetFromDb,
  listAutosaveSnapshots,
  listProjectsFromDb,
  migrateLegacyProjectIfNeeded,
  saveAudioAssetToDb,
  saveAudioBlobToDb,
  saveAutosaveSnapshot,
  saveProjectToDb,
  setLastActiveProjectId,
} from './storage/projectDatabase';
import {
  AutosaveSnapshotRecord,
  PROJECT_SCHEMA_VERSION,
  ProjectAudioAssetRef,
  ProjectSummaryItem,
  VoiceForgeProjectDocument,
  collectReferencedAssetIds,
  extractTtsProviderRefs,
  generateProjectId,
} from './storage/projectSchema';
import {
  GameState,
  MenuOverlay,
  clamp,
  createFixedStepper,
  gameAudio,
  useAssets,
  usePageVisibility,
} from './utils/helper';
import {
  usePlayground,
  usePlaygroundGameLifecycle,
  usePlaygroundResume,
} from './utils/usePlayground';
import {
  AbSnapshotSlot,
  AudioAsset,
  AudioCoreDiagnostics,
  EFFECT_MODULE_DEFINITIONS,
  EffectChainConfig,
  ExportableScriptBlockInput,
  EffectModuleParams,
  EffectModuleType,
  MultitrackClip,
  MultitrackProject,
  PlaybackSelectionRange,
  TimelinePlaybackClip,
  TrackType,
  WaveformEditDocument,
  addClipFromAsset,
  addMarker as addWaveformMarker,
  buildChainParitySummary,
  cloneEditDocument,
  cloneEffectChainConfig,
  cloneMultitrackProject,
  createDefaultEditDocument,
  createDefaultEffectChainConfig,
  createDefaultMultitrackProject,
  createTrack,
  getAudioCore,
  TRACK_TYPE_META,
  getClipEndSec,
  getDocumentDurationSec,
  getProjectContentEndSec,
  isDocumentEdited,
  legacyDspToEffectChainConfig,
  removeSilencesFromDocument,
  reorderModulesInChain,
  resetDocumentToOriginal,
  resetSingleModuleInChain,
  splitDocumentAtTime,
  syncLegacyDspFromEffectChain,
  trimDocumentToRange,
  updateClip,
  updateDuckingConfig,
  updateMasterChannel,
  updateMasterLoudness,
  updateTrack,
} from './audio/core';
import { AudioMonitorPanel } from './components/AudioMonitorPanel';
import { ExportWorkspace } from './components/export';
import { MixerWorkspace } from './components/mixer';
import {
  MultitrackWorkspace,
  MultitrackWorkspaceHandle,
  ScriptBlockImportItem,
} from './components/multitrack';
import { PresetManagerPanel } from './components/PresetManagerPanel';
import { PronunciationDictionaryModal } from './components/PronunciationDictionaryModal';
import { ScriptEditorPanel } from './components/ScriptEditorPanel';
import { VoiceComparisonPanel } from './components/VoiceComparisonPanel';
import { VoiceLibraryPanel } from './components/VoiceLibraryPanel';
import { VoiceDesignerWorkspace } from './components/voiceDesigner';
import {
  WaveformEditor,
  WaveformEditorHandle,
  WaveformSelectionSec,
} from './components/waveform';
import {
  EffectPreset,
  FACTORY_MASTERING_PRESETS,
  MasteringConfig,
  MasteringPreset,
  PresetStore,
  PresetStoreSnapshot,
  ProcessingPreset,
  StudioPreset,
  VoicePreset,
  applyEffectPresetToChain,
  applyMasteringToEffectChain,
  processingPresetToLegacyVocalPreset,
} from './presets';
import {
  VoiceLibrarySnapshot,
  VoiceLibraryStore,
  VoiceResource,
  makeStableVoiceId,
} from './library';
import {
  BatchGenerationProgress,
  BatchGenerationScope,
  PronunciationRule,
  ScriptBlock,
  ScriptEditorViewMode,
  applyPronunciationDictionary,
  buildBlocksFromImportDrafts,
  cloneScriptBlock,
  cloneScriptBlocks,
  computeBlockNeuralSignature,
  createDefaultScriptBlocks,
  detectScriptFileFormat,
  estimateBlockDurationSec,
  generateBlockId,
  getEffectiveBlockDsp,
  loadPronunciationDictionary,
  parseSrtScript,
  parseTxtScript,
  resolveBlockProviderAndVoice,
  runBatchGeneration,
  savePronunciationDictionary,
  selectBlocksForBatchScope,
  splitBlocksByMode,
  synthesizeBlockViaProvider,
} from './script';
import {
  ExportBundleSummary,
  StudioVoicePlayer,
  SynthesizedClip,
  buildClipFromPcm,
  estimateDialogueDurationSec,
  exportScriptJson,
  exportSegmentWav,
  exportTimelineBundle,
  getWebSpeechDurationSec,
  reprocessClipNonDestructive,
  toAudioDspParams,
} from './voiceEngine';
type MobileTab =
  | 'script'
  | 'multitrack'
  | 'mixer'
  | 'waveform'
  | 'designer'
  | 'presets'
  | 'voices'
  | 'inspector'
  | 'export';
type PrimaryTabId = 'generate' | 'design' | 'edit' | 'library';
type EditSubTabId = 'waveform' | 'multitrack' | 'mixer';
type LibrarySubTabId = 'voices' | 'presets' | 'projects';
type RightInspectorTab = 'inspector' | 'export';
type TopMenuId = 'archivo' | 'editar' | 'voz' | 'audio' | null;
type HeaderMenuId = 'archivo' | 'edicion' | 'vista' | 'ayuda';
type RailToolId =
  | 'guion'
  | 'multipista'
  | 'mezclador'
  | 'onda'
  | 'disenador'
  | 'preajustes'
  | 'biblioteca'
  | 'motor'
  | 'preferencias'
  | 'efectos'
  | 'exportacion'
  | 'historial';

type DesignerTarget =
  | { kind: 'segment' }
  | {
      kind: 'multitrack_clip';
      clipId: string;
      returnTo?: 'multitrack' | 'mixer';
    }
  | {
      kind: 'multitrack_track';
      trackId: string;
      returnTo?: 'multitrack' | 'mixer';
    }
  | { kind: 'multitrack_master'; returnTo?: 'multitrack' | 'mixer' };

interface PendingProviderConfirmation {
  providerId: string;
  actionDescription: string;
  afterInit: () => void;
}

interface SegmentAudioStatus {
  state: ClipAudioState;
  errorMessage?: string;
  sourceLabel?: string;
  updatedAt: number;
}

interface CustomWindow extends Window {
  canHandleBackKey?: boolean;
}

interface TouchInputState {
  usingTouch: boolean;
}

const isCoarsePointer = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches ?? false);

function useTouchMode(touch: React.MutableRefObject<TouchInputState>): boolean {
  const [showTouchMode, setShowTouchMode] = useState(isCoarsePointer);
  useEffect(() => {
    touch.current.usingTouch = isCoarsePointer();
    const onPointerDown = (e: PointerEvent) => {
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      touch.current.usingTouch = isTouch;
      setShowTouchMode(isTouch);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        el?.isContentEditable ||
        el?.closest?.('input, textarea, select')
      ) {
        return;
      }
      touch.current.usingTouch = false;
      setShowTouchMode(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [touch]);
  return showTouchMode;
}

const VOICEFORGE_SCROLLBAR_STYLE_ID = 'voiceforge-design-tokens';

const VOICEFORGE_SCROLLBAR_CSS = VOICEFORGE_TOKENS_CSS;

const numberFormatter = new Intl.NumberFormat('en', {
  maximumFractionDigits: 1,
});
const intFormatter = new Intl.NumberFormat('en', {
  maximumFractionDigits: 0,
});
const mbFormatter = new Intl.NumberFormat('en', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${mbFormatter.format(bytes / (1024 * 1024))} MB`;
}

function formatFileSizeCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return formatMb(bytes);
  return `${numberFormatter.format(bytes / 1024)} KB`;
}

function formatClipAudioStateStyle(state: ClipAudioState | null): {
  label: string;
  shortLabel: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (state) {
    case 'imported':
      return {
        label: CLIP_AUDIO_STATE_LABELS.imported,
        shortLabel: 'IMP',
        color: THEME.importedLight,
        bg: THEME.importedTint,
        border: THEME.importedBorder,
      };
    case 'generated':
      return {
        label: CLIP_AUDIO_STATE_LABELS.generated,
        shortLabel: 'GEN',
        color: THEME.accentLight,
        bg: THEME.accentTint,
        border: THEME.accentPrimary,
      };
    case 'synthesis_error':
      return {
        label: CLIP_AUDIO_STATE_LABELS.synthesis_error,
        shortLabel: 'ERR',
        color: THEME.dangerRed,
        bg: 'rgba(196, 102, 102, 0.16)',
        border: THEME.dangerRed,
      };
    default:
      return {
        label: 'No audio',
        shortLabel: '—',
        color: THEME.textMuted,
        bg: THEME.bgDeep,
        border: THEME.borderSubtle,
      };
  }
}

function clonePresets(presets: VocalPreset[]): VocalPreset[] {
  return presets.map((p) => ({
    ...p,
    dsp: {
      ...p.dsp,
      effectChain: p.dsp.effectChain
        ? cloneEffectChainConfig(p.dsp.effectChain)
        : undefined,
    },
  }));
}

function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function formatRulerTime(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildDefaultProviderInitOptions(
  providers: TTSProvider[],
): Record<string, Record<string, string | number>> {
  const out: Record<string, Record<string, string | number>> = {};
  for (const p of providers) {
    const params: Record<string, string | number> = {};
    for (const spec of p.supportedParameters) {
      if (spec.appliesAt === 'init') {
        params[spec.id] = spec.defaultValue;
      }
    }
    out[p.id] = params;
  }
  return out;
}

// Inline crisp DAW SVG icons
const IconScript = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 6h16M4 12h16M4 18h10" />
  </svg>
);

const IconMic = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
  </svg>
);

const IconSliders = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="4" y1="6" x2="20" y2="6" />
    <circle cx="9" cy="6" r="2" fill="currentColor" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <circle cx="15" cy="12" r="2" fill="currentColor" />
    <line x1="4" y1="18" x2="20" y2="18" />
    <circle cx="11" cy="18" r="2" fill="currentColor" />
  </svg>
);

const IconExport = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

const IconImportAudio = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

const IconWaveform = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12h2l2-5 3 10 3-14 3 14 2-6 2 3 3-2" />
  </svg>
);

const IconMultitrack = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="11" height="4" rx="1" />
    <rect x="8" y="10" width="13" height="4" rx="1" />
    <rect x="4" y="16" width="9" height="4" rx="1" />
    <line x1="17" y1="3" x2="17" y2="21" strokeDasharray="2 2" />
  </svg>
);

const IconMixer = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="5" y1="4" x2="5" y2="20" />
    <rect x="3" y="8" width="4" height="3" rx="0.8" fill="currentColor" />
    <line x1="12" y1="4" x2="12" y2="20" />
    <rect x="10" y="13" width="4" height="3" rx="0.8" fill="currentColor" />
    <line x1="19" y1="4" x2="19" y2="20" />
    <rect x="17" y="6" width="4" height="3" rx="0.8" fill="currentColor" />
  </svg>
);

const EmblemFallbackSvg = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="4" y="7" width="2" height="6" rx="1" fill="#8FAD96" />
    <rect x="8" y="4" width="2" height="9" rx="1" fill="#8FAD96" />
    <rect x="12" y="2" width="2" height="11" rx="1" fill="#7E9A84" />
    <rect x="16" y="4" width="2" height="9" rx="1" fill="#8FAD96" />
    <rect x="20" y="7" width="2" height="6" rx="1" fill="#8FAD96" />
    <path d="M3 15h18l-2 4H5l-2-4Z" fill="#2A3038" stroke="#7E9A84" strokeWidth="1.2" />
  </svg>
);

function VoiceForgeApp() {
  const { locale, setLocale, t, tr } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const trRef = useRef(tr);
  trRef.current = tr;
  const {
    hhmmssFormatter,
    numberFormatter,
    intFormatter,
    mbFormatter,
    formatMb,
    formatFileSizeCompact,
    formatSampleRateKhz,
  } = useMemo(() => {
    const _hhmmss = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const _num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const _int = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    const _mb = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    const _fmtMb = (bytes: number): string => {
      if (!Number.isFinite(bytes) || bytes <= 0) return `${_mb.format(0)} MB`;
      return `${_mb.format(bytes / (1024 * 1024))} MB`;
    };
    const _fmtCompact = (bytes: number): string => {
      if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
      if (bytes >= 1024 * 1024) return _fmtMb(bytes);
      return `${_num.format(bytes / 1024)} KB`;
    };
    const _fmtSr = (sr: number): string => {
      if (sr === 24000) return '24 kHz';
      if (sr === 44100) return `${_num.format(44.1)} kHz`;
      if (sr === 48000) return '48 kHz';
      return `${_num.format(sr / 1000)} kHz`;
    };
    return {
      hhmmssFormatter: _hhmmss,
      numberFormatter: _num,
      intFormatter: _int,
      mbFormatter: _mb,
      formatMb: _fmtMb,
      formatFileSizeCompact: _fmtCompact,
      formatSampleRateKhz: _fmtSr,
    };
  }, [locale]);
  void mbFormatter;
  // --- REFS & AUDIO ENGINE ---
  const voicePlayerRef = useRef<StudioVoicePlayer | null>(null);
  if (!voicePlayerRef.current) {
    voicePlayerRef.current = new StudioVoicePlayer();
  }
  const stepperRef = useRef<ReturnType<typeof createFixedStepper>>();
  const touchRef = useRef<TouchInputState>({ usingTouch: isCoarsePointer() });
  const isTouchMode = useTouchMode(touchRef);

  // High-frequency 60 FPS telemetry DOM refs (zero React re-renders during playback)
  const playheadSecRef = useRef(0);
  const isPlayingVoiceRef = useRef(false);
  const smoothedRmsRef = useRef(0);
  const timelinePlayheadRef = useRef<HTMLDivElement>(null);
  const timelineTrackRef = useRef<HTMLDivElement>(null);
  const importJsonInputRef = useRef<HTMLInputElement>(null);
  const importAudioInputRef = useRef<HTMLInputElement>(null);
  const importScriptFileInputRef = useRef<HTMLInputElement>(null);
  const scriptSectionRef = useRef<HTMLDivElement>(null);
  const batchCancelRef = useRef(false);
  const batchAbortControllerRef = useRef<AbortController | null>(null);
  const dspPreviewAbortRef = useRef<AbortController | null>(null);
  const dspPreviewDebounceRef = useRef<number | null>(null);
  const audioCore = getAudioCore();
  const voiceLibraryStoreRef = useRef<VoiceLibraryStore | null>(null);
  if (!voiceLibraryStoreRef.current) {
    voiceLibraryStoreRef.current = new VoiceLibraryStore(
      ttsRegistry,
      audioCore,
    );
  }
  const voiceLibraryStore = voiceLibraryStoreRef.current;

  // Decoupled 4-category Preset & Vocal Identity Store (subscribes to TTSProviderRegistry)
  const presetStoreRef = useRef<PresetStore | null>(null);
  if (!presetStoreRef.current) {
    presetStoreRef.current = new PresetStore(ttsRegistry);
  }
  const presetStore = presetStoreRef.current;

  // --- PLAYGROUND SDK INTEGRATION ---
  const { sdk, isReady } = usePlayground();
  const { assets, isReady: assetsReady } = useAssets(ASSETS_MANIFEST);
  const isPageVisible = usePageVisibility();

  // --- ENGINE-AGNOSTIC TTS PROVIDER REGISTRY STATE (ZERO AUTO-DOWNLOAD) ---
  const [registryTick, setRegistryTick] = useState(0);
  const [providerOptions, setProviderOptions] = useState<
    Record<string, Record<string, string | number>>
  >(() => buildDefaultProviderInitOptions(ttsRegistry.listProviders()));
  const [pendingInitConfirm, setPendingInitConfirm] =
    useState<PendingProviderConfirmation | null>(null);
  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [batchProgress, setBatchProgress] =
    useState<BatchGenerationProgress | null>(null);

  const providers = useMemo(
    () => ttsRegistry.listProviders(),
    [registryTick],
  );
  const providerSnapshots: Record<string, TTSProviderStatusDetail> = useMemo(
    () => ttsRegistry.getStatusSnapshot(),
    [registryTick],
  );
  const activeProvider: TTSProvider | undefined = useMemo(
    () => ttsRegistry.getActiveProvider(),
    [registryTick],
  );
  const allVoices: TTSVoice[] = useMemo(
    () => ttsRegistry.getAllVoices(),
    [registryTick],
  );

  // --- STUDIO WORKSPACE & INDEXEDDB PROJECT PERSISTENCE STATE ---
  const [projectId, setProjectId] = useState<string>(() =>
    generateProjectId('vfproj'),
  );
  const [projectName, setProjectName] = useState(() => {
    const init = readInitialLocale();
    if (init === 'ru') return 'Проект Timbre TTS';
    if (init === 'ko') return 'Timbre TTS 프로젝트';
    if (init === 'ja') return 'Timbre TTS プロジェクト';
    if (init === 'zh-CN') return 'Timbre TTS 项目';
    if (init === 'en') return 'Timbre TTS Project';
    return 'Proyecto Timbre TTS';
  });
  const [projectDescription, setProjectDescription] = useState('');
  const [projectCreatedAt, setProjectCreatedAt] = useState<number>(() =>
    Date.now(),
  );
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [lastAutosaveAt, setLastAutosaveAt] = useState<number | null>(null);
  const [isProjectDirty, setIsProjectDirty] = useState(false);
  const [recentProjects, setRecentProjects] = useState<ProjectSummaryItem[]>(
    [],
  );
  const [storageDiagnostics, setStorageDiagnostics] =
    useState<StorageDiagnosticsReport | null>(null);
  const [isProjectManagerOpen, setIsProjectManagerOpen] = useState(false);
  const [projectManagerTab, setProjectManagerTab] =
    useState<ProjectManagerTab>('recent');
  const [isProjectBusy, setIsProjectBusy] = useState(false);
  const [pendingRecoverySnapshot, setPendingRecoverySnapshot] =
    useState<AutosaveSnapshotRecord | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState(false);
  const [missingProviderNotice, setMissingProviderNotice] = useState<
    string | null
  >(null);

  // Studio-wide Command/Transaction History Manager (100 ops, zero PCM copy)
  const commandHistoryRef = useRef<CommandHistoryManager | null>(null);
  if (!commandHistoryRef.current) {
    commandHistoryRef.current = new CommandHistoryManager(
      Math.max(100, getConfig('maxUndoSteps')),
    );
  }
  const commandHistory = commandHistoryRef.current;
  const [historySnapshot, setHistorySnapshot] =
    useState<CommandHistorySnapshot>(() => commandHistory.getSnapshot());
  const multitrackDragBaseRef = useRef<MultitrackProject | null>(null);
  const startupHydratedRef = useRef(false);
  const suppressDirtyRef = useRef(false);
  const [presetSnapshot, setPresetSnapshot] = useState<PresetStoreSnapshot>(
    () => presetStore.getSnapshot(),
  );
  const [legacyCustomPresets, setLegacyCustomPresets] = useState<VocalPreset[]>(
    () => [],
  );
  const processingPresets: ProcessingPreset[] = useMemo(
    () =>
      presetSnapshot.presets.filter(
        (p): p is ProcessingPreset => p.category === 'processing',
      ),
    [presetSnapshot.presets],
  );
  const effectPresets: EffectPreset[] = useMemo(
    () =>
      presetSnapshot.presets.filter(
        (p): p is EffectPreset => p.category === 'effect',
      ),
    [presetSnapshot.presets],
  );
  const masteringPresets: MasteringPreset[] = useMemo(
    () =>
      presetSnapshot.presets.filter(
        (p): p is MasteringPreset => p.category === 'mastering',
      ),
    [presetSnapshot.presets],
  );
  const presets: VocalPreset[] = useMemo(() => {
    const mapped = processingPresets.map(processingPresetToLegacyVocalPreset);
    const seen = new Set(mapped.map((p) => p.id));
    for (const lp of legacyCustomPresets) {
      if (!seen.has(lp.id)) {
        mapped.push(lp);
      }
    }
    return mapped.length > 0 ? mapped : clonePresets(BUILT_IN_PRESETS);
  }, [processingPresets, legacyCustomPresets]);
  const setPresets = setLegacyCustomPresets;

  const [segments, setSegments] = useState<ScriptBlock[]>(() => {
    const initialCatalog = presetStore
      .getPresetsByCategory('processing')
      .map(processingPresetToLegacyVocalPreset);
    const catalog =
      initialCatalog.length > 0 ? initialCatalog : BUILT_IN_PRESETS;
    const defaultIds = [
      'proc_narracion_cinematografica',
      'proc_narradores',
      'proc_dialogos_limpios',
    ];
    return createDefaultScriptBlocks(
      catalog,
      readInitialLocale() === 'es' ? 'es' : 'en',
    ).map((blk, i) => {
      const targetId = defaultIds[i];
      const matched = catalog.find((p) => p.id === targetId);
      return matched
        ? {
            ...blk,
            presetId: matched.id,
            synthesisParams: { ...matched.dsp, bypass: false },
          }
        : blk;
    });
  });
  const [activeSegmentId, setActiveSegmentId] = useState<string>('seg_01');
  const [studioPreferences, setStudioPreferences] = useState<StudioPreferences>(
    () => loadStudioPreferences(),
  );
  const [scriptViewMode, setScriptViewMode] = useState<ScriptEditorViewMode>(
    () => studioPreferences.scriptViewMode,
  );
  const [pronunciationRules, setPronunciationRules] = useState<
    PronunciationRule[]
  >(() => loadPronunciationDictionary());
  const [isPronunciationModalOpen, setIsPronunciationModalOpen] =
    useState(false);
  const [clips, setClips] = useState<Record<string, SynthesizedClip>>({});
  const [segmentAudioStatus, setSegmentAudioStatus] = useState<
    Record<string, SegmentAudioStatus>
  >({});
  // Non-destructive per-segment WaveformEditDocument EDLs (zero PCM copy, unified with CommandHistoryManager)
  const [waveformDocs, setWaveformDocs] = useState<
    Record<string, WaveformEditDocument>
  >({});
  const waveformDocsRef = useRef(waveformDocs);
  waveformDocsRef.current = waveformDocs;

  // Engine-independent Voice & Vocal Resource Library state
  const [librarySnapshot, setLibrarySnapshot] = useState<VoiceLibrarySnapshot>(
    () => voiceLibraryStore.getSnapshot(),
  );
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(
    null,
  );
  const [primaryTab, setPrimaryTab] = useState<PrimaryTabId>('generate');
  const [editSubTab, setEditSubTab] = useState<EditSubTabId>('multitrack');
  const [editInspectorOpen, setEditInspectorOpen] = useState(false);
  const editInspectorDismissedRef = useRef(false);
  const [editMixerOpen, setEditMixerOpen] = useState(false);
  const [editMixerHeightPx, setEditMixerHeightPx] = useState(264);
  const mixerResizeRef = useRef<{
    pointerId: number;
    startY: number;
    startH: number;
  } | null>(null);
  const [editMtSelection, setEditMtSelection] = useState<{
    trackId: string;
    clipId: string | null;
  }>({ trackId: '', clipId: null });
  const prevMtClipIdRef = useRef<string | null>(null);
  const [editMtSnapEnabled, setEditMtSnapEnabled] = useState(true);
  const [editMtGridStepSec, setEditMtGridStepSec] = useState(0.25);
  const waveformEditorRef = useRef<WaveformEditorHandle>(null);
  const multitrackRef = useRef<MultitrackWorkspaceHandle>(null);
  const handleMtSelectionChange = useCallback(
    (sel: { trackId: string; clipId: string | null }) => {
      setEditMtSelection((prev) =>
        prev.trackId === sel.trackId && prev.clipId === sel.clipId ? prev : sel,
      );
      if (
        sel.clipId &&
        sel.clipId !== prevMtClipIdRef.current &&
        !editInspectorDismissedRef.current
      ) {
        setEditInspectorOpen(true);
      }
      prevMtClipIdRef.current = sel.clipId;
    },
    [],
  );
  const handleMtSnapStateChange = useCallback(
    (snap: boolean, step: number) => {
      setEditMtSnapEnabled(snap);
      setEditMtGridStepSec(step);
    },
    [],
  );
  const [librarySubTab, setLibrarySubTab] = useState<LibrarySubTabId>('voices');
  const [isExportDrawerOpen, setIsExportDrawerOpen] = useState(false);
  const [showEditExportPopover, setShowEditExportPopover] = useState(false);
  const [bulkFocusTrigger, setBulkFocusTrigger] = useState(0);
  const [scriptBlockModeOpen, setScriptBlockModeOpen] = useState(false);
  const [headerMenu, setHeaderMenu] = useState<{
    id: HeaderMenuId;
    x: number;
    y: number;
  } | null>(null);
  const headerMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<
    | 'studio'
    | 'multitrack'
    | 'mixer'
    | 'waveform'
    | 'library'
    | 'designer'
    | 'presets'
    | 'export'
  >('studio');
  const isMultitrackOpen = primaryTab === 'edit' && editSubTab === 'multitrack';
  const isMixerOpen = primaryTab === 'edit' && editMixerOpen;
  const isWaveformExpanded = primaryTab === 'edit' && editSubTab === 'waveform';
  const isLibraryExpanded = primaryTab === 'library' && librarySubTab === 'voices';
  const isDesignerOpen = primaryTab === 'design';
  const isPresetsOpen = primaryTab === 'library' && librarySubTab === 'presets';
  const isExportWorkspaceOpen = isExportDrawerOpen;
  const [isComparisonOpen, setIsComparisonOpen] = useState(false);

  // Decoupled Multitrack Timeline state (zero TTS dependency)
  const [multitrackProject, setMultitrackProject] = useState<MultitrackProject>(
    () => {
      const init = readInitialLocale();
      const sceneTitle =
        init === 'ru'
          ? 'Сцена Timbre TTS'
          : init === 'ko'
            ? 'Timbre TTS 장면'
            : init === 'ja'
              ? 'Timbre TTS シーン'
              : init === 'zh-CN'
                ? 'Timbre TTS 场景'
                : init === 'en'
                  ? 'Timbre TTS Scene'
                  : 'Escena Timbre TTS';
      return createDefaultMultitrackProject(sceneTitle);
    },
  );
  const [isPlayingMultitrack, setIsPlayingMultitrack] = useState(false);
  const [multitrackLoopEnabled, setMultitrackLoopEnabled] = useState(false);
  const [designerTarget, setDesignerTarget] = useState<DesignerTarget>({
    kind: 'segment',
  });
  const multitrackProjectRef = useRef(multitrackProject);
  multitrackProjectRef.current = multitrackProject;

  // Transport, waveform & timeline controls
  const [isPlayingVoice, setIsPlayingVoice] = useState(false);
  const [isPlayingTimeline, setIsPlayingTimeline] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [masterVolume, setMasterVolume] = useState(0.94);
  const [masterMuted, setMasterMuted] = useState(false);
  const [dspBypass, setDspBypass] = useState(false);
  const [activeAbSlot, setActiveAbSlot] = useState<AbSnapshotSlot>('A');
  const [abSlotsBySegment, setAbSlotsBySegment] = useState<
    Record<string, { A: EffectChainConfig; B: EffectChainConfig }>
  >({});
  const [showStudioMonitorDock, setShowStudioMonitorDock] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [selectionSec, setSelectionSec] =
    useState<WaveformSelectionSec | null>(null);
  const [speechDurationVersion, setSpeechDurationVersion] = useState(0);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [audioDiagnostics, setAudioDiagnostics] = useState<AudioCoreDiagnostics>(
    () => audioCore.getDiagnostics(),
  );

  // Mastering & Export panel controls (governed by Mastering Presets)
  const [activeMasteringPresetId, setActiveMasteringPresetId] = useState<string>(
    FACTORY_MASTERING_PRESETS[0].id,
  );
  const [activeMasteringConfig, setActiveMasteringConfig] =
    useState<MasteringConfig>(() => ({
      ...FACTORY_MASTERING_PRESETS[0].mastering,
    }));
  const [exportSampleRate, setExportSampleRate] = useState<
    24000 | 44100 | 48000
  >(() => FACTORY_MASTERING_PRESETS[0].mastering.sampleRate);
  const [exportNormalize, setExportNormalize] = useState<boolean>(
    () => FACTORY_MASTERING_PRESETS[0].mastering.enableNormalization,
  );
  const [exportIncludeRms, setExportIncludeRms] = useState(true);
  const [lastExportSummary, setLastExportSummary] =
    useState<ExportBundleSummary | null>(null);
  const [isVerifyingExportPlayback, setIsVerifyingExportPlayback] =
    useState(false);
  const [exportDecodeProof, setExportDecodeProof] = useState<string | null>(
    null,
  );

  // Keep latest state refs for zero-stale-closure command recording & autosave
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const abSlotsRef = useRef(abSlotsBySegment);
  abSlotsRef.current = abSlotsBySegment;

  // Desktop Resizable / Collapsible / Reorganizable Docking Layout State (persisted per workspace)
  const [dockState, setDockState] = useState<DockLayoutPersistState>(() =>
    loadDockLayoutState(),
  );
  useEffect(() => {
    saveDockLayoutState(dockState);
  }, [dockState]);

  const activeWorkspace: WorkspaceId = dockState.activeWorkspace;
  const currentDockLayout = dockState.workspaces[activeWorkspace];

  // Workspace navigation & modals
  const [activeRailTool, setActiveRailTool] = useState<RailToolId>('guion');
  const [showLeftColumn, setShowLeftColumn] = useState(true);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [openTopMenu, setOpenTopMenu] = useState<TopMenuId>(null);
  const [rightTab, setRightTab] = useState<RightInspectorTab>('inspector');
  const [mobileTab, setMobileTab] = useState<MobileTab>('script');
  const [isStudioMenuOpen, setIsStudioMenuOpen] = useState(false);
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [preferencesTab, setPreferencesTab] =
    useState<PreferencesTabId>('engines');
  const [sfxMuted, setSfxMuted] = useState(false);
  const [assistOn, setAssistOn] = useState(false);
  const [scriptFontSize, setScriptFontSize] = useState<'sm' | 'base'>(
    () => studioPreferences.scriptFontSize,
  );
  const [emblemBroken, setEmblemBroken] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastCounterRef = useRef(0);
  const lastTransportToggleMsRef = useRef(0);
  const assistOnRef = useRef(assistOn);
  assistOnRef.current = assistOn;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (
      text: string,
      tone: 'ok' | 'warn' | 'err' = 'ok',
      action?: { label: string; onAction: () => void },
    ) => {
      let resolvedAction = action;
      if (!resolvedAction && tone === 'err') {
        const lower = text.toLowerCase();
        if (
          lower.includes('servidor') ||
          lower.includes('server') ||
          lower.includes('backend') ||
          lower.includes('url') ||
          lower.includes('conexión') ||
          lower.includes('connection') ||
          lower.includes('conectar') ||
          lower.includes('connect')
        ) {
          resolvedAction = {
            label: tRef.current('common.openPreferences'),
            onAction: () => {
              setPreferencesTab('engines');
              setIsPreferencesOpen(true);
            },
          };
        } else if (
          lower.includes('codec') ||
          lower.includes('formato') ||
          lower.includes('format') ||
          lower.includes('diagnóstico') ||
          lower.includes('diagnostics')
        ) {
          resolvedAction = {
            label: tRef.current('pref.tab.diagnostics.label'),
            onAction: () => {
              setPreferencesTab('diagnostics');
              setIsPreferencesOpen(true);
            },
          };
        } else if (
          lower.includes('pcm') ||
          lower.includes('audio') ||
          lower.includes('motor') ||
          lower.includes('engine')
        ) {
          resolvedAction = {
            label: tRef.current('common.importAudioLocal'),
            onAction: () => importAudioInputRef.current?.click(),
          };
        }
      }
      toastCounterRef.current += 1;
      const id = `toast_${toastCounterRef.current}_${Date.now()}`;
      const durationMs = resolvedAction ? 6500 : tone === 'err' ? 5200 : 3800;
      setToasts((prev) => [
        ...prev.slice(-2),
        {
          id,
          text,
          tone,
          durationMs,
          actionLabel: resolvedAction?.label,
          onAction: resolvedAction?.onAction,
        },
      ]);
    },
    [],
  );

  // Sync persisted reduceAnimations preference onto <html> so document.body portals also honor it
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (studioPreferences.reduceAnimations) {
      document.documentElement.setAttribute('data-reduce-motion', 'true');
    } else {
      document.documentElement.removeAttribute('data-reduce-motion');
    }
    return () => {
      document.documentElement.removeAttribute('data-reduce-motion');
    };
  }, [studioPreferences.reduceAnimations]);

  // Persist ergonomic script preferences cleanly (tiny JSON only)
  useEffect(() => {
    const updated = saveStudioPreferences({ scriptViewMode, scriptFontSize });
    setStudioPreferences(updated);
  }, [scriptViewMode, scriptFontSize]);

  // Non-intrusive beforeunload guard strictly when active project has unsaved changes
  useEffect(() => {
    if (!isProjectDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isProjectDirty]);

  // Global custom studio scrollbar styling (dark charcoal + desaturated sage) before first paint
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    let styleEl = document.getElementById(
      VOICEFORGE_SCROLLBAR_STYLE_ID,
    ) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = VOICEFORGE_SCROLLBAR_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    if (styleEl.textContent !== VOICEFORGE_SCROLLBAR_CSS) {
      styleEl.textContent = VOICEFORGE_SCROLLBAR_CSS;
    }
    document.title = 'Timbre TTS — Your text. Your voice.';
    const metaDesc = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    );
    if (metaDesc) {
      metaDesc.setAttribute(
        'content',
        'Local-first text-to-speech and voice design workstation.',
      );
    }
  }, []);

  // Subscribe to TTSProviderRegistry & load saved project (ZERO model downloads on startup!)
  useEffect(() => {
    gameAudio.setVolume(getConfig('defaultSfxVolume'));

    const unsubRegistry = ttsRegistry.subscribe(() => {
      setRegistryTick((t) => t + 1);
    });
    const unsubAudioCore = audioCore.subscribe(() => {
      setAudioDiagnostics(audioCore.getDiagnostics());
    });
    const unsubLibrary = voiceLibraryStore.subscribe(() => {
      setLibrarySnapshot(voiceLibraryStore.getSnapshot());
    });
    const unsubPresets = presetStore.subscribe(() => {
      setPresetSnapshot(presetStore.getSnapshot());
    });
    const unsubHistory = commandHistory.subscribe(() => {
      setHistorySnapshot(commandHistory.getSnapshot());
    });

    const fontId = 'voiceforge-google-fonts';
    if (!document.getElementById(fontId)) {
      const link = document.createElement('link');
      link.id = fontId;
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap';
      document.head.appendChild(link);
    }

    return () => {
      unsubRegistry();
      unsubAudioCore();
      unsubLibrary();
      unsubPresets();
      unsubHistory();
      if (dspPreviewDebounceRef.current) {
        window.clearTimeout(dspPreviewDebounceRef.current);
      }
      dspPreviewAbortRef.current?.abort();
      audioCore.multitrack.setOnBeforeStart(null);
      audioCore.multitrack.stop(true);
      voicePlayerRef.current?.stopAllAudio(true);
    };
  }, [audioCore, voiceLibraryStore, presetStore, commandHistory]);

  // Enforce strict mutual exclusion between MultitrackEngine and StudioVoicePlayer / AudioTransport
  useEffect(() => {
    audioCore.multitrack.setOnBeforeStart(() => {
      voicePlayerRef.current?.stopAllAudio(false);
      isPlayingVoiceRef.current = false;
      smoothedRmsRef.current = 0;
      setIsPlayingVoice(false);
      setIsPlayingTimeline(false);
      setPreviewingVoiceId(null);
      setIsVerifyingExportPlayback(false);
    });
    return () => {
      audioCore.multitrack.setOnBeforeStart(null);
    };
  }, [audioCore]);

  // Automatically reconcile deferred TTS voice bindings on ScriptBlocks whenever providers connect
  useEffect(() => {
    let resolvedCount = 0;
    let resolvedProviderLabel = '';
    setSegments((prev) => {
      let changed = false;
      const next = prev.map((b) => {
        const db = b.deferredVoiceBinding;
        if (!db) return b;
        const provider = ttsRegistry.getProvider(db.targetProviderId);
        const isAvailable =
          Boolean(provider) && provider?.getEngineState() === 'available';
        let voiceReady = false;
        if (isAvailable && provider) {
          const voices = provider.getVoices();
          voiceReady =
            voices.some((v) => v.id === db.targetVoiceId) ||
            (db.targetVoiceId === 'default_es' && voices.length > 0) ||
            (db.targetVoiceId === 'default' && voices.length > 0);
        }
        const nextPending = !(isAvailable && voiceReady);
        if (db.pending !== nextPending) {
          changed = true;
          if (db.pending && !nextPending) {
            resolvedCount += 1;
            resolvedProviderLabel = provider?.name ?? db.targetProviderName;
          }
          return {
            ...b,
            deferredVoiceBinding: {
              ...db,
              pending: nextPending,
              resolvedAt: nextPending ? db.resolvedAt ?? null : Date.now(),
            },
          };
        }
        return b;
      });
      return changed ? next : prev;
    });
    if (resolvedCount > 0) {
      showToast(
        `Motor conectado (${resolvedProviderLabel}): ${resolvedCount} bloque(s) listos para restaurar su identidad vocal.`,
        'ok',
      );
    }
  }, [registryTick, presetSnapshot, showToast]);

  // Open unified Preferences modal (zero model downloads; passive hardware/cache probe only)
  const openPreferencesModal = useCallback(
    (tab: PreferencesTabId = 'engines') => {
      setOpenTopMenu(null);
      setPreferencesTab(tab);
      setIsPreferencesOpen(true);
      if (tab === 'engines') {
        for (const p of ttsRegistry.listProviders()) {
          void p.probeEnvironment?.();
        }
      }
    },
    [],
  );

  const openProvidersModal = useCallback(() => {
    openPreferencesModal('engines');
  }, [openPreferencesModal]);

  // Do not remove: Playground save/resume
  const { initialLevel, initialScore, persistenceEnabled } =
    usePlaygroundResume({
      isReady,
      assetsReady,
      onAutoStart: () => {
        if (gameStateRef.current.status === 'START') {
          initGame();
        }
      },
    });

  const startLevel = Math.max(1, initialLevel);
  const startScore = initialScore;
  const levelStartScoreRef = useRef(startScore);
  const prevLevelRef = useRef(startLevel);
  const runWonRef = useRef(false);

  const [gameState, setGameState] = useState<GameState>({
    status: 'START',
    score: startScore,
    level: startLevel,
  });

  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  useEffect(() => {
    if (gameState.level !== prevLevelRef.current) {
      prevLevelRef.current = gameState.level;
      levelStartScoreRef.current = gameStateRef.current.score;
    }
  }, [gameState.level]);

  // --- VOICE & PROVIDER RESOLUTION HELPERS ---
  const resolveVoiceAndProviderForSegment = useCallback(
    (
      seg: ScriptBlock | null,
    ): { voice: TTSVoice | undefined; provider: TTSProvider | undefined } => {
      void registryTick;
      return resolveBlockProviderAndVoice(seg, ttsRegistry);
    },
    [registryTick],
  );

  const activeSegment =
    segments.find((s) => s.id === activeSegmentId) ?? segments[0] ?? null;

  useEffect(() => {
    setActiveAbSlot('A');
    audioCore.transport.setActiveSnapshotSlot('A');
  }, [activeSegmentId, audioCore]);

  const { voice: activeVoice, provider: activeSegmentProvider } = useMemo(
    () => resolveVoiceAndProviderForSegment(activeSegment),
    [activeSegment, resolveVoiceAndProviderForSegment],
  );

  const activePreset =
    presets.find((p) => p.id === activeSegment?.presetId) ?? presets[0];

  const activeDsp: VoiceDspParams = useMemo(() => {
    return getEffectiveBlockDsp(activeSegment, presets);
  }, [activeSegment, presets]);

  const activeEffectChain: EffectChainConfig = useMemo(() => {
    return activeDsp.effectChain
      ? activeDsp.effectChain
      : legacyDspToEffectChainConfig(activeDsp);
  }, [activeDsp]);

  const chainParitySummary = useMemo(
    () =>
      buildChainParitySummary(activeEffectChain, {
        activeSlot: activeAbSlot,
        globalBypass: dspBypass,
      }),
    [activeEffectChain, activeAbSlot, dspBypass],
  );

  // Real PCM clip attached to active segment (either from a PCM TTSProvider or local audio import)
  const activeClip = activeSegment ? clips[activeSegment.id] ?? null : null;

  // Keep a default non-destructive WaveformEditDocument synced whenever a clip's immutable AudioAsset changes
  useEffect(() => {
    setWaveformDocs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [segId, clipItem] of Object.entries(clips)) {
        const existing = next[segId];
        if (!existing || existing.assetId !== clipItem.assetId) {
          const asset = audioCore.buffers.getAsset(clipItem.assetId);
          if (asset && !asset.isDisposed() && asset.length > 0) {
            next[segId] = createDefaultEditDocument(asset);
            changed = true;
          }
        }
      }
      for (const segId of Object.keys(next)) {
        if (!clips[segId]) {
          delete next[segId];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [clips, audioCore]);

  const activeEditDocument: WaveformEditDocument | null = useMemo(() => {
    if (!activeSegment || !activeClip) return null;
    const existing = waveformDocs[activeSegment.id];
    if (existing && existing.assetId === activeClip.assetId) return existing;
    const asset = audioCore.buffers.getAsset(activeClip.assetId);
    if (asset && !asset.isDisposed() && asset.length > 0) {
      return createDefaultEditDocument(asset);
    }
    return null;
  }, [activeSegment, activeClip, waveformDocs, audioCore]);

  // --- CENTRALIZED AUDIO KILL-SWITCH ---
  const stopAllAudio = useCallback(
    (resetOffset = true) => {
      audioCore.multitrack.stop(resetOffset);
      voicePlayerRef.current?.stopAllAudio(resetOffset);
      isPlayingVoiceRef.current = false;
      if (resetOffset) {
        playheadSecRef.current = 0;
      }
      smoothedRmsRef.current = 0;
      setIsPlayingVoice(false);
      setIsPlayingTimeline(false);
      setIsPlayingMultitrack(false);
      setPreviewingVoiceId(null);
      setIsVerifyingExportPlayback(false);
    },
    [audioCore],
  );

  const stopPlayback = useCallback(() => {
    stopAllAudio(true);
  }, [stopAllAudio]);

  useEffect(() => {
    if (!isPageVisible) {
      stopAllAudio(false);
    }
  }, [isPageVisible, stopAllAudio]);

  const markProjectDirty = useCallback(() => {
    if (!suppressDirtyRef.current) {
      setIsProjectDirty(true);
    }
  }, []);

  /**
   * Records a lightweight command modifying `segments` (ZERO PCM duplication).
   * Stores only immutable metadata clones of `ScriptBlock[]` & `activeSegmentId`.
   */
  const recordSegmentsCommand = useCallback(
    (
      label: string,
      category: StudioCommandCategory,
      beforeBlocks: ScriptBlock[],
      afterBlocks: ScriptBlock[],
      opts?: {
        beforeActiveId?: string;
        afterActiveId?: string;
        mergeKey?: string;
        mergeWindowMs?: number;
      },
    ) => {
      const snapBefore = {
        blocks: cloneScriptBlocks(beforeBlocks),
        activeId: opts?.beforeActiveId ?? activeSegmentId,
      };
      const snapAfter = {
        blocks: cloneScriptBlocks(afterBlocks),
        activeId: opts?.afterActiveId ?? activeSegmentId,
      };
      commandHistory.record(
        createSnapshotCommand({
          label,
          category,
          before: snapBefore,
          after: snapAfter,
          mergeKey: opts?.mergeKey,
          mergeWindowMs: opts?.mergeWindowMs,
          apply: (snap) => {
            setSegments(cloneScriptBlocks(snap.blocks));
            if (snap.blocks.some((b) => b.id === snap.activeId)) {
              setActiveSegmentId(snap.activeId);
            } else if (snap.blocks[0]) {
              setActiveSegmentId(snap.blocks[0].id);
            }
            markProjectDirty();
          },
        }),
      );
      markProjectDirty();
    },
    [commandHistory, activeSegmentId, markProjectDirty],
  );

  // --- PROJECT DOCUMENT BUILDER, BINARY PERSISTENCE & HYDRATION (ZERO BASE64, ZERO NEURAL AUTO-DOWNLOAD) ---
  const buildLiveAudioAssetRefs = useCallback((): ProjectAudioAssetRef[] => {
    const refs: ProjectAudioAssetRef[] = [];
    const seen = new Set<string>();
    const now = Date.now();

    const clipByAssetId = new Map<string, SynthesizedClip>();
    for (const c of Object.values(clipsRef.current)) {
      if (c?.assetId) clipByAssetId.set(c.assetId, c);
    }

    const referencedIds = new Set<string>();
    for (const c of Object.values(clipsRef.current)) {
      if (c?.assetId) referencedIds.add(c.assetId);
    }
    for (const b of segmentsRef.current) {
      if (b.audioAssetId) referencedIds.add(b.audioAssetId);
    }
    for (const mc of multitrackProjectRef.current.clips) {
      if (mc.assetId) referencedIds.add(mc.assetId);
    }

    for (const assetId of referencedIds) {
      if (seen.has(assetId)) continue;
      seen.add(assetId);
      const asset = audioCore.buffers.getAsset(assetId);
      const clipMeta = clipByAssetId.get(assetId);
      if (asset && !asset.isDisposed() && asset.length > 0) {
        const meta = asset.getOriginalMetadata();
        refs.push({
          assetId: asset.id,
          name: clipMeta?.sourceFileName || clipMeta?.voiceName || asset.name || asset.id,
          origin:
            clipMeta?.audioState ??
            (asset.origin === 'generated' ? 'generated' : 'imported'),
          sampleRate: asset.sampleRate,
          numberOfChannels: asset.numberOfChannels,
          length: asset.length,
          durationSec: asset.durationSec,
          // Exact 32-bit float WAV binary payload size (44 header + 4 bytes/sample/ch)
          byteLength: 44 + asset.length * asset.numberOfChannels * 4,
          mimeType: 'audio/wav',
          sourceFileName: clipMeta?.sourceFileName ?? meta.sourceFileName,
          formatLabel: clipMeta?.formatLabel ?? meta.formatLabel ?? 'WAV32',
          originalChannels:
            clipMeta?.originalChannels ??
            meta.originalChannels ??
            asset.numberOfChannels,
          fileSizeBytes: clipMeta?.fileSizeBytes ?? meta.fileSizeBytes,
          providerId: clipMeta?.providerId,
          providerName: clipMeta?.providerName ?? meta.providerLabel,
          modelId: clipMeta?.modelId,
          voiceId: clipMeta?.voiceId,
          voiceName: clipMeta?.voiceName ?? meta.voiceLabel,
          backendLabel: clipMeta?.backendLabel,
          isNeuralTts: clipMeta?.isNeuralTts,
          createdAt: asset.createdAt || now,
          updatedAt: now,
        });
      }
    }
    return refs;
  }, [audioCore]);

  const buildCurrentProjectDocument = useCallback(
    (overrides?: {
      id?: string;
      name?: string;
      description?: string;
      updatedAt?: number;
      lastOpenedAt?: number;
    }): VoiceForgeProjectDocument => {
      const now = overrides?.updatedAt ?? Date.now();
      const blocks = cloneScriptBlocks(segmentsRef.current);
      const audioAssets = buildLiveAudioAssetRefs();
      const ttsProviderRefs = extractTtsProviderRefs({
        blocks,
        audioAssets,
        registry: ttsRegistry,
      });

      const clonedWaveDocs: Record<string, WaveformEditDocument> = {};
      for (const [blkId, wd] of Object.entries(waveformDocsRef.current)) {
        clonedWaveDocs[blkId] = cloneEditDocument(wd);
      }

      const clonedAbSlots: Record<
        string,
        { A: EffectChainConfig; B: EffectChainConfig }
      > = {};
      for (const [blkId, pair] of Object.entries(abSlotsRef.current)) {
        clonedAbSlots[blkId] = {
          A: cloneEffectChainConfig(pair.A),
          B: cloneEffectChainConfig(pair.B),
        };
      }

      return {
        schemaVersion: PROJECT_SCHEMA_VERSION,
        id: overrides?.id ?? projectId,
        name: (overrides?.name ?? projectName).trim() || 'Proyecto Timbre TTS',
        description: overrides?.description ?? projectDescription,
        createdAt: projectCreatedAt,
        updatedAt: now,
        lastOpenedAt: overrides?.lastOpenedAt ?? now,
        script: {
          blocks,
          activeBlockId: activeSegmentId || blocks[0]?.id || '',
          viewMode: scriptViewMode,
          pronunciationDictionary: pronunciationRules.map((r) => ({ ...r })),
        },
        audioAssets,
        waveformEditDocs: clonedWaveDocs,
        multitrack: cloneMultitrackProject(multitrackProjectRef.current),
        effects: {
          activeSlot: activeAbSlot,
          globalBypass: dspBypass,
          abSlotsByBlock: clonedAbSlots,
          assistLimiterOn: assistOnRef.current,
        },
        presets: {
          customPresets: presetStore.getUserPresetsSnapshot(),
          activeMasteringPresetId,
          activeMasteringConfig: { ...activeMasteringConfig },
        },
        preferences: {
          ...studioPreferences,
          exportSampleRate,
          exportNormalize,
          exportIncludeRms,
          scriptFontSize,
        },
        ttsProviderRefs,
        activeProviderId: activeProvider?.id ?? 'web_speech',
        providerInitOptions: { ...providerOptions },
      };
    },
    [
      buildLiveAudioAssetRefs,
      projectId,
      projectName,
      projectDescription,
      projectCreatedAt,
      activeSegmentId,
      scriptViewMode,
      pronunciationRules,
      activeAbSlot,
      dspBypass,
      presetStore,
      activeMasteringPresetId,
      activeMasteringConfig,
      studioPreferences,
      exportSampleRate,
      exportNormalize,
      exportIncludeRms,
      scriptFontSize,
      activeProvider,
      providerOptions,
    ],
  );

  const persistLiveAudioAssetsToDb = useCallback(
    async (doc: VoiceForgeProjectDocument): Promise<ProjectAudioAssetRef[]> => {
      const updatedRefs: ProjectAudioAssetRef[] = [];
      const refById = new Map<string, ProjectAudioAssetRef>();
      for (const r of doc.audioAssets) refById.set(r.assetId, r);

      const ids = Array.from(collectReferencedAssetIds(doc));
      for (const assetId of ids) {
        const ref = refById.get(assetId);
        const liveAsset = audioCore.buffers.getAsset(assetId);
        if (liveAsset && !liveAsset.isDisposed() && liveAsset.length > 0) {
          const savedRef = await saveAudioAssetToDb(liveAsset, ref);
          if (savedRef) {
            updatedRefs.push(savedRef);
            continue;
          }
        }
        if (ref) updatedRefs.push(ref);
      }
      return updatedRefs;
    },
    [audioCore],
  );

  const hydrateClipFromExistingAsset = useCallback(
    async (
      block: ScriptBlock,
      asset: AudioAsset,
      ref: ProjectAudioAssetRef | undefined,
      effDsp: VoiceDspParams,
      segEditDoc?: WaveformEditDocument | null,
    ): Promise<SynthesizedClip> => {
      const audioState: 'imported' | 'generated' =
        ref?.origin ??
        (block.audioOrigin === 'imported'
          ? 'imported'
          : asset.origin === 'generated'
            ? 'generated'
            : 'imported');
      const applySpeedTimeStretch = audioState === 'imported';
      const rendered = await audioCore.renderer.renderAsset(asset, {
        dsp: toAudioDspParams(effDsp, assistOnRef.current),
        bypassDsp: false,
        targetSampleRate: asset.sampleRate,
        editDocument: segEditDoc ?? null,
        applySpeedTimeStretch,
        microFadeMs: 2,
      });
      const dryAnalysis = audioCore.analyzer.analyze(asset);
      const wetAnalysis = rendered.analysis;
      const clipThreshold = getConfig('clippingThresholdDb');
      const meta = asset.getOriginalMetadata();

      return {
        assetId: asset.id,
        segmentId: block.id,
        source: audioState === 'imported' ? 'imported_audio' : 'tts_provider',
        audioState,
        origin: audioState === 'imported' ? 'imported' : 'tts',
        isNeuralTts:
          audioState === 'imported' ? false : Boolean(ref?.isNeuralTts),
        providerId:
          ref?.providerId ??
          block.providerId ??
          (audioState === 'imported' ? 'local_file_attachment' : 'saved_audio'),
        providerName:
          ref?.providerName ??
          meta.providerLabel ??
          (audioState === 'imported' ? 'Audio local adjunto' : 'Audio guardado'),
        modelId: audioState === 'imported' ? undefined : ref?.modelId,
        voiceId: ref?.voiceId ?? block.voiceId ?? asset.id,
        voiceName:
          ref?.voiceName ??
          meta.voiceLabel ??
          ref?.sourceFileName ??
          asset.name,
        backendLabel:
          ref?.backendLabel ??
          (audioState === 'imported'
            ? `Audio importado (${ref?.formatLabel ?? 'WAV'})`
            : 'PCM guardado en IndexedDB'),
        sampleRate: asset.sampleRate,
        durationSec: rendered.durationSec || asset.durationSec,
        dryPcm: asset.getMonoPreviewPcm(),
        wetPcm: rendered.monoPcm,
        dryPeakDb: dryAnalysis.peakDb,
        wetPeakDb: wetAnalysis.peakDb,
        wetRmsDb: wetAnalysis.rmsDb,
        isClipping: wetAnalysis.peakDb > clipThreshold,
        rmsEnvelope: audioCore.analyzer.extractRmsEnvelope(
          rendered.monoPcm,
          asset.sampleRate,
          60,
        ),
        dryPeaks: audioCore.analyzer.extractWaveformPeaks(asset, 420),
        wetPeaks: audioCore.analyzer.extractWaveformPeaks(rendered.monoPcm, 420),
        engineLabel: `${ref?.providerName ?? 'IndexedDB'} · ${ref?.backendLabel ?? 'PCM'}`,
        elapsedMs: 1,
        chunkCount: 1,
        generatedAt: ref?.updatedAt ?? Date.now(),
        importedFilename: ref?.sourceFileName ?? meta.sourceFileName,
        sourceFileName: ref?.sourceFileName ?? meta.sourceFileName,
        formatLabel: ref?.formatLabel ?? meta.formatLabel,
        originalChannels: ref?.originalChannels ?? asset.numberOfChannels,
        fileSizeBytes: ref?.fileSizeBytes ?? ref?.byteLength,
      };
    },
    [audioCore],
  );

  const hydrateProjectDocumentIntoStudio = useCallback(
    async (
      doc: VoiceForgeProjectDocument,
      options?: { markDirty?: boolean; silentToast?: boolean },
    ) => {
      stopAllAudio(true);
      suppressDirtyRef.current = true;
      try {
        commandHistory.clear();
        multitrackDragBaseRef.current = null;

        // 1. Merge custom presets snapshot from project across all 4 categories
        if (doc.presets.customPresets.length > 0) {
          presetStore.mergeProjectPresetsSnapshot(doc.presets.customPresets);
        }
        const catalogForHydration = presetStore
          .getPresetsByCategory('processing')
          .map(processingPresetToLegacyVocalPreset);
        const effPresetCatalog =
          catalogForHydration.length > 0
            ? catalogForHydration
            : BUILT_IN_PRESETS;

        // 2. Hydrate ALL referenced binary audio blobs straight into AudioCore.buffers (ZERO TTS downloads!)
        const refById = new Map<string, ProjectAudioAssetRef>();
        for (const r of doc.audioAssets) refById.set(r.assetId, r);

        const allAssetIds = Array.from(collectReferencedAssetIds(doc));
        const hydratedAssets = new Map<string, AudioAsset>();
        let missingCount = 0;

        for (const aid of allAssetIds) {
          try {
            const loaded = await hydrateAudioAssetFromDb(
              aid,
              audioCore,
              refById.get(aid),
            );
            if (loaded && !loaded.isDisposed() && loaded.length > 0) {
              hydratedAssets.set(aid, loaded);
            } else {
              missingCount += 1;
            }
          } catch {
            missingCount += 1;
          }
        }

        // 3. Reconstruct SynthesizedClip previews & audio statuses for script blocks with hydrated PCM
        const nextClips: Record<string, SynthesizedClip> = {};
        const nextStatuses: Record<string, SegmentAudioStatus> = {};
        const hydratedBlocks: ScriptBlock[] = [];

        for (const rawBlock of doc.script.blocks) {
          const blk = cloneScriptBlock(rawBlock);
          const asset = blk.audioAssetId
            ? hydratedAssets.get(blk.audioAssetId)
            : undefined;
          if (asset && blk.audioAssetId) {
            const ref = refById.get(blk.audioAssetId);
            const effDsp = getEffectiveBlockDsp(blk, effPresetCatalog);
            const segDoc = doc.waveformEditDocs[blk.id] ?? null;
            const clip = await hydrateClipFromExistingAsset(
              blk,
              asset,
              ref,
              effDsp,
              segDoc,
            );
            nextClips[blk.id] = clip;
            nextStatuses[blk.id] = {
              state: clip.audioState,
              sourceLabel:
                clip.audioState === 'imported'
                  ? clip.sourceFileName || clip.voiceName
                  : clip.providerName,
              updatedAt: clip.generatedAt,
            };
            blk.audioOrigin = clip.audioState;
            blk.generationState = clip.audioState;
            blk.realDurationSec = clip.durationSec;
          } else if (blk.audioAssetId) {
            blk.audioAssetId = null;
            blk.audioOrigin = null;
            blk.generationState = 'idle';
            blk.realDurationSec = null;
          }
          hydratedBlocks.push(blk);
        }

        // 4. Apply full project state across Script, Waveform, Multitrack, Mixer, Effects, Presets, Preferences
        setProjectId(doc.id);
        setProjectName(doc.name);
        setProjectDescription(doc.description || '');
        setProjectCreatedAt(doc.createdAt);
        setLastSavedAt(doc.updatedAt);
        setSegments(hydratedBlocks);
        setActiveSegmentId(
          hydratedBlocks.some((b) => b.id === doc.script.activeBlockId)
            ? doc.script.activeBlockId
            : hydratedBlocks[0]?.id ?? '',
        );
        setScriptViewMode(doc.script.viewMode);
        setPronunciationRules(doc.script.pronunciationDictionary);
        savePronunciationDictionary(doc.script.pronunciationDictionary);
        setClips(nextClips);
        setSegmentAudioStatus(nextStatuses);
        setWaveformDocs(doc.waveformEditDocs);
        setMultitrackProject(cloneMultitrackProject(doc.multitrack));
        setAbSlotsBySegment(doc.effects.abSlotsByBlock);
        setActiveAbSlot(doc.effects.activeSlot);
        audioCore.transport.setActiveSnapshotSlot(doc.effects.activeSlot);
        setDspBypass(doc.effects.globalBypass);
        setAssistOn(doc.effects.assistLimiterOn);
        assistOnRef.current = doc.effects.assistLimiterOn;
        setActiveMasteringPresetId(doc.presets.activeMasteringPresetId);
        setActiveMasteringConfig({ ...doc.presets.activeMasteringConfig });
        setExportSampleRate(doc.preferences.exportSampleRate);
        setExportNormalize(doc.preferences.exportNormalize);
        setExportIncludeRms(doc.preferences.exportIncludeRms);
        setScriptFontSize(doc.preferences.scriptFontSize);

        const cleanPrefs = saveStudioPreferences({
          localBackendUrl: doc.preferences.localBackendUrl,
          localBackendTimeoutMs: doc.preferences.localBackendTimeoutMs,
          localBackendPollIntervalMs:
            doc.preferences.localBackendPollIntervalMs,
          localBackendPreferAsync: doc.preferences.localBackendPreferAsync,
        });
        setStudioPreferences(cleanPrefs);
        localBackendProvider.configure({
          baseUrl: cleanPrefs.localBackendUrl,
          timeoutMs: cleanPrefs.localBackendTimeoutMs,
          pollIntervalMs: cleanPrefs.localBackendPollIntervalMs,
          preferAsync: cleanPrefs.localBackendPreferAsync,
        });

        if (Object.keys(doc.providerInitOptions).length > 0) {
          setProviderOptions((prev) => ({
            ...prev,
            ...doc.providerInitOptions,
          }));
        }

        // Only switch activeProvider if it is ALREADY ready (ZERO automatic downloads!)
        if (doc.activeProviderId) {
          const p = ttsRegistry.getProvider(doc.activeProviderId);
          if (p && p.getStatus() === 'ready') {
            ttsRegistry.setActiveProvider(p.id);
          }
        }

        setSelectionSec(null);
        setLastExportSummary(null);
        setExportDecodeProof(null);
        setIsProjectDirty(Boolean(options?.markDirty));

        // 5. Calm, non-blocking Spanish notice if any referenced TTS provider is unavailable
        const unavailableProviders: string[] = [];
        for (const ref of doc.ttsProviderRefs) {
          if (
            ref.providerId === 'development_audio' ||
            ref.providerId === 'dev_audio_provider'
          ) {
            continue;
          }
          const p = ttsRegistry.getProvider(ref.providerId);
          const state = p ? p.getEngineState() : 'not_installed';
          if (state !== 'available') {
            unavailableProviders.push(
              `${ref.providerName} (${tRef.current(`engine.${state}` as 'engine.available' | 'engine.disconnected' | 'engine.not_installed')})`,
            );
          }
        }
        if (unavailableProviders.length > 0) {
          setMissingProviderNotice(
            trRef.current(
              `Este proyecto referencia ${unavailableProviders.join(', ')}. Todos los audios, efectos y pistas están disponibles para editar y exportar.`,
              `This project references ${unavailableProviders.join(', ')}. All audio clips, effects, and tracks remain available to edit and export.`,
              `此项目引用了 ${unavailableProviders.join('、')}。所有音频片段、效果和轨道仍可正常编辑和导出。`,
              `このプロジェクトは ${unavailableProviders.join('、')} を参照しています。すべての音声クリップ・エフェクト・トラックはそのまま編集・書き出しできます。`,
              `이 프로젝트는 ${unavailableProviders.join(', ')}을(를) 참조합니다. 모든 오디오 클립, 효과 및 트랙은 그대로 편집하고 내보낼 수 있습니다.`,
              `Этот проект ссылается на ${unavailableProviders.join(', ')}. Все аудиоклипы, эффекты и дорожки по-прежнему доступны для редактирования и экспорта.`,
            ),
          );
        } else {
          setMissingProviderNotice(null);
        }

        await setLastActiveProjectId(doc.id);
        const touchedDoc: VoiceForgeProjectDocument = {
          ...doc,
          lastOpenedAt: Date.now(),
        };
        await saveProjectToDb(touchedDoc);

        if (!options?.silentToast) {
          const audioNote =
            hydratedAssets.size > 0
              ? ` · ${hydratedAssets.size} audio(s) binario(s) cargados`
              : '';
          const missNote =
            missingCount > 0 ? ` · ${missingCount} audio(s) no encontrados` : '';
          showToast(
            `Proyecto «${doc.name}» abierto${audioNote}${missNote}.`,
            missingCount > 0 ? 'warn' : 'ok',
          );
        }
      } finally {
        suppressDirtyRef.current = false;
      }
    },
    [
      stopAllAudio,
      commandHistory,
      presetStore,
      audioCore,
      hydrateClipFromExistingAsset,
      showToast,
    ],
  );

  const refreshProjectsAndStorage = useCallback(async () => {
    const protectedIds = [
      ...Object.values(clipsRef.current)
        .map((c) => c.assetId)
        .filter(Boolean),
      ...multitrackProjectRef.current.clips
        .map((c) => c.assetId)
        .filter(Boolean),
    ];
    const [list, diag] = await Promise.all([
      listProjectsFromDb(),
      getStorageDiagnostics(protectedIds),
    ]);
    setRecentProjects(list);
    setStorageDiagnostics(diag);
  }, []);

  // Startup hydration from IndexedDB `voiceforge-studio-db` + Session Recovery check (ZERO neural downloads!)
  const hydrateStartupRef = useRef(hydrateProjectDocumentIntoStudio);
  hydrateStartupRef.current = hydrateProjectDocumentIntoStudio;
  const refreshProjectsRef = useRef(refreshProjectsAndStorage);
  refreshProjectsRef.current = refreshProjectsAndStorage;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const migratedLegacy = await migrateLegacyProjectIfNeeded();
        const [lastId, list, autosaves] = await Promise.all([
          getLastActiveProjectId(),
          listProjectsFromDb(),
          listAutosaveSnapshots(),
        ]);
        if (cancelled) return;
        setRecentProjects(list);

        let initialDoc: VoiceForgeProjectDocument | null = migratedLegacy;
        if (!initialDoc && lastId) {
          initialDoc = await getProjectFromDb(lastId);
        }
        if (!initialDoc && list.length > 0) {
          initialDoc = await getProjectFromDb(list[0].id);
        }
        if (cancelled) return;

        if (initialDoc) {
          await hydrateStartupRef.current(initialDoc, {
            markDirty: false,
            silentToast: true,
          });
        }

        // Check for an unrecovered autosave snapshot newer than the last explicit save
        if (!cancelled && autosaves.length > 0) {
          const newest = autosaves[0];
          const savedProject = await getProjectFromDb(newest.projectId);
          const lastExplicitSave = savedProject?.updatedAt ?? newest.baseSavedAt;
          if (newest.savedAt > lastExplicitSave + 1200) {
            setPendingRecoverySnapshot(newest);
          }
        }
      } finally {
        if (!cancelled) {
          startupHydratedRef.current = true;
          void refreshProjectsRef.current();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeSelectionRange: PlaybackSelectionRange | null = useMemo(() => {
    if (!activeClip || !selectionSec) return null;
    const maxDur = activeEditDocument
      ? getDocumentDurationSec(activeEditDocument)
      : activeClip.durationSec;
    const startSec = clamp(selectionSec.startSec, 0, maxDur);
    const endSec = clamp(selectionSec.endSec, startSec, maxDur);
    if (endSec - startSec < 0.015) return null;
    return { startSec, endSec };
  }, [activeClip, selectionSec, activeEditDocument]);

  // Resolve independent per-clip audio state ('imported' | 'generated' | 'synthesis_error' | null)
  const getSegmentAudioState = useCallback(
    (segmentId: string): ClipAudioState | null => {
      const tracked = segmentAudioStatus[segmentId];
      if (tracked?.state === 'synthesis_error') return 'synthesis_error';
      const clip = clips[segmentId];
      if (clip) return clip.audioState;
      return tracked?.state ?? null;
    },
    [clips, segmentAudioStatus],
  );

  const activeClipAudioState: ClipAudioState | null = activeSegment
    ? getSegmentAudioState(activeSegment.id)
    : null;
  const activeClipAudioError: string | null =
    activeSegment &&
    segmentAudioStatus[activeSegment.id]?.state === 'synthesis_error'
      ? segmentAudioStatus[activeSegment.id]?.errorMessage ??
        tr(
          'No se pudo sintetizar este segmento.',
          'Could not synthesize this segment.',
        )
      : null;

  // Segment operates in live-speech mode only when NO PCM clip is attached and provider does not output PCM
  const isSegmentLiveSpeechOnly = useCallback(
    (seg: ScriptBlock): boolean => {
      if (clips[seg.id]) return false;
      const { provider } = resolveVoiceAndProviderForSegment(seg);
      return Boolean(provider && !provider.capabilities.outputsPcmBuffer);
    },
    [clips, resolveVoiceAndProviderForSegment],
  );

  const isActiveLiveSpeechOnly = useMemo(() => {
    if (!activeSegment) return false;
    return isSegmentLiveSpeechOnly(activeSegment);
  }, [activeSegment, isSegmentLiveSpeechOnly]);

  const activeEstimatedDurationSec = useMemo(() => {
    if (!activeSegment) return 0;
    if (activeEditDocument && activeEditDocument.regions.length > 0) {
      return getDocumentDurationSec(activeEditDocument);
    }
    if (activeClip) return activeClip.durationSec;
    if (isActiveLiveSpeechOnly) {
      return getWebSpeechDurationSec(
        activeSegment.text,
        activeDsp.rate,
        activeVoice?.systemVoiceURI,
      );
    }
    return estimateDialogueDurationSec(activeSegment.text, activeDsp.rate);
  }, [
    activeSegment,
    activeEditDocument,
    activeClip,
    activeDsp.rate,
    isActiveLiveSpeechOnly,
    activeVoice?.systemVoiceURI,
    speechDurationVersion,
  ]);

  // Any provider currently initializing or synthesizing (for inline status banners)
  const busyProviderInfo = useMemo(() => {
    for (const p of providers) {
      const detail = providerSnapshots[p.id] ?? p.getStatusDetail();
      if (detail.status === 'initializing' || detail.isSynthesizing) {
        return { provider: p, detail };
      }
    }
    return null;
  }, [providers, providerSnapshots]);

  // Independent Engine/Provider state badge (never conflated with clip audio state)
  const focusProvider = activeSegmentProvider ?? activeProvider;

  // Non-blocking error strip: only surface inline error for the focused/active provider
  const errorProviderInfo = useMemo(() => {
    if (!focusProvider) return null;
    const detail =
      providerSnapshots[focusProvider.id] ?? focusProvider.getStatusDetail();
    if (detail.error) {
      return { provider: focusProvider, detail };
    }
    return null;
  }, [focusProvider, providerSnapshots]);
  const focusEngineState: EngineAvailabilityState = useMemo(() => {
    if (!focusProvider) return 'not_installed';
    const detail =
      providerSnapshots[focusProvider.id] ?? focusProvider.getStatusDetail();
    return detail.engineState;
  }, [focusProvider, providerSnapshots]);

  const providerStatusBadge = useMemo<{
    loading: boolean;
    tone: 'ok' | 'warn' | 'err';
    engineState: EngineAvailabilityState;
    shortLabel: string;
    label: string;
  }>(() => {
    if (busyProviderInfo) {
      const { provider, detail } = busyProviderInfo;
      if (detail.status === 'initializing') {
        const pct = Math.round(detail.downloadProgress?.percent ?? 0);
        const isDownload = provider.capabilities.requiresModelDownload;
        return {
          loading: true,
          tone: 'warn',
          engineState: detail.engineState,
          shortLabel: isDownload ? `Descargando ${pct}%` : 'Conectando...',
          label: isDownload
            ? `Inicializando ${provider.name} (${pct}%)`
            : `Conectando con ${provider.name}...`,
        };
      }
      if (detail.isSynthesizing) {
        const sp = detail.synthesizingProgress;
        const pctSuffix =
          typeof sp?.percent === 'number' && sp.percent > 0
            ? `${Math.round(sp.percent)}%`
            : sp
              ? `${sp.chunkIndex}/${sp.totalChunks}`
              : '...';
        return {
          loading: true,
          tone: 'ok',
          engineState: detail.engineState,
          shortLabel: `Sintetizando ${pctSuffix}`,
          label: `${provider.name} sintetizando${sp?.message ? ` · ${sp.message}` : detail.backend ? ` · ${detail.backend}` : ''}`,
        };
      }
    }

    if (focusProvider) {
      const detail =
        providerSnapshots[focusProvider.id] ?? focusProvider.getStatusDetail();
      const stateLabel = ENGINE_STATE_LABELS[detail.engineState];
      if (detail.error) {
        return {
          loading: false,
          tone: 'err',
          engineState: detail.engineState,
          shortLabel: stateLabel,
          label: `${stateLabel} · ${focusProvider.name}`,
        };
      }
      if (detail.engineState === 'available') {
        return {
          loading: false,
          tone: 'ok',
          engineState: detail.engineState,
          shortLabel: stateLabel,
          label: `${stateLabel} · ${focusProvider.name}`,
        };
      }
      if (detail.engineState === 'disconnected') {
        return {
          loading: false,
          tone: 'warn',
          engineState: detail.engineState,
          shortLabel: stateLabel,
          label: `${stateLabel} · ${focusProvider.name}`,
        };
      }
      return {
        loading: false,
        tone: 'warn',
        engineState: detail.engineState,
        shortLabel: stateLabel,
        label: `${stateLabel} · ${focusProvider.name}`,
      };
    }

    return {
      loading: false,
      tone: 'warn',
      engineState: 'not_installed' as EngineAvailabilityState,
      shortLabel: ENGINE_STATE_LABELS.not_installed,
      label: ENGINE_STATE_LABELS.not_installed,
    };
  }, [busyProviderInfo, focusProvider, providerSnapshots]);

  // Compute timeline layout (start/duration for every block, honoring pauseBeforeMs + pauseAfterMs)
  const timelineLayout = useMemo(() => {
    let cursor = 0;
    const items = segments.map((seg, idx) => {
      const clip = clips[seg.id];
      const liveOnly = !clip && isSegmentLiveSpeechOnly(seg);
      const { voice } = resolveVoiceAndProviderForSegment(seg);
      const segDsp = getEffectiveBlockDsp(seg, presets);
      const segDoc = clip ? waveformDocs[seg.id] : undefined;
      const dur = clip
        ? segDoc && segDoc.assetId === clip.assetId && segDoc.regions.length > 0
          ? getDocumentDurationSec(segDoc)
          : clip.durationSec
        : liveOnly
          ? getWebSpeechDurationSec(
              seg.text,
              segDsp.rate,
              voice?.systemVoiceURI,
            )
          : estimateDialogueDurationSec(seg.text, segDsp.rate);
      cursor += Math.max(0, seg.pauseBeforeMs / 1000);
      const startSec = cursor;
      const pauseSec = Math.max(0, seg.pauseAfterMs / 1000);
      cursor += dur + pauseSec;
      return {
        index: idx,
        segment: seg,
        clip: clip ?? null,
        isLiveOnly: liveOnly,
        startSec,
        durationSec: dur,
        endSec: startSec + dur,
      };
    });
    const totalSec = Math.max(5, cursor);
    return { items, totalSec };
  }, [
    segments,
    clips,
    waveformDocs,
    presets,
    isSegmentLiveSpeechOnly,
    resolveVoiceAndProviderForSegment,
    speechDurationVersion,
  ]);

  const activeTimelineItem = useMemo(
    () =>
      timelineLayout.items.find((it) => it.segment.id === activeSegment?.id) ??
      timelineLayout.items[0] ??
      null,
    [timelineLayout, activeSegment],
  );

  const getEffectiveDspForSegment = useCallback(
    (seg: ScriptBlock): VoiceDspParams => {
      return getEffectiveBlockDsp(seg, presets);
    },
    [presets],
  );

  // --- EXPLICIT PROVIDER INITIALIZATION, CANCELLATION & DISPOSAL ---
  const handleInitializeProvider = useCallback(
    async (
      providerId: string,
      overrideParams?: Record<string, string | number>,
    ): Promise<boolean> => {
      const provider = ttsRegistry.getProvider(providerId);
      if (!provider) return false;

      const mergedParams = {
        ...(providerOptions[providerId] ?? {}),
        ...(overrideParams ?? {}),
      };
      if (overrideParams) {
        setProviderOptions((prev) => ({
          ...prev,
          [providerId]: mergedParams,
        }));
      }

      try {
        await provider.initialize({
          device:
            typeof mergedParams.device === 'string'
              ? mergedParams.device
              : undefined,
          dtype:
            typeof mergedParams.dtype === 'string'
              ? mergedParams.dtype
              : undefined,
          params: mergedParams,
        });

        const detail = provider.getStatusDetail();
        if (detail.status === 'ready') {
          ttsRegistry.setActiveProvider(provider.id);
          gameAudio.playConfirmSelect();
          showToast(
            `${provider.name} listo${detail.backend ? ` (${detail.backend})` : ''} · ${provider.getVoices().length} voces.`,
            'ok',
          );
          return true;
        }
        return false;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        gameAudio.playErrorBuzz();
        showToast(msg, 'err');
        return false;
      }
    },
    [providerOptions, showToast],
  );

  const handleCancelProvider = useCallback(
    (providerId?: string) => {
      batchCancelRef.current = true;
      if (batchAbortControllerRef.current) {
        batchAbortControllerRef.current.abort();
        batchAbortControllerRef.current = null;
      }
      setIsBatchGenerating(false);
      setBatchProgress(null);
      if (providerId) {
        ttsRegistry.getProvider(providerId)?.cancel();
      } else {
        for (const p of ttsRegistry.listProviders()) {
          if (p.capabilities.supportsCancellation) {
            p.cancel();
          }
        }
      }
      setSegments((prev) =>
        prev.map((b) =>
          b.generationState === 'generating'
            ? {
                ...b,
                generationState: b.audioOrigin ?? 'idle',
              }
            : b,
        ),
      );
      gameAudio.playCrispClick();
      showToast(
        trRef.current(
          'Síntesis cancelada.',
          'Generation cancelled.',
          '已取消生成。',
          '音声生成をキャンセルしました。',
          '음성 생성이 취소되었습니다.',
          'Генерация отменена.',
        ),
        'warn',
      );
    },
    [showToast],
  );

  const handleDisposeProvider = useCallback(
    async (providerId: string) => {
      stopAllAudio(true);
      const provider = ttsRegistry.getProvider(providerId);
      if (!provider) return;
      if (provider.disconnect) {
        await provider.disconnect();
      } else {
        await provider.dispose();
      }
      gameAudio.playCrispClick();
      showToast(
        `Motor desconectado: ${provider.name}. Puedes reconectarlo cuando desees.`,
        'warn',
      );
    },
    [stopAllAudio, showToast],
  );

  const handleCheckProviderAvailability = useCallback(
    async (providerId: string): Promise<TTSAvailabilityCheckResult | null> => {
      const provider = ttsRegistry.getProvider(providerId);
      if (!provider || !provider.capabilities.canCheckAvailability) return null;
      const res = await provider.checkAvailability();
      if (res.error) {
        gameAudio.playErrorBuzz();
        showToast(`${provider.name}: ${res.summary}`, 'warn');
      } else {
        gameAudio.playCrispClick();
        showToast(`${provider.name}: ${res.summary}`, 'ok');
      }
      return res;
    },
    [showToast],
  );

  const handleRefreshProviderCatalog = useCallback(
    async (providerId: string): Promise<TTSCatalogRefreshResult | null> => {
      const provider = ttsRegistry.getProvider(providerId);
      if (!provider || !provider.capabilities.canRefreshCatalog) return null;
      const res = await provider.refreshCatalog();
      if (res.error) {
        gameAudio.playErrorBuzz();
        showToast(`${provider.name}: ${res.summary}`, 'err');
      } else {
        gameAudio.playConfirmSelect();
        showToast(`${provider.name}: ${res.summary}`, 'ok');
      }
      return res;
    },
    [showToast],
  );

  const handleUpdateProviderConfig = useCallback(
    async (providerId: string, config: Record<string, unknown>) => {
      const provider = ttsRegistry.getProvider(providerId);
      if (!provider || !provider.capabilities.supportsConfig) return;
      await provider.updateConfig(config);
      const saved = saveProviderConfigPreference(
        providerId,
        provider.getConfig(),
      );
      setStudioPreferences(saved);
      gameAudio.playConfirmSelect();
      showToast(`Configuración guardada para ${provider.name}.`, 'ok');
    },
    [showToast],
  );

  const handleUpdateGlobalExecutionPrefs = useCallback(
    (patch: {
      executionAcceleration?: ExecutionAccelerationPreference;
      preferWebWorker?: boolean;
    }) => {
      const saved = saveStudioPreferences(patch);
      setStudioPreferences(saved);

      // Propagate global execution preferences agnostically to any provider whose schema declares matching execution keys
      for (const provider of ttsRegistry.listProviders()) {
        if (!provider.capabilities.supportsConfig) continue;
        const schema = provider.getConfigSchema();
        const providerPatch: Record<string, unknown> = {};
        if (
          patch.executionAcceleration !== undefined &&
          schema.some((f) => f.group === 'execution' && f.key === 'device')
        ) {
          providerPatch.device = patch.executionAcceleration;
        }
        if (
          patch.preferWebWorker !== undefined &&
          schema.some((f) => f.group === 'execution' && f.key === 'useWorker')
        ) {
          providerPatch.useWorker = patch.preferWebWorker;
        }
        if (Object.keys(providerPatch).length > 0) {
          void provider.updateConfig(providerPatch);
          saveProviderConfigPreference(provider.id, provider.getConfig());
        }
      }
      setStudioPreferences(loadStudioPreferences());
      showToast('Preferencias de ejecución actualizadas.', 'ok');
    },
    [showToast],
  );

  const handleUpdateStudioPrefs = useCallback(
    (patch: Partial<StudioPreferences>) => {
      const saved = saveStudioPreferences(patch);
      setStudioPreferences(saved);
      if (patch.scriptFontSize) {
        setScriptFontSize(patch.scriptFontSize);
      }
      if (
        patch.exportSampleRate === 24000 ||
        patch.exportSampleRate === 44100 ||
        patch.exportSampleRate === 48000
      ) {
        setExportSampleRate(patch.exportSampleRate);
        setActiveMasteringConfig((prev) => ({
          ...prev,
          sampleRate: patch.exportSampleRate as 24000 | 44100 | 48000,
        }));
      }
      if (patch.exportBitDepth === 16 || patch.exportBitDepth === 32) {
        setActiveMasteringConfig((prev) => ({
          ...prev,
          bitDepth: patch.exportBitDepth as 16 | 32,
        }));
      }
      if (patch.exportChannels) {
        setActiveMasteringConfig((prev) => ({
          ...prev,
          channels: patch.exportChannels!,
        }));
      }
      if (typeof patch.defaultLoudnessTargetLufs === 'number') {
        setActiveMasteringConfig((prev) => ({
          ...prev,
          targetLoudnessLufs: patch.defaultLoudnessTargetLufs!,
        }));
      }
    },
    [],
  );

  const handleDownloadProviderModel = useCallback(
    async (providerId: string, modelId: string) => {
      const provider = ttsRegistry.getProvider(providerId);
      if (
        !provider ||
        !provider.capabilities.canDownloadModels ||
        !provider.downloadModel
      ) {
        return;
      }
      try {
        await provider.downloadModel(modelId);
        if (provider.getStatus() === 'ready') {
          ttsRegistry.setActiveProvider(provider.id);
        }
        gameAudio.playConfirmSelect();
        showToast(
          `Modelo descargado e inicializado en ${provider.name}.`,
          'ok',
        );
      } catch (err) {
        gameAudio.playErrorBuzz();
        showToast(
          err instanceof Error
            ? err.message
            : `Error al descargar el modelo en ${provider.name}.`,
          'err',
        );
      }
    },
    [showToast],
  );

  const handleLoadProviderModel = useCallback(
    async (providerId: string, modelId: string) => {
      const provider = ttsRegistry.getProvider(providerId);
      if (
        !provider ||
        !provider.capabilities.canManageModels ||
        !provider.loadModel
      ) {
        return;
      }
      try {
        await provider.loadModel(modelId);
        if (provider.getStatus() === 'ready') {
          ttsRegistry.setActiveProvider(provider.id);
        }
        gameAudio.playConfirmSelect();
        showToast(`Modelo cargado en ${provider.name}.`, 'ok');
      } catch (err) {
        gameAudio.playErrorBuzz();
        showToast(
          err instanceof Error
            ? err.message
            : `Error al cargar el modelo en ${provider.name}.`,
          'err',
        );
      }
    },
    [showToast],
  );

  const handleUnloadProviderModel = useCallback(
    async (providerId: string, modelId: string) => {
      stopAllAudio(true);
      const provider = ttsRegistry.getProvider(providerId);
      if (
        !provider ||
        !provider.capabilities.canManageModels ||
        !provider.unloadModel
      ) {
        return;
      }
      await provider.unloadModel(modelId);
      gameAudio.playCrispClick();
      showToast(`Modelo liberado de memoria en ${provider.name}.`, 'warn');
    },
    [stopAllAudio, showToast],
  );

  const handleDeleteProviderModel = useCallback(
    async (providerId: string, modelId: string) => {
      stopAllAudio(true);
      const provider = ttsRegistry.getProvider(providerId);
      if (
        !provider ||
        !provider.capabilities.canDeleteModels ||
        !provider.deleteModel
      ) {
        return;
      }
      await provider.deleteModel(modelId);
      gameAudio.playCrispClick();
      showToast(`Caché del modelo eliminada en ${provider.name}.`, 'ok');
    },
    [stopAllAudio, showToast],
  );

  // --- DIRECT ENGINE-INDEPENDENT LOCAL AUDIO ATTACHMENT TO ANY BLOCK (WORKS WITH ZERO TTS ENGINES!) ---
  const handleAttachAudioFileToBlock = useCallback(
    async (blockId: string, file: File): Promise<SynthesizedClip | null> => {
      const targetBlock = segments.find((b) => b.id === blockId);
      if (!targetBlock) return null;

      stopAllAudio(true);
      try {
        const decodedAsset = await audioCore.buffers.importFromFile(file);
        const rawPcm = decodedAsset.getMonoPreviewPcm();
        const sr = decodedAsset.sampleRate;
        const meta = decodedAsset.getOriginalMetadata();
        // Release intermediate decoded asset once buildClipFromPcm registers the immutable clip asset
        audioCore.buffers.releaseAsset(decodedAsset.id);

        const effDsp = getEffectiveDspForSegment(targetBlock);
        const clip = await buildClipFromPcm({
          segmentId: targetBlock.id,
          source: 'imported_audio',
          audioState: 'imported',
          origin: 'imported',
          isNeuralTts: false,
          providerId: 'local_file_attachment',
          providerName: 'Audio local adjunto',
          dryPcm: rawPcm,
          sampleRate: sr,
          voiceId: targetBlock.voiceId ?? 'local_audio',
          voiceName: meta.sourceFileName || file.name,
          backendLabel: `Audio importado (${meta.formatLabel || 'AUDIO'} · ${meta.originalChannels ?? 1} ch)`,
          dsp: effDsp,
          applySafetyLimiter: assistOnRef.current,
          elapsedMs: 1,
          chunkCount: 1,
          importedFilename: file.name,
          sourceFileName: file.name,
          formatLabel: meta.formatLabel,
          originalChannels: meta.originalChannels,
          fileSizeBytes: file.size,
        });

        // Release replaced block asset if present
        const previousClip = clips[blockId];
        if (previousClip?.assetId && previousClip.assetId !== clip.assetId) {
          audioCore.buffers.releaseAsset(previousClip.assetId);
        }

        setClips((prev) => ({ ...prev, [blockId]: clip }));
        setSegments((prev) =>
          prev.map((b) =>
            b.id === blockId
              ? {
                  ...b,
                  audioAssetId: clip.assetId,
                  audioOrigin: 'imported',
                  sourceFileName: file.name,
                  generationState: 'imported',
                  generationError: null,
                  realDurationSec: clip.durationSec,
                }
              : b,
          ),
        );
        setSegmentAudioStatus((prev) => ({
          ...prev,
          [blockId]: {
            state: 'imported',
            sourceLabel: file.name,
            updatedAt: Date.now(),
          },
        }));
        setActiveSegmentId(blockId);
        setSelectionSec(null);
        markProjectDirty();
      gameAudio.playConfirmSelect();
      showToast(
        trRef.current(
          `Audio importado en «${targetBlock.title}»: ${file.name} (${numberFormatter.format(clip.durationSec)} s · ${formatSampleRateKhz(clip.sampleRate)}).`,
          `Audio imported into "${targetBlock.title}": ${file.name} (${numberFormatter.format(clip.durationSec)} s · ${formatSampleRateKhz(clip.sampleRate)}).`,
          `已导入音频至“${targetBlock.title}”：${file.name}（${numberFormatter.format(clip.durationSec)} 秒 · ${formatSampleRateKhz(clip.sampleRate)}）。`,
          `「${targetBlock.title}」に音声を読み込みました: ${file.name}（${numberFormatter.format(clip.durationSec)} 秒 · ${formatSampleRateKhz(clip.sampleRate)}）。`,
          `"${targetBlock.title}"에 오디오를 가져왔습니다: ${file.name} (${numberFormatter.format(clip.durationSec)}초 · ${formatSampleRateKhz(clip.sampleRate)}).`,
          `Аудио импортировано в «${targetBlock.title}»: ${file.name} (${numberFormatter.format(clip.durationSec)} с · ${formatSampleRateKhz(clip.sampleRate)}).`,
        ),
        'ok',
      );
      return clip;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `No se pudo decodificar «${file.name}».`;
        setSegments((prev) =>
          prev.map((b) =>
            b.id === blockId
              ? {
                  ...b,
                  generationState: 'synthesis_error',
                  generationError: msg,
                }
              : b,
          ),
        );
        setSegmentAudioStatus((prev) => ({
          ...prev,
          [blockId]: {
            state: 'synthesis_error',
            errorMessage: msg,
            sourceLabel: file.name,
            updatedAt: Date.now(),
          },
        }));
        gameAudio.playErrorBuzz();
        showToast(msg, 'err');
        return null;
      }
    },
    [segments, stopAllAudio, audioCore, getEffectiveDspForSegment, clips, showToast],
  );

  // --- MULTI-FORMAT LOCAL AUDIO IMPORT VIA DevelopmentAudioProvider (ZERO NEURAL MODEL NEEDED) ---
  const assignImportedSampleToSegment = useCallback(
    async (sampleId: string, seg: ScriptBlock): Promise<SynthesizedClip | null> => {
      const sample = developmentAudioProvider.getSample(sampleId);
      if (!sample) return null;

      if (developmentAudioProvider.getEngineState() !== 'available') {
        const msg =
          'Motor desconectado: Development Audio Provider está desconectado. Conéctalo en «Proveedores TTS» o usa «Adjuntar audio» directamente en el bloque.';
        setSegments((prev) =>
          prev.map((b) =>
            b.id === seg.id
              ? {
                  ...b,
                  generationState: 'synthesis_error',
                  generationError: msg,
                }
              : b,
          ),
        );
        setSegmentAudioStatus((prev) => ({
          ...prev,
          [seg.id]: {
            state: 'synthesis_error',
            errorMessage: msg,
            sourceLabel: developmentAudioProvider.name,
            updatedAt: Date.now(),
          },
        }));
        gameAudio.playErrorBuzz();
        showToast(msg, 'err');
        return null;
      }

      stopAllAudio(true);
      const effDsp = getEffectiveDspForSegment(seg);
      const clip = await buildClipFromPcm({
        segmentId: seg.id,
        source: 'imported_audio',
        audioState: 'imported',
        origin: 'imported',
        isNeuralTts: false,
        providerId: developmentAudioProvider.id,
        providerName: developmentAudioProvider.name,
        dryPcm: new Float32Array(sample.pcm),
        sampleRate: sample.sampleRate,
        voiceId: sample.id,
        voiceName: sample.name,
        backendLabel: `Audio importado (${sample.formatLabel} · ${sample.originalChannels} ch)`,
        dsp: effDsp,
        applySafetyLimiter: assistOnRef.current,
        elapsedMs: 1,
        chunkCount: 1,
        importedFilename: sample.fileName,
        sourceFileName: sample.fileName,
        formatLabel: sample.formatLabel,
        originalChannels: sample.originalChannels,
        fileSizeBytes: sample.fileSizeBytes,
      });

      setSegments((prev) =>
        prev.map((s) =>
          s.id === seg.id
            ? {
                ...s,
                voiceId: sample.id,
                providerId: developmentAudioProvider.id,
                audioAssetId: clip.assetId,
                audioOrigin: 'imported',
                sourceFileName: sample.fileName,
                generationState: 'imported',
                generationError: null,
                realDurationSec: clip.durationSec,
              }
            : s,
        ),
      );
      setClips((prev) => ({ ...prev, [seg.id]: clip }));
      setSegmentAudioStatus((prev) => ({
        ...prev,
        [seg.id]: {
          state: 'imported',
          sourceLabel: sample.fileName,
          updatedAt: Date.now(),
        },
      }));
      setSelectionSec(null);
      markProjectDirty();
      ttsRegistry.setActiveProvider(developmentAudioProvider.id);
      return clip;
    },
    [stopAllAudio, getEffectiveDspForSegment, showToast],
  );

  const handleImportAudioFiles = useCallback(
    async (
      files: FileList | File[],
      options: { assignFirstToActive?: boolean } = {},
    ) => {
      const { assignFirstToActive = true } = options;
      const result = await developmentAudioProvider.importAudioFiles(files);

      if (result.imported.length > 0) {
        const first = result.imported[0];
        if (assignFirstToActive && activeSegment) {
          const clip = await assignImportedSampleToSegment(
            first.id,
            activeSegment,
          );
          if (clip) {
            gameAudio.playConfirmSelect();
            const extraNote =
              result.imported.length > 1
                ? ` (+${result.imported.length - 1} más en la biblioteca)`
                : '';
            const errNote =
              result.errors.length > 0
                ? ` · ${result.errors.length} archivo(s) omitido(s)`
                : '';
            showToast(
              `Audio importado: ${first.fileName} (${numberFormatter.format(clip.durationSec)} s · ${formatSampleRateKhz(clip.sampleRate)})${extraNote}${errNote}.`,
              result.errors.length > 0 ? 'warn' : 'ok',
            );
          }
        } else {
          gameAudio.playConfirmSelect();
          showToast(
            `${result.imported.length} muestra(s) importada(s) en Development Audio Provider.`,
            result.errors.length > 0 ? 'warn' : 'ok',
          );
        }
        return;
      }

      if (result.errors.length > 0) {
        const firstErr = result.errors[0].message;
        if (assignFirstToActive && activeSegment) {
          setSegmentAudioStatus((prev) => ({
            ...prev,
            [activeSegment.id]: {
              state: 'synthesis_error',
              errorMessage: firstErr,
              sourceLabel: developmentAudioProvider.name,
              updatedAt: Date.now(),
            },
          }));
        }
        gameAudio.playErrorBuzz();
        showToast(firstErr, 'err');
      }
    },
    [activeSegment, assignImportedSampleToSegment, showToast],
  );

  const handleClearSegmentClip = useCallback(
    (segmentId: string) => {
      stopAllAudio(true);
      const existingClip = clipsRef.current[segmentId];
      const existingDoc = waveformDocsRef.current[segmentId];
      const existingStatus = segmentAudioStatus[segmentId];
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const afterBlocks = beforeBlocks.map((b) =>
        b.id === segmentId
          ? {
              ...b,
              audioAssetId: null,
              audioOrigin: null,
              sourceFileName: null,
              generationState: 'idle' as const,
              generationError: null,
              realDurationSec: null,
            }
          : b,
      );

      // Keep AudioAsset intact in AudioCore.buffers so Ctrl+Z restores instantly without PCM duplication!
      commandHistory.execute({
        id: `clr_clip_${Date.now()}`,
        label: 'Retirar audio de bloque',
        category: 'script',
        timestamp: Date.now(),
        undo: () => {
          setSegments(cloneScriptBlocks(beforeBlocks));
          if (existingClip) {
            setClips((prev) => ({ ...prev, [segmentId]: existingClip }));
          }
          if (existingDoc) {
            setWaveformDocs((prev) => ({
              ...prev,
              [segmentId]: cloneEditDocument(existingDoc),
            }));
          }
          if (existingStatus) {
            setSegmentAudioStatus((prev) => ({
              ...prev,
              [segmentId]: existingStatus,
            }));
          }
          markProjectDirty();
        },
        redo: () => {
          setSegments(cloneScriptBlocks(afterBlocks));
          setClips((prev) => {
            const next = { ...prev };
            delete next[segmentId];
            return next;
          });
          setSegmentAudioStatus((prev) => {
            const next = { ...prev };
            delete next[segmentId];
            return next;
          });
          setWaveformDocs((prev) => {
            const next = { ...prev };
            delete next[segmentId];
            return next;
          });
          markProjectDirty();
        },
      });

      setSelectionSec(null);
      gameAudio.playCrispClick();
      showToast('Audio retirado del bloque (deshacer disponible con Ctrl+Z).', 'ok');
    },
    [stopAllAudio, segmentAudioStatus, commandHistory, markProjectDirty, showToast],
  );

  const handlePruneUnusedAudioMemory = useCallback(() => {
    const activeIds = [
      ...Object.values(clips)
        .map((c) => c.assetId)
        .filter(Boolean),
      ...multitrackProject.clips.map((c) => c.assetId).filter(Boolean),
      ...voiceLibraryStore.getProtectedSampleAssetIds(),
    ];
    const { releasedCount, freedBytes } = audioCore.buffers.pruneUnused(activeIds);
    setAudioDiagnostics(audioCore.getDiagnostics());
    gameAudio.playCrispClick();
    if (releasedCount === 0 && freedBytes === 0) {
      showToast('No hay memoria de audio innecesaria para liberar.', 'ok');
    } else {
      showToast(
        `Memoria liberada: ${releasedCount} audio(s) (${formatFileSizeCompact(freedBytes)}).`,
        'ok',
      );
    }
  }, [clips, multitrackProject.clips, audioCore, voiceLibraryStore, showToast]);

  const handleDismissSegmentError = useCallback((segmentId: string) => {
    setSegments((prev) =>
      prev.map((b) =>
        b.id === segmentId && b.generationState === 'synthesis_error'
          ? {
              ...b,
              generationState: b.audioOrigin ?? 'idle',
              generationError: null,
            }
          : b,
      ),
    );
    setSegmentAudioStatus((prev) => {
      if (prev[segmentId]?.state !== 'synthesis_error') return prev;
      const next = { ...prev };
      delete next[segmentId];
      return next;
    });
  }, []);

  // --- ENGINE-AGNOSTIC INDIVIDUAL SYNTHESIS (USES PRONUNCIATION DICTIONARY, ZERO AUTO-DOWNLOAD) ---
  const synthesizeSegment = useCallback(
    async (
      seg: ScriptBlock,
      options: { silentToast?: boolean; allowPrompt?: boolean } = {},
    ): Promise<SynthesizedClip | null> => {
      const { silentToast = false, allowPrompt = true } = options;

      setSegments((prev) =>
        prev.map((b) =>
          b.id === seg.id
            ? { ...b, generationState: 'generating', generationError: null }
            : b,
        ),
      );

      const outcome = await synthesizeBlockViaProvider({
        block: seg,
        registry: ttsRegistry,
        presets,
        pronunciationRules,
        providerOptions,
        applySafetyLimiter: assistOnRef.current,
        allowExplicitInitPrompt: allowPrompt,
      });

      if (!outcome.ok) {
        if (outcome.needsExplicitInitProviderId && allowPrompt) {
          setSegments((prev) =>
            prev.map((b) =>
              b.id === seg.id
                ? { ...b, generationState: b.audioOrigin ?? 'idle' }
                : b,
            ),
          );
          setPendingInitConfirm({
            providerId: outcome.needsExplicitInitProviderId,
            actionDescription: `sintetizar «${seg.title}»`,
            afterInit: () => {
              void synthesizeSegment(seg, {
                silentToast: false,
                allowPrompt: false,
              });
            },
          });
          return null;
        }

        if (outcome.cancelled) {
          setSegments((prev) =>
            prev.map((b) =>
              b.id === seg.id
                ? { ...b, generationState: b.audioOrigin ?? 'idle' }
                : b,
            ),
          );
          return null;
        }

        setSegments((prev) =>
          prev.map((b) =>
            b.id === seg.id
              ? {
                  ...b,
                  generationState: 'synthesis_error',
                  generationError: outcome.errorMessage,
                }
              : b,
          ),
        );
        setSegmentAudioStatus((prev) => ({
          ...prev,
          [seg.id]: {
            state: 'synthesis_error',
            errorMessage: outcome.errorMessage,
            sourceLabel: outcome.providerName,
            updatedAt: Date.now(),
          },
        }));
        if (!silentToast) {
          gameAudio.playErrorBuzz();
          showToast(outcome.errorMessage, 'err');
        }
        return null;
      }

      if (outcome.mode === 'live-speech') {
        setSegments((prev) =>
          prev.map((b) =>
            b.id === seg.id
              ? {
                  ...b,
                  generationState: b.audioOrigin ?? 'generated',
                  generationError: null,
                }
              : b,
          ),
        );
        setSegmentAudioStatus((prev) => ({
          ...prev,
          [seg.id]: {
            state: 'generated',
            sourceLabel: outcome.providerName,
            updatedAt: Date.now(),
          },
        }));
        if (!silentToast) {
          gameAudio.playConfirmSelect();
          showToast(
            `${outcome.providerName}: listo para preescucha en vivo${
              outcome.appliedPronunciationCount > 0
                ? ` (${outcome.appliedPronunciationCount} regla(s) de pronunciación)`
                : ''
            }.`,
            'ok',
          );
        }
        return null;
      }

      const clip = outcome.clip;
      voiceLibraryStore.recordRecent(
        makeStableVoiceId(outcome.resolvedProviderId, outcome.resolvedVoiceId),
      );

      setClips((prev) => ({ ...prev, [seg.id]: clip }));
      setSegments((prev) =>
        prev.map((b) => {
          if (b.id !== seg.id) return b;
          const resolvedVoiceId = b.voiceId ?? outcome.resolvedVoiceId;
          const resolvedProviderId = b.providerId ?? outcome.resolvedProviderId;
          const origin =
            clip.audioState === 'imported' ? 'imported' : 'generated';
          return {
            ...b,
            voiceId: resolvedVoiceId,
            providerId: resolvedProviderId,
            audioAssetId: clip.assetId,
            audioOrigin: origin,
            sourceFileName: clip.sourceFileName ?? null,
            generationState: clip.audioState,
            generationError: null,
            realDurationSec: clip.durationSec,
            neuralSnapshotSignature:
              origin === 'generated'
                ? computeBlockNeuralSignature(
                    {
                      text: b.text,
                      voiceId: resolvedVoiceId,
                      providerId: resolvedProviderId,
                      emotion: b.emotion,
                    },
                    pronunciationRules,
                  )
                : null,
          };
        }),
      );
      setSegmentAudioStatus((prev) => ({
        ...prev,
        [seg.id]: {
          state: clip.audioState,
          sourceLabel:
            clip.audioState === 'imported'
              ? clip.sourceFileName || clip.voiceName
              : clip.providerName,
          updatedAt: Date.now(),
        },
      }));
      markProjectDirty();

      if (!silentToast) {
        const pronNote =
          outcome.appliedPronunciationCount > 0
            ? ` · ${outcome.appliedPronunciationCount} regla(s) pron.`
            : '';
        if (clip.isClipping) {
          gameAudio.playErrorBuzz();
          showToast(
            `${CLIP_AUDIO_STATE_LABELS[clip.audioState]} (${numberFormatter.format(clip.durationSec)} s) pero con recorte (${clip.wetPeakDb.toFixed(1)} dBFS).`,
            'err',
          );
        } else {
          gameAudio.playConfirmSelect();
          showToast(
            clip.audioState === 'imported'
              ? `Audio importado aplicado: ${clip.sourceFileName || clip.voiceName} (${numberFormatter.format(clip.durationSec)} s).`
              : `Audio generado (${numberFormatter.format(clip.durationSec)} s)${pronNote}`,
            'ok',
          );
        }
      }
      return clip;
    },
    [presets, pronunciationRules, providerOptions, voiceLibraryStore, showToast],
  );

  // --- ENGINE-AGNOSTIC BATCH GENERATION (SELECTED / MISSING AUDIO / ALL) ---
  const handleStartBatchGeneration = useCallback(
    async (scope: BatchGenerationScope, selectedIds: Set<string>) => {
      const targets = selectBlocksForBatchScope(segments, scope, selectedIds);
      if (targets.length === 0) {
        gameAudio.playErrorBuzz();
        showToast(
          scope === 'selected'
            ? 'Selecciona al menos un bloque para generar en lote.'
            : 'No hay bloques pendientes para generar en este alcance.',
          'warn',
        );
        return;
      }

      // Respect zero auto-download: prompt explicitly if any target provider requires download
      const uninitializedTarget = targets.find((b) => {
        const { provider } = resolveBlockProviderAndVoice(b, ttsRegistry);
        return (
          provider &&
          provider.getEngineState() === 'not_installed' &&
          provider.capabilities.requiresModelDownload
        );
      });
      if (uninitializedTarget) {
        const { provider } = resolveBlockProviderAndVoice(
          uninitializedTarget,
          ttsRegistry,
        );
        if (provider) {
          setPendingInitConfirm({
            providerId: provider.id,
            actionDescription: `generar el lote (${targets.length} bloques)`,
            afterInit: () => {
              void handleStartBatchGeneration(scope, selectedIds);
            },
          });
          return;
        }
      }

      const abortController = new AbortController();
      batchAbortControllerRef.current = abortController;
      batchCancelRef.current = false;
      setIsBatchGenerating(true);

      try {
        const summary = await runBatchGeneration({
          blocks: segments,
          scope,
          selectedIds,
          registry: ttsRegistry,
          presets,
          pronunciationRules,
          providerOptions,
          applySafetyLimiter: assistOnRef.current,
          abortController,
          onProgress: (prog) => {
            setBatchProgress(prog.running ? prog : null);
          },
          onBlockStart: (blockId) => {
            setSegments((prev) =>
              prev.map((b) =>
                b.id === blockId
                  ? { ...b, generationState: 'generating', generationError: null }
                  : b,
              ),
            );
          },
          onBlockResult: (block, outcome) => {
            if (!outcome.ok) {
              if (outcome.cancelled) {
                setSegments((prev) =>
                  prev.map((b) =>
                    b.id === block.id
                      ? { ...b, generationState: b.audioOrigin ?? 'idle' }
                      : b,
                  ),
                );
                return;
              }
              setSegments((prev) =>
                prev.map((b) =>
                  b.id === block.id
                    ? {
                        ...b,
                        generationState: 'synthesis_error',
                        generationError: outcome.errorMessage,
                      }
                    : b,
                ),
              );
              setSegmentAudioStatus((prev) => ({
                ...prev,
                [block.id]: {
                  state: 'synthesis_error',
                  errorMessage: outcome.errorMessage,
                  sourceLabel: outcome.providerName,
                  updatedAt: Date.now(),
                },
              }));
              return;
            }

            if (outcome.mode === 'pcm') {
              const clip = outcome.clip;
              voiceLibraryStore.recordRecent(
                makeStableVoiceId(
                  outcome.resolvedProviderId,
                  outcome.resolvedVoiceId,
                ),
              );
              setClips((prev) => ({ ...prev, [block.id]: clip }));
              setSegments((prev) =>
                prev.map((b) => {
                  if (b.id !== block.id) return b;
                  const resolvedVoiceId = b.voiceId ?? outcome.resolvedVoiceId;
                  const resolvedProviderId =
                    b.providerId ?? outcome.resolvedProviderId;
                  const origin =
                    clip.audioState === 'imported' ? 'imported' : 'generated';
                  return {
                    ...b,
                    voiceId: resolvedVoiceId,
                    providerId: resolvedProviderId,
                    audioAssetId: clip.assetId,
                    audioOrigin: origin,
                    sourceFileName: clip.sourceFileName ?? null,
                    generationState: clip.audioState,
                    generationError: null,
                    realDurationSec: clip.durationSec,
                    neuralSnapshotSignature:
                      origin === 'generated'
                        ? computeBlockNeuralSignature(
                            {
                              text: b.text,
                              voiceId: resolvedVoiceId,
                              providerId: resolvedProviderId,
                              emotion: b.emotion,
                            },
                            pronunciationRules,
                          )
                        : null,
                  };
                }),
              );
              setSegmentAudioStatus((prev) => ({
                ...prev,
                [block.id]: {
                  state: clip.audioState,
                  sourceLabel: clip.providerName,
                  updatedAt: Date.now(),
                },
              }));
            } else {
              setSegments((prev) =>
                prev.map((b) =>
                  b.id === block.id
                    ? {
                        ...b,
                        generationState: b.audioOrigin ?? 'generated',
                        generationError: null,
                      }
                    : b,
                ),
              );
            }
          },
        });

        if (summary.cancelled) {
          showToast(
            `Lote cancelado (${summary.generatedCount}/${summary.total} generados).`,
            'warn',
          );
        } else if (summary.errorCount > 0) {
          gameAudio.playErrorBuzz();
          showToast(
            `Lote finalizado: ${summary.generatedCount} generado(s), ${summary.errorCount} error(es).`,
            'warn',
          );
        } else if (summary.generatedCount > 0) {
          gameAudio.playConfirmSelect();
          showToast(
            `Lote completado: ${summary.generatedCount} bloque(s) generado(s).`,
            'ok',
          );
        } else if (summary.skippedCount > 0) {
          showToast(
            `${summary.skippedCount} bloque(s) en modo en vivo (sin búfer PCM).`,
            'warn',
          );
        }
      } finally {
        batchAbortControllerRef.current = null;
        setIsBatchGenerating(false);
        setBatchProgress(null);
      }
    },
    [
      segments,
      presets,
      pronunciationRules,
      providerOptions,
      voiceLibraryStore,
      showToast,
    ],
  );

  const synthesizeAllSegments = useCallback(async () => {
    await handleStartBatchGeneration('all', new Set());
  }, [handleStartBatchGeneration]);

  // --- STUDIO WORKSPACE INITIALIZATION (Zero model downloads, zero fake audio!) ---
  const startRun = useCallback(
    (level: number, score: number) => {
      levelStartScoreRef.current = score;
      prevLevelRef.current = level;
      runWonRef.current = false;
      stopPlayback();
      setIsStudioMenuOpen(false);
      setIsHowToPlayOpen(false);
      setIsPreferencesOpen(false);
      setPendingInitConfirm(null);

      setGameState((prev) => ({
        ...prev,
        status: 'PLAYING',
        level,
        score,
      }));

      if (sdk) {
        sdk.startGame();
      }
    },
    [sdk, stopPlayback],
  );

  const initGame = useCallback(() => {
    if (persistenceEnabled && !runWonRef.current) {
      startRun(gameStateRef.current.level, levelStartScoreRef.current);
    } else {
      startRun(1, 0);
    }
  }, [startRun, persistenceEnabled]);

  const handleNewProject = useCallback(() => {
    stopPlayback();
    commandHistory.clear();
    multitrackDragBaseRef.current = null;
    const factoryCatalog = presetStore
      .getPresetsByCategory('processing')
      .map(processingPresetToLegacyVocalPreset);
    const catalog =
      factoryCatalog.length > 0 ? factoryCatalog : clonePresets(BUILT_IN_PRESETS);
    const defaultIds = [
      'proc_narracion_cinematografica',
      'proc_narradores',
      'proc_dialogos_limpios',
    ];
    const fresh = createDefaultScriptBlocks(
      catalog,
      locale === 'es' ? 'es' : 'en',
    ).map((blk, i) => {
      const matched = catalog.find((p) => p.id === defaultIds[i]);
      return matched
        ? {
            ...blk,
            presetId: matched.id,
            synthesisParams: { ...matched.dsp, bypass: false },
          }
        : blk;
    });
    const freshId = generateProjectId('vfproj');
    const now = Date.now();
    const freshProjectName = tr(
      'Nuevo Proyecto Timbre TTS',
      'New Timbre TTS Project',
      '新建 Timbre TTS 项目',
      '新規 Timbre TTS プロジェクト',
      '새 Timbre TTS 프로젝트',
      'Новый проект Timbre TTS',
    );
    setProjectId(freshId);
    setProjectName(freshProjectName);
    setProjectDescription('');
    setProjectCreatedAt(now);
    setLastSavedAt(null);
    setLastAutosaveAt(null);
    setIsProjectDirty(false);
    setMissingProviderNotice(null);
    setSegments(fresh);
    setPresets([]);
    setActiveSegmentId(fresh[0].id);
    setMultitrackProject(createDefaultMultitrackProject(freshProjectName));
    setAbSlotsBySegment({});
    setActiveAbSlot('A');
    audioCore.transport.setActiveSnapshotSlot('A');
    setDspBypass(false);
    audioCore.buffers.pruneUnused(
      voiceLibraryStore.getProtectedSampleAssetIds(),
    );
    setClips({});
    setSegmentAudioStatus({});
    setWaveformDocs({});
    setSelectionSec(null);
    setLastExportSummary(null);
    setExportDecodeProof(null);
    setOpenTopMenu(null);
    setIsStudioMenuOpen(false);
    gameAudio.playConfirmSelect();
    showToast(
      tr(
        'Nuevo proyecto inicializado.',
        'New project initialized.',
        '已初始化新项目。',
        '新規プロジェクトを作成しました。',
        '새 프로젝트를 만들었습니다.',
        'Новый проект создан.',
      ),
      'ok',
    );
  }, [
    locale,
    tr,
    stopPlayback,
    commandHistory,
    presetStore,
    audioCore,
    voiceLibraryStore,
    showToast,
  ]);

  usePlaygroundGameLifecycle(gameState, sdk);

  const hasAutoLaunchedRef = useRef(false);
  useEffect(() => {
    if (!hasAutoLaunchedRef.current && assetsReady) {
      hasAutoLaunchedRef.current = true;
      initGame();
    }
  }, [assetsReady, initGame]);

  // Android TV / host back key handshake
  useEffect(() => {
    const canHandleBackKey =
      isCommandPaletteOpen ||
      isStudioMenuOpen ||
      isProjectManagerOpen ||
      isHowToPlayOpen ||
      isDiagnosticsOpen ||
      isAboutOpen ||
      isPreferencesOpen ||
      isComparisonOpen ||
      isPronunciationModalOpen ||
      isExportDrawerOpen ||
      pendingInitConfirm !== null ||
      openTopMenu !== null ||
      headerMenu !== null;
    (window as CustomWindow).canHandleBackKey = canHandleBackKey;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        { type: 'PLAYGROUND_CAN_HANDLE_BACK_KEY', value: canHandleBackKey },
        '*',
      );
    }
  }, [
    isCommandPaletteOpen,
    isStudioMenuOpen,
    isProjectManagerOpen,
    isHowToPlayOpen,
    isDiagnosticsOpen,
    isAboutOpen,
    isPreferencesOpen,
    isComparisonOpen,
    isPronunciationModalOpen,
    isExportDrawerOpen,
    pendingInitConfirm,
    openTopMenu,
    headerMenu,
  ]);

  // --- STRICTLY MUTUALLY EXCLUSIVE TRANSPORT PLAYBACK ---
  const playActiveSegment = useCallback(
    async (
      segment: ScriptBlock,
      offsetSec?: number,
      overrideOpts?: {
        selection?: PlaybackSelectionRange | null;
        loop?: boolean;
        editDocOverride?: WaveformEditDocument | null;
      },
    ) => {
      const player = voicePlayerRef.current;
      if (!player) return;

      stopAllAudio(false);

      // 1. If a real PCM clip is attached (synthesized OR imported local audio), play its immutable AudioAsset
      // via zero-copy non-destructive WaveformEditDocument regions through live EffectsChain + AudioWorklet!
      const attachedClip = clips[segment.id];
      if (attachedClip) {
        const effDsp = getEffectiveDspForSegment(segment);
        const segDoc =
          overrideOpts?.editDocOverride !== undefined
            ? overrideOpts.editDocOverride
            : waveformDocs[segment.id] &&
                waveformDocs[segment.id].assetId === attachedClip.assetId
              ? waveformDocs[segment.id]
              : null;
        const docDur =
          segDoc && segDoc.regions.length > 0
            ? getDocumentDurationSec(segDoc)
            : attachedClip.durationSec;

        const effSelection =
          overrideOpts?.selection !== undefined
            ? overrideOpts.selection
            : selectionSec &&
                selectionSec.endSec - selectionSec.startSec >= 0.015
              ? {
                  startSec: clamp(selectionSec.startSec, 0, docDur),
                  endSec: clamp(selectionSec.endSec, 0, docDur),
                }
              : null;

        const rStart = effSelection ? effSelection.startSec : 0;
        const rEnd = effSelection ? effSelection.endSec : docDur;
        const startAt =
          typeof offsetSec === 'number'
            ? clamp(offsetSec, 0, Math.max(0, docDur - 0.015))
            : playheadSecRef.current >= rStart &&
                playheadSecRef.current < rEnd - 0.04
              ? playheadSecRef.current
              : rStart;
        const effLoop =
          typeof overrideOpts?.loop === 'boolean'
            ? overrideOpts.loop
            : loopEnabled;

        const started = await player.playAsset(attachedClip.assetId, {
          dsp: effDsp,
          bypassDsp: dspBypass || Boolean(segment.synthesisParams?.bypass),
          safetyLimiter: assistOnRef.current,
          editDocument: segDoc,
          applySpeedStretch: attachedClip.audioState === 'imported',
          offsetSec: startAt,
          loop: effLoop,
          selection:
            effSelection &&
            startAt >= effSelection.startSec - 0.005 &&
            startAt <= effSelection.endSec
              ? effSelection
              : null,
          onEnded: () => {
            isPlayingVoiceRef.current = false;
            playheadSecRef.current = rStart;
            smoothedRmsRef.current = 0;
            setIsPlayingVoice(false);
            setIsPlayingTimeline(false);
          },
        });

        if (started) {
          isPlayingVoiceRef.current = true;
          setIsPlayingVoice(true);
          setIsPlayingTimeline(false);
        }
        return;
      }

      // 2. Otherwise consult the segment's resolved TTSProvider
      const { voice, provider } = resolveVoiceAndProviderForSegment(segment);
      if (!provider || (!voice && !provider.capabilities.isTestEnvironment)) {
        const msg =
          'No hay ningún proveedor TTS disponible. Adjunta un archivo de audio al bloque para reproducirlo sin conexión.';
        setSegments((prev) =>
          prev.map((b) =>
            b.id === segment.id
              ? {
                  ...b,
                  generationState: 'synthesis_error',
                  generationError: msg,
                }
              : b,
          ),
        );
        setSegmentAudioStatus((prev) => ({
          ...prev,
          [segment.id]: {
            state: 'synthesis_error',
            errorMessage: msg,
            updatedAt: Date.now(),
          },
        }));
        gameAudio.playErrorBuzz();
        showToast(msg, 'err');
        return;
      }

      const effDsp = getEffectiveDspForSegment(segment);

      // Live-speech provider (e.g., WebSpeechTTSProvider) with non-destructive Pronunciation Dictionary
      if (!provider.capabilities.outputsPcmBuffer && voice) {
        try {
          const resolvedSpeechText = applyPronunciationDictionary(
            segment.text,
            pronunciationRules,
          ).resolvedText;

          const result = await provider.synthesize({
            text: resolvedSpeechText,
            voiceId: voice.id,
            speed: effDsp.rate,
            pitchSemitones: effDsp.pitchSemitones,
            segmentId: segment.id,
          });
          if (result.mode !== 'live-speech') return;

          const estDur = getWebSpeechDurationSec(
            result.utteranceSpec.text,
            result.utteranceSpec.rate,
            result.utteranceSpec.voiceURI,
          );
          const startAt =
            typeof offsetSec === 'number'
              ? clamp(offsetSec, 0, Math.max(0, estDur - 0.05))
              : playheadSecRef.current >= 0 &&
                  playheadSecRef.current < estDur - 0.08
                ? playheadSecRef.current
                : 0;

          playheadSecRef.current = startAt;

          const started = player.playWebSpeech(
            result.utteranceSpec.text,
            effDsp,
            {
              voiceURI: result.utteranceSpec.voiceURI,
              lang: result.utteranceSpec.lang,
              estimatedDurationSec: estDur,
              offsetSec: startAt,
              loop: loopEnabled,
              onLoopRestart: () => {
                playheadSecRef.current = 0;
              },
              onDurationMeasured: (measuredSec) => {
                setSpeechDurationVersion((v) => v + 1);
                setSegments((prev) =>
                  prev.map((b) =>
                    b.id === segment.id && !b.audioAssetId
                      ? { ...b, realDurationSec: measuredSec }
                      : b,
                  ),
                );
              },
              onEnded: () => {
                isPlayingVoiceRef.current = false;
                playheadSecRef.current = 0;
                smoothedRmsRef.current = 0;
                setIsPlayingVoice(false);
              },
              onError: (errCode) => {
                const msg = `Error de síntesis en voz del sistema (${errCode}).`;
                setSegments((prev) =>
                  prev.map((b) =>
                    b.id === segment.id
                      ? {
                          ...b,
                          generationState: 'synthesis_error',
                          generationError: msg,
                        }
                      : b,
                  ),
                );
                setSegmentAudioStatus((prev) => ({
                  ...prev,
                  [segment.id]: {
                    state: 'synthesis_error',
                    errorMessage: msg,
                    sourceLabel: provider.name,
                    updatedAt: Date.now(),
                  },
                }));
                showToast(msg, 'err');
              },
            },
          );

          if (started) {
            setSegmentAudioStatus((prev) => ({
              ...prev,
              [segment.id]: {
                state: 'generated',
                sourceLabel: provider.name,
                updatedAt: Date.now(),
              },
            }));
            isPlayingVoiceRef.current = true;
            setIsPlayingVoice(true);
          } else {
            const msg =
              'Error de síntesis: Web Speech no está disponible en este navegador o el texto está vacío.';
            setSegmentAudioStatus((prev) => ({
              ...prev,
              [segment.id]: {
                state: 'synthesis_error',
                errorMessage: msg,
                sourceLabel: provider.name,
                updatedAt: Date.now(),
              },
            }));
            gameAudio.playErrorBuzz();
            showToast(msg, 'err');
          }
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Error de síntesis al reproducir.';
          setSegmentAudioStatus((prev) => ({
            ...prev,
            [segment.id]: {
              state: 'synthesis_error',
              errorMessage: msg,
              sourceLabel: provider.name,
              updatedAt: Date.now(),
            },
          }));
          gameAudio.playErrorBuzz();
          showToast(msg, 'err');
        }
        return;
      }

      // PCM-capable provider without clip yet: synthesize (prompts if uninitialized!)
      const created = await synthesizeSegment(segment, {
        silentToast: false,
        allowPrompt: true,
      });
      if (!created) return;

      const started = await player.playAsset(created.assetId, {
        dsp: effDsp,
        bypassDsp: dspBypass,
        safetyLimiter: assistOnRef.current,
        applySpeedStretch: created.audioState === 'imported',
        offsetSec: 0,
        loop: loopEnabled,
        selection: null,
        onEnded: () => {
          isPlayingVoiceRef.current = false;
          playheadSecRef.current = 0;
          smoothedRmsRef.current = 0;
          setIsPlayingVoice(false);
          setIsPlayingTimeline(false);
        },
      });
      if (started) {
        isPlayingVoiceRef.current = true;
        setIsPlayingVoice(true);
        setIsPlayingTimeline(false);
      }
    },
    [
      stopAllAudio,
      clips,
      waveformDocs,
      dspBypass,
      selectionSec,
      loopEnabled,
      resolveVoiceAndProviderForSegment,
      getEffectiveDspForSegment,
      pronunciationRules,
      synthesizeSegment,
      showToast,
    ],
  );

  const handleTogglePlay = useCallback(() => {
    const now = performance.now();
    if (now - lastTransportToggleMsRef.current < 80) {
      return;
    }
    lastTransportToggleMsRef.current = now;

    if (!activeSegment) return;
    const player = voicePlayerRef.current;
    if (!player) return;

    if (isPlayingVoiceRef.current || player.isPlaying()) {
      const pausedAt = player.pause();
      playheadSecRef.current = pausedAt;
      isPlayingVoiceRef.current = false;
      smoothedRmsRef.current = 0;
      setIsPlayingVoice(false);
      setPreviewingVoiceId(null);
      setIsVerifyingExportPlayback(false);
      gameAudio.playCrispClick();
      return;
    }

    void playActiveSegment(activeSegment);
  }, [activeSegment, playActiveSegment]);

  const handleToggleTimelineSequence = useCallback(async () => {
    const player = voicePlayerRef.current;
    if (!player) return;

    if (isPlayingTimeline || player.isPlayingTimeline()) {
      stopAllAudio(true);
      gameAudio.playCrispClick();
      return;
    }

    const playableClips: TimelinePlaybackClip[] = [];
    for (const item of timelineLayout.items) {
      if (!item.clip || !item.clip.assetId) continue;
      const effDsp = getEffectiveDspForSegment(item.segment);
      const segDoc =
        waveformDocs[item.segment.id] &&
        waveformDocs[item.segment.id].assetId === item.clip.assetId
          ? waveformDocs[item.segment.id]
          : null;
      playableClips.push({
        id: item.segment.id,
        assetId: item.clip.assetId,
        editDocument: segDoc,
        startOffsetSec: item.startSec,
        pauseBeforeMs: item.segment.pauseBeforeMs,
        pauseAfterMs: item.segment.pauseAfterMs,
        dsp: toAudioDspParams(effDsp, assistOnRef.current),
        bypassDsp: dspBypass || Boolean(item.segment.synthesisParams?.bypass),
      });
    }

    if (playableClips.length === 0) {
      gameAudio.playErrorBuzz();
      showToast(
        'No hay clips PCM listos para reproducir en secuencia. Genera voz o importa muestras.',
        'warn',
      );
      return;
    }

    stopAllAudio(false);
    const started = await player.playTimelineSequence(playableClips, 0, {
      onClipChange: (segId) => {
        setActiveSegmentId(segId);
        playheadSecRef.current = 0;
      },
      onEnded: () => {
        isPlayingVoiceRef.current = false;
        playheadSecRef.current = 0;
        smoothedRmsRef.current = 0;
        setIsPlayingVoice(false);
        setIsPlayingTimeline(false);
      },
    });

    if (started) {
      isPlayingVoiceRef.current = true;
      setIsPlayingVoice(true);
      setIsPlayingTimeline(true);
      gameAudio.playCrispClick();
    }
  }, [
    isPlayingTimeline,
    stopAllAudio,
    timelineLayout.items,
    waveformDocs,
    getEffectiveDspForSegment,
    dspBypass,
    showToast,
  ]);

  const handleMasterVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = clamp(nextVol, 0, 1);
      setMasterVolume(clamped);
      const nextMuted = clamped > 0 && masterMuted ? false : masterMuted;
      if (clamped > 0 && masterMuted) {
        setMasterMuted(false);
        audioCore.transport.setMuted(false);
      }
      audioCore.transport.setVolume(clamped);
      audioCore.multitrack.setMasterVolume(clamped, nextMuted);
    },
    [masterMuted, audioCore],
  );

  const handleToggleMasterMute = useCallback(() => {
    const next = !masterMuted;
    setMasterMuted(next);
    audioCore.transport.setMuted(next);
    audioCore.multitrack.setMasterVolume(masterVolume, next);
    gameAudio.playCrispClick();
  }, [masterMuted, masterVolume, audioCore]);

  const handleToggleDspBypass = useCallback(() => {
    const before = dspBypass;
    const after = !before;
    commandHistory.execute(
      createSnapshotCommand({
        label: after ? 'Desactivar efectos de voz' : 'Activar efectos de voz',
        category: 'dsp',
        before,
        after,
        apply: (val) => {
          setDspBypass(val);
          audioCore.transport.setEffectsParams(
            toAudioDspParams(activeDsp, assistOnRef.current),
            val,
          );
          markProjectDirty();
        },
      }),
    );
    gameAudio.playCrispClick();
  }, [dspBypass, commandHistory, audioCore, activeDsp, markProjectDirty]);

  const handleSelectionChange = useCallback(
    (nextSel: WaveformSelectionSec | null) => {
      setSelectionSec(nextSel);
      if (nextSel && nextSel.endSec - nextSel.startSec >= 0.015) {
        audioCore.transport.setSelection(nextSel);
      } else {
        audioCore.transport.setSelection(null);
      }
    },
    [audioCore],
  );

  const handlePreviewFragment = useCallback(() => {
    if (!activeSegment || !activeClip || !activeSelectionRange) return;
    audioCore.transport.setSelection(activeSelectionRange);
    void playActiveSegment(activeSegment, activeSelectionRange.startSec, {
      selection: activeSelectionRange,
    });
  }, [activeSegment, activeClip, activeSelectionRange, audioCore, playActiveSegment]);

  const handlePlaySelection = useCallback(
    (sel: WaveformSelectionSec, enableLoop?: boolean) => {
      if (!activeSegment || !activeClip) return;
      handleSelectionChange(sel);
      if (typeof enableLoop === 'boolean') {
        setLoopEnabled(enableLoop);
        audioCore.transport.setLoop(enableLoop);
      }
      void playActiveSegment(activeSegment, sel.startSec, {
        selection: sel,
        loop: enableLoop,
      });
    },
    [
      activeSegment,
      activeClip,
      handleSelectionChange,
      audioCore,
      playActiveSegment,
    ],
  );

  const handleClearSelectionRange = useCallback(() => {
    handleSelectionChange(null);
    gameAudio.playCrispClick();
  }, [handleSelectionChange]);

  // --- NON-DESTRUCTIVE WAVEFORM EDIT DOCUMENT COMMIT / RESET (ZERO PCM COPY, UNIFIED COMMAND HISTORY) ---
  const handleCommitWaveformEdit = useCallback(
    (nextDoc: WaveformEditDocument, label: string) => {
      if (!activeSegment || !activeClip) return;
      const segId = activeSegment.id;
      const beforeDoc = cloneEditDocument(
        waveformDocsRef.current[segId] ?? activeEditDocument ?? nextDoc,
      );
      const afterDoc = cloneEditDocument(nextDoc);

      if (isPlayingVoiceRef.current) {
        stopAllAudio(false);
      }

      commandHistory.execute(
        createSnapshotCommand({
          label,
          category: 'waveform',
          before: beforeDoc,
          after: afterDoc,
          apply: (docSnap) => {
            const copy = cloneEditDocument(docSnap);
            setWaveformDocs((prev) => ({ ...prev, [segId]: copy }));
            const nextDur = getDocumentDurationSec(copy);
            playheadSecRef.current = clamp(playheadSecRef.current, 0, nextDur);
            setSegments((prev) =>
              prev.map((b) =>
                b.id === segId ? { ...b, realDurationSec: nextDur } : b,
              ),
            );
            markProjectDirty();
          },
        }),
      );
      showToast(label, 'ok');
    },
    [
      activeSegment,
      activeClip,
      activeEditDocument,
      stopAllAudio,
      commandHistory,
      markProjectDirty,
      showToast,
    ],
  );

  const handleResetWaveformToOriginal = useCallback(() => {
    if (!activeSegment || !activeClip) return;
    const asset = audioCore.buffers.getAsset(activeClip.assetId);
    if (!asset || asset.isDisposed()) return;
    const restored = resetDocumentToOriginal(asset);
    setSelectionSec(null);
    playheadSecRef.current = 0;
    handleCommitWaveformEdit(restored, 'Audio original restaurado sin pérdida');
    gameAudio.playConfirmSelect();
  }, [activeSegment, activeClip, audioCore, handleCommitWaveformEdit]);

  const handleToggleAssistLimiter = useCallback(() => {
    setAssistOn((prev) => {
      const next = !prev;
      assistOnRef.current = next;
      audioCore.transport.setEffectsParams(
        toAudioDspParams(activeDsp, next),
        dspBypass,
      );
      return next;
    });
    gameAudio.playCrispClick();
  }, [audioCore, activeDsp, dspBypass]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      if (!activeSegment) return;
      const maxDur =
        activeEditDocument && activeEditDocument.regions.length > 0
          ? getDocumentDurationSec(activeEditDocument)
          : activeClip
            ? activeClip.durationSec
            : isActiveLiveSpeechOnly
              ? activeEstimatedDurationSec
              : 0;
      if (maxDur <= 0) return;
      const clamped = clamp(timeSec, 0, maxDur);
      playheadSecRef.current = clamped;
      voicePlayerRef.current?.setPausedOffset(clamped);
      if (isPlayingVoiceRef.current) {
        void playActiveSegment(activeSegment, clamped);
      }
    },
    [
      activeSegment,
      activeEditDocument,
      activeClip,
      isActiveLiveSpeechOnly,
      activeEstimatedDurationSec,
      playActiveSegment,
    ],
  );

  /**
   * Direct voice sample audition strictly WITHOUT initializing any neural engine.
   * - Plays real stored `sampleAudio` directly via `AudioCore.transport` (shared AudioContext).
   * - For already-available OS Web Speech voices without a PCM sample, plays live OS preview.
   * - Otherwise NEVER synthesizes fake sound or triggers automatic model downloads.
   */
  const handlePlayVoiceResourceSample = useCallback(
    async (resource: VoiceResource) => {
      const player = voicePlayerRef.current;
      if (!player) return;

      if (previewingVoiceId === resource.id && player.isPlaying()) {
        stopAllAudio(true);
        return;
      }

      stopAllAudio(true);

      // 1. Real stored PCM sample backed by AudioCore.buffers (zero neural init!)
      if (resource.sampleAudio) {
        const asset = audioCore.buffers.getAsset(resource.sampleAudio.assetId);
        if (asset && !asset.isDisposed() && asset.length > 0) {
          setPreviewingVoiceId(resource.id);
          voiceLibraryStore.recordRecent(resource.id);
          const started = await audioCore.transport.play({
            assetId: resource.sampleAudio.assetId,
            offsetSec: 0,
            loop: false,
            bypassDsp: true,
            onEnded: () => setPreviewingVoiceId(null),
          });
          if (!started) {
            setPreviewingVoiceId(null);
            showToast(
              `No se pudo reproducir la muestra de «${resource.name}».`,
              'warn',
            );
          }
          return;
        }
      }

      // 2. Optional live OS preview for already-available non-PCM Web Speech voice
      if (
        !resource.capabilities.outputsPcmBuffer &&
        resource.availability === 'available'
      ) {
        const found = ttsRegistry.findVoiceByProvider(
          resource.sourceEngine.providerId,
          resource.voiceId,
        );
        if (found) {
          setPreviewingVoiceId(resource.id);
          voiceLibraryStore.recordRecent(resource.id);
          try {
            const result = await found.provider.synthesize({
              text: found.voice.samplePhrase,
              voiceId: found.voice.id,
              speed: clamp(activeDsp.rate, 0.7, 1.4),
              pitchSemitones: activeDsp.pitchSemitones,
            });
            if (result.mode === 'live-speech') {
              const started = player.playWebSpeech(
                result.utteranceSpec.text,
                activeDsp,
                {
                  voiceURI: result.utteranceSpec.voiceURI,
                  lang: result.utteranceSpec.lang,
                  estimatedDurationSec: result.estimatedDurationSec,
                  offsetSec: 0,
                  loop: false,
                  onEnded: () => setPreviewingVoiceId(null),
                  onError: () => {
                    setPreviewingVoiceId(null);
                    showToast(
                      `No se pudo ejecutar la vista previa en vivo de «${resource.name}».`,
                      'warn',
                    );
                  },
                },
              );
              if (!started) setPreviewingVoiceId(null);
              return;
            }
          } catch (err) {
            setPreviewingVoiceId(null);
            showToast(
              err instanceof Error ? err.message : 'Error en vista previa en vivo.',
              'err',
            );
            return;
          }
        }
      }

      // 3. No stored sample & engine not initialized/disconnected: honest message, ZERO downloads
      gameAudio.playCrispClick();
      showToast(
        `«${resource.name}» no tiene muestra almacenada (${ENGINE_STATE_LABELS[resource.availability]}). Cambia a Vista detallada para adjuntar un audio local sin descargar modelos.`,
        'warn',
      );
    },
    [
      previewingVoiceId,
      stopAllAudio,
      audioCore,
      voiceLibraryStore,
      activeDsp,
      showToast,
    ],
  );

  const handleAttachVoiceSampleFile = useCallback(
    async (resource: VoiceResource, file: File) => {
      try {
        const attached = await voiceLibraryStore.attachSampleFromFile(
          resource.id,
          file,
        );
        gameAudio.playConfirmSelect();
        showToast(
          `Muestra adjuntada a «${resource.name}»: ${attached.fileName} (${numberFormatter.format(attached.durationSec)} s).`,
          'ok',
        );
      } catch (err) {
        gameAudio.playErrorBuzz();
        showToast(
          err instanceof Error
            ? err.message
            : 'No se pudo decodificar la muestra local.',
          'err',
        );
      }
    },
    [voiceLibraryStore, showToast],
  );

  const handleSaveActiveClipAsVoiceSample = useCallback(
    async (resource: VoiceResource) => {
      if (!activeClip?.assetId) {
        gameAudio.playErrorBuzz();
        showToast(
          'El segmento activo no tiene audio PCM real para guardar como muestra.',
          'warn',
        );
        return;
      }
      const saved = await voiceLibraryStore.attachSampleFromAsset(
        resource.id,
        activeClip.assetId,
        activeClip.audioState === 'imported' ? 'imported' : 'generated',
        activeClip.sourceFileName || `${resource.name}_muestra.wav`,
      );
      if (saved) {
        gameAudio.playConfirmSelect();
        showToast(
          `Clip actual guardado como muestra real de «${resource.name}» (${numberFormatter.format(saved.durationSec)} s).`,
          'ok',
        );
      } else {
        gameAudio.playErrorBuzz();
        showToast('No se pudo copiar el búfer PCM del clip activo.', 'err');
      }
    },
    [activeClip, voiceLibraryStore, showToast],
  );

  const handleDetachVoiceSample = useCallback(
    async (resource: VoiceResource) => {
      if (previewingVoiceId === resource.id) {
        stopAllAudio(true);
      }
      await voiceLibraryStore.detachSample(resource.id);
      gameAudio.playCrispClick();
      showToast(`Muestra desvinculada de «${resource.name}».`, 'ok');
    },
    [previewingVoiceId, stopAllAudio, voiceLibraryStore, showToast],
  );

  // --- NON-DESTRUCTIVE REAL-TIME DSP & OFFLINE PREVIEW REPROCESSING ---
  const reprocessActiveClipWithDsp = useCallback(
    (seg: ScriptBlock, nextDsp: VoiceDspParams) => {
      // 1. Update live EffectsChain + AudioWorklet immediately & click-free mid-playback
      audioCore.transport.setEffectsParams(
        toAudioDspParams(nextDsp, assistOnRef.current),
        dspBypass,
      );

      const existing = clips[seg.id];
      if (!existing || existing.dryPcm.length === 0) return;

      // 2. Debounced non-destructive offline preview update (waveform peaks & peak dBFS)
      if (dspPreviewDebounceRef.current) {
        window.clearTimeout(dspPreviewDebounceRef.current);
      }
      dspPreviewAbortRef.current?.abort();

      dspPreviewDebounceRef.current = window.setTimeout(() => {
        const controller = new AbortController();
        dspPreviewAbortRef.current = controller;
        const segDoc =
          waveformDocs[seg.id] && waveformDocs[seg.id].assetId === existing.assetId
            ? waveformDocs[seg.id]
            : null;
        void reprocessClipNonDestructive(
          existing,
          nextDsp,
          assistOnRef.current,
          controller.signal,
          segDoc,
        )
          .then((updatedClip) => {
            if (controller.signal.aborted) return;
            setClips((prev) => {
              const cur = prev[seg.id];
              if (!cur || cur.assetId !== updatedClip.assetId) return prev;
              return { ...prev, [seg.id]: updatedClip };
            });
            setSegments((prev) =>
              prev.map((b) =>
                b.id === seg.id && b.audioAssetId === updatedClip.assetId
                  ? { ...b, realDurationSec: updatedClip.durationSec }
                  : b,
              ),
            );
          })
          .catch(() => {
            // Ignore aborted preview renders
          });
      }, 65);
    },
    [clips, waveformDocs, audioCore, dspBypass],
  );

  const applyUpdatedEffectChain = useCallback(
    (
      nextChain: EffectChainConfig,
      undoLabel?: string,
      slotOverride?: AbSnapshotSlot,
      mergeKey?: string,
    ) => {
      if (!activeSegment) return;
      const segId = activeSegment.id;
      const targetSlot = slotOverride ?? activeAbSlot;
      const beforeChain = cloneEffectChainConfig(activeEffectChain);
      const clonedNext = cloneEffectChainConfig(nextChain);

      const applyChainSnapshot = (chainSnap: EffectChainConfig) => {
        const clonedSnap = cloneEffectChainConfig(chainSnap);
        setAbSlotsBySegment((prev) => {
          const cur = prev[segId] ?? {
            A: cloneEffectChainConfig(beforeChain),
            B: cloneEffectChainConfig(beforeChain),
          };
          return {
            ...prev,
            [segId]: {
              ...cur,
              [targetSlot]: clonedSnap,
            },
          };
        });

        const curSeg =
          segmentsRef.current.find((s) => s.id === segId) ?? activeSegment;
        const synced = syncLegacyDspFromEffectChain(
          clonedSnap,
          curSeg.synthesisParams,
        );
        const updatedParams = {
          ...synced,
          bypass: curSeg.synthesisParams.bypass,
        };
        setSegments((prev) =>
          prev.map((s) =>
            s.id === segId
              ? {
                  ...s,
                  synthesisParams: updatedParams,
                  estimatedDurationSec: estimateBlockDurationSec(
                    s.text,
                    updatedParams.rate,
                    s.pauseBeforeMs,
                    s.pauseAfterMs,
                  ),
                }
              : s,
          ),
        );
        audioCore.transport.setActiveSnapshotSlot(targetSlot);
        audioCore.transport.setEffectsParams(
          toAudioDspParams(updatedParams, assistOnRef.current),
          dspBypass,
        );
        if (clipsRef.current[segId]) {
          reprocessActiveClipWithDsp(curSeg, updatedParams);
        }
        markProjectDirty();
      };

      commandHistory.execute(
        createSnapshotCommand({
          label: undoLabel ?? 'Ajustar cadena DSP',
          category: 'dsp',
          before: beforeChain,
          after: clonedNext,
          mergeKey,
          mergeWindowMs: 650,
          apply: applyChainSnapshot,
        }),
      );
    },
    [
      activeSegment,
      activeAbSlot,
      activeEffectChain,
      commandHistory,
      audioCore,
      dspBypass,
      reprocessActiveClipWithDsp,
      markProjectDirty,
    ],
  );

  /**
   * Switches between live A/B snapshots (`slotA` and `slotB`) in place during
   * playback with click-free parameter transitions — NEVER restarting playback!
   */
  const handleSelectAbSlot = useCallback(
    (nextSlot: AbSnapshotSlot) => {
      if (!activeSegment || nextSlot === activeAbSlot) return;
      const segId = activeSegment.id;
      const currentChainClone = cloneEffectChainConfig(activeEffectChain);
      const existingPair = abSlotsBySegment[segId];
      const nextPair = {
        A:
          activeAbSlot === 'A'
            ? currentChainClone
            : existingPair?.A
              ? cloneEffectChainConfig(existingPair.A)
              : cloneEffectChainConfig(currentChainClone),
        B:
          activeAbSlot === 'B'
            ? currentChainClone
            : existingPair?.B
              ? cloneEffectChainConfig(existingPair.B)
              : cloneEffectChainConfig(currentChainClone),
      };

      setAbSlotsBySegment((prev) => ({
        ...prev,
        [segId]: nextPair,
      }));
      setActiveAbSlot(nextSlot);
      audioCore.transport.setActiveSnapshotSlot(nextSlot);

      const targetChain = nextPair[nextSlot];
      const synced = syncLegacyDspFromEffectChain(
        targetChain,
        activeSegment.synthesisParams,
      );
      const updatedParams = {
        ...synced,
        bypass: activeSegment.synthesisParams.bypass,
      };
      setSegments((prev) =>
        prev.map((s) =>
          s.id === segId
            ? {
                ...s,
                synthesisParams: updatedParams,
                estimatedDurationSec: estimateBlockDurationSec(
                  s.text,
                  updatedParams.rate,
                  s.pauseBeforeMs,
                  s.pauseAfterMs,
                ),
              }
            : s,
        ),
      );
      audioCore.transport.setEffectsParams(
        toAudioDspParams(updatedParams, assistOnRef.current),
        dspBypass,
      );
      if (clips[segId]) {
        reprocessActiveClipWithDsp(activeSegment, updatedParams);
      }
      markProjectDirty();
    },
    [
      activeSegment,
      activeAbSlot,
      activeEffectChain,
      abSlotsBySegment,
      audioCore,
      dspBypass,
      clips,
      reprocessActiveClipWithDsp,
      markProjectDirty,
    ],
  );

  const handleCopyAbSlot = useCallback(
    (from: AbSnapshotSlot, to: AbSnapshotSlot) => {
      if (!activeSegment || from === to) return;
      const segId = activeSegment.id;
      const existing = abSlotsBySegment[segId];
      const sourceChain =
        from === activeAbSlot
          ? cloneEffectChainConfig(activeEffectChain)
          : existing?.[from]
            ? cloneEffectChainConfig(existing[from])
            : cloneEffectChainConfig(activeEffectChain);

      setAbSlotsBySegment((prev) => {
        const cur = prev[segId] ?? {
          A: cloneEffectChainConfig(activeEffectChain),
          B: cloneEffectChainConfig(activeEffectChain),
        };
        return {
          ...prev,
          [segId]: {
            ...cur,
            [from]: cloneEffectChainConfig(sourceChain),
            [to]: cloneEffectChainConfig(sourceChain),
          },
        };
      });

      if (to === activeAbSlot) {
        applyUpdatedEffectChain(
          sourceChain,
          `Copiar cadena DSP (${from} → ${to})`,
          to,
        );
      } else {
        markProjectDirty();
      }
      showToast(`Cadena copiada: Ranura ${from} → Ranura ${to}.`, 'ok');
    },
    [
      activeSegment,
      abSlotsBySegment,
      activeAbSlot,
      activeEffectChain,
      applyUpdatedEffectChain,
      markProjectDirty,
      showToast,
    ],
  );

  const handleUpdateEffectModuleParams = useCallback(
    (moduleId: string, patch: Partial<EffectModuleParams>) => {
      const targetMod = activeEffectChain.modules.find((m) => m.id === moduleId);
      const nextChain: EffectChainConfig = {
        version: 1,
        modules: activeEffectChain.modules.map((m) => {
          if (m.id !== moduleId || m.availability === 'extension_only') {
            return m;
          }
          const mergedParams: EffectModuleParams = { ...m.params };
          for (const [k, v] of Object.entries(patch)) {
            if (v !== undefined) mergedParams[k] = v;
          }
          return { ...m, params: mergedParams };
        }),
      };
      applyUpdatedEffectChain(
        nextChain,
        `Ajustar ${targetMod?.name ?? 'módulo DSP'}`,
        undefined,
        `dsp_mod_${activeSegmentId}_${moduleId}_${Object.keys(patch).sort().join('_')}`,
      );
    },
    [activeEffectChain, activeSegmentId, applyUpdatedEffectChain],
  );

  const handleToggleEffectModule = useCallback(
    (moduleId: string, enabled: boolean) => {
      const targetMod = activeEffectChain.modules.find((m) => m.id === moduleId);
      const nextChain: EffectChainConfig = {
        version: 1,
        modules: activeEffectChain.modules.map((m) =>
          m.id === moduleId && m.availability === 'implemented'
            ? { ...m, enabled }
            : m,
        ),
      };
      applyUpdatedEffectChain(
        nextChain,
        `${enabled ? 'Activar' : 'Desactivar'} ${targetMod?.name ?? 'módulo DSP'}`,
      );
    },
    [activeEffectChain, applyUpdatedEffectChain],
  );

  const handleReorderEffectModule = useCallback(
    (fromIndex: number, toIndex: number) => {
      const nextChain = reorderModulesInChain(
        activeEffectChain,
        fromIndex,
        toIndex,
      );
      applyUpdatedEffectChain(nextChain, 'Reordenar cadena DSP');
    },
    [activeEffectChain, applyUpdatedEffectChain],
  );

  const handleResetEffectModule = useCallback(
    (moduleId: string) => {
      const target = activeEffectChain.modules.find((m) => m.id === moduleId);
      const nextChain = resetSingleModuleInChain(activeEffectChain, moduleId);
      applyUpdatedEffectChain(
        nextChain,
        `Restablecer módulo: ${target?.name ?? moduleId}`,
      );
    },
    [activeEffectChain, applyUpdatedEffectChain],
  );

  const handleResetEffectChain = useCallback(() => {
    applyUpdatedEffectChain(
      createDefaultEffectChainConfig(),
      'Restablecer cadena vocal',
    );
    showToast('Cadena de efectos restablecida a valores predeterminados.', 'ok');
  }, [applyUpdatedEffectChain, showToast]);

  const handleDspChange = useCallback(
    <K extends keyof VoiceDspParams>(key: K, value: VoiceDspParams[K]) => {
      if (!activeSegment) return;
      const segId = activeSegment.id;
      const beforeDsp = {
        ...activeSegment.synthesisParams,
        effectChain: activeSegment.synthesisParams.effectChain
          ? cloneEffectChainConfig(activeSegment.synthesisParams.effectChain)
          : cloneEffectChainConfig(activeEffectChain),
      };
      const baseWithoutChain: VoiceDspParams = {
        ...activeSegment.synthesisParams,
        [key]: value,
        effectChain: undefined,
      };
      const nextChain = legacyDspToEffectChainConfig(baseWithoutChain);
      const updatedDsp = {
        ...activeSegment.synthesisParams,
        [key]: value,
        effectChain: nextChain,
      };

      const applyDspState = (dspSnap: typeof updatedDsp) => {
        const chainCopy = dspSnap.effectChain
          ? cloneEffectChainConfig(dspSnap.effectChain)
          : legacyDspToEffectChainConfig(dspSnap);
        setAbSlotsBySegment((prev) => {
          const cur = prev[segId] ?? {
            A: cloneEffectChainConfig(activeEffectChain),
            B: cloneEffectChainConfig(activeEffectChain),
          };
          return {
            ...prev,
            [segId]: {
              ...cur,
              [activeAbSlot]: chainCopy,
            },
          };
        });
        const curSeg =
          segmentsRef.current.find((s) => s.id === segId) ?? activeSegment;
        setSegments((prev) =>
          prev.map((s) =>
            s.id === segId
              ? {
                  ...s,
                  synthesisParams: { ...dspSnap, effectChain: chainCopy },
                  estimatedDurationSec: estimateBlockDurationSec(
                    s.text,
                    dspSnap.rate,
                    s.pauseBeforeMs,
                    s.pauseAfterMs,
                  ),
                }
              : s,
          ),
        );
        audioCore.transport.setEffectsParams(
          toAudioDspParams(dspSnap, assistOnRef.current),
          dspBypass,
        );
        const existing = clipsRef.current[segId];
        if (existing && (key !== 'rate' || existing.audioState === 'imported')) {
          reprocessActiveClipWithDsp(curSeg, dspSnap);
        }
        markProjectDirty();
      };

      const dspLabels: Partial<Record<keyof VoiceDspParams, string>> = {
        rate: 'Velocidad vocal',
        pitchSemitones: 'Tono vocal',
        warmth: 'Calidez vocal',
        presence: 'Presencia vocal',
        compression: 'Compresión vocal',
        gainDb: 'Ganancia vocal',
        reverbMix: 'Mezcla de reverberación',
        fxEq: 'Alternar Ecualizador',
        fxCompressor: 'Alternar Compresor',
        fxDeEsser: 'Alternar De-esser',
        fxReverb: 'Alternar Reverberación',
        fxRadio: 'Alternar Radio',
        fxRobotic: 'Alternar Modulación Robótica',
      };

      commandHistory.execute(
        createSnapshotCommand({
          label: dspLabels[key] ?? `Ajustar ${String(key)}`,
          category: 'dsp',
          before: beforeDsp,
          after: updatedDsp,
          mergeKey: `dsp_param_${segId}_${String(key)}`,
          mergeWindowMs: 650,
          apply: applyDspState,
        }),
      );
    },
    [
      activeSegment,
      activeEffectChain,
      activeAbSlot,
      commandHistory,
      audioCore,
      dspBypass,
      reprocessActiveClipWithDsp,
      markProjectDirty,
    ],
  );

  // --- VOICE, IMPORTED SAMPLE, PRESET & SEGMENT EDITING (ZERO AUTO-DOWNLOAD) ---
  const handleSelectVoice = useCallback(
    (voice: TTSVoice) => {
      if (!activeSegment) return;
      stopAllAudio(true);

      // Selecting an imported sample from DevelopmentAudioProvider immediately loads its PCM into the active clip
      if (voice.isImportedSample && voice.providerId === developmentAudioProvider.id) {
        void assignImportedSampleToSegment(voice.id, activeSegment).then(
          (clip) => {
            if (clip) {
              gameAudio.playConfirmSelect();
              showToast(
                `Audio importado asignado al clip: ${voice.name} (${numberFormatter.format(clip.durationSec)} s).`,
                'ok',
              );
            }
          },
        );
        return;
      }

      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const afterBlocks = beforeBlocks.map((s) =>
        s.id === activeSegment.id
          ? { ...s, voiceId: voice.id, providerId: voice.providerId }
          : s,
      );
      setSegments(afterBlocks);
      recordSegmentsCommand(`Voz: ${voice.name}`, 'script', beforeBlocks, afterBlocks);
      const provider = ttsRegistry.getProvider(voice.providerId);
      if (provider) {
        ttsRegistry.setActiveProvider(provider.id);
        const stateLabel = ENGINE_STATE_LABELS[provider.getEngineState()];
        if (provider.getEngineState() !== 'available') {
          showToast(
            `Voz seleccionada: ${voice.name} (${stateLabel}).`,
            'warn',
          );
        } else if (!provider.capabilities.outputsPcmBuffer) {
          showToast(
            `Voz asignada: ${voice.name} (${provider.name} · reproducción en vivo).`,
            'ok',
          );
        } else {
          showToast(
            `Voz asignada: ${voice.name}. Pulsa «Generar voz» para sintetizar PCM.`,
            'ok',
          );
        }
      }
      gameAudio.playCrispClick();
    },
    [
      activeSegment,
      stopAllAudio,
      recordSegmentsCommand,
      assignImportedSampleToSegment,
      showToast,
    ],
  );

  const handleSelectVoiceResource = useCallback(
    (resource: VoiceResource) => {
      voiceLibraryStore.recordRecent(resource.id);
      const found = ttsRegistry.findVoiceByProvider(
        resource.sourceEngine.providerId,
        resource.voiceId,
      );
      if (found) {
        handleSelectVoice(found.voice);
      }
    },
    [voiceLibraryStore, handleSelectVoice],
  );

  // --- STRICT 4-CATEGORY PRESET APPLICATION (DSP vs EFFECT vs MASTERING vs VOICE/TTS) ---
  const handleApplyProcessingPreset = useCallback(
    (preset: ProcessingPreset) => {
      if (!activeSegment) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const nextChain = cloneEffectChainConfig(preset.chainConfig);
      const synced = syncLegacyDspFromEffectChain(
        nextChain,
        activeSegment.synthesisParams,
      );
      const nextDsp = { ...synced, bypass: activeSegment.synthesisParams.bypass };

      const afterBlocks = beforeBlocks.map((s) =>
        s.id === activeSegment.id
          ? {
              ...s,
              presetId: preset.id,
              synthesisParams: nextDsp,
              estimatedDurationSec: estimateBlockDurationSec(
                s.text,
                nextDsp.rate,
                s.pauseBeforeMs,
                s.pauseAfterMs,
              ),
            }
          : s,
      );

      setAbSlotsBySegment((prev) => {
        const cur = prev[activeSegment.id] ?? {
          A: cloneEffectChainConfig(activeEffectChain),
          B: cloneEffectChainConfig(activeEffectChain),
        };
        return {
          ...prev,
          [activeSegment.id]: {
            ...cur,
            [activeAbSlot]: cloneEffectChainConfig(nextChain),
          },
        };
      });

      setSegments(afterBlocks);
      recordSegmentsCommand(
        `Preajuste DSP: ${preset.name}`,
        'presets',
        beforeBlocks,
        afterBlocks,
      );
      reprocessActiveClipWithDsp(activeSegment, nextDsp);
      gameAudio.playConfirmSelect();
      showToast(
        trRef.current(
          `Preajuste aplicado: ${preset.name} (sin alterar motor TTS)`,
          `Preset applied: ${preset.name} (TTS engine unchanged)`,
          `已应用预设：${preset.name}（不更改 TTS 引擎）`,
          `プリセットを適用しました: ${preset.name}（TTS エンジンは変更なし）`,
          `프리셋 적용됨: ${preset.name} (TTS 엔진 변경 없음)`,
          `Пресет применён: ${preset.name} (движок TTS не изменён)`,
        ),
        'ok',
      );
    },
    [
      activeSegment,
      activeEffectChain,
      activeAbSlot,
      recordSegmentsCommand,
      reprocessActiveClipWithDsp,
      showToast,
    ],
  );

  const handleApplyEffectPreset = useCallback(
    (preset: EffectPreset) => {
      if (!activeSegment) return;
      const nextChain = applyEffectPresetToChain(activeEffectChain, preset);
      applyUpdatedEffectChain(nextChain, `Efecto: ${preset.name}`);
      gameAudio.playConfirmSelect();
      const modName =
        EFFECT_MODULE_DEFINITIONS[preset.effectType]?.name ?? preset.effectType;
      showToast(
        `Efecto individual aplicado: ${preset.name} (solo módulo ${modName})`,
        'ok',
      );
    },
    [activeSegment, activeEffectChain, applyUpdatedEffectChain, showToast],
  );

  const handleApplyMasteringPreset = useCallback(
    (preset: MasteringPreset) => {
      const cfg: MasteringConfig = { ...preset.mastering };
      setActiveMasteringPresetId(preset.id);
      setActiveMasteringConfig(cfg);
      setExportSampleRate(cfg.sampleRate);
      setExportNormalize(cfg.enableNormalization);

      // Keep Mixer Master BS.1770 normalization & peak limiter synced with Mastering Preset
      const syncedProject = updateMasterLoudness(multitrackProjectRef.current, {
        normalizationEnabled: cfg.enableNormalization,
        targetLufs: cfg.targetLoudnessLufs,
        peakLimiterEnabled: cfg.limiterEnabled,
        peakCeilingDb: cfg.limiterCeilingDb,
        limiterReleaseMs: cfg.limiterReleaseMs,
      });
      setMultitrackProject(syncedProject);
      audioCore.multitrack.updateLiveTrackParams(syncedProject);

      // Mirror output limiter ceiling/drive/release into live auditioning chain for parity
      if (activeSegment) {
        const masteredChain = applyMasteringToEffectChain(
          activeEffectChain,
          cfg,
        );
        applyUpdatedEffectChain(masteredChain, `Masterización: ${preset.name}`);
      }
      gameAudio.playConfirmSelect();
      showToast(
        `Masterización aplicada: ${preset.name} (${cfg.sampleRate / 1000} kHz · ${cfg.bitDepth}-bit · ${cfg.channels === 'stereo' ? 'Estéreo' : 'Mono'})`,
        'ok',
      );
    },
    [activeSegment, activeEffectChain, applyUpdatedEffectChain, showToast],
  );

  const handleApplyVoicePreset = useCallback(
    (preset: VoicePreset) => {
      if (!activeSegment) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const evalRes = presetStore.evaluateVoiceBinding(preset);

      if (evalRes.resolved && evalRes.matchedProvider && evalRes.matchedVoice) {
        const nextEmotion =
          preset.neuralParams.emotion ?? activeSegment.emotion;
        const nextRate =
          typeof preset.neuralParams.speed === 'number'
            ? preset.neuralParams.speed
            : activeSegment.synthesisParams.rate;
        const nextPitch =
          typeof preset.neuralParams.pitch === 'number'
            ? preset.neuralParams.pitch
            : activeSegment.synthesisParams.pitchSemitones;

        ttsRegistry.setActiveProvider(evalRes.matchedProvider.id);
        const afterBlocks = beforeBlocks.map((s) =>
          s.id === activeSegment.id
            ? {
                ...s,
                providerId: evalRes.matchedProvider!.id,
                voiceId: evalRes.matchedVoice!.id,
                voicePresetId: preset.id,
                deferredVoiceBinding: null,
                emotion: nextEmotion,
                synthesisParams: {
                  ...s.synthesisParams,
                  rate: nextRate,
                  pitchSemitones: nextPitch,
                },
              }
            : s,
        );
        setSegments(afterBlocks);
        recordSegmentsCommand(
          `Identidad TTS: ${preset.name}`,
          'presets',
          beforeBlocks,
          afterBlocks,
        );
        gameAudio.playConfirmSelect();
        showToast(
          `Identidad TTS aplicada: ${preset.name} (${evalRes.matchedVoice.name}) · Requiere regenerar audio.`,
          'ok',
        );
      } else {
        const afterBlocks = beforeBlocks.map((s) =>
          s.id === activeSegment.id
            ? {
                ...s,
                voicePresetId: preset.id,
                emotion: preset.neuralParams.emotion ?? s.emotion,
                deferredVoiceBinding: {
                  presetId: preset.id,
                  presetName: preset.name,
                  targetProviderId: preset.targetProviderId,
                  targetProviderName: preset.targetProviderName,
                  targetVoiceId: preset.targetVoiceId,
                  targetVoiceName: preset.targetVoiceName,
                  targetModelId: preset.targetModelId ?? null,
                  language: preset.language ?? null,
                  neuralParams: { ...preset.neuralParams },
                  pending: true,
                  assignedAt: Date.now(),
                  resolvedAt: null,
                },
              }
            : s,
        );
        setSegments(afterBlocks);
        recordSegmentsCommand(
          `Identidad pendiente: ${preset.name}`,
          'presets',
          beforeBlocks,
          afterBlocks,
        );
        gameAudio.playCrispClick();
        showToast(
          `Motor pendiente (${preset.targetProviderName}): identidad «${preset.name}» conservada y se restaurará al conectar.`,
          'warn',
        );
      }
    },
    [activeSegment, recordSegmentsCommand, presetStore, showToast],
  );

  const handleApplyStudioPreset = useCallback(
    (preset: StudioPreset) => {
      if (preset.category === 'processing') {
        handleApplyProcessingPreset(preset);
      } else if (preset.category === 'effect') {
        handleApplyEffectPreset(preset);
      } else if (preset.category === 'mastering') {
        handleApplyMasteringPreset(preset);
      } else {
        handleApplyVoicePreset(preset);
      }
    },
    [
      handleApplyProcessingPreset,
      handleApplyEffectPreset,
      handleApplyMasteringPreset,
      handleApplyVoicePreset,
    ],
  );

  const handleRestoreDeferredBlock = useCallback(
    (blockId: string) => {
      const target = segments.find((s) => s.id === blockId);
      const db = target?.deferredVoiceBinding;
      if (!target || !db) return;
      const provider = ttsRegistry.getProvider(db.targetProviderId);
      if (!provider || provider.getEngineState() !== 'available') {
        gameAudio.playErrorBuzz();
        showToast(
          `El motor ${db.targetProviderName} aún no está disponible.`,
          'warn',
        );
        return;
      }
      const voices = provider.getVoices();
      const matchedVoice =
        voices.find((v) => v.id === db.targetVoiceId) ??
        (db.targetVoiceId === 'default_es'
          ? voices.find((v) => v.languageGroup === 'es') ?? voices[0]
          : voices[0]);
      if (!matchedVoice) {
        gameAudio.playErrorBuzz();
        showToast(
          `La voz «${db.targetVoiceId}» no figura en el catálogo activo de ${provider.name}.`,
          'warn',
        );
        return;
      }
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      ttsRegistry.setActiveProvider(provider.id);
      const afterBlocks = beforeBlocks.map((s) =>
        s.id === blockId
          ? {
              ...s,
              providerId: provider.id,
              voiceId: matchedVoice.id,
              voicePresetId: db.presetId,
              deferredVoiceBinding: null,
              emotion: db.neuralParams.emotion ?? s.emotion,
              synthesisParams: {
                ...s.synthesisParams,
                rate:
                  typeof db.neuralParams.speed === 'number'
                    ? db.neuralParams.speed
                    : s.synthesisParams.rate,
                pitchSemitones:
                  typeof db.neuralParams.pitch === 'number'
                    ? db.neuralParams.pitch
                    : s.synthesisParams.pitchSemitones,
              },
            }
          : s,
      );
      setSegments(afterBlocks);
      recordSegmentsCommand(
        `Restaurar identidad: ${db.presetName}`,
        'presets',
        beforeBlocks,
        afterBlocks,
      );
      gameAudio.playConfirmSelect();
      showToast(
        `Identidad restaurada en «${target.title}»: ${matchedVoice.name} (${provider.name}).`,
        'ok',
      );
    },
    [segments, recordSegmentsCommand, showToast],
  );

  const handleRestoreAllResolvedBlocks = useCallback(() => {
    const readyIds = segments
      .filter((b) => b.deferredVoiceBinding && !b.deferredVoiceBinding.pending)
      .map((b) => b.id);
    if (readyIds.length === 0) return;
    for (const id of readyIds) {
      handleRestoreDeferredBlock(id);
    }
  }, [segments, handleRestoreDeferredBlock]);

  const handleClearDeferredBlock = useCallback((blockId: string) => {
    setSegments((prev) =>
      prev.map((s) =>
        s.id === blockId ? { ...s, deferredVoiceBinding: null } : s,
      ),
    );
    gameAudio.playCrispClick();
  }, []);

  const handleApplyPreset = useCallback(
    (preset: VocalPreset) => {
      const storeProc = presetStore.getPresetById(preset.id);
      if (storeProc && storeProc.category === 'processing') {
        handleApplyProcessingPreset(storeProc);
        return;
      }
      if (!activeSegment) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const nextChain = preset.dsp.effectChain
        ? cloneEffectChainConfig(preset.dsp.effectChain)
        : legacyDspToEffectChainConfig(preset.dsp);
      const nextDsp: VoiceDspParams = {
        ...preset.dsp,
        effectChain: nextChain,
      };
      setAbSlotsBySegment((prev) => {
        const cur = prev[activeSegment.id] ?? {
          A: cloneEffectChainConfig(activeEffectChain),
          B: cloneEffectChainConfig(activeEffectChain),
        };
        return {
          ...prev,
          [activeSegment.id]: {
            ...cur,
            [activeAbSlot]: cloneEffectChainConfig(nextChain),
          },
        };
      });
      const afterBlocks = beforeBlocks.map((s) =>
        s.id === activeSegment.id
          ? {
              ...s,
              presetId: preset.id,
              synthesisParams: { ...nextDsp, bypass: s.synthesisParams.bypass },
              estimatedDurationSec: estimateBlockDurationSec(
                s.text,
                nextDsp.rate,
                s.pauseBeforeMs,
                s.pauseAfterMs,
              ),
            }
          : s,
      );
      setSegments(afterBlocks);
      recordSegmentsCommand(
        `Preajuste: ${preset.name}`,
        'presets',
        beforeBlocks,
        afterBlocks,
      );
      reprocessActiveClipWithDsp(activeSegment, nextDsp);
      gameAudio.playConfirmSelect();
      showToast(
        trRef.current(
          `Preajuste aplicado: ${preset.name}`,
          `Preset applied: ${preset.name}`,
          `已应用预设：${preset.name}`,
          `プリセットを適用しました: ${preset.name}`,
          `프리셋 적용됨: ${preset.name}`,
          `Пресет применён: ${preset.name}`,
        ),
        'ok',
      );
    },
    [
      presetStore,
      handleApplyProcessingPreset,
      activeSegment,
      activeEffectChain,
      activeAbSlot,
      recordSegmentsCommand,
      reprocessActiveClipWithDsp,
      showToast,
    ],
  );

  const handleSaveCustomPreset = useCallback(
    (explicitName?: string) => {
      const customIndex =
        processingPresets.filter((p) => !p.isFactory).length + 1;
      const label =
        (typeof explicitName === 'string' ? explicitName.trim() : '') ||
        `Cadena DSP ${customIndex}`;
      const created = presetStore.createProcessingPreset(
        {
          name: label,
          description:
            'Cadena DSP modular completa guardada desde el Diseñador Vocal (no es un modelo neuronal).',
          folder: 'Personalizados',
          tags: ['dsp', 'personalizado'],
        },
        activeEffectChain,
      );
      if (activeSegment) {
        setSegments((prev) =>
          prev.map((s) =>
            s.id === activeSegment.id ? { ...s, presetId: created.id } : s,
          ),
        );
      }
      gameAudio.playConfirmSelect();
      showToast(`Preajuste de procesamiento guardado: ${label}`, 'ok');
    },
    [processingPresets, presetStore, activeEffectChain, activeSegment, showToast],
  );

  const handleSaveIdentityPresetFromDesigner = useCallback(
    (
      meta: { name: string; folder: string; tags: string[]; description: string },
      chainToSave: EffectChainConfig,
    ) => {
      const created = presetStore.createProcessingPreset(
        {
          name: meta.name,
          description: meta.description,
          folder: meta.folder || 'Identidades DSP',
          tags: meta.tags.length > 0 ? meta.tags : ['dsp', 'identidad'],
        },
        chainToSave,
      );
      if (activeSegment && designerTarget.kind === 'segment') {
        setSegments((prev) =>
          prev.map((s) =>
            s.id === activeSegment.id ? { ...s, presetId: created.id } : s,
          ),
        );
      }
      gameAudio.playConfirmSelect();
      showToast(
        trRef.current(
          `Identidad guardada: «${created.name}» en «${created.folder}».`,
          `Identity saved: "${created.name}" in "${created.folder}".`,
          `已保存声音配置：“${created.name}”（${created.folder}）。`,
          `声の設定を保存しました: 「${created.name}」（${created.folder}）。`,
          `음성 설정 저장됨: "${created.name}" ("${created.folder}").`,
          `Профиль сохранён: «${created.name}» в «${created.folder}».`,
        ),
        'ok',
      );
    },
    [presetStore, activeSegment, designerTarget.kind, showToast],
  );

  const handleSaveEffectPresetFromDesigner = useCallback(
    (moduleType: EffectModuleType, explicitName: string) => {
      const mod = activeEffectChain.modules.find((m) => m.type === moduleType);
      if (!mod || mod.availability === 'extension_only') return;
      const created = presetStore.createEffectPreset(
        {
          name: explicitName.trim() || `${mod.name} Personalizado`,
          description: `Configuración individual del módulo ${mod.name}.`,
          folder: 'Efectos Personalizados',
          tags: [mod.type, 'efecto'],
        },
        {
          effectType: mod.type,
          moduleParams: { ...mod.params },
          enabled: mod.enabled,
        },
      );
      gameAudio.playConfirmSelect();
      showToast(`Preajuste de efecto guardado: ${created.name}`, 'ok');
    },
    [activeEffectChain, presetStore, showToast],
  );

  const handleUpdateSegment = useCallback(
    (segmentId: string, patch: Partial<ScriptBlock>) => {
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const afterBlocks = beforeBlocks.map((s) => {
        if (s.id !== segmentId) return s;
        const next: ScriptBlock = { ...s, ...patch };
        if (
          patch.text !== undefined ||
          patch.pauseBeforeMs !== undefined ||
          patch.pauseAfterMs !== undefined ||
          patch.synthesisParams !== undefined
        ) {
          next.estimatedDurationSec = estimateBlockDurationSec(
            next.text,
            next.synthesisParams.rate,
            next.pauseBeforeMs,
            next.pauseAfterMs,
          );
        }
        return next;
      });
      setSegments(afterBlocks);
      const patchKeys = Object.keys(patch).sort().join('_');
      const label =
        patch.text !== undefined
          ? 'Editar texto de bloque'
          : patch.title !== undefined
            ? 'Renombrar bloque'
            : patch.emotion !== undefined
              ? 'Cambiar emoción'
              : patch.pauseBeforeMs !== undefined ||
                  patch.pauseAfterMs !== undefined
                ? 'Ajustar pausas de bloque'
                : 'Editar bloque de guion';
      recordSegmentsCommand(label, 'script', beforeBlocks, afterBlocks, {
        mergeKey: `seg_patch_${segmentId}_${patchKeys}`,
        mergeWindowMs: 750,
      });
    },
    [recordSegmentsCommand],
  );

  const handleReplaceAllBlocks = useCallback(
    (nextBlocks: ScriptBlock[], undoLabel: string) => {
      if (nextBlocks.length === 0) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const afterActive = nextBlocks.some((b) => b.id === activeSegmentId)
        ? activeSegmentId
        : nextBlocks[0].id;
      setSegments(nextBlocks);
      setActiveSegmentId(afterActive);
      recordSegmentsCommand(undoLabel, 'script', beforeBlocks, nextBlocks, {
        beforeActiveId: activeSegmentId,
        afterActiveId: afterActive,
      });
    },
    [recordSegmentsCommand, activeSegmentId],
  );

  const handleAddSegment = useCallback(() => {
    const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
    const idx = beforeBlocks.length + 1;
    const newId = generateBlockId('seg');
    const text =
      'Nueva línea de guion lista para edición, síntesis o audio local adjunto.';
    const params = { ...activeDsp, bypass: false };
    const newBlock: ScriptBlock = {
      id: newId,
      title: `Bloque ${String(idx).padStart(2, '0')}`,
      voiceId: activeSegment?.voiceId ?? activeVoice?.id ?? null,
      providerId: activeSegment?.providerId ?? activeVoice?.providerId ?? null,
      presetId: activePreset?.id ?? BUILT_IN_PRESETS[0].id,
      emotion: 'neutral',
      synthesisParams: params,
      pauseBeforeMs: 0,
      pauseAfterMs: 300,
      text,
      audioAssetId: null,
      audioOrigin: null,
      sourceFileName: null,
      generationState: 'idle',
      generationError: null,
      estimatedDurationSec: estimateBlockDurationSec(text, params.rate, 0, 300),
      realDurationSec: null,
    };
    const afterBlocks = [...beforeBlocks, newBlock];
    setSegments(afterBlocks);
    setActiveSegmentId(newId);
    setSelectionSec(null);
    recordSegmentsCommand('Añadir bloque', 'script', beforeBlocks, afterBlocks, {
      beforeActiveId: activeSegmentId,
      afterActiveId: newId,
    });
    gameAudio.playCrispClick();
  }, [
    activeSegment,
    activeSegmentId,
    activeVoice,
    activePreset,
    activeDsp,
    recordSegmentsCommand,
  ]);

  const handleDuplicateBlocks = useCallback(
    (blockIds: string[]) => {
      if (blockIds.length === 0) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const targetSet = new Set(blockIds);
      const next: ScriptBlock[] = [];
      let lastCreatedId: string | null = null;
      for (const block of beforeBlocks) {
        next.push(block);
        if (targetSet.has(block.id)) {
          const newId = generateBlockId('dup');
          lastCreatedId = newId;
          next.push(
            cloneScriptBlock(block, {
              resetAudio: true,
              newId,
              titleSuffix: ' (Copia)',
            }),
          );
        }
      }
      setSegments(next);
      const afterActive = lastCreatedId ?? activeSegmentId;
      if (lastCreatedId) setActiveSegmentId(lastCreatedId);
      recordSegmentsCommand(
        blockIds.length === 1
          ? 'Duplicar bloque'
          : `Duplicar ${blockIds.length} bloques`,
        'script',
        beforeBlocks,
        next,
        {
          beforeActiveId: activeSegmentId,
          afterActiveId: afterActive,
        },
      );
      gameAudio.playCrispClick();
    },
    [activeSegmentId, recordSegmentsCommand],
  );

  const handleDuplicateActiveSegment = useCallback(() => {
    if (!activeSegment) return;
    handleDuplicateBlocks([activeSegment.id]);
  }, [activeSegment, handleDuplicateBlocks]);

  const handleDeleteBlocks = useCallback(
    (blockIds: string[]) => {
      if (blockIds.length === 0) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const delSet = new Set(blockIds);
      const remaining = beforeBlocks.filter((s) => !delSet.has(s.id));
      if (remaining.length === 0) {
        gameAudio.playErrorBuzz();
        showToast('El guion requiere al menos un bloque activo.', 'warn');
        return;
      }
      const afterActive = delSet.has(activeSegmentId)
        ? remaining[0].id
        : activeSegmentId;
      setSegments(remaining);
      if (delSet.has(activeSegmentId)) {
        stopPlayback();
        setActiveSegmentId(afterActive);
      }
      recordSegmentsCommand(
        blockIds.length === 1
          ? 'Eliminar bloque'
          : `Eliminar ${blockIds.length} bloques`,
        'script',
        beforeBlocks,
        remaining,
        {
          beforeActiveId: activeSegmentId,
          afterActiveId: afterActive,
        },
      );
      gameAudio.playCrispClick();
    },
    [activeSegmentId, recordSegmentsCommand, stopPlayback, showToast],
  );

  const handleSplitBlocks = useCallback(
    (blockIds: string[], mode: 'paragraphs' | 'sentences') => {
      if (blockIds.length === 0) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const res = splitBlocksByMode(beforeBlocks, new Set(blockIds), mode);
      if (res.createdIds.length === 0) {
        showToast(
          mode === 'paragraphs'
            ? 'No se encontraron saltos de párrafo (líneas en blanco) para dividir.'
            : 'El bloque ya contiene una sola oración.',
          'warn',
        );
        return;
      }
      setSegments(res.blocks);
      recordSegmentsCommand(
        mode === 'paragraphs'
          ? `Dividir por párrafos (+${res.createdIds.length})`
          : `Dividir por oraciones (+${res.createdIds.length})`,
        'script',
        beforeBlocks,
        res.blocks,
      );
      gameAudio.playConfirmSelect();
      showToast(
        `Dividido en ${res.createdIds.length + res.splitSourceCount} bloques conservando voz, preajuste y parámetros.`,
        'ok',
      );
    },
    [recordSegmentsCommand, showToast],
  );

  const handleReorderBlock = useCallback(
    (fromIndex: number, toIndex: number) => {
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= beforeBlocks.length ||
        toIndex >= beforeBlocks.length
      ) {
        return;
      }
      const next = [...beforeBlocks];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setSegments(next);
      recordSegmentsCommand('Reordenar bloques', 'script', beforeBlocks, next);
      gameAudio.playCrispClick();
    },
    [recordSegmentsCommand],
  );

  const handleBulkAssignVoice = useCallback(
    (blockIds: string[], voiceRes: VoiceResource) => {
      if (blockIds.length === 0) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const targetSet = new Set(blockIds);
      voiceLibraryStore.recordRecent(voiceRes.id);
      const afterBlocks = beforeBlocks.map((b) =>
        targetSet.has(b.id)
          ? {
              ...b,
              voiceId: voiceRes.voiceId,
              providerId: voiceRes.sourceEngine.providerId,
            }
          : b,
      );
      setSegments(afterBlocks);
      recordSegmentsCommand(
        blockIds.length === 1
          ? `Asignar voz: ${voiceRes.name}`
          : `Asignar voz a ${blockIds.length} bloques`,
        'script',
        beforeBlocks,
        afterBlocks,
      );
      gameAudio.playConfirmSelect();
      showToast(
        blockIds.length === 1
          ? `Voz «${voiceRes.name}» asignada al bloque.`
          : `Voz «${voiceRes.name}» asignada a ${blockIds.length} bloque(s).`,
        'ok',
      );
    },
    [recordSegmentsCommand, voiceLibraryStore, showToast],
  );

  const handleBulkAssignPreset = useCallback(
    (blockIds: string[], presetId: string) => {
      const preset = presets.find((p) => p.id === presetId);
      if (!preset || blockIds.length === 0) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const targetSet = new Set(blockIds);
      const afterBlocks = beforeBlocks.map((b) =>
        targetSet.has(b.id)
          ? {
              ...b,
              presetId: preset.id,
              synthesisParams: {
                ...preset.dsp,
                bypass: b.synthesisParams.bypass,
              },
              estimatedDurationSec: estimateBlockDurationSec(
                b.text,
                preset.dsp.rate,
                b.pauseBeforeMs,
                b.pauseAfterMs,
              ),
            }
          : b,
      );
      setSegments(afterBlocks);
      recordSegmentsCommand(
        blockIds.length === 1
          ? `Preajuste: ${preset.name}`
          : `Preajuste a ${blockIds.length} bloques`,
        'presets',
        beforeBlocks,
        afterBlocks,
      );
      if (activeSegment && targetSet.has(activeSegment.id)) {
        reprocessActiveClipWithDsp(activeSegment, { ...preset.dsp });
      }
      gameAudio.playConfirmSelect();
      showToast(
        `Preajuste «${preset.name}» aplicado a ${blockIds.length} bloque(s).`,
        'ok',
      );
    },
    [presets, recordSegmentsCommand, activeSegment, reprocessActiveClipWithDsp, showToast],
  );

  const handleChangePronunciationRules = useCallback(
    (nextRules: PronunciationRule[]) => {
      const beforeRules = pronunciationRules.map((r) => ({ ...r }));
      const afterRules = nextRules.map((r) => ({ ...r }));
      commandHistory.execute(
        createSnapshotCommand({
          label: 'Actualizar diccionario de pronunciación',
          category: 'script',
          before: beforeRules,
          after: afterRules,
          apply: (rulesSnap) => {
            setPronunciationRules(rulesSnap.map((r) => ({ ...r })));
            savePronunciationDictionary(rulesSnap);
            markProjectDirty();
          },
        }),
      );
    },
    [pronunciationRules, commandHistory, markProjectDirty],
  );

  // --- UNIFIED STUDIO COMMAND HISTORY UNDO / REDO / JUMP ---
  const handleUndo = useCallback(() => {
    const cmd = commandHistory.undo();
    if (!cmd) return;
    gameAudio.playCrispClick();
    showToast(
      trRef.current(
        `Deshecho: ${cmd.label}`,
        `Undone: ${cmd.label}`,
        `已撤销：${cmd.label}`,
        `元に戻しました: ${cmd.label}`,
        `실행 취소: ${cmd.label}`,
        `Отменено: ${cmd.label}`,
      ),
      'ok',
    );
  }, [commandHistory, showToast]);

  const handleRedo = useCallback(() => {
    const cmd = commandHistory.redo();
    if (!cmd) return;
    gameAudio.playCrispClick();
    showToast(
      trRef.current(
        `Rehecho: ${cmd.label}`,
        `Redone: ${cmd.label}`,
        `已重做：${cmd.label}`,
        `やり直しました: ${cmd.label}`,
        `다시 실행: ${cmd.label}`,
        `Повторено: ${cmd.label}`,
      ),
      'ok',
    );
  }, [commandHistory, showToast]);

  const handleJumpToHistoryStep = useCallback(
    (targetUndoCount: number) => {
      const moved = commandHistory.jumpTo(targetUndoCount);
      if (moved > 0) {
        gameAudio.playCrispClick();
        showToast(
          `Historial desplazado (${moved} operación${moved === 1 ? '' : 'es'}).`,
          'ok',
        );
      }
    },
    [commandHistory, showToast],
  );

  // --- INDEXEDDB PROJECT SAVE, AUTOSAVE, RECOVERY, DUPLICATE, EXPORT & IMPORT ---
  const handleSaveProject = useCallback(async () => {
    setIsProjectBusy(true);
    try {
      savePronunciationDictionary(pronunciationRules);
      const now = Date.now();
      const draftDoc = buildCurrentProjectDocument({
        updatedAt: now,
        lastOpenedAt: now,
      });
      const persistedRefs = await persistLiveAudioAssetsToDb(draftDoc);
      const finalDoc: VoiceForgeProjectDocument = {
        ...draftDoc,
        audioAssets: persistedRefs,
      };
      const res = await saveProjectToDb(finalDoc);
      if (!res.ok) {
        gameAudio.playErrorBuzz();
        showToast(
          res.error || 'No se pudo guardar el proyecto en IndexedDB.',
          'err',
        );
        return;
      }
      await setLastActiveProjectId(finalDoc.id);
      await deleteAutosaveSnapshot(finalDoc.id);
      setLastSavedAt(now);
      setIsProjectDirty(false);
      if (pendingRecoverySnapshot?.projectId === finalDoc.id) {
        setPendingRecoverySnapshot(null);
      }
      await refreshProjectsAndStorage();
      gameAudio.playConfirmSelect();
      showToast(
        trRef.current(
          `Guardado en IndexedDB · ${hhmmssFormatter.format(now)}`,
          `Saved in IndexedDB · ${hhmmssFormatter.format(now)}`,
          `已保存至 IndexedDB · ${hhmmssFormatter.format(now)}`,
          `IndexedDB に保存しました · ${hhmmssFormatter.format(now)}`,
          `IndexedDB에 저장됨 · ${hhmmssFormatter.format(now)}`,
          `Сохранено в IndexedDB · ${hhmmssFormatter.format(now)}`,
        ),
        'ok',
      );
    } finally {
      setIsProjectBusy(false);
    }
  }, [
    pronunciationRules,
    buildCurrentProjectDocument,
    persistLiveAudioAssetsToDb,
    pendingRecoverySnapshot,
    refreshProjectsAndStorage,
    showToast,
  ]);

  // Automatic debounced IndexedDB autosave (~4 seconds after edits, non-blocking!)
  const autosaveTimerRef = useRef<number | null>(null);
  const buildDocForAutosaveRef = useRef(buildCurrentProjectDocument);
  buildDocForAutosaveRef.current = buildCurrentProjectDocument;
  const persistAudioForAutosaveRef = useRef(persistLiveAudioAssetsToDb);
  persistAudioForAutosaveRef.current = persistLiveAudioAssetsToDb;

  useEffect(() => {
    if (!startupHydratedRef.current || !isProjectDirty) return;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      void (async () => {
        try {
          const now = Date.now();
          const draft = buildDocForAutosaveRef.current({ updatedAt: now });
          const refs = await persistAudioForAutosaveRef.current(draft);
          const docWithRefs: VoiceForgeProjectDocument = {
            ...draft,
            audioAssets: refs,
          };
          const ok = await saveAutosaveSnapshot({
            projectId: docWithRefs.id,
            projectName: docWithRefs.name,
            savedAt: now,
            baseSavedAt: lastSavedAt ?? projectCreatedAt,
            reason: 'Autoguardado automático',
            document: docWithRefs,
          });
          if (ok) {
            setLastAutosaveAt(now);
          }
        } catch {
          // Non-blocking background autosave
        }
      })();
    }, 4000);

    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [
    isProjectDirty,
    projectId,
    projectName,
    projectDescription,
    segments,
    waveformDocs,
    multitrackProject,
    abSlotsBySegment,
    dspBypass,
    pronunciationRules,
    activeMasteringPresetId,
    lastSavedAt,
    projectCreatedAt,
  ]);

  const handleOpenProjectById = useCallback(
    async (targetProjectId: string) => {
      setIsProjectBusy(true);
      try {
        const doc = await getProjectFromDb(targetProjectId);
        if (!doc) {
          gameAudio.playErrorBuzz();
          showToast('No se encontró el proyecto seleccionado en IndexedDB.', 'err');
          return;
        }
        await hydrateProjectDocumentIntoStudio(doc, { markDirty: false });
        await refreshProjectsAndStorage();
        gameAudio.playConfirmSelect();
      } finally {
        setIsProjectBusy(false);
      }
    },
    [hydrateProjectDocumentIntoStudio, refreshProjectsAndStorage, showToast],
  );

  const handleDuplicateProjectById = useCallback(
    async (targetProjectId?: string) => {
      setIsProjectBusy(true);
      try {
        const isCurrent = !targetProjectId || targetProjectId === projectId;
        let sourceDoc: VoiceForgeProjectDocument | null = null;
        if (isCurrent) {
          const draft = buildCurrentProjectDocument();
          const refs = await persistLiveAudioAssetsToDb(draft);
          sourceDoc = { ...draft, audioAssets: refs };
        } else {
          sourceDoc = await getProjectFromDb(targetProjectId);
        }
        if (!sourceDoc) {
          showToast('No se pudo cargar el proyecto para duplicarlo.', 'err');
          return;
        }

        const now = Date.now();
        const oldIds = Array.from(collectReferencedAssetIds(sourceDoc));
        const idMap = new Map<string, string>();
        for (const oldId of oldIds) {
          const newAid = `${oldId}_dup_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
          idMap.set(oldId, newAid);
          const stored = await getAudioBlobFromDb(oldId);
          if (stored) {
            await saveAudioBlobToDb({
              ...stored,
              assetId: newAid,
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        const remapped = remapDocumentAssetIds(sourceDoc, idMap);
        const dupDoc: VoiceForgeProjectDocument = {
          ...remapped,
          id: generateProjectId('vfproj'),
          name: `${sourceDoc.name} (Copia)`,
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
        };
        const res = await saveProjectToDb(dupDoc);
        if (!res.ok) {
          gameAudio.playErrorBuzz();
          showToast(res.error || 'Error al duplicar el proyecto.', 'err');
          return;
        }
        await refreshProjectsAndStorage();
        gameAudio.playConfirmSelect();
        showToast(`Proyecto duplicado: «${dupDoc.name}».`, 'ok');
      } finally {
        setIsProjectBusy(false);
      }
    },
    [
      projectId,
      buildCurrentProjectDocument,
      persistLiveAudioAssetsToDb,
      refreshProjectsAndStorage,
      showToast,
    ],
  );

  const handleRenameProjectById = useCallback(
    async (targetProjectId: string, nextName: string) => {
      const clean = nextName.trim();
      if (!clean) return;
      if (targetProjectId === projectId) {
        const beforeName = projectName;
        commandHistory.execute(
          createSnapshotCommand({
            label: 'Renombrar proyecto',
            category: 'project',
            before: beforeName,
            after: clean,
            apply: (v) => {
              setProjectName(v);
              markProjectDirty();
            },
          }),
        );
      }
      const existing = await getProjectFromDb(targetProjectId);
      if (existing) {
        await saveProjectToDb({
          ...existing,
          name: clean,
          updatedAt: Date.now(),
        });
      }
      await refreshProjectsAndStorage();
      gameAudio.playConfirmSelect();
      showToast(`Proyecto renombrado a «${clean}».`, 'ok');
    },
    [projectId, projectName, commandHistory, markProjectDirty, refreshProjectsAndStorage, showToast],
  );

  const handleUpdateCurrentProjectMeta = useCallback(
    (nextName: string, nextDesc: string) => {
      const before = { name: projectName, desc: projectDescription };
      const after = { name: nextName, desc: nextDesc };
      commandHistory.execute(
        createSnapshotCommand({
          label: 'Editar metadatos del proyecto',
          category: 'project',
          before,
          after,
          mergeKey: 'project_meta_edit',
          mergeWindowMs: 700,
          apply: (m) => {
            setProjectName(m.name);
            setProjectDescription(m.desc);
            markProjectDirty();
          },
        }),
      );
    },
    [projectName, projectDescription, commandHistory, markProjectDirty],
  );

  const handleDeleteProjectById = useCallback(
    async (targetProjectId: string) => {
      setIsProjectBusy(true);
      try {
        const liveProtected =
          targetProjectId === projectId
            ? []
            : [
                ...Object.values(clipsRef.current)
                  .map((c) => c.assetId)
                  .filter(Boolean),
                ...multitrackProjectRef.current.clips
                  .map((c) => c.assetId)
                  .filter(Boolean),
              ];
        const res = await deleteProjectFromDb(targetProjectId, liveProtected);
        if (pendingRecoverySnapshot?.projectId === targetProjectId) {
          setPendingRecoverySnapshot(null);
        }
        if (targetProjectId === projectId) {
          setLastSavedAt(null);
          setIsProjectDirty(true);
        }
        await refreshProjectsAndStorage();
        gameAudio.playCrispClick();
        showToast(
          res.orphansDeleted > 0
            ? `Proyecto eliminado y ${res.orphansDeleted} audio(s) huérfano(s) liberados (${formatFileSizeCompact(res.freedBytes)}).`
            : 'Proyecto eliminado de IndexedDB.',
          'ok',
        );
      } finally {
        setIsProjectBusy(false);
      }
    },
    [projectId, pendingRecoverySnapshot, refreshProjectsAndStorage, showToast],
  );

  const handleExportPortableProjectById = useCallback(
    async (targetProjectId?: string) => {
      setIsProjectBusy(true);
      try {
        const isCurrent = !targetProjectId || targetProjectId === projectId;
        let docToExport: VoiceForgeProjectDocument | null = null;
        if (isCurrent) {
          const draft = buildCurrentProjectDocument();
          const refs = await persistLiveAudioAssetsToDb(draft);
          docToExport = { ...draft, audioAssets: refs };
        } else {
          docToExport = await getProjectFromDb(targetProjectId);
        }
        if (!docToExport) {
          gameAudio.playErrorBuzz();
          showToast('No se encontró el proyecto para exportar.', 'err');
          return;
        }
        const res = await exportPortableProjectZip(docToExport, audioCore);
        gameAudio.playConfirmSelect();
        showToast(
          `Paquete portable exportado: ${res.filename} (${formatFileSizeCompact(res.byteLength)} · ${res.audioFileCount} audio(s) WAV32).`,
          'ok',
        );
      } catch (err) {
        gameAudio.playErrorBuzz();
        showToast(
          err instanceof Error
            ? err.message
            : 'Error al exportar paquete portable .vfproj.zip.',
          'err',
        );
      } finally {
        setIsProjectBusy(false);
      }
    },
    [
      projectId,
      buildCurrentProjectDocument,
      persistLiveAudioAssetsToDb,
      audioCore,
      showToast,
    ],
  );

  const handleImportPortableProjectFile = useCallback(
    async (file: File, duplicateAsNewId = true) => {
      setIsProjectBusy(true);
      try {
        const result = await importPortableProjectFile(file, audioCore, {
          duplicateAsNewId,
        });
        await hydrateProjectDocumentIntoStudio(result.document, {
          markDirty: false,
          silentToast: true,
        });
        await refreshProjectsAndStorage();
        setIsProjectManagerOpen(false);
        gameAudio.playConfirmSelect();
        const migNote =
          result.migratedFromVersion < PROJECT_SCHEMA_VERSION
            ? ` (migrado v${result.migratedFromVersion}→v${PROJECT_SCHEMA_VERSION})`
            : '';
        showToast(
          `Proyecto importado: «${result.document.name}»${migNote} · ${result.importedAudioCount} audio(s) binario(s).`,
          result.warnings.length > 0 ? 'warn' : 'ok',
        );
      } catch (err) {
        gameAudio.playErrorBuzz();
        showToast(
          err instanceof Error
            ? err.message
            : 'No se pudo importar el archivo de proyecto.',
          'err',
        );
      } finally {
        setIsProjectBusy(false);
      }
    },
    [
      audioCore,
      hydrateProjectDocumentIntoStudio,
      refreshProjectsAndStorage,
      showToast,
    ],
  );

  const handleCollectOrphanAudioBlobsAction = useCallback(async () => {
    setIsProjectBusy(true);
    try {
      const liveProtected = [
        ...Object.values(clipsRef.current)
          .map((c) => c.assetId)
          .filter(Boolean),
        ...multitrackProjectRef.current.clips
          .map((c) => c.assetId)
          .filter(Boolean),
      ];
      const res = await collectOrphanAudioBlobs(liveProtected);
      await refreshProjectsAndStorage();
      gameAudio.playConfirmSelect();
      showToast(
        res.deletedCount > 0
          ? `Limpieza completada: ${res.deletedCount} blob(s) huérfano(s) eliminados (${formatFileSizeCompact(res.freedBytes)}).`
          : 'No hay audios huérfanos en IndexedDB.',
        'ok',
      );
    } finally {
      setIsProjectBusy(false);
    }
  }, [refreshProjectsAndStorage, showToast]);

  const handleClearOldAutosavesAction = useCallback(async () => {
    setIsProjectBusy(true);
    try {
      const res = await clearOldAutosaves({ keepProjectId: projectId });
      await refreshProjectsAndStorage();
      gameAudio.playCrispClick();
      showToast(
        res.deletedCount > 0
          ? `${res.deletedCount} autoguardado(s) antiguo(s) eliminados (${formatFileSizeCompact(res.freedBytes)}).`
          : 'No había autoguardados antiguos que limpiar.',
        'ok',
      );
    } finally {
      setIsProjectBusy(false);
    }
  }, [projectId, refreshProjectsAndStorage, showToast]);

  const handleRestoreRecoverySnapshot = useCallback(async () => {
    if (!pendingRecoverySnapshot) return;
    setIsRestoringSession(true);
    try {
      await hydrateProjectDocumentIntoStudio(pendingRecoverySnapshot.document, {
        markDirty: true,
        silentToast: true,
      });
      await deleteAutosaveSnapshot(pendingRecoverySnapshot.projectId);
      setPendingRecoverySnapshot(null);
      await refreshProjectsAndStorage();
      gameAudio.playConfirmSelect();
      showToast(
        `Sesión restaurada desde autoguardado («${pendingRecoverySnapshot.projectName}»). Pulsa Ctrl+S para guardar.`,
        'ok',
      );
    } finally {
      setIsRestoringSession(false);
    }
  }, [
    pendingRecoverySnapshot,
    hydrateProjectDocumentIntoStudio,
    refreshProjectsAndStorage,
    showToast,
  ]);

  const handleDiscardRecoverySnapshot = useCallback(async () => {
    if (!pendingRecoverySnapshot) return;
    await deleteAutosaveSnapshot(pendingRecoverySnapshot.projectId);
    setPendingRecoverySnapshot(null);
    await refreshProjectsAndStorage();
    gameAudio.playCrispClick();
    showToast('Instantánea de recuperación descartada.', 'ok');
  }, [pendingRecoverySnapshot, refreshProjectsAndStorage, showToast]);

  // --- EXPORT VALIDATION (Honest origin breakdown: imported vs generated PCM) ---
  const exportDiagnostics = useMemo(() => {
    const total = segments.length;
    const pcmReadySegments = segments.filter(
      (s) => Boolean(clips[s.id] && clips[s.id].dryPcm.length > 0),
    );
    const importedPcmCount = pcmReadySegments.filter(
      (s) => clips[s.id]?.audioState === 'imported',
    ).length;
    const generatedPcmCount = pcmReadySegments.filter(
      (s) => clips[s.id]?.audioState === 'generated',
    ).length;
    const pcmCapableWithoutClip = segments.filter((s) => {
      if (clips[s.id]) return false;
      const { provider } = resolveVoiceAndProviderForSegment(s);
      return Boolean(
        provider?.capabilities.outputsPcmBuffer &&
          !provider.capabilities.isTestEnvironment,
      );
    });
    const liveOnlyCount = segments.filter((s) =>
      isSegmentLiveSpeechOnly(s),
    ).length;
    const clippingSegments = pcmReadySegments.filter(
      (s) => clips[s.id]?.isClipping,
    );
    const zeroClipping = clippingSegments.length === 0;
    const activeHasRealPcm = Boolean(
      activeSegment &&
        clips[activeSegment.id] &&
        clips[activeSegment.id].dryPcm.length > 0,
    );
    const canExportActive = Boolean(
      activeHasRealPcm &&
        activeSegment &&
        (!clips[activeSegment.id].isClipping || exportNormalize),
    );
    const canExportTimeline = Boolean(
      pcmReadySegments.length > 0 && (zeroClipping || exportNormalize),
    );
    const timelineOriginLabel =
      importedPcmCount > 0 && generatedPcmCount > 0
        ? 'Mixto (importado + generado)'
        : importedPcmCount > 0
          ? 'Audio importado'
          : generatedPcmCount > 0
            ? 'Audio generado'
            : 'Sin clips PCM';

    return {
      total,
      pcmReadyCount: pcmReadySegments.length,
      importedPcmCount,
      generatedPcmCount,
      timelineOriginLabel,
      pcmPendingCount: pcmCapableWithoutClip.length,
      liveOnlyCount,
      clippingCount: clippingSegments.length,
      zeroClipping,
      activeIsLiveOnly: isActiveLiveSpeechOnly,
      activeHasRealPcm,
      canExportActive,
      canExportTimeline,
    };
  }, [
    segments,
    clips,
    resolveVoiceAndProviderForSegment,
    isSegmentLiveSpeechOnly,
    activeSegment,
    isActiveLiveSpeechOnly,
    exportNormalize,
  ]);

  const handleExportActiveSegment = useCallback(async () => {
    if (isExportingWav) return;
    if (!activeSegment || !activePreset || !activeClip) {
      gameAudio.playErrorBuzz();
      showToast(
        'Aún no hay audio para exportar. Genera una voz o importa un archivo WAV, MP3 u OGG.',
        'warn',
        {
          label: 'Importar audio local',
          onAction: () => importAudioInputRef.current?.click(),
        },
      );
      return;
    }
    if (activeClip.isClipping && !exportNormalize) {
      gameAudio.playErrorBuzz();
      showToast(
        'El volumen supera el máximo permitido (saturación). Baja el volumen o activa la normalización automática.',
        'err',
      );
      return;
    }
    setIsExportingWav(true);
    try {
      const summary = await exportSegmentWav(
        activeSegment,
        activeVoice,
        activePreset,
        activeClip,
        {
          sampleRate: activeMasteringConfig.sampleRate,
          normalize: activeMasteringConfig.enableNormalization,
          includeRmsJson: exportIncludeRms,
          bypassDsp: dspBypass,
          safetyLimiter: assistOnRef.current,
          mastering: activeMasteringConfig,
          editDocument: activeEditDocument,
          selection: activeSelectionRange,
        },
      );
      setLastExportSummary(summary);
      setExportDecodeProof(
        summary.verification.decodeVerified
          ? `Verificado vía AudioContext compartido (${formatSampleRateKhz(summary.verification.decodedSampleRate ?? summary.sampleRate)} · ${numberFormatter.format(summary.verification.decodedDurationSec ?? summary.durationSec)} s)`
          : null,
      );
      gameAudio.playConfirmSelect();
      showToast(
        trRef.current(
          `WAV verificado y exportado: ${(summary.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(summary.sampleRate)}).`,
          `Verified WAV exported: ${(summary.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(summary.sampleRate)}).`,
          `已校验并导出 WAV：${(summary.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(summary.sampleRate)})。`,
          `検証済み WAV を書き出しました: ${(summary.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(summary.sampleRate)})。`,
          `검증된 WAV 내보내기 완료: ${(summary.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(summary.sampleRate)}).`,
          `Проверенный WAV экспортирован: ${(summary.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(summary.sampleRate)}).`,
        ),
        'ok',
      );
    } catch (err) {
      gameAudio.playErrorBuzz();
      showToast(
        err instanceof Error ? err.message : 'Error al verificar el WAV.',
        'err',
      );
    } finally {
      setIsExportingWav(false);
    }
  }, [
    isExportingWav,
    activeSegment,
    activeVoice,
    activePreset,
    activeClip,
    exportNormalize,
    activeMasteringConfig,
    exportIncludeRms,
    dspBypass,
    activeEditDocument,
    activeSelectionRange,
    showToast,
  ]);

  const handleExportFullTimeline = useCallback(async () => {
    if (isExportingWav) return;
    if (exportDiagnostics.pcmReadyCount === 0) {
      gameAudio.playErrorBuzz();
      showToast(
        'Aún no hay audio para exportar. Genera una voz o importa un archivo WAV, MP3 u OGG.',
        'warn',
        {
          label: 'Importar audio local',
          onAction: () => importAudioInputRef.current?.click(),
        },
      );
      return;
    }
    if (!exportDiagnostics.zeroClipping && !exportNormalize) {
      gameAudio.playErrorBuzz();
      showToast(
        'Hay segmentos con saturación de audio. Baja el volumen o activa la normalización automática.',
        'err',
      );
      return;
    }
    setIsExportingWav(true);
    try {
      const summary = await exportTimelineBundle(
        projectName,
        segments,
        allVoices,
        presets,
        clips,
        {
          sampleRate: activeMasteringConfig.sampleRate,
          normalize: activeMasteringConfig.enableNormalization,
          includeRmsJson: exportIncludeRms,
          bypassDsp: dspBypass,
          safetyLimiter: assistOnRef.current,
          mastering: activeMasteringConfig,
          editDocuments: waveformDocs,
        },
      );
      setLastExportSummary(summary);
      setExportDecodeProof(
        summary.verification.decodeVerified
          ? `Verificado vía AudioContext compartido (${formatSampleRateKhz(summary.verification.decodedSampleRate ?? summary.sampleRate)} · ${numberFormatter.format(summary.verification.decodedDurationSec ?? summary.durationSec)} s)`
          : null,
      );
      gameAudio.playConfirmSelect();
      showToast(
        trRef.current(
          `Mezcla maestra verificada (${summary.segmentCount} clip/s): ${(summary.wavBytes / 1024).toFixed(1)} KB · ${numberFormatter.format(summary.durationSec)} s.`,
          `Verified master mix (${summary.segmentCount} clip/s): ${(summary.wavBytes / 1024).toFixed(1)} KB · ${numberFormatter.format(summary.durationSec)} s.`,
          `已校验完整混音（${summary.segmentCount} 个片段）：${(summary.wavBytes / 1024).toFixed(1)} KB · ${numberFormatter.format(summary.durationSec)} 秒。`,
          `マスターミックスを検証・書き出しました（${summary.segmentCount} クリップ）: ${(summary.wavBytes / 1024).toFixed(1)} KB · ${numberFormatter.format(summary.durationSec)} 秒。`,
          `마스터 믹스 검증 및 내보내기 완료 (${summary.segmentCount}개 클립): ${(summary.wavBytes / 1024).toFixed(1)} KB · ${numberFormatter.format(summary.durationSec)}초.`,
          `Мастер-микс проверен и экспортирован (${summary.segmentCount} кл.): ${(summary.wavBytes / 1024).toFixed(1)} KB · ${numberFormatter.format(summary.durationSec)} с.`,
        ),
        'ok',
      );
    } catch (err) {
      gameAudio.playErrorBuzz();
      showToast(
        err instanceof Error ? err.message : 'Error al verificar WAV maestro.',
        'err',
      );
    } finally {
      setIsExportingWav(false);
    }
  }, [
    isExportingWav,
    exportDiagnostics,
    exportNormalize,
    projectName,
    segments,
    allVoices,
    presets,
    clips,
    activeMasteringConfig,
    exportIncludeRms,
    dspBypass,
    waveformDocs,
    showToast,
  ]);

  const handleVerifyAndPlayExportedWav = useCallback(async () => {
    if (!lastExportSummary?.wavBlob) return;
    const player = voicePlayerRef.current;
    if (!player) return;

    if (isVerifyingExportPlayback && player.isPlaying()) {
      stopAllAudio(true);
      return;
    }

    stopAllAudio(true);
    setIsVerifyingExportPlayback(true);
    try {
      const decoded = await player.decodeAndPlayWavBlob(
        lastExportSummary.wavBlob,
        () => {
          setIsVerifyingExportPlayback(false);
        },
      );
      setExportDecodeProof(
        `Decodificado correctamente vía AudioContext: ${decoded.numberOfChannels} ch · ${formatSampleRateKhz(decoded.sampleRate)} · ${numberFormatter.format(decoded.durationSec)} s`,
      );
      showToast('WAV decodificado y reproduciéndose correctamente.', 'ok');
    } catch (err) {
      setIsVerifyingExportPlayback(false);
      setExportDecodeProof(null);
      gameAudio.playErrorBuzz();
      showToast(
        `Error al decodificar WAV: ${err instanceof Error ? err.message : String(err)}`,
        'err',
      );
    }
  }, [lastExportSummary, isVerifyingExportPlayback, stopAllAudio, showToast]);

  // ============================================================================
  // MULTITRACK TIMELINE HANDLERS & PER-CLIP / PER-TRACK FX DESIGNER BINDING
  // ============================================================================
  const handleChangeMultitrackProject = useCallback(
    (next: MultitrackProject, undoLabel?: string, liveOnly = false) => {
      if (liveOnly) {
        if (!multitrackDragBaseRef.current) {
          multitrackDragBaseRef.current = cloneMultitrackProject(
            multitrackProjectRef.current,
          );
        }
        setMultitrackProject(next);
        audioCore.multitrack.updateLiveTrackParams(next);
        markProjectDirty();
        return;
      }

      const beforeSnap =
        multitrackDragBaseRef.current ??
        cloneMultitrackProject(multitrackProjectRef.current);
      multitrackDragBaseRef.current = null;
      const afterSnap = cloneMultitrackProject(next);

      setMultitrackProject(afterSnap);
      audioCore.multitrack.updateLiveTrackParams(afterSnap);

      if (undoLabel) {
        const category: StudioCommandCategory =
          workspaceMode === 'mixer' || mobileTab === 'mixer'
            ? 'mixer'
            : 'multitrack';
        commandHistory.record(
          createSnapshotCommand({
            label: undoLabel,
            category,
            before: beforeSnap,
            after: afterSnap,
            apply: (projSnap) => {
              const cloned = cloneMultitrackProject(projSnap);
              setMultitrackProject(cloned);
              audioCore.multitrack.updateLiveTrackParams(cloned);
              markProjectDirty();
            },
          }),
        );
      }
      markProjectDirty();
    },
    [audioCore, commandHistory, workspaceMode, mobileTab, markProjectDirty],
  );

  const handleTogglePlayMultitrack = useCallback(
    (fromSec?: number) => {
      if (typeof fromSec !== 'number' && audioCore.multitrack.isPlaying()) {
        audioCore.multitrack.pause();
        setIsPlayingMultitrack(false);
        return;
      }
      void audioCore.multitrack
        .play(multitrackProjectRef.current, {
          offsetSec: fromSec,
          loop: multitrackLoopEnabled,
          masterVolume,
          masterMuted,
          onEnded: () => {
            setIsPlayingMultitrack(false);
          },
        })
        .then((started) => {
          setIsPlayingMultitrack(started);
          if (!started) {
            showToast(
              'Añade o importa al menos un clip de audio a una pista audible para reproducir.',
              'warn',
            );
          }
        });
    },
    [audioCore, multitrackLoopEnabled, masterVolume, masterMuted, showToast],
  );

  const handleStopMultitrack = useCallback(() => {
    audioCore.multitrack.stop(true);
    setIsPlayingMultitrack(false);
  }, [audioCore]);

  const handleSeekMultitrack = useCallback(
    (timeSec: number) => {
      const wasPlaying = audioCore.multitrack.isPlaying();
      audioCore.multitrack.setPausedOffset(timeSec);
      if (wasPlaying) {
        void audioCore.multitrack
          .play(multitrackProjectRef.current, {
            offsetSec: timeSec,
            loop: multitrackLoopEnabled,
            masterVolume,
            masterMuted,
            onEnded: () => setIsPlayingMultitrack(false),
          })
          .then((ok) => setIsPlayingMultitrack(ok));
      }
    },
    [audioCore, multitrackLoopEnabled, masterVolume, masterMuted],
  );

  const handleOpenMultitrackClipInWaveform = useCallback(
    async (clip: MultitrackClip) => {
      if (clip.scriptBlockId && clips[clip.scriptBlockId]) {
        stopPlayback();
        setActiveSegmentId(clip.scriptBlockId);
        setPrimaryTab('edit');
        setEditSubTab('waveform');
        setWorkspaceMode('waveform');
        setActiveRailTool('onda');
        setMobileTab('waveform');
        return;
      }
      const asset = audioCore.buffers.getAsset(clip.assetId);
      if (!asset || asset.isDisposed() || !activeSegment) {
        showToast('No se encontró el recurso PCM de este clip.', 'warn');
        return;
      }
      stopAllAudio(true);
      const effDsp = getEffectiveDspForSegment(activeSegment);
      const previewClip = await buildClipFromPcm({
        segmentId: activeSegment.id,
        source: clip.sourceOrigin === 'imported' ? 'imported_audio' : 'tts_provider',
        audioState: clip.sourceOrigin,
        origin: clip.sourceOrigin === 'imported' ? 'imported' : 'tts',
        isNeuralTts: false,
        providerId: 'multitrack_bridge',
        providerName: 'Multipista',
        dryPcm: asset.getMonoPreviewPcm(),
        sampleRate: asset.sampleRate,
        voiceId: clip.id,
        voiceName: clip.name,
        backendLabel: 'Clip Multipista',
        dsp: effDsp,
        applySafetyLimiter: assistOnRef.current,
        elapsedMs: 1,
        chunkCount: 1,
        sourceFileName: clip.name,
      });
      setClips((prev) => ({ ...prev, [activeSegment.id]: previewClip }));
      setPrimaryTab('edit');
      setEditSubTab('waveform');
      setWorkspaceMode('waveform');
      setActiveRailTool('onda');
      setMobileTab('waveform');
      showToast(`«${clip.name}» abierto en el Editor de Onda (no destructivo).`, 'ok');
    },
    [
      clips,
      stopPlayback,
      audioCore,
      activeSegment,
      stopAllAudio,
      getEffectiveDspForSegment,
      showToast,
    ],
  );

  const exportableScriptBlocks: ExportableScriptBlockInput[] = useMemo(() => {
    return segments.map((seg) => {
      const clip = clips[seg.id];
      const { voice } = resolveVoiceAndProviderForSegment(seg);
      const preset = presets.find((p) => p.id === seg.presetId) ?? presets[0];
      const effDsp = getEffectiveBlockDsp(seg, presets);
      const speakerName =
        voice?.name ||
        (preset?.category === 'Arquetipo' ? preset.name : '') ||
        seg.title ||
        'Narrador';
      const segDoc =
        clip && waveformDocs[seg.id]?.assetId === clip.assetId
          ? waveformDocs[seg.id]
          : null;
      return {
        id: seg.id,
        title: seg.title,
        speakerName,
        text: seg.text,
        pauseBeforeMs: seg.pauseBeforeMs,
        pauseAfterMs: seg.pauseAfterMs,
        assetId: clip?.assetId ?? null,
        audioOrigin: clip ? clip.audioState : null,
        sourceFileName: clip?.sourceFileName ?? seg.sourceFileName ?? null,
        dsp: toAudioDspParams(effDsp, assistOnRef.current),
        bypassDsp: dspBypass || Boolean(seg.synthesisParams?.bypass),
        editDocument: segDoc,
      };
    });
  }, [
    segments,
    clips,
    resolveVoiceAndProviderForSegment,
    presets,
    waveformDocs,
    dspBypass,
  ]);

  const activeExportableBlock = useMemo(
    () =>
      exportableScriptBlocks.find((b) => b.id === activeSegment?.id) ??
      exportableScriptBlocks[0] ??
      null,
    [exportableScriptBlocks, activeSegment],
  );

  const renderFullExportWorkspace = () => (
    <ExportWorkspace
      projectName={projectName}
      activeBlock={activeExportableBlock}
      allScriptBlocks={exportableScriptBlocks}
      multitrackProject={multitrackProject}
      activeSelection={activeSelectionRange}
      masteringConfig={activeMasteringConfig}
      masteringPresets={masteringPresets}
      activeMasteringPresetId={activeMasteringPresetId}
      onApplyMasteringPreset={handleApplyMasteringPreset}
      onUpdateMasteringConfig={(patch) => {
        setActiveMasteringConfig((prev) => {
          const next = { ...prev, ...patch };
          if (patch.sampleRate) setExportSampleRate(patch.sampleRate);
          if (typeof patch.enableNormalization === 'boolean') {
            setExportNormalize(patch.enableNormalization);
          }
          return next;
        });
      }}
      onUpdateMultitrackLoudness={(patch) => {
        const synced = updateMasterLoudness(
          multitrackProjectRef.current,
          patch,
        );
        handleChangeMultitrackProject(synced, 'Actualizar sonoridad Exportación');
      }}
      onStopAllAudio={() => stopAllAudio(true)}
      onImportAudio={() => importAudioInputRef.current?.click()}
      onGoToScript={() => handleSelectWorkspace('script')}
      onNotify={showToast}
    />
  );

  const scriptImportableBlocks: ScriptBlockImportItem[] = useMemo(() => {
    const out: ScriptBlockImportItem[] = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const c = clips[seg.id];
      if (!c?.assetId) continue;
      const asset = audioCore.buffers.getAsset(c.assetId);
      if (!asset || asset.isDisposed() || asset.length === 0) continue;
      out.push({
        blockId: seg.id,
        title: seg.title,
        assetId: c.assetId,
        origin: c.audioState === 'imported' ? 'imported' : 'generated',
        pauseBeforeMs: seg.pauseBeforeMs,
        pauseAfterMs: seg.pauseAfterMs,
        isCharacter: i % 2 === 1,
      });
    }
    return out;
  }, [segments, clips, audioCore]);

  // Active Designer binding (Script Segment, Multitrack Clip / Track, OR Mixer Master Channel!)
  const designerMultitrackClip =
    designerTarget.kind === 'multitrack_clip'
      ? multitrackProject.clips.find((c) => c.id === designerTarget.clipId) ??
        null
      : null;
  const designerMultitrackTrack =
    designerTarget.kind === 'multitrack_track'
      ? multitrackProject.tracks.find((t) => t.id === designerTarget.trackId) ??
        null
      : null;
  const designerMultitrackMaster = designerTarget.kind === 'multitrack_master';
  const isEditingMultitrackFx =
    designerMultitrackClip !== null ||
    designerMultitrackTrack !== null ||
    designerMultitrackMaster;

  const designerChain: EffectChainConfig = designerMultitrackClip
    ? designerMultitrackClip.effectChain
    : designerMultitrackTrack
      ? designerMultitrackTrack.effectChain
      : designerMultitrackMaster
        ? multitrackProject.master.effectChain
        : activeEffectChain;

  const designerGlobalBypass: boolean = designerMultitrackClip
    ? designerMultitrackClip.bypassEffects
    : designerMultitrackTrack
      ? designerMultitrackTrack.bypassEffects
      : designerMultitrackMaster
        ? multitrackProject.master.bypassEffects
        : dspBypass;

  const designerParitySummary = useMemo(
    () =>
      buildChainParitySummary(designerChain, {
        activeSlot: activeAbSlot,
        globalBypass: designerGlobalBypass,
      }),
    [designerChain, activeAbSlot, designerGlobalBypass],
  );

  const applyDesignerChainUpdate = useCallback(
    (nextChain: EffectChainConfig, undoLabel?: string, mergeKey?: string) => {
      if (designerMultitrackClip) {
        const nextProj = updateClip(
          multitrackProjectRef.current,
          designerMultitrackClip.id,
          { effectChain: nextChain },
        );
        handleChangeMultitrackProject(nextProj, undoLabel, !undoLabel);
        audioCore.transport.setEffectChain(
          nextChain,
          designerMultitrackClip.bypassEffects,
        );
        return;
      }
      if (designerMultitrackTrack) {
        const nextProj = updateTrack(
          multitrackProjectRef.current,
          designerMultitrackTrack.id,
          { effectChain: nextChain },
        );
        handleChangeMultitrackProject(nextProj, undoLabel, !undoLabel);
        return;
      }
      if (designerMultitrackMaster) {
        const nextProj = updateMasterChannel(multitrackProjectRef.current, {
          effectChain: nextChain,
        });
        handleChangeMultitrackProject(nextProj, undoLabel, !undoLabel);
        return;
      }
      applyUpdatedEffectChain(nextChain, undoLabel, undefined, mergeKey);
    },
    [
      designerMultitrackClip,
      designerMultitrackTrack,
      designerMultitrackMaster,
      handleChangeMultitrackProject,
      audioCore,
      applyUpdatedEffectChain,
    ],
  );

  const handleDesignerUpdateModuleParams = useCallback(
    (moduleId: string, patch: Partial<EffectModuleParams>) => {
      if (!isEditingMultitrackFx) {
        handleUpdateEffectModuleParams(moduleId, patch);
        return;
      }
      const nextChain: EffectChainConfig = {
        version: 1,
        modules: designerChain.modules.map((m) => {
          if (m.id !== moduleId || m.availability === 'extension_only') return m;
          const merged: EffectModuleParams = { ...m.params };
          for (const [k, v] of Object.entries(patch)) {
            if (v !== undefined) merged[k] = v;
          }
          return { ...m, params: merged };
        }),
      };
      applyDesignerChainUpdate(nextChain);
    },
    [
      isEditingMultitrackFx,
      handleUpdateEffectModuleParams,
      designerChain,
      applyDesignerChainUpdate,
    ],
  );

  const handleDesignerToggleModule = useCallback(
    (moduleId: string, enabled: boolean) => {
      if (!isEditingMultitrackFx) {
        handleToggleEffectModule(moduleId, enabled);
        return;
      }
      const nextChain: EffectChainConfig = {
        version: 1,
        modules: designerChain.modules.map((m) =>
          m.id === moduleId && m.availability === 'implemented'
            ? { ...m, enabled }
            : m,
        ),
      };
      applyDesignerChainUpdate(nextChain, 'Alternar módulo FX multipista');
    },
    [
      isEditingMultitrackFx,
      handleToggleEffectModule,
      designerChain,
      applyDesignerChainUpdate,
    ],
  );

  const handleDesignerReorderModule = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!isEditingMultitrackFx) {
        handleReorderEffectModule(fromIndex, toIndex);
        return;
      }
      applyDesignerChainUpdate(
        reorderModulesInChain(designerChain, fromIndex, toIndex),
        'Reordenar FX multipista',
      );
    },
    [
      isEditingMultitrackFx,
      handleReorderEffectModule,
      designerChain,
      applyDesignerChainUpdate,
    ],
  );

  const handleDesignerResetModule = useCallback(
    (moduleId: string) => {
      if (!isEditingMultitrackFx) {
        handleResetEffectModule(moduleId);
        return;
      }
      applyDesignerChainUpdate(
        resetSingleModuleInChain(designerChain, moduleId),
        'Restablecer módulo FX multipista',
      );
    },
    [
      isEditingMultitrackFx,
      handleResetEffectModule,
      designerChain,
      applyDesignerChainUpdate,
    ],
  );

  const handleDesignerResetChain = useCallback(() => {
    if (!isEditingMultitrackFx) {
      handleResetEffectChain();
      return;
    }
    applyDesignerChainUpdate(
      createDefaultEffectChainConfig(),
      'Restablecer cadena FX multipista',
    );
  }, [isEditingMultitrackFx, handleResetEffectChain, applyDesignerChainUpdate]);

  const handleDesignerToggleBypass = useCallback(() => {
    if (designerMultitrackClip) {
      const nextBypass = !designerMultitrackClip.bypassEffects;
      handleChangeMultitrackProject(
        updateClip(multitrackProjectRef.current, designerMultitrackClip.id, {
          bypassEffects: nextBypass,
        }),
        'Alternar Bypass FX clip',
      );
      audioCore.transport.setEffectChain(designerChain, nextBypass);
      return;
    }
    if (designerMultitrackTrack) {
      const nextBypass = !designerMultitrackTrack.bypassEffects;
      handleChangeMultitrackProject(
        updateTrack(multitrackProjectRef.current, designerMultitrackTrack.id, {
          bypassEffects: nextBypass,
        }),
        'Alternar Bypass FX pista',
      );
      return;
    }
    if (designerMultitrackMaster) {
      const nextBypass = !multitrackProjectRef.current.master.bypassEffects;
      handleChangeMultitrackProject(
        updateMasterChannel(multitrackProjectRef.current, {
          bypassEffects: nextBypass,
        }),
        'Alternar Bypass FX Master',
      );
      return;
    }
    handleToggleDspBypass();
  }, [
    designerMultitrackClip,
    designerMultitrackTrack,
    designerMultitrackMaster,
    handleChangeMultitrackProject,
    audioCore,
    designerChain,
    handleToggleDspBypass,
  ]);

  const handleDesignerTogglePlay = useCallback(() => {
    if (designerMultitrackClip) {
      if (isPlayingVoice || audioCore.transport.isPlaying()) {
        stopAllAudio(false);
        return;
      }
      void audioCore.transport
        .play({
          assetId: designerMultitrackClip.assetId,
          offsetSec: designerMultitrackClip.sourceStartSec,
          selection: {
            startSec: designerMultitrackClip.sourceStartSec,
            endSec: designerMultitrackClip.sourceEndSec,
          },
          loop: loopEnabled,
          dsp: {
            ...toAudioDspParams(activeDsp, assistOnRef.current),
            effectChain: designerMultitrackClip.effectChain,
          },
          bypassDsp: designerMultitrackClip.bypassEffects,
          onEnded: () => setIsPlayingVoice(false),
        })
        .then((ok) => setIsPlayingVoice(ok));
      return;
    }
    if (designerMultitrackTrack || designerMultitrackMaster) {
      handleTogglePlayMultitrack();
      return;
    }
    handleTogglePlay();
  }, [
    designerMultitrackClip,
    designerMultitrackTrack,
    designerMultitrackMaster,
    isPlayingVoice,
    audioCore,
    stopAllAudio,
    loopEnabled,
    activeDsp,
    handleTogglePlayMultitrack,
    handleTogglePlay,
  ]);

  // --- BULK PAUSES & SEND TO MULTITRACK FROM SCRIPT EDITOR ---
  const handleBulkSetPauses = useCallback(
    (
      blockIds: string[],
      pauseBeforeMs: number | null,
      pauseAfterMs: number | null,
    ) => {
      if (blockIds.length === 0) return;
      const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
      const idSet = new Set(blockIds);
      const afterBlocks = beforeBlocks.map((b) => {
        if (!idSet.has(b.id)) return b;
        const pb = pauseBeforeMs !== null ? pauseBeforeMs : b.pauseBeforeMs;
        const pa = pauseAfterMs !== null ? pauseAfterMs : b.pauseAfterMs;
        return {
          ...b,
          pauseBeforeMs: pb,
          pauseAfterMs: pa,
          estimatedDurationSec: estimateBlockDurationSec(
            b.text,
            b.synthesisParams.rate,
            pb,
            pa,
          ),
        };
      });
      setSegments(afterBlocks);
      recordSegmentsCommand(
        `Ajustar pausas (${blockIds.length} bloque/s)`,
        'script',
        beforeBlocks,
        afterBlocks,
      );
      gameAudio.playConfirmSelect();
      showToast(`Pausas actualizadas en ${blockIds.length} bloque(s).`, 'ok');
    },
    [recordSegmentsCommand, showToast],
  );

  const handleSendBlocksToMultitrack = useCallback(
    (blockIds: string[]) => {
      const idSet = new Set(blockIds);
      const selectedBlocks = segmentsRef.current.filter((b) => idSet.has(b.id));
      let working = cloneMultitrackProject(multitrackProjectRef.current);
      let voiceTrack = working.tracks.find((t) => t.type === 'voice');
      if (!voiceTrack) {
        const res = createTrack(working, 'voice', 'Voz / Narración');
        working = res.project;
        voiceTrack = res.track;
      }
      let cursorSec = 0;
      for (const c of working.clips) {
        if (c.trackId === voiceTrack.id) {
          cursorSec = Math.max(cursorSec, getClipEndSec(c) + 0.15);
        }
      }
      let added = 0;
      for (const blk of selectedBlocks) {
        const clipMeta = clipsRef.current[blk.id];
        if (!clipMeta?.assetId) continue;
        const asset = audioCore.buffers.getAsset(clipMeta.assetId);
        if (!asset || asset.isDisposed() || asset.length === 0) continue;
        cursorSec += Math.max(0, blk.pauseBeforeMs / 1000);
        const res = addClipFromAsset(working, voiceTrack.id, asset, cursorSec, {
          name: blk.title,
          sourceOrigin:
            clipMeta.audioState === 'imported' ? 'imported' : 'generated',
          scriptBlockId: blk.id,
        });
        working = res.project;
        cursorSec = getClipEndSec(res.clip) + Math.max(0, blk.pauseAfterMs / 1000);
        added += 1;
      }
      if (added === 0) {
        showToast(
          'Los bloques seleccionados no tienen audio PCM real para enviar a Multipista.',
          'warn',
        );
        return;
      }
      setMultitrackProject(working);
      audioCore.multitrack.updateLiveTrackParams(working);
      markProjectDirty();
      gameAudio.playConfirmSelect();
      showToast(
        `${added} bloque(s) enviados a la pista «${voiceTrack.name}».`,
        'ok',
      );
    },
    [audioCore, markProjectDirty, showToast],
  );

  // --- DOCKING LAYOUT ENGINE CALLBACKS (6 specialized workspaces, persisted per workspace) ---
  const handleSelectWorkspace = useCallback((wsId: WorkspaceId) => {
    setOpenTopMenu(null);
    setShowEditExportPopover(false);
    setDockState((prev) => ({ ...prev, activeWorkspace: wsId }));
    if (wsId === 'export') {
      setIsExportDrawerOpen(true);
      gameAudio.playCrispClick();
      return;
    }
    setIsExportDrawerOpen(false);
    if (wsId === 'script') {
      setPrimaryTab('generate');
      setWorkspaceMode('studio');
      setMobileTab('script');
      setActiveRailTool('guion');
    } else if (wsId === 'designer') {
      setPrimaryTab('design');
      setWorkspaceMode('designer');
      setMobileTab('designer');
      setActiveRailTool('disenador');
    } else if (wsId === 'waveform') {
      setPrimaryTab('edit');
      setEditSubTab('waveform');
      setWorkspaceMode('waveform');
      setMobileTab('waveform');
      setActiveRailTool('onda');
    } else if (wsId === 'mixer') {
      setPrimaryTab('edit');
      setEditSubTab((prev) => (prev === 'waveform' ? 'waveform' : 'multitrack'));
      setEditMixerOpen(true);
      setWorkspaceMode('multitrack');
      setMobileTab((prev) => (prev === 'waveform' ? 'waveform' : 'multitrack'));
      setActiveRailTool('mezclador');
    } else if (wsId === 'library') {
      setPrimaryTab('library');
      setLibrarySubTab('voices');
      setWorkspaceMode('library');
      setMobileTab('voices');
      setActiveRailTool('biblioteca');
    }
    gameAudio.playCrispClick();
  }, []);

  // --- UNIFIED CONFIGURABLE KEYBOARD SHORTCUTS (via shortcutRegistry) ---
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText = isTextEditingTarget(target);

      if (!e.repeat && shortcutRegistry.matches(e, 'general.command_palette')) {
        e.preventDefault();
        setIsCommandPaletteOpen((open) => !open);
        return;
      }

      if (e.key === 'Escape' && !e.repeat) {
        if (isCommandPaletteOpen) {
          e.preventDefault();
          setIsCommandPaletteOpen(false);
          return;
        }
        if (headerMenu) {
          e.preventDefault();
          setHeaderMenu(null);
          const btn = headerMenuTriggerRef.current;
          if (btn && btn.isConnected) {
            requestAnimationFrame(() => btn.focus());
          }
          return;
        }
        if (openTopMenu) {
          e.preventDefault();
          setOpenTopMenu(null);
          return;
        }
        if (showHistoryDrawer) {
          e.preventDefault();
          setShowHistoryDrawer(false);
          return;
        }
        if (pendingInitConfirm) {
          e.preventDefault();
          setPendingInitConfirm(null);
          return;
        }
        if (isHowToPlayOpen) {
          e.preventDefault();
          setIsHowToPlayOpen(false);
          return;
        }
        if (isDiagnosticsOpen) {
          e.preventDefault();
          setIsDiagnosticsOpen(false);
          return;
        }
        if (isAboutOpen) {
          e.preventDefault();
          setIsAboutOpen(false);
          return;
        }
        if (isExportDrawerOpen) {
          e.preventDefault();
          setIsExportDrawerOpen(false);
          return;
        }
        if (isPronunciationModalOpen) {
          e.preventDefault();
          setIsPronunciationModalOpen(false);
          return;
        }
        if (isComparisonOpen) {
          e.preventDefault();
          setIsComparisonOpen(false);
          return;
        }
        if (isPreferencesOpen) {
          e.preventDefault();
          setIsPreferencesOpen(false);
          return;
        }
        if (isProjectManagerOpen) {
          e.preventDefault();
          setIsProjectManagerOpen(false);
          return;
        }
        if (isStudioMenuOpen) {
          e.preventDefault();
          setIsStudioMenuOpen(false);
          return;
        }
        if (!isEditingText && shortcutRegistry.matches(e, 'general.open_menu')) {
          e.preventDefault();
          stopPlayback();
          setIsStudioMenuOpen(true);
        }
        return;
      }

      if (shortcutRegistry.matches(e, 'general.save_project')) {
        e.preventDefault();
        void handleSaveProject();
        return;
      }

      if (shortcutRegistry.matches(e, 'general.open_preferences')) {
        e.preventDefault();
        openPreferencesModal('engines');
        return;
      }

      if (
        isCommandPaletteOpen ||
        isStudioMenuOpen ||
        isProjectManagerOpen ||
        isHowToPlayOpen ||
        isDiagnosticsOpen ||
        isAboutOpen ||
        isPreferencesOpen ||
        isComparisonOpen ||
        isPronunciationModalOpen ||
        pendingInitConfirm !== null
      ) {
        return;
      }

      if (e.repeat) return;

      if (shortcutRegistry.matches(e, 'script.generate_active')) {
        e.preventDefault();
        if (activeSegment) {
          if (isActiveLiveSpeechOnly) {
            void playActiveSegment(activeSegment, 0);
          } else {
            void synthesizeSegment(activeSegment);
          }
        }
        return;
      }

      if (isEditingText) return;

      if (shortcutRegistry.matches(e, 'general.open_history')) {
        e.preventDefault();
        setShowHistoryDrawer((v) => !v);
        return;
      }
      if (shortcutRegistry.matches(e, 'script.new_block')) {
        e.preventDefault();
        handleAddSegment();
        return;
      }
      if (shortcutRegistry.matches(e, 'transport.toggle_bypass')) {
        e.preventDefault();
        handleToggleDspBypass();
        return;
      }
      if (shortcutRegistry.matches(e, 'transport.toggle_mute')) {
        e.preventDefault();
        handleToggleMasterMute();
        return;
      }
      if (shortcutRegistry.matches(e, 'transport.stop')) {
        e.preventDefault();
        stopPlayback();
        return;
      }
      if (shortcutRegistry.matches(e, 'transport.slot_a')) {
        e.preventDefault();
        handleSelectAbSlot('A');
        gameAudio.playCrispClick();
        return;
      }
      if (shortcutRegistry.matches(e, 'transport.slot_b')) {
        e.preventDefault();
        handleSelectAbSlot('B');
        gameAudio.playCrispClick();
        return;
      }
      if (shortcutRegistry.matches(e, 'view.toggle_left')) {
        e.preventDefault();
        setDockState((prev) => ({
          ...prev,
          workspaces: {
            ...prev.workspaces,
            [prev.activeWorkspace]: toggleZoneCollapsed(
              prev.workspaces[prev.activeWorkspace],
              'left',
            ),
          },
        }));
        return;
      }
      if (shortcutRegistry.matches(e, 'view.toggle_right')) {
        e.preventDefault();
        setDockState((prev) => ({
          ...prev,
          workspaces: {
            ...prev.workspaces,
            [prev.activeWorkspace]: toggleZoneCollapsed(
              prev.workspaces[prev.activeWorkspace],
              'right',
            ),
          },
        }));
        return;
      }
      if (shortcutRegistry.matches(e, 'view.toggle_bottom')) {
        e.preventDefault();
        setDockState((prev) => ({
          ...prev,
          workspaces: {
            ...prev.workspaces,
            [prev.activeWorkspace]: toggleZoneCollapsed(
              prev.workspaces[prev.activeWorkspace],
              'bottom',
            ),
          },
        }));
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const primaryShortcutMap: Record<string, PrimaryTabId> = {
          '1': 'generate',
          '2': 'design',
          '3': 'edit',
          '4': 'library',
        };
        const targetPrimary = primaryShortcutMap[e.key];
        if (targetPrimary) {
          e.preventDefault();
          setPrimaryTab(targetPrimary);
          setShowEditExportPopover(false);
          setIsExportDrawerOpen(false);
          setWorkspaceMode(
            targetPrimary === 'generate'
              ? 'studio'
              : targetPrimary === 'design'
                ? 'designer'
                : targetPrimary === 'edit'
                  ? editSubTab === 'waveform'
                    ? 'waveform'
                    : 'multitrack'
                  : librarySubTab === 'presets'
                    ? 'presets'
                    : 'library',
          );
          gameAudio.playCrispClick();
          return;
        }
      }
      const wsShortcutIds: Array<[string, WorkspaceId]> = [
        ['workspace.mixer', 'mixer'],
        ['workspace.export', 'export'],
      ];
      for (const [cmdId, wsId] of wsShortcutIds) {
        if (shortcutRegistry.matches(e, cmdId)) {
          e.preventDefault();
          handleSelectWorkspace(wsId);
          return;
        }
      }

      if (isMultitrackOpen || mobileTab === 'multitrack') {
        return;
      }

      if (
        shortcutRegistry.matches(e, 'general.redo') ||
        shortcutRegistry.matches(e, 'general.redo_alt')
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (shortcutRegistry.matches(e, 'general.undo')) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (
        shortcutRegistry.matches(e, 'transport.play_pause') &&
        !e.defaultPrevented
      ) {
        e.preventDefault();
        if (target instanceof HTMLButtonElement) {
          target.blur();
        }
        handleTogglePlay();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isCommandPaletteOpen,
    headerMenu,
    openTopMenu,
    editSubTab,
    librarySubTab,
    showHistoryDrawer,
    pendingInitConfirm,
    isHowToPlayOpen,
    isDiagnosticsOpen,
    isAboutOpen,
    isExportDrawerOpen,
    isPreferencesOpen,
    isComparisonOpen,
    isPronunciationModalOpen,
    isStudioMenuOpen,
    isProjectManagerOpen,
    activeSegment,
    isActiveLiveSpeechOnly,
    playActiveSegment,
    synthesizeSegment,
    handleSaveProject,
    openPreferencesModal,
    handleAddSegment,
    handleToggleDspBypass,
    handleToggleMasterMute,
    handleUndo,
    handleRedo,
    handleSelectAbSlot,
    handleSelectWorkspace,
    handleTogglePlay,
    stopPlayback,
    isMultitrackOpen,
    isMixerOpen,
    mobileTab,
  ]);

  // --- 60 FPS REF-CACHED TELEMETRY LOOP ---
  const loopStateRef = useRef({
    activeClip,
    isActiveLiveSpeechOnly,
    activeEstimatedDurationSec,
    dspBypass,
    activeTimelineItem,
    totalTimelineSec: timelineLayout.totalSec,
  });
  loopStateRef.current = {
    activeClip,
    isActiveLiveSpeechOnly,
    activeEstimatedDurationSec,
    dspBypass,
    activeTimelineItem,
    totalTimelineSec: timelineLayout.totalSec,
  };

  const update = (dt: number) => {
    const {
      activeClip: clip,
      isActiveLiveSpeechOnly: isLiveOnly,
      activeEstimatedDurationSec: estDur,
      dspBypass: bypass,
      activeTimelineItem: tlItem,
      totalTimelineSec,
    } = loopStateRef.current;

    const player = voicePlayerRef.current;
    let rms = 0;
    let livePeakDb: number | null = null;
    let liveClipping = false;

    if (player && player.isPlaying()) {
      const curTime = player.getCurrentTime();
      playheadSecRef.current = curTime;
      if (player.getActiveMode() === 'web_speech') {
        rms = player.getSpeechActivityLevel();
      } else {
        // Real-time sample-accurate metering from AudioCore.analyzer (AudioWorklet / AnalyserNode)
        const live = audioCore.analyzer.getLiveMetrics();
        if (live.source !== 'idle') {
          rms = Math.min(1, Math.max(live.rmsLinear * 2.4, live.peakLinear * 0.92));
          livePeakDb = live.peakDb;
          liveClipping = live.isClipping;
        } else if (clip) {
          const frameIdx = Math.min(
            clip.rmsEnvelope.length - 1,
            Math.max(0, Math.floor(curTime * 60)),
          );
          rms = clip.rmsEnvelope[frameIdx] ?? 0;
        }
      }
    }

    void livePeakDb;
    void liveClipping;
    void isLiveOnly;
    void estDur;
    void bypass;
    const damp = 1 - Math.exp(-18 * dt);
    smoothedRmsRef.current += (rms - smoothedRmsRef.current) * damp;

    if (timelinePlayheadRef.current && tlItem) {
      const globalSec = tlItem.startSec + playheadSecRef.current;
      const frac = clamp(globalSec / Math.max(1, totalTimelineSec), 0, 1);
      const trackWidth = timelineTrackRef.current?.clientWidth ?? 0;
      if (trackWidth > 0) {
        const xPx = frac * trackWidth;
        timelinePlayheadRef.current.style.transform = `translate3d(${xPx.toFixed(2)}px, 0, 0)`;
      }
    }
  };

  const updateRef = useRef(update);
  updateRef.current = update;

  const getLivePlayheadSec = useCallback(() => {
    const player = voicePlayerRef.current;
    if (player && player.isPlaying()) {
      return player.getCurrentTime();
    }
    return playheadSecRef.current;
  }, []);

  useEffect(() => {
    if (!isPageVisible || !assetsReady) return;
    stepperRef.current = createFixedStepper(
      getConfig('stepMs'),
      getConfig('maxSubSteps'),
    );
    let raf = 0;
    let lastRafTime = 0;
    const loop = (time: number) => {
      const frameDt =
        lastRafTime > 0
          ? Math.min(0.05, Math.max(0.001, (time - lastRafTime) / 1000))
          : 1 / 60;
      lastRafTime = time;
      updateRef.current(frameDt);
      stepperRef.current?.(time, () => {});
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [isPageVisible, assetsReady]);

  // --- TIMELINE SCRUBBING HANDLER ---
  const scrubTimelineAtClientX = useCallback(
    (clientX: number) => {
      const track = timelineTrackRef.current;
      if (!track || timelineLayout.items.length === 0) return;
      const rect = track.getBoundingClientRect();
      const frac = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const targetSec = frac * timelineLayout.totalSec;
      let chosen = timelineLayout.items[timelineLayout.items.length - 1];
      for (const item of timelineLayout.items) {
        if (targetSec <= item.endSec + item.segment.pauseAfterMs / 1000) {
          chosen = item;
          break;
        }
      }
      const localSec = clamp(targetSec - chosen.startSec, 0, chosen.durationSec);
      if (chosen.segment.id !== activeSegmentId) {
        stopPlayback();
        setActiveSegmentId(chosen.segment.id);
        setSelectionSec(null);
      }
      playheadSecRef.current = localSec;
      voicePlayerRef.current?.setPausedOffset(localSec);
    },
    [timelineLayout, activeSegmentId, stopPlayback],
  );

  // ============================================================================
  // PANEL RENDERERS
  // ============================================================================

  const activeVoiceStableId = activeVoice
    ? makeStableVoiceId(activeVoice.providerId, activeVoice.id)
    : null;

  const renderVoiceLibrary = (mode: 'sidebar' | 'expanded') => (
    <VoiceLibraryPanel
      store={voiceLibraryStore}
      snapshot={librarySnapshot}
      layoutMode={mode}
      activeVoiceStableId={activeVoiceStableId}
      playingVoiceStableId={previewingVoiceId}
      hasActiveClipPcm={Boolean(activeClip?.assetId)}
      onSelectVoice={handleSelectVoiceResource}
      onPlayVoiceSample={(resource) => {
        void handlePlayVoiceResourceSample(resource);
      }}
      onAttachSampleFile={handleAttachVoiceSampleFile}
      onSaveActiveClipAsSample={handleSaveActiveClipAsVoiceSample}
      onDetachSample={handleDetachVoiceSample}
      onOpenComparison={() => {
        setIsComparisonOpen(true);
        gameAudio.playCrispClick();
      }}
      onToggleExpand={() => {
        setPrimaryTab((prev) => (prev === 'library' ? 'generate' : 'library'));
        setLibrarySubTab('voices');
        gameAudio.playCrispClick();
      }}
      onImportDevSamples={() => {
        gameAudio.playCrispClick();
        importAudioInputRef.current?.click();
      }}
      onDropAudioFiles={(files) => {
        void handleImportAudioFiles(files, { assignFirstToActive: true });
      }}
      onRenameImportedSample={async (voiceId, nextName) => {
        await developmentAudioProvider.renameSample(voiceId, nextName);
      }}
      onRemoveImportedSample={async (voiceId) => {
        stopAllAudio(true);
        await developmentAudioProvider.removeSample(voiceId);
        gameAudio.playCrispClick();
      }}
      onOpenProvidersModal={openProvidersModal}
      onOpenPreferences={() => {
        openPreferencesModal('engines');
        gameAudio.playCrispClick();
      }}
      onConnectProvider={(providerId) => {
        void handleInitializeProvider(providerId);
      }}
      onNotify={showToast}
    />
  );

  const pendingBlocksToRestoreCount = useMemo(
    () =>
      segments.filter(
        (b) => b.deferredVoiceBinding && !b.deferredVoiceBinding.pending,
      ).length,
    [segments],
  );

  const renderPresetManager = (mode: 'sidebar' | 'workspace') => (
    <PresetManagerPanel
      store={presetStore}
      snapshot={presetSnapshot}
      layoutMode={mode}
      activeProcessingPresetId={activeSegment?.presetId ?? null}
      activeMasteringPresetId={activeMasteringPresetId}
      activeVoicePresetId={activeSegment?.voicePresetId ?? null}
      activeEffectChain={activeEffectChain}
      activeMasteringConfig={activeMasteringConfig}
      activeVoice={activeVoice}
      activeProvider={activeSegmentProvider ?? activeProvider}
      activeEmotion={activeSegment?.emotion ?? 'neutral'}
      activeSpeed={activeDsp.rate}
      activePitch={activeDsp.pitchSemitones}
      pendingBlocksToRestoreCount={pendingBlocksToRestoreCount}
      onApplyPreset={handleApplyStudioPreset}
      onRestoreResolvedBlocks={handleRestoreAllResolvedBlocks}
      onToggleExpand={() => {
        setPrimaryTab((prev) => (prev === 'library' ? 'generate' : 'library'));
        setLibrarySubTab('presets');
      }}
      onNotify={showToast}
    />
  );

  const renderVoicesAndPresetsColumn = () => {
    return (
      <div className="flex flex-col h-full min-h-0 overflow-hidden">
        {/* BIBLIOTECA PROFESIONAL DE VOCES Y RECURSOS VOCALES */}
        <div
          className="flex flex-col min-h-0 flex-[1.3] border-b overflow-hidden"
          style={{ borderColor: THEME.borderSubtle }}
        >
          {renderVoiceLibrary('sidebar')}
        </div>

        {/* PREAJUSTES E IDENTIDADES (4 CATEGORÍAS) */}
        <div className="flex flex-col min-h-0 flex-[1.15] overflow-hidden">
          {renderPresetManager('sidebar')}
        </div>
      </div>
    );
  };

  const waveformStatusBanner = useMemo(() => {
    if (
      busyProviderInfo?.detail.status === 'initializing' &&
      busyProviderInfo.detail.downloadProgress
    ) {
      return `${
        busyProviderInfo.provider.capabilities.requiresModelDownload
          ? 'Inicializando'
          : 'Conectando'
      } ${busyProviderInfo.provider.name}: ${Math.round(busyProviderInfo.detail.downloadProgress.percent)}% (${
        busyProviderInfo.detail.downloadProgress.totalBytes > 0
          ? `${formatMb(busyProviderInfo.detail.downloadProgress.loadedBytes)} / ${formatMb(busyProviderInfo.detail.downloadProgress.totalBytes)}`
          : busyProviderInfo.detail.downloadProgress.activeFile
      })`;
    }
    if (
      busyProviderInfo?.detail.isSynthesizing &&
      busyProviderInfo.detail.synthesizingProgress
    ) {
      return `Sintetizando con ${busyProviderInfo.provider.name} (${
        typeof busyProviderInfo.detail.synthesizingProgress.percent === 'number'
          ? `${Math.round(busyProviderInfo.detail.synthesizingProgress.percent)}%${
              busyProviderInfo.detail.synthesizingProgress.message
                ? ` · ${busyProviderInfo.detail.synthesizingProgress.message}`
                : ''
            }`
          : `bloque ${busyProviderInfo.detail.synthesizingProgress.chunkIndex}/${busyProviderInfo.detail.synthesizingProgress.totalChunks}`
      })...`;
    }
    return null;
  }, [busyProviderInfo]);

  const anyModalOpen =
    isCommandPaletteOpen ||
    isStudioMenuOpen ||
    isProjectManagerOpen ||
    isHowToPlayOpen ||
    isDiagnosticsOpen ||
    isAboutOpen ||
    isPreferencesOpen ||
    isComparisonOpen ||
    isPronunciationModalOpen ||
    isExportDrawerOpen ||
    pendingInitConfirm !== null;

  const renderWaveformEditorInstance = (
    editorMode: 'compact' | 'expanded' | 'strip',
    embedded = false,
  ) => (
    <WaveformEditor
      ref={embedded ? waveformEditorRef : undefined}
      mode={editorMode}
      embedded={embedded}
      clip={activeClip}
      clipTitle={activeSegment?.title ?? 'Sin segmento'}
      clipAudioState={activeClipAudioState}
      playbackSourceMode={
        !activeClip && isActiveLiveSpeechOnly ? 'web_speech' : 'pcm'
      }
      webSpeechDurationSec={activeEstimatedDurationSec}
      webSpeechVoiceName={activeVoice?.name ?? 'Voz del sistema'}
      statusBannerText={waveformStatusBanner}
      errorBannerText={activeClipAudioError}
      editDocument={activeEditDocument}
      canUndoEdit={historySnapshot.canUndo}
      canRedoEdit={historySnapshot.canRedo}
      selectionSec={selectionSec}
      isPlaying={isPlayingVoice}
      loopEnabled={loopEnabled}
      masterVolume={masterVolume}
      masterMuted={masterMuted}
      dspBypass={dspBypass}
      activeAbSlot={activeAbSlot}
      showMonitorDock={showStudioMonitorDock}
      shortcutsDisabled={anyModalOpen}
      playheadSecRef={playheadSecRef}
      isPlayingRef={isPlayingVoiceRef}
      getLivePlayheadSec={getLivePlayheadSec}
      onCommitEdit={handleCommitWaveformEdit}
      onUndoEdit={handleUndo}
      onRedoEdit={handleRedo}
      onResetEdit={handleResetWaveformToOriginal}
      onSelectionChange={handleSelectionChange}
      onSeek={handleSeek}
      onTogglePlay={handleTogglePlay}
      onPlayFromSec={(t) => {
        if (activeSegment) {
          void playActiveSegment(activeSegment, t, { selection: null });
        }
      }}
      onPlaySelection={handlePlaySelection}
      onStop={stopPlayback}
      onToggleLoop={() => {
        setLoopEnabled((prev) => {
          const next = !prev;
          audioCore.transport.setLoop(next);
          return next;
        });
        gameAudio.playCrispClick();
      }}
      onVolumeChange={handleMasterVolumeChange}
      onToggleMute={handleToggleMasterMute}
      onToggleBypass={handleToggleDspBypass}
      onSelectAbSlot={handleSelectAbSlot}
      onCopyAbSlot={handleCopyAbSlot}
      onToggleMonitorDock={
        editorMode === 'strip'
          ? undefined
          : () => setShowStudioMonitorDock((v) => !v)
      }
      onToggleExpand={
        editorMode === 'strip'
          ? undefined
          : () => {
              setWorkspaceMode((prev) => {
                const next = prev === 'waveform' ? 'studio' : 'waveform';
                setActiveRailTool(next === 'waveform' ? 'onda' : 'guion');
                setMobileTab(next === 'waveform' ? 'waveform' : 'script');
                return next;
              });
            }
      }
      onDropAudioFiles={(files) => {
        if (
          developmentAudioProvider.getEngineState() !== 'available' &&
          activeSegment &&
          files[0]
        ) {
          void handleAttachAudioFileToBlock(activeSegment.id, files[0]);
        } else {
          void handleImportAudioFiles(files, { assignFirstToActive: true });
        }
      }}
      onTriggerImportAudio={() => importAudioInputRef.current?.click()}
      onTriggerGenerateActive={() => {
        if (activeSegment) {
          void synthesizeSegment(activeSegment);
        }
      }}
      onOpenLibrary={() => handleSelectWorkspace('library')}
      onNotify={showToast}
    />
  );

  const renderExpandedWaveformWorkspace = () => (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden p-2.5 gap-2.5"
      style={{ backgroundColor: THEME.bgDeep }}
    >
      {renderWaveformEditorInstance('expanded')}
      {showStudioMonitorDock && (
        <AudioMonitorPanel
          isPlaying={isPlayingVoice}
          paritySummary={chainParitySummary}
          compact
          onClose={() => setShowStudioMonitorDock(false)}
        />
      )}
    </div>
  );

  const renderDesignerWorkspaceView = (
    isMobileLayout: boolean,
    hideWaveformStrip = false,
  ) => {
    const targetClipForDesigner = designerMultitrackClip
      ? ({
          ...(activeClip ?? {
            segmentId: designerMultitrackClip.id,
            source: 'imported_audio',
            audioState: designerMultitrackClip.sourceOrigin,
            origin:
              designerMultitrackClip.sourceOrigin === 'imported'
                ? 'imported'
                : 'tts',
            isNeuralTts: false,
            providerId: 'multitrack',
            providerName: 'Multipista',
            voiceId: designerMultitrackClip.id,
            voiceName: designerMultitrackClip.name,
            backendLabel: 'Clip Multipista',
            sampleRate:
              audioCore.buffers.getAsset(designerMultitrackClip.assetId)
                ?.sampleRate ?? 44100,
            dryPcm: new Float32Array(0),
            wetPcm: new Float32Array(0),
            dryPeakDb: -12,
            wetPeakDb: -12,
            wetRmsDb: -18,
            isClipping: false,
            rmsEnvelope: new Float32Array(1),
            dryPeaks: new Float32Array(2),
            wetPeaks: new Float32Array(2),
            engineLabel: 'Multipista',
            elapsedMs: 1,
            chunkCount: 1,
            generatedAt: Date.now(),
          }),
          assetId: designerMultitrackClip.assetId,
          durationSec: Math.max(
            0.05,
            designerMultitrackClip.sourceEndSec -
              designerMultitrackClip.sourceStartSec,
          ),
        } as SynthesizedClip)
      : designerMultitrackTrack || designerMultitrackMaster
        ? activeClip ??
          (multitrackProject.clips.length > 0
            ? ({
                assetId:
                  (designerMultitrackTrack
                    ? multitrackProject.clips.find(
                        (c) => c.trackId === designerMultitrackTrack.id,
                      )?.assetId
                    : multitrackProject.clips[0]?.assetId) ?? '',
                segmentId: designerMultitrackMaster
                  ? 'master'
                  : designerMultitrackTrack?.id ?? 'track',
                source: 'imported_audio',
                audioState: 'imported',
                origin: 'imported',
                isNeuralTts: false,
                providerId: 'multitrack',
                providerName: designerMultitrackMaster
                  ? 'Mezclador Master'
                  : 'Multipista',
                voiceId: designerMultitrackMaster
                  ? 'master'
                  : designerMultitrackTrack?.id ?? 'track',
                voiceName: designerMultitrackMaster
                  ? 'Canal Master'
                  : designerMultitrackTrack?.name ?? 'Pista',
                backendLabel: designerMultitrackMaster
                  ? 'Canal Master'
                  : 'Pista Multipista',
                sampleRate: 44100,
                durationSec: 1,
                dryPcm: new Float32Array(0),
                wetPcm: new Float32Array(0),
                dryPeakDb: -12,
                wetPeakDb: -12,
                wetRmsDb: -18,
                isClipping: false,
                rmsEnvelope: new Float32Array(1),
                dryPeaks: new Float32Array(2),
                wetPeaks: new Float32Array(2),
                engineLabel: designerMultitrackMaster
                  ? 'Mezclador Master'
                  : 'Multipista',
                elapsedMs: 1,
                chunkCount: 1,
                generatedAt: Date.now(),
              } as SynthesizedClip)
            : null)
        : activeClip;

    const titleForDesigner = designerMultitrackClip
      ? `FX Clip · ${designerMultitrackClip.name}`
      : designerMultitrackTrack
        ? `FX Pista · ${designerMultitrackTrack.name}`
        : designerMultitrackMaster
          ? 'Canal Master (Mezclador)'
          : activeSegment?.title ?? 'Sin segmento';

    const returnDest =
      designerTarget.kind !== 'segment' && designerTarget.returnTo === 'mixer'
        ? 'mixer'
        : 'multitrack';

    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        {isEditingMultitrackFx && (
          <div
            className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[13px] shrink-0"
            style={{
              backgroundColor: '#1A211D',
              color: THEME.textPrimary,
            }}
          >
            <span>
              Editando cadena:{' '}
              <strong className="font-medium" style={{ color: THEME.accentLight }}>
                {titleForDesigner}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setDesignerTarget({ kind: 'segment' });
                setPrimaryTab('edit');
                setEditSubTab('multitrack');
                if (returnDest === 'mixer') {
                  setEditMixerOpen(true);
                }
                setWorkspaceMode('multitrack');
                setActiveRailTool(
                  returnDest === 'mixer' ? 'mezclador' : 'multipista',
                );
                if (isMobileLayout) setMobileTab(returnDest);
                gameAudio.playCrispClick();
              }}
              className="px-2.5 py-1 rounded-[4px] text-[12.5px] font-medium text-[#ECEFF3] hover:bg-[#253029] transition-colors cursor-pointer"
            >
              {returnDest === 'mixer'
                ? '← Volver al Mezclador'
                : '← Volver a Multipista'}
            </button>
          </div>
        )}
        <VoiceDesignerWorkspace
          activeBlockTitle={titleForDesigner}
          activeTargetLabel={
            designerMultitrackClip
              ? `Clip: ${designerMultitrackClip.name}`
              : designerMultitrackTrack
                ? `Pista: ${designerMultitrackTrack.name}`
                : designerMultitrackMaster
                  ? 'Canal Master'
                  : activeClip
                    ? `${activeSegment?.title ?? 'Voz activa'} · ${numberFormatter.format(activeClip.durationSec)} s`
                    : activeVoice
                      ? `Voz seleccionada: ${activeVoice.name}`
                      : activeSegment?.title ?? 'Sin audio cargado'
          }
          activeClip={targetClipForDesigner}
          chain={designerChain}
          activeSlot={activeAbSlot}
          globalBypass={designerGlobalBypass}
          paritySummary={designerParitySummary}
          isPlaying={
            designerMultitrackTrack || designerMultitrackMaster
              ? isPlayingMultitrack
              : isPlayingVoice
          }
          loopEnabled={
            designerMultitrackTrack || designerMultitrackMaster
              ? multitrackLoopEnabled
              : loopEnabled
          }
          selectionRange={isEditingMultitrackFx ? null : activeSelectionRange}
          presets={presets}
          presetFolders={presetSnapshot.folders}
          activePresetId={activePreset?.id ?? ''}
          onSelectSlot={handleSelectAbSlot}
          onCopySlot={handleCopyAbSlot}
          onUpdateModuleParams={handleDesignerUpdateModuleParams}
          onApplyChain={(nextChain, label) => {
            const mKey = label
              ? `designer_chain_${activeSegmentId}_${label.replace(/\s+/g, '_').toLowerCase()}`
              : undefined;
            applyDesignerChainUpdate(nextChain, label, mKey);
          }}
          onToggleModule={handleDesignerToggleModule}
          onReorderModule={handleDesignerReorderModule}
          onResetModule={handleDesignerResetModule}
          onResetChain={handleDesignerResetChain}
          onToggleGlobalBypass={handleDesignerToggleBypass}
          onTogglePlay={handleDesignerTogglePlay}
          onStop={() => {
            if (designerMultitrackTrack || designerMultitrackMaster) {
              handleStopMultitrack();
            } else {
              stopPlayback();
            }
          }}
          onToggleLoop={() => {
            if (designerMultitrackTrack || designerMultitrackMaster) {
              setMultitrackLoopEnabled((v) => !v);
            } else {
              setLoopEnabled((prev) => {
                const next = !prev;
                audioCore.transport.setLoop(next);
                return next;
              });
            }
          }}
          onPreviewFragment={handlePreviewFragment}
          onClearSelection={handleClearSelectionRange}
          onTriggerImportAudio={() => importAudioInputRef.current?.click()}
          onApplyPreset={(preset) => {
            if (isEditingMultitrackFx) {
              const chain = preset.dsp.effectChain
                ? cloneEffectChainConfig(preset.dsp.effectChain)
                : legacyDspToEffectChainConfig(preset.dsp);
              applyDesignerChainUpdate(chain, `Preajuste FX: ${preset.name}`);
              gameAudio.playConfirmSelect();
              showToast(`Cadena DSP aplicada a ${titleForDesigner}.`, 'ok');
            } else {
              handleApplyPreset(preset);
            }
          }}
          onSavePreset={(name) => handleSaveCustomPreset(name)}
          onSaveIdentityPreset={(meta) =>
            handleSaveIdentityPresetFromDesigner(meta, designerChain)
          }
          effectPresets={effectPresets}
          onApplyEffectPreset={(ep) => {
            if (isEditingMultitrackFx) {
              applyDesignerChainUpdate(
                applyEffectPresetToChain(designerChain, ep),
                `Efecto: ${ep.name}`,
              );
              gameAudio.playConfirmSelect();
              showToast(`Efecto «${ep.name}» aplicado a ${titleForDesigner}.`, 'ok');
            } else {
              handleApplyEffectPreset(ep);
            }
          }}
          onSaveEffectPreset={handleSaveEffectPresetFromDesigner}
          onOpenPresetManager={() => {
            setPrimaryTab('library');
            setLibrarySubTab('presets');
            setWorkspaceMode('presets');
            setActiveRailTool('preajustes');
            if (isMobileLayout) setMobileTab('presets');
          }}
          waveformStrip={
            hideWaveformStrip || isEditingMultitrackFx
              ? undefined
              : renderWaveformEditorInstance('strip')
          }
        />
      </div>
    );
  };

  const renderCenterWorkspace = () => {
    const isActiveDevProvider = Boolean(
      activeSegmentProvider?.capabilities.isTestEnvironment,
    );

    return (
      <div
        ref={scriptSectionRef}
        className="flex flex-col flex-1 min-h-0 overflow-hidden p-2.5 gap-2.5"
        style={{ backgroundColor: THEME.bgDeep }}
      >
        {/* TOP CARD: PROFESSIONAL SCRIPT & CHARACTER DIALOGUE EDITOR */}
        <ScriptEditorPanel
          blocks={segments}
          activeBlockId={activeSegment?.id ?? ''}
          viewMode={scriptViewMode}
          onChangeViewMode={setScriptViewMode}
          presets={presets}
          voiceResources={librarySnapshot.voices}
          clips={clips}
          pronunciationRules={pronunciationRules}
          scriptFontSize={scriptFontSize}
          onToggleFontSize={() =>
            setScriptFontSize((f) => (f === 'sm' ? 'base' : 'sm'))
          }
          providerStatusBadge={providerStatusBadge}
          busyProviderInfo={busyProviderInfo}
          errorProviderInfo={errorProviderInfo}
          batchProgress={batchProgress}
          isActiveLiveSpeechOnly={isActiveLiveSpeechOnly}
          isActiveDevProvider={isActiveDevProvider}
          onSelectActiveBlock={(blockId) => {
            if (activeSegmentId !== blockId) {
              stopPlayback();
              setActiveSegmentId(blockId);
              setSelectionSec(null);
            }
          }}
          onUpdateBlock={handleUpdateSegment}
          onReplaceAllBlocks={handleReplaceAllBlocks}
          onAddBlock={handleAddSegment}
          onDuplicateBlocks={handleDuplicateBlocks}
          onDeleteBlocks={handleDeleteBlocks}
          onSplitBlocks={handleSplitBlocks}
          onReorderBlock={handleReorderBlock}
          onBulkAssignVoice={handleBulkAssignVoice}
          onPlayVoiceSample={(res) => {
            void handlePlayVoiceResourceSample(res);
          }}
          onToggleVoiceFavorite={(voiceId) => {
            voiceLibraryStore.toggleFavorite(voiceId);
            gameAudio.playCrispClick();
          }}
          onOpenLibrary={() => {
            setPrimaryTab('library');
            setLibrarySubTab('voices');
          }}
          playingVoiceStableId={previewingVoiceId}
          onBulkAssignPreset={handleBulkAssignPreset}
          onBulkSetPauses={handleBulkSetPauses}
          onSendBlocksToMultitrack={handleSendBlocksToMultitrack}
          onPlayBlock={(block) => {
            void playActiveSegment(block, 0);
          }}
          onSynthesizeBlock={(block) => {
            void synthesizeSegment(block);
          }}
          onStartBatchGeneration={(scope, selIds) => {
            void handleStartBatchGeneration(scope, selIds);
          }}
          onCancelGeneration={() =>
            handleCancelProvider(busyProviderInfo?.provider.id)
          }
          onAttachAudioFileToBlock={(blockId, file) => {
            void handleAttachAudioFileToBlock(blockId, file);
          }}
          onClearBlockAudio={handleClearSegmentClip}
          onDismissBlockError={handleDismissSegmentError}
          onRestoreDeferredBlock={handleRestoreDeferredBlock}
          onClearDeferredBlock={handleClearDeferredBlock}
          onOpenPronunciationModal={() => setIsPronunciationModalOpen(true)}
          onOpenProvidersModal={openProvidersModal}
          onOpenPreferences={() => openPreferencesModal('engines')}
          onFocusInspector={() => {
            setRightTab('inspector');
            setMobileTab('inspector');
          }}
          onInitializeProvider={(providerId, overrideParams) => {
            void handleInitializeProvider(providerId, overrideParams);
          }}
          onNotify={showToast}
        />

        {/* BOTTOM CARD: PROFESSIONAL CANVAS 2D WAVEFORM EDITOR (COMPACT MODE) */}
        {renderWaveformEditorInstance('compact')}

        {/* TOGGLEABLE REAL-TIME MONITORING DOCK IN MAIN STUDIO VIEW */}
        {showStudioMonitorDock && (
          <AudioMonitorPanel
            isPlaying={isPlayingVoice}
            paritySummary={chainParitySummary}
            compact
            onClose={() => setShowStudioMonitorDock(false)}
          />
        )}
      </div>
    );
  };

  const inspectorSliders: {
    key:
      | 'rate'
      | 'pitchSemitones'
      | 'warmth'
      | 'presence'
      | 'compression'
      | 'gainDb';
    label: string;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
  }[] = [
    {
      key: 'rate',
      label: 'Velocidad',
      min: 0.5,
      max: 2.0,
      step: 0.01,
      format: (v) => `${v.toFixed(2)}x`,
    },
    {
      key: 'pitchSemitones',
      label: 'Tono',
      min: -12,
      max: 12,
      step: 0.5,
      format: (v) =>
        `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : v.toFixed(1)} st`,
    },
    {
      key: 'warmth',
      label: 'Calidez',
      min: 0,
      max: 100,
      step: 1,
      format: (v) => `${Math.round(v)}%`,
    },
    {
      key: 'presence',
      label: 'Presencia',
      min: 0,
      max: 100,
      step: 1,
      format: (v) => `${Math.round(v)}%`,
    },
    {
      key: 'compression',
      label: 'Compresión',
      min: 0,
      max: 100,
      step: 1,
      format: (v) => `${Math.round(v)}%`,
    },
    {
      key: 'gainDb',
      label: 'Volumen',
      min: -24,
      max: 24,
      step: 0.5,
      format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`,
    },
  ];

  const effectsRackItems: {
    key:
      | 'fxEq'
      | 'fxCompressor'
      | 'fxDeEsser'
      | 'fxReverb'
      | 'fxRadio'
      | 'fxRobotic';
    label: string;
  }[] = [
    { key: 'fxEq', label: 'Ecualizador' },
    { key: 'fxCompressor', label: 'Compresor' },
    { key: 'fxDeEsser', label: 'Suavizador de eses' },
    { key: 'fxReverb', label: 'Reverberación' },
    { key: 'fxRadio', label: 'Radio / Comunicador' },
    { key: 'fxRobotic', label: 'Modulación Robótica' },
  ];

  const renderInspectorPanel = () => (
    <div className="flex flex-col gap-3 p-3 h-full overflow-y-auto touch-auto">
      {/* INSPECTOR DE VOZ */}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            setWorkspaceMode((m) => (m === 'designer' ? 'studio' : 'designer'));
            setActiveRailTool((prev) =>
              prev === 'disenador' ? 'guion' : 'disenador',
            );
            setMobileTab('designer');
            gameAudio.playCrispClick();
          }}
          className="w-full py-1.5 px-2.5 rounded-md border text-xs font-semibold flex items-center justify-between gap-2 hover:opacity-95"
          style={{
            backgroundColor: isDesignerOpen
              ? THEME.accentPrimary
              : THEME.accentTint,
            borderColor: THEME.accentPrimary,
            color: isDesignerOpen ? THEME.bgDeep : THEME.accentLight,
          }}
        >
          <span>
            {isDesignerOpen
              ? 'Volver al Editor de Guion'
              : 'Abrir Diseñador Vocal'}
          </span>
          <span className="font-mono text-[10px]">15 módulos</span>
        </button>

        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-bold uppercase tracking-wider"
            style={{ color: THEME.textSecondary }}
          >
            Inspector Rápido
          </span>
          <button
            type="button"
            onClick={() => {
              if (!activeSegment || !activePreset) return;
              const beforeBlocks = cloneScriptBlocks(segmentsRef.current);
              const base = { ...activePreset.dsp, bypass: false };
              const afterBlocks = beforeBlocks.map((s) =>
                s.id === activeSegment.id
                  ? {
                      ...s,
                      synthesisParams: base,
                      estimatedDurationSec: estimateBlockDurationSec(
                        s.text,
                        base.rate,
                        s.pauseBeforeMs,
                        s.pauseAfterMs,
                      ),
                    }
                  : s,
              );
              setSegments(afterBlocks);
              recordSegmentsCommand(
                'Restaurar inspector',
                'dsp',
                beforeBlocks,
                afterBlocks,
              );
              reprocessActiveClipWithDsp(activeSegment, base);
              gameAudio.playCrispClick();
            }}
            className="text-[10px] px-2 py-0.5 rounded border hover:opacity-90"
            style={{
              backgroundColor: THEME.bgSurface,
              borderColor: THEME.borderSubtle,
              color: THEME.textSecondary,
            }}
          >
            Restaurar
          </button>
        </div>

        {!activeClip && isActiveLiveSpeechOnly && (
          <div
            className="rounded-md border px-2.5 py-2 text-[11px] leading-snug"
            style={{
              backgroundColor: 'rgba(201, 162, 91, 0.1)',
              borderColor: 'rgba(201, 162, 91, 0.4)',
              color: THEME.textSecondary,
            }}
          >
            <strong style={{ color: THEME.warningAmber }}>
              Modo en vivo (sin PCM):
            </strong>{' '}
            Velocidad y Tono se aplican directamente. Para procesar con el Rack
            DSP Web Audio sin descargar modelos, pulsa{' '}
            <strong style={{ color: THEME.textPrimary }}>Importar audio</strong>
            .
          </div>
        )}

        {activeClip?.isClipping && !dspBypass && (
          <div
            className="rounded-md border px-2.5 py-2 text-[11px] flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'rgba(196, 102, 102, 0.12)',
              borderColor: THEME.dangerRed,
              color: THEME.textPrimary,
            }}
          >
            <span>
              Recorte ({activeClip.wetPeakDb.toFixed(1)} dBFS). Baja Ganancia.
            </span>
            <button
              type="button"
              onClick={() =>
                handleDspChange('gainDb', Math.max(-12, activeDsp.gainDb - 3))
              }
              className="px-2 py-0.5 rounded text-[10px] font-bold shrink-0"
              style={{ backgroundColor: THEME.dangerRed, color: '#fff' }}
            >
              -3 dB
            </button>
          </div>
        )}

        {/* Live A/B Comparison Strip inside Inspector */}
        <div
          className="rounded-md border p-1.5 flex items-center justify-between gap-1"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
          }}
        >
          <div className="flex items-center gap-1">
            {(['A', 'B'] as const).map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => {
                  handleSelectAbSlot(slot);
                  gameAudio.playCrispClick();
                }}
                className="px-2 py-0.5 rounded border text-[10px] font-mono font-bold"
                style={{
                  backgroundColor:
                    activeAbSlot === slot ? THEME.accentTint : THEME.bgPanel,
                  borderColor:
                    activeAbSlot === slot
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                  color:
                    activeAbSlot === slot
                      ? THEME.accentLight
                      : THEME.textMuted,
                }}
              >
                {slot}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                handleCopyAbSlot('A', 'B');
                gameAudio.playCrispClick();
              }}
              className="px-1.5 py-0.5 rounded border text-[9px] font-mono"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              A→B
            </button>
            <button
              type="button"
              onClick={() => {
                handleCopyAbSlot('B', 'A');
                gameAudio.playCrispClick();
              }}
              className="px-1.5 py-0.5 rounded border text-[9px] font-mono"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              B→A
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          {inspectorSliders.map((sl) => {
            const val = activeDsp[sl.key];
            const isLocalPcm =
              sl.key === 'rate' || sl.key === 'pitchSemitones';
            return (
              <div key={sl.key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-1 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <label
                      htmlFor={`vf-slider-${sl.key}`}
                      className="truncate"
                      style={{ color: THEME.textSecondary }}
                    >
                      {sl.label}
                    </label>
                    <span
                      className="text-[8.5px] font-mono px-1 rounded border shrink-0"
                      style={{
                        backgroundColor: isLocalPcm
                          ? THEME.importedTint
                          : THEME.accentTint,
                        borderColor: isLocalPcm
                          ? THEME.importedBorder
                          : THEME.accentMuted,
                        color: isLocalPcm
                          ? THEME.importedLight
                          : THEME.accentLight,
                      }}
                    >
                      {isLocalPcm ? 'PCM Local' : 'Tiempo real'}
                    </span>
                  </div>
                  <span
                    className="font-mono text-[11px] font-medium shrink-0"
                    style={{
                      color:
                        sl.key === 'gainDb' && activeClip?.isClipping
                          ? THEME.dangerRed
                          : THEME.textPrimary,
                    }}
                  >
                    {sl.format(val)}
                  </span>
                </div>
                <input
                  id={`vf-slider-${sl.key}`}
                  type="range"
                  min={sl.min}
                  max={sl.max}
                  step={sl.step}
                  value={val}
                  onChange={(e) =>
                    handleDspChange(sl.key, Number(e.target.value))
                  }
                  className="w-full h-1.5 rounded-lg appearance-none cursor-pointer touch-auto"
                  style={{
                    accentColor: THEME.accentPrimary,
                    backgroundColor: THEME.bgDeep,
                  }}
                />
              </div>
            );
          })}

          {/* Honest non-interactive Formant Extension notice (zero fake controls) */}
          <div
            className="rounded border px-2 py-1.5 text-[10px] flex flex-col gap-0.5"
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: THEME.borderSubtle,
              color: THEME.textMuted,
            }}
          >
            <div className="flex items-center justify-between gap-1">
              <span style={{ color: THEME.textSecondary }}>
                Modificación de formantes
              </span>
              <span
                className="font-mono text-[9px] px-1 rounded"
                style={{
                  backgroundColor: 'rgba(201, 162, 91, 0.14)',
                  color: THEME.warningAmber,
                }}
              >
                Extensión
              </span>
            </div>
            <span>Algoritmo espectral real no disponible (no simulado con EQ).</span>
          </div>
        </div>
      </div>

      {/* Divider */}
      <div className="border-t" style={{ borderColor: THEME.borderSubtle }} />

      {/* CADENA DE EFECTOS */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="text-[11px] font-bold uppercase tracking-wider truncate"
              style={{ color: THEME.textSecondary }}
            >
              Cadena de efectos
            </span>
          </div>
          <button
            type="button"
            onClick={handleToggleDspBypass}
            className="text-[10px] font-semibold px-2 py-0.5 rounded border shrink-0"
            style={{
              backgroundColor: dspBypass
                ? 'rgba(201, 162, 91, 0.16)'
                : THEME.accentTint,
              borderColor: dspBypass ? THEME.warningAmber : THEME.accentPrimary,
              color: dspBypass ? THEME.warningAmber : THEME.accentLight,
            }}
          >
            {dspBypass ? 'Efectos desactivados' : 'Desactivar efectos'}
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          {effectsRackItems.map((fx) => {
            const checked = activeDsp[fx.key];
            return (
              <div key={fx.key} className="flex flex-col gap-1">
                <label
                  className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: checked ? THEME.bgSurface : THEME.bgDeep,
                    borderColor: checked
                      ? THEME.accentMuted
                      : THEME.borderSubtle,
                  }}
                >
                  <span
                    className="text-xs"
                    style={{
                      color: checked ? THEME.textPrimary : THEME.textSecondary,
                    }}
                  >
                    {fx.label}
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      handleDspChange(fx.key, e.target.checked);
                      gameAudio.playCrispClick();
                    }}
                    className="w-4 h-4 rounded cursor-pointer"
                    style={{ accentColor: THEME.accentPrimary }}
                  />
                </label>

                {fx.key === 'fxReverb' && checked && (
                  <div className="px-2.5 pb-1 flex items-center gap-2">
                    <span
                      className="text-[10px] shrink-0"
                      style={{ color: THEME.textMuted }}
                    >
                      Sala
                    </span>
                    <input
                      type="range"
                      min={0.05}
                      max={0.85}
                      step={0.02}
                      value={activeDsp.reverbMix}
                      onChange={(e) =>
                        handleDspChange('reverbMix', Number(e.target.value))
                      }
                      aria-label="Nivel de reverberación"
                      className="w-full h-1 rounded cursor-pointer touch-auto"
                      style={{
                        accentColor: THEME.accentPrimary,
                        backgroundColor: THEME.bgDeep,
                      }}
                    />
                    <span
                      className="text-[10px] font-mono w-8 text-right"
                      style={{ color: THEME.textSecondary }}
                    >
                      {Math.round(activeDsp.reverbMix * 100)}%
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Divider */}
      <div className="border-t" style={{ borderColor: THEME.borderSubtle }} />

      <button
        type="button"
        onClick={() => openPreferencesModal('diagnostics')}
        className="mt-auto w-full py-1.5 px-2.5 rounded border text-[11px] font-medium hover:opacity-90 cursor-pointer"
        style={{
          backgroundColor: THEME.bgDeep,
          borderColor: THEME.borderSubtle,
          color: THEME.textSecondary,
        }}
      >
        Ver diagnóstico en Preferencias →
      </button>
    </div>
  );

  const renderExportPanel = () => (
    <div className="flex flex-col gap-3 p-3 h-full overflow-y-auto touch-auto">
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-[11px] font-bold uppercase tracking-wider"
          style={{ color: THEME.textSecondary }}
        >
          Exportación Rápida (WAV)
        </span>
      </div>

      <button
        type="button"
        onClick={() => {
          setWorkspaceMode('export');
          setActiveRailTool('exportacion');
          setMobileTab('export');
          gameAudio.playCrispClick();
        }}
        className="w-full py-2 px-2.5 rounded-md border text-xs font-bold flex items-center justify-between gap-2 hover:opacity-95"
        style={{
          backgroundColor: THEME.accentTint,
          borderColor: THEME.accentPrimary,
          color: THEME.accentLight,
        }}
      >
        <span>Estudio de Exportación (FLAC/ZIP/Ren&apos;Py)</span>
        <span>↗</span>
      </button>

      {/* Verified Live Preview <-> Offline WAV Export DSP Chain Parity Badge */}
      <div
        className="rounded-md border px-2.5 py-2 text-[10.5px] flex flex-col gap-1"
        style={{
          backgroundColor: chainParitySummary.globalBypass
            ? 'rgba(201, 162, 91, 0.1)'
            : THEME.accentTint,
          borderColor: chainParitySummary.globalBypass
            ? THEME.warningAmber
            : THEME.accentPrimary,
        }}
      >
        <div className="flex items-center gap-1.5 font-semibold">
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              backgroundColor: chainParitySummary.globalBypass
                ? THEME.warningAmber
                : THEME.accentLight,
            }}
          />
          <span
            style={{
              color: chainParitySummary.globalBypass
                ? THEME.warningAmber
                : THEME.accentLight,
            }}
          >
            Cadena DSP idéntica: Monitorización = Exportación WAV
          </span>
        </div>
        <div className="font-mono text-[10px]" style={{ color: THEME.textSecondary }}>
          {chainParitySummary.summaryLabel}
        </div>
      </div>

      {/* Inline Technical Diagnostics (Honest independent Engine & Audio states) */}
      <div
        className="rounded-md border p-2.5 flex flex-col gap-1.5 text-xs"
        style={{
          backgroundColor: THEME.bgDeep,
          borderColor: THEME.borderSubtle,
        }}
      >
        <div
          className="text-[10px] font-mono uppercase tracking-wider mb-0.5"
          style={{ color: THEME.textMuted }}
        >
          Diagnóstico e Identidad de Origen
        </div>
        <div className="flex items-center justify-between gap-2">
          <span style={{ color: THEME.textSecondary }}>Estado del motor</span>
          <span
            className="font-mono font-semibold text-right truncate max-w-[140px]"
            style={{
              color: formatEngineStateStyle(focusEngineState).color,
            }}
          >
            {ENGINE_STATE_LABELS[focusEngineState]}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span style={{ color: THEME.textSecondary }}>Clip activo</span>
          <span
            className="font-mono font-semibold text-right truncate max-w-[140px]"
            style={{
              color: formatClipAudioStateStyle(activeClipAudioState).color,
            }}
          >
            {formatClipAudioStateStyle(activeClipAudioState).label}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span style={{ color: THEME.textSecondary }}>Origen de mezcla</span>
          <span
            className="font-mono font-semibold text-right truncate max-w-[145px]"
            style={{
              color:
                exportDiagnostics.importedPcmCount > 0 &&
                exportDiagnostics.generatedPcmCount === 0
                  ? THEME.importedLight
                  : exportDiagnostics.generatedPcmCount > 0
                    ? THEME.accentLight
                    : THEME.textMuted,
            }}
          >
            {exportDiagnostics.timelineOriginLabel}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span style={{ color: THEME.textSecondary }}>Clips PCM listos</span>
          <span
            className="font-mono font-semibold"
            style={{
              color:
                exportDiagnostics.pcmReadyCount > 0
                  ? THEME.accentLight
                  : THEME.warningAmber,
            }}
          >
            {exportDiagnostics.pcmReadyCount} / {exportDiagnostics.total}
            {exportDiagnostics.importedPcmCount > 0
              ? ` (${exportDiagnostics.importedPcmCount} imp.)`
              : ''}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span style={{ color: THEME.textSecondary }}>
            Margen pico (&lt;= 0 dBFS)
          </span>
          <span
            className="font-mono font-semibold"
            style={{
              color: exportDiagnostics.zeroClipping
                ? THEME.accentLight
                : exportNormalize
                  ? THEME.warningAmber
                  : THEME.dangerRed,
            }}
          >
            {exportDiagnostics.zeroClipping
              ? 'Limpio'
              : exportNormalize
                ? `Normalizar (${exportDiagnostics.clippingCount})`
                : `Recorte (${exportDiagnostics.clippingCount})`}
          </span>
        </div>
      </div>

      {/* Honest PCM Export Guidance */}
      {!exportDiagnostics.activeHasRealPcm && (
        <div
          className="rounded-md border p-2.5 text-[11px] leading-snug flex flex-col gap-2"
          style={{
            backgroundColor: 'rgba(201, 162, 91, 0.1)',
            borderColor: 'rgba(201, 162, 91, 0.4)',
            color: THEME.textSecondary,
          }}
        >
          <span>
            <strong style={{ color: THEME.warningAmber }}>
              Exportación WAV real:
            </strong>{' '}
            Requiere un búfer PCM real. Puedes importar un archivo de audio
            local (.wav, .mp3, .ogg) o sintetizar con un proveedor TTS con
            salida PCM.
          </span>
          <button
            type="button"
            onClick={() => importAudioInputRef.current?.click()}
            className="w-full py-1.5 px-2.5 rounded border text-[11px] font-semibold flex items-center justify-center gap-1.5"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.accentMuted,
              color: THEME.accentLight,
            }}
          >
            <IconImportAudio size={12} />
            <span>Importar audio al segmento activo</span>
          </button>
        </div>
      )}

      {/* Mastering Preset Selector & Governed Output Settings */}
      <div
        className="rounded-md border p-2.5 flex flex-col gap-2 text-xs"
        style={{
          backgroundColor: THEME.bgDeep,
          borderColor: 'rgba(155, 134, 196, 0.45)',
        }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span
            className="text-[10px] font-mono font-bold uppercase tracking-wider"
            style={{ color: '#B8A8D8' }}
          >
            Preajuste de Masterización
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Guardar la configuración actual de salida como Preajuste de Masterización"
              onClick={() => {
                const idx =
                  masteringPresets.filter((m) => !m.isFactory).length + 1;
                const created = presetStore.createMasteringPreset(
                  {
                    name: `Masterización ${idx} (${activeMasteringConfig.sampleRate / 1000} kHz)`,
                    description: `Perfil de salida ${activeMasteringConfig.sampleRate / 1000} kHz · ${activeMasteringConfig.bitDepth}-bit · ${activeMasteringConfig.channels === 'stereo' ? 'Estéreo' : 'Mono'} · ${activeMasteringConfig.targetLoudnessLufs} LUFS.`,
                    folder: 'Personalizados',
                    tags: [
                      'master',
                      `${activeMasteringConfig.sampleRate / 1000}khz`,
                      activeMasteringConfig.channels,
                    ],
                  },
                  activeMasteringConfig,
                );
                setActiveMasteringPresetId(created.id);
                gameAudio.playConfirmSelect();
                showToast(`Preajuste de masterización guardado: ${created.name}`, 'ok');
              }}
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded border hover:opacity-90"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: 'rgba(155, 134, 196, 0.45)',
                color: '#B8A8D8',
              }}
            >
              + Guardar
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkspaceMode('presets');
                setActiveRailTool('preajustes');
                setMobileTab('presets');
                gameAudio.playCrispClick();
              }}
              className="text-[10px] font-semibold underline"
              style={{ color: '#B8A8D8' }}
            >
              Gestionar ↗
            </button>
          </div>
        </div>

        <select
          aria-label="Preajuste de masterización activo"
          value={activeMasteringPresetId}
          onChange={(e) => {
            const found = masteringPresets.find(
              (mp) => mp.id === e.target.value,
            );
            if (found) handleApplyMasteringPreset(found);
          }}
          className="w-full rounded border px-2 py-1.5 text-xs"
          style={{
            backgroundColor: THEME.bgPanel,
            borderColor: THEME.borderSubtle,
            color: THEME.textPrimary,
          }}
        >
          {masteringPresets.map((mp) => (
            <option key={mp.id} value={mp.id}>
              {mp.name}
            </option>
          ))}
        </select>

        {/* Sample Rate (24 / 44.1 / 48 kHz) */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px]" style={{ color: THEME.textSecondary }}>
            Frecuencia de muestreo
          </span>
          <div className="grid grid-cols-3 gap-1">
            {([24000, 44100, 48000] as const).map((sr) => {
              const active = activeMasteringConfig.sampleRate === sr;
              return (
                <button
                  key={sr}
                  type="button"
                  onClick={() => {
                    setExportSampleRate(sr);
                    setActiveMasteringConfig((prev) => ({
                      ...prev,
                      sampleRate: sr,
                    }));
                    gameAudio.playCrispClick();
                  }}
                  className="py-1 rounded border font-mono text-[11px] min-h-[30px]"
                  style={{
                    backgroundColor: active ? THEME.accentTint : THEME.bgSurface,
                    borderColor: active
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                    color: active ? THEME.accentLight : THEME.textSecondary,
                  }}
                >
                  {formatSampleRateKhz(sr)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bit Depth (16-bit PCM vs 32-bit Float) & Channels (Mono vs Stereo) */}
        <div className="grid grid-cols-2 gap-1.5">
          <div className="grid grid-cols-2 gap-1">
            {([16, 32] as const).map((bd) => {
              const active = activeMasteringConfig.bitDepth === bd;
              return (
                <button
                  key={bd}
                  type="button"
                  onClick={() => {
                    setActiveMasteringConfig((prev) => ({
                      ...prev,
                      bitDepth: bd,
                    }));
                    gameAudio.playCrispClick();
                  }}
                  className="py-1 rounded border font-mono text-[10px]"
                  style={{
                    backgroundColor: active ? THEME.accentTint : THEME.bgSurface,
                    borderColor: active
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                    color: active ? THEME.accentLight : THEME.textSecondary,
                  }}
                >
                  {bd}-bit
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {(
              [
                { id: 'mono', label: 'Mono' },
                { id: 'stereo', label: 'Estéreo' },
              ] as const
            ).map((ch) => {
              const active = activeMasteringConfig.channels === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => {
                    setActiveMasteringConfig((prev) => ({
                      ...prev,
                      channels: ch.id,
                    }));
                    gameAudio.playCrispClick();
                  }}
                  className="py-1 rounded border text-[10px] font-semibold"
                  style={{
                    backgroundColor: active ? THEME.accentTint : THEME.bgSurface,
                    borderColor: active
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                    color: active ? THEME.accentLight : THEME.textSecondary,
                  }}
                >
                  {ch.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Mastering Numeric Summary (Peak, LUFS, Limiter Ceiling, HPF) */}
        <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
          <label className="flex flex-col gap-0.5">
            <span style={{ color: THEME.textMuted }}>Techo (dBFS)</span>
            <input
              type="number"
              min={-6}
              max={-0.1}
              step={0.1}
              value={activeMasteringConfig.limiterCeilingDb}
              onChange={(e) => {
                const v = clamp(Number(e.target.value) || -1, -6, -0.1);
                setActiveMasteringConfig((prev) => ({
                  ...prev,
                  limiterCeilingDb: v,
                  targetPeakDbfs: v,
                }));
              }}
              className="rounded border px-1.5 py-0.5 bg-[#17191D]"
              style={{
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span style={{ color: THEME.textMuted }}>Sonoridad (LUFS)</span>
            <input
              type="number"
              min={-24}
              max={-8}
              step={1}
              value={activeMasteringConfig.targetLoudnessLufs}
              onChange={(e) => {
                const v = clamp(Number(e.target.value) || -16, -24, -8);
                setActiveMasteringConfig((prev) => ({
                  ...prev,
                  targetLoudnessLufs: v,
                }));
              }}
              className="rounded border px-1.5 py-0.5 bg-[#17191D]"
              style={{
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />
          </label>
        </div>

        <label className="flex items-center justify-between gap-2 py-0.5 cursor-pointer text-[11px]">
          <span style={{ color: THEME.textSecondary }}>
            Normalizar ({activeMasteringConfig.targetLoudnessLufs} LUFS /{' '}
            {activeMasteringConfig.targetPeakDbfs.toFixed(1)} dBFS)
          </span>
          <input
            type="checkbox"
            checked={activeMasteringConfig.enableNormalization}
            onChange={(e) => {
              setExportNormalize(e.target.checked);
              setActiveMasteringConfig((prev) => ({
                ...prev,
                enableNormalization: e.target.checked,
              }));
            }}
            className="w-4 h-4"
            style={{ accentColor: THEME.accentPrimary }}
          />
        </label>

        <label className="flex items-center justify-between gap-2 py-0.5 cursor-pointer text-[11px]">
          <span style={{ color: THEME.textSecondary }}>
            Limitador final (HPF {activeMasteringConfig.subSonicHighPassHz} Hz)
          </span>
          <input
            type="checkbox"
            checked={activeMasteringConfig.limiterEnabled}
            onChange={(e) =>
              setActiveMasteringConfig((prev) => ({
                ...prev,
                limiterEnabled: e.target.checked,
              }))
            }
            className="w-4 h-4"
            style={{ accentColor: THEME.accentPrimary }}
          />
        </label>

        <label className="flex items-center justify-between gap-2 py-0.5 cursor-pointer text-[11px]">
          <span style={{ color: THEME.textSecondary }}>
            Incluir envolvente RMS 60 Hz en JSON
          </span>
          <input
            type="checkbox"
            checked={exportIncludeRms}
            onChange={(e) => setExportIncludeRms(e.target.checked)}
            className="w-4 h-4"
            style={{ accentColor: THEME.accentPrimary }}
          />
        </label>
      </div>

      {/* Export Buttons */}
      <div className="flex flex-col gap-2">
        {exportDiagnostics.pcmPendingCount > 0 && (
          <button
            type="button"
            disabled={Boolean(busyProviderInfo) || isBatchGenerating}
            onClick={() => void synthesizeAllSegments()}
            className="w-full min-h-[38px] rounded-md border text-xs font-semibold px-3 disabled:opacity-45"
            style={{
              backgroundColor: 'rgba(201, 162, 91, 0.14)',
              borderColor: THEME.warningAmber,
              color: THEME.warningAmber,
            }}
          >
            Generar pendientes ({exportDiagnostics.pcmPendingCount})
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleExportActiveSegment()}
          disabled={!exportDiagnostics.canExportActive || isExportingWav}
          className="w-full min-h-[40px] rounded-md border text-xs font-semibold px-3 disabled:opacity-40"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.accentPrimary,
            color: THEME.accentLight,
          }}
        >
          {isExportingWav
            ? 'Renderizando y verificando WAV...'
            : 'Exportar segmento activo (WAV + JSON)'}
        </button>

        <button
          type="button"
          onClick={() => void handleExportFullTimeline()}
          disabled={!exportDiagnostics.canExportTimeline || isExportingWav}
          className="w-full min-h-[44px] rounded-md text-xs sm:text-sm font-bold px-3 disabled:opacity-40"
          style={{
            backgroundColor: THEME.accentPrimary,
            color: THEME.bgDeep,
          }}
        >
          {isExportingWav
            ? 'Renderizando mezcla maestra...'
            : 'Exportar línea de tiempo (WAV + JSON)'}
        </button>

        <button
          type="button"
          onClick={() => {
            const res = exportScriptJson(
              projectName,
              segments,
              presets,
              pronunciationRules,
            );
            gameAudio.playConfirmSelect();
            showToast(
              `Guion JSON descargado (${(res.bytes / 1024).toFixed(1)} KB).`,
              'ok',
            );
          }}
          className="w-full min-h-[36px] rounded-md border text-xs font-medium px-3"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            color: THEME.textSecondary,
          }}
        >
          Exportar proyecto y metadatos (.json)
        </button>
      </div>

      {/* Verified Export Report + Playable WAV Verification Test */}
      {lastExportSummary && (
        <div
          className="rounded-md border p-2.5 text-[11px] flex flex-col gap-1.5"
          style={{
            backgroundColor:
              lastExportSummary.origin === 'imported'
                ? THEME.importedTint
                : THEME.accentTint,
            borderColor:
              lastExportSummary.origin === 'imported'
                ? THEME.importedSlate
                : THEME.accentPrimary,
            color: THEME.textPrimary,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-bold"
              style={{
                color:
                  lastExportSummary.origin === 'imported'
                    ? THEME.importedLight
                    : THEME.accentLight,
              }}
            >
              WAV Verificado (RIFF/WAVE)
            </span>
            <span
              className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor:
                  lastExportSummary.origin === 'imported'
                    ? THEME.importedBorder
                    : THEME.accentMuted,
                color:
                  lastExportSummary.origin === 'imported'
                    ? THEME.importedLight
                    : THEME.accentLight,
              }}
            >
              {lastExportSummary.audioStateLabel}
            </span>
          </div>

          <div className="font-mono text-[10px] truncate">
            {lastExportSummary.wavFilename}
          </div>

          <div
            className="font-mono text-[10px] flex flex-col gap-0.5"
            style={{ color: THEME.textSecondary }}
          >
            <div>
              Origen JSON: origin=&quot;{lastExportSummary.origin}&quot; ·
              isNeuralTts={String(lastExportSummary.isNeuralTts)}
            </div>
            {lastExportSummary.sourceFileName && (
              <div className="truncate" style={{ color: THEME.importedLight }}>
                Archivo origen: {lastExportSummary.sourceFileName}
              </div>
            )}
            <div>
              {lastExportSummary.verification.codec} ·{' '}
              {formatSampleRateKhz(lastExportSummary.sampleRate)}
            </div>
            <div>
              {numberFormatter.format(lastExportSummary.durationSec)} s ·{' '}
              {(lastExportSummary.wavBytes / 1024).toFixed(1)} KB ·{' '}
              {intFormatter.format(lastExportSummary.verification.sampleCount)}{' '}
              muestras
            </div>
            <div>
              Pico {lastExportSummary.peakDb.toFixed(1)} dBFS · RMS{' '}
              {lastExportSummary.rmsDb.toFixed(1)} dBFS
            </div>
            <div className="truncate">
              Fuente: {lastExportSummary.voiceId} ·{' '}
              {lastExportSummary.backendLabel}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleVerifyAndPlayExportedWav()}
            className="mt-1 w-full min-h-[36px] rounded border px-2.5 py-1.5 text-xs font-semibold flex items-center justify-center gap-1.5"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.accentLight,
              color: THEME.accentLight,
            }}
          >
            {isVerifyingExportPlayback ? (
              <>
                <Pause size={13} />
                <span>Detener prueba WAV</span>
              </>
            ) : (
              <>
                <Play size={13} />
                <span>Verificar y reproducir WAV exportado</span>
              </>
            )}
          </button>

          {exportDecodeProof && (
            <div
              className="text-[10px] font-mono rounded px-2 py-1"
              style={{
                backgroundColor: THEME.bgDeep,
                color: THEME.accentLight,
              }}
            >
              {exportDecodeProof}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const handleSelectDockTab = useCallback(
    (zoneId: DockZoneId, panelId: PanelId) => {
      setDockState((prev) => ({
        ...prev,
        workspaces: {
          ...prev.workspaces,
          [prev.activeWorkspace]: setActivePanelInZone(
            prev.workspaces[prev.activeWorkspace],
            zoneId,
            panelId,
          ),
        },
      }));
      gameAudio.playCrispClick();
    },
    [],
  );

  const handleToggleDockCollapse = useCallback(
    (zoneId: 'left' | 'right' | 'bottom') => {
      setDockState((prev) => ({
        ...prev,
        workspaces: {
          ...prev.workspaces,
          [prev.activeWorkspace]: toggleZoneCollapsed(
            prev.workspaces[prev.activeWorkspace],
            zoneId,
          ),
        },
      }));
      gameAudio.playCrispClick();
    },
    [],
  );

  const handleResizeDock = useCallback(
    (zoneId: 'left' | 'right' | 'bottom', nextPx: number) => {
      const clamped = clampDockSize(zoneId, nextPx);
      setDockState((prev) => {
        const ws = prev.workspaces[prev.activeWorkspace];
        const nextWs =
          zoneId === 'left'
            ? { ...ws, leftWidthPx: clamped, leftCollapsed: false }
            : zoneId === 'right'
              ? { ...ws, rightWidthPx: clamped, rightCollapsed: false }
              : { ...ws, bottomHeightPx: clamped, bottomCollapsed: false };
        return {
          ...prev,
          workspaces: { ...prev.workspaces, [prev.activeWorkspace]: nextWs },
        };
      });
    },
    [],
  );

  const handleResetDockSize = useCallback(
    (zoneId: 'left' | 'right' | 'bottom') => {
      setDockState((prev) => {
        const ws = prev.workspaces[prev.activeWorkspace];
        const def = WORKSPACE_DEFINITIONS[prev.activeWorkspace].defaultLayout;
        const nextWs =
          zoneId === 'left'
            ? { ...ws, leftWidthPx: def.leftWidthPx }
            : zoneId === 'right'
              ? { ...ws, rightWidthPx: def.rightWidthPx }
              : { ...ws, bottomHeightPx: def.bottomHeightPx };
        return {
          ...prev,
          workspaces: { ...prev.workspaces, [prev.activeWorkspace]: nextWs },
        };
      });
      gameAudio.playCrispClick();
    },
    [],
  );

  const handleMovePanel = useCallback(
    (panelId: PanelId, targetZone: DockZoneId, insertIndex?: number) => {
      setDockState((prev) => ({
        ...prev,
        workspaces: {
          ...prev.workspaces,
          [prev.activeWorkspace]: movePanelToZone(
            prev.workspaces[prev.activeWorkspace],
            panelId,
            targetZone,
            insertIndex,
          ),
        },
      }));
      showToast(`${PANEL_META[panelId].title} acoplado.`, 'ok');
      gameAudio.playCrispClick();
    },
    [showToast],
  );

  const handleReorderPanel = useCallback(
    (zoneId: DockZoneId, fromPanelId: PanelId, toPanelId: PanelId) => {
      setDockState((prev) => ({
        ...prev,
        workspaces: {
          ...prev.workspaces,
          [prev.activeWorkspace]: reorderPanelInZone(
            prev.workspaces[prev.activeWorkspace],
            zoneId,
            fromPanelId,
            toPanelId,
          ),
        },
      }));
      gameAudio.playCrispClick();
    },
    [],
  );

  const handleFocusPanel = useCallback((panelId: PanelId) => {
    const fallbackZone: DockZoneId =
      panelId === 'inspector' || panelId === 'monitor'
        ? 'right'
        : panelId === 'library' || panelId === 'presets'
          ? 'left'
          : panelId === 'multitrack'
            ? 'bottom'
            : 'center';
    setDockState((prev) => ({
      ...prev,
      workspaces: {
        ...prev.workspaces,
        [prev.activeWorkspace]: openOrFocusPanel(
          prev.workspaces[prev.activeWorkspace],
          panelId,
          fallbackZone,
        ),
      },
    }));
    gameAudio.playCrispClick();
  }, []);

  const handleResetCurrentWorkspace = useCallback(() => {
    setDockState((prev) => ({
      ...prev,
      workspaces: {
        ...prev.workspaces,
        [prev.activeWorkspace]: resetWorkspaceLayout(prev.activeWorkspace),
      },
    }));
    showToast(
      `Distribución de «${WORKSPACE_DEFINITIONS[activeWorkspace].label}» restablecida.`,
      'ok',
    );
    gameAudio.playCrispClick();
  }, [activeWorkspace, showToast]);

  const handleResetAllWorkspaces = useCallback(() => {
    clearDockLayoutState();
    const fresh = createDefaultPersistState();
    setDockState({ ...fresh, activeWorkspace });
    showToast('Todas las distribuciones han sido restablecidas.', 'ok');
    gameAudio.playCrispClick();
  }, [activeWorkspace, showToast]);

  const handleImportScriptFileGlobal = useCallback(
    async (file: File) => {
      try {
        const rawText = await file.text();
        const fmt = detectScriptFileFormat(file.name, rawText);
        const parsed =
          fmt === 'srt'
            ? parseSrtScript(rawText, { detectSpeakerPrefix: true })
            : parseTxtScript(rawText, {
                splitMode: 'paragraphs',
                detectSpeakerPrefix: true,
                defaultPauseAfterMs: 300,
              });
        if (parsed.drafts.length === 0) {
          showToast(
            parsed.warnings[0] ?? 'No se encontró texto importable en el archivo.',
            'warn',
          );
          return;
        }
        const nextBlocks = buildBlocksFromImportDrafts(
          parsed.drafts,
          {
            voiceId: activeVoice?.id ?? null,
            providerId: activeVoice?.providerId ?? null,
            presetId: activePreset?.id ?? null,
            emotion: activeSegment?.emotion ?? 'neutral',
          },
          presets,
        );
        handleReplaceAllBlocks(
          nextBlocks,
          `Importar guion ${fmt.toUpperCase()} (${nextBlocks.length} bloques)`,
        );
        setPrimaryTab('generate');
        setWorkspaceMode('studio');
        if (nextBlocks.length > 1) {
          setScriptBlockModeOpen(true);
        }
        gameAudio.playConfirmSelect();
        showToast(
          `Guion importado: ${nextBlocks.length} bloque(s) desde ${file.name}.`,
          'ok',
        );
      } catch (err) {
        gameAudio.playErrorBuzz();
        showToast(
          err instanceof Error
            ? err.message
            : 'No se pudo leer el archivo de guion.',
          'err',
        );
      }
    },
    [activeVoice, activePreset, activeSegment, presets, handleReplaceAllBlocks, showToast],
  );

  const renderDockPanel = (panelId: PanelId, zoneId: DockZoneId): React.ReactNode => {
    switch (panelId) {
      case 'script': {
        const isActiveDevProvider = Boolean(
          activeSegmentProvider?.capabilities.isTestEnvironment,
        );
        return (
          <div
            ref={scriptSectionRef}
            className="flex flex-col flex-1 min-h-0 overflow-hidden p-1.5"
            style={{ backgroundColor: THEME.bgDeep }}
          >
            <ScriptEditorPanel
              blocks={segments}
              activeBlockId={activeSegment?.id ?? ''}
              viewMode={scriptViewMode}
              onChangeViewMode={setScriptViewMode}
              presets={presets}
              voiceResources={librarySnapshot.voices}
              clips={clips}
              pronunciationRules={pronunciationRules}
              scriptFontSize={scriptFontSize}
              onToggleFontSize={() =>
                setScriptFontSize((f) => (f === 'sm' ? 'base' : 'sm'))
              }
              providerStatusBadge={providerStatusBadge}
              busyProviderInfo={busyProviderInfo}
              errorProviderInfo={errorProviderInfo}
              batchProgress={batchProgress}
              isActiveLiveSpeechOnly={isActiveLiveSpeechOnly}
              isActiveDevProvider={isActiveDevProvider}
              onSelectActiveBlock={(blockId) => {
                if (activeSegmentId !== blockId) {
                  stopPlayback();
                  setActiveSegmentId(blockId);
                  setSelectionSec(null);
                }
              }}
              onUpdateBlock={handleUpdateSegment}
              onReplaceAllBlocks={handleReplaceAllBlocks}
              onAddBlock={handleAddSegment}
              onDuplicateBlocks={handleDuplicateBlocks}
              onDeleteBlocks={handleDeleteBlocks}
              onSplitBlocks={handleSplitBlocks}
              onReorderBlock={handleReorderBlock}
              onBulkAssignVoice={handleBulkAssignVoice}
              onPlayVoiceSample={(res) => {
                void handlePlayVoiceResourceSample(res);
              }}
              onToggleVoiceFavorite={(voiceId) => {
                voiceLibraryStore.toggleFavorite(voiceId);
                gameAudio.playCrispClick();
              }}
              onOpenLibrary={() => {
                setPrimaryTab('library');
                setLibrarySubTab('voices');
              }}
              playingVoiceStableId={previewingVoiceId}
              onBulkAssignPreset={handleBulkAssignPreset}
              onBulkSetPauses={handleBulkSetPauses}
              onSendBlocksToMultitrack={handleSendBlocksToMultitrack}
              onPlayBlock={(block) => {
                void playActiveSegment(block, 0);
              }}
              onSynthesizeBlock={(block) => {
                void synthesizeSegment(block);
              }}
              onStartBatchGeneration={(scope, selIds) => {
                void handleStartBatchGeneration(scope, selIds);
              }}
              onCancelGeneration={() =>
                handleCancelProvider(busyProviderInfo?.provider.id)
              }
              onAttachAudioFileToBlock={(blockId, file) => {
                void handleAttachAudioFileToBlock(blockId, file);
              }}
              onClearBlockAudio={handleClearSegmentClip}
              onDismissBlockError={handleDismissSegmentError}
              onRestoreDeferredBlock={handleRestoreDeferredBlock}
              onClearDeferredBlock={handleClearDeferredBlock}
              onOpenPronunciationModal={() => setIsPronunciationModalOpen(true)}
              onOpenProvidersModal={openProvidersModal}
              onOpenPreferences={() => openPreferencesModal('engines')}
              onFocusInspector={() => handleFocusPanel('inspector')}
              onInitializeProvider={(providerId, overrideParams) => {
                void handleInitializeProvider(providerId, overrideParams);
              }}
              onNotify={showToast}
            />
          </div>
        );
      }
      case 'library':
        return (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {renderVoiceLibrary(zoneId === 'center' ? 'expanded' : 'sidebar')}
          </div>
        );
      case 'presets':
        return (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {renderPresetManager(zoneId === 'center' ? 'workspace' : 'sidebar')}
          </div>
        );
      case 'designer':
        return (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {renderDesignerWorkspaceView(false)}
          </div>
        );
      case 'waveform':
        return (
          <div
            className="flex-1 min-h-0 overflow-hidden flex flex-col p-1.5"
            style={{ backgroundColor: THEME.bgDeep }}
          >
            {renderWaveformEditorInstance(
              zoneId === 'center' ? 'expanded' : 'compact',
            )}
          </div>
        );
      case 'multitrack':
        return (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            <MultitrackWorkspace
              project={multitrackProject}
              canUndo={historySnapshot.canUndo}
              canRedo={historySnapshot.canRedo}
              isPlaying={isPlayingMultitrack}
              loopEnabled={multitrackLoopEnabled}
              masterVolume={masterVolume}
              masterMuted={masterMuted}
              masteringOptions={activeMasteringConfig}
              scriptImportableBlocks={scriptImportableBlocks}
              shortcutsDisabled={anyModalOpen}
              onChangeProject={handleChangeMultitrackProject}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onTogglePlay={handleTogglePlayMultitrack}
              onStop={handleStopMultitrack}
              onSeek={handleSeekMultitrack}
              onToggleLoop={() => setMultitrackLoopEnabled((v) => !v)}
              onEditClipEffects={(clipId) => {
                setDesignerTarget({
                  kind: 'multitrack_clip',
                  clipId,
                  returnTo: 'multitrack',
                });
                handleSelectWorkspace('designer');
              }}
              onEditTrackEffects={(trackId) => {
                setDesignerTarget({
                  kind: 'multitrack_track',
                  trackId,
                  returnTo: 'multitrack',
                });
                handleSelectWorkspace('designer');
              }}
              onOpenClipInWaveform={(clip) => {
                void handleOpenMultitrackClipInWaveform(clip);
                handleSelectWorkspace('waveform');
              }}
              onOpenMixer={() => handleSelectWorkspace('mixer')}
              onNotify={showToast}
            />
          </div>
        );
      case 'mixer':
        return (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            <MixerWorkspace
              project={multitrackProject}
              canUndo={historySnapshot.canUndo}
              canRedo={historySnapshot.canRedo}
              isPlaying={isPlayingMultitrack}
              loopEnabled={multitrackLoopEnabled}
              masteringOptions={activeMasteringConfig}
              masteringPresets={masteringPresets}
              activeMasteringPresetId={activeMasteringPresetId}
              shortcutsDisabled={anyModalOpen}
              onChangeProject={handleChangeMultitrackProject}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onTogglePlay={handleTogglePlayMultitrack}
              onStop={handleStopMultitrack}
              onToggleLoop={() => setMultitrackLoopEnabled((v) => !v)}
              onEditTrackEffects={(trackId) => {
                setDesignerTarget({
                  kind: 'multitrack_track',
                  trackId,
                  returnTo: 'mixer',
                });
                handleSelectWorkspace('designer');
              }}
              onEditMasterEffects={() => {
                setDesignerTarget({
                  kind: 'multitrack_master',
                  returnTo: 'mixer',
                });
                handleSelectWorkspace('designer');
              }}
              onApplyMasteringPreset={handleApplyMasteringPreset}
              onOpenMultitrack={() => handleFocusPanel('multitrack')}
              onNotify={showToast}
            />
          </div>
        );
      case 'export':
        return zoneId === 'center' ? (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {renderFullExportWorkspace()}
          </div>
        ) : (
          renderExportPanel()
        );
      case 'inspector':
        return renderInspectorPanel();
      case 'monitor':
        return (
          <div
            className="flex-1 min-h-0 overflow-y-auto p-1.5"
            style={{ backgroundColor: THEME.bgDeep }}
          >
            <AudioMonitorPanel
              isPlaying={isPlayingVoice || isPlayingMultitrack}
              paritySummary={chainParitySummary}
              compact={zoneId !== 'center'}
            />
          </div>
        );
    }
  };

  // --- TIMELINE RULER TICKS ---
  const timelineTicks = useMemo(() => {
    const total = timelineLayout.totalSec;
    const step = total <= 15 ? 5 : total <= 45 ? 10 : 15;
    const ticks: number[] = [];
    for (let t = 0; t <= total; t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [timelineLayout.totalSec]);

  // Immediate mixdown export helper (multitrack if clips exist, else script timeline)
  const handleQuickMixdownExport = useCallback(async () => {
    if (isExportingWav) return;
    if (multitrackProjectRef.current.clips.length > 0) {
      setIsExportingWav(true);
      try {
        const res = await audioCore.multitrack.renderMultitrackMixdown(
          multitrackProjectRef.current,
          {
            mastering: {
              ...activeMasteringConfig,
              bitDepth: 16,
            },
            triggerDownload: true,
          },
        );
        gameAudio.playConfirmSelect();
                showToast(
                  tr(
                    `Mezcla multipista verificada y exportada: ${(res.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(res.sampleRate)}).`,
                    `Multitrack mix verified and exported: ${(res.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(res.sampleRate)}).`,
                    `已校验并导出多轨混音：${(res.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(res.sampleRate)})。`,
                    `マルチトラックミックスを検証・書き出しました: ${(res.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(res.sampleRate)})。`,
                    `멀티트랙 믹스 검증 및 내보내기 완료: ${(res.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(res.sampleRate)}).`,
                    `Многодорожечный микс проверен и экспортирован: ${(res.wavBytes / 1024).toFixed(1)} KB (${formatSampleRateKhz(res.sampleRate)}).`,
                  ),
                  'ok',
                );
      } catch (err) {
        gameAudio.playErrorBuzz();
        showToast(
          err instanceof Error
            ? err.message
            : tr(
                'No se pudo renderizar la mezcla multipista.',
                'Could not render multitrack mix.',
              ),
          'err',
        );
      } finally {
        setIsExportingWav(false);
      }
      return;
    }
    await handleExportFullTimeline();
  }, [
    isExportingWav,
    audioCore,
    activeMasteringConfig,
    handleExportFullTimeline,
    formatSampleRateKhz,
    tr,
    showToast,
  ]);

  const canExportMixdownWav =
    multitrackProject.clips.length > 0 || exportDiagnostics.pcmReadyCount > 0;
  const quickMixdownLabel =
    multitrackProject.clips.length > 0
      ? t('player.exportFullMix')
      : t('player.exportFullScript');

  const renderScriptEditorInstance = () => {
    const isActiveDevProvider = Boolean(
      activeSegmentProvider?.capabilities.isTestEnvironment,
    );
    return (
      <ScriptEditorPanel
        blocks={segments}
        activeBlockId={activeSegment?.id ?? ''}
        viewMode={scriptViewMode}
        onChangeViewMode={setScriptViewMode}
        presets={presets}
        voiceResources={librarySnapshot.voices}
        clips={clips}
        pronunciationRules={pronunciationRules}
        scriptFontSize={scriptFontSize}
        onToggleFontSize={() =>
          setScriptFontSize((f) => (f === 'sm' ? 'base' : 'sm'))
        }
        providerStatusBadge={providerStatusBadge}
        busyProviderInfo={busyProviderInfo}
        errorProviderInfo={errorProviderInfo}
        batchProgress={batchProgress}
        isActiveLiveSpeechOnly={isActiveLiveSpeechOnly}
        isActiveDevProvider={isActiveDevProvider}
        onSelectActiveBlock={(blockId) => {
          if (activeSegmentId !== blockId) {
            stopPlayback();
            setActiveSegmentId(blockId);
            setSelectionSec(null);
          }
        }}
        onUpdateBlock={handleUpdateSegment}
        onReplaceAllBlocks={handleReplaceAllBlocks}
        onAddBlock={handleAddSegment}
        onDuplicateBlocks={handleDuplicateBlocks}
        onDeleteBlocks={handleDeleteBlocks}
        onSplitBlocks={handleSplitBlocks}
        onReorderBlock={handleReorderBlock}
        onBulkAssignVoice={handleBulkAssignVoice}
        onPlayVoiceSample={(res) => {
          void handlePlayVoiceResourceSample(res);
        }}
        onToggleVoiceFavorite={(voiceId) => {
          voiceLibraryStore.toggleFavorite(voiceId);
          gameAudio.playCrispClick();
        }}
        onOpenLibrary={() => {
          setPrimaryTab('library');
          setLibrarySubTab('voices');
        }}
        playingVoiceStableId={previewingVoiceId}
        onBulkAssignPreset={handleBulkAssignPreset}
        onBulkSetPauses={handleBulkSetPauses}
        onSendBlocksToMultitrack={handleSendBlocksToMultitrack}
        onPlayBlock={(block) => {
          void playActiveSegment(block, 0);
        }}
        onSynthesizeBlock={(block) => {
          void synthesizeSegment(block);
        }}
        onStartBatchGeneration={(scope, selIds) => {
          void handleStartBatchGeneration(scope, selIds);
        }}
        onCancelGeneration={() =>
          handleCancelProvider(busyProviderInfo?.provider.id)
        }
        onAttachAudioFileToBlock={(blockId, file) => {
          void handleAttachAudioFileToBlock(blockId, file);
        }}
        onClearBlockAudio={handleClearSegmentClip}
        onDismissBlockError={handleDismissSegmentError}
        onRestoreDeferredBlock={handleRestoreDeferredBlock}
        onClearDeferredBlock={handleClearDeferredBlock}
        onOpenPronunciationModal={() => setIsPronunciationModalOpen(true)}
        onOpenProvidersModal={openProvidersModal}
        onOpenPreferences={() => openPreferencesModal('engines')}
        onFocusInspector={() => {
          setPrimaryTab('design');
        }}
        onInitializeProvider={(providerId, overrideParams) => {
          void handleInitializeProvider(providerId, overrideParams);
        }}
        onNotify={showToast}
        focusBulkTrigger={bulkFocusTrigger}
      />
    );
  };

  const emblemImgUrl = ASSETS_MANIFEST.voiceforge_emblem;
  const loadedEmblem = assets['voiceforge_emblem'];
  const confirmProvider = pendingInitConfirm
    ? ttsRegistry.getProvider(pendingInitConfirm.providerId)
    : undefined;

  // Silence unused legacy docking/navigation variables while keeping existing modules intact
  void StudioMenuBar;
  void StudioStatusBar;
  void DockSplitHandle;
  void DockZone;
  void currentDockLayout;
  void renderDockPanel;
  void renderCenterWorkspace;
  void renderVoicesAndPresetsColumn;
  void renderInspectorPanel;
  void renderExportPanel;
  void handleResizeDock;
  void handleResetDockSize;
  void handleMovePanel;
  void handleReorderPanel;
  void handleSelectDockTab;
  void handleResetAllWorkspaces;
  void activeRailTool;
  void showLeftColumn;
  void setShowLeftColumn;
  void rightTab;
  void emblemBroken;
  void setEmblemBroken;
  void timelineTicks;
  void scrubTimelineAtClientX;
  void handleToggleTimelineSequence;
  void timelineZoom;
  void setTimelineZoom;
  void formatTimecode;
  void formatRulerTime;
  void IconScript;
  void IconMic;
  void IconSliders;
  void IconExport;
  void IconWaveform;
  void IconMultitrack;
  void IconMixer;
  void EmblemFallbackSvg;
  void Menu;
  void Star;
  void Clock;
  void isMultitrackOpen;
  void isMixerOpen;
  void isWaveformExpanded;
  void isLibraryExpanded;
  void isPresetsOpen;
  void isExportWorkspaceOpen;
  void setRightTab;
  void handleDuplicateActiveSegment;
  void isTouchMode;
  void preferencesTab;
  void exportSampleRate;
  void isPlayingTimeline;
  void recentProjects;

  const commandPaletteActions = useMemo<CommandPaletteAction[]>(() => {
    const catWorkspaces = t('cmd.cat.workspaces');
    const catTransport = t('cmd.cat.transport');
    const catScript = t('cmd.cat.script');
    const catLibrary = t('cmd.cat.library');
    const catEdit = t('cmd.cat.edit');
    const catSystem = t('cmd.cat.system');
    const catLanguage = t('cmd.cat.language');

    const workspaceLabelsZh: Record<WorkspaceId, { label: string; desc: string }> = {
      script: { label: '生成语音 / 脚本', desc: '编写脚本、选择声音并批量生成。' },
      library: { label: '素材库 / 声音', desc: '浏览声音、筛选、本地样本与对比器。' },
      designer: { label: '设计声音', desc: '模块化声音效果链与波形试听。' },
      waveform: { label: '编辑音频 / 单音频', desc: '高精度多分辨率 PCM 波形编辑。' },
      mixer: { label: '混音器', desc: '多轨混音台、主通道与 ITU-R BS.1770 响度测量。' },
      export: { label: '导出', desc: "多格式离线导出、Ren'Py 配置与二进制校验。" },
    };
    const workspaceLabelsEn: Record<WorkspaceId, { label: string; desc: string }> = {
      script: { label: 'Generate Voice / Script', desc: 'Write scripts, pick voices, and batch generate.' },
      library: { label: 'Library / Voices', desc: 'Explore voices, filters, local samples, and comparator.' },
      designer: { label: 'Design Voice', desc: 'Modular vocal effects chain and live preview.' },
      waveform: { label: 'Edit Audio / Waveform', desc: 'Precision multi-resolution PCM waveform editing.' },
      mixer: { label: 'Mixer', desc: 'Mixing console with Master channel and ITU-R BS.1770 metering.' },
      export: { label: 'Export', desc: "Multi-format offline export, Ren'Py profile, and binary check." },
    };
    const workspaceLabelsJa: Record<WorkspaceId, { label: string; desc: string }> = {
      script: { label: '音声生成 / 台本', desc: '台本を作成し、声を選んで一括生成します。' },
      library: { label: 'ライブラリ / 音声', desc: '音声の検索、絞り込み、ローカルサンプル、比較。' },
      designer: { label: '音声デザイン', desc: 'モジュラー音声エフェクトチェーンとリアルタイム試聴。' },
      waveform: { label: '音声編集 / 単一オーディオ', desc: '高精度マルチ解像度 PCM 波形編集。' },
      mixer: { label: 'ミキサー', desc: 'マスターチャンネルと ITU-R BS.1770 計測付きミキサー。' },
      export: { label: 'エクスポート', desc: "マルチフォーマット書き出し、Ren'Py プロファイル、検証。" },
    };
    const workspaceLabelsKo: Record<WorkspaceId, { label: string; desc: string }> = {
      script: { label: '음성 생성 / 스크립트', desc: '스크립트를 작성하고 음성을 선택해 일괄 생성합니다.' },
      library: { label: '라이브러리 / 음성', desc: '음성 검색, 필터, 로컬 샘플 및 비교.' },
      designer: { label: '음성 디자인', desc: '모듈형 음성 효과 체인과 실시간 미리 듣기.' },
      waveform: { label: '오디오 편집 / 단일 오디오', desc: '정밀 다중 해상도 PCM 파형 편집.' },
      mixer: { label: '믹서', desc: '마스터 채널 및 ITU-R BS.1770 음량 측정 믹싱 콘솔.' },
      export: { label: '내보내기', desc: "다중 포맷 오프라인 내보내기, Ren'Py 프로필 및 검증." },
    };
    const workspaceLabelsRu: Record<WorkspaceId, { label: string; desc: string }> = {
      script: { label: 'Генерация / Сценарий', desc: 'Создание сценариев, выбор голосов и пакетная генерация.' },
      library: { label: 'Библиотека / Голоса', desc: 'Поиск голосов, фильтры, локальные образцы и сравнение.' },
      designer: { label: 'Дизайн голоса', desc: 'Модульная цепочка эффектов и предпрослушивание.' },
      waveform: { label: 'Редактор / Одно аудио', desc: 'Точное редактирование волновой формы PCM.' },
      mixer: { label: 'Микшер', desc: 'Консоль сведения с мастер-каналом и измерением ITU-R BS.1770.' },
      export: { label: 'Экспорт', desc: "Мультиформатный экспорт, профиль Ren'Py и бинарная проверка." },
    };

    return [
      // Language quick commands (English, Español, 简体中文, 日本語, 한국어, Русский — instant switch!)
      ...SUPPORTED_LOCALES.map((locOpt) => ({
        id: `lang.${locOpt.id}`,
        label: t(locOpt.cmdLabelKey),
        category: catLanguage,
        description: t(locOpt.cmdDescKey),
        keywords: [...locOpt.keywords],
        execute: () => {
          setLocale(locOpt.id);
          showToast(t(locOpt.switchedKey), 'ok');
        },
      })),

      // Workspaces
      ...ALL_WORKSPACE_IDS.map((wsId) => ({
        id: `ws.${wsId}`,
        label:
          locale === 'ru'
            ? `Открыть: ${workspaceLabelsRu[wsId].label}`
            : locale === 'ko'
              ? `${workspaceLabelsKo[wsId].label} 열기`
              : locale === 'ja'
                ? `${workspaceLabelsJa[wsId].label} を開く`
                : `${tr('Ir a', 'Go to', '前往')} ${
                    locale === 'zh-CN'
                      ? workspaceLabelsZh[wsId].label
                      : locale === 'en'
                        ? workspaceLabelsEn[wsId].label
                        : WORKSPACE_DEFINITIONS[wsId].label
                  }`,
        category: catWorkspaces,
        description:
          locale === 'ru'
            ? workspaceLabelsRu[wsId].desc
            : locale === 'ko'
              ? workspaceLabelsKo[wsId].desc
              : locale === 'ja'
                ? workspaceLabelsJa[wsId].desc
                : locale === 'zh-CN'
                  ? workspaceLabelsZh[wsId].desc
                  : locale === 'en'
                    ? workspaceLabelsEn[wsId].desc
                    : WORKSPACE_DEFINITIONS[wsId].description,
        shortcutId: `workspace.${wsId}`,
        keywords: ['espacio', 'cambiar', 'vista', 'workspace', 'switch', '工作区', '切换', 'ワークスペース', '切り替え', '작업공간', '전환', 'область', 'перейти', wsId],
        execute: () => handleSelectWorkspace(wsId),
      })),

      // Transport & Audio
      {
        id: 'transport.play_pause',
        label:
          isPlayingVoice || isPlayingMultitrack
            ? tr('Pausar reproducción', 'Pause playback')
            : tr('Reproducir / Pausar', 'Play / Pause'),
        category: catTransport,
        shortcutId: 'transport.play_pause',
        keywords: ['play', 'pause', 'audio', 'escuchar'],
        execute: handleTogglePlay,
      },
      {
        id: 'transport.stop',
        label: tr('Detener reproducción', 'Stop playback'),
        category: catTransport,
        shortcutId: 'transport.stop',
        execute: stopPlayback,
      },
      {
        id: 'transport.loop',
        label: loopEnabled
          ? tr('Desactivar repetición', 'Disable loop')
          : tr('Repetir audio (bucle)', 'Loop audio'),
        category: catTransport,
        shortcutId: 'transport.toggle_loop',
        execute: () => {
          setLoopEnabled((prev) => {
            const next = !prev;
            audioCore.transport.setLoop(next);
            return next;
          });
        },
      },
      {
        id: 'transport.preview_sel',
        label: tr('Escuchar selección', 'Play selection'),
        category: catTransport,
        disabled: !activeSelectionRange,
        execute: handlePreviewFragment,
      },
      {
        id: 'transport.bypass',
        label: dspBypass
          ? tr('Activar efectos de voz', 'Enable voice effects')
          : tr('Desactivar efectos de voz', 'Disable voice effects'),
        category: catTransport,
        shortcutId: 'transport.toggle_bypass',
        execute: handleToggleDspBypass,
      },
      {
        id: 'transport.toggle_ab',
        label: tr(
          `Comparar versiones A / B (activa: ${activeAbSlot})`,
          `Compare A / B versions (active: ${activeAbSlot})`,
        ),
        category: catTransport,
        shortcutLabel: 'Alt+A/B',
        execute: () => handleSelectAbSlot(activeAbSlot === 'A' ? 'B' : 'A'),
      },
      {
        id: 'transport.copy_ab',
        label: tr('Copiar efectos de A → B', 'Copy effects A → B'),
        category: catTransport,
        execute: () => handleCopyAbSlot('A', 'B'),
      },
      {
        id: 'transport.copy_ba',
        label: tr('Copiar efectos de B → A', 'Copy effects B → A'),
        category: catTransport,
        execute: () => handleCopyAbSlot('B', 'A'),
      },
      {
        id: 'transport.mute',
        label: masterMuted
          ? tr('Activar volumen general', 'Unmute master volume')
          : tr('Silenciar volumen general', 'Mute master volume'),
        category: catTransport,
        shortcutId: 'transport.toggle_mute',
        execute: handleToggleMasterMute,
      },
      {
        id: 'transport.prune',
        label: t('pref.perf.pruneMemory'),
        category: catTransport,
        keywords: ['memoria', 'memory', 'pcm', 'limpiar', 'clean'],
        execute: handlePruneUnusedAudioMemory,
      },

      // Script
      {
        id: 'script.new_block',
        label: tr('Nuevo bloque de guion', 'New script block'),
        category: catScript,
        shortcutId: 'script.new_block',
        execute: handleAddSegment,
      },
      {
        id: 'script.split_paragraphs',
        label: tr('Dividir bloque activo por párrafos', 'Split active block by paragraphs'),
        category: catScript,
        disabled: !activeSegment,
        execute: () =>
          activeSegment && handleSplitBlocks([activeSegment.id], 'paragraphs'),
      },
      {
        id: 'script.split_sentences',
        label: tr('Dividir bloque activo por oraciones', 'Split active block by sentences'),
        category: catScript,
        disabled: !activeSegment,
        execute: () =>
          activeSegment && handleSplitBlocks([activeSegment.id], 'sentences'),
      },
      {
        id: 'script.find_replace',
        label: tr('Buscar y reemplazar en guion', 'Find & replace in script'),
        category: catScript,
        shortcutId: 'script.find_replace',
        execute: () => {
          handleSelectWorkspace('script');
          handleFocusPanel('script');
          window.setTimeout(() => {
            window.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }),
            );
          }, 60);
        },
      },
      {
        id: 'script.import_txt',
        label: tr('Importar guion TXT/SRT', 'Import TXT/SRT script'),
        category: catScript,
        execute: () => {
          handleSelectWorkspace('script');
          handleFocusPanel('script');
          showToast(
            tr(
              'Pulsa «Importar» en Generar voz para cargar TXT / SRT.',
              'Click "Import" in Generate Voice to load TXT / SRT.',
            ),
            'ok',
          );
        },
      },
      {
        id: 'script.generate_active',
        label: tr('Generar bloque activo', 'Generate active block'),
        category: catScript,
        shortcutId: 'script.generate_active',
        disabled: !activeSegment,
        execute: () => activeSegment && void synthesizeSegment(activeSegment),
      },
      {
        id: 'script.batch_missing',
        label: tr('Generar lote: bloques sin audio', 'Batch generate: missing audio'),
        category: catScript,
        execute: () =>
          void handleStartBatchGeneration('missing_audio', new Set()),
      },
      {
        id: 'script.batch_all',
        label: tr('Generar lote: todo el guion', 'Batch generate: full script'),
        category: catScript,
        execute: () => void handleStartBatchGeneration('all', new Set()),
      },
      {
        id: 'script.pronunciation',
        label: tr('Abrir diccionario de pronunciación', 'Open pronunciation dictionary'),
        category: catScript,
        execute: () => setIsPronunciationModalOpen(true),
      },

      // Library & Presets
      {
        id: 'lib.import_audio',
        label: t('common.importAudioLocal'),
        category: catLibrary,
        keywords: ['wav', 'mp3', 'ogg', 'flac'],
        execute: () => importAudioInputRef.current?.click(),
      },
      {
        id: 'lib.comparator',
        label: tr('Abrir comparador multivoz', 'Open multi-voice comparator'),
        category: catLibrary,
        execute: () => setIsComparisonOpen(true),
      },
      {
        id: 'presets.new',
        label: tr('Nuevo preajuste desde estado actual', 'New preset from current state'),
        category: catLibrary,
        execute: () => handleSaveCustomPreset(),
      },
      ...processingPresets.map((pp) => ({
        id: `preset.apply.${pp.id}`,
        label: `${tr('Aplicar preajuste', 'Apply preset')}: ${pp.name}`,
        category: catLibrary,
        description: pp.description,
        keywords: ['preajuste', 'preset', 'dsp', ...pp.tags],
        execute: () => handleApplyProcessingPreset(pp),
      })),

      // Waveform & Multitrack
      {
        id: 'wave.split',
        label: tr('Onda: Dividir en cursor', 'Waveform: Split at playhead'),
        category: catEdit,
        shortcutId: 'waveform.split',
        disabled: !activeEditDocument,
        execute: () => {
          if (!activeEditDocument) return;
          const next = splitDocumentAtTime(
            activeEditDocument,
            getLivePlayheadSec(),
          );
          if (next !== activeEditDocument) {
            handleCommitWaveformEdit(next, tr('Dividir en cursor', 'Split at playhead'));
          }
        },
      },
      {
        id: 'wave.trim',
        label: tr('Onda: Recortar a selección', 'Waveform: Trim to selection'),
        category: catEdit,
        shortcutId: 'waveform.trim',
        disabled: !activeEditDocument || !activeSelectionRange,
        execute: () => {
          if (!activeEditDocument || !activeSelectionRange) return;
          const next = trimDocumentToRange(
            activeEditDocument,
            activeSelectionRange.startSec,
            activeSelectionRange.endSec,
          );
          if (next !== activeEditDocument) {
            setSelectionSec(null);
            handleCommitWaveformEdit(next, tr('Recortar a selección', 'Trim to selection'));
          }
        },
      },
      {
        id: 'wave.remove_silences',
        label: tr('Onda: Eliminar silencios', 'Waveform: Remove silences'),
        category: catEdit,
        disabled: !activeEditDocument || !activeClip,
        execute: () => {
          if (!activeEditDocument || !activeClip) return;
          const asset = audioCore.buffers.getAsset(activeClip.assetId);
          if (!asset) return;
          const res = removeSilencesFromDocument(activeEditDocument, asset, {
            thresholdDb: studioPreferences.waveformSilenceThresholdDb,
            minSilenceMs: studioPreferences.waveformMinSilenceMs,
            paddingMs: 40,
            microFadeMs: 8,
          });
          if (res.removedCount > 0) {
            handleCommitWaveformEdit(
              res.document,
              `${tr('Eliminar silencios', 'Remove silences')} (${res.removedCount})`,
            );
          } else {
            showToast(
              tr(
                'No se detectaron silencios con el umbral actual.',
                'No silences detected at the current threshold.',
              ),
              'warn',
            );
          }
        },
      },
      {
        id: 'wave.add_marker',
        label: tr('Onda: Añadir marcador', 'Waveform: Add marker'),
        category: catEdit,
        shortcutId: 'waveform.add_marker',
        disabled: !activeEditDocument,
        execute: () => {
          if (!activeEditDocument) return;
          const res = addWaveformMarker(activeEditDocument, {
            timeSec: getLivePlayheadSec(),
            kind: 'cue',
          });
          handleCommitWaveformEdit(
            res.document,
            `${tr('Marcador', 'Marker')} ${res.marker.label}`,
          );
        },
      },
      {
        id: 'wave.reset',
        label: tr('Onda: Restablecer audio original', 'Waveform: Restore original audio'),
        category: catEdit,
        disabled: !activeClip,
        execute: handleResetWaveformToOriginal,
      },
      ...(['voice', 'character', 'music', 'sfx'] as TrackType[]).map((trackType) => {
        const labelMapEs: Record<TrackType, string> = {
          voice: 'Voz',
          character: 'Personaje',
          music: 'Música',
          sfx: 'SFX',
        };
        const labelMapEn: Record<TrackType, string> = {
          voice: 'Voice',
          character: 'Character',
          music: 'Music',
          sfx: 'SFX',
        };
        const labelMapZh: Record<TrackType, string> = {
          voice: '人声',
          character: '角色',
          music: '音乐',
          sfx: '音效',
        };
        const labelMapJa: Record<TrackType, string> = {
          voice: '音声',
          character: 'キャラクター',
          music: '音楽',
          sfx: '効果音',
        };
        const labelMapKo: Record<TrackType, string> = {
          voice: '음성',
          character: '캐릭터',
          music: '음악',
          sfx: '효과음',
        };
        const labelMapRu: Record<TrackType, string> = {
          voice: 'Голос',
          character: 'Персонаж',
          music: 'Музыка',
          sfx: 'SFX',
        };
        const trLabel =
          locale === 'ru'
            ? labelMapRu[trackType]
            : locale === 'ko'
              ? labelMapKo[trackType]
              : locale === 'ja'
                ? labelMapJa[trackType]
                : locale === 'zh-CN'
                  ? labelMapZh[trackType]
                  : locale === 'en'
                    ? labelMapEn[trackType]
                    : labelMapEs[trackType];
        return {
          id: `mt.add_track.${trackType}`,
          label: tr(
            `Multipista: Añadir pista (${trLabel})`,
            `Multitrack: Add track (${trLabel})`,
            `多轨：添加轨道（${trLabel}）`,
            `マルチトラック: トラックを追加（${trLabel}）`,
            `멀티트랙: 트랙 추가 (${trLabel})`,
            `Мультитрек: добавить дорожку (${trLabel})`,
          ),
          category: catEdit,
          execute: () => {
            const { project: next } = createTrack(
              multitrackProjectRef.current,
              trackType,
            );
            handleChangeMultitrackProject(
              next,
              tr(
                `Añadir pista ${trLabel}`,
                `Add ${trLabel} track`,
                `添加${trLabel}轨道`,
                `${trLabel}トラックを追加`,
                `${trLabel} 트랙 추가`,
                `Добавить дорожку: ${trLabel}`,
              ),
            );
            showToast(
              tr(
                `Pista de ${trLabel} añadida.`,
                `${trLabel} track added.`,
                `已添加${trLabel}轨道。`,
                `${trLabel}トラックを追加しました。`,
                `${trLabel} 트랙이 추가되었습니다.`,
                `Дорожка «${trLabel}» добавлена.`,
              ),
              'ok',
            );
          },
        };
      }),
      {
        id: 'mt.import_script',
        label: tr('Multipista: Importar bloques del guion', 'Multitrack: Import script blocks'),
        category: catEdit,
        execute: () =>
          handleSendBlocksToMultitrack(segmentsRef.current.map((b) => b.id)),
      },
      {
        id: 'mt.toggle_ducking',
        label: tr(
          'Multipista: Reducir música mientras se habla',
          'Multitrack: Lower music while speaking',
        ),
        category: catEdit,
        keywords: ['ducking', 'vad', 'musica', 'music', 'voz', 'voice'],
        execute: () => {
          const nextEnabled = !multitrackProjectRef.current.ducking.enabled;
          handleChangeMultitrackProject(
            updateDuckingConfig(multitrackProjectRef.current, {
              enabled: nextEnabled,
            }),
            nextEnabled
              ? tr('Activar reducción automática de música', 'Enable auto-ducking')
              : tr('Desactivar reducción automática de música', 'Disable auto-ducking'),
          );
          showToast(
            nextEnabled
              ? tr(
                  'La música bajará automáticamente mientras se habla.',
                  'Music will automatically lower while speaking.',
                )
              : tr(
                  'Reducción automática de música desactivada.',
                  'Auto-ducking disabled.',
                ),
            'ok',
          );
        },
      },
      {
        id: 'mixer.toggle_drawer',
        label: editMixerOpen ? t('edit.hideMixer') : t('edit.mixer'),
        category: catEdit,
        shortcutId: 'workspace.mixer',
        keywords: ['mezclador', 'mixer', 'lufs', 'console'],
        execute: () => {
          setPrimaryTab('edit');
          setEditMixerOpen((v) => !v);
        },
      },
      {
        id: 'mixer.analyze_bs1770',
        label: tr('Mezclador: Analizar sonoridad BS.1770', 'Mixer: Analyze BS.1770 loudness'),
        category: catEdit,
        execute: () => {
          handleSelectWorkspace('mixer');
          void audioCore.multitrack
            .analyzeProjectLoudness(
              multitrackProjectRef.current,
              activeMasteringConfig.sampleRate,
            )
            .then((res) => {
              const lufs = res.before.integratedLufs;
              showToast(
                lufs !== null
                  ? `${lufs.toFixed(1)} LUFS · ${res.suggestedGainDb >= 0 ? '+' : ''}${res.suggestedGainDb.toFixed(1)} dB.`
                  : tr('Señal por debajo de −70 LKFS.', 'Signal below −70 LKFS.'),
                'ok',
              );
            })
            .catch((err) => {
              showToast(
                err instanceof Error
                  ? err.message
                  : tr('Error al analizar sonoridad.', 'Loudness analysis failed.'),
                'err',
              );
            });
        },
      },

      // Project & System
      {
        id: 'proj.save',
        label: tr('Guardar proyecto', 'Save project'),
        category: catSystem,
        shortcutId: 'general.save_project',
        execute: () => void handleSaveProject(),
      },
      {
        id: 'proj.new',
        label: t('menu.file.new'),
        category: catSystem,
        execute: handleNewProject,
      },
      {
        id: 'proj.duplicate',
        label: t('menu.file.duplicate'),
        category: catSystem,
        execute: () => void handleDuplicateProjectById(),
      },
      {
        id: 'proj.export_zip',
        label: t('lib.projects.exportZip'),
        category: catSystem,
        execute: () => void handleExportPortableProjectById(),
      },
      {
        id: 'sys.undo',
        label: t('common.undo'),
        category: catSystem,
        shortcutId: 'general.undo',
        disabled: !historySnapshot.canUndo,
        execute: handleUndo,
      },
      {
        id: 'sys.redo',
        label: t('common.redo'),
        category: catSystem,
        shortcutId: 'general.redo',
        disabled: !historySnapshot.canRedo,
        execute: handleRedo,
      },
      {
        id: 'sys.history',
        label: t('menu.edit.history'),
        category: catSystem,
        shortcutId: 'general.open_history',
        execute: () => setShowHistoryDrawer((v) => !v),
      },
      {
        id: 'view.reset_layout',
        label: tr('Restablecer distribución actual', 'Reset current layout'),
        category: catSystem,
        execute: handleResetCurrentWorkspace,
      },
      {
        id: 'sys.prefs_engines',
        label: tr('Abrir Preferencias / Motores TTS', 'Open Preferences / TTS Engines'),
        category: catSystem,
        shortcutId: 'general.open_preferences',
        execute: () => openPreferencesModal('engines'),
      },
      {
        id: 'sys.prefs_shortcuts',
        label: t('menu.help.shortcuts'),
        category: catSystem,
        execute: () => openPreferencesModal('shortcuts'),
      },
      {
        id: 'sys.prefs_diagnostics',
        label: t('menu.help.diagnostics'),
        category: catSystem,
        keywords: ['memory', 'memoria', 'pcm', 'audioworklet', 'audiocontext', 'opfs'],
        execute: () => openPreferencesModal('diagnostics'),
      },
      {
        id: 'sys.prefs_appearance',
        label: `${t('pref.tab.appearance.label')} / ${t('pref.appearance.languageLabel')}`,
        category: catSystem,
        keywords: ['idioma', 'language', 'appearance', 'apariencia', 'font'],
        execute: () => openPreferencesModal('appearance'),
      },
    ];
  }, [
    activeAbSlot,
    activeClip,
    activeEditDocument,
    activeMasteringConfig.sampleRate,
    activeSegment,
    activeSelectionRange,
    audioCore,
    dspBypass,
    getLivePlayheadSec,
    handleAddSegment,
    handleApplyProcessingPreset,
    handleChangeMultitrackProject,
    handleCommitWaveformEdit,
    handleCopyAbSlot,
    handleDuplicateProjectById,
    handleExportPortableProjectById,
    handleFocusPanel,
    handleNewProject,
    handlePreviewFragment,
    handlePruneUnusedAudioMemory,
    handleRedo,
    handleResetCurrentWorkspace,
    handleResetWaveformToOriginal,
    handleSaveCustomPreset,
    handleSaveProject,
    handleSelectAbSlot,
    handleSelectWorkspace,
    handleSendBlocksToMultitrack,
    handleSplitBlocks,
    handleStartBatchGeneration,
    handleToggleDspBypass,
    handleToggleMasterMute,
    handleTogglePlay,
    handleUndo,
    historySnapshot.canRedo,
    historySnapshot.canUndo,
    editMixerOpen,
    isPlayingMultitrack,
    isPlayingVoice,
    locale,
    loopEnabled,
    masterMuted,
    openPreferencesModal,
    processingPresets,
    setLocale,
    showToast,
    stopPlayback,
    studioPreferences.waveformMinSilenceMs,
    studioPreferences.waveformSilenceThresholdDb,
    synthesizeSegment,
    t,
    tr,
  ]);

  return (
    <div
      data-reduce-motion={studioPreferences.reduceAnimations ? 'true' : undefined}
      className="fixed inset-0 overflow-hidden touch-none flex flex-col select-none"
      style={{
        backgroundColor: THEME.bgDeep,
        color: THEME.textPrimary,
        fontFamily: THEME.fontSans,
      }}
      onClick={() => {
        if (openTopMenu) setOpenTopMenu(null);
        if (headerMenu) setHeaderMenu(null);
      }}
    >
      {/* Hidden file input for importing .txt / .srt script files from global Archivo menu */}
      <input
        ref={importScriptFileInputRef}
        type="file"
        accept=".txt,.srt,text/plain"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleImportScriptFileGlobal(file);
          }
          e.target.value = '';
        }}
      />

      {/* Hidden file input for importing portable .vfproj.zip or legacy/v2 .json projects */}
      <input
        ref={importJsonInputRef}
        type="file"
        accept=".zip,.vfproj.zip,.json,application/zip,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleImportPortableProjectFile(file, true);
          }
          e.target.value = '';
        }}
      />

      {/* Hidden multi-file input for importing local audio (WAV, MP3, OGG, FLAC, M4A, WebM, AAC, Opus) */}
      <input
        ref={importAudioInputRef}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm,.aac,.opus"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            if (
              developmentAudioProvider.getEngineState() !== 'available' &&
              activeSegment
            ) {
              void handleAttachAudioFileToBlock(
                activeSegment.id,
                e.target.files[0],
              );
            } else {
              void handleImportAudioFiles(e.target.files, {
                assignFirstToActive: true,
              });
            }
          }
          e.target.value = '';
        }}
      />

      {/* Brief loading curtain until emblem asset resolves */}
      {!assetsReady && (
        <div
          className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-2.5"
          style={{ backgroundColor: THEME.bgDeep, color: THEME.textPrimary }}
        >
          <Activity
            size={22}
            style={{ color: THEME.accentLight }}
          />
          <div className="text-[11px] font-mono tracking-wide">
            {t('common.loading')}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SINGLE UNIFIED SLIM GLOBAL HEADER (Zero Competing Navigation Bars!)  */}
      {/* Left: Logo + Unsaved Dot + Discreet Archivo/Edición/Vista/Ayuda      */}
      {/* Center: 4 Primary Workspaces (single row >=1024px, crisp wrap below) */}
      {/* Right: Tiny Understandable Engine Dot/Label + Preferencias Gear      */}
      {/* ==================================================================== */}
      {(() => {
        const engineIndicator = (() => {
          if (busyProviderInfo?.detail.status === 'initializing') {
            return {
              label: t('engine.connecting'),
              dotColor: 'var(--vf-warning)',
              pulse: true,
              tooltip: t('engine.tooltip.connecting'),
            };
          }
          if (busyProviderInfo?.detail.isSynthesizing) {
            return {
              label: t('engine.generating'),
              dotColor: 'var(--vf-accent)',
              pulse: true,
              tooltip: t('engine.tooltip.generating'),
            };
          }
          if (!focusProvider || focusEngineState === 'not_installed') {
            return {
              label: t('engine.noEngine'),
              dotColor: '#818690',
              pulse: false,
              tooltip: t('engine.tooltip.noEngine'),
            };
          }
          if (focusEngineState === 'disconnected') {
            return {
              label: t('engine.disconnected'),
              dotColor: 'var(--vf-warning)',
              pulse: false,
              tooltip: t('engine.tooltip.disconnected'),
            };
          }
          if (focusProvider.capabilities.isTestEnvironment) {
            return {
              label: t('engine.testingOnly'),
              dotColor: 'var(--vf-imported-light)',
              pulse: false,
              tooltip: t('engine.tooltip.testingOnly'),
            };
          }
          return {
            label: t('engine.ready'),
            dotColor: 'var(--vf-accent)',
            pulse: false,
            tooltip: t('engine.tooltip.ready'),
          };
        })();

        const switchPrimaryTab = (tabId: PrimaryTabId) => {
          setPrimaryTab(tabId);
          setShowEditExportPopover(false);
          setIsExportDrawerOpen(false);
          setDockState((prev) => ({
            ...prev,
            activeWorkspace:
              tabId === 'generate'
                ? 'script'
                : tabId === 'design'
                  ? 'designer'
                  : tabId === 'edit'
                    ? 'waveform'
                    : 'library',
          }));
          setWorkspaceMode(
            tabId === 'generate'
              ? 'studio'
              : tabId === 'design'
                ? 'designer'
                : tabId === 'edit'
                  ? editSubTab === 'waveform'
                    ? 'waveform'
                    : 'multitrack'
                  : librarySubTab === 'presets'
                    ? 'presets'
                    : 'library',
          );
          gameAudio.playCrispClick();
        };

        const buildHeaderMenuItems = (
          id: HeaderMenuId,
        ): StudioContextMenuItem[] => {
          switch (id) {
            case 'archivo':
              return [
                {
                  id: 'new',
                  label: t('menu.file.new'),
                  onSelect: handleNewProject,
                },
                {
                  id: 'open',
                  label: t('menu.file.open'),
                  onSelect: () => {
                    setPrimaryTab('library');
                    setLibrarySubTab('projects');
                    setWorkspaceMode('library');
                    gameAudio.playCrispClick();
                  },
                },
                {
                  id: 'save',
                  label: t('menu.file.save'),
                  shortcut: 'Ctrl+S',
                  onSelect: () => void handleSaveProject(),
                },
                {
                  id: 'dup',
                  label: t('menu.file.duplicate'),
                  onSelect: () => void handleDuplicateProjectById(),
                },
                { id: 'sep1', separator: true },
                {
                  id: 'imp_script',
                  label: t('menu.file.importScript'),
                  onSelect: () => importScriptFileInputRef.current?.click(),
                },
                {
                  id: 'imp_audio',
                  label: t('menu.file.importAudio'),
                  onSelect: () => importAudioInputRef.current?.click(),
                },
                {
                  id: 'imp_proj',
                  label: t('menu.file.importProject'),
                  onSelect: () => importJsonInputRef.current?.click(),
                },
                { id: 'sep2', separator: true },
                {
                  id: 'exp_quick',
                  label: t('menu.file.exportQuick'),
                  disabled: !exportDiagnostics.canExportActive && !canExportMixdownWav,
                  onSelect: () => {
                    if (exportDiagnostics.canExportActive) {
                      void handleExportActiveSegment();
                    } else {
                      void handleQuickMixdownExport();
                    }
                  },
                },
                {
                  id: 'exp_adv',
                  label: t('menu.file.exportAdvanced'),
                  onSelect: () => setIsExportDrawerOpen(true),
                },
                { id: 'sep3', separator: true },
                {
                  id: 'prefs',
                  label: t('menu.file.preferences'),
                  shortcut: 'Ctrl+,',
                  onSelect: () => openPreferencesModal('engines'),
                },
              ];
            case 'edicion':
              return [
                {
                  id: 'undo',
                  label: t('menu.edit.undo'),
                  shortcut: 'Ctrl+Z',
                  disabled: !historySnapshot.canUndo,
                  onSelect: handleUndo,
                },
                {
                  id: 'redo',
                  label: t('menu.edit.redo'),
                  shortcut: 'Ctrl+Shift+Z',
                  disabled: !historySnapshot.canRedo,
                  onSelect: handleRedo,
                },
                {
                  id: 'history',
                  label: t('menu.edit.history'),
                  onSelect: () => setShowHistoryDrawer((v) => !v),
                },
                { id: 'sep1', separator: true },
                {
                  id: 'find',
                  label: t('menu.edit.findReplace'),
                  shortcut: 'Ctrl+F',
                  onSelect: () => {
                    setPrimaryTab('generate');
                    setScriptBlockModeOpen(true);
                    window.setTimeout(() => {
                      window.dispatchEvent(
                        new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }),
                      );
                    }, 80);
                  },
                },
                {
                  id: 'palette',
                  label: t('menu.edit.commandPalette'),
                  shortcut: 'Ctrl+K',
                  onSelect: () => setIsCommandPaletteOpen(true),
                },
              ];
            case 'vista':
              return [
                {
                  id: 'ws_gen',
                  label: t('header.tab.generate'),
                  shortcut: 'Alt+1',
                  checked: primaryTab === 'generate',
                  onSelect: () => switchPrimaryTab('generate'),
                },
                {
                  id: 'ws_des',
                  label: t('header.tab.design'),
                  shortcut: 'Alt+2',
                  checked: primaryTab === 'design',
                  onSelect: () => switchPrimaryTab('design'),
                },
                {
                  id: 'ws_edit',
                  label: t('header.tab.edit'),
                  shortcut: 'Alt+3',
                  checked: primaryTab === 'edit',
                  onSelect: () => switchPrimaryTab('edit'),
                },
                {
                  id: 'ws_lib',
                  label: t('header.tab.library'),
                  shortcut: 'Alt+4',
                  checked: primaryTab === 'library',
                  onSelect: () => switchPrimaryTab('library'),
                },
                { id: 'sep1', separator: true },
                {
                  id: 'toggle_mixer',
                  label: t('menu.view.toggleMixer'),
                  checked: primaryTab === 'edit' && editMixerOpen,
                  onSelect: () => {
                    if (primaryTab !== 'edit') {
                      setPrimaryTab('edit');
                      setEditMixerOpen(true);
                    } else {
                      setEditMixerOpen((v) => !v);
                    }
                    gameAudio.playCrispClick();
                  },
                },
                {
                  id: 'toggle_blocks',
                  label: t('menu.view.blockMode'),
                  checked: primaryTab === 'generate' && scriptBlockModeOpen,
                  onSelect: () => {
                    if (primaryTab !== 'generate') {
                      setPrimaryTab('generate');
                      setScriptBlockModeOpen(true);
                    } else {
                      setScriptBlockModeOpen((v) => !v);
                    }
                    gameAudio.playCrispClick();
                  },
                },
                { id: 'sep_lang', separator: true },
                ...SUPPORTED_LOCALES.map((locOpt) => ({
                  id: `lang_${locOpt.id}`,
                  label: t(locOpt.menuLabelKey),
                  checked: locale === locOpt.id,
                  onSelect: () => {
                    setLocale(locOpt.id);
                    gameAudio.playCrispClick();
                    showToast(t(locOpt.switchedKey), 'ok');
                  },
                })),
              ];
            case 'ayuda':
              return [
                {
                  id: 'shortcuts',
                  label: t('menu.help.shortcuts'),
                  onSelect: () => openPreferencesModal('shortcuts'),
                },
                {
                  id: 'diagnostics',
                  label: t('menu.help.diagnostics'),
                  onSelect: () => openPreferencesModal('diagnostics'),
                },
                {
                  id: 'github',
                  label: t('menu.help.github'),
                  icon: <IconGitHub size={13} />,
                  onSelect: () => {
                    window.open(
                      'https://github.com/Tolgrim-arch/Timbre-TTS',
                      '_blank',
                      'noopener,noreferrer',
                    );
                  },
                },
                { id: 'sep1', separator: true },
                {
                  id: 'about',
                  label: t('menu.help.about'),
                  onSelect: () => {
                    setIsAboutOpen(true);
                    gameAudio.playCrispClick();
                  },
                },
              ];
          }
        };

        const MENU_TRIGGERS: { id: HeaderMenuId; label: string }[] = [
          { id: 'archivo', label: t('header.menu.file') },
          { id: 'edicion', label: t('header.menu.edit') },
          { id: 'vista', label: t('header.menu.view') },
          { id: 'ayuda', label: t('header.menu.help') },
        ];

        const PRIMARY_TABS: { id: PrimaryTabId; label: string; shortcut: string }[] = [
          { id: 'generate', label: t('header.tab.generate'), shortcut: 'Alt+1' },
          { id: 'design', label: t('header.tab.design'), shortcut: 'Alt+2' },
          { id: 'edit', label: t('header.tab.edit'), shortcut: 'Alt+3' },
          { id: 'library', label: t('header.tab.library'), shortcut: 'Alt+4' },
        ];

        return (
          <header
            className="w-full max-w-full overflow-x-hidden flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2.5 sm:px-4 min-h-[48px] py-0 border-b shrink-0 z-30"
            style={{
              backgroundColor: 'var(--vf-bg-secondary)',
              borderColor: 'var(--vf-border-subtle)',
            }}
          >
            {/* LEFT: Brand Mark + Wordmark + Unsaved Dot + Discreet Text Menus */}
            <div className="order-1 flex flex-wrap lg:flex-nowrap items-center gap-x-1 gap-y-0.5 min-w-0">
              <div className="flex items-center gap-2 shrink-0 pr-1.5 py-2">
                <StudioTooltip content={t('header.brandTooltip')} side="bottom">
                  <div className="flex items-center gap-2 shrink-0">
                    {!emblemBroken && (loadedEmblem || emblemImgUrl) ? (
                      <img
                        src={emblemImgUrl}
                        alt=""
                        onError={() => setEmblemBroken(true)}
                        className="w-[18px] h-[18px] object-contain block opacity-90 shrink-0"
                      />
                    ) : (
                      <EmblemFallbackSvg />
                    )}
                    <span className="inline-flex items-baseline gap-1 leading-none whitespace-nowrap">
                      <span
                        className="text-[15px] font-bold tracking-tight"
                        style={{ color: 'var(--vf-text-primary)' }}
                      >
                        timbre<span style={{ color: 'var(--vf-accent)' }}>.</span>
                      </span>
                      <span
                        className="max-[420px]:hidden text-[11px] font-medium uppercase tracking-[0.12em]"
                        style={{ color: 'var(--vf-text-secondary)' }}
                      >
                        {t('brand.suffix')}
                      </span>
                    </span>
                  </div>
                </StudioTooltip>
                {isProjectDirty && (
                  <StudioTooltip
                    content={t('header.unsavedTooltip', { name: projectName })}
                    side="bottom"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setPrimaryTab('library');
                        setLibrarySubTab('projects');
                        gameAudio.playCrispClick();
                      }}
                      aria-label={t('header.unsavedAria')}
                      className="w-2 h-2 rounded-full shrink-0 transition-transform hover:scale-125 cursor-pointer"
                      style={{ backgroundColor: 'var(--vf-warning)' }}
                    />
                  </StudioTooltip>
                )}
              </div>

              <span
                aria-hidden="true"
                className="hidden sm:inline-block w-px h-3.5 mx-1 shrink-0"
                style={{ backgroundColor: 'var(--vf-border-subtle)' }}
              />

              <nav
                aria-label={t('header.menusAria')}
                className="flex flex-wrap items-center gap-0.5 min-w-0"
              >
                {MENU_TRIGGERS.map((menu) => {
                  const isOpen = headerMenu?.id === menu.id;
                  return (
                    <button
                      key={menu.id}
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={isOpen}
                      onClick={(e) => {
                        e.stopPropagation();
                        gameAudio.playCrispClick();
                        if (isOpen) {
                          setHeaderMenu(null);
                        } else {
                          headerMenuTriggerRef.current = e.currentTarget;
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHeaderMenu({
                            id: menu.id,
                            x: rect.left,
                            y: rect.bottom + 2,
                          });
                        }
                      }}
                      onPointerEnter={(e) => {
                        if (headerMenu && headerMenu.id !== menu.id) {
                          headerMenuTriggerRef.current = e.currentTarget;
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHeaderMenu({
                            id: menu.id,
                            x: rect.left,
                            y: rect.bottom + 2,
                          });
                        }
                      }}
                      className="px-2 h-7 rounded-[5px] text-[12px] font-normal whitespace-nowrap transition-colors hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
                      style={{
                        backgroundColor: isOpen ? 'var(--vf-bg-elevated)' : 'transparent',
                        color: isOpen ? 'var(--vf-text-primary)' : 'var(--vf-text-secondary)',
                      }}
                    >
                      {menu.label}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* CENTER: Exactly 4 Primary Workspace Tabs (Single row >=1024px, crisp line below on <=1024px) */}
            <nav
              aria-label={t('header.workspacesAria')}
              className="order-3 lg:order-2 w-full lg:w-auto flex flex-wrap lg:flex-nowrap items-center justify-center gap-x-1 sm:gap-x-2 min-w-0 border-t lg:border-t-0"
              style={{ borderColor: 'var(--vf-border-subtle)' }}
            >
              {PRIMARY_TABS.map((tab) => {
                const active = primaryTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    title={`${tab.label} (${tab.shortcut})`}
                    onClick={() => switchPrimaryTab(tab.id)}
                    className="relative px-2.5 sm:px-3.5 h-[38px] lg:h-[48px] text-[12.5px] sm:text-[13px] font-medium whitespace-nowrap shrink-0 flex items-center justify-center transition-colors hover:text-[var(--vf-text-primary)] cursor-pointer"
                    style={{
                      color: active
                        ? 'var(--vf-text-primary)'
                        : 'var(--vf-text-secondary)',
                    }}
                  >
                    <span>{tab.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-2 right-2 h-[2px] rounded-sm"
                        style={{ backgroundColor: 'var(--vf-accent)' }}
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* RIGHT: Tiny Understandable Engine Status Indicator + GitHub Link + Preferencias Gear */}
            <div className="order-2 lg:order-3 flex flex-wrap lg:flex-nowrap items-center gap-1 min-w-0 shrink-0 py-1.5">
              <StudioTooltip content={engineIndicator.tooltip} side="bottom">
                <button
                  type="button"
                  onClick={() => openPreferencesModal('engines')}
                  aria-label={t('header.engineAria', { label: engineIndicator.label })}
                  className="h-7 px-2 rounded-full flex items-center gap-1.5 text-[11.5px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
                  style={{ color: 'var(--vf-text-secondary)' }}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      engineIndicator.pulse ? 'animate-pulse' : ''
                    }`}
                    style={{ backgroundColor: engineIndicator.dotColor }}
                  />
                  <span className="max-[400px]:hidden">{engineIndicator.label}</span>
                </button>
              </StudioTooltip>

              <StudioTooltip content={t('header.githubAria')} side="bottom">
                <a
                  href="https://github.com/Tolgrim-arch/Timbre-TTS"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('header.githubAria')}
                  className="w-8 h-8 rounded-[6px] flex items-center justify-center transition-colors text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] shrink-0"
                >
                  <IconGitHub size={16} />
                </a>
              </StudioTooltip>

              <StudioTooltip content={t('header.preferencesTooltip')} shortcut="Ctrl+," side="bottom">
                <button
                  type="button"
                  onClick={() => openPreferencesModal('engines')}
                  aria-label={t('header.preferencesAria')}
                  className="w-8 h-8 rounded-[6px] flex items-center justify-center transition-colors text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
                >
                  <Settings size={17} />
                </button>
              </StudioTooltip>
            </div>

            {/* Dropdown Portal for Archivo / Edición / Vista / Ayuda */}
            {headerMenu && (
            <StudioContextMenu
              open
              x={headerMenu.x}
              y={headerMenu.y}
              items={buildHeaderMenuItems(headerMenu.id)}
              ariaLabel={
                headerMenu.id === 'archivo'
                  ? t('header.menu.file')
                  : headerMenu.id === 'edicion'
                    ? t('header.menu.edit')
                    : headerMenu.id === 'vista'
                      ? t('header.menu.view')
                      : t('header.menu.help')
              }
              onClose={() => setHeaderMenu(null)}
            />
            )}
          </header>
        );
      })()}

      {/* NON-BLOCKING SESSION RECOVERY BANNER (IndexedDB Autosave Recovery) */}
      {pendingRecoverySnapshot && (
        <SessionRecoveryBanner
          snapshot={pendingRecoverySnapshot}
          isRestoring={isRestoringSession}
          onRestore={() => void handleRestoreRecoverySnapshot()}
          onDiscard={() => void handleDiscardRecoverySnapshot()}
        />
      )}

      {/* NON-BLOCKING NOTICE FOR REFERENCED UNAVAILABLE TTS PROVIDERS (100% Openable Without Models) */}
      {missingProviderNotice && (
        <div
          role="status"
          className="w-full px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px] shrink-0 z-20"
          style={{
            backgroundColor: '#191D22',
            color: '#A7B0BA',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Info size={14} className="shrink-0" style={{ color: THEME.warningAmber }} />
            <span className="truncate sm:whitespace-normal">
              {missingProviderNotice}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={openProvidersModal}
              className="px-2.5 py-1 rounded-[4px] text-[12px] font-medium text-[#ECEFF3] hover:bg-[#222730] cursor-pointer"
            >
              {t('common.openPreferences')}
            </button>
            <button
              type="button"
              onClick={() => setMissingProviderNotice(null)}
              aria-label={t('notice.hideAria')}
              className="p-1 rounded-[4px] text-[#8A93A0] hover:text-[#ECEFF3] hover:bg-[#222730] cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MAIN CALM WORKSPACE (PROGRESSIVE DISCLOSURE — 1 FOCUS AT A TIME)     */}
      {/* ==================================================================== */}
      <main className="flex-1 min-h-0 w-full flex flex-col overflow-hidden relative">
        {/* Non-intrusive Stacking Toasts strictly above Bottom Player Bar */}
        <ToastStack toasts={toasts} onDismiss={dismissToast} />

        {/* Command History Popover (100 ops, zero PCM copy) */}
        {showHistoryDrawer && (
          <CommandHistoryPopover
            snapshot={historySnapshot}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onJumpTo={handleJumpToHistoryStep}
            onClose={() => setShowHistoryDrawer(false)}
          />
        )}

        {/* ================================================================ */}
        {/* WORKSPACE 1 (DEFAULT): GENERAR VOZ                               */}
        {/* ================================================================ */}
        {primaryTab === 'generate' && (
          <div key="ws-generate" className="vf-enter-workspace flex-1 min-h-0 w-full flex flex-col overflow-hidden">
            <GenerateVoiceView
              activeBlock={activeSegment}
              blockCount={segments.length}
              estimatedDurationSec={activeEstimatedDurationSec}
              activeVoice={activeVoice}
              activeVoiceStableId={activeVoiceStableId}
              voiceResources={librarySnapshot.voices}
              presets={presets}
              activePreset={activePreset}
              activeDsp={activeDsp}
              providers={providers}
              activeProvider={focusProvider}
              focusEngineState={focusEngineState}
              activeClipAudioState={activeClipAudioState}
              activeClipAudioError={activeClipAudioError}
              isActiveLiveSpeechOnly={isActiveLiveSpeechOnly}
              isGenerating={Boolean(busyProviderInfo) || isBatchGenerating}
              generationProgressLabel={
                busyProviderInfo?.detail.isSynthesizing
                  ? providerStatusBadge.shortLabel
                  : busyProviderInfo?.detail.status === 'initializing'
                    ? providerStatusBadge.shortLabel
                    : null
              }
              isPreviewingSample={Boolean(
                previewingVoiceId &&
                  activeVoiceStableId &&
                  previewingVoiceId === activeVoiceStableId,
              )}
              playingVoiceStableId={previewingVoiceId}
              dspBypass={dspBypass}
              activeAbSlot={activeAbSlot}
              onUpdateActiveText={(nextText) => {
                if (!activeSegment) return;
                handleUpdateSegment(activeSegment.id, { text: nextText });
              }}
              onReplaceAllBlocks={handleReplaceAllBlocks}
              onImportAudioFile={() => importAudioInputRef.current?.click()}
              onDropAudioFile={(file) => {
                if (
                  developmentAudioProvider.getEngineState() !== 'available' &&
                  activeSegment
                ) {
                  void handleAttachAudioFileToBlock(activeSegment.id, file);
                } else {
                  void handleImportAudioFiles([file], {
                    assignFirstToActive: true,
                  });
                }
              }}
              onGenerateVoice={() => {
                if (!activeSegment) return;
                if (isActiveLiveSpeechOnly) {
                  void playActiveSegment(activeSegment, 0);
                } else {
                  void synthesizeSegment(activeSegment);
                }
              }}
              onCancelGeneration={() =>
                handleCancelProvider(busyProviderInfo?.provider.id)
              }
              onSelectVoiceResource={handleSelectVoiceResource}
              onPlayVoiceSample={(res) => {
                if (res) {
                  void handlePlayVoiceResourceSample(res);
                }
              }}
              onToggleFavorite={(voiceId) => {
                voiceLibraryStore.toggleFavorite(voiceId);
                gameAudio.playCrispClick();
              }}
              onSelectPreset={handleApplyPreset}
              onDspChange={handleDspChange}
              onSelectActiveProvider={(providerId) => {
                ttsRegistry.setActiveProvider(providerId);
                const p = ttsRegistry.getProvider(providerId);
                if (p) showToast(tr(`Motor activo: ${p.name}`, `Active engine: ${p.name}`), 'ok');
              }}
              onToggleDspBypass={handleToggleDspBypass}
              onSelectAbSlot={handleSelectAbSlot}
              onOpenPronunciationModal={() => {
                setIsPronunciationModalOpen(true);
              }}
              onRequestBulkActions={() => {
                setBulkFocusTrigger((n) => n + 1);
              }}
              onOpenLibrary={() => {
                setPrimaryTab('library');
                setLibrarySubTab('voices');
              }}
              onOpenDesigner={() => setPrimaryTab('design')}
              onOpenEnginePreferences={() => openPreferencesModal('engines')}
              onOpenProjects={() => {
                setPrimaryTab('library');
                setLibrarySubTab('projects');
              }}
              onNotify={showToast}
              scriptBlockModeOpen={scriptBlockModeOpen}
              onToggleScriptBlockMode={setScriptBlockModeOpen}
              advancedScriptEditor={renderScriptEditorInstance()}
            />

            <CompactAudioPlayerBar
              clip={activeClip}
              durationSec={activeEstimatedDurationSec}
              isPlaying={isPlayingVoice}
              isLiveSpeechOnly={isActiveLiveSpeechOnly}
              onImportAudio={() => importAudioInputRef.current?.click()}
              emptyHint={t('player.emptyHint')}
              masterVolume={masterVolume}
              masterMuted={masterMuted}
              canExportActiveWav={exportDiagnostics.canExportActive}
              canExportMixdownWav={canExportMixdownWav}
              mixdownLabel={quickMixdownLabel}
              isExportingWav={isExportingWav}
              playheadSecRef={playheadSecRef}
              getLivePlayheadSec={getLivePlayheadSec}
              onTogglePlay={handleTogglePlay}
              onSeek={handleSeek}
              onVolumeChange={handleMasterVolumeChange}
              onToggleMute={handleToggleMasterMute}
              onExportActiveWav={() => void handleExportActiveSegment()}
              onExportMixdownWav={() => void handleQuickMixdownExport()}
              onOpenAdvancedExport={() => setIsExportDrawerOpen(true)}
            />
          </div>
        )}

        {/* ================================================================ */}
        {/* WORKSPACE 2: DISEÑAR VOZ                                         */}
        {/* ================================================================ */}
        {primaryTab === 'design' && (
          <div key="ws-design" className="vf-enter-workspace flex-1 min-h-0 w-full flex flex-col overflow-hidden">
            {renderDesignerWorkspaceView(false, true)}

            <CompactAudioPlayerBar
              clip={activeClip}
              durationSec={activeEstimatedDurationSec}
              isPlaying={
                designerMultitrackTrack || designerMultitrackMaster
                  ? isPlayingMultitrack
                  : isPlayingVoice
              }
              isLiveSpeechOnly={isActiveLiveSpeechOnly}
              loopEnabled={
                designerMultitrackTrack || designerMultitrackMaster
                  ? multitrackLoopEnabled
                  : loopEnabled
              }
              onToggleLoop={() => {
                if (designerMultitrackTrack || designerMultitrackMaster) {
                  setMultitrackLoopEnabled((v) => !v);
                } else {
                  setLoopEnabled((prev) => {
                    const next = !prev;
                    audioCore.transport.setLoop(next);
                    return next;
                  });
                }
              }}
              onImportAudio={() => importAudioInputRef.current?.click()}
              emptyHint={t('player.designEmptyHint')}
              masterVolume={masterVolume}
              masterMuted={masterMuted}
              canExportActiveWav={exportDiagnostics.canExportActive}
              canExportMixdownWav={canExportMixdownWav}
              mixdownLabel={quickMixdownLabel}
              isExportingWav={isExportingWav}
              playheadSecRef={playheadSecRef}
              getLivePlayheadSec={getLivePlayheadSec}
              onTogglePlay={handleDesignerTogglePlay}
              onSeek={handleSeek}
              onVolumeChange={handleMasterVolumeChange}
              onToggleMute={handleToggleMasterMute}
              onExportActiveWav={() => void handleExportActiveSegment()}
              onExportMixdownWav={() => void handleQuickMixdownExport()}
              onOpenAdvancedExport={() => setIsExportDrawerOpen(true)}
            />
          </div>
        )}

        {/* ================================================================ */}
        {/* WORKSPACE 3: EDITAR AUDIO (5-Zone Focused Audio Workstation)     */}
        {/* ================================================================ */}
        {primaryTab === 'edit' && (() => {
          const activeEditMode: 'waveform' | 'multitrack' =
            editSubTab === 'waveform' ? 'waveform' : 'multitrack';
          const selectedMtClip = editMtSelection.clipId
            ? multitrackProject.clips.find((c) => c.id === editMtSelection.clipId) ?? null
            : null;
          const selectedMtTrack =
            multitrackProject.tracks.find(
              (t) => t.id === (selectedMtClip?.trackId ?? editMtSelection.trackId),
            ) ?? null;
          const selectedMtClipAsset = selectedMtClip
            ? audioCore.buffers.getAsset(selectedMtClip.assetId)
            : undefined;
          const activeWaveAsset = activeClip?.assetId
            ? audioCore.buffers.getAsset(activeClip.assetId)
            : undefined;
          const activeWaveHasPcm = Boolean(
            activeWaveAsset &&
              !activeWaveAsset.isDisposed() &&
              activeEditDocument &&
              activeEditDocument.regions.length > 0,
          );
          const activeWaveDocEdited = Boolean(
            activeWaveAsset &&
              activeEditDocument &&
              isDocumentEdited(activeEditDocument, activeWaveAsset.length),
          );
          const availableAudioAssets = audioCore.buffers
            .listAssets()
            .filter((a) => !a.isDisposed());

          const transportDurationSec =
            activeEditMode === 'multitrack'
              ? getProjectContentEndSec(multitrackProject)
              : activeEstimatedDurationSec;
          const transportSelectionLabel =
            activeEditMode === 'waveform' && activeSelectionRange
              ? `${t('edit.transport.selection')}: ${numberFormatter.format(activeSelectionRange.endSec - activeSelectionRange.startSec)} s`
              : null;
          const transportStatusLabel =
            activeEditMode === 'multitrack'
              ? selectedMtClip
                ? `Clip: ${selectedMtClip.name}`
                : selectedMtTrack
                  ? `${tr('Pista', 'Track')}: ${selectedMtTrack.name}`
                  : `${multitrackProject.tracks.length} ${t('common.tracks')} · ${multitrackProject.clips.length} ${t('common.clips')}`
              : activeClip
                ? `${activeSegment?.title ?? t('edit.activeAudio')}`
                : tr('Sin audio cargado', 'No audio loaded');

          return (
            <div key="ws-edit" className="vf-enter-workspace flex-1 min-h-0 w-full flex flex-col overflow-hidden">
              {/* ZONE 1: Slim Single-Row Essential Toolbar (h-10 / ~40px) */}
              <div
                className="shrink-0 h-10 px-2.5 sm:px-4 flex items-center justify-between gap-2 relative z-20 border-b overflow-x-auto touch-auto"
                style={{
                  backgroundColor: 'var(--vf-bg-secondary)',
                  borderColor: 'var(--vf-border-subtle)',
                }}
              >
                {/* Left: Clean Mode Switcher (Single audio | Multitrack) */}
                <div
                  role="tablist"
                  aria-label={tr('Modo de edición de audio', 'Audio edit mode')}
                  className="flex items-center p-0.5 rounded-[6px] shrink-0"
                  style={{ backgroundColor: 'var(--vf-bg-primary)' }}
                >
                  {(
                    [
                      { id: 'waveform', label: t('edit.singleAudio') },
                      { id: 'multitrack', label: t('edit.multitrack') },
                    ] as const
                  ).map((sub) => {
                    const active = activeEditMode === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setEditSubTab(sub.id);
                          setWorkspaceMode(sub.id);
                          setShowEditExportPopover(false);
                          gameAudio.playCrispClick();
                        }}
                        className="h-7 px-2.5 rounded-[5px] text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--vf-bg-elevated)' : 'transparent',
                          color: active ? 'var(--vf-text-primary)' : 'var(--vf-text-secondary)',
                        }}
                      >
                        {sub.label}
                      </button>
                    );
                  })}
                </div>

                {/* Center: 4–6 Essential Icon Tools + `⋯` Overflow */}
                <div className="flex items-center gap-0.5 shrink-0">
                  {activeEditMode === 'waveform' ? (
                    <>
                      <StudioTooltip content={t('edit.split')} shortcut="S">
                        <button
                          type="button"
                          disabled={!activeWaveHasPcm}
                          aria-label={t('edit.split')}
                          onClick={() => waveformEditorRef.current?.split()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconSplitCut size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioTooltip content={t('edit.trim')} shortcut="T">
                        <button
                          type="button"
                          disabled={!activeWaveHasPcm || !activeSelectionRange}
                          aria-label={t('edit.trim')}
                          onClick={() => waveformEditorRef.current?.trim()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                          style={{
                            color: activeSelectionRange
                              ? 'var(--vf-accent)'
                              : 'var(--vf-text-secondary)',
                          }}
                        >
                          <IconTrimRange size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioTooltip content={t('edit.deleteSel')} shortcut={tr('Supr', 'Del')}>
                        <button
                          type="button"
                          disabled={!activeWaveHasPcm || !activeSelectionRange}
                          aria-label={t('edit.deleteSel')}
                          onClick={() => waveformEditorRef.current?.deleteSelection()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-error)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconTrash size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioTooltip content={t('edit.addMarker')} shortcut="M">
                        <button
                          type="button"
                          disabled={!activeWaveHasPcm}
                          aria-label={t('edit.addMarker')}
                          onClick={() => waveformEditorRef.current?.addMarker()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconMarkerFlag size={15} />
                        </button>
                      </StudioTooltip>

                      <span className="w-px h-4 mx-1" style={{ backgroundColor: 'var(--vf-border-subtle)' }} />

                      <StudioTooltip content={t('edit.fitView')} shortcut="F">
                        <button
                          type="button"
                          disabled={!activeWaveHasPcm}
                          aria-label={t('edit.fitView')}
                          onClick={() => waveformEditorRef.current?.fitView()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconFitView size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioTooltip content={t('edit.zoomOut')} shortcut="-">
                        <button
                          type="button"
                          disabled={!activeWaveHasPcm}
                          aria-label={t('edit.zoomOut')}
                          onClick={() => waveformEditorRef.current?.zoomOut()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconZoomOut size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioTooltip content={t('edit.zoomIn')} shortcut="+">
                        <button
                          type="button"
                          disabled={!activeWaveHasPcm}
                          aria-label={t('edit.zoomIn')}
                          onClick={() => waveformEditorRef.current?.zoomIn()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconZoomIn size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioMoreMenu
                        ariaLabel={tr('Más herramientas de audio', 'More audio tools')}
                        items={[
                          {
                            id: 'undo',
                            label: t('common.undo'),
                            shortcut: 'Ctrl+Z',
                            disabled: !historySnapshot.canUndo,
                            onSelect: handleUndo,
                          },
                          {
                            id: 'redo',
                            label: t('common.redo'),
                            shortcut: 'Ctrl+Shift+Z',
                            disabled: !historySnapshot.canRedo,
                            onSelect: handleRedo,
                          },
                          { id: 'sep1', separator: true },
                          {
                            id: 'fades',
                            label: tr('Entradas y salidas suaves…', 'Fades in & out…'),
                            disabled: !activeWaveHasPcm,
                            onSelect: () => waveformEditorRef.current?.openPopover('fades'),
                          },
                          {
                            id: 'silences',
                            label: tr('Eliminar silencios…', 'Remove silences…'),
                            disabled: !activeWaveHasPcm,
                            onSelect: () => waveformEditorRef.current?.openPopover('silences'),
                          },
                          {
                            id: 'zoom_sel',
                            label: tr('Zoom a selección', 'Zoom to selection'),
                            shortcut: 'Z',
                            disabled: !activeSelectionRange,
                            onSelect: () => waveformEditorRef.current?.zoomToSelection(),
                          },
                          {
                            id: 'zoom_v_in',
                            label: tr('Aumentar escala vertical', 'Increase vertical scale'),
                            disabled: !activeWaveHasPcm,
                            onSelect: () => waveformEditorRef.current?.toggleZoomY(),
                          },
                          {
                            id: 'zoom_v_reset',
                            label: tr('Restablecer escala vertical', 'Reset vertical scale'),
                            disabled: !activeWaveHasPcm,
                            onSelect: () => waveformEditorRef.current?.resetZoomY(),
                          },
                          ...(activeWaveDocEdited
                            ? [
                                { id: 'sep2', separator: true as const },
                                {
                                  id: 'reset_orig',
                                  label: t('edit.resetOriginal'),
                                  onSelect: handleResetWaveformToOriginal,
                                },
                              ]
                            : []),
                          { id: 'sep3', separator: true },
                          {
                            id: 'import',
                            label: `${t('common.importAudioLocal')}…`,
                            onSelect: () => importAudioInputRef.current?.click(),
                          },
                          {
                            id: 'shortcuts',
                            label: t('menu.help.shortcuts'),
                            onSelect: () => waveformEditorRef.current?.openPopover('shortcuts'),
                          },
                        ]}
                      />
                    </>
                  ) : (
                    <>
                      <StudioMoreMenu
                        align="left"
                        label={t('edit.addTrack')}
                        ariaLabel={t('edit.addTrack')}
                        className="!h-7 !px-2 !text-[12px]"
                        items={(['voice', 'character', 'music', 'sfx'] as TrackType[]).map((trk) => ({
                          id: `add_${trk}`,
                          label: tr(
                            `Pista de ${TRACK_TYPE_META[trk].label}`,
                            `${TRACK_TYPE_META[trk].label} track`,
                          ),
                          onSelect: () => multitrackRef.current?.addTrack(trk),
                        }))}
                      />

                      <StudioTooltip content={t('common.importAudio')}>
                        <button
                          type="button"
                          aria-label={t('common.importAudio')}
                          onClick={() => multitrackRef.current?.triggerImportAudio()}
                          className="h-7 px-2 rounded-[5px] flex items-center gap-1 text-[12px] font-medium text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer whitespace-nowrap"
                        >
                          <IconPlusSimple size={14} />
                          <span className="hidden sm:inline">{t('edit.audioBtn')}</span>
                        </button>
                      </StudioTooltip>

                      <span className="w-px h-4 mx-1" style={{ backgroundColor: 'var(--vf-border-subtle)' }} />

                      <StudioTooltip content={tr('Dividir clip en el cursor', 'Split clip at playhead')} shortcut="S">
                        <button
                          type="button"
                          disabled={!selectedMtClip}
                          aria-label={tr('Dividir clip', 'Split clip')}
                          onClick={() => multitrackRef.current?.splitSelectedClip()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconSplitCut size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioTooltip content={tr('Duplicar clip seleccionado', 'Duplicate selected clip')} shortcut="D">
                        <button
                          type="button"
                          disabled={!selectedMtClip}
                          aria-label={tr('Duplicar clip', 'Duplicate clip')}
                          onClick={() => multitrackRef.current?.duplicateSelectedClip()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] disabled:opacity-30 cursor-pointer"
                        >
                          <IconDuplicateClip size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioTooltip
                        content={tr(
                          `Ajuste magnético (${editMtSnapEnabled ? `activo · ${editMtGridStepSec} s` : 'desactivado'})`,
                          `Magnetic snap (${editMtSnapEnabled ? `on · ${editMtGridStepSec} s` : 'off'})`,
                        )}
                        shortcut="N"
                      >
                        <button
                          type="button"
                          aria-label={tr('Alternar imán magnético', 'Toggle magnetic snap')}
                          aria-pressed={editMtSnapEnabled}
                          onClick={() => {
                            multitrackRef.current?.toggleSnap();
                            gameAudio.playCrispClick();
                          }}
                          className="h-7 px-1.5 rounded-[5px] flex items-center gap-1 text-[11.5px] font-medium hover:bg-[var(--vf-bg-elevated)] cursor-pointer whitespace-nowrap"
                          style={{
                            backgroundColor: editMtSnapEnabled ? 'var(--vf-accent-soft)' : 'transparent',
                            color: editMtSnapEnabled ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                          }}
                        >
                          <IconMagnetSnap size={14} />
                          <span className="hidden md:inline">{t('edit.snapLabel')}</span>
                        </button>
                      </StudioTooltip>

                      <StudioTooltip content={tr('Añadir marcador en el cursor', 'Add marker at playhead')} shortcut="M">
                        <button
                          type="button"
                          aria-label={t('edit.addMarker')}
                          onClick={() => multitrackRef.current?.addMarker()}
                          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
                        >
                          <IconMarkerFlag size={15} />
                        </button>
                      </StudioTooltip>

                      <StudioMoreMenu
                        ariaLabel={tr('Más herramientas multipista', 'More multitrack tools')}
                        items={[
                          {
                            id: 'undo',
                            label: t('common.undo'),
                            shortcut: 'Ctrl+Z',
                            disabled: !historySnapshot.canUndo,
                            onSelect: handleUndo,
                          },
                          {
                            id: 'redo',
                            label: t('common.redo'),
                            shortcut: 'Ctrl+Shift+Z',
                            disabled: !historySnapshot.canRedo,
                            onSelect: handleRedo,
                          },
                          { id: 'sep1', separator: true },
                          {
                            id: 'imp_script',
                            label: tr(
                              `Traer bloques del guion (${scriptImportableBlocks.length})`,
                              `Import script blocks (${scriptImportableBlocks.length})`,
                            ),
                            onSelect: () => multitrackRef.current?.importScriptBlocks(),
                          },
                          {
                            id: 'ducking',
                            label: `${t('edit.duckMusic')}…`,
                            checked: multitrackProject.ducking.enabled,
                            onSelect: () => multitrackRef.current?.toggleDuckingPopover(),
                          },
                          { id: 'sep2', separator: true },
                          {
                            id: 'grid_01',
                            label: `${tr('Rejilla', 'Grid')}: ${numberFormatter.format(0.1)} s`,
                            checked: editMtSnapEnabled && Math.abs(editMtGridStepSec - 0.1) < 0.01,
                            onSelect: () => multitrackRef.current?.setGridStep(0.1),
                          },
                          {
                            id: 'grid_025',
                            label: `${tr('Rejilla', 'Grid')}: ${numberFormatter.format(0.25)} s`,
                            checked: editMtSnapEnabled && Math.abs(editMtGridStepSec - 0.25) < 0.01,
                            onSelect: () => multitrackRef.current?.setGridStep(0.25),
                          },
                          {
                            id: 'grid_05',
                            label: `${tr('Rejilla', 'Grid')}: ${numberFormatter.format(0.5)} s`,
                            checked: editMtSnapEnabled && Math.abs(editMtGridStepSec - 0.5) < 0.01,
                            onSelect: () => multitrackRef.current?.setGridStep(0.5),
                          },
                          {
                            id: 'grid_1',
                            label: `${tr('Rejilla', 'Grid')}: ${numberFormatter.format(1.0)} s`,
                            checked: editMtSnapEnabled && Math.abs(editMtGridStepSec - 1) < 0.01,
                            onSelect: () => multitrackRef.current?.setGridStep(1),
                          },
                          { id: 'sep3', separator: true },
                          {
                            id: 'fit',
                            label: tr('Ajustar zoom', 'Fit zoom'),
                            shortcut: 'Alt+F',
                            onSelect: () => multitrackRef.current?.fitZoom(),
                          },
                          {
                            id: 'zin',
                            label: tr('Acercar línea de tiempo', 'Zoom in timeline'),
                            shortcut: '+',
                            onSelect: () => multitrackRef.current?.zoomIn(),
                          },
                          {
                            id: 'zout',
                            label: tr('Alejar línea de tiempo', 'Zoom out timeline'),
                            shortcut: '-',
                            onSelect: () => multitrackRef.current?.zoomOut(),
                          },
                          { id: 'sep4', separator: true },
                          {
                            id: 'del_clip',
                            label: tr('Eliminar clip', 'Delete clip'),
                            shortcut: tr('Supr', 'Del'),
                            danger: Boolean(selectedMtClip),
                            disabled: !selectedMtClip,
                            onSelect: () => multitrackRef.current?.deleteSelectedClip(),
                          },
                          {
                            id: 'mute_all',
                            label: tr('Silenciar todas las pistas', 'Mute all tracks'),
                            onSelect: () => multitrackRef.current?.muteAllTracks(),
                          },
                          {
                            id: 'clear_ms',
                            label: tr('Quitar silencio y solo', 'Clear mute & solo'),
                            onSelect: () => multitrackRef.current?.clearMuteSolo(),
                          },
                          { id: 'sep5', separator: true },
                          {
                            id: 'export_wav',
                            label: t('player.exportFullMix'),
                            disabled: multitrackProject.clips.length === 0,
                            onSelect: () => void multitrackRef.current?.exportMixdown(),
                          },
                        ]}
                      />
                    </>
                  )}
                </div>

                {/* Right: Inspector & Collapsible Mixer Toggle Buttons */}
                <div className="flex items-center gap-1 shrink-0">
                  <StudioTooltip content={tr('Mostrar u ocultar Inspector contextual', 'Show or hide contextual Inspector')}>
                    <button
                      type="button"
                      aria-pressed={editInspectorOpen}
                      onClick={() => {
                        setEditInspectorOpen((open) => {
                          const next = !open;
                          editInspectorDismissedRef.current = !next;
                          return next;
                        });
                        gameAudio.playCrispClick();
                      }}
                      className="h-7 px-2 rounded-[5px] text-[12px] font-medium flex items-center gap-1.5 hover:bg-[var(--vf-bg-elevated)] cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: editInspectorOpen ? 'var(--vf-accent-soft)' : 'transparent',
                        color: editInspectorOpen ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                      }}
                    >
                      <IconPanelRight size={14} />
                      <span className="hidden sm:inline">{t('edit.inspector')}</span>
                    </button>
                  </StudioTooltip>

                  <StudioTooltip
                    content={editMixerOpen ? t('edit.hideMixer') : t('edit.mixer')}
                    shortcut="Alt+5"
                  >
                    <button
                      type="button"
                      aria-pressed={editMixerOpen}
                      onClick={() => {
                        setEditMixerOpen((v) => !v);
                        gameAudio.playCrispClick();
                      }}
                      className="h-7 px-2 rounded-[5px] text-[12px] font-medium flex items-center gap-1.5 hover:bg-[var(--vf-bg-elevated)] cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: editMixerOpen ? 'var(--vf-accent-soft)' : 'transparent',
                        color: editMixerOpen ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                      }}
                    >
                      <IconMixerConsole size={14} />
                      <span className="hidden sm:inline">{t('edit.mixer')}</span>
                    </button>
                  </StudioTooltip>
                </div>
              </div>

              {/* ZONES 2 + 3 + 4: Central Canvas + Contextual Right Inspector + Collapsible Mixer */}
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {/* Top row: Wide Canvas + Selection-Driven Right Inspector */}
                <div className="flex-1 min-h-0 flex overflow-hidden relative">
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                    {activeEditMode === 'waveform' ? (
                      <div
                        key="edit-waveform"
                        className="vf-enter-section flex flex-col flex-1 min-h-0 overflow-hidden"
                        style={{ backgroundColor: 'var(--vf-bg-primary)' }}
                      >
                        {renderWaveformEditorInstance('expanded', true)}
                      </div>
                    ) : (
                      <div key="edit-multitrack" className="vf-enter-section flex flex-col flex-1 min-h-0 overflow-hidden">
                      <MultitrackWorkspace
                        ref={multitrackRef}
                        embedded
                        project={multitrackProject}
                        canUndo={historySnapshot.canUndo}
                        canRedo={historySnapshot.canRedo}
                        isPlaying={isPlayingMultitrack}
                        loopEnabled={multitrackLoopEnabled}
                        masterVolume={masterVolume}
                        masterMuted={masterMuted}
                        masteringOptions={activeMasteringConfig}
                        scriptImportableBlocks={scriptImportableBlocks}
                        shortcutsDisabled={anyModalOpen}
                        onSelectionChange={handleMtSelectionChange}
                        onSnapStateChange={handleMtSnapStateChange}
                        onChangeProject={handleChangeMultitrackProject}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                        onTogglePlay={handleTogglePlayMultitrack}
                        onStop={handleStopMultitrack}
                        onSeek={handleSeekMultitrack}
                        onToggleLoop={() => setMultitrackLoopEnabled((v) => !v)}
                        onEditClipEffects={(clipId) => {
                          setDesignerTarget({
                            kind: 'multitrack_clip',
                            clipId,
                            returnTo: 'multitrack',
                          });
                          setPrimaryTab('design');
                        }}
                        onEditTrackEffects={(trackId) => {
                          setDesignerTarget({
                            kind: 'multitrack_track',
                            trackId,
                            returnTo: 'multitrack',
                          });
                          setPrimaryTab('design');
                        }}
                        onOpenClipInWaveform={(clip) => {
                          void handleOpenMultitrackClipInWaveform(clip);
                        }}
                        onOpenMixer={() => setEditMixerOpen(true)}
                        onNotify={showToast}
                      />
                      </div>
                    )}
                  </div>

                  {/* ZONE 3: Contextual Right Inspector (hidden unless open, slide-over on narrow viewports) */}
                  {editInspectorOpen && (
                    <div className="hidden lg:flex h-full shrink-0">
                      <EditAudioInspector
                        mode={activeEditMode}
                        project={multitrackProject}
                        selectedClip={selectedMtClip}
                        selectedTrack={selectedMtTrack}
                        selectedClipAsset={selectedMtClipAsset}
                        availableAssets={availableAudioAssets}
                        onChangeProject={handleChangeMultitrackProject}
                        onSplitClip={(id) => multitrackRef.current?.splitSelectedClip(id)}
                        onDuplicateClip={(id) => multitrackRef.current?.duplicateSelectedClip(id)}
                        onDeleteClip={(id) => multitrackRef.current?.deleteSelectedClip(id)}
                        onReplaceClipFile={(id) => multitrackRef.current?.replaceClipFile(id)}
                        onReplaceClipAsset={(id, aid) => multitrackRef.current?.replaceClipAsset(id, aid)}
                        onOpenClipInWaveform={(clip) => void handleOpenMultitrackClipInWaveform(clip)}
                        onEditClipEffects={(clipId) => {
                          setDesignerTarget({
                            kind: 'multitrack_clip',
                            clipId,
                            returnTo: 'multitrack',
                          });
                          setPrimaryTab('design');
                        }}
                        onEditTrackEffects={(trackId) => {
                          setDesignerTarget({
                            kind: 'multitrack_track',
                            trackId,
                            returnTo: 'multitrack',
                          });
                          setPrimaryTab('design');
                        }}
                        onOpenDuckingConfig={() => multitrackRef.current?.toggleDuckingPopover()}
                        activeClip={activeClip}
                        activeClipAssetLength={activeWaveAsset?.length}
                        activeClipTitle={activeSegment?.title ?? 'Sin audio'}
                        editDocument={activeEditDocument}
                        activeChain={activeEffectChain}
                        dspBypass={dspBypass}
                        onToggleGlobalBypass={handleToggleDspBypass}
                        onToggleSegmentModule={handleToggleEffectModule}
                        onEditSegmentEffects={() => {
                          setDesignerTarget({ kind: 'segment' });
                          setPrimaryTab('design');
                        }}
                        onCommitWaveformEdit={handleCommitWaveformEdit}
                        onResetWaveformOriginal={handleResetWaveformToOriginal}
                        onSelectWaveformRange={handleSelectionChange}
                        onSeekWaveform={handleSeek}
                        onAddWaveformMarker={() => waveformEditorRef.current?.addMarker()}
                        onClose={() => {
                          editInspectorDismissedRef.current = true;
                          setEditInspectorOpen(false);
                        }}
                      />
                    </div>
                  )}

                  {editInspectorOpen && (
                    <div
                      className="lg:hidden absolute inset-0 z-30 flex justify-end"
                      style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)' }}
                      onClick={() => {
                        editInspectorDismissedRef.current = true;
                        setEditInspectorOpen(false);
                      }}
                    >
                      <div className="h-full flex" onClick={(e) => e.stopPropagation()}>
                        <EditAudioInspector
                          mode={activeEditMode}
                          project={multitrackProject}
                          selectedClip={selectedMtClip}
                          selectedTrack={selectedMtTrack}
                          selectedClipAsset={selectedMtClipAsset}
                          availableAssets={availableAudioAssets}
                          onChangeProject={handleChangeMultitrackProject}
                          onSplitClip={(id) => multitrackRef.current?.splitSelectedClip(id)}
                          onDuplicateClip={(id) => multitrackRef.current?.duplicateSelectedClip(id)}
                          onDeleteClip={(id) => multitrackRef.current?.deleteSelectedClip(id)}
                          onReplaceClipFile={(id) => multitrackRef.current?.replaceClipFile(id)}
                          onReplaceClipAsset={(id, aid) => multitrackRef.current?.replaceClipAsset(id, aid)}
                          onOpenClipInWaveform={(clip) => void handleOpenMultitrackClipInWaveform(clip)}
                          onEditClipEffects={(clipId) => {
                            setDesignerTarget({
                              kind: 'multitrack_clip',
                              clipId,
                              returnTo: 'multitrack',
                            });
                            setPrimaryTab('design');
                          }}
                          onEditTrackEffects={(trackId) => {
                            setDesignerTarget({
                              kind: 'multitrack_track',
                              trackId,
                              returnTo: 'multitrack',
                            });
                            setPrimaryTab('design');
                          }}
                          onOpenDuckingConfig={() => multitrackRef.current?.toggleDuckingPopover()}
                          activeClip={activeClip}
                          activeClipAssetLength={activeWaveAsset?.length}
                          activeClipTitle={activeSegment?.title ?? 'Sin audio'}
                          editDocument={activeEditDocument}
                          activeChain={activeEffectChain}
                          dspBypass={dspBypass}
                          onToggleGlobalBypass={handleToggleDspBypass}
                          onToggleSegmentModule={handleToggleEffectModule}
                          onEditSegmentEffects={() => {
                            setDesignerTarget({ kind: 'segment' });
                            setPrimaryTab('design');
                          }}
                          onCommitWaveformEdit={handleCommitWaveformEdit}
                          onResetWaveformOriginal={handleResetWaveformToOriginal}
                          onSelectWaveformRange={handleSelectionChange}
                          onSeekWaveform={handleSeek}
                          onAddWaveformMarker={() => waveformEditorRef.current?.addMarker()}
                          onClose={() => {
                            editInspectorDismissedRef.current = true;
                            setEditInspectorOpen(false);
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* ZONE 4: Collapsible Bottom Mixer Drawer (HIDDEN by Default!) */}
                {editMixerOpen && (
                  <>
                    {/* Resizable Horizontal Console Drag Handle */}
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label="Redimensionar altura del mezclador"
                      title="Arrastra para ajustar la altura del mezclador"
                      className="h-1.5 w-full shrink-0 cursor-ns-resize flex items-center justify-center border-t hover:bg-[var(--vf-accent-soft)] transition-colors touch-none"
                      style={{
                        backgroundColor: 'var(--vf-bg-secondary)',
                        borderColor: 'var(--vf-border-subtle)',
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        mixerResizeRef.current = {
                          pointerId: e.pointerId,
                          startY: e.clientY,
                          startH: editMixerHeightPx,
                        };
                        if (e.currentTarget.isConnected) {
                          try {
                            e.currentTarget.setPointerCapture(e.pointerId);
                          } catch {
                            // Ignore synthetic capture error
                          }
                        }
                      }}
                      onPointerMove={(e) => {
                        const drag = mixerResizeRef.current;
                        if (!drag || drag.pointerId !== e.pointerId) return;
                        const maxH = Math.max(240, Math.floor(window.innerHeight * 0.55));
                        const nextH = clamp(drag.startH + (drag.startY - e.clientY), 220, maxH);
                        setEditMixerHeightPx(nextH);
                      }}
                      onPointerUp={(e) => {
                        if (mixerResizeRef.current?.pointerId === e.pointerId) {
                          mixerResizeRef.current = null;
                        }
                      }}
                      onPointerCancel={(e) => {
                        if (mixerResizeRef.current?.pointerId === e.pointerId) {
                          mixerResizeRef.current = null;
                        }
                      }}
                      onLostPointerCapture={() => {
                        mixerResizeRef.current = null;
                      }}
                    >
                      <span
                        className="w-10 h-0.5 rounded-full"
                        style={{ backgroundColor: 'var(--vf-border-strong)' }}
                      />
                    </div>

                    <div
                      className="vf-enter-section shrink-0 w-full flex flex-col overflow-hidden"
                      style={{
                        height: `${editMixerHeightPx}px`,
                        maxHeight: '48vh',
                        minHeight: '220px',
                      }}
                    >
                      <MixerWorkspace
                        embedded
                        panelHeightPx={editMixerHeightPx}
                        onClose={() => setEditMixerOpen(false)}
                        project={multitrackProject}
                        canUndo={historySnapshot.canUndo}
                        canRedo={historySnapshot.canRedo}
                        isPlaying={isPlayingMultitrack}
                        loopEnabled={multitrackLoopEnabled}
                        masteringOptions={activeMasteringConfig}
                        masteringPresets={masteringPresets}
                        activeMasteringPresetId={activeMasteringPresetId}
                        shortcutsDisabled
                        onChangeProject={handleChangeMultitrackProject}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                        onTogglePlay={handleTogglePlayMultitrack}
                        onStop={handleStopMultitrack}
                        onToggleLoop={() => setMultitrackLoopEnabled((v) => !v)}
                        onEditTrackEffects={(trackId) => {
                          setDesignerTarget({
                            kind: 'multitrack_track',
                            trackId,
                            returnTo: 'mixer',
                          });
                          setPrimaryTab('design');
                        }}
                        onEditMasterEffects={() => {
                          setDesignerTarget({
                            kind: 'multitrack_master',
                            returnTo: 'mixer',
                          });
                          setPrimaryTab('design');
                        }}
                        onApplyMasteringPreset={handleApplyMasteringPreset}
                        onOpenMultitrack={() => {
                          setEditSubTab('multitrack');
                          setWorkspaceMode('multitrack');
                        }}
                        onNotify={showToast}
                      />
                    </div>
                  </>
                )}
              </div>

              {/* ZONE 5: Unified Single-Row Bottom Player & Transport Bar (56px) */}
              <EditAudioTransportBar
                mode={activeEditMode}
                isPlaying={
                  activeEditMode === 'multitrack'
                    ? isPlayingMultitrack
                    : isPlayingVoice
                }
                loopEnabled={
                  activeEditMode === 'multitrack'
                    ? multitrackLoopEnabled
                    : loopEnabled
                }
                durationSec={transportDurationSec}
                statusLabel={transportStatusLabel}
                hasSelection={activeEditMode === 'waveform' && Boolean(activeSelectionRange)}
                selectionRangeLabel={transportSelectionLabel}
                masterVolume={masterVolume}
                masterMuted={masterMuted}
                canExportActiveWav={exportDiagnostics.canExportActive}
                canExportMixdownWav={canExportMixdownWav}
                mixdownLabel={quickMixdownLabel}
                isExportingWav={isExportingWav}
                activeAbSlot={activeEditMode === 'waveform' ? activeAbSlot : undefined}
                dspBypass={activeEditMode === 'waveform' ? dspBypass : undefined}
                onSelectAbSlot={activeEditMode === 'waveform' ? handleSelectAbSlot : undefined}
                onToggleBypass={activeEditMode === 'waveform' ? handleToggleDspBypass : undefined}
                getLivePlayheadSec={() =>
                  activeEditMode === 'multitrack'
                    ? audioCore.multitrack.getCurrentTimeSec()
                    : getLivePlayheadSec()
                }
                getMultitrackPeakDb={() => {
                  const snap = audioCore.multitrack.getMixerMetersSnapshot(
                    multitrackProjectRef.current,
                  );
                  return Math.max(snap.master.peakLeftDbfs, snap.master.peakRightDbfs);
                }}
                onTogglePlay={() => {
                  if (activeEditMode === 'multitrack') {
                    handleTogglePlayMultitrack();
                  } else {
                    handleTogglePlay();
                  }
                }}
                onStop={() => {
                  if (activeEditMode === 'multitrack') {
                    handleStopMultitrack();
                    multitrackRef.current?.resetPlayheadVisual(0);
                  } else {
                    stopPlayback();
                  }
                }}
                onToggleLoop={() => {
                  if (activeEditMode === 'multitrack') {
                    setMultitrackLoopEnabled((v) => !v);
                  } else {
                    setLoopEnabled((prev) => {
                      const next = !prev;
                      audioCore.transport.setLoop(next);
                      return next;
                    });
                  }
                }}
                onPrevMarker={() => {
                  if (activeEditMode === 'multitrack') {
                    multitrackRef.current?.jumpMarker('prev');
                  } else {
                    waveformEditorRef.current?.jumpMarker('prev');
                  }
                }}
                onNextMarker={() => {
                  if (activeEditMode === 'multitrack') {
                    multitrackRef.current?.jumpMarker('next');
                  } else {
                    waveformEditorRef.current?.jumpMarker('next');
                  }
                }}
                onSeek={(timeSec) => {
                  if (activeEditMode === 'multitrack') {
                    handleSeekMultitrack(timeSec);
                  } else {
                    handleSeek(timeSec);
                  }
                }}
                onVolumeChange={handleMasterVolumeChange}
                onToggleMute={handleToggleMasterMute}
                onExportActiveWav={() => void handleExportActiveSegment()}
                onExportMixdownWav={() => void handleQuickMixdownExport()}
                onOpenAdvancedExport={() => setIsExportDrawerOpen(true)}
              />
            </div>
          );
        })()}

        {/* ================================================================ */}
        {/* WORKSPACE 4: BIBLIOTECA (Voces | Preajustes | Proyectos)         */}
        {/* ================================================================ */}
        {primaryTab === 'library' && (
          <div key="ws-library" className="vf-enter-workspace flex-1 min-h-0 w-full flex flex-col overflow-hidden">
            <div
              className="shrink-0 px-3 sm:px-6 min-h-[42px] py-0.5 flex items-center justify-between gap-2 overflow-x-auto touch-auto border-b"
              style={{
                backgroundColor: 'var(--vf-bg-secondary)',
                borderColor: 'var(--vf-border-subtle)',
              }}
            >
              <div
                role="tablist"
                aria-label={tr('Secciones de la biblioteca', 'Library sections')}
                className="flex items-center gap-1 shrink-0"
              >
                {(
                  [
                    { id: 'voices', label: t('lib.tab.voices') },
                    { id: 'presets', label: t('lib.tab.presets') },
                    { id: 'projects', label: t('lib.tab.projects') },
                  ] as { id: LibrarySubTabId; label: string }[]
                ).map((sub) => {
                  const active = librarySubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setLibrarySubTab(sub.id);
                        setWorkspaceMode(
                          sub.id === 'presets' ? 'presets' : 'library',
                        );
                        gameAudio.playCrispClick();
                      }}
                      className="relative px-3 py-2 text-[13.5px] font-medium whitespace-nowrap transition-colors hover:text-[var(--vf-text-primary)] cursor-pointer"
                      style={{
                        color: active
                          ? 'var(--vf-text-primary)'
                          : 'var(--vf-text-secondary)',
                      }}
                    >
                      {sub.label}
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-2 right-2 h-[2px] rounded-sm"
                          style={{ backgroundColor: 'var(--vf-accent)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {librarySubTab === 'voices' && (
                <button
                  type="button"
                  onClick={() => {
                    setIsComparisonOpen(true);
                    gameAudio.playCrispClick();
                  }}
                  className="h-9 px-3 rounded-[6px] text-[13.5px] font-medium whitespace-nowrap text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
                >
                  {t('lib.compareVoices')}
                </button>
              )}
            </div>

            <div key={`lib-${librarySubTab}`} className="vf-enter-section flex-1 min-h-0 flex flex-col overflow-hidden">
              {librarySubTab === 'voices' && renderVoiceLibrary('expanded')}
              {librarySubTab === 'presets' && renderPresetManager('workspace')}
              {librarySubTab === 'projects' && (
                <ProjectManagerPanel
                  embedded
                  initialTab="recent"
                  activeProjectId={projectId}
                  activeProjectName={projectName}
                  activeProjectDescription={projectDescription}
                  isDirty={isProjectDirty}
                  lastSavedAt={lastSavedAt}
                  lastAutosaveAt={lastAutosaveAt}
                  activeBlockCount={segments.length}
                  activeTrackCount={multitrackProject.tracks.length}
                  activeClipCount={multitrackProject.clips.length}
                  activeAudioRefs={buildLiveAudioAssetRefs()}
                  activeTtsProviderRefs={extractTtsProviderRefs({
                    blocks: segments,
                    audioAssets: buildLiveAudioAssetRefs(),
                    registry: ttsRegistry,
                  })}
                  providers={providers}
                  providerSnapshots={providerSnapshots}
                  recentProjects={recentProjects}
                  storageDiagnostics={storageDiagnostics}
                  isBusy={isProjectBusy}
                  onRefreshData={refreshProjectsAndStorage}
                  onCreateNewProject={handleNewProject}
                  onOpenProject={handleOpenProjectById}
                  onDuplicateProject={handleDuplicateProjectById}
                  onRenameProject={handleRenameProjectById}
                  onUpdateCurrentMeta={handleUpdateCurrentProjectMeta}
                  onSaveCurrentProject={handleSaveProject}
                  onDeleteProject={handleDeleteProjectById}
                  onExportPortableProject={handleExportPortableProjectById}
                  onExportMetadataJson={() => {
                    const res = exportScriptJson(
                      projectName,
                      segments,
                      presets,
                      pronunciationRules,
                    );
                    gameAudio.playConfirmSelect();
                    showToast(
                      `Metadatos exportados (${(res.bytes / 1024).toFixed(1)} KB).`,
                      'ok',
                    );
                  }}
                  onImportPortableFile={handleImportPortableProjectFile}
                  onCollectOrphanAudio={handleCollectOrphanAudioBlobsAction}
                  onClearOldAutosaves={handleClearOldAutosavesAction}
                  onOpenProvidersModal={openProvidersModal}
                  onOpenHistory={() => setShowHistoryDrawer(true)}
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* ==================================================================== */}
      {/* STUDIO MENU MODAL (Flat Matte Desktop Card, Zero Blur)               */}
      {/* ==================================================================== */}
      {isStudioMenuOpen && (
        <MenuOverlay
          tone="neutral"
          zIndex={40}
          backdropClassName="bg-black/80"
        >
          <div
            className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center border p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 rounded-[8px]"
            style={{
              backgroundColor: 'var(--vf-bg-secondary)',
              borderColor: 'var(--vf-border-subtle)',
              color: 'var(--vf-text-primary)',
              boxShadow: 'var(--vf-shadow-popover)',
            }}
          >
            <h2 className="text-[20px] font-semibold leading-tight text-center">
              {t('modal.studioMenu.title')}
            </h2>

            <button
              type="button"
              autoFocus
              onClick={() => {
                gameAudio.playCrispClick();
                setIsStudioMenuOpen(false);
              }}
              className="w-full min-h-[48px] px-4 py-2 rounded-[6px] font-semibold text-[13.5px] flex items-center justify-center gap-2 bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] active:bg-[var(--vf-accent-active)] transition-colors cursor-pointer"
              style={{
                color: 'var(--vf-accent-text-on)',
              }}
            >
              <Play size={18} />
              {t('modal.studioMenu.continue')}
            </button>

            <div className="w-full grid grid-cols-2 gap-1.5 [@media(max-height:450px)]:gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsStudioMenuOpen(false);
                  void handleSaveProject();
                }}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] transition-colors cursor-pointer"
              >
                <Zap size={13} />
                {t('modal.studioMenu.save')}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsStudioMenuOpen(false);
                  setProjectManagerTab('recent');
                  setIsProjectManagerOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] transition-colors cursor-pointer"
              >
                <Package size={13} />
                {t('modal.studioMenu.projects')}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsStudioMenuOpen(false);
                  openProvidersModal();
                  gameAudio.playCrispClick();
                }}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] transition-colors cursor-pointer"
              >
                <Settings size={13} />
                {t('modal.studioMenu.preferences')}
              </button>

              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  setIsHowToPlayOpen(true);
                }}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] transition-colors cursor-pointer"
              >
                <HelpCircle size={13} />
                {t('modal.studioMenu.guide')}
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextMuted = gameAudio.toggleMute();
                  setSfxMuted(nextMuted);
                }}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 hover:bg-[#1E2228] transition-colors cursor-pointer"
                style={{
                  color: sfxMuted ? '#7D8694' : '#ECEFF3',
                }}
              >
                {sfxMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                {t('modal.studioMenu.uiTones')}: {sfxMuted ? t('common.no') : t('common.yes')}
              </button>

              <button
                type="button"
                onClick={handleToggleAssistLimiter}
                title={t('modal.studioMenu.limiterTitle')}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 hover:bg-[#1E2228] transition-colors cursor-pointer"
                style={{
                  color: assistOn ? THEME.accentLight : '#C6CDD5',
                }}
              >
                <Shield size={13} />
                {t('modal.studioMenu.limiter')}: {assistOn ? t('common.yes') : t('common.no')}
              </button>

              <button
                type="button"
                onClick={handleResetCurrentWorkspace}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] transition-colors cursor-pointer"
              >
                <RotateCw size={13} />
                {t('modal.studioMenu.reset')}
              </button>

              <button
                type="button"
                onClick={handleNewProject}
                className="min-h-[48px] px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center justify-center gap-1.5 text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] transition-colors cursor-pointer"
              >
                <RotateCw size={13} />
                {t('modal.studioMenu.newProject')}
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* UNIFIED STUDIO PREFERENCES MODAL (All 9 Infrastructure & System Sections) */}
      {isPreferencesOpen && (
        <PreferencesModal
          initialTab={preferencesTab}
          providers={providers}
          providerSnapshots={providerSnapshots}
          activeProviderId={activeProvider?.id ?? ''}
          preferences={studioPreferences}
          audioDiagnostics={audioDiagnostics}
          storageDiagnostics={storageDiagnostics}
          onRefreshDiagnostics={() => void refreshProjectsAndStorage()}
          onOpenProjectsManager={() => {
            setPrimaryTab('library');
            setLibrarySubTab('projects');
            setWorkspaceMode('library');
          }}
          onUpdateGlobalExecutionPrefs={handleUpdateGlobalExecutionPrefs}
          onUpdateStudioPrefs={handleUpdateStudioPrefs}
          onSelectActiveProvider={(providerId) => {
            ttsRegistry.setActiveProvider(providerId);
            gameAudio.playCrispClick();
            const p = ttsRegistry.getProvider(providerId);
            if (p) {
              showToast(
                tr(`Proveedor activo: ${p.name}`, `Active provider: ${p.name}`),
                'ok',
              );
            }
          }}
          onConnectProvider={async (providerId, overrideParams) => {
            await handleInitializeProvider(providerId, overrideParams);
          }}
          onDisconnectProvider={handleDisposeProvider}
          onCancelProvider={handleCancelProvider}
          onCheckAvailability={handleCheckProviderAvailability}
          onRefreshCatalog={handleRefreshProviderCatalog}
          onUpdateProviderConfig={handleUpdateProviderConfig}
          onDownloadModel={handleDownloadProviderModel}
          onLoadModel={handleLoadProviderModel}
          onUnloadModel={handleUnloadProviderModel}
          onDeleteModel={handleDeleteProviderModel}
          onTriggerImportLocalSamples={() => {
            importAudioInputRef.current?.click();
          }}
          onPruneUnusedAudioMemory={handlePruneUnusedAudioMemory}
          onCollectOrphanAudio={handleCollectOrphanAudioBlobsAction}
          onClearOldAutosaves={handleClearOldAutosavesAction}
          onResetUiLayouts={handleResetAllWorkspaces}
          scriptFontSize={scriptFontSize}
          onChangeScriptFontSize={(size) => {
            setScriptFontSize(size);
            handleUpdateStudioPrefs({ scriptFontSize: size });
          }}
          onNotify={showToast}
          onClose={() => setIsPreferencesOpen(false)}
        />
      )}

      {/* ON-DEMAND FULL EXPORT WORKSPACE OVERLAY DRAWER */}
      {isExportDrawerOpen && (
        <MenuOverlay
          tone="neutral"
          zIndex={45}
          layout="fill"
          backdropClassName="bg-black/80"
        >
          <div className="h-full w-full flex flex-col p-2 sm:p-4">
            <div
              className="w-full max-w-6xl mx-auto h-full max-h-[calc(100dvh-16px)] flex flex-col border rounded-[8px] overflow-hidden"
              style={{
                backgroundColor: 'var(--vf-bg-primary)',
                borderColor: 'var(--vf-border-subtle)',
                boxShadow: 'var(--vf-shadow-popover)',
              }}
            >
              <div
                className="px-5 py-3 flex items-center justify-between gap-2 shrink-0 border-b"
                style={{
                  backgroundColor: 'var(--vf-bg-secondary)',
                  borderColor: 'var(--vf-border-subtle)',
                }}
              >
                <span className="text-[15px] font-semibold" style={{ color: 'var(--vf-text-primary)' }}>
                  {t('modal.exportDrawer.title')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    setIsExportDrawerOpen(false);
                  }}
                  aria-label={t('modal.exportDrawer.closeAria')}
                  className="h-9 px-3 rounded-[6px] text-[13.5px] font-medium flex items-center gap-1.5 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
                >
                  <X size={16} />
                  <span>{t('common.close')}</span>
                </button>
              </div>
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {renderFullExportWorkspace()}
              </div>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* EXPLICIT CONFIRMATION MODAL BEFORE DOWNLOADING ANY OPTIONAL PROVIDER */}
      {pendingInitConfirm && confirmProvider && (
        <ProviderInitConfirmModal
          provider={confirmProvider}
          actionDescription={pendingInitConfirm.actionDescription}
          onConfirmInitialize={() => {
            const action = pendingInitConfirm;
            setPendingInitConfirm(null);
            void handleInitializeProvider(action.providerId).then((ok) => {
              if (ok) {
                action.afterInit();
              }
            });
          }}
          onOpenProvidersManager={() => {
            setPendingInitConfirm(null);
            openProvidersModal();
          }}
          onCancel={() => {
            setPendingInitConfirm(null);
            gameAudio.playCrispClick();
          }}
        />
      )}

      {/* MULTI-VOICE COMPARISON MODAL (REAL STORED SAMPLES) */}
      {isComparisonOpen && (
        <VoiceComparisonPanel
          store={voiceLibraryStore}
          voices={voiceLibraryStore.getComparedVoices()}
          playingVoiceStableId={previewingVoiceId}
          hasActiveClipPcm={Boolean(activeClip?.assetId)}
          onPlayVoiceSample={(resource) => {
            void handlePlayVoiceResourceSample(resource);
          }}
          onStopPlayback={() => stopAllAudio(true)}
          onSelectVoice={handleSelectVoiceResource}
          onAttachSampleFile={handleAttachVoiceSampleFile}
          onSaveActiveClipAsSample={handleSaveActiveClipAsVoiceSample}
          onClose={() => setIsComparisonOpen(false)}
        />
      )}

      {/* PRONUNCIATION DICTIONARY MODAL */}
      {isPronunciationModalOpen && (
        <PronunciationDictionaryModal
          rules={pronunciationRules}
          activeBlockTitle={activeSegment?.title ?? ''}
          activeBlockText={activeSegment?.text ?? ''}
          onChangeRules={handleChangePronunciationRules}
          onNotify={showToast}
          onClose={() => setIsPronunciationModalOpen(false)}
        />
      )}

      {/* PROJECT MANAGER MODAL (Recent Projects, Current Project, Storage Diagnostics & GC) */}
      {isProjectManagerOpen && (
        <ProjectManagerModal
          initialTab={projectManagerTab}
          activeProjectId={projectId}
          activeProjectName={projectName}
          activeProjectDescription={projectDescription}
          isDirty={isProjectDirty}
          lastSavedAt={lastSavedAt}
          lastAutosaveAt={lastAutosaveAt}
          activeBlockCount={segments.length}
          activeTrackCount={multitrackProject.tracks.length}
          activeClipCount={multitrackProject.clips.length}
          activeAudioRefs={buildLiveAudioAssetRefs()}
          activeTtsProviderRefs={extractTtsProviderRefs({
            blocks: segments,
            audioAssets: buildLiveAudioAssetRefs(),
            registry: ttsRegistry,
          })}
          providers={providers}
          providerSnapshots={providerSnapshots}
          recentProjects={recentProjects}
          storageDiagnostics={storageDiagnostics}
          isBusy={isProjectBusy}
          onRefreshData={refreshProjectsAndStorage}
          onCreateNewProject={handleNewProject}
          onOpenProject={handleOpenProjectById}
          onDuplicateProject={handleDuplicateProjectById}
          onRenameProject={handleRenameProjectById}
          onUpdateCurrentMeta={handleUpdateCurrentProjectMeta}
          onSaveCurrentProject={handleSaveProject}
          onDeleteProject={handleDeleteProjectById}
          onExportPortableProject={handleExportPortableProjectById}
          onExportMetadataJson={() => {
            const res = exportScriptJson(
              projectName,
              segments,
              presets,
              pronunciationRules,
            );
            gameAudio.playConfirmSelect();
            showToast(
              `Metadatos exportados (${(res.bytes / 1024).toFixed(1)} KB).`,
              'ok',
            );
          }}
          onImportPortableFile={handleImportPortableProjectFile}
          onCollectOrphanAudio={handleCollectOrphanAudioBlobsAction}
          onClearOldAutosaves={handleClearOldAutosavesAction}
          onOpenProvidersModal={openProvidersModal}
          onClose={() => setIsProjectManagerOpen(false)}
        />
      )}

      {/* QUICK GUIDE / SHORTCUTS MODAL */}
      {isHowToPlayOpen && (
        <HowToPlayModal onClose={() => setIsHowToPlayOpen(false)} />
      )}

      {/* SYSTEM DIAGNOSTICS MODAL */}
      {isDiagnosticsOpen && (
        <SystemDiagnosticsModal
          audioDiagnostics={audioDiagnostics}
          indexedDbAvailable={storageDiagnostics?.indexedDbAvailable ?? typeof indexedDB !== 'undefined'}
          opfsAvailable={storageDiagnostics?.opfsAvailable ?? false}
          localStorageAudioBytes={storageDiagnostics?.localStorageAudioBytes ?? 0}
          providersCount={providers.length}
          availableProvidersCount={
            providers.filter((p) => p.getEngineState() === 'available').length
          }
          onClose={() => setIsDiagnosticsOpen(false)}
        />
      )}

      {/* ABOUT MODAL */}
      {isAboutOpen && (
        <AboutStudioModal onClose={() => setIsAboutOpen(false)} />
      )}

      {/* COMMAND PALETTE (Ctrl+K / Cmd+K) */}
      <CommandPalette
        open={isCommandPaletteOpen}
        actions={commandPaletteActions}
        onClose={() => setIsCommandPaletteOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <VoiceForgeApp />
    </I18nProvider>
  );
}
