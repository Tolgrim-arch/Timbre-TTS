import {
  Activity,
  Package,
  RotateCw,
  Settings,
  Shield,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import {
  EFFECT_MODULE_DEFINITIONS,
  EffectChainConfig,
  EffectModuleType,
  getSortedModules,
} from '../audio/core/effects';
import { EMOTION_OPTIONS, EmotionTone, THEME } from '../constants';
import type { TTSProvider, TTSVoice } from '../engine/ttsProvider';
import {
  MasteringConfig,
  PRESET_CATEGORY_LABELS,
  PRESET_CATEGORY_SHORT_LABELS,
  PRESET_CONCEPT_BADGES,
  PRESET_SCHEMA_VERSION,
  PresetCategory,
  PresetImportConflictStrategy,
  PresetSortMode,
  PresetStore,
  PresetStoreSnapshot,
  PresetValidationReport,
  StudioPreset,
} from '../presets';
import { useI18n, type TranslationKey } from '../i18n';
import { gameAudio } from '../utils/helper';
import {
  InfoHint,
  StudioContextMenu,
  StudioContextMenuItem,
  StudioMoreMenu,
} from './ui';

export interface PresetManagerPanelProps {
  store: PresetStore;
  snapshot: PresetStoreSnapshot;
  layoutMode: 'sidebar' | 'workspace';
  activeProcessingPresetId: string | null;
  activeMasteringPresetId: string | null;
  activeVoicePresetId: string | null;
  activeEffectChain: EffectChainConfig;
  activeMasteringConfig: MasteringConfig;
  activeVoice: TTSVoice | undefined;
  activeProvider: TTSProvider | undefined;
  activeEmotion: EmotionTone;
  activeSpeed: number;
  activePitch: number;
  pendingBlocksToRestoreCount: number;
  onApplyPreset: (preset: StudioPreset) => void;
  onRestoreResolvedBlocks: () => void;
  onToggleExpand?: () => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
}

const CATEGORY_COLORS: Record<
  PresetCategory,
  { color: string; bg: string; border: string }
> = {
  processing: {
    color: THEME.accentLight,
    bg: THEME.accentTint,
    border: THEME.accentPrimary,
  },
  effect: {
    color: THEME.importedLight,
    bg: THEME.importedTint,
    border: THEME.importedBorder,
  },
  voice: {
    color: THEME.warningAmber,
    bg: 'rgba(201, 162, 91, 0.14)',
    border: 'rgba(201, 162, 91, 0.5)',
  },
  mastering: {
    color: '#B8A8D8',
    bg: 'rgba(155, 134, 196, 0.14)',
    border: 'rgba(155, 134, 196, 0.45)',
  },
};

function summarizePresetTechnicalMeta(preset: StudioPreset): string {
  if (preset.category === 'processing') {
    const enabled = getSortedModules(preset.chainConfig).filter(
      (m) => m.enabled && m.availability === 'implemented',
    );
    const names = enabled
      .slice(0, 4)
      .map((m) => EFFECT_MODULE_DEFINITIONS[m.type]?.shortName ?? m.name);
    return `${enabled.length} efectos: ${names.join(' · ')}${enabled.length > 4 ? ` +${enabled.length - 4}` : ''}`;
  }
  if (preset.category === 'effect') {
    const def = EFFECT_MODULE_DEFINITIONS[preset.effectType];
    return `Efecto único: ${def?.name ?? preset.effectType} (${preset.enabled ? 'Activo' : 'Desactivado'})`;
  }
  if (preset.category === 'mastering') {
    const m = preset.mastering;
    const srLabel =
      m.sampleRate === 44100 ? '44,1 kHz' : `${m.sampleRate / 1000} kHz`;
    return `${srLabel} · ${m.bitDepth}-bit · ${m.channels === 'stereo' ? 'Estéreo' : 'Mono'} · Techo ${m.limiterCeilingDb.toFixed(1)} dBFS · ${m.targetLoudnessLufs} LUFS`;
  }
  const np = preset.neuralParams;
  const parts = [
    `Motor: ${preset.targetProviderName}`,
    `Voz: ${preset.targetVoiceName}`,
  ];
  if (preset.targetModelId) parts.push(`Modelo: ${preset.targetModelId}`);
  if (typeof np.speed === 'number') parts.push(`${np.speed.toFixed(2)}x`);
  if (np.emotion) parts.push(np.emotion);
  return parts.join(' · ');
}

function downloadJsonFile(json: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 250);
}

const IconSearch = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

const IconDownload = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

const IconUpload = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

