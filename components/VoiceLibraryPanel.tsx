import React, { useMemo, useRef, useState } from 'react';
import {
  Package,
  Pause,
  Play,
  Settings,
  Star,
  X,
} from 'lucide-react';
import { THEME } from '../constants';
import {
  ENGINE_STATE_LABELS,
  EngineAvailabilityState,
} from '../engine/ttsProvider';
import {
  DEFAULT_VOICE_LIBRARY_FILTERS,
  ProviderCatalogSummary,
  VoiceLibraryFilters,
  VoiceLibraryScope,
  VoiceLibrarySnapshot,
  VoiceLibrarySortField,
  VoiceLibraryStore,
  VoiceResource,
} from '../library';
import { type AppLocale, getTranslation, useI18n } from '../i18n';
import { formatEngineStateStyle } from '../StudioModals';
import {
  InfoHint,
  StudioContextMenu,
  StudioContextMenuItem,
  StudioMoreMenu,
} from './ui';

function formatKhz(sr: number | null | undefined, locale: AppLocale = 'en'): string {
  if (!sr || sr <= 0) return getTranslation(locale, 'common.notDocumented');
  const numFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (sr === 24000) return '24 kHz';
  if (sr === 44100) return `${numFmt.format(44.1)} kHz`;
  if (sr === 48000) return '48 kHz';
  return `${numFmt.format(sr / 1000)} kHz`;
}

function formatGenderLabel(
  gender: 'female' | 'male' | 'neutral' | undefined,
  locale: AppLocale,
): string | null {
  if (gender === 'female') return getTranslation(locale, 'vp.genderFemale');
  if (gender === 'male') return getTranslation(locale, 'vp.genderMale');
  if (gender === 'neutral') return getTranslation(locale, 'vp.genderNeutral');
  return null;
}

