import { Activity, Clock, Play, Sparkles, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EMOTION_OPTIONS,
  EmotionTone,
  THEME,
  VocalPreset,
} from '../constants';
import {
  CLIP_AUDIO_STATE_LABELS,
  EngineAvailabilityState,
  TTSProvider,
  TTSProviderStatusDetail,
} from '../engine/ttsProvider';
import { VoiceResource } from '../library';
import {
  BatchGenerationProgress,
  BatchGenerationScope,
  FindReplaceOptions,
  PronunciationRule,
  ScriptBlock,
  ScriptBlockGenerationState,
  ScriptEditorViewMode,
  ScriptImportParseResult,
  TxtImportSplitMode,
  blocksToContinuousText,
  clampPauseMs,
  computeScriptSummaryMetrics,
  countTextMetrics,
  detectScriptFileFormat,
  estimateBlockDurationSec,
  findMatchesInBlocks,
  formatSrtTimeMs,
  isBlockNeuralParamsDirty,
  parseSrtScript,
  parseTxtScript,
  replaceAllMatchesInBlocks,
  replaceSingleMatchInBlocks,
  syncContinuousTextToBlocks,
} from '../script';
import { useI18n } from '../i18n';
import { shortcutRegistry } from '../shortcuts/shortcutRegistry';
import { SynthesizedClip } from '../voiceEngine';
import { gameAudio } from '../utils/helper';
import {
  InfoHint,
  StudioContextMenu,
  StudioContextMenuItem,
  StudioMoreMenu,
} from './ui';
import {
  VoiceSelectorPanel,
  getDocumentedLanguageLabel,
} from './voicePicker';

const numFmt = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
const intFmt = new Intl.NumberFormat('es', { maximumFractionDigits: 0 });
const mbFmt = new Intl.NumberFormat('es', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0,0 MB';
  return `${mbFmt.format(bytes / (1024 * 1024))} MB`;
}

function getBlockStateBadge(state: ScriptBlockGenerationState): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (state) {
    case 'generating':
      return {
        label: 'Generando…',
        color: THEME.accentLight,
        bg: THEME.accentTint,
        border: THEME.accentPrimary,
      };
    case 'generated':
      return {
        label: CLIP_AUDIO_STATE_LABELS.generated,
        color: THEME.accentLight,
        bg: THEME.accentTint,
        border: THEME.accentPrimary,
      };
    case 'imported':
      return {
        label: CLIP_AUDIO_STATE_LABELS.imported,
        color: THEME.importedLight,
        bg: THEME.importedTint,
        border: THEME.importedBorder,
      };
    case 'synthesis_error':
      return {
        label: CLIP_AUDIO_STATE_LABELS.synthesis_error,
        color: THEME.dangerRed,
        bg: 'rgba(196, 102, 102, 0.16)',
        border: THEME.dangerRed,
      };
    default:
      return {
        label: 'Sin audio',
        color: THEME.textMuted,
        bg: THEME.bgDeep,
        border: THEME.borderSubtle,
      };
  }
}

function summarizeDspChip(block: ScriptBlock): string {
  const d = block.synthesisParams;
  const speed = `${d.rate.toFixed(2)}x`;
  const pitch =
    d.pitchSemitones === 0
      ? '0 st'
      : `${d.pitchSemitones > 0 ? '+' : ''}${d.pitchSemitones} st`;
  const activeFx: string[] = [];
  if (d.fxEq) activeFx.push('EQ');
  if (d.fxCompressor) activeFx.push('Comp');
  if (d.fxDeEsser) activeFx.push('DeEss');
  if (d.fxReverb) activeFx.push('Rev');
  if (d.fxRadio) activeFx.push('Radio');
  if (d.fxRobotic) activeFx.push('Robo');
  const fxStr = d.bypass
    ? 'Sin efectos'
    : activeFx.length > 0
      ? activeFx.slice(0, 3).join('/') + (activeFx.length > 3 ? '+' : '')
      : 'Original';
  return `${speed} · ${pitch} · ${fxStr}`;
}

// Compact inline SVG icons (zero guessed Lucide names)
const IconGrip = () => (
  <svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true">
    <circle cx="3.5" cy="3" r="1.2" />
    <circle cx="8.5" cy="3" r="1.2" />
    <circle cx="3.5" cy="7" r="1.2" />
    <circle cx="8.5" cy="7" r="1.2" />
    <circle cx="3.5" cy="11" r="1.2" />
    <circle cx="8.5" cy="11" r="1.2" />
  </svg>
);

const IconSearch = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

const IconBook = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
  </svg>
);

const IconUpload = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

const IconCopy = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const IconSplit = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="4" y1="12" x2="20" y2="12" strokeDasharray="3 2" />
    <path d="M12 3v5M9 6l3-3 3 3M12 21v-5M9 18l3 3 3-3" />
  </svg>
);

export interface ScriptEditorPanelProps {
  blocks: ScriptBlock[];
  activeBlockId: string;
  viewMode: ScriptEditorViewMode;
  onChangeViewMode: (mode: ScriptEditorViewMode) => void;
  presets: VocalPreset[];
  voiceResources: VoiceResource[];
  clips: Record<string, SynthesizedClip>;
  pronunciationRules: PronunciationRule[];
  scriptFontSize: 'sm' | 'base';
  onToggleFontSize: () => void;
  providerStatusBadge: {
    loading: boolean;
    tone: 'ok' | 'warn' | 'err';
    engineState: EngineAvailabilityState;
    shortLabel: string;
    label: string;
  };
  busyProviderInfo: {
    provider: TTSProvider;
    detail: TTSProviderStatusDetail;
  } | null;
  errorProviderInfo: {
    provider: TTSProvider;
    detail: TTSProviderStatusDetail;
  } | null;
  batchProgress: BatchGenerationProgress | null;
  isActiveLiveSpeechOnly: boolean;
  isActiveDevProvider: boolean;
  onSelectActiveBlock: (blockId: string) => void;
  onUpdateBlock: (blockId: string, patch: Partial<ScriptBlock>) => void;
  onReplaceAllBlocks: (nextBlocks: ScriptBlock[], undoLabel: string) => void;
  onAddBlock: () => void;
  onDuplicateBlocks: (blockIds: string[]) => void;
  onDeleteBlocks: (blockIds: string[]) => void;
  onSplitBlocks: (blockIds: string[], mode: 'paragraphs' | 'sentences') => void;
  onReorderBlock: (fromIndex: number, toIndex: number) => void;
  onBulkAssignVoice: (
    blockIds: string[],
    voiceResource: VoiceResource,
  ) => void;
  onPlayVoiceSample?: (voiceResource: VoiceResource) => void;
  onToggleVoiceFavorite?: (voiceId: string) => void;
  onOpenLibrary?: () => void;
  playingVoiceStableId?: string | null;
  onBulkAssignPreset: (blockIds: string[], presetId: string) => void;
  onBulkSetPauses?: (
    blockIds: string[],
    pauseBeforeMs: number | null,
    pauseAfterMs: number | null,
  ) => void;
  onSendBlocksToMultitrack?: (blockIds: string[]) => void;
  onPlayBlock: (block: ScriptBlock) => void;
  onSynthesizeBlock: (block: ScriptBlock) => void;
  onStartBatchGeneration: (
    scope: BatchGenerationScope,
    selectedIds: Set<string>,
  ) => void;
  onCancelGeneration: () => void;
  onAttachAudioFileToBlock: (blockId: string, file: File) => void;
  onClearBlockAudio: (blockId: string) => void;
  onDismissBlockError: (blockId: string) => void;
  onRestoreDeferredBlock?: (blockId: string) => void;
  onClearDeferredBlock?: (blockId: string) => void;
  onOpenPronunciationModal: () => void;
  onOpenProvidersModal: () => void;
  onOpenPreferences: () => void;
  onFocusInspector: () => void;
  onInitializeProvider: (
    providerId: string,
    overrideParams?: Record<string, string | number>,
  ) => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
  /** Optional trigger counter to open block mode with selection/bulk tools visible */
  focusBulkTrigger?: number;
}