export const PresetManagerPanel: React.FC<PresetManagerPanelProps> = ({
  store,
  snapshot,
  layoutMode,
  activeProcessingPresetId,
  activeMasteringPresetId,
  activeVoicePresetId,
  activeEffectChain,
  activeMasteringConfig,
  activeVoice,
  activeProvider,
  activeEmotion,
  activeSpeed,
  activePitch,
  pendingBlocksToRestoreCount,
  onApplyPreset,
  onRestoreResolvedBlocks,
  onToggleExpand,
  onNotify,
}) => {
  const { locale, t, tr } = useI18n();
  void locale;
  void IconDownload;
  void IconUpload;
  const importFileInputRef = useRef<HTMLInputElement>(null);

  const [selectedCategory, setSelectedCategory] = useState<
    PresetCategory | 'all'
  >(layoutMode === 'sidebar' ? 'processing' : 'all');
  const [search, setSearch] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [sortMode, setSortMode] = useState<PresetSortMode>('favorites_first');

  // Import/Export UI state
  const [conflictStrategy, setConflictStrategy] =
    useState<PresetImportConflictStrategy>('keep_both');
  const [lastImportReport, setLastImportReport] = useState<{
    report: PresetValidationReport;
    importedCount: number;
    replacedCount: number;
  } | null>(null);

  // Inline tag creation per preset card
  const [addingTagPresetId, setAddingTagPresetId] = useState<string | null>(
    null,
  );
  const [tagDraft, setTagDraft] = useState('');

  // Multi-select bulk actions + inline rename + context menu
  const [selectedPresetIds, setSelectedPresetIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [bulkFolderInput, setBulkFolderInput] = useState('');
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renamePresetDraft, setRenamePresetDraft] = useState('');
  const [presetContextMenu, setPresetContextMenu] = useState<{
    preset: StudioPreset;
    x: number;
    y: number;
  } | null>(null);

  // Create / Edit Preset modal form state
  const [editorModalOpen, setEditorModalOpen] = useState(false);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);

  React.useEffect(() => {
    if (!editorModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setEditorModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editorModalOpen]);
  const [draftCategory, setDraftCategory] =
    useState<PresetCategory>('processing');
  const [draftName, setDraftName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftFolder, setDraftFolder] = useState('Personalizados');
  const [draftTagsStr, setDraftTagsStr] = useState('');
  const [draftEffectType, setDraftEffectType] =
    useState<EffectModuleType>('parametric_eq');
  const [draftProviderId, setDraftProviderId] = useState('local-backend');
  const [draftProviderName, setDraftProviderName] =
    useState('Motor TTS Local');
  const [draftVoiceId, setDraftVoiceId] = useState('default_es');
  const [draftVoiceName, setDraftVoiceName] = useState('Voz Base');
  const [draftModelId, setDraftModelId] = useState('');
  const [draftLanguage, setDraftLanguage] = useState('es');
  const [draftNeuralSpeed, setDraftNeuralSpeed] = useState(1.0);
  const [draftNeuralPitch, setDraftNeuralPitch] = useState(0);
  const [draftNeuralEmotion, setDraftNeuralEmotion] =
    useState<EmotionTone>('neutral');
  const [draftNeuralStyle, setDraftNeuralStyle] = useState('');

  const visiblePresets = useMemo(
    () =>
      store.filterAndSort({
        category: selectedCategory,
        search,
        onlyFavorites,
        folder: selectedFolder,
        tag: selectedTag,
        sort: sortMode,
      }),
    [
      store,
      snapshot,
      selectedCategory,
      search,
      onlyFavorites,
      selectedFolder,
      selectedTag,
      sortMode,
    ],
  );

  const implementedModules = useMemo(
    () =>
      getSortedModules(activeEffectChain).filter(
        (m) => m.availability === 'implemented',
      ),
    [activeEffectChain],
  );

  const openCreateModal = (initialCat?: PresetCategory) => {
    const cat: PresetCategory =
      initialCat ??
      (selectedCategory === 'all' ? 'processing' : selectedCategory);
    setEditingPresetId(null);
    setDraftCategory(cat);
    setDraftName('');
    setDraftDescription('');
    setDraftFolder(
      cat === 'voice'
        ? 'Identidades Vocales'
        : cat === 'effect'
          ? 'Efectos'
          : cat === 'mastering'
            ? 'Masterización'
            : 'Personalizados',
    );
    setDraftTagsStr('');
    setDraftEffectType(implementedModules[0]?.type ?? 'parametric_eq');

    // Capture current active TTS voice/provider cleanly (or editable deferred IDs)
    setDraftProviderId(
      activeVoice?.providerId ?? activeProvider?.id ?? 'local-backend',
    );
    setDraftProviderName(
      activeProvider?.name ?? activeVoice?.providerId ?? 'Motor TTS Local',
    );
    setDraftVoiceId(activeVoice?.id ?? 'default_es');
    setDraftVoiceName(activeVoice?.name ?? 'Voz Base');
    setDraftModelId(activeVoice?.modelId ?? '');
    setDraftLanguage(activeVoice?.language ?? 'es');
    setDraftNeuralSpeed(Number(activeSpeed.toFixed(2)));
    setDraftNeuralPitch(Number(activePitch.toFixed(1)));
    setDraftNeuralEmotion(activeEmotion);
    setDraftNeuralStyle(activeVoice?.style ?? '');
    setEditorModalOpen(true);
    gameAudio.playCrispClick();
  };

  const openEditModal = (preset: StudioPreset) => {
    if (preset.isFactory) return;
    setEditingPresetId(preset.id);
    setDraftCategory(preset.category);
    setDraftName(preset.name);
    setDraftDescription(preset.description);
    setDraftFolder(preset.folder);
    setDraftTagsStr(preset.tags.join(', '));
    if (preset.category === 'effect') {
      setDraftEffectType(preset.effectType);
    } else if (preset.category === 'voice') {
      setDraftProviderId(preset.targetProviderId);
      setDraftProviderName(preset.targetProviderName);
      setDraftVoiceId(preset.targetVoiceId);
      setDraftVoiceName(preset.targetVoiceName);
      setDraftModelId(preset.targetModelId ?? '');
      setDraftLanguage(preset.language ?? 'es');
      setDraftNeuralSpeed(preset.neuralParams.speed ?? 1.0);
      setDraftNeuralPitch(preset.neuralParams.pitch ?? 0);
      setDraftNeuralEmotion(preset.neuralParams.emotion ?? 'neutral');
      setDraftNeuralStyle(preset.neuralParams.style ?? '');
    }
    setEditorModalOpen(true);
    gameAudio.playCrispClick();
  };

  const handleSaveEditorModal = () => {
    const cleanName = draftName.trim();
    if (!cleanName) {
      gameAudio.playErrorBuzz();
      onNotify('Escribe un nombre para el preajuste.', 'warn');
      return;
    }
    const tags = draftTagsStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (editingPresetId) {
      const updated = store.updateUserPreset(editingPresetId, {
        name: cleanName,
        description: draftDescription.trim(),
        folder: draftFolder.trim() || 'Personalizados',
        tags,
        ...(draftCategory === 'voice'
          ? {
              targetProviderId: draftProviderId.trim() || 'custom_provider',
              targetProviderName:
                draftProviderName.trim() || draftProviderId.trim(),
              targetVoiceId: draftVoiceId.trim() || 'default',
              targetVoiceName: draftVoiceName.trim() || draftVoiceId.trim(),
              targetModelId: draftModelId.trim() || null,
              language: draftLanguage.trim() || 'es',
              neuralParams: {
                speed: draftNeuralSpeed,
                pitch: draftNeuralPitch,
                emotion: draftNeuralEmotion,
                style: draftNeuralStyle.trim() || undefined,
              },
            }
          : {}),
      });
      if (updated) {
        gameAudio.playConfirmSelect();
        onNotify(`Preajuste actualizado: ${updated.name}`, 'ok');
      }
      setEditorModalOpen(false);
      return;
    }

    // Create new preset capturing active studio state
    const meta = {
      name: cleanName,
      description:
        draftDescription.trim() ||
        (draftCategory === 'processing'
          ? 'Cadena DSP no destructiva capturada desde el Diseñador Vocal.'
          : draftCategory === 'effect'
            ? `Módulo individual ${EFFECT_MODULE_DEFINITIONS[draftEffectType]?.name ?? draftEffectType}.`
            : draftCategory === 'mastering'
              ? 'Perfil de salida y exportación WAV verificado.'
              : 'Identidad vocal TTS con parámetros neuronales.'),
      folder: draftFolder.trim() || 'Personalizados',
      tags,
    };

    let created: StudioPreset;
    if (draftCategory === 'processing') {
      created = store.createProcessingPreset(meta, activeEffectChain);
    } else if (draftCategory === 'effect') {
      const mod = activeEffectChain.modules.find(
        (m) => m.type === draftEffectType,
      );
      created = store.createEffectPreset(meta, {
        effectType: draftEffectType,
        moduleParams: mod
          ? { ...mod.params }
          : { ...EFFECT_MODULE_DEFINITIONS[draftEffectType].defaultParams },
        enabled: mod ? mod.enabled : true,
      });
    } else if (draftCategory === 'mastering') {
      created = store.createMasteringPreset(meta, activeMasteringConfig);
    } else {
      created = store.createVoicePreset(meta, {
        targetProviderId: draftProviderId.trim() || 'local_backend',
        targetProviderName:
          draftProviderName.trim() || draftProviderId.trim() || 'Motor TTS',
        targetVoiceId: draftVoiceId.trim() || 'default',
        targetVoiceName: draftVoiceName.trim() || draftVoiceId.trim() || 'Voz',
        targetModelId: draftModelId.trim() || null,
        language: draftLanguage.trim() || 'es',
        neuralParams: {
          speed: draftNeuralSpeed,
          pitch: draftNeuralPitch,
          emotion: draftNeuralEmotion,
          style: draftNeuralStyle.trim() || undefined,
        },
      });
    }

    setEditorModalOpen(false);
    gameAudio.playConfirmSelect();
    if (created.category === 'voice' && created.pendingEngineBinding) {
      onNotify(
        `Identidad guardada con enlace diferido: «${created.name}» (motor pendiente: ${created.targetProviderName}).`,
        'warn',
      );
    } else {
      onNotify(`Preajuste creado: ${created.name}`, 'ok');
    }
  };

  const handleExportJson = (options?: {
    category?: PresetCategory | 'all';
    presetId?: string;
  }) => {
    const res = store.exportPresetsToJson(options);
    if (res.count === 0) {
      gameAudio.playErrorBuzz();
      onNotify('No hay preajustes en este ámbito para exportar.', 'warn');
      return;
    }
    downloadJsonFile(res.json, res.filename);
    gameAudio.playConfirmSelect();
    onNotify(
      `Exportados ${res.count} preajuste(s) (esquema v${PRESET_SCHEMA_VERSION}): ${res.filename}`,
      'ok',
    );
  };

  const handleImportJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      const result = store.importPresetsFromJson(text, conflictStrategy);
      setLastImportReport(result);
      if (result.report.valid && result.importedCount > 0) {
        gameAudio.playConfirmSelect();
        onNotify(
          `Importados ${result.importedCount} preajuste(s) válidos (esquema v${result.report.sourceSchemaVersion ?? PRESET_SCHEMA_VERSION}).`,
          result.report.warnings.length > 0 ? 'warn' : 'ok',
        );
      } else {
        gameAudio.playErrorBuzz();
        onNotify(
          result.report.errors[0] ?? 'El archivo JSON no superó la validación.',
          'err',
        );
      }
    };
    reader.onerror = () => {
      gameAudio.playErrorBuzz();
      onNotify(`No se pudo leer el archivo «${file.name}».`, 'err');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const isPresetActive = (preset: StudioPreset): boolean => {
    if (preset.category === 'processing') {
      return activeProcessingPresetId === preset.id;
    }
    if (preset.category === 'mastering') {
      return activeMasteringPresetId === preset.id;
    }
    if (preset.category === 'voice') {
      return activeVoicePresetId === preset.id;
    }
    return false;
  };

  // ============================================================================
  // COMPACT SIDEBAR QUICK-ACCESS MODE
  // ============================================================================
  if (layoutMode === 'sidebar') {
    return (
      <div className="flex flex-col h-full min-h-0 overflow-hidden">
        <div className="px-2.5 pt-2 pb-1.5 shrink-0 flex items-center justify-between gap-1.5">
          <span
            className="text-[11px] font-bold uppercase tracking-wider truncate"
            style={{ color: THEME.textSecondary }}
          >
            {t('lib.presets.title')}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              title={tr('Crear nuevo preajuste desde el estado actual', 'Create new preset from current state')}
              onClick={() => openCreateModal()}
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded border hover:opacity-90"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.borderSubtle,
                color: THEME.accentLight,
              }}
            >
              + {t('lib.presets.new')}
            </button>
            {onToggleExpand && (
              <button
                type="button"
                title={tr('Abrir Gestor de Preajustes e Identidades completo', 'Open full Preset Manager')}
                onClick={() => {
                  onToggleExpand();
                  gameAudio.playCrispClick();
                }}
                className="text-[10px] font-semibold px-1.5 py-0.5 rounded border hover:opacity-90"
                style={{
                  backgroundColor: THEME.accentTint,
                  borderColor: THEME.accentPrimary,
                  color: THEME.accentLight,
                }}
              >
                {tr('Gestor ↗', 'Manager ↗')}
              </button>
            )}
          </div>
        </div>

        {/* Compact 4-category pills */}
        <div className="px-2 pb-1.5 shrink-0 grid grid-cols-4 gap-1">
          {(
            ['processing', 'effect', 'voice', 'mastering'] as PresetCategory[]
          ).map((cat) => {
            const active = selectedCategory === cat;
            const style = CATEGORY_COLORS[cat];
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  gameAudio.playCrispClick();
                }}
                className="py-1 px-1 rounded border text-[9.5px] font-semibold truncate text-center"
                style={{
                  backgroundColor: active ? style.bg : THEME.bgDeep,
                  borderColor: active ? style.border : THEME.borderSubtle,
                  color: active ? style.color : THEME.textMuted,
                }}
              >
                {PRESET_CATEGORY_SHORT_LABELS[cat]} (
                {snapshot.countsByCategory[cat]})
              </button>
            );
          })}
        </div>

        {/* Compact search + star filter */}
        <div className="px-2 pb-1.5 shrink-0 flex items-center gap-1">
          <div
            className="flex-1 min-w-0 flex items-center gap-1 rounded border px-1.5 py-0.5"
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: THEME.borderSubtle,
            }}
          >
            <span style={{ color: THEME.textMuted }}>
              <IconSearch />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('lib.presets.search')}
              className="w-full min-w-0 bg-transparent text-[11px] focus:outline-none"
              style={{ color: THEME.textPrimary }}
            />
          </div>
                      <button
                        type="button"
                        aria-label={t('common.favorites')}
                        title={t('common.favorites')}
                        onClick={() => {
              setOnlyFavorites((v) => !v);
              gameAudio.playCrispClick();
            }}
            className="w-6 h-6 rounded border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: onlyFavorites
                ? 'rgba(201, 162, 91, 0.16)'
                : THEME.bgDeep,
              borderColor: onlyFavorites
                ? THEME.warningAmber
                : THEME.borderSubtle,
              color: onlyFavorites ? THEME.warningAmber : THEME.textMuted,
            }}
          >
            <Star size={11} />
          </button>
        </div>

        {/* Compact Preset List */}
        <div className="flex-1 min-h-0 overflow-y-auto touch-auto px-2 pb-2 flex flex-col gap-1">
          {visiblePresets.length === 0 ? (
            <div
              className="text-[11px] text-center py-4 px-2"
              style={{ color: THEME.textMuted }}
            >
              Sin preajustes que coincidan con el filtro.
            </div>
          ) : (
            visiblePresets.map((preset) => {
              const active = isPresetActive(preset);
              const catStyle = CATEGORY_COLORS[preset.category];
              const isPendingVoice =
                preset.category === 'voice' && preset.pendingEngineBinding;
              return (
                <div
                  key={preset.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onApplyPreset(preset)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onApplyPreset(preset);
                    }
                  }}
                  title={`${preset.name} — ${PRESET_CONCEPT_BADGES[preset.category].badge}\n${preset.description}`}
                  className="rounded-md border px-2 py-1.5 cursor-pointer transition-colors flex flex-col gap-0.5 hover:opacity-95"
                  style={{
                    backgroundColor: active ? catStyle.bg : THEME.bgDeep,
                    borderColor: active ? catStyle.border : THEME.borderSubtle,
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        aria-label={`Favorito ${preset.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          store.toggleFavorite(preset.id);
                          gameAudio.playCrispClick();
                        }}
                        className="shrink-0"
                        style={{
                          color: preset.favorite
                            ? THEME.warningAmber
                            : THEME.textMuted,
                        }}
                      >
                        <Star
                          size={11}
                          fill={preset.favorite ? THEME.warningAmber : 'none'}
                        />
                      </button>
                      <span
                        className="text-[11.5px] truncate"
                        style={{
                          color: active
                            ? THEME.textPrimary
                            : THEME.textSecondary,
                          fontWeight: active ? 600 : 500,
                        }}
                      >
                        {preset.name}
                      </span>
                    </div>
                    <span
                      className="text-[8.5px] font-mono px-1 py-0.5 rounded shrink-0"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        color: isPendingVoice
                          ? THEME.warningAmber
                          : catStyle.color,
                      }}
                    >
                      {isPendingVoice
                        ? 'Pendiente'
                        : PRESET_CATEGORY_SHORT_LABELS[preset.category]}
                    </span>
                  </div>
                  <div
                    className="text-[9.5px] truncate"
                    style={{ color: THEME.textMuted }}
                  >
                    {preset.category === 'voice'
                      ? `${preset.targetProviderName} · ${preset.targetVoiceName}`
                      : preset.category === 'effect'
                        ? EFFECT_MODULE_DEFINITIONS[preset.effectType]?.name ??
                          preset.effectType
                        : preset.folder}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Create/Edit Modal works identically from sidebar too */}
        {editorModalOpen && renderCreateEditModal()}
      </div>
    );
  }

  // ============================================================================
  // SHARED CREATE / EDIT MODAL RENDERER
  // ============================================================================
  function renderCreateEditModal() {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={
          editingPresetId ? 'Editar preajuste' : 'Crear nuevo preajuste'
        }
        className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 overflow-y-auto"
        onClick={() => setEditorModalOpen(false)}
      >
        <div
          className="w-full max-w-lg max-h-[calc(100dvh-24px)] overflow-y-auto border p-4 [@media(max-height:450px)]:p-3 flex flex-col gap-3"
          style={{
            backgroundColor: THEME.bgPanel,
            borderColor: THEME.borderStrong,
            borderRadius: '4px',
            color: THEME.textPrimary,
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold">
                {editingPresetId
                  ? 'Editar preajuste personalizado'
                  : 'Nuevo preajuste desde el estado actual'}
              </h3>
              <p className="text-[11px]" style={{ color: THEME.textSecondary }}>
                {PRESET_CONCEPT_BADGES[draftCategory].badge}
              </p>
            </div>
            <button
              type="button"
              aria-label="Cerrar editor"
              onClick={() => setEditorModalOpen(false)}
              className="w-7 h-7 rounded border flex items-center justify-center"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              <X size={14} />
            </button>
          </div>

          {/* Category selector (only when creating) */}
          {!editingPresetId && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  'processing',
                  'effect',
                  'voice',
                  'mastering',
                ] as PresetCategory[]
              ).map((cat) => {
                const active = draftCategory === cat;
                const st = CATEGORY_COLORS[cat];
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setDraftCategory(cat);
                      gameAudio.playCrispClick();
                    }}
                    className="py-1.5 px-2 rounded border text-[11px] font-semibold text-center"
                    style={{
                      backgroundColor: active ? st.bg : THEME.bgDeep,
                      borderColor: active ? st.border : THEME.borderSubtle,
                      color: active ? st.color : THEME.textSecondary,
                    }}
                  >
                    {PRESET_CATEGORY_LABELS[cat]}
                  </button>
                );
              })}
            </div>
          )}

          {/* Common Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="flex flex-col gap-1">
              <span style={{ color: THEME.textSecondary }}>Nombre *</span>
              <input
                type="text"
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Ej. Narrador Nocturno"
                className="rounded border px-2.5 py-1.5 text-xs focus:outline-none"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.accentPrimary,
                  color: THEME.textPrimary,
                }}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span style={{ color: THEME.textSecondary }}>Carpeta / Grupo</span>
              <input
                type="text"
                value={draftFolder}
                onChange={(e) => setDraftFolder(e.target.value)}
                placeholder="Ej. Narradores, Personajes..."
                className="rounded border px-2.5 py-1.5 text-xs focus:outline-none"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: THEME.textSecondary }}>Descripción</span>
            <textarea
              rows={2}
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder="Describe el carácter vocal o técnico de este preajuste..."
              className="rounded border px-2.5 py-1.5 text-xs resize-none focus:outline-none"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span style={{ color: THEME.textSecondary }}>
              Etiquetas (separadas por comas)
            </span>
            <input
              type="text"
              value={draftTagsStr}
              onChange={(e) => setDraftTagsStr(e.target.value)}
              placeholder="narrador, calido, rpg, 48khz"
              className="rounded border px-2.5 py-1.5 text-xs focus:outline-none"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />
          </label>

          {/* Category-specific Capture Details */}
          {draftCategory === 'effect' && !editingPresetId && (
            <label className="flex flex-col gap-1 text-xs">
              <span style={{ color: THEME.textSecondary }}>
                Módulo DSP individual a capturar
              </span>
              <select
                value={draftEffectType}
                onChange={(e) =>
                  setDraftEffectType(e.target.value as EffectModuleType)
                }
                className="rounded border px-2.5 py-1.5 text-xs"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                {implementedModules.map((mod) => (
                  <option key={mod.type} value={mod.type}>
                    {mod.name} ({mod.enabled ? 'Activo' : 'Desactivado'})
                  </option>
                ))}
              </select>
            </label>
          )}

          {draftCategory === 'processing' && !editingPresetId && (
            <div
              className="rounded-md border p-2.5 text-[11px]"
              style={{
                backgroundColor: THEME.accentTint,
                borderColor: THEME.accentMuted,
                color: THEME.textSecondary,
              }}
            >
              <strong style={{ color: THEME.accentLight }}>
                Cadena de efectos · Funciona en cualquier audio:
              </strong>{' '}
              Se guardará el orden y ajuste de los 14 efectos de voz de
              Diseñar voz. Puedes aplicarlo al instante sin necesidad de un motor de voz.
            </div>
          )}

          {draftCategory === 'mastering' && !editingPresetId && (
            <div
              className="rounded-md border p-2.5 text-[11px] font-mono"
              style={{
                backgroundColor: CATEGORY_COLORS.mastering.bg,
                borderColor: CATEGORY_COLORS.mastering.border,
                color: THEME.textPrimary,
              }}
            >
              Captura activa: {activeMasteringConfig.sampleRate / 1000} kHz ·{' '}
              {activeMasteringConfig.bitDepth}-bit ·{' '}
              {activeMasteringConfig.channels === 'stereo' ? 'Estéreo' : 'Mono'}{' '}
              · Techo {activeMasteringConfig.limiterCeilingDb.toFixed(1)} dBFS ·{' '}
              {activeMasteringConfig.targetLoudnessLufs} LUFS · HPF{' '}
              {activeMasteringConfig.subSonicHighPassHz} Hz
            </div>
          )}

          {draftCategory === 'voice' && (
            <div
              className="rounded-md border p-2.5 flex flex-col gap-2 text-xs"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: CATEGORY_COLORS.voice.border,
              }}
            >
              <div
                className="text-[11px] font-semibold"
                style={{ color: THEME.warningAmber }}
              >
                Identidad TTS (admite motores no instalados o futuros con enlace
                diferido)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    ID de proveedor (ej. local-backend, mi-motor)
                  </span>
                  <input
                    type="text"
                    value={draftProviderId}
                    onChange={(e) => setDraftProviderId(e.target.value)}
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    Nombre del proveedor
                  </span>
                  <input
                    type="text"
                    value={draftProviderName}
                    onChange={(e) => setDraftProviderName(e.target.value)}
                    className="rounded border px-2 py-1.5 text-xs"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    ID de voz base (ej. voz_narrador_01)
                  </span>
                  <input
                    type="text"
                    value={draftVoiceId}
                    onChange={(e) => setDraftVoiceId(e.target.value)}
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    Nombre visible de la voz
                  </span>
                  <input
                    type="text"
                    value={draftVoiceName}
                    onChange={(e) => setDraftVoiceName(e.target.value)}
                    className="rounded border px-2 py-1.5 text-xs"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    ID de modelo (opcional)
                  </span>
                  <input
                    type="text"
                    value={draftModelId}
                    onChange={(e) => setDraftModelId(e.target.value)}
                    placeholder="id-modelo-local-v1"
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    Idioma / Estilo
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    <input
                      type="text"
                      value={draftLanguage}
                      onChange={(e) => setDraftLanguage(e.target.value)}
                      placeholder="es"
                      className="rounded border px-2 py-1 text-xs font-mono"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textPrimary,
                      }}
                    />
                    <select
                      value={draftNeuralEmotion}
                      onChange={(e) =>
                        setDraftNeuralEmotion(e.target.value as EmotionTone)
                      }
                      className="rounded border px-1.5 py-1 text-xs"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textPrimary,
                      }}
                    >
                      {EMOTION_OPTIONS.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px]" style={{ color: THEME.textMuted }}>
                    Velocidad ({draftNeuralSpeed.toFixed(2)}x)
                  </span>
                  <input
                    type="number"
                    min={0.5}
                    max={2.0}
                    step={0.02}
                    value={draftNeuralSpeed}
                    onChange={(e) =>
                      setDraftNeuralSpeed(Number(e.target.value) || 1.0)
                    }
                    className="rounded border px-2 py-1 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px]" style={{ color: THEME.textMuted }}>
                    Tono ({draftNeuralPitch} st)
                  </span>
                  <input
                    type="number"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={draftNeuralPitch}
                    onChange={(e) =>
                      setDraftNeuralPitch(Number(e.target.value) || 0)
                    }
                    className="rounded border px-2 py-1 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[10px]" style={{ color: THEME.textMuted }}>
                    Estilo libre
                  </span>
                  <input
                    type="text"
                    value={draftNeuralStyle}
                    onChange={(e) => setDraftNeuralStyle(e.target.value)}
                    placeholder="Documental..."
                    className="rounded border px-2 py-1 text-xs"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditorModalOpen(false)}
              className="px-3 py-1.5 rounded border text-xs font-semibold"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={handleSaveEditorModal}
              className="px-4 py-1.5 rounded text-xs font-bold"
              style={{
                backgroundColor: THEME.accentPrimary,
                color: THEME.bgDeep,
              }}
            >
              {editingPresetId
                ? tr('Guardar cambios', 'Save changes', '保存更改', '変更を保存', '변경 사항 저장', 'Сохранить изменения')
                : tr('Crear preajuste', 'Create preset', '创建预设', 'プリセットを作成', '프리셋 만들기', 'Создать пресет')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // EXPANDED WORKSPACE VIEW: GESTOR DE PREAJUSTES E IDENTIDADES
  // ============================================================================
  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden p-2.5 gap-2.5"
      style={{ backgroundColor: THEME.bgDeep }}
    >
      {/* Hidden JSON import input */}
      <input
        ref={importFileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleImportJsonFile(file);
          e.target.value = '';
        }}
      />

      {/* CALM HEADER & ACTIONS */}
      <div className="px-1 pt-2 pb-1 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2
            className="text-[15.5px] font-semibold tracking-tight truncate"
            style={{ color: '#E6EAEF' }}
          >
            {t('lib.presets.title')}
          </h2>
          <InfoHint content={`Separa las cadenas de efectos (aplicables a cualquier audio) de las voces del motor (que requieren generar de nuevo). Esquema v${PRESET_SCHEMA_VERSION}.`} />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="h-9 px-3.5 rounded-[4px] text-[13px] font-semibold flex items-center gap-1.5 hover:opacity-95 cursor-pointer"
            style={{
              backgroundColor: THEME.accentPrimary,
              color: '#0F1410',
            }}
          >
            <Sparkles size={13} />
            <span>{t('lib.presets.new')}</span>
          </button>

          <StudioMoreMenu
            ariaLabel="Más acciones de preajustes"
            size="md"
                  items={[
                    {
                      id: 'exp_json',
                      label: `${tr('Exportar JSON', 'Export JSON', '导出 JSON', 'JSON を書き出し', 'JSON 내보내기', 'Экспорт JSON')} (${t(`lib.presets.cat.${selectedCategory}` as TranslationKey)})`,
                      onSelect: () => handleExportJson({ category: selectedCategory }),
                    },
                    {
                      id: 'imp_json',
                      label: tr('Importar JSON…', 'Import JSON…', '导入 JSON…', 'JSON を読み込み…', 'JSON 가져오기…', 'Импорт JSON…'),
                      onSelect: () => importFileInputRef.current?.click(),
                    },
                    { id: 'sep1', separator: true },
                    {
                      id: 'conflict_keep',
                      label: tr('Al importar: mantener ambos', 'On import: keep both', '导入时：保留两者', 'インポート時: 両方残す', '가져오기 시: 둘 다 유지', 'При импорте: сохранить оба'),
                      checked: conflictStrategy === 'keep_both',
                      onSelect: () => setConflictStrategy('keep_both'),
                    },
                    {
                      id: 'conflict_rep',
                      label: tr('Al importar: reemplazar existentes', 'On import: replace existing', '导入时：覆盖现有', 'インポート時: 上書き', '가져오기 시: 기존 항목 교체', 'При импорте: заменить существующие'),
                      checked: conflictStrategy === 'replace_existing',
                      onSelect: () => setConflictStrategy('replace_existing'),
                    },
                    { id: 'sep2', separator: true },
                    {
                      id: 'reset_factory',
                      label: tr('Restablecer preajustes de fábrica', 'Reset factory presets', '恢复默认预设', '初期プリセットを復元', '기본 프리셋 복원', 'Сбросить к встроенным пресетам'),
                      onSelect: () => {
                        store.resetFactoryPresets();
                        gameAudio.playConfirmSelect();
                        onNotify(
                          tr(
                            'Preajustes de fábrica restablecidos.',
                            'Factory presets restored.',
                            '已恢复默认预设。',
                            '初期プリセットを復元しました。',
                            '기본 프리셋이 복원되었습니다.',
                            'Встроенные пресеты восстановлены.',
                          ),
                          'ok',
                        );
                      },
                    },
                  ]}
          />
        </div>
      </div>

      {/* AUTO-RESTORATION NOTICE WHEN A DEFERRED ENGINE CONNECTS */}
      {(snapshot.lastResolutionEvent || pendingBlocksToRestoreCount > 0) && (
        <div
          className="rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
          style={{
            backgroundColor: THEME.accentTint,
            borderColor: THEME.accentPrimary,
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Package
              size={15}
              style={{ color: THEME.accentLight }}
              className="shrink-0"
            />
            <span style={{ color: THEME.textPrimary }}>
              {snapshot.lastResolutionEvent ? (
                <>
                  <strong style={{ color: THEME.accentLight }}>
                    Motor conectado ({snapshot.lastResolutionEvent.providerName}
                    ):
                  </strong>{' '}
                  {snapshot.lastResolutionEvent.resolvedPresetIds.length}{' '}
                  identidad(es) vocal(es) resueltas automáticamente (
                  {snapshot.lastResolutionEvent.resolvedPresetNames.join(', ')}
                  ).
                </>
              ) : (
                <>
                  Hay{' '}
                  <strong style={{ color: THEME.accentLight }}>
                    {pendingBlocksToRestoreCount} bloque(s)
                  </strong>{' '}
                  listos para restaurar su identidad vocal diferida.
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {pendingBlocksToRestoreCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onRestoreResolvedBlocks();
                  store.clearLastResolutionEvent();
                }}
                className="px-2.5 py-1 rounded text-[11px] font-bold"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
                Restaurar en {pendingBlocksToRestoreCount} bloque(s)
              </button>
            )}
            <button
              type="button"
              onClick={() => store.clearLastResolutionEvent()}
              className="px-2 py-1 rounded border text-[11px]"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* JSON IMPORT VALIDATION REPORT */}
      {lastImportReport && (
        <div
          className="rounded-lg border px-3 py-2 flex flex-col gap-1 text-xs shrink-0"
          style={{
            backgroundColor: lastImportReport.report.valid
              ? THEME.accentTint
              : 'rgba(196, 102, 102, 0.14)',
            borderColor: lastImportReport.report.valid
              ? THEME.accentPrimary
              : THEME.dangerRed,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-semibold"
              style={{
                color: lastImportReport.report.valid
                  ? THEME.accentLight
                  : THEME.dangerRed,
              }}
            >
              {lastImportReport.report.valid
                ? `Validación JSON completada: ${lastImportReport.importedCount} importado(s)${lastImportReport.replacedCount > 0 ? ` (${lastImportReport.replacedCount} reemplazado/s)` : ''}`
                : 'Error de validación al importar JSON'}
            </span>
            <button
              type="button"
              onClick={() => setLastImportReport(null)}
              className="text-xs px-1.5 py-0.5 rounded border"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              ×
            </button>
          </div>
          {lastImportReport.report.errors.map((err, i) => (
            <div key={i} className="text-[11px]" style={{ color: THEME.dangerRed }}>
              • {err}
            </div>
          ))}
          {lastImportReport.report.warnings.slice(0, 3).map((warn, i) => (
            <div
              key={i}
              className="text-[11px]"
              style={{ color: THEME.warningAmber }}
            >
              • {warn}
            </div>
          ))}
        </div>
      )}

      {/* CALM CATEGORY TABS + SEARCH BAR (zero surrounding box) */}
      <div className="px-1 flex flex-col gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          {(
            ['all', 'processing', 'effect', 'voice', 'mastering'] as const
          ).map((cat) => {
            const active = selectedCategory === cat;
            const label = t(`lib.presets.cat.${cat}` as TranslationKey);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  gameAudio.playCrispClick();
                }}
                className="px-3 py-1.5 rounded-[4px] text-[13px] font-medium flex items-center gap-1.5 transition-colors hover:text-[var(--vf-text-primary)] cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--vf-accent-soft)' : 'transparent',
                  color: active ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                }}
              >
                <span>{label}</span>
                <span className="font-mono text-[11.5px] opacity-70">
                  {snapshot.countsByCategory[cat]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex-1 min-w-[200px] max-w-md flex items-center gap-2 rounded-[5px] px-3 py-2"
            style={{ backgroundColor: '#16191E' }}
          >
            <span style={{ color: '#7D8694' }}>
              <IconSearch />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('lib.presets.search')}
              className="w-full min-w-0 bg-transparent text-[13.5px] focus:outline-none"
              style={{ color: '#E6EAEF' }}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-[#7D8694] hover:text-[#ECEFF3] cursor-pointer"
              >
                ×
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOnlyFavorites((v) => !v);
              gameAudio.playCrispClick();
            }}
            className="px-2.5 py-2 rounded-[4px] text-[12.5px] font-medium flex items-center gap-1.5 hover:bg-[#1E2228] cursor-pointer"
            style={{
              color: onlyFavorites ? THEME.warningAmber : '#9BA4AE',
            }}
          >
            <Star size={13} fill={onlyFavorites ? THEME.warningAmber : 'none'} />
            <span>{t('common.favorites')}</span>
          </button>

          <select
            aria-label={t('lib.presets.allFolders')}
            value={selectedFolder}
            onChange={(e) => setSelectedFolder(e.target.value)}
            className="rounded-[4px] px-2.5 py-2 text-[12.5px] cursor-pointer"
            style={{
              backgroundColor: '#16191E',
              color: '#C6CDD5',
            }}
          >
            <option value="">{t('lib.presets.allFolders')}</option>
            {snapshot.folders.map((folder) => (
              <option key={folder} value={folder}>
                {folder}
              </option>
            ))}
          </select>

          <select
            aria-label="Ordenar preajustes"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as PresetSortMode)}
            className="rounded-[4px] px-2.5 py-2 text-[12.5px] cursor-pointer"
            style={{
              backgroundColor: '#16191E',
              color: '#C6CDD5',
            }}
          >
            <option value="favorites_first">{tr('Favoritos primero', 'Favorites first', '收藏优先', 'お気に入り優先', '즐겨찾기 우선', 'Сначала избранные')}</option>
            <option value="name_asc">{tr('Nombre A–Z', 'Name A–Z', '名称 A–Z', '名前順 (A–Z)', '이름순 (A–Z)', 'По имени (А–Я)')}</option>
            <option value="category">{tr('Categoría', 'Category', '分类', 'カテゴリ順', '분류순', 'По категории')}</option>
            <option value="recent">{tr('Recientes', 'Recents', '最近使用', '最近使用順', '최근 사용순', 'По дате')}</option>
          </select>
        </div>
      </div>

      {/* Bulk Action Bar when 1+ presets selected */}
      {selectedPresetIds.size > 0 && (
        <div
          className="border px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px] shrink-0"
          style={{
            backgroundColor: THEME.accentTint,
            borderColor: THEME.accentMuted,
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-bold" style={{ color: THEME.accentLight }}>
              {selectedPresetIds.size} preajuste(s) sel.
            </span>
            <button
              type="button"
              onClick={() => setSelectedPresetIds(new Set())}
              className="underline text-[10px]"
              style={{ color: THEME.textSecondary }}
            >
              Deseleccionar
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={bulkTagInput}
                onChange={(e) => setBulkTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && bulkTagInput.trim()) {
                    for (const pid of selectedPresetIds) {
                      store.addTag(pid, bulkTagInput.trim());
                    }
                    onNotify(
                      `Etiqueta #${bulkTagInput.trim()} añadida a ${selectedPresetIds.size} preajuste(s).`,
                      'ok',
                    );
                    setBulkTagInput('');
                  }
                }}
                placeholder="Añadir etiqueta…"
                aria-label="Añadir etiqueta a preajustes seleccionados"
                className="w-24 border px-1.5 py-0.5 text-[10.5px] focus:outline-none"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderStrong,
                  borderRadius: '2px',
                  color: THEME.textPrimary,
                }}
              />
              {bulkTagInput.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    for (const pid of selectedPresetIds) {
                      store.addTag(pid, bulkTagInput.trim());
                    }
                    onNotify(
                      `Etiqueta #${bulkTagInput.trim()} añadida a ${selectedPresetIds.size} preajuste(s).`,
                      'ok',
                    );
                    setBulkTagInput('');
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

            <div className="flex items-center gap-1">
              <input
                type="text"
                value={bulkFolderInput}
                onChange={(e) => setBulkFolderInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && bulkFolderInput.trim()) {
                    let moved = 0;
                    for (const pid of selectedPresetIds) {
                      const p = store.getPresetById(pid);
                      if (p && !p.isFactory) {
                        store.updateUserPreset(pid, {
                          folder: bulkFolderInput.trim(),
                        });
                        moved += 1;
                      }
                    }
                    onNotify(
                      moved > 0
                        ? `${moved} preajuste(s) personalizados movidos a «${bulkFolderInput.trim()}».`
                        : 'Solo los preajustes de usuario pueden cambiar de carpeta.',
                      moved > 0 ? 'ok' : 'warn',
                    );
                    setBulkFolderInput('');
                  }
                }}
                placeholder="Mover a carpeta…"
                aria-label="Mover preajustes personalizados a carpeta"
                className="w-28 border px-1.5 py-0.5 text-[10.5px] focus:outline-none"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderStrong,
                  borderRadius: '2px',
                  color: THEME.textPrimary,
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const chosen = snapshot.presets.filter((p) =>
                  selectedPresetIds.has(p.id),
                );
                if (chosen.length === 0) return;
                const payload = JSON.stringify(
                  { schemaVersion: PRESET_SCHEMA_VERSION, presets: chosen },
                  null,
                  2,
                );
                downloadJsonFile(
                  payload,
                  `timbre_tts_presets_selection_${chosen.length}.json`,
                );
                gameAudio.playConfirmSelect();
                onNotify(
                  tr(
                    `Exportados ${chosen.length} preajuste(s) seleccionados.`,
                    `Exported ${chosen.length} selected preset(s).`,
                    `已导出 ${chosen.length} 个所选预设。`,
                    `選択した ${chosen.length} 件のプリセットを書き出しました。`,
                    `선택한 프리셋 ${chosen.length}개를 내보냈습니다.`,
                    `Экспортировано выбранных пресетов: ${chosen.length}.`,
                  ),
                  'ok',
                );
              }}
              className="px-2 py-0.5 border font-semibold"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                borderRadius: '2px',
                color: THEME.textPrimary,
              }}
            >
              Exportar selección (JSON)
            </button>

            <button
              type="button"
              onClick={() => {
                let deleted = 0;
                for (const pid of selectedPresetIds) {
                  if (store.deleteUserPreset(pid)) deleted += 1;
                }
                setSelectedPresetIds(new Set());
                onNotify(
                  deleted > 0
                    ? `${deleted} preajuste(s) personalizados eliminados.`
                    : 'Los preajustes de fábrica no pueden eliminarse.',
                  deleted > 0 ? 'ok' : 'warn',
                );
              }}
              className="px-2 py-0.5 border font-semibold"
              style={{
                backgroundColor: 'rgba(196, 102, 102, 0.16)',
                borderColor: THEME.dangerRed,
                borderRadius: '2px',
                color: THEME.dangerRed,
              }}
            >
              Eliminar sel.
            </button>
          </div>
        </div>
      )}

      {/* PRESETS CARD GRID */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-auto pr-0.5">
        {visiblePresets.length === 0 ? (
          <div
            className="rounded-lg border p-8 text-center flex flex-col items-center gap-2"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderSubtle,
            }}
          >
            <span className="text-sm font-semibold">
              {t('lib.presets.empty')}
            </span>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setOnlyFavorites(false);
                setSelectedFolder('');
                setSelectedTag('');
                setSelectedCategory('all');
              }}
              className="px-3 py-1.5 rounded border text-xs font-semibold"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.accentMuted,
                color: THEME.accentLight,
              }}
            >
              {t('common.clearFilters')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 pb-2">
            {visiblePresets.map((preset) => {
              const catStyle = CATEGORY_COLORS[preset.category];
              const active = isPresetActive(preset);
              const voiceEval =
                preset.category === 'voice'
                  ? store.evaluateVoiceBinding(preset)
                  : null;
              return (
                <article
                  key={preset.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPresetContextMenu({ preset, x: e.clientX, y: e.clientY });
                  }}
                  className="group rounded-[6px] p-4 flex flex-col justify-between gap-3 transition-colors hover:bg-[#1C2026]"
                  style={{
                    backgroundColor: active ? '#202923' : '#16191E',
                    borderLeft: active
                      ? `2px solid ${THEME.accentPrimary}`
                      : '2px solid transparent',
                  }}
                >
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {renamingPresetId === preset.id && !preset.isFactory ? (
                          <input
                            type="text"
                            autoFocus
                            value={renamePresetDraft}
                            onChange={(e) => setRenamePresetDraft(e.target.value)}
                            onBlur={() => {
                              if (renamePresetDraft.trim()) {
                                store.updateUserPreset(preset.id, {
                                  name: renamePresetDraft.trim(),
                                });
                              }
                              setRenamingPresetId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && renamePresetDraft.trim()) {
                                store.updateUserPreset(preset.id, {
                                  name: renamePresetDraft.trim(),
                                });
                                setRenamingPresetId(null);
                              }
                              if (e.key === 'Escape') setRenamingPresetId(null);
                            }}
                            className="w-full text-[14.5px] font-semibold px-1.5 py-0.5 border rounded-[4px] bg-[#101215]"
                            style={{
                              borderColor: THEME.accentPrimary,
                              color: '#E6EAEF',
                            }}
                          />
                        ) : (
                          <h3
                            title={preset.isFactory ? preset.name : 'Doble clic para renombrar'}
                            onDoubleClick={() => {
                              if (preset.isFactory) return;
                              setRenamingPresetId(preset.id);
                              setRenamePresetDraft(preset.name);
                            }}
                            className="text-[14.5px] font-semibold leading-snug truncate"
                            style={{
                              color: '#E6EAEF',
                              cursor: preset.isFactory ? 'default' : 'text',
                            }}
                          >
                            {preset.name}
                          </h3>
                        )}

                        <div className="flex items-center gap-1.5 text-[12px] mt-0.5" style={{ color: 'var(--vf-text-secondary)' }}>
                          <span>{t(`lib.presets.cat.${preset.category}` as TranslationKey)}</span>
                          <span>· {preset.folder}</span>
                          {preset.favorite && (
                            <Star size={11} fill={THEME.warningAmber} style={{ color: THEME.warningAmber }} />
                          )}
                        </div>
                      </div>

                      <InfoHint content={summarizePresetTechnicalMeta(preset)} />
                    </div>

                    <p
                      className="text-[13px] leading-relaxed line-clamp-2"
                      style={{ color: '#A7B0BA' }}
                    >
                      {preset.description || 'Sin descripción.'}
                    </p>

                    {preset.category === 'voice' && voiceEval && !voiceEval.resolved && (
                      <span
                        className="text-[12px] font-medium"
                        style={{ color: THEME.warningAmber }}
                      >
                        {voiceEval.statusLabel}
                      </span>
                    )}
                  </div>

                  {/* Calm Footer: Aplicar + `⋯` menu (all secondary CRUD routed here) */}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onApplyPreset(preset)}
                      className="px-3 py-1.5 rounded-[4px] text-[12.5px] font-medium transition-colors cursor-pointer hover:bg-[#242B32]"
                      style={{
                        backgroundColor: active ? '#28362D' : '#1E2228',
                        color: active ? THEME.accentLight : '#ECEFF3',
                      }}
                    >
                      {active ? t('common.applied') : t('common.apply')}
                    </button>

                    <StudioMoreMenu
                      ariaLabel={`Opciones de ${preset.name}`}
                      items={[
                        {
                          id: 'fav',
                          label: preset.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos',
                          onSelect: () => store.toggleFavorite(preset.id),
                        },
                        {
                          id: 'dup',
                          label: 'Duplicar',
                          onSelect: () => {
                            const copy = store.duplicatePreset(preset.id);
                            if (copy) {
                              gameAudio.playConfirmSelect();
                              onNotify(`Duplicado: ${copy.name}`, 'ok');
                            }
                          },
                        },
                        {
                          id: 'json',
                          label: 'Exportar JSON',
                          onSelect: () => handleExportJson({ presetId: preset.id }),
                        },
                        ...(!preset.isFactory
                          ? [
                              { id: 'sep1', separator: true },
                              {
                                id: 'edit',
                                label: 'Editar…',
                                onSelect: () => openEditModal(preset),
                              },
                              {
                                id: 'del',
                                label: 'Eliminar',
                                danger: true,
                                onSelect: () => {
                                  if (store.deleteUserPreset(preset.id)) {
                                    gameAudio.playCrispClick();
                                    onNotify(`Eliminado: ${preset.name}`, 'ok');
                                  }
                                },
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {presetContextMenu &&
        (() => {
          const p = presetContextMenu.preset;
          const items: StudioContextMenuItem[] = [
            {
              id: 'apply',
              label: 'Aplicar preajuste',
              onSelect: () => onApplyPreset(p),
            },
            {
              id: 'fav',
              label: p.favorite ? 'Quitar de favoritos' : 'Marcar favorito',
              onSelect: () => store.toggleFavorite(p.id),
            },
            {
              id: 'dup',
              label: 'Duplicar',
              onSelect: () => {
                const copy = store.duplicatePreset(p.id);
                if (copy) onNotify(`Duplicado: ${copy.name}`, 'ok');
              },
            },
            {
              id: 'exp',
              label: 'Exportar JSON',
              onSelect: () => handleExportJson({ presetId: p.id }),
            },
            ...(!p.isFactory
              ? [
                  { id: 'sep1', separator: true } as StudioContextMenuItem,
                  {
                    id: 'rename',
                    label: 'Renombrar en línea',
                    onSelect: () => {
                      setRenamingPresetId(p.id);
                      setRenamePresetDraft(p.name);
                    },
                  } as StudioContextMenuItem,
                  {
                    id: 'edit',
                    label: 'Editar detalles…',
                    onSelect: () => openEditModal(p),
                  } as StudioContextMenuItem,
                  {
                    id: 'del',
                    label: 'Eliminar preajuste',
                    danger: true,
                    onSelect: () => {
                      if (store.deleteUserPreset(p.id)) {
                        onNotify(`Eliminado: ${p.name}`, 'ok');
                      }
                    },
                  } as StudioContextMenuItem,
                ]
              : []),
          ];
          return (
            <StudioContextMenu
              open
              x={presetContextMenu.x}
              y={presetContextMenu.y}
              items={items}
              ariaLabel={`Opciones de ${p.name}`}
              onClose={() => setPresetContextMenu(null)}
            />
          );
        })()}

      {editorModalOpen && renderCreateEditModal()}
    </div>
  );
};