function formatShortTime(ts: number | null, locale: AppLocale): string {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (locale === 'ru') {
    if (diffSec < 60) return 'только что';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} мин назад`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ч назад`;
    return `${Math.floor(diffSec / 86400)} дн. назад`;
  }
  if (locale === 'ko') {
    if (diffSec < 60) return '방금 전';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}분 전`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}시간 전`;
    return `${Math.floor(diffSec / 86400)}일 전`;
  }
  if (locale === 'ja') {
    if (diffSec < 60) return 'たった今';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 時間前`;
    return `${Math.floor(diffSec / 86400)} 日前`;
  }
  if (locale === 'zh-CN') {
    if (diffSec < 60) return '刚刚';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
    return `${Math.floor(diffSec / 86400)} 天前`;
  }
  if (locale === 'en') {
    if (diffSec < 60) return 'just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} h ago`;
    return `${Math.floor(diffSec / 86400)} d ago`;
  }
  if (diffSec < 60) return 'ahora';
  if (diffSec < 3600) return `hace ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `hace ${Math.floor(diffSec / 3600)} h`;
  return `hace ${Math.floor(diffSec / 86400)} d`;
}

// Crisp inline SVGs (zero guessed Lucide icons)
const IconSearch = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <line x1="20" y1="20" x2="16.5" y2="16.5" />
  </svg>
);

const IconFilter = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
  </svg>
);

const IconCompare = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="7" height="16" rx="1.5" />
    <rect x="14" y="4" width="7" height="16" rx="1.5" />
  </svg>
);

const IconWaveform = ({ size = 11 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <line x1="4" y1="10" x2="4" y2="14" />
    <line x1="8" y1="6" x2="8" y2="18" />
    <line x1="12" y1="3" x2="12" y2="21" />
    <line x1="16" y1="7" x2="16" y2="17" />
    <line x1="20" y1="10" x2="20" y2="14" />
  </svg>
);

const IconFolder = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
  </svg>
);

const IconExpand = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="15 3 21 3 21 9" />
    <polyline points="9 21 3 21 3 15" />
    <line x1="21" y1="3" x2="14" y2="10" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const IconCollapse = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="4 14 10 14 10 20" />
    <polyline points="20 10 14 10 14 4" />
    <line x1="14" y1="10" x2="21" y2="3" />
    <line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);

const IconUpload = ({ size = 11 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

export interface VoiceLibraryPanelProps {
  store: VoiceLibraryStore;
  snapshot: VoiceLibrarySnapshot;
  layoutMode: 'sidebar' | 'expanded';
  activeVoiceStableId: string | null;
  playingVoiceStableId: string | null;
  hasActiveClipPcm: boolean;
  onSelectVoice: (voice: VoiceResource) => void;
  onPlayVoiceSample: (voice: VoiceResource) => void;
  onAttachSampleFile: (voice: VoiceResource, file: File) => Promise<void>;
  onSaveActiveClipAsSample: (voice: VoiceResource) => Promise<void>;
  onDetachSample: (voice: VoiceResource) => Promise<void>;
  onOpenComparison: () => void;
  onToggleExpand?: () => void;
  onImportDevSamples: () => void;
  onDropAudioFiles: (files: FileList) => void;
  onRenameImportedSample?: (voiceId: string, nextName: string) => Promise<void>;
  onRemoveImportedSample?: (voiceId: string) => Promise<void>;
  onOpenProvidersModal: () => void;
  onOpenPreferences: () => void;
  onConnectProvider: (providerId: string) => void;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
}

const SCOPE_OPTIONS: { id: VoiceLibraryScope; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'favorites', label: 'Favoritos' },
  { id: 'recents', label: 'Recientes' },
  { id: 'folders', label: 'Carpetas' },
  { id: 'collections', label: 'Colecciones' },
];

const SORT_OPTIONS: { value: VoiceLibrarySortField; label: string }[] = [
  { value: 'name', label: 'Nombre' },
  { value: 'engine', label: 'Motor de origen' },
  { value: 'language', label: 'Idioma' },
  { value: 'availability', label: 'Disponibilidad' },
  { value: 'recent', label: 'Uso reciente' },
  { value: 'favorites', label: 'Favoritos primero' },
  { value: 'sample', label: 'Con muestra primero' },
];

export const VoiceLibraryPanel: React.FC<VoiceLibraryPanelProps> = ({
  store,
  snapshot,
  layoutMode,
  activeVoiceStableId,
  playingVoiceStableId,
  hasActiveClipPcm,
  onSelectVoice,
  onPlayVoiceSample,
  onAttachSampleFile,
  onSaveActiveClipAsSample,
  onDetachSample,
  onOpenComparison,
  onToggleExpand,
  onImportDevSamples,
  onDropAudioFiles,
  onRenameImportedSample,
  onRemoveImportedSample,
  onOpenProvidersModal,
  onOpenPreferences,
  onConnectProvider,
  onNotify,
}) => {
  const { locale, t, tr, formatNumber } = useI18n();
  const localizedScopeOptions: { id: VoiceLibraryScope; label: string }[] = [
    { id: 'all', label: t('lib.scope.all') },
    { id: 'favorites', label: t('lib.scope.favorites') },
    { id: 'recents', label: t('lib.scope.recents') },
    { id: 'folders', label: t('lib.scope.folders') },
    { id: 'collections', label: t('lib.scope.collections') },
  ];
  void IconFilter;
  void IconCompare;
  void IconWaveform;
  void IconExpand;
  void IconCollapse;
  const isExpanded = layoutMode === 'expanded';
  const [filters, setFilters] = useState<VoiceLibraryFilters>(
    DEFAULT_VOICE_LIBRARY_FILTERS,
  );
  const [showFilters, setShowFilters] = useState(isExpanded);
  const [showProvidersStrip, setShowProvidersStrip] = useState(false);
  void showProvidersStrip;
  void setShowProvidersStrip;
  void onOpenProvidersModal;
  void onOpenPreferences;
  const [isDragOver, setIsDragOver] = useState(false);

  // Inline creation / rename state for folders & collections
  const [newOrgName, setNewOrgName] = useState('');
  const [renamingOrgId, setRenamingOrgId] = useState<string | null>(null);
  const [renameOrgDraft, setRenameOrgDraft] = useState('');

  // Inline tag / note / rename imported sample state
  const [tagInputByVoice, setTagInputByVoice] = useState<
    Record<string, string>
  >({});
  const [editingNoteVoiceId, setEditingNoteVoiceId] = useState<string | null>(
    null,
  );
  const [noteDraft, setNoteDraft] = useState('');
  const [renamingSampleId, setRenamingSampleId] = useState<string | null>(null);
  const [renameSampleDraft, setRenameSampleDraft] = useState('');

  // Multi-select bulk action state
  const [selectedVoiceIds, setSelectedVoiceIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [bulkTagDraft, setBulkTagDraft] = useState('');
  const [voiceContextMenu, setVoiceContextMenu] = useState<{
    voice: VoiceResource;
    x: number;
    y: number;
  } | null>(null);

  // Per-voice file input for attaching a real local audio sample
  const attachFileInputRef = useRef<HTMLInputElement>(null);
  const attachTargetVoiceRef = useRef<VoiceResource | null>(null);

  const activeFilterCount = useMemo(
    () => store.countActiveFilters(filters),
    [store, filters],
  );

  const filteredVoices = useMemo(
    () => store.getFilteredVoices(filters),
    [store, snapshot.version, filters],
  );

  const favoritesCount = useMemo(
    () => snapshot.voices.filter((v) => v.isFavorite).length,
    [snapshot.voices],
  );
  const recentsCount = useMemo(
    () => snapshot.voices.filter((v) => v.lastUsedAt !== null).length,
    [snapshot.voices],
  );

  const compareSet = useMemo(
    () => new Set(snapshot.compareIds),
    [snapshot.compareIds],
  );

  const updateFilters = (patch: Partial<VoiceLibraryFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const toggleVoiceSelection = (voiceId: string) => {
    setSelectedVoiceIds((prev) => {
      const next = new Set(prev);
      if (next.has(voiceId)) next.delete(voiceId);
      else next.add(voiceId);
      return next;
    });
  };

  const clearAllFilters = () => {
    setFilters((prev) => ({
      ...DEFAULT_VOICE_LIBRARY_FILTERS,
      scope: prev.scope,
      selectedFolderId: prev.selectedFolderId,
      selectedCollectionId: prev.selectedCollectionId,
    }));
  };

  const triggerAttachSamplePicker = (voice: VoiceResource) => {
    attachTargetVoiceRef.current = voice;
    attachFileInputRef.current?.click();
  };

  const handleToggleCompare = (voice: VoiceResource) => {
    const res = store.toggleCompareVoice(voice.id);
    if (res.limitReached) {
      onNotify?.(
        'Puedes comparar hasta 6 voces simultáneamente. Retira alguna del comparador.',
        'warn',
      );
    }
  };

  const renderAvailabilityDot = (availability: EngineAvailabilityState) => {
    const color =
      availability === 'available'
        ? THEME.accentPrimary
        : THEME.warningAmber;
    return (
      <span
        title={ENGINE_STATE_LABELS[availability]}
        className="w-2 h-2 rounded-full shrink-0 inline-block"
        style={{ backgroundColor: color }}
      />
    );
  };

  const renderProviderSummaryBar = (summary: ProviderCatalogSummary) => {
    const style = formatEngineStateStyle(summary.availability);
    return (
      <div
        key={summary.providerId}
        className="flex flex-wrap items-center justify-between gap-1.5 rounded border px-2 py-1 text-[10px]"
        style={{
          backgroundColor: THEME.bgDeep,
          borderColor: THEME.borderSubtle,
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {renderAvailabilityDot(summary.availability)}
          <span
            className="font-semibold truncate"
            style={{
              color: summary.isTestEnvironment
                ? THEME.importedLight
                : THEME.textPrimary,
            }}
          >
            {summary.providerName}
          </span>
          <span
            className="font-mono text-[9px] px-1 py-0.5 rounded border shrink-0"
            style={{
              backgroundColor: style.bg,
              borderColor: style.border,
              color: style.color,
            }}
          >
            {style.label}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span
            className="font-mono text-[9px]"
            style={{ color: THEME.textMuted }}
          >
            {summary.voiceCount}{' '}
            {summary.isTestEnvironment ? 'muestras' : 'voces'}
          </span>

          {summary.isTestEnvironment && (
            <button
              type="button"
              onClick={onImportDevSamples}
              className="px-1.5 py-0.5 rounded border text-[9px] font-semibold"
              style={{
                backgroundColor: THEME.importedTint,
                borderColor: THEME.importedBorder,
                color: THEME.importedLight,
              }}
            >
              + Importar
            </button>
          )}

          {summary.availability === 'disconnected' &&
            !summary.requiresModelDownload && (
              <button
                type="button"
                onClick={() => onConnectProvider(summary.providerId)}
                className="px-1.5 py-0.5 rounded border text-[9px] font-semibold"
                style={{
                  backgroundColor: 'rgba(201, 162, 91, 0.12)',
                  borderColor: THEME.warningAmber,
                  color: THEME.warningAmber,
                }}
              >
                Conectar
              </button>
            )}

          {summary.isLocalHttpServer && (
            <button
              type="button"
              title="Configurar URL del servidor local"
              onClick={onOpenPreferences}
              className="p-0.5 rounded border"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              <Settings size={10} />
            </button>
          )}

          {summary.availability !== 'available' &&
            summary.requiresModelDownload && (
              <button
                type="button"
                onClick={onOpenProvidersModal}
                className="px-1.5 py-0.5 rounded border text-[9px] font-semibold"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderStrong,
                  color: THEME.warningAmber,
                }}
              >
                Configurar
              </button>
            )}
        </div>
      </div>
    );
  };
  void renderProviderSummaryBar;

  const renderOrganizationSubbar = () => {
    if (filters.scope !== 'folders' && filters.scope !== 'collections') {
      return null;
    }
    const isFolders = filters.scope === 'folders';
    const items = isFolders ? snapshot.folders : snapshot.collections;
    const selectedId = isFolders
      ? filters.selectedFolderId
      : filters.selectedCollectionId;

    const handleCreate = () => {
      const name = newOrgName.trim();
      if (!name) return;
      const created = isFolders
        ? store.createFolder(name)
        : store.createCollection(name);
      if (created) {
        setNewOrgName('');
        updateFilters(
          isFolders
            ? { selectedFolderId: created.id }
            : { selectedCollectionId: created.id },
        );
        onNotify?.(
          `${isFolders ? 'Carpeta' : 'Colección'} creada: «${created.name}».`,
          'ok',
        );
      }
    };

    const handleConfirmRename = (id: string) => {
      const clean = renameOrgDraft.trim();
      if (!clean) {
        setRenamingOrgId(null);
        return;
      }
      if (isFolders) {
        store.renameFolder(id, clean);
      } else {
        store.renameCollection(id, clean);
      }
      setRenamingOrgId(null);
    };

    const handleDelete = (id: string, name: string) => {
      if (isFolders) {
        store.deleteFolder(id);
        if (filters.selectedFolderId === id) {
          updateFilters({ selectedFolderId: null });
        }
      } else {
        store.deleteCollection(id);
        if (filters.selectedCollectionId === id) {
          updateFilters({ selectedCollectionId: null });
        }
      }
      onNotify?.(
        `${isFolders ? 'Carpeta' : 'Colección'} eliminada: «${name}».`,
        'ok',
      );
    };

    return (
      <div
        className="mx-2 mb-1.5 rounded-md border p-2 flex flex-col gap-1.5 shrink-0"
        style={{
          backgroundColor: THEME.bgDeep,
          borderColor: THEME.borderSubtle,
        }}
      >
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={newOrgName}
            onChange={(e) => setNewOrgName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreate();
            }}
            placeholder={
              isFolders
                ? 'Nueva carpeta (ej. Protagonistas)...'
                : 'Nueva colección (ej. Escena 1)...'
            }
            aria-label={
              isFolders ? 'Nombre de nueva carpeta' : 'Nombre de nueva colección'
            }
            className="flex-1 min-w-0 rounded border px-2 py-1 text-[11px] focus:outline-none"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderSubtle,
              color: THEME.textPrimary,
            }}
          />
          <button
            type="button"
            onClick={handleCreate}
            disabled={!newOrgName.trim()}
            className="px-2 py-1 rounded text-[10px] font-bold shrink-0 disabled:opacity-40"
            style={{
              backgroundColor: THEME.accentPrimary,
              color: THEME.bgDeep,
            }}
          >
            + Crear
          </button>
        </div>

        {items.length === 0 ? (
          <div className="text-[10px]" style={{ color: THEME.textMuted }}>
            {isFolders
              ? 'Aún no hay carpetas. Crea una y asigna voces desde Vista detallada.'
              : 'Aún no hay colecciones. Una misma voz puede pertenecer a varias colecciones.'}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() =>
                updateFilters(
                  isFolders
                    ? { selectedFolderId: null }
                    : { selectedCollectionId: null },
                )
              }
              className="px-2 py-0.5 rounded border text-[10px] font-medium"
              style={{
                backgroundColor:
                  selectedId === null ? THEME.accentTint : THEME.bgSurface,
                borderColor:
                  selectedId === null
                    ? THEME.accentPrimary
                    : THEME.borderSubtle,
                color:
                  selectedId === null ? THEME.accentLight : THEME.textSecondary,
              }}
            >
              Todas ({items.length})
            </button>

            {items.map((item) => {
              const active = selectedId === item.id;
              const isRenaming = renamingOrgId === item.id;
              if (isRenaming) {
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-1 rounded border px-1 py-0.5"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.accentPrimary,
                    }}
                  >
                    <input
                      type="text"
                      autoFocus
                      value={renameOrgDraft}
                      onChange={(e) => setRenameOrgDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleConfirmRename(item.id);
                        if (e.key === 'Escape') setRenamingOrgId(null);
                      }}
                      className="w-24 bg-transparent text-[10px] focus:outline-none"
                      style={{ color: THEME.textPrimary }}
                    />
                    <button
                      type="button"
                      onClick={() => handleConfirmRename(item.id)}
                      className="text-[9px] font-bold px-1 rounded"
                      style={{
                        backgroundColor: THEME.accentPrimary,
                        color: THEME.bgDeep,
                      }}
                    >
                      OK
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={item.id}
                  className="inline-flex items-center rounded border overflow-hidden"
                  style={{
                    backgroundColor: active ? THEME.accentTint : THEME.bgSurface,
                    borderColor: active
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                  }}
                >
                  <button
                    type="button"
                    title="Clic para filtrar · Doble clic para renombrar"
                    onClick={() =>
                      updateFilters(
                        isFolders
                          ? { selectedFolderId: active ? null : item.id }
                          : { selectedCollectionId: active ? null : item.id },
                      )
                    }
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setRenamingOrgId(item.id);
                      setRenameOrgDraft(item.name);
                    }}
                    className="px-2 py-0.5 text-[10px] font-medium flex items-center gap-1"
                    style={{
                      color: active ? THEME.accentLight : THEME.textSecondary,
                    }}
                  >
                    <IconFolder size={10} />
                    <span className="max-w-[110px] truncate">{item.name}</span>
                    <span
                      className="font-mono text-[9px]"
                      style={{ color: THEME.textMuted }}
                    >
                      ({item.voiceIds.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    title="Renombrar"
                    aria-label="Renombrar"
                    onClick={() => {
                      setRenamingOrgId(item.id);
                      setRenameOrgDraft(item.name);
                    }}
                    className="px-1 py-0.5 text-[9px] border-l hover:opacity-80"
                    style={{
                      borderColor: THEME.borderSubtle,
                      color: THEME.textMuted,
                    }}
                  >
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    title="Eliminar"
                    onClick={() => handleDelete(item.id, item.name)}
                    className="px-1 py-0.5 text-[10px] border-l hover:opacity-80"
                    style={{
                      borderColor: THEME.borderSubtle,
                      color: THEME.dangerRed,
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderFiltersPanel = () => {
    if (!showFilters) return null;

    const toggleTag = (tag: string) => {
      const lower = tag.toLowerCase();
      const exists = filters.selectedTags.some((t) => t.toLowerCase() === lower);
      updateFilters({
        selectedTags: exists
          ? filters.selectedTags.filter((t) => t.toLowerCase() !== lower)
          : [...filters.selectedTags, tag],
      });
    };

    return (
      <div
        className="mx-2 mb-1.5 rounded-md border p-2 flex flex-col gap-2 shrink-0 text-[10px]"
        style={{
          backgroundColor: THEME.bgDeep,
          borderColor: THEME.borderSubtle,
        }}
      >
        {/* Row 1: Engine, Language, Accent, Availability */}
        <div
          className={`grid gap-1.5 ${
            isExpanded ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1'
          }`}
        >
          <select
            aria-label="Filtrar por motor de origen"
            value={filters.providerId ?? ''}
            onChange={(e) =>
              updateFilters({ providerId: e.target.value || null })
            }
            className="rounded border px-1.5 py-1 text-[11px]"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: filters.providerId
                ? THEME.accentPrimary
                : THEME.borderSubtle,
              color: THEME.textPrimary,
            }}
          >
            <option value="">Todos los motores</option>
            {snapshot.facets.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.count})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por idioma documentado"
            value={filters.language ?? ''}
            onChange={(e) =>
              updateFilters({ language: e.target.value || null })
            }
            className="rounded border px-1.5 py-1 text-[11px]"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: filters.language
                ? THEME.accentPrimary
                : THEME.borderSubtle,
              color: THEME.textPrimary,
            }}
          >
            <option value="">Todos los idiomas</option>
            {snapshot.facets.languages.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label} ({l.count})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por acento documentado"
            value={filters.accent ?? ''}
            onChange={(e) =>
              updateFilters({ accent: e.target.value || null })
            }
            className="rounded border px-1.5 py-1 text-[11px]"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: filters.accent
                ? THEME.accentPrimary
                : THEME.borderSubtle,
              color: THEME.textPrimary,
            }}
          >
            <option value="">
              {snapshot.facets.accents.length > 0
                ? 'Todos los acentos'
                : 'Sin acentos documentados'}
            </option>
            {snapshot.facets.accents.map((a) => (
              <option key={a.value} value={a.value}>
                {a.value} ({a.count})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por disponibilidad"
            value={filters.availability}
            onChange={(e) =>
              updateFilters({
                availability: e.target.value as EngineAvailabilityState | 'all',
              })
            }
            className="rounded border px-1.5 py-1 text-[11px]"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor:
                filters.availability !== 'all'
                  ? THEME.accentPrimary
                  : THEME.borderSubtle,
              color: THEME.textPrimary,
            }}
          >
            <option value="all">Disponibilidad: Todas</option>
            <option value="available">{ENGINE_STATE_LABELS.available}</option>
            <option value="not_installed">
              {ENGINE_STATE_LABELS.not_installed}
            </option>
            <option value="disconnected">
              {ENGINE_STATE_LABELS.disconnected}
            </option>
          </select>
        </div>

        {/* Row 2: Capability combinable toggle pills */}
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              {
                key: 'onlyWavExportable',
                label: 'Exportable WAV (PCM)',
                checked: filters.onlyWavExportable,
              },
              {
                key: 'onlyWithSample',
                label: 'Con muestra almacenada',
                checked: filters.onlyWithSample,
              },
              {
                key: 'onlyTextSynthesis',
                label: 'Síntesis desde texto',
                checked: filters.onlyTextSynthesis,
              },
              {
                key: 'onlyDspSupported',
                label: 'Acepta efectos',
                checked: filters.onlyDspSupported,
              },
            ] as const
          ).map((cap) => (
            <button
              key={cap.key}
              type="button"
              onClick={() => updateFilters({ [cap.key]: !cap.checked })}
              className="px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors"
              style={{
                backgroundColor: cap.checked
                  ? THEME.accentTint
                  : THEME.bgSurface,
                borderColor: cap.checked
                  ? THEME.accentPrimary
                  : THEME.borderSubtle,
                color: cap.checked ? THEME.accentLight : THEME.textSecondary,
              }}
            >
              {cap.label}
            </button>
          ))}
        </div>

        {/* Row 3: Tag filter chips */}
        {snapshot.facets.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span
              className="text-[9px] uppercase font-mono mr-0.5"
              style={{ color: THEME.textMuted }}
            >
              Etiquetas:
            </span>
            {snapshot.facets.tags.slice(0, isExpanded ? 18 : 10).map((t) => {
              const active = filters.selectedTags.some(
                (st) => st.toLowerCase() === t.value.toLowerCase(),
              );
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => toggleTag(t.value)}
                  className="px-1.5 py-0.5 rounded-full border text-[9px] font-mono"
                  style={{
                    backgroundColor: active ? THEME.accentTint : THEME.bgPanel,
                    borderColor: active
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                    color: active ? THEME.accentLight : THEME.textSecondary,
                  }}
                >
                  #{t.value} ({t.count})
                </button>
              );
            })}
          </div>
        )}

        {/* Row 4: Sorting + Clear Filters */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 border-t" style={{ borderColor: THEME.borderSubtle }}>
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <span
              className="text-[9px] font-mono uppercase shrink-0"
              style={{ color: THEME.textMuted }}
            >
              Orden:
            </span>
            <select
              aria-label="Ordenar voces por"
              value={filters.sortBy}
              onChange={(e) =>
                updateFilters({
                  sortBy: e.target.value as VoiceLibrarySortField,
                })
              }
              className="rounded border px-1.5 py-0.5 text-[10px] min-w-0 flex-1"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              title={
                filters.sortDir === 'asc'
                  ? 'Orden ascendente (clic para invertir)'
                  : 'Orden descendente (clic para invertir)'
              }
              onClick={() =>
                updateFilters({
                  sortDir: filters.sortDir === 'asc' ? 'desc' : 'asc',
                })
              }
              className="px-1.5 py-0.5 rounded border font-mono text-[10px] shrink-0"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            >
              {filters.sortDir === 'asc' ? '↑ A–Z' : '↓ Z–A'}
            </button>
          </div>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0"
              style={{
                backgroundColor: 'rgba(196, 102, 102, 0.12)',
                borderColor: THEME.dangerRed,
                color: THEME.dangerRed,
              }}
            >
              Limpiar filtros ({activeFilterCount})
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderCompactRow = (voice: VoiceResource) => {
    const isSelected = activeVoiceStableId === voice.id;
    const isPlaying = playingVoiceStableId === voice.id;
    const isCompared = compareSet.has(voice.id);
    const hasSample = Boolean(voice.sampleAudio);
    const isLiveOsPreview =
      !hasSample &&
      voice.availability === 'available' &&
      !voice.capabilities.outputsPcmBuffer;
    const canAuditionDirect = hasSample || isLiveOsPreview;
    const isRenamingThis =
      voice.isImportedSample && renamingSampleId === voice.voiceId;

    const playTitle = isPlaying
      ? 'Detener audición'
      : hasSample
        ? `Escuchar muestra guardada (${voice.sampleAudio?.fileName})`
        : isLiveOsPreview
          ? 'Vista previa en vivo del sistema (sin audio guardado)'
          : 'Sin muestra guardada · Cambia a Vista detallada para adjuntar un audio local';

    return (
      <div
        key={voice.id}
        role="button"
        tabIndex={0}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            toggleVoiceSelection(voice.id);
            return;
          }
          if (!isRenamingThis) onSelectVoice(voice);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setVoiceContextMenu({ voice, x: e.clientX, y: e.clientY });
        }}
        onKeyDown={(e) => {
          if (isRenamingThis) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onSelectVoice(voice);
          }
        }}
        className="group flex items-center justify-between gap-3 rounded-[5px] px-3 py-2.5 cursor-pointer transition-colors hover:bg-[#1A1E24]"
        style={{
          backgroundColor: isSelected
            ? '#202923'
            : selectedVoiceIds.has(voice.id)
              ? '#1C2228'
              : 'transparent',
          borderLeft: isSelected
            ? `2px solid ${THEME.accentPrimary}`
            : '2px solid transparent',
        }}
      >
        {/* Left: Play Sample + Name + Origin/Language */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            title={playTitle}
            aria-label={`Audicionar ${voice.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onPlayVoiceSample(voice);
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors hover:bg-[#262C34]"
            style={{
              backgroundColor: isPlaying ? '#242E27' : '#1E2228',
              color: isPlaying
                ? THEME.accentLight
                : canAuditionDirect
                  ? '#ECEFF3'
                  : '#6D7684',
              opacity: canAuditionDirect ? 1 : 0.5,
            }}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} className="translate-x-[1px]" />}
          </button>

          <div className="min-w-0 flex-1">
            {isRenamingThis ? (
              <div
                className="flex items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  autoFocus
                  value={renameSampleDraft}
                  onChange={(e) => setRenameSampleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && onRenameImportedSample) {
                      void onRenameImportedSample(voice.voiceId, renameSampleDraft).then(() =>
                        setRenamingSampleId(null),
                      );
                    } else if (e.key === 'Escape') {
                      setRenamingSampleId(null);
                    }
                  }}
                  className="w-full min-w-0 rounded-[4px] border px-2 py-1 text-[13px] focus:outline-none"
                  style={{
                    backgroundColor: '#101215',
                    borderColor: THEME.accentPrimary,
                    color: '#E6EAEF',
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (onRenameImportedSample) {
                      void onRenameImportedSample(voice.voiceId, renameSampleDraft).then(() =>
                        setRenamingSampleId(null),
                      );
                    }
                  }}
                  className="px-2.5 py-1 rounded-[4px] text-[12px] font-medium shrink-0"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    color: '#0F1410',
                  }}
                >
                  OK
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="text-[14px] font-medium truncate"
                  style={{ color: isSelected ? '#ECEFF3' : '#DCE1E8' }}
                >
                  {voice.name}
                </span>
                {voice.isFavorite && (
                  <Star size={12} fill={THEME.warningAmber} style={{ color: THEME.warningAmber }} className="shrink-0" />
                )}
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[12px] truncate mt-0.5" style={{ color: 'var(--vf-text-secondary)' }}>
              <span className="truncate">{voice.sourceEngine.providerName}</span>
              {(voice.languageLabel || voice.language) && (
                <span>· {voice.languageLabel ?? voice.language}</span>
              )}
              {voice.lastUsedAt && filters.scope === 'recents' && (
                <span>· {formatShortTime(voice.lastUsedAt, locale)}</span>
              )}
            </div>
          </div>
        </div>

        {/* Right: Single calm status dot + `⋯` menu (all secondary actions inside) */}
        <div className="flex items-center gap-2 shrink-0">
          {renderAvailabilityDot(voice.availability)}
          <StudioMoreMenu
            ariaLabel={tr(`Opciones de ${voice.name}`, `Options for ${voice.name}`, `${voice.name} 选项`, `${voice.name} のオプション`, `${voice.name} 옵션`, `Действия: ${voice.name}`)}
            items={[
              {
                id: 'use',
                label: t('vp.selectVoice'),
                onSelect: () => onSelectVoice(voice),
              },
              {
                id: 'play',
                label: isPlaying ? t('gen.stopSample') : t('gen.playSample'),
                onSelect: () => onPlayVoiceSample(voice),
              },
              {
                id: 'fav',
                label: voice.isFavorite ? t('vp.favRemove') : t('vp.favAdd'),
                onSelect: () => store.toggleFavorite(voice.id),
              },
              {
                id: 'cmp',
                label: isCompared
                  ? tr('Quitar del comparador', 'Remove from comparator', '从对比中移除', '比較から外す', '비교에서 제거', 'Убрать из сравнения')
                  : tr('Añadir al comparador', 'Add to comparator', '加入对比', '比較に追加', '비교에 추가', 'Добавить к сравнению'),
                onSelect: () => handleToggleCompare(voice),
              },
              { id: 'sep1', separator: true },
              {
                id: 'attach',
                label: t('cmp.attachLocal'),
                onSelect: () => triggerAttachSamplePicker(voice),
              },
              ...(hasActiveClipPcm
                ? [
                    {
                      id: 'save_clip',
                      label: t('cmp.saveCurrentClip'),
                      onSelect: () => void onSaveActiveClipAsSample(voice),
                    },
                  ]
                : []),
              ...(voice.sampleAudio?.userAttached
                ? [
                    {
                      id: 'detach',
                      label: tr('Quitar muestra adjunta', 'Remove attached sample', '移除附加样本', '添付サンプルを外す', '첨부 샘플 제거', 'Убрать образец'),
                      onSelect: () => void onDetachSample(voice),
                    },
                  ]
                : []),
              ...(voice.isImportedSample && onRenameImportedSample
                ? [
                    {
                      id: 'rename',
                      label: tr('Renombrar muestra', 'Rename sample', '重命名样本', 'サンプル名を変更', '샘플 이름 변경', 'Переименовать образец'),
                      onSelect: () => {
                        setRenamingSampleId(voice.voiceId);
                        setRenameSampleDraft(voice.name);
                        store.setViewMode('compact');
                      },
                    },
                  ]
                : []),
              ...(voice.isImportedSample && onRemoveImportedSample
                ? [
                    { id: 'sep2', separator: true },
                    {
                      id: 'del',
                      label: tr('Eliminar muestra', 'Delete sample', '删除样本', 'サンプルを削除', '샘플 삭제', 'Удалить образец'),
                      danger: true,
                      onSelect: () => void onRemoveImportedSample(voice.voiceId),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </div>
    );
  };

  const renderDetailedCard = (voice: VoiceResource) => {
    const isSelected = activeVoiceStableId === voice.id;
    const isPlaying = playingVoiceStableId === voice.id;
    const isCompared = compareSet.has(voice.id);
    const availStyle = formatEngineStateStyle(voice.availability);
    const hasSample = Boolean(voice.sampleAudio);
    const isLiveOsPreview =
      !hasSample &&
      voice.availability === 'available' &&
      !voice.capabilities.outputsPcmBuffer;
    const tagDraft = tagInputByVoice[voice.id] ?? '';
    const genderLabel = formatGenderLabel(voice.vocalCharacteristics.gender, locale);
    const isEditingNote = editingNoteVoiceId === voice.id;

    const handleAddTag = () => {
      const clean = tagDraft.trim();
      if (!clean) return;
      if (store.addCustomTag(voice.id, clean)) {
        setTagInputByVoice((prev) => ({ ...prev, [voice.id]: '' }));
      }
    };

    return (
      <div
        key={voice.id}
        className="border p-2 flex flex-col gap-2 transition-colors"
        style={{
          backgroundColor: isSelected
            ? voice.isImportedSample
              ? 'rgba(111, 147, 168, 0.10)'
              : THEME.accentTint
            : THEME.bgSurface,
          borderColor: isSelected
            ? voice.isImportedSample
              ? THEME.importedSlate
              : THEME.accentPrimary
            : THEME.borderSubtle,
          borderRadius: '2px',
        }}
      >
        {/* Card Header */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onPlayVoiceSample(voice)}
              title={
                hasSample
                  ? 'Reproducir muestra almacenada sin inicializar modelos'
                  : isLiveOsPreview
                    ? 'Vista previa en vivo del sistema'
                    : 'Sin muestra almacenada'
              }
              aria-label={`Audicionar ${voice.name}`}
              className="w-8 h-8 rounded-full border flex items-center justify-center shrink-0 mt-0.5"
              style={{
                backgroundColor: isPlaying
                  ? THEME.accentPrimary
                  : hasSample
                    ? THEME.importedTint
                    : THEME.bgDeep,
                borderColor: isPlaying
                  ? THEME.accentLight
                  : hasSample
                    ? THEME.importedLight
                    : THEME.borderStrong,
                color: isPlaying
                  ? THEME.bgDeep
                  : hasSample
                    ? THEME.importedLight
                    : isLiveOsPreview
                      ? THEME.accentLight
                      : THEME.textMuted,
              }}
            >
              {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="text-xs sm:text-sm font-bold truncate"
                  style={{ color: THEME.textPrimary }}
                >
                  {voice.name}
                </span>
                <span
                  className="text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0"
                  style={{
                    backgroundColor: availStyle.bg,
                    borderColor: availStyle.border,
                    color: availStyle.color,
                  }}
                >
                  {availStyle.label}
                </span>
              </div>
              <div
                className="text-[9px] font-mono truncate mt-0.5"
                style={{ color: THEME.textMuted }}
                title={`Identificador estable: ${voice.id}`}
              >
                ID: {voice.id}
              </div>
            </div>
          </div>

          {/* Right quick actions */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              title={
                voice.isFavorite ? 'Quitar de favoritos' : 'Marcar favorito'
              }
              onClick={() => store.toggleFavorite(voice.id)}
              className="w-7 h-7 rounded border flex items-center justify-center"
              style={{
                backgroundColor: voice.isFavorite
                  ? 'rgba(201, 162, 91, 0.14)'
                  : THEME.bgDeep,
                borderColor: voice.isFavorite
                  ? THEME.warningAmber
                  : THEME.borderSubtle,
                color: voice.isFavorite ? THEME.warningAmber : THEME.textMuted,
              }}
            >
              <Star
                size={12}
                fill={voice.isFavorite ? THEME.warningAmber : 'none'}
              />
            </button>

            <button
              type="button"
              onClick={() => handleToggleCompare(voice)}
              className="px-2.5 h-8 rounded-[5px] border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: isCompared
                  ? THEME.accentPrimary
                  : THEME.bgDeep,
                borderColor: isCompared
                  ? THEME.accentLight
                  : THEME.borderSubtle,
                color: isCompared ? THEME.accentTextOn : THEME.textSecondary,
              }}
            >
              <IconCompare size={12} />
              <span>{isCompared ? 'En comparador' : 'Comparar'}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectVoice(voice)}
              className="px-2.5 h-8 rounded-[5px] text-[11.5px] font-semibold cursor-pointer"
              style={{
                backgroundColor: isSelected
                  ? THEME.accentTint
                  : THEME.accentPrimary,
                color: isSelected ? THEME.accentLight : THEME.accentTextOn,
              }}
            >
              {isSelected ? 'Activa' : 'Usar'}
            </button>
          </div>
        </div>

        {/* Structured Technical Metadata Grid (STRICTLY DOCUMENTED — NEVER INVENTED) */}
        <div
          className="rounded border p-2 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[10px]"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
          }}
        >
          <div className="flex justify-between gap-2 min-w-0">
            <span style={{ color: THEME.textMuted }}>Motor:</span>
            <span
              className="font-mono truncate text-right"
              style={{ color: THEME.textPrimary }}
            >
              {voice.sourceEngine.providerName}
            </span>
          </div>
          <div className="flex justify-between gap-2 min-w-0">
            <span style={{ color: THEME.textMuted }}>Modelo:</span>
            <span
              className="font-mono truncate text-right"
              style={{
                color: voice.modelId ? THEME.textPrimary : THEME.textMuted,
              }}
              title={voice.modelId ?? 'No documentado'}
            >
              {voice.modelId ?? 'No documentado'}
            </span>
          </div>
          <div className="flex justify-between gap-2 min-w-0">
            <span style={{ color: THEME.textMuted }}>Idioma:</span>
            <span
              className="font-mono truncate text-right"
              style={{
                color: voice.language ? THEME.accentLight : THEME.textMuted,
              }}
            >
              {voice.languageLabel ?? voice.language ?? 'No documentado'}
            </span>
          </div>
          <div className="flex justify-between gap-2 min-w-0">
            <span style={{ color: THEME.textMuted }}>Acento:</span>
            <span
              className="font-mono truncate text-right"
              style={{
                color: voice.accent ? THEME.textPrimary : THEME.textMuted,
              }}
            >
              {voice.accent ?? 'No documentado'}
            </span>
          </div>
          <div className="flex justify-between gap-2 min-w-0">
            <span style={{ color: THEME.textMuted }}>Licencia:</span>
            <span
              className="font-mono truncate text-right"
              style={{
                color: voice.license ? THEME.textPrimary : THEME.textMuted,
              }}
            >
              {voice.license ?? 'No documentada'}
            </span>
          </div>
          <div className="flex justify-between gap-2 min-w-0">
            <span style={{ color: THEME.textMuted }}>Frecuencia:</span>
            <span
              className="font-mono truncate text-right"
              style={{
                color: voice.capabilities.sampleRate
                  ? THEME.textPrimary
                  : THEME.textMuted,
              }}
            >
              {formatKhz(voice.capabilities.sampleRate, locale)}
            </span>
          </div>
        </div>

        {/* Vocal Characteristics + User Notes */}
        <div className="flex flex-col gap-1 text-[10px]">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span style={{ color: THEME.textMuted }}>
              Características:{' '}
              <strong style={{ color: THEME.textSecondary }}>
                {[
                  genderLabel,
                  voice.vocalCharacteristics.timbre,
                  voice.vocalCharacteristics.style,
                  voice.vocalCharacteristics.pitchProfile,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'No documentadas'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingNoteVoiceId(isEditingNote ? null : voice.id);
                setNoteDraft(voice.vocalCharacteristics.notes ?? '');
              }}
              className="text-[9px] font-mono px-1.5 py-0.5 rounded border"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              {voice.vocalCharacteristics.notes ? 'Editar nota' : '+ Nota'}
            </button>
          </div>

          {!isEditingNote && voice.vocalCharacteristics.notes && (
            <div
              className="rounded px-2 py-1 text-[10px] italic"
              style={{
                backgroundColor: THEME.bgDeep,
                color: THEME.textSecondary,
              }}
            >
              {voice.vocalCharacteristics.notes}
            </div>
          )}

          {isEditingNote && (
            <div className="flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    store.setUserNotes(voice.id, noteDraft);
                    setEditingNoteVoiceId(null);
                  } else if (e.key === 'Escape') {
                    setEditingNoteVoiceId(null);
                  }
                }}
                placeholder="Nota técnica o de personaje..."
                className="flex-1 min-w-0 rounded border px-2 py-0.5 text-[10px] focus:outline-none"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.accentPrimary,
                  color: THEME.textPrimary,
                }}
              />
              <button
                type="button"
                onClick={() => {
                  store.setUserNotes(voice.id, noteDraft);
                  setEditingNoteVoiceId(null);
                }}
                className="px-2 py-0.5 rounded text-[10px] font-bold"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
                OK
              </button>
            </div>
          )}
        </div>

        {/* Capabilities Badges */}
        <div className="flex flex-wrap gap-1">
          {voice.capabilities.outputsPcmBuffer && (
            <span
              className="text-[9px] px-1.5 py-0.5 rounded border"
              style={{
                backgroundColor: 'rgba(126, 154, 132, 0.14)',
                borderColor: THEME.accentMuted,
                color: THEME.accentLight,
              }}
            >
              Audio editable
            </span>
          )}
          {voice.capabilities.supportsWavExport && (
            <span
              className="text-[9px] font-mono px-1.5 py-0.5 rounded border"
              style={{
                backgroundColor: 'rgba(126, 154, 132, 0.14)',
                borderColor: THEME.accentMuted,
                color: THEME.accentLight,
              }}
            >
              WAV
            </span>
          )}
          {voice.capabilities.supportsDspProcessing && (
            <span
              className="text-[9px] px-1.5 py-0.5 rounded border"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              Acepta efectos
            </span>
          )}
          <span
            className="text-[9px] font-mono px-1.5 py-0.5 rounded border"
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: THEME.borderSubtle,
              color: voice.capabilities.generatesSpeechFromText
                ? THEME.textSecondary
                : THEME.warningAmber,
            }}
          >
            {voice.capabilities.generatesSpeechFromText
              ? 'Texto → Voz'
              : 'Sin síntesis desde texto'}
          </span>
          {voice.capabilities.requiresModelDownload && (
            <span
              className="text-[9px] font-mono px-1.5 py-0.5 rounded border"
              style={{
                backgroundColor: 'rgba(201, 162, 91, 0.1)',
                borderColor: 'rgba(201, 162, 91, 0.4)',
                color: THEME.warningAmber,
              }}
            >
              Descarga bajo demanda
            </span>
          )}
        </div>

        {/* Tags + Inline Add Custom Tag */}
        <div className="flex flex-wrap items-center gap-1">
          {voice.providerTags.map((t) => (
            <span
              key={`pt_${t}`}
              className="text-[9px] font-mono px-1.5 py-0.5 rounded-full border"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textMuted,
              }}
            >
              #{t}
            </span>
          ))}
          {voice.customTags.map((t) => (
            <span
              key={`ct_${t}`}
              className="inline-flex items-center gap-1 text-[9px] font-mono px-1.5 py-0.5 rounded-full border"
              style={{
                backgroundColor: THEME.accentTint,
                borderColor: THEME.accentMuted,
                color: THEME.accentLight,
              }}
            >
              <span>#{t}</span>
              <button
                type="button"
                aria-label={`Quitar etiqueta ${t}`}
                onClick={() => store.removeCustomTag(voice.id, t)}
                className="hover:opacity-75"
              >
                ×
              </button>
            </span>
          ))}
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              value={tagDraft}
              onChange={(e) =>
                setTagInputByVoice((prev) => ({
                  ...prev,
                  [voice.id]: e.target.value,
                }))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddTag();
              }}
              placeholder="+ Etiqueta"
              aria-label={`Añadir etiqueta a ${voice.name}`}
              className="w-20 rounded border px-1.5 py-0.5 text-[9px] font-mono focus:outline-none"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />
            {tagDraft.trim() && (
              <button
                type="button"
                onClick={handleAddTag}
                className="px-1.5 py-0.5 rounded text-[9px] font-bold"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
                +
              </button>
            )}
          </div>
        </div>

        {/* Folder & Collection Assignment */}
        {(snapshot.folders.length > 0 || snapshot.collections.length > 0) && (
          <div
            className="flex flex-wrap items-center gap-1 pt-1 border-t text-[9px]"
            style={{ borderColor: THEME.borderSubtle }}
          >
            {snapshot.folders.map((folder) => {
              const inFolder = voice.folderIds.includes(folder.id);
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => store.toggleVoiceInFolder(voice.id, folder.id)}
                  className="px-1.5 py-0.5 rounded border flex items-center gap-1"
                  style={{
                    backgroundColor: inFolder
                      ? THEME.accentTint
                      : THEME.bgDeep,
                    borderColor: inFolder
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                    color: inFolder ? THEME.accentLight : THEME.textMuted,
                  }}
                >
                  <IconFolder size={9} />
                  <span>{folder.name}</span>
                </button>
              );
            })}
            {snapshot.collections.map((col) => {
              const inCol = voice.collectionIds.includes(col.id);
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() =>
                    store.toggleVoiceInCollection(voice.id, col.id)
                  }
                  className="px-1.5 py-0.5 rounded border"
                  style={{
                    backgroundColor: inCol ? THEME.importedTint : THEME.bgDeep,
                    borderColor: inCol
                      ? THEME.importedSlate
                      : THEME.borderSubtle,
                    color: inCol ? THEME.importedLight : THEME.textMuted,
                  }}
                >
                  [{col.name}]
                </button>
              );
            })}
          </div>
        )}

        {/* Real Stored Sample Audio Block (ZERO neural downloads!) */}
        <div
          className="rounded border p-2 flex flex-col gap-1.5 text-[10px]"
          style={{
            backgroundColor: hasSample ? THEME.importedTint : THEME.bgDeep,
            borderColor: hasSample ? THEME.importedBorder : THEME.borderSubtle,
          }}
        >
          {voice.sampleAudio ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <IconWaveform size={11} />
                  <span
                    className="font-semibold truncate"
                    style={{ color: THEME.importedLight }}
                    title={voice.sampleAudio.fileName}
                  >
                    Muestra: {voice.sampleAudio.fileName}
                  </span>
                </div>
                <span
                  className="text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.importedBorder,
                    color: THEME.importedLight,
                  }}
                >
                  {voice.sampleAudio.origin === 'generated'
                    ? 'Generada'
                    : 'Importada'}
                </span>
              </div>
              <div
                className="flex flex-wrap items-center justify-between gap-2 font-mono text-[9px]"
                style={{ color: THEME.textSecondary }}
              >
                <span>
                  {formatNumber(voice.sampleAudio.durationSec, { maximumFractionDigits: 1 })} s ·{' '}
                  {formatKhz(voice.sampleAudio.sampleRate, locale)}
                </span>
                {typeof voice.sampleAudio.peakDbfs === 'number' && (
                  <span>
                    Pico {voice.sampleAudio.peakDbfs.toFixed(1)} dBFS
                    {typeof voice.sampleAudio.rmsDbfs === 'number'
                      ? ` · RMS ${voice.sampleAudio.rmsDbfs.toFixed(1)} dBFS`
                      : ''}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => onPlayVoiceSample(voice)}
                  className="h-7 px-2.5 rounded-[5px] text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer"
                  style={{
                    backgroundColor: THEME.importedSlate,
                    color: THEME.accentTextOn,
                  }}
                >
                  {isPlaying ? <Pause size={11} /> : <Play size={11} />}
                  <span>
                    {isPlaying ? 'Detener' : 'Reproducir muestra'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerAttachSamplePicker(voice)}
                  className="h-7 px-2.5 rounded-[5px] border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgPanel,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  <IconUpload size={11} />
                  <span>Reemplazar</span>
                </button>
                {voice.sampleAudio.userAttached && (
                  <button
                    type="button"
                    onClick={() => void onDetachSample(voice)}
                    className="h-7 px-2.5 rounded-[5px] border text-[11.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.dangerRed,
                    }}
                  >
                    Quitar muestra
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span style={{ color: THEME.textMuted }}>
                  Sin muestra almacenada
                </span>
                {isLiveOsPreview && (
                  <button
                    type="button"
                    onClick={() => onPlayVoiceSample(voice)}
                    className="text-[9px] font-mono px-1.5 py-0.5 rounded border"
                    style={{
                      backgroundColor: THEME.bgSurface,
                      borderColor: THEME.borderStrong,
                      color: THEME.accentLight,
                    }}
                  >
                    {isPlaying
                      ? 'Detener vista previa'
                      : 'Vista previa en vivo del sistema'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerAttachSamplePicker(voice)}
                  className="h-7 px-2.5 rounded-[5px] border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.importedBorder,
                    color: THEME.importedLight,
                  }}
                >
                  <IconUpload size={11} />
                  <span>Adjuntar muestra local</span>
                </button>
                {hasActiveClipPcm && (
                  <button
                    type="button"
                    onClick={() => void onSaveActiveClipAsSample(voice)}
                    className="h-7 px-2.5 rounded-[5px] border text-[11.5px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: THEME.bgSurface,
                      borderColor: THEME.accentMuted,
                      color: THEME.accentLight,
                    }}
                  >
                    Guardar clip actual como muestra
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Preserve Rename / Remove controls for DevelopmentAudioProvider imported samples */}
        {voice.isImportedSample &&
          (onRenameImportedSample || onRemoveImportedSample) && (
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              {onRenameImportedSample && (
                <button
                  type="button"
                  onClick={() => {
                    setRenamingSampleId(voice.voiceId);
                    setRenameSampleDraft(voice.name);
                    store.setViewMode('compact');
                  }}
                  className="text-[10px] px-2 py-0.5 rounded border"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  Renombrar muestra
                </button>
              )}
              {onRemoveImportedSample && (
                <button
                  type="button"
                  onClick={() => void onRemoveImportedSample(voice.voiceId)}
                  className="text-[10px] px-2 py-0.5 rounded border"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    color: THEME.dangerRed,
                  }}
                >
                  Eliminar muestra
                </button>
              )}
            </div>
          )}
      </div>
    );
  };

  return (
    <div
      className="flex flex-col h-full min-h-0 overflow-hidden transition-colors"
      style={{
        backgroundColor: isDragOver
          ? 'rgba(126, 154, 132, 0.14)'
          : THEME.bgPanel,
        boxShadow: isDragOver
          ? `inset 0 0 0 2px ${THEME.accentPrimary}`
          : undefined,
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          onDropAudioFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden input for attaching a real stored sample to any voice resource */}
      <input
        ref={attachFileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm,.aac,.opus"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetVoice = attachTargetVoiceRef.current;
          if (file && targetVoice) {
            void onAttachSampleFile(targetVoice, file);
          }
          e.target.value = '';
        }}
      />

      {/* CALM HEADER BAR */}
      <div className="px-4 sm:px-6 pt-4 pb-3 shrink-0 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2
              className="text-[15px] font-semibold truncate"
              style={{ color: '#E6EAEF' }}
            >
              {t('lib.tab.voices')}
            </h2>
            <span className="text-[12.5px] font-mono" style={{ color: '#7D8694' }}>
              {filteredVoices.length}/{snapshot.voices.length}
            </span>
            <InfoHint
              content={tr(
                'Haz clic en una voz para asignarla. Usa el menú ⋯ para adjuntar muestras locales, etiquetar o comparar voces.',
                'Click a voice to assign it. Use the ⋯ menu to attach local samples, tag, or compare voices.',
                '点击声音即可分配。使用 ⋯ 菜单可附加本地样本、添加标签或对比声音。',
                '音声をクリックして割り当てます。⋯ メニューからローカルサンプルの添付、タグ付け、比較が行えます。',
                '음성을 클릭하여 할당하세요. ⋯ 메뉴에서 로컬 샘플 첨부, 태그 추가 및 음성 비교를 할 수 있습니다.',
                'Нажмите на голос, чтобы назначить его. Через меню ⋯ можно прикрепить локальные образцы, добавить теги или сравнить голоса.',
              )}
            />
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onImportDevSamples}
              className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center gap-1.5 text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
            >
              <IconUpload size={13} />
              <span>{t('lib.importSample')}</span>
            </button>

            {snapshot.compareIds.length > 0 && (
              <button
                type="button"
                onClick={onOpenComparison}
                className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium cursor-pointer"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: '#0F1410',
                }}
              >
                {t('lib.compareBtn', { count: snapshot.compareIds.length })}
              </button>
            )}

            <StudioMoreMenu
              ariaLabel={tr('Más acciones de la biblioteca de voces', 'More voice library actions', '更多声音库操作', '音声ライブラリのその他操作', '음성 라이브러리 추가 작업', 'Другие действия библиотеки голосов')}
              items={[
                {
                  id: 'view_compact',
                  label: tr('Vista compacta', 'Compact view', '紧凑视图', 'コンパクト表示', '간단히 보기', 'Компактный вид'),
                  checked: snapshot.viewMode === 'compact',
                  onSelect: () => store.setViewMode('compact'),
                },
                {
                  id: 'view_detailed',
                  label: tr('Vista detallada (metadatos)', 'Detailed view (metadata)', '详细视图（元数据）', '詳細表示（メタデータ）', '자세히 보기 (메타데이터)', 'Подробный вид (метаданные)'),
                  checked: snapshot.viewMode === 'detailed',
                  onSelect: () => store.setViewMode('detailed'),
                },
                { id: 'sep1', separator: true },
                {
                  id: 'toggle_filters',
                  label: showFilters
                    ? tr('Ocultar filtros', 'Hide filters', '隐藏筛选', 'フィルターを隠す', '필터 숨기기', 'Скрыть фильтры')
                    : tr('Mostrar filtros', 'Show filters', '显示筛选', 'フィルターを表示', '필터 표시', 'Показать фильтры'),
                  checked: showFilters,
                  onSelect: () => setShowFilters((v) => !v),
                },
              ]}
            />
          </div>
        </div>

        {/* Search + Scope Tabs */}
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex-1 min-w-[200px] max-w-md flex items-center gap-2 rounded-[5px] px-3 py-2"
            style={{ backgroundColor: '#16191E' }}
          >
            <span style={{ color: '#7D8694' }}>
              <IconSearch size={14} />
            </span>
            <input
              type="text"
              value={filters.search}
              onChange={(e) => updateFilters({ search: e.target.value })}
              placeholder={t('lib.searchVoices')}
              aria-label={t('lib.searchVoices')}
              className="w-full min-w-0 bg-transparent text-[13.5px] focus:outline-none"
              style={{ color: '#E6EAEF' }}
            />
            {filters.search && (
              <button
                type="button"
                aria-label={t('common.clearSearch')}
                onClick={() => updateFilters({ search: '' })}
                className="text-[#7D8694] hover:text-[#ECEFF3] cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto touch-auto">
            {localizedScopeOptions.map((sc) => {
              const active = filters.scope === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => updateFilters({ scope: sc.id })}
                  className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors hover:text-[#ECEFF3] cursor-pointer"
                  style={{
                    backgroundColor: active ? '#212A24' : 'transparent',
                    color: active ? THEME.accentLight : '#8A93A0',
                  }}
                >
                  {sc.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Infrastructure provider strip consolidated inside Preferencias */}

      {/* Combinable Filters Drawer */}
      {renderFiltersPanel()}

      {/* Folders / Collections Subbar */}
      {renderOrganizationSubbar()}

      {/* Inline Bulk Action Bar when 1+ voices are selected */}
      {selectedVoiceIds.size > 0 && (
        <div
          className="mx-2 mb-1.5 border px-2 py-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] shrink-0"
          style={{
            backgroundColor: THEME.accentTint,
            borderColor: THEME.accentMuted,
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-bold" style={{ color: THEME.accentLight }}>
              {selectedVoiceIds.size} sel.
            </span>
            <button
              type="button"
              onClick={() => setSelectedVoiceIds(new Set())}
              className="underline text-[10px]"
              style={{ color: THEME.textSecondary }}
            >
              Limpiar
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const list = snapshot.voices.filter((v) =>
                  selectedVoiceIds.has(v.id),
                );
                const shouldFav = list.some((v) => !v.isFavorite);
                for (const v of list) {
                  if (v.isFavorite !== shouldFav) {
                    store.toggleFavorite(v.id);
                  }
                }
                onNotify?.(
                  shouldFav
                    ? `${list.length} voz(es) marcadas como favoritas.`
                    : `${list.length} voz(es) quitadas de favoritos.`,
                  'ok',
                );
              }}
              className="px-1.5 py-0.5 border font-semibold"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                borderRadius: '2px',
                color: THEME.warningAmber,
              }}
            >
              Favorito / Quitar
            </button>

            {snapshot.folders.length > 0 && (
              <select
                aria-label="Añadir voces seleccionadas a carpeta"
                value=""
                onChange={(e) => {
                  const fid = e.target.value;
                  if (!fid) return;
                  for (const vid of selectedVoiceIds) {
                    const v = snapshot.voices.find((x) => x.id === vid);
                    if (v && !v.folderIds.includes(fid)) {
                      store.toggleVoiceInFolder(vid, fid);
                    }
                  }
                  onNotify?.(
                    `${selectedVoiceIds.size} voz(es) añadidas a la carpeta.`,
                    'ok',
                  );
                }}
                className="border px-1 py-0.5 text-[10px] max-w-[115px]"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderStrong,
                  borderRadius: '2px',
                  color: THEME.textPrimary,
                }}
              >
                <option value="">Carpeta…</option>
                {snapshot.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}

            {snapshot.collections.length > 0 && (
              <select
                aria-label="Añadir voces seleccionadas a colección"
                value=""
                onChange={(e) => {
                  const cid = e.target.value;
                  if (!cid) return;
                  for (const vid of selectedVoiceIds) {
                    const v = snapshot.voices.find((x) => x.id === vid);
                    if (v && !v.collectionIds.includes(cid)) {
                      store.toggleVoiceInCollection(vid, cid);
                    }
                  }
                  onNotify?.(
                    `${selectedVoiceIds.size} voz(es) añadidas a la colección.`,
                    'ok',
                  );
                }}
                className="border px-1 py-0.5 text-[10px] max-w-[115px]"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderStrong,
                  borderRadius: '2px',
                  color: THEME.textPrimary,
                }}
              >
                <option value="">Colección…</option>
                {snapshot.collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-0.5">
              <input
                type="text"
                value={bulkTagDraft}
                onChange={(e) => setBulkTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && bulkTagDraft.trim()) {
                    for (const vid of selectedVoiceIds) {
                      store.addCustomTag(vid, bulkTagDraft.trim());
                    }
                    onNotify?.(
                      `Etiqueta #${bulkTagDraft.trim()} añadida a ${selectedVoiceIds.size} voz(es).`,
                      'ok',
                    );
                    setBulkTagDraft('');
                  }
                }}
                placeholder="+ Etiqueta"
                aria-label="Añadir etiqueta masiva"
                className="w-16 border px-1 py-0.5 text-[10px] font-mono focus:outline-none"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderStrong,
                  borderRadius: '2px',
                  color: THEME.textPrimary,
                }}
              />
              {bulkTagDraft.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    for (const vid of selectedVoiceIds) {
                      store.addCustomTag(vid, bulkTagDraft.trim());
                    }
                    onNotify?.(
                      `Etiqueta #${bulkTagDraft.trim()} añadida a ${selectedVoiceIds.size} voz(es).`,
                      'ok',
                    );
                    setBulkTagDraft('');
                  }}
                  className="px-1.5 py-0.5 font-bold text-[10px]"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    borderRadius: '2px',
                    color: THEME.bgDeep,
                  }}
                >
                  OK
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                for (const vid of selectedVoiceIds) {
                  if (!compareSet.has(vid)) {
                    store.toggleCompareVoice(vid);
                  }
                }
                onOpenComparison();
              }}
              className="px-1.5 py-0.5 font-bold text-[10px]"
              style={{
                backgroundColor: THEME.accentPrimary,
                borderRadius: '2px',
                color: THEME.bgDeep,
              }}
            >
              Comparar
            </button>
          </div>
        </div>
      )}

      {/* SCROLLABLE VOICE RESOURCE LIST / GRID */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-auto px-2 pb-2.5">
        {filteredVoices.length === 0 ? (
          <div
            className="rounded-lg border border-dashed p-5 text-center flex flex-col items-center gap-2.5 text-[13px]"
            style={{
              borderColor: THEME.borderStrong,
              color: THEME.textSecondary,
            }}
          >
            <span>
              {snapshot.voices.length === 0
                ? t('lib.emptyVoices')
                : filters.scope === 'favorites'
                  ? t('lib.emptyFavorites')
                  : filters.scope === 'recents'
                    ? t('lib.emptyRecents')
                    : filters.scope === 'folders'
                      ? t('lib.emptyFolders')
                      : filters.scope === 'collections'
                        ? t('lib.emptyCollections')
                        : t('lib.emptyFiltered')}
            </span>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {(activeFilterCount > 0 || filters.search) && (
                <button
                  type="button"
                  onClick={() => {
                    clearAllFilters();
                    updateFilters({ search: '' });
                  }}
                  className="px-2.5 py-1 rounded border text-[11px] font-semibold"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.accentMuted,
                    color: THEME.accentLight,
                  }}
                >
                  {t('common.clearFilters')}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            className={
              isExpanded && snapshot.viewMode === 'detailed'
                ? 'grid grid-cols-1 xl:grid-cols-2 gap-2'
                : 'flex flex-col gap-1.5'
            }
          >
            {filteredVoices.map((voice) =>
              snapshot.viewMode === 'detailed'
                ? renderDetailedCard(voice)
                : renderCompactRow(voice),
            )}
          </div>
        )}
      </div>

      {/* Unified Right-Click Context Menu for Voice Library Entries */}
      {voiceContextMenu &&
        (() => {
          const v = voiceContextMenu.voice;
          const items: StudioContextMenuItem[] = [
            {
              id: 'use',
              label: t('vp.selectVoice'),
              onSelect: () => onSelectVoice(v),
            },
            {
              id: 'play',
              label: t('gen.playSample'),
              onSelect: () => onPlayVoiceSample(v),
            },
            {
              id: 'fav',
              label: v.isFavorite ? t('vp.favRemove') : t('vp.favAdd'),
              onSelect: () => store.toggleFavorite(v.id),
            },
            {
              id: 'cmp',
              label: compareSet.has(v.id)
                ? tr('Quitar del comparador', 'Remove from comparator', '从对比中移除', '比較から外す', '비교에서 제거', 'Убрать из сравнения')
                : tr('Añadir al comparador', 'Add to comparator', '加入对比', '比較に追加', '비교에 추가', 'Добавить к сравнению'),
              onSelect: () => handleToggleCompare(v),
            },
            { id: 'sep1', separator: true },
            {
              id: 'attach',
              label: t('cmp.attachLocal'),
              onSelect: () => triggerAttachSamplePicker(v),
            },
            ...(hasActiveClipPcm
              ? [
                  {
                    id: 'save_clip',
                    label: t('cmp.saveCurrentClip'),
                    onSelect: () => void onSaveActiveClipAsSample(v),
                  } as StudioContextMenuItem,
                ]
              : []),
            ...(v.isImportedSample && onRenameImportedSample
              ? [
                  {
                    id: 'rename',
                    label: tr('Renombrar muestra', 'Rename sample', '重命名样本', 'サンプル名を変更', '샘플 이름 변경', 'Переименовать образец'),
                    onSelect: () => {
                      setRenamingSampleId(v.voiceId);
                      setRenameSampleDraft(v.name);
                      store.setViewMode('compact');
                    },
                  } as StudioContextMenuItem,
                ]
              : []),
            ...(v.isImportedSample && onRemoveImportedSample
              ? [
                  { id: 'sep2', separator: true } as StudioContextMenuItem,
                  {
                    id: 'del',
                    label: tr('Eliminar muestra', 'Delete sample', '删除样本', 'サンプルを削除', '샘플 삭제', 'Удалить образец'),
                    danger: true,
                    onSelect: () => void onRemoveImportedSample(v.voiceId),
                  } as StudioContextMenuItem,
                ]
              : []),
          ];
          return (
            <StudioContextMenu
              open
              x={voiceContextMenu.x}
              y={voiceContextMenu.y}
              items={items}
              ariaLabel={tr(`Opciones de ${v.name}`, `Options for ${v.name}`, `${v.name} 选项`, `${v.name} のオプション`, `${v.name} 옵션`, `Действия: ${v.name}`)}
              onClose={() => setVoiceContextMenu(null)}
            />
          );
        })()}
    </div>
  );
};