export const ScriptEditorPanel: React.FC<ScriptEditorPanelProps> = ({
  blocks,
  activeBlockId,
  viewMode,
  onChangeViewMode,
  presets,
  voiceResources,
  clips,
  pronunciationRules,
  scriptFontSize,
  onToggleFontSize,
  providerStatusBadge,
  busyProviderInfo,
  errorProviderInfo,
  batchProgress,
  isActiveLiveSpeechOnly,
  isActiveDevProvider,
  onSelectActiveBlock,
  onUpdateBlock,
  onReplaceAllBlocks,
  onAddBlock,
  onDuplicateBlocks,
  onDeleteBlocks,
  onSplitBlocks,
  onReorderBlock,
  onBulkAssignVoice,
  onPlayVoiceSample,
  onToggleVoiceFavorite,
  onOpenLibrary,
  playingVoiceStableId = null,
  onBulkAssignPreset,
  onBulkSetPauses,
  onSendBlocksToMultitrack,
  onPlayBlock,
  onSynthesizeBlock,
  onStartBatchGeneration,
  onCancelGeneration,
  onAttachAudioFileToBlock,
  onClearBlockAudio,
  onDismissBlockError,
  onRestoreDeferredBlock,
  onClearDeferredBlock,
  onOpenPronunciationModal,
  onOpenProvidersModal,
  onOpenPreferences,
  onFocusInspector,
  onInitializeProvider,
  onNotify,
  focusBulkTrigger = 0,
}) => {
  const { t, tr } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const blockCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const perBlockAudioInputRef = useRef<HTMLInputElement>(null);
  const attachTargetBlockIdRef = useRef<string | null>(null);
  const importScriptInputRef = useRef<HTMLInputElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);

  // Multi-selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const lastClickedIndexRef = useRef<number | null>(null);
  const lastBulkTriggerRef = useRef(focusBulkTrigger);

  // When triggered from `Acciones masivas`, switch to blocks view and pre-select blocks to reveal the bulk bar
  useEffect(() => {
    if (focusBulkTrigger > 0 && focusBulkTrigger !== lastBulkTriggerRef.current) {
      lastBulkTriggerRef.current = focusBulkTrigger;
      if (viewMode !== 'blocks') {
        onChangeViewMode('blocks');
      }
      if (blocks.length > 0) {
        setSelectedIds((prev) =>
          prev.size > 0 ? prev : new Set(blocks.map((b) => b.id)),
        );
      }
    }
  }, [focusBulkTrigger, viewMode, onChangeViewMode, blocks]);
  const [bulkVoiceId, setBulkVoiceId] = useState<string>('');
  const [bulkPresetId, setBulkPresetId] = useState<string>('');
  const [bulkPauseBeforeDraft, setBulkPauseBeforeDraft] = useState<string>('');
  const [bulkPauseAfterDraft, setBulkPauseAfterDraft] = useState<string>('');
  const [batchMenuOpen, setBatchMenuOpen] = useState(false);
  const [blockContextMenu, setBlockContextMenu] = useState<{
    blockId: string;
    x: number;
    y: number;
  } | null>(null);

  // Drag-and-drop block reorder state
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    index: number;
    position: 'top' | 'bottom';
  } | null>(null);
  const [audioDropBlockId, setAudioDropBlockId] = useState<string | null>(null);

  // Continuous Text Mode state
  const [includeSpeakerHeaders, setIncludeSpeakerHeaders] = useState(false);
  const [continuousDraft, setContinuousDraft] = useState(() =>
    blocksToContinuousText(blocks, false),
  );
  const continuousDirtyRef = useRef(false);

  // Sync continuous draft whenever switching INTO continuous mode or external blocks change while not dirty
  useEffect(() => {
    if (viewMode === 'continuous' && !continuousDirtyRef.current) {
      setContinuousDraft(blocksToContinuousText(blocks, includeSpeakerHeaders));
    }
  }, [blocks, viewMode, includeSpeakerHeaders]);

  // Prune stale selectedIds when blocks change
  useEffect(() => {
    const valid = new Set(blocks.map((b) => b.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [blocks]);

  // Find & Replace state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findOptions, setFindOptions] = useState<FindReplaceOptions>({
    caseSensitive: false,
    wholeWord: false,
    useRegex: false,
    onlySelected: false,
  });
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // TXT / SRT Import modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importRawText, setImportRawText] = useState('');
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [txtSplitMode, setTxtSplitMode] =
    useState<TxtImportSplitMode>('paragraphs');
  const [detectSpeakerPrefix, setDetectSpeakerPrefix] = useState(true);
  const [isImportDragOver, setIsImportDragOver] = useState(false);

  // Inline per-block split popover & contextual VoiceSelectorPanel target
  const [openSplitMenuBlockId, setOpenSplitMenuBlockId] = useState<
    string | null
  >(null);
  const [voicePickerBlockId, setVoicePickerBlockId] = useState<string | null>(
    null,
  );
  const voicePickerAnchorRef = useRef<HTMLElement | null>(null);
  void IconBook;
  void IconUpload;
  void IconCopy;
  void IconSplit;
  void errorProviderInfo;
  void onInitializeProvider;
  void onOpenProvidersModal;
  void providerStatusBadge;

  // Configurable Find & Replace shortcut via unified shortcutRegistry
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shortcutRegistry.matches(e, 'script.find_replace')) {
        const container = containerRef.current;
        const activeEl = document.activeElement;
        if (container && (!activeEl || container.contains(activeEl))) {
          e.preventDefault();
          setFindOpen(true);
          window.setTimeout(() => {
            findInputRef.current?.focus();
            findInputRef.current?.select();
          }, 0);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeBlock =
    blocks.find((b) => b.id === activeBlockId) ?? blocks[0] ?? null;
  const isActiveBlockNeuralDirty = useMemo(
    () => isBlockNeuralParamsDirty(activeBlock, pronunciationRules),
    [activeBlock, pronunciationRules],
  );

  const summary = useMemo(
    () => computeScriptSummaryMetrics(blocks),
    [blocks],
  );

  const activeBlockMetrics = useMemo(
    () => countTextMetrics(activeBlock?.text ?? ''),
    [activeBlock?.text],
  );

  const activeRulesCount = useMemo(
    () => pronunciationRules.filter((r) => r.enabled).length,
    [pronunciationRules],
  );

  // Live Find matches
  const findResult = useMemo(() => {
    if (!findOpen || !findQuery) {
      return { matches: [], error: null as string | null };
    }
    return findMatchesInBlocks(blocks, findQuery, findOptions, selectedIds);
  }, [findOpen, findQuery, blocks, findOptions, selectedIds]);

  const matchedBlockIds = useMemo(
    () => new Set(findResult.matches.map((m) => m.blockId)),
    [findResult.matches],
  );

  const clampedMatchIdx =
    findResult.matches.length > 0
      ? Math.min(activeMatchIdx, findResult.matches.length - 1)
      : 0;

  const currentMatch = findResult.matches[clampedMatchIdx] ?? null;

  // Live import preview parse
  const importPreview: ScriptImportParseResult | null = useMemo(() => {
    if (!importRawText.trim()) return null;
    const fmt = detectScriptFileFormat(importFileName, importRawText);
    if (fmt === 'srt') {
      return parseSrtScript(importRawText, { detectSpeakerPrefix });
    }
    return parseTxtScript(importRawText, {
      splitMode: txtSplitMode,
      detectSpeakerPrefix,
    });
  }, [importRawText, importFileName, txtSplitMode, detectSpeakerPrefix]);

  // --- CONTINUOUS MODE SYNC HELPERS ---
  const commitContinuousText = (
    splitMode: 'paragraphs' | 'sentences' = 'paragraphs',
    notify = false,
  ) => {
    const synced = syncContinuousTextToBlocks(
      continuousDraft,
      blocks,
      presets,
      {
        splitMode,
        parseHeaders: includeSpeakerHeaders,
      },
    );
    continuousDirtyRef.current = false;
    onReplaceAllBlocks(
      synced,
      splitMode === 'sentences'
        ? 'Dividir texto continuo por oraciones'
        : 'Sincronizar texto continuo',
    );
    if (notify) {
      gameAudio.playConfirmSelect();
      onNotify(
        `Guion dividido en ${synced.length} bloque(s) conservando metadatos.`,
        'ok',
      );
    }
  };

  const handleSwitchMode = (nextMode: ScriptEditorViewMode) => {
    if (nextMode === viewMode) return;
    if (viewMode === 'continuous' && continuousDirtyRef.current) {
      commitContinuousText('paragraphs', false);
    }
    if (nextMode === 'continuous') {
      continuousDirtyRef.current = false;
      setContinuousDraft(blocksToContinuousText(blocks, includeSpeakerHeaders));
    }
    onChangeViewMode(nextMode);
    gameAudio.playCrispClick();
  };

  // --- MULTI-SELECTION HANDLERS ---
  const handleToggleSelectBlock = (
    blockId: string,
    index: number,
    shiftKey: boolean,
  ) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastClickedIndexRef.current !== null) {
        const start = Math.min(lastClickedIndexRef.current, index);
        const end = Math.max(lastClickedIndexRef.current, index);
        for (let i = start; i <= end; i++) {
          if (blocks[i]) next.add(blocks[i].id);
        }
      } else if (next.has(blockId)) {
        next.delete(blockId);
      } else {
        next.add(blockId);
      }
      return next;
    });
    lastClickedIndexRef.current = index;
    gameAudio.playCrispClick();
  };

  const allSelected =
    blocks.length > 0 && selectedIds.size === blocks.length;

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(blocks.map((b) => b.id)));
    }
    gameAudio.playCrispClick();
  };

  // --- FIND / REPLACE HANDLERS ---
  const navigateToMatch = (nextIdx: number) => {
    if (findResult.matches.length === 0) return;
    const total = findResult.matches.length;
    const wrapped = ((nextIdx % total) + total) % total;
    setActiveMatchIdx(wrapped);
    const match = findResult.matches[wrapped];
    if (match) {
      onSelectActiveBlock(match.blockId);
      const card = blockCardRefs.current[match.blockId];
      card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    gameAudio.playCrispClick();
  };

  const handleReplaceCurrent = () => {
    if (!currentMatch) return;
    const next = replaceSingleMatchInBlocks(blocks, currentMatch, replaceText);
    onReplaceAllBlocks(next, 'Reemplazar texto');
    gameAudio.playConfirmSelect();
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const res = replaceAllMatchesInBlocks(
      blocks,
      findQuery,
      replaceText,
      findOptions,
      selectedIds,
    );
    if (res.error) {
      gameAudio.playErrorBuzz();
      onNotify(res.error, 'err');
      return;
    }
    if (res.replacementsCount === 0) {
      onNotify('No se encontraron coincidencias para reemplazar.', 'warn');
      return;
    }
    onReplaceAllBlocks(res.blocks, `Reemplazar todo (${res.replacementsCount})`);
    gameAudio.playConfirmSelect();
    onNotify(
      `${res.replacementsCount} reemplazo(s) en ${res.affectedBlockIds.length} bloque(s).`,
      'ok',
    );
  };

  // --- SCRIPT IMPORT FILE LOADER ---
  const loadScriptFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      setImportFileName(file.name);
      setImportRawText(String(reader.result ?? ''));
      setImportModalOpen(true);
    };
    reader.onerror = () => {
      gameAudio.playErrorBuzz();
      onNotify(`No se pudo leer el archivo «${file.name}».`, 'err');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleConfirmScriptImport = () => {
    if (!importPreview || importPreview.drafts.length === 0) {
      gameAudio.playErrorBuzz();
      onNotify('No hay bloques válidos para importar.', 'warn');
      return;
    }

    const activePreset =
      presets.find((p) => p.id === activeBlock?.presetId) ?? presets[0];
    const newBlocks: ScriptBlock[] = importPreview.drafts.map((draft, idx) => {
      const rate = activePreset?.dsp.rate ?? 1.0;
      const pauseBeforeMs = clampPauseMs(draft.pauseBeforeMs, 0);
      const pauseAfterMs = clampPauseMs(draft.pauseAfterMs, 300);
      return {
        id: `imp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        title: draft.title,
        text: draft.text,
        voiceId: activeBlock?.voiceId ?? null,
        providerId: activeBlock?.providerId ?? null,
        presetId: activePreset?.id ?? null,
        emotion: 'neutral',
        synthesisParams: activePreset
          ? { ...activePreset.dsp, bypass: false }
          : {
              rate: 1.0,
              pitchSemitones: 0,
              formantRatio: 1.0,
              warmth: 40,
              presence: 60,
              compression: 30,
              gainDb: 0,
              reverbMix: 0.14,
              fxEq: true,
              fxCompressor: true,
              fxDeEsser: true,
              fxReverb: false,
              fxRadio: false,
              fxRobotic: false,
              bypass: false,
            },
        pauseBeforeMs,
        pauseAfterMs,
        audioAssetId: null,
        audioOrigin: null,
        sourceFileName: null,
        generationState: 'idle',
        generationError: null,
        estimatedDurationSec: estimateBlockDurationSec(
          draft.text,
          rate,
          pauseBeforeMs,
          pauseAfterMs,
        ),
        realDurationSec: null,
        srtTiming: draft.srtTiming,
      };
    });

    const finalBlocks =
      importMode === 'replace' ? newBlocks : [...blocks, ...newBlocks];

    onReplaceAllBlocks(
      finalBlocks,
      `Importar ${importPreview.format.toUpperCase()} (${newBlocks.length} bloques)`,
    );
    if (newBlocks[0]) {
      onSelectActiveBlock(newBlocks[0].id);
    }
    if (viewMode === 'continuous') {
      continuousDirtyRef.current = false;
      setContinuousDraft(
        blocksToContinuousText(finalBlocks, includeSpeakerHeaders),
      );
    }
    setImportModalOpen(false);
    setImportRawText('');
    setImportFileName('');
    gameAudio.playConfirmSelect();
    onNotify(
      `${newBlocks.length} bloque(s) importado(s) desde ${importPreview.format.toUpperCase()}${
        importMode === 'replace' ? ' (guion reemplazado)' : ' (añadidos al final)'
      }.`,
      'ok',
    );
  };

  // --- VOICE LOOKUP HELPERS ---
  const voiceByCompositeOrLocal = useMemo(() => {
    const map = new Map<string, VoiceResource>();
    for (const v of voiceResources) {
      map.set(v.id, v);
      if (!map.has(v.voiceId)) {
        map.set(v.voiceId, v);
      }
    }
    return map;
  }, [voiceResources]);

  const resolveBlockVoiceResource = (
    block: ScriptBlock,
  ): VoiceResource | undefined => {
    if (block.providerId && block.voiceId) {
      const exact = voiceByCompositeOrLocal.get(
        `${block.providerId}::${block.voiceId}`,
      );
      if (exact) return exact;
    }
    if (block.voiceId) {
      return voiceByCompositeOrLocal.get(block.voiceId);
    }
    return undefined;
  };

  const isBusy =
    Boolean(busyProviderInfo) || Boolean(batchProgress?.running);

  const primaryActionLabel = isActiveDevProvider
    ? 'Cargar muestra en bloque'
    : isActiveLiveSpeechOnly
      ? 'Preescuchar en vivo'
      : busyProviderInfo?.detail.status === 'initializing'
        ? busyProviderInfo.provider.capabilities.requiresModelDownload
          ? `Descargando ${Math.round(busyProviderInfo.detail.downloadProgress?.percent ?? 0)}%`
          : 'Conectando…'
        : busyProviderInfo?.detail.isSynthesizing
          ? typeof busyProviderInfo.detail.synthesizingProgress?.percent ===
            'number'
            ? `Sintetizando ${Math.round(busyProviderInfo.detail.synthesizingProgress.percent)}%`
            : 'Sintetizando…'
          : 'Generar bloque';

  const selectedArray = useMemo(() => Array.from(selectedIds), [selectedIds]);
  const missingAudioCount = useMemo(
    () => blocks.filter((b) => !b.audioAssetId && b.realDurationSec === null).length,
    [blocks],
  );

  return (
    <div
      ref={containerRef}
      className="flex-1 min-h-0 border flex flex-col overflow-hidden relative"
      style={{
        backgroundColor: THEME.bgPanel,
        borderColor: THEME.borderSubtle,
        borderRadius: '2px',
      }}
      onClick={() => {
        if (batchMenuOpen) setBatchMenuOpen(false);
        if (openSplitMenuBlockId) setOpenSplitMenuBlockId(null);
      }}
    >
      {/* Hidden per-block local audio attachment input (works even with ZERO TTS engines!) */}
      <input
        ref={perBlockAudioInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm,.aac,.opus"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = attachTargetBlockIdRef.current ?? activeBlock?.id;
          if (file && targetId) {
            onAttachAudioFileToBlock(targetId, file);
          }
          attachTargetBlockIdRef.current = null;
          e.target.value = '';
        }}
      />

      {/* Hidden TXT/SRT script import file input */}
      <input
        ref={importScriptInputRef}
        type="file"
        accept=".txt,.srt,text/plain"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            loadScriptFile(file);
          }
          e.target.value = '';
        }}
      />

      {/* ==================================================================== */}
      {/* CALM SCRIPT TOOLBAR (4–6 actions + `⋯` overflow menu)                */}
      {/* ==================================================================== */}
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div role="tablist" aria-label={tr('Modo del editor de guion', 'Script editor mode')} className="flex items-center gap-1">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'blocks'}
              onClick={() => handleSwitchMode('blocks')}
              className="px-2.5 py-1 rounded-[4px] text-[12.5px] font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: viewMode === 'blocks' ? '#212A24' : 'transparent',
                color: viewMode === 'blocks' ? THEME.accentLight : '#8A93A0',
              }}
            >
              {tr('Bloques', 'Blocks')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'continuous'}
              onClick={() => handleSwitchMode('continuous')}
              className="px-2.5 py-1 rounded-[4px] text-[12.5px] font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: viewMode === 'continuous' ? '#212A24' : 'transparent',
                color: viewMode === 'continuous' ? THEME.accentLight : '#8A93A0',
              }}
            >
              {tr('Texto continuo', 'Continuous text')}
            </button>
          </div>

          <InfoHint content="Modo por bloques para editar múltiples personajes, pausas y emociones. Usa el menú ⋯ para diccionario, importación TXT/SRT y búsqueda." />
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onAddBlock}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
          >
            {tr('+ Bloque', '+ Block')}
          </button>

          <button
            type="button"
            onClick={() => {
              setFindOpen((v) => {
                const next = !v;
                if (next) window.setTimeout(() => findInputRef.current?.focus(), 0);
                return next;
              });
              gameAudio.playCrispClick();
            }}
            title={tr('Buscar y reemplazar (Ctrl+F)', 'Find & replace (Ctrl+F)')}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center gap-1.5 hover:bg-[#1E2228] cursor-pointer"
            style={{ color: findOpen ? THEME.accentLight : '#9BA4AE' }}
          >
            <IconSearch />
            <span className="hidden sm:inline">{t('common.search')}</span>
          </button>

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setBatchMenuOpen((v) => !v);
                gameAudio.playCrispClick();
              }}
              className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-40 cursor-pointer"
            >
              {tr('Lote ▾', 'Batch ▾')}
            </button>

            {batchMenuOpen && (
              <div
                className="absolute right-0 top-full mt-1 z-30 w-56 rounded-[6px] p-1.5 flex flex-col text-[12.5px]"
                style={{
                  backgroundColor: '#1A1E24',
                  border: '1px solid #2A3038',
                  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
                }}
              >
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={() => {
                    setBatchMenuOpen(false);
                    onStartBatchGeneration('selected', selectedIds);
                  }}
                  className="px-2.5 py-1.5 rounded-[4px] text-left hover:bg-[#242932] disabled:opacity-40 flex items-center justify-between cursor-pointer"
                >
                  <span>Seleccionados</span>
                  <span className="font-mono text-[11px]" style={{ color: '#8A93A0' }}>
                    {selectedIds.size}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={missingAudioCount === 0}
                  onClick={() => {
                    setBatchMenuOpen(false);
                    onStartBatchGeneration('missing_audio', selectedIds);
                  }}
                  className="px-2.5 py-1.5 rounded-[4px] text-left hover:bg-[#242932] disabled:opacity-40 flex items-center justify-between cursor-pointer"
                >
                  <span>Sin audio</span>
                  <span className="font-mono text-[11px]" style={{ color: THEME.warningAmber }}>
                    {missingAudioCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBatchMenuOpen(false);
                    onStartBatchGeneration('all', selectedIds);
                  }}
                  className="px-2.5 py-1.5 rounded-[4px] text-left hover:bg-[#242932] flex items-center justify-between cursor-pointer"
                >
                  <span>Todo el guion</span>
                  <span className="font-mono text-[11px]" style={{ color: '#8A93A0' }}>
                    {blocks.length}
                  </span>
                </button>
              </div>
            )}
          </div>

          <StudioMoreMenu
            ariaLabel="Más acciones del editor de guion"
            items={[
              ...(viewMode === 'blocks'
                ? [
                    {
                      id: 'sel_all',
                      label: allSelected ? 'Deseleccionar todos' : 'Seleccionar todos',
                      onSelect: handleToggleSelectAll,
                    },
                  ]
                : []),
              {
                id: 'pron',
                label: `Diccionario de pronunciación (${activeRulesCount})`,
                onSelect: onOpenPronunciationModal,
              },
              {
                id: 'imp_txt',
                label: 'Importar guion TXT / SRT…',
                onSelect: () => setImportModalOpen(true),
              },
              {
                id: 'font',
                label: scriptFontSize === 'sm' ? 'Aumentar texto del editor' : 'Reducir texto del editor',
                onSelect: onToggleFontSize,
              },
            ]}
          />
        </div>
      </div>

      {/* ==================================================================== */}
      {/* COLLAPSIBLE FIND & REPLACE BAR                                       */}
      {/* ==================================================================== */}
      {findOpen && (
        <div
          className="px-2.5 sm:px-3 py-2 border-b flex flex-col gap-1.5 shrink-0"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.borderStrong,
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  navigateToMatch(
                    e.shiftKey ? clampedMatchIdx - 1 : clampedMatchIdx + 1,
                  );
                }
                if (e.key === 'Escape') {
                  setFindOpen(false);
                }
              }}
              placeholder="Buscar..."
              className="flex-1 min-w-[130px] rounded border px-2 py-1 text-xs focus:outline-none"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: findResult.error
                  ? THEME.dangerRed
                  : THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />

            <input
              type="text"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="Reemplazar por..."
              className="flex-1 min-w-[130px] rounded border px-2 py-1 text-xs focus:outline-none"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />

            {/* Option toggles */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="Distinguir mayúsculas y minúsculas"
                onClick={() =>
                  setFindOptions((o) => ({
                    ...o,
                    caseSensitive: !o.caseSensitive,
                  }))
                }
                className="px-1.5 py-1 rounded border text-[10px] font-mono font-bold"
                style={{
                  backgroundColor: findOptions.caseSensitive
                    ? THEME.accentTint
                    : THEME.bgDeep,
                  borderColor: findOptions.caseSensitive
                    ? THEME.accentPrimary
                    : THEME.borderSubtle,
                  color: findOptions.caseSensitive
                    ? THEME.accentLight
                    : THEME.textMuted,
                }}
              >
                Aa
              </button>
              <button
                type="button"
                title="Solo palabra completa"
                onClick={() =>
                  setFindOptions((o) => ({ ...o, wholeWord: !o.wholeWord }))
                }
                className="px-1.5 py-1 rounded border text-[10px] font-semibold"
                style={{
                  backgroundColor: findOptions.wholeWord
                    ? THEME.accentTint
                    : THEME.bgDeep,
                  borderColor: findOptions.wholeWord
                    ? THEME.accentPrimary
                    : THEME.borderSubtle,
                  color: findOptions.wholeWord
                    ? THEME.accentLight
                    : THEME.textMuted,
                }}
              >
                Palabra
              </button>
              <button
                type="button"
                title="Usar expresión regular"
                onClick={() =>
                  setFindOptions((o) => ({ ...o, useRegex: !o.useRegex }))
                }
                className="px-1.5 py-1 rounded border text-[10px] font-mono font-bold"
                style={{
                  backgroundColor: findOptions.useRegex
                    ? THEME.accentTint
                    : THEME.bgDeep,
                  borderColor: findOptions.useRegex
                    ? THEME.accentPrimary
                    : THEME.borderSubtle,
                  color: findOptions.useRegex
                    ? THEME.accentLight
                    : THEME.textMuted,
                }}
              >
                .*
              </button>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  title="Limitar búsqueda a los bloques seleccionados"
                  onClick={() =>
                    setFindOptions((o) => ({
                      ...o,
                      onlySelected: !o.onlySelected,
                    }))
                  }
                  className="px-1.5 py-1 rounded border text-[10px] font-semibold"
                  style={{
                    backgroundColor: findOptions.onlySelected
                      ? THEME.accentTint
                      : THEME.bgDeep,
                    borderColor: findOptions.onlySelected
                      ? THEME.accentPrimary
                      : THEME.borderSubtle,
                    color: findOptions.onlySelected
                      ? THEME.accentLight
                      : THEME.textMuted,
                  }}
                >
                  Solo selección
                </button>
              )}
            </div>

            <button
              type="button"
              aria-label="Cerrar búsqueda"
              onClick={() => setFindOpen(false)}
              className="w-6 h-6 rounded border flex items-center justify-center"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textMuted,
              }}
            >
              <X size={12} />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2">
              {findResult.error ? (
                <span style={{ color: THEME.dangerRed }}>
                  {findResult.error}
                </span>
              ) : findQuery ? (
                <span
                  className="font-mono"
                  style={{
                    color:
                      findResult.matches.length > 0
                        ? THEME.accentLight
                        : THEME.textMuted,
                  }}
                >
                  {findResult.matches.length > 0
                    ? `${clampedMatchIdx + 1}/${findResult.matches.length} · ${intFmt.format(findResult.matches.length)} coincidencia(s) en ${matchedBlockIds.size} bloque(s)`
                    : '0 coincidencias'}
                </span>
              ) : (
                <span style={{ color: THEME.textMuted }}>
                  Escribe un término para buscar en todos los bloques.
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={findResult.matches.length === 0}
                onClick={() => navigateToMatch(clampedMatchIdx - 1)}
                title="Coincidencia anterior"
                className="px-2 py-0.5 rounded border text-[11px] disabled:opacity-35"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                ↑
              </button>
              <button
                type="button"
                disabled={findResult.matches.length === 0}
                onClick={() => navigateToMatch(clampedMatchIdx + 1)}
                title="Siguiente coincidencia"
                className="px-2 py-0.5 rounded border text-[11px] disabled:opacity-35"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                ↓
              </button>
              <button
                type="button"
                disabled={!currentMatch}
                onClick={handleReplaceCurrent}
                className="px-2 py-0.5 rounded border text-[11px] font-semibold disabled:opacity-35"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                Reemplazar
              </button>
              <button
                type="button"
                disabled={findResult.matches.length === 0}
                onClick={handleReplaceAll}
                className="px-2 py-0.5 rounded text-[11px] font-bold disabled:opacity-35"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
                Reemplazar todo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* BULK ACTION BAR (Visible when 1+ blocks selected in Blocks mode)     */}
      {/* ==================================================================== */}
      {viewMode === 'blocks' && selectedIds.size > 0 && (
        <div
          className="px-2.5 sm:px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-1.5 text-[11px] shrink-0"
          style={{
            backgroundColor: THEME.accentTint,
            borderColor: THEME.accentMuted,
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-bold" style={{ color: THEME.accentLight }}>
              {selectedIds.size} seleccionado(s)
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedIds(new Set());
                gameAudio.playCrispClick();
              }}
              className="underline text-[10px]"
              style={{ color: THEME.textSecondary }}
            >
              Deseleccionar
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {/* Bulk Voice Assign */}
            <select
              aria-label="Asignar voz masivamente"
              value={bulkVoiceId}
              onChange={(e) => {
                const chosenId = e.target.value;
                setBulkVoiceId(chosenId);
                const found = voiceResources.find((v) => v.id === chosenId);
                if (found) {
                  onBulkAssignVoice(selectedArray, found);
                  setBulkVoiceId('');
                }
              }}
              className="rounded border px-1.5 py-0.5 text-[11px] max-w-[165px]"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                color: THEME.textPrimary,
              }}
            >
              <option value="">Asignar voz…</option>
              {voiceResources.map((v) => {
                const lang = getDocumentedLanguageLabel(v);
                return (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {lang ? ` · ${lang}` : ''}
                  </option>
                );
              })}
            </select>

            {/* Bulk Preset Assign */}
            <select
              aria-label="Asignar preajuste masivamente"
              value={bulkPresetId}
              onChange={(e) => {
                const pId = e.target.value;
                setBulkPresetId(pId);
                if (pId) {
                  onBulkAssignPreset(selectedArray, pId);
                  setBulkPresetId('');
                }
              }}
              className="rounded border px-1.5 py-0.5 text-[11px] max-w-[140px]"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                color: THEME.textPrimary,
              }}
            >
              <option value="">Preajuste…</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            {/* Bulk Pauses (Antes / Después ms) */}
            {onBulkSetPauses && (
              <div
                className="flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px]"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderStrong,
                }}
              >
                <span style={{ color: THEME.textMuted }}>Pausa</span>
                <input
                  type="number"
                  min={0}
                  max={30000}
                  step={50}
                  value={bulkPauseBeforeDraft}
                  onChange={(e) => setBulkPauseBeforeDraft(e.target.value)}
                  placeholder="Ant."
                  aria-label="Pausa antes masiva en ms"
                  className="w-11 bg-transparent text-right focus:outline-none"
                  style={{ color: THEME.textPrimary }}
                />
                <span style={{ color: THEME.textMuted }}>/</span>
                <input
                  type="number"
                  min={0}
                  max={30000}
                  step={50}
                  value={bulkPauseAfterDraft}
                  onChange={(e) => setBulkPauseAfterDraft(e.target.value)}
                  placeholder="Desp."
                  aria-label="Pausa después masiva en ms"
                  className="w-11 bg-transparent text-right focus:outline-none"
                  style={{ color: THEME.textPrimary }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const beforeVal =
                      bulkPauseBeforeDraft.trim() !== ''
                        ? clampPauseMs(bulkPauseBeforeDraft, 0)
                        : null;
                    const afterVal =
                      bulkPauseAfterDraft.trim() !== ''
                        ? clampPauseMs(bulkPauseAfterDraft, 0)
                        : null;
                    if (beforeVal !== null || afterVal !== null) {
                      onBulkSetPauses(selectedArray, beforeVal, afterVal);
                      setBulkPauseBeforeDraft('');
                      setBulkPauseAfterDraft('');
                    }
                  }}
                  className="px-1 py-0.2 rounded font-bold"
                  style={{
                    backgroundColor: THEME.accentTint,
                    color: THEME.accentLight,
                  }}
                >
                  OK
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onSplitBlocks(selectedArray, 'sentences')}
              className="px-2 py-0.5 rounded border font-semibold hover:opacity-90"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                color: THEME.textPrimary,
              }}
            >
              Dividir oraciones
            </button>

            <button
              type="button"
              onClick={() => onDuplicateBlocks(selectedArray)}
              className="px-2 py-0.5 rounded border font-semibold hover:opacity-90"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                color: THEME.textPrimary,
              }}
            >
              Duplicar
            </button>

            {onSendBlocksToMultitrack && (
              <button
                type="button"
                onClick={() => onSendBlocksToMultitrack(selectedArray)}
                className="px-2 py-0.5 rounded border font-semibold hover:opacity-90"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.accentMuted,
                  color: THEME.accentLight,
                }}
              >
                Enviar a Multipista
              </button>
            )}

            <button
              type="button"
              disabled={isBusy}
              onClick={() => onStartBatchGeneration('selected', selectedIds)}
              className="px-2 py-0.5 rounded font-bold disabled:opacity-45"
              style={{
                backgroundColor: THEME.accentPrimary,
                color: THEME.bgDeep,
              }}
            >
              Generar lote
            </button>

            <button
              type="button"
              onClick={() => {
                onDeleteBlocks(selectedArray);
                setSelectedIds(new Set());
              }}
              className="px-2 py-0.5 rounded border font-semibold hover:opacity-90"
              style={{
                backgroundColor: 'rgba(196, 102, 102, 0.16)',
                borderColor: THEME.dangerRed,
                color: THEME.dangerRed,
              }}
            >
              Eliminar
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* BATCH GENERATION PROGRESS BAR                                        */}
      {/* ==================================================================== */}
      {batchProgress?.running && (
        <div
          className="px-3 py-2 border-b flex flex-col gap-1.5 shrink-0"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.accentPrimary,
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span
              className="font-semibold flex items-center gap-1.5 min-w-0 truncate"
              style={{ color: THEME.accentLight }}
            >
              <Activity size={13} className="animate-pulse shrink-0" />
              <span className="truncate">
                Lote: bloque {batchProgress.currentIndex} de{' '}
                {batchProgress.total} — {batchProgress.currentBlockTitle}
              </span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[10px]" style={{ color: THEME.textSecondary }}>
                {batchProgress.generatedCount} ok
                {batchProgress.errorCount > 0
                  ? ` · ${batchProgress.errorCount} err`
                  : ''}
              </span>
              <button
                type="button"
                onClick={onCancelGeneration}
                className="px-2 py-0.5 rounded border text-[10px] font-bold"
                style={{
                  backgroundColor: 'rgba(196, 102, 102, 0.14)',
                  borderColor: THEME.dangerRed,
                  color: THEME.dangerRed,
                }}
              >
                Cancelar lote
              </button>
            </div>
          </div>
          <div
            className="w-full h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: THEME.bgDeep }}
          >
            <div
              className="h-full transition-all duration-150"
              style={{
                width: `${Math.max(4, Math.round((batchProgress.currentIndex / Math.max(1, batchProgress.total)) * 100))}%`,
                backgroundColor: THEME.accentPrimary,
              }}
            />
          </div>
        </div>
      )}

      {/* Inline Real Download Progress Strip (only on explicit user download) */}
      {busyProviderInfo?.detail.status === 'initializing' &&
        busyProviderInfo.detail.downloadProgress && (
          <div
            className="px-3 py-2 border-b flex flex-col gap-1 shrink-0"
            style={{
              backgroundColor: THEME.bgSurface,
              borderColor: THEME.borderSubtle,
            }}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                className="font-semibold truncate flex items-center gap-1.5"
                style={{ color: THEME.accentLight }}
              >
                <Activity size={13} className="animate-pulse shrink-0" />
                <span className="truncate">
                  {busyProviderInfo.provider.name}:{' '}
                  {busyProviderInfo.detail.downloadProgress.statusText}
                </span>
              </span>
              <span className="font-mono font-bold shrink-0">
                {Math.round(busyProviderInfo.detail.downloadProgress.percent)}%
              </span>
            </div>
            <div
              className="w-full h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: THEME.bgDeep }}
            >
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${Math.max(2, Math.min(100, busyProviderInfo.detail.downloadProgress.percent))}%`,
                  backgroundColor: THEME.accentPrimary,
                }}
              />
            </div>
            <div
              className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono"
              style={{ color: THEME.textMuted }}
            >
              <span className="truncate max-w-[220px]">
                {busyProviderInfo.detail.downloadProgress.activeFile}
              </span>
              <span>
                {busyProviderInfo.detail.downloadProgress.totalBytes > 0
                  ? `${formatMb(busyProviderInfo.detail.downloadProgress.loadedBytes)} / ${formatMb(busyProviderInfo.detail.downloadProgress.totalBytes)}`
                  : busyProviderInfo.detail.backend || 'Preparando'}
              </span>
            </div>
          </div>
        )}

      {/* Infrastructure errors/config live in header indicator & Preferencias */}

      {/* ==================================================================== */}
      {/* BODY: CONTINUOUS TEXT MODE  OR  INDEPENDENT BLOCKS MODE              */}
      {/* ==================================================================== */}
      {viewMode === 'continuous' ? (
        <div className="flex-1 min-h-0 flex flex-col p-2.5 gap-2 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <span style={{ color: THEME.textSecondary }}>
                Separa los bloques con una línea en blanco. Los metadatos y audios adjuntos se conservan al sincronizar.
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSpeakerHeaders}
                  onChange={(e) => {
                    const next = e.target.checked;
                    if (continuousDirtyRef.current) {
                      commitContinuousText('paragraphs', false);
                    }
                    setIncludeSpeakerHeaders(next);
                    setContinuousDraft(blocksToContinuousText(blocks, next));
                    gameAudio.playCrispClick();
                  }}
                  style={{ accentColor: THEME.accentPrimary }}
                />
                <span style={{ color: THEME.textMuted }}>
                  Etiquetas [Personaje]
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => commitContinuousText('paragraphs', true)}
                className="px-2.5 py-1 rounded border text-[11px] font-semibold hover:opacity-90"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.accentMuted,
                  color: THEME.accentLight,
                }}
              >
                Dividir por párrafos
              </button>
              <button
                type="button"
                onClick={() => commitContinuousText('sentences', true)}
                className="px-2.5 py-1 rounded border text-[11px] font-semibold hover:opacity-90"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                Dividir por oraciones
              </button>
            </div>
          </div>

          <textarea
            aria-label="Editor de guion en modo texto continuo"
            value={continuousDraft}
            onChange={(e) => {
              continuousDirtyRef.current = true;
              setContinuousDraft(e.target.value);
            }}
            onBlur={() => {
              if (continuousDirtyRef.current) {
                commitContinuousText('paragraphs', false);
              }
            }}
            placeholder="Escribe o pega tu guion completo aquí. Usa líneas en blanco para separar párrafos..."
            className={`flex-1 min-h-0 w-full rounded-md border p-3 resize-none leading-relaxed focus:outline-none overflow-y-auto touch-auto ${
              scriptFontSize === 'base' ? 'text-sm sm:text-base' : 'text-xs sm:text-[13px]'
            }`}
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: THEME.borderStrong,
              color: THEME.textPrimary,
            }}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto touch-auto p-2.5 flex flex-col gap-2">
          {blocks.length === 0 ? (
            <div
              className="border border-dashed p-6 text-center flex flex-col items-center gap-2.5 text-xs"
              style={{
                borderColor: THEME.borderStrong,
                borderRadius: '3px',
                color: THEME.textSecondary,
              }}
            >
              <span>El guion aún no tiene bloques de diálogo.</span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onAddBlock}
                  className="px-3 py-1.5 text-xs font-bold"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    borderRadius: '2px',
                    color: THEME.bgDeep,
                  }}
                >
                  + Nuevo bloque
                </button>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="px-3 py-1.5 border text-xs font-semibold"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderStrong,
                    borderRadius: '2px',
                    color: THEME.textPrimary,
                  }}
                >
                  Importar TXT/SRT
                </button>
              </div>
            </div>
          ) : (
            blocks.map((block, idx) => {
            const isSelected = block.id === activeBlock?.id;
            const isChecked = selectedIds.has(block.id);
            const isMatchHighlighted = matchedBlockIds.has(block.id);
            const isCurrentSearchTarget = currentMatch?.blockId === block.id;
            const clip = clips[block.id];
            const blockNum = String(idx + 1).padStart(2, '0');
            const stateBadge = getBlockStateBadge(block.generationState);
            const isNeuralDirty = isBlockNeuralParamsDirty(
              block,
              pronunciationRules,
            );
            const voiceRes = resolveBlockVoiceResource(block);
            const metrics = countTextMetrics(block.text);
            const isDragTargetTop =
              dropIndicator !== null &&
              dropIndicator.index === idx &&
              dropIndicator.position === 'top';
            const isDragTargetBottom =
              dropIndicator !== null &&
              dropIndicator.index === idx &&
              dropIndicator.position === 'bottom';
            const isAudioDropTarget = audioDropBlockId === block.id;

            return (
              <div
                key={block.id}
                ref={(el) => {
                  blockCardRefs.current[block.id] = el;
                }}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    handleToggleSelectBlock(block.id, idx, false);
                    return;
                  }
                  if (e.shiftKey) {
                    e.preventDefault();
                    handleToggleSelectBlock(block.id, idx, true);
                    return;
                  }
                  if (activeBlockId !== block.id) {
                    onSelectActiveBlock(block.id);
                  }
                }}
                onContextMenu={(e) => {
                  if ((e.target as HTMLElement)?.closest('textarea, input')) {
                    return;
                  }
                  e.preventDefault();
                  e.stopPropagation();
                  if (activeBlockId !== block.id) {
                    onSelectActiveBlock(block.id);
                  }
                  setBlockContextMenu({
                    blockId: block.id,
                    x: e.clientX,
                    y: e.clientY,
                  });
                }}
                onDragOver={(e) => {
                  const hasFiles =
                    e.dataTransfer.types &&
                    Array.from(e.dataTransfer.types).includes('Files');
                  if (hasFiles) {
                    e.preventDefault();
                    if (audioDropBlockId !== block.id) {
                      setAudioDropBlockId(block.id);
                    }
                    return;
                  }
                  if (draggingIndex === null || draggingIndex === idx) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos =
                    e.clientY - rect.top < rect.height / 2 ? 'top' : 'bottom';
                  setDropIndicator({ index: idx, position: pos });
                }}
                onDragLeave={() => {
                  if (audioDropBlockId === block.id) {
                    setAudioDropBlockId(null);
                  }
                  if (dropIndicator?.index === idx) {
                    setDropIndicator(null);
                  }
                }}
                onDrop={(e) => {
                  const files = e.dataTransfer.files;
                  if (files && files.length > 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    setAudioDropBlockId(null);
                    const first = files[0];
                    if (
                      /\.(txt|srt)$/i.test(first.name) ||
                      first.type === 'text/plain'
                    ) {
                      loadScriptFile(first);
                    } else {
                      onAttachAudioFileToBlock(block.id, first);
                    }
                    return;
                  }
                  if (draggingIndex === null) return;
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos =
                    e.clientY - rect.top < rect.height / 2 ? 'top' : 'bottom';
                  let targetIdx = pos === 'top' ? idx : idx + 1;
                  if (draggingIndex < targetIdx) targetIdx -= 1;
                  if (targetIdx !== draggingIndex) {
                    onReorderBlock(draggingIndex, targetIdx);
                  }
                  setDraggingIndex(null);
                  setDropIndicator(null);
                }}
                className="group rounded-[5px] px-3.5 py-3 flex flex-col gap-2 transition-colors relative"
                style={{
                  backgroundColor: isSelected ? '#1C2220' : '#13161A',
                  borderLeft: isAudioDropTarget
                    ? `2px solid ${THEME.accentLight}`
                    : isCurrentSearchTarget
                      ? `2px solid ${THEME.warningAmber}`
                      : isSelected
                        ? `2px solid ${THEME.accentPrimary}`
                        : '2px solid transparent',
                  opacity: draggingIndex === idx ? 0.55 : 1,
                }}
              >
                {/* Desaturated Sage Drop Indicator Lines */}
                {isDragTargetTop && (
                  <div
                    className="pointer-events-none absolute left-1 right-1 -top-[2px] h-[2.5px] rounded-full z-10"
                    style={{ backgroundColor: THEME.accentLight }}
                  />
                )}
                {isDragTargetBottom && (
                  <div
                    className="pointer-events-none absolute left-1 right-1 -bottom-[2px] h-[2.5px] rounded-full z-10"
                    style={{ backgroundColor: THEME.accentLight }}
                  />
                )}

                {isAudioDropTarget && (
                  <div
                    className="pointer-events-none absolute inset-0 rounded-md z-10 flex items-center justify-center text-xs font-semibold"
                    style={{
                      backgroundColor: 'rgba(126, 154, 132, 0.22)',
                      color: THEME.accentLight,
                    }}
                  >
                    Soltar archivo de audio para adjuntar al bloque {blockNum}
                  </div>
                )}

                {/* ROW 1: Handle + Checkbox + Index + Title + Voice + Preset + Emotion + State Badge */}
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                    {/* Dedicated Drag Handle (zero interference with textarea!) */}
                    <div
                      draggable
                      title="Arrastrar para reordenar bloque"
                      aria-label={`Arrastrar bloque ${blockNum}`}
                      onClick={(e) => e.stopPropagation()}
                      onDragStart={(e) => {
                        setDraggingIndex(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', block.id);
                      }}
                      onDragEnd={() => {
                        setDraggingIndex(null);
                        setDropIndicator(null);
                      }}
                      className="cursor-grab active:cursor-grabbing px-0.5 py-1 rounded hover:bg-[#23272E] shrink-0"
                      style={{ color: THEME.textMuted }}
                    >
                      <IconGrip />
                    </div>

                    {/* Multi-select checkbox */}
                    <input
                      type="checkbox"
                      checked={isChecked}
                      aria-label={`Seleccionar bloque ${blockNum}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleSelectBlock(block.id, idx, e.shiftKey);
                      }}
                      onChange={() => {}}
                      className="cursor-pointer shrink-0"
                      style={{ accentColor: THEME.accentPrimary }}
                    />

                    {/* Accessible Move Up / Down for touch & keyboard */}
                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={`Subir bloque ${blockNum}`}
                        title="Subir bloque"
                        onClick={() => onReorderBlock(idx, idx - 1)}
                        className="w-5 h-5 rounded border text-[10px] flex items-center justify-center disabled:opacity-25 hover:opacity-90"
                        style={{
                          backgroundColor: THEME.bgPanel,
                          borderColor: THEME.borderSubtle,
                          color: THEME.textSecondary,
                        }}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === blocks.length - 1}
                        aria-label={`Bajar bloque ${blockNum}`}
                        title="Bajar bloque"
                        onClick={() => onReorderBlock(idx, idx + 1)}
                        className="w-5 h-5 rounded border text-[10px] flex items-center justify-center disabled:opacity-25 hover:opacity-90"
                        style={{
                          backgroundColor: THEME.bgPanel,
                          borderColor: THEME.borderSubtle,
                          color: THEME.textSecondary,
                        }}
                      >
                        ↓
                      </button>
                    </div>

                    {/* Block index badge */}
                    <span
                      className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0"
                      style={{
                        backgroundColor: isSelected
                          ? THEME.accentTint
                          : THEME.bgPanel,
                        color: isSelected
                          ? THEME.accentLight
                          : THEME.textMuted,
                      }}
                    >
                      {blockNum}
                    </span>

                    {/* Editable Character / Title tag */}
                    <input
                      type="text"
                      aria-label={`Personaje o título del bloque ${blockNum}`}
                      value={block.title}
                      onClick={(e) => e.stopPropagation()}
                      onFocus={() => onSelectActiveBlock(block.id)}
                      onChange={(e) =>
                        onUpdateBlock(block.id, { title: e.target.value })
                      }
                      placeholder="Personaje / escena"
                      className="bg-transparent text-xs font-semibold focus:outline-none min-w-[84px] max-w-[140px] border-b border-transparent focus:border-[#7E9A84]"
                      style={{ color: THEME.textPrimary }}
                    />

                    {/* Assigned Voice Selector Trigger (opens contextual VoiceSelectorPanel) */}
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={voicePickerBlockId === block.id}
                      aria-label={`Voz asignada al bloque ${blockNum}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        voicePickerAnchorRef.current = e.currentTarget;
                        setVoicePickerBlockId(block.id);
                        gameAudio.playCrispClick();
                      }}
                      className="rounded-[4px] border px-2 py-0.5 text-[11px] max-w-[180px] truncate transition-colors hover:border-[var(--vf-border-strong)] cursor-pointer"
                      style={{
                        backgroundColor: 'var(--vf-bg-secondary)',
                        borderColor:
                          voicePickerBlockId === block.id
                            ? 'var(--vf-accent)'
                            : block.audioOrigin === 'imported'
                              ? 'var(--vf-imported-border)'
                              : 'var(--vf-border-subtle)',
                        color:
                          block.audioOrigin === 'imported'
                            ? 'var(--vf-imported-light)'
                            : voiceRes
                              ? 'var(--vf-text-primary)'
                              : 'var(--vf-text-tertiary)',
                      }}
                    >
                      {voiceRes
                        ? voiceRes.name
                        : voiceResources.length === 0
                          ? 'Sin voces disponibles'
                          : 'Elegir voz…'}
                    </button>

                    {/* Preset Selector */}
                    <select
                      aria-label={`Preajuste del bloque ${blockNum}`}
                      value={block.presetId ?? ''}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        if (e.target.value) {
                          onBulkAssignPreset([block.id], e.target.value);
                        }
                      }}
                      className="rounded border px-1.5 py-0.5 text-[10px] max-w-[125px]"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textSecondary,
                      }}
                    >
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    {/* Emotion Selector */}
                    <select
                      aria-label={`Emoción del bloque ${blockNum}`}
                      value={block.emotion}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateBlock(block.id, {
                          emotion: e.target.value as EmotionTone,
                        })
                      }
                      className="rounded border px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textSecondary,
                      }}
                    >
                      {EMOTION_OPTIONS.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.label}
                        </option>
                      ))}
                    </select>

                    {/* Minimal contextual status only (no stacked badge clutter) */}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isNeuralDirty && (
                      <span
                        title="Texto, voz, emoción o diccionario modificados tras la última síntesis. Pulsa Generar para actualizar."
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: THEME.warningAmber }}
                      />
                    )}
                    <span
                      className={`text-[11.5px] whitespace-nowrap ${
                        block.generationState === 'generating' ? 'animate-pulse' : ''
                      }`}
                      style={{
                        color:
                          block.generationState === 'synthesis_error'
                            ? THEME.dangerRed
                            : block.generationState === 'generated' ||
                                block.generationState === 'imported'
                              ? '#A7B0BA'
                              : '#6D7684',
                      }}
                    >
                      {stateBadge.label}
                    </span>
                    {clip?.isClipping && (
                      <span
                        title="Saturación de audio: baja el volumen para evitar distorsión"
                        className="text-[11px] font-mono font-semibold"
                        style={{ color: THEME.dangerRed }}
                      >
                        SAT
                      </span>
                    )}
                  </div>
                </div>

                {/* Deferred TTS Voice Identity Binding Banner (when a VoicePreset targets a pending or newly-connected engine) */}
                {block.deferredVoiceBinding && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="rounded border px-2 py-1 text-[10.5px] flex flex-wrap items-center justify-between gap-2"
                    style={{
                      backgroundColor: block.deferredVoiceBinding.pending
                        ? 'rgba(201, 162, 91, 0.12)'
                        : THEME.accentTint,
                      borderColor: block.deferredVoiceBinding.pending
                        ? THEME.warningAmber
                        : THEME.accentPrimary,
                      color: THEME.textPrimary,
                    }}
                  >
                    <span className="leading-snug">
                      {block.deferredVoiceBinding.pending ? (
                        <>
                          <strong style={{ color: THEME.warningAmber }}>
                            Motor pendiente ({block.deferredVoiceBinding.targetProviderName}):
                          </strong>{' '}
                          Identidad «{block.deferredVoiceBinding.presetName}» (voz{' '}
                          <code className="font-mono">
                            {block.deferredVoiceBinding.targetVoiceId}
                          </code>
                          ) conservada · Se restaurará al conectar.
                        </>
                      ) : (
                        <>
                          <strong style={{ color: THEME.accentLight }}>
                            Motor conectado ({block.deferredVoiceBinding.targetProviderName}):
                          </strong>{' '}
                          Identidad «{block.deferredVoiceBinding.presetName}» lista para restaurar.
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {!block.deferredVoiceBinding.pending &&
                        onRestoreDeferredBlock && (
                          <button
                            type="button"
                            onClick={() => onRestoreDeferredBlock(block.id)}
                            className="px-2 py-0.5 rounded text-[10px] font-bold"
                            style={{
                              backgroundColor: THEME.accentPrimary,
                              color: THEME.bgDeep,
                            }}
                          >
                            Restaurar identidad
                          </button>
                        )}
                      {onClearDeferredBlock && (
                        <button
                          type="button"
                          aria-label="Descartar enlace diferido"
                          onClick={() => onClearDeferredBlock(block.id)}
                          className="text-xs px-1.5 py-0.5 rounded border"
                          style={{
                            backgroundColor: THEME.bgPanel,
                            borderColor: THEME.borderSubtle,
                            color: THEME.textSecondary,
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Inline Error de síntesis diagnostic (non-destructive) */}
                {block.generationState === 'synthesis_error' &&
                  block.generationError && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="rounded border px-2 py-1 text-[11px] flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: 'rgba(196, 102, 102, 0.12)',
                        borderColor: THEME.dangerRed,
                        color: THEME.textPrimary,
                      }}
                    >
                      <span className="leading-snug">
                        <strong style={{ color: THEME.dangerRed }}>
                          Error de síntesis:
                        </strong>{' '}
                        {block.generationError}
                      </span>
                      <button
                        type="button"
                        aria-label="Cerrar error de síntesis"
                        onClick={() => onDismissBlockError(block.id)}
                        className="text-xs px-1.5 py-0.5 rounded border shrink-0"
                        style={{
                          backgroundColor: THEME.bgPanel,
                          borderColor: THEME.borderSubtle,
                          color: THEME.textSecondary,
                        }}
                      >
                        ×
                      </button>
                    </div>
                  )}

                {/* ROW 2: Dialogue Textarea */}
                <textarea
                  rows={2}
                  aria-label={`Diálogo del bloque ${blockNum}`}
                  value={block.text}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={() => onSelectActiveBlock(block.id)}
                  onChange={(e) =>
                    onUpdateBlock(block.id, { text: e.target.value })
                  }
                  placeholder="Escribe el diálogo o narración de este bloque..."
                  className={`w-full rounded border px-2.5 py-1.5 resize-y leading-relaxed focus:outline-none select-text ${
                    scriptFontSize === 'base'
                      ? 'text-sm sm:text-base'
                      : 'text-xs sm:text-[13px]'
                  }`}
                  style={{
                    backgroundColor: THEME.bgPanel,
                    borderColor: isSelected
                      ? 'rgba(126, 154, 132, 0.45)'
                      : THEME.borderSubtle,
                    color: THEME.textPrimary,
                  }}
                />

                {/* ROW 3: Pauses, DSP Summary, Counters, Estimated vs Real Duration & Compact Actions */}
                <div
                  className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[10px]"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Left metadata cluster: pauses + DSP + counters + durations */}
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {/* Inline Pauses Before / After */}
                    <div
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textSecondary,
                      }}
                      title="Pausas configurables antes y después del bloque (ms)"
                    >
                      <span style={{ color: THEME.textMuted }}>Antes</span>
                      <input
                        type="number"
                        min={0}
                        max={30000}
                        step={50}
                        aria-label={`Pausa antes del bloque ${blockNum} en ms`}
                        value={block.pauseBeforeMs}
                        onChange={(e) =>
                          onUpdateBlock(block.id, {
                            pauseBeforeMs: clampPauseMs(e.target.value, 0),
                          })
                        }
                        className="w-12 bg-transparent text-right focus:outline-none"
                        style={{ color: THEME.textPrimary }}
                      />
                      <span style={{ color: THEME.textMuted }}>ms · Desp.</span>
                      <input
                        type="number"
                        min={0}
                        max={30000}
                        step={50}
                        aria-label={`Pausa después del bloque ${blockNum} en ms`}
                        value={block.pauseAfterMs}
                        onChange={(e) =>
                          onUpdateBlock(block.id, {
                            pauseAfterMs: clampPauseMs(e.target.value, 0),
                          })
                        }
                        className="w-12 bg-transparent text-right focus:outline-none"
                        style={{ color: THEME.textPrimary }}
                      />
                      <span style={{ color: THEME.textMuted }}>ms</span>
                    </div>

                    {/* Per-block Real-Time DSP summary quick access */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectActiveBlock(block.id);
                        onFocusInspector();
                      }}
                      title="Efectos de voz: se aplican al instante sin generar el audio de nuevo"
                      className="px-1.5 py-0.5 rounded border font-mono hover:opacity-90 flex items-center gap-1"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        borderColor: THEME.accentMuted,
                        color: THEME.accentLight,
                      }}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: THEME.accentLight }}
                      />
                      <span>Efectos · {summarizeDspChip(block)}</span>
                    </button>

                    {/* Word / Char counters */}
                    <span
                      className="font-mono"
                      style={{ color: THEME.textMuted }}
                    >
                      {intFmt.format(metrics.words)} pal. ·{' '}
                      {intFmt.format(metrics.chars)} car.
                    </span>

                    {/* Estimated vs Real Duration (NEVER faked) */}
                    <span
                      className="font-mono"
                      style={{ color: THEME.textSecondary }}
                      title="Duración estimada (incluye pausas) vs duración real del AudioAsset"
                    >
                      Est. {numFmt.format(block.estimatedDurationSec)} s ·{' '}
                      <strong
                        style={{
                          color:
                            block.realDurationSec !== null
                              ? block.audioOrigin === 'imported'
                                ? THEME.importedLight
                                : THEME.accentLight
                              : THEME.textMuted,
                        }}
                      >
                        {block.realDurationSec !== null
                          ? `Real ${numFmt.format(block.realDurationSec)} s`
                          : 'Sin audio guardado'}
                      </strong>
                    </span>

                    {/* Optional preserved SRT timing pill */}
                    {block.srtTiming && (
                      <span
                        className="font-mono px-1.5 py-0.5 rounded border"
                        style={{
                          backgroundColor: THEME.bgPanel,
                          borderColor: THEME.borderSubtle,
                          color: THEME.textMuted,
                        }}
                      >
                        SRT {formatSrtTimeMs(block.srtTiming.startMs)} →{' '}
                        {formatSrtTimeMs(block.srtTiming.endMs)}
                      </span>
                    )}

                    {/* Attached file name if imported */}
                    {block.sourceFileName && (
                      <span
                        className="font-mono truncate max-w-[140px]"
                        style={{ color: THEME.importedLight }}
                        title={block.sourceFileName}
                      >
                        {block.sourceFileName}
                      </span>
                    )}
                  </div>

                  {/* Right discreet block actions: Play + Generate + `⋯` menu */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title={tr('Reproducir bloque', 'Play block')}
                      onClick={() => {
                        onSelectActiveBlock(block.id);
                        onPlayBlock(block);
                      }}
                      className="px-2 py-1 rounded-[4px] flex items-center gap-1 text-[12px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
                    >
                      <Play size={11} />
                      <span>{t('common.play')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      title={tr('Generar este bloque', 'Generate this block')}
                      onClick={() => {
                        onSelectActiveBlock(block.id);
                        onSynthesizeBlock(block);
                      }}
                      className="px-2 py-1 rounded-[4px] flex items-center gap-1 text-[12px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-40 cursor-pointer"
                    >
                      <Sparkles size={11} />
                      <span>{tr('Generar', 'Generate')}</span>
                    </button>

                    <StudioMoreMenu
                      ariaLabel={`Opciones del bloque ${blockNum}`}
                      items={[
                        {
                          id: 'attach',
                          label: 'Adjuntar audio local…',
                          onSelect: () => {
                            attachTargetBlockIdRef.current = block.id;
                            perBlockAudioInputRef.current?.click();
                          },
                        },
                        {
                          id: 'split_p',
                          label: 'Dividir por párrafos',
                          onSelect: () => onSplitBlocks([block.id], 'paragraphs'),
                        },
                        {
                          id: 'split_s',
                          label: 'Dividir por oraciones',
                          onSelect: () => onSplitBlocks([block.id], 'sentences'),
                        },
                        {
                          id: 'dup',
                          label: 'Duplicar bloque',
                          onSelect: () => onDuplicateBlocks([block.id]),
                        },
                        ...(onSendBlocksToMultitrack
                          ? [
                              {
                                id: 'send_mt',
                                label: 'Enviar a Multipista',
                                disabled: !clips[block.id],
                                onSelect: () => onSendBlocksToMultitrack([block.id]),
                              },
                            ]
                          : []),
                        ...(block.audioAssetId || clips[block.id]
                          ? [
                              {
                                id: 'clr_audio',
                                label: 'Retirar audio del bloque',
                                onSelect: () => onClearBlockAudio(block.id),
                              },
                            ]
                          : []),
                        { id: 'sep1', separator: true },
                        {
                          id: 'del',
                          label: 'Eliminar bloque',
                          danger: true,
                          onSelect: () => onDeleteBlocks([block.id]),
                        },
                      ]}
                    />
                  </div>
                </div>
              </div>
            );
          })
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SCRIPT SUMMARY FOOTER                                                */}
      {/* ==================================================================== */}
      <div
        className="px-2.5 sm:px-3 py-2 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          backgroundColor: THEME.bgPanel,
          borderColor: THEME.borderSubtle,
        }}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0 text-[11px]">
          {/* Active & Total Word/Char Counters */}
          <span className="font-mono" style={{ color: THEME.textSecondary }}>
            Total: {intFmt.format(summary.blockCount)} blq. ·{' '}
            {intFmt.format(summary.totalWords)} pal. ·{' '}
            {intFmt.format(summary.totalChars)} car.
          </span>

          {activeBlock && (
            <span
              className="hidden xl:inline font-mono"
              style={{ color: THEME.textMuted }}
            >
              (Activo: {intFmt.format(activeBlockMetrics.words)} pal. ·{' '}
              {intFmt.format(activeBlockMetrics.chars)} car.)
            </span>
          )}

          {/* Estimated vs Real Duration */}
          <span
            className="font-mono flex items-center gap-1"
            style={{ color: THEME.textSecondary }}
          >
            <Clock size={11} style={{ color: THEME.textMuted }} />
            Est. {numFmt.format(summary.totalEstimatedDurationSec)} s ·{' '}
            <strong
              style={{
                color:
                  summary.blocksWithRealAudio > 0
                    ? THEME.accentLight
                    : THEME.textMuted,
              }}
            >
              {summary.blocksWithRealAudio > 0
                ? `Real ${numFmt.format(summary.totalRealWithPausesSec)} s (${summary.blocksWithRealAudio}/${summary.blockCount})`
                : 'Real: Sin audio'}
            </strong>
          </span>

        </div>

        {/* Right Primary CTA */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {isActiveBlockNeuralDirty && !isBusy && (
            <span
              className="text-[10px] font-mono px-2 py-1 rounded border whitespace-nowrap"
              style={{
                backgroundColor: 'rgba(201, 162, 91, 0.14)',
                borderColor: THEME.warningAmber,
                color: THEME.warningAmber,
              }}
            >
              Texto o voz modificados · Genera de nuevo para actualizar
            </span>
          )}
          {isBusy && (
            <button
              type="button"
              onClick={onCancelGeneration}
              className="px-2.5 py-1.5 rounded-md border font-semibold text-xs min-h-[34px]"
              style={{
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.dangerRed,
                color: THEME.dangerRed,
              }}
            >
              Cancelar
            </button>
          )}

          <button
            type="button"
            disabled={busyProviderInfo?.detail.status === 'initializing'}
            onClick={() => {
              if (!activeBlock) return;
              if (viewMode === 'continuous' && continuousDirtyRef.current) {
                commitContinuousText('paragraphs', false);
              }
              if (isActiveLiveSpeechOnly) {
                onPlayBlock(activeBlock);
              } else {
                onSynthesizeBlock(activeBlock);
              }
            }}
            className="px-3.5 py-1.5 rounded-md font-bold text-xs sm:text-sm min-h-[34px] flex items-center gap-1.5 hover:opacity-95 transition-opacity shrink-0 disabled:opacity-50"
            style={{
              backgroundColor: THEME.accentPrimary,
              color: THEME.bgDeep,
            }}
          >
            {isActiveLiveSpeechOnly ? (
              <Play size={13} />
            ) : busyProviderInfo ? (
              <Activity size={13} className="animate-pulse" />
            ) : (
              <Sparkles size={13} />
            )}
            <span>{primaryActionLabel}</span>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TXT / SRT IMPORT MODAL OVERLAY (Inside Editor / Centered Cleanly)    */}
      {/* ==================================================================== */}
      {/* Unified Right-Click Context Menu for Script Blocks */}
      {blockContextMenu &&
        (() => {
          const target = blocks.find((b) => b.id === blockContextMenu.blockId);
          if (!target) return null;
          const items: StudioContextMenuItem[] = [
            {
              id: 'play',
              label: 'Reproducir bloque',
              onSelect: () => onPlayBlock(target),
            },
            {
              id: 'gen',
              label: 'Generar con proveedor TTS',
              shortcut: shortcutRegistry.getDisplayLabel('script.generate_active'),
              disabled: isBusy,
              onSelect: () => onSynthesizeBlock(target),
            },
            {
              id: 'attach',
              label: 'Adjuntar audio local…',
              onSelect: () => {
                attachTargetBlockIdRef.current = target.id;
                perBlockAudioInputRef.current?.click();
              },
            },
            { id: 'sep1', separator: true },
            {
              id: 'split_p',
              label: 'Dividir por párrafos',
              onSelect: () => onSplitBlocks([target.id], 'paragraphs'),
            },
            {
              id: 'split_s',
              label: 'Dividir por oraciones',
              onSelect: () => onSplitBlocks([target.id], 'sentences'),
            },
            {
              id: 'dup',
              label: 'Duplicar bloque',
              onSelect: () => onDuplicateBlocks([target.id]),
            },
            ...(onSendBlocksToMultitrack
              ? [
                  {
                    id: 'send_mt',
                    label: 'Enviar a Multipista',
                    disabled: !clips[target.id],
                    onSelect: () => onSendBlocksToMultitrack([target.id]),
                  } as StudioContextMenuItem,
                ]
              : []),
            ...(target.audioAssetId || clips[target.id]
              ? [
                  {
                    id: 'clr_audio',
                    label: 'Retirar audio del bloque',
                    onSelect: () => onClearBlockAudio(target.id),
                  } as StudioContextMenuItem,
                ]
              : []),
            { id: 'sep2', separator: true },
            {
              id: 'del',
              label: 'Eliminar bloque',
              danger: true,
              onSelect: () => onDeleteBlocks([target.id]),
            },
          ];
          return (
            <StudioContextMenu
              open
              x={blockContextMenu.x}
              y={blockContextMenu.y}
              items={items}
              ariaLabel={`Opciones de ${target.title}`}
              onClose={() => setBlockContextMenu(null)}
            />
          );
        })()}

      {importModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Importar guion TXT o SRT"
          className="absolute inset-0 z-40 bg-black/75 flex items-center justify-center p-2.5 overflow-y-auto"
          onClick={() => setImportModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[calc(100%-8px)] overflow-y-auto border p-4 [@media(max-height:450px)]:p-3 flex flex-col gap-3"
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
                  Importar guion TXT o subtítulos SRT
                </h3>
                <p className="text-[11px]" style={{ color: THEME.textSecondary }}>
                  Funciona 100% sin conexión y sin motores TTS instalados.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar importador"
                onClick={() => setImportModalOpen(false)}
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

            {/* File Dropzone + Picker */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsImportDragOver(true);
              }}
              onDragLeave={() => setIsImportDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsImportDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) loadScriptFile(f);
              }}
              className="rounded-lg border border-dashed p-3 flex flex-col items-center gap-2 text-center transition-colors"
              style={{
                backgroundColor: isImportDragOver
                  ? THEME.accentTint
                  : THEME.bgDeep,
                borderColor: isImportDragOver
                  ? THEME.accentPrimary
                  : THEME.borderStrong,
              }}
            >
              <span className="text-xs" style={{ color: THEME.textSecondary }}>
                {importFileName
                  ? `Archivo cargado: ${importFileName}`
                  : 'Arrastra un archivo .txt o .srt aquí, o selecciónalo desde tu equipo'}
              </span>
              <button
                type="button"
                onClick={() => importScriptInputRef.current?.click()}
                className="px-3 py-1 rounded border text-xs font-semibold hover:opacity-90"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.accentMuted,
                  color: THEME.accentLight,
                }}
              >
                Elegir archivo (.txt / .srt)
              </button>
            </div>

            {/* Or paste text directly */}
            <textarea
              rows={4}
              value={importRawText}
              onChange={(e) => setImportRawText(e.target.value)}
              placeholder="O pega aquí texto plano (Personaje: diálogo) o subtítulos SubRip (.srt)..."
              className="w-full rounded border p-2 text-xs font-mono resize-y focus:outline-none"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textPrimary,
              }}
            />

            {/* Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="flex flex-col gap-1">
                <span className="text-[11px]" style={{ color: THEME.textSecondary }}>
                  Destino en el guion
                </span>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => setImportMode('append')}
                    className="py-1 rounded border text-[11px] font-semibold"
                    style={{
                      backgroundColor:
                        importMode === 'append'
                          ? THEME.accentTint
                          : THEME.bgSurface,
                      borderColor:
                        importMode === 'append'
                          ? THEME.accentPrimary
                          : THEME.borderSubtle,
                      color:
                        importMode === 'append'
                          ? THEME.accentLight
                          : THEME.textSecondary,
                    }}
                  >
                    Añadir al actual
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className="py-1 rounded border text-[11px] font-semibold"
                    style={{
                      backgroundColor:
                        importMode === 'replace'
                          ? THEME.accentTint
                          : THEME.bgSurface,
                      borderColor:
                        importMode === 'replace'
                          ? THEME.accentPrimary
                          : THEME.borderSubtle,
                      color:
                        importMode === 'replace'
                          ? THEME.accentLight
                          : THEME.textSecondary,
                    }}
                  >
                    Reemplazar guion
                  </button>
                </div>
              </div>

              {(!importPreview || importPreview.format === 'txt') && (
                <div className="flex flex-col gap-1">
                  <span className="text-[11px]" style={{ color: THEME.textSecondary }}>
                    División para TXT
                  </span>
                  <select
                    value={txtSplitMode}
                    onChange={(e) =>
                      setTxtSplitMode(e.target.value as TxtImportSplitMode)
                    }
                    className="rounded border px-2 py-1 text-xs"
                    style={{
                      backgroundColor: THEME.bgSurface,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  >
                    <option value="paragraphs">Por párrafos</option>
                    <option value="lines">Por líneas</option>
                    <option value="sentences">Por oraciones</option>
                  </select>
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={detectSpeakerPrefix}
                onChange={(e) => setDetectSpeakerPrefix(e.target.checked)}
                style={{ accentColor: THEME.accentPrimary }}
              />
              <span style={{ color: THEME.textSecondary }}>
                Detectar prefijo de personaje (<code>Personaje: diálogo</code> o{' '}
                <code>[Personaje]</code>)
              </span>
            </label>

            {/* Live Parsed Summary */}
            {importPreview && (
              <div
                className="rounded border p-2 text-[11px] flex flex-col gap-1"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor:
                    importPreview.drafts.length > 0
                      ? THEME.accentMuted
                      : THEME.warningAmber,
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold" style={{ color: THEME.accentLight }}>
                    Formato detectado: {importPreview.format.toUpperCase()}
                  </span>
                  <span className="font-mono" style={{ color: THEME.textPrimary }}>
                    {importPreview.drafts.length} bloque(s)
                    {typeof importPreview.totalSrtDurationSec === 'number'
                      ? ` · ${numFmt.format(importPreview.totalSrtDurationSec)} s`
                      : ''}
                  </span>
                </div>
                {importPreview.warnings.length > 0 && (
                  <div style={{ color: THEME.warningAmber }}>
                    {importPreview.warnings[0]}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="px-3 py-1.5 rounded border text-xs font-semibold"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textSecondary,
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!importPreview || importPreview.drafts.length === 0}
                onClick={handleConfirmScriptImport}
                className="px-4 py-1.5 rounded text-xs font-bold disabled:opacity-40"
                style={{
                  backgroundColor: THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
                Importar bloques
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contextual Voice Selector Panel for per-block voice assignment */}
      {(() => {
        const targetBlock = voicePickerBlockId
          ? blocks.find((b) => b.id === voicePickerBlockId) ?? null
          : null;
        const targetVoiceRes = targetBlock
          ? resolveBlockVoiceResource(targetBlock)
          : undefined;
        return (
          <VoiceSelectorPanel
            open={Boolean(targetBlock)}
            anchorEl={voicePickerAnchorRef.current}
            voices={voiceResources}
            activeVoiceStableId={targetVoiceRes?.id ?? null}
            playingVoiceStableId={playingVoiceStableId}
            title={
              targetBlock
                ? `Voz para «${targetBlock.title || 'bloque'}»`
                : 'Seleccionar voz'
            }
            onClose={() => setVoicePickerBlockId(null)}
            onSelectVoice={(voice) => {
              if (targetBlock) {
                onBulkAssignVoice([targetBlock.id], voice);
              }
            }}
            onPlayVoiceSample={(voice) => {
              onPlayVoiceSample?.(voice);
            }}
            onToggleFavorite={(voiceId) => {
              onToggleVoiceFavorite?.(voiceId);
            }}
            onOpenLibrary={() => {
              onOpenLibrary?.();
            }}
            onOpenPreferences={onOpenPreferences}
          />
        );
      })()}
    </div>
  );
};
