import {
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AbSnapshotSlot,
  DetectedSilenceInterval,
  FadeCurveType,
  PlacedWaveformRegion,
  SilenceDetectionOptions,
  WaveformEditDocument,
  WaveformMarker,
  WaveformPeakPyramid,
  addMarker,
  deleteRangeFromDocument,
  detectSilencesInDocument,
  evaluateFadeGain,
  evaluateRegionGainAtLocalSec,
  findRegionAtTime,
  getAudioCore,
  getDocumentDurationSec,
  getPlacedRegions,
  isDocumentEdited,
  moveMarker,
  removeMarker,
  removeSilencesFromDocument,
  setRegionFades,
  splitDocumentAtTime,
  trimDocumentToRange,
  updateMarker,
} from '../../audio/core';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { DESIGN_TOKENS } from '../../styles/designTokens';
import type { ClipAudioState } from '../../engine/ttsProvider';
import { isTextEditingTarget, shortcutRegistry } from '../../shortcuts/shortcutRegistry';
import { clamp, gameAudio } from '../../utils/helper';
import type { SynthesizedClip } from '../../voiceEngine';
import {
  StudioContextMenu,
  StudioContextMenuItem,
  StudioMoreMenu,
} from '../ui';

export interface WaveformSelectionSec {
  startSec: number;
  endSec: number;
}

export interface WaveformEditorHandle {
  split: () => void;
  trim: () => void;
  deleteSelection: () => void;
  addMarker: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  fitView: () => void;
  zoomToSelection: () => void;
  toggleZoomY: () => void;
  resetZoomY: () => void;
  openPopover: (kind: 'fades' | 'silences' | 'shortcuts' | null) => void;
  jumpMarker: (direction: 'prev' | 'next') => void;
}

export interface WaveformEditorProps {
  mode: 'compact' | 'expanded' | 'strip';
  /** When hosted inside `Editar audio`, hides duplicate inner toolbar, transport & regions strip. */
  embedded?: boolean;
  clip: SynthesizedClip | null;
  clipTitle?: string;
  clipAudioState?: ClipAudioState | null;
  playbackSourceMode?: 'pcm' | 'web_speech';
  webSpeechDurationSec?: number;
  webSpeechVoiceName?: string;
  statusBannerText?: string | null;
  errorBannerText?: string | null;
  editDocument: WaveformEditDocument | null;
  canUndoEdit: boolean;
  canRedoEdit: boolean;
  selectionSec: WaveformSelectionSec | null;
  isPlaying: boolean;
  loopEnabled: boolean;
  masterVolume: number;
  masterMuted: boolean;
  dspBypass: boolean;
  activeAbSlot: AbSnapshotSlot;
  showMonitorDock?: boolean;
  shortcutsDisabled?: boolean;
  playheadSecRef: React.MutableRefObject<number>;
  isPlayingRef: React.MutableRefObject<boolean>;
  getLivePlayheadSec: () => number;
  onCommitEdit: (nextDoc: WaveformEditDocument, label: string) => void;
  onUndoEdit: () => void;
  onRedoEdit: () => void;
  onResetEdit: () => void;
  onSelectionChange: (sel: WaveformSelectionSec | null) => void;
  onSeek: (timeSec: number) => void;
  onTogglePlay: () => void;
  onPlayFromSec: (timeSec: number) => void;
  onPlaySelection: (sel: WaveformSelectionSec, loop?: boolean) => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleBypass: () => void;
  onSelectAbSlot: (slot: AbSnapshotSlot) => void;
  onCopyAbSlot: (from: AbSnapshotSlot, to: AbSnapshotSlot) => void;
  onToggleMonitorDock?: () => void;
  onToggleExpand?: () => void;
  onDropAudioFiles?: (files: FileList) => void;
  onTriggerImportAudio?: () => void;
  onTriggerGenerateActive?: () => void;
  onOpenLibrary?: () => void;
  onNotify?: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
}

const numEs = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
const intEs = new Intl.NumberFormat('es', { maximumFractionDigits: 0 });

const RULER_STEPS_SEC = [
  0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120,
];

function chooseRulerStep(visibleDurSec: number, widthPx: number): number {
  const targetTicks = Math.max(3, Math.floor(widthPx / 92));
  const rawStep = visibleDurSec / targetTicks;
  for (const step of RULER_STEPS_SEC) {
    if (step >= rawStep) return step;
  }
  return 120;
}

function formatTimecodeMs(sec: number, precise = true): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  if (!precise) {
    const tenths = Math.floor((rem - whole) * 10);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
  }
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function formatRulerLabel(sec: number, stepSec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.round((rem - whole) * 1000);
  if (stepSec < 0.1) {
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }
  if (stepSec < 1) {
    const tenths = Math.floor(ms / 100);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}`;
}

const FADE_CURVE_LABELS: Record<FadeCurveType, string> = {
  linear: 'Lineal',
  equal_power: 'Igual potencia',
  exponential: 'Exponencial',
};

const MARKER_COLORS = {
  cue: DESIGN_TOKENS.accent,
  note: DESIGN_TOKENS.warning,
  loop: DESIGN_TOKENS.importedLight,
} as const;

type DragMode =
  | { kind: 'none' }
  | { kind: 'scrub' }
  | { kind: 'select'; anchorSec: number; moved: boolean }
  | { kind: 'resize_sel_start'; fixedEndSec: number }
  | { kind: 'resize_sel_end'; fixedStartSec: number }
  | { kind: 'pan'; startClientX: number; startScrollSec: number }
  | {
      kind: 'fade_in';
      regionId: string;
      regionStartSec: number;
      regionDurSec: number;
      maxFadeSec: number;
    }
  | {
      kind: 'fade_out';
      regionId: string;
      regionEndSec: number;
      regionDurSec: number;
      maxFadeSec: number;
    }
  | { kind: 'marker'; markerId: string };

type MinimapDragMode =
  | { kind: 'none' }
  | { kind: 'move'; grabOffsetSec: number }
  | { kind: 'resize_left'; fixedRightSec: number }
  | { kind: 'resize_right'; fixedLeftSec: number };

interface ContextMenuState {
  x: number;
  y: number;
  timeSec: number;
  hitRegionId: string | null;
  hitMarker: WaveformMarker | null;
}

const IconStop = ({ size = 11 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
  </svg>
);

const IconLoop = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 2l4 4-4 4" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <path d="M7 22l-4-4 4-4" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </svg>
);

export const WaveformEditor = forwardRef<WaveformEditorHandle, WaveformEditorProps>(({
  mode,
  embedded = false,
  clip,
  clipTitle = 'Segmento activo',
  clipAudioState = null,
  playbackSourceMode = 'pcm',
  webSpeechDurationSec = 1,
  webSpeechVoiceName = 'Voz del sistema',
  statusBannerText,
  errorBannerText,
  editDocument,
  canUndoEdit,
  canRedoEdit,
  selectionSec,
  isPlaying,
  loopEnabled,
  masterVolume,
  masterMuted,
  dspBypass,
  activeAbSlot,
  showMonitorDock = false,
  shortcutsDisabled = false,
  playheadSecRef,
  isPlayingRef,
  getLivePlayheadSec,
  onCommitEdit,
  onUndoEdit,
  onRedoEdit,
  onResetEdit,
  onSelectionChange,
  onSeek,
  onTogglePlay,
  onPlayFromSec,
  onPlaySelection,
  onStop,
  onToggleLoop,
  onVolumeChange,
  onToggleMute,
  onToggleBypass,
  onSelectAbSlot,
  onCopyAbSlot,
  onToggleMonitorDock,
  onToggleExpand,
  onDropAudioFiles,
  onTriggerImportAudio,
  onTriggerGenerateActive,
  onOpenLibrary,
  onNotify,
}, ref) => {
  const { t, tr } = useI18n();
  const audioCore = getAudioCore();

  // Resolve real immutable AudioAsset + cached multi-resolution WaveformPeakPyramid (zero fake data!)
  const asset = useMemo(() => {
    if (!clip?.assetId) return undefined;
    const found = audioCore.buffers.getAsset(clip.assetId);
    if (found && !found.isDisposed() && found.length > 0) return found;
    return undefined;
  }, [audioCore, clip?.assetId, clip?.generatedAt]);

  const pyramid: WaveformPeakPyramid | null = useMemo(() => {
    if (!asset || asset.isDisposed() || asset.length === 0) return null;
    return audioCore.analyzer.getOrBuildPeakPyramid(asset);
  }, [audioCore, asset]);

  const placedRegions: PlacedWaveformRegion[] = useMemo(() => {
    if (!editDocument) return [];
    return getPlacedRegions(editDocument);
  }, [editDocument]);

  const totalDurSec = useMemo(() => {
    if (editDocument && editDocument.regions.length > 0) {
      return Math.max(0.02, getDocumentDurationSec(editDocument));
    }
    if (clip) return Math.max(0.02, clip.durationSec);
    if (playbackSourceMode === 'web_speech') {
      return Math.max(0.4, webSpeechDurationSec);
    }
    return 0;
  }, [editDocument, clip, playbackSourceMode, webSpeechDurationSec]);

  const hasRealPcm = Boolean(asset && pyramid && editDocument && placedRegions.length > 0);
  const docEdited = Boolean(
    asset && editDocument && isDocumentEdited(editDocument, asset.length),
  );

  // Viewport zoom (horizontal & vertical) and horizontal scroll
  const [zoomX, setZoomX] = useState(1);
  const [zoomY, setZoomY] = useState(1);
  const [scrollSec, setScrollSec] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [cursorHoverStyle, setCursorHoverStyle] = useState<string>('crosshair');
  const [hoverTimeSec, setHoverTimeSec] = useState<number | null>(null);
  const [liveFadePreview, setLiveFadePreview] = useState<{
    regionId: string;
    fadeInSec?: number;
    fadeOutSec?: number;
  } | null>(null);
  const [liveMarkerPreview, setLiveMarkerPreview] = useState<{
    markerId: string;
    timeSec: number;
  } | null>(null);

  // Studio popovers & context menu
  const [openPopover, setOpenPopover] = useState<
    'fades' | 'silences' | 'shortcuts' | null
  >(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamingMarkerId, setRenamingMarkerId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Silence detection controls + real-time canvas preview intervals
  const [silenceOpts, setSilenceOpts] = useState<SilenceDetectionOptions>({
    thresholdDb: -40,
    minSilenceMs: 260,
    paddingMs: 40,
    microFadeMs: 8,
  });

  const detectedSilences: DetectedSilenceInterval[] = useMemo(() => {
    if (openPopover !== 'silences' || !editDocument || !asset) return [];
    return detectSilencesInDocument(editDocument, asset, silenceOpts);
  }, [openPopover, editDocument, asset, silenceOpts]);

  const totalDetectedSilenceSec = useMemo(
    () => detectedSilences.reduce((acc, s) => acc + s.durationSec, 0),
    [detectedSilences],
  );

  // Reset scroll/zoom cleanly when switching to a completely different asset
  const prevAssetIdRef = useRef<string | null>(null);
  useEffect(() => {
    const curId = clip?.assetId ?? null;
    if (curId !== prevAssetIdRef.current) {
      prevAssetIdRef.current = curId;
      setZoomX(1);
      setScrollSec(0);
      setContextMenu(null);
      setOpenPopover(null);
    }
  }, [clip?.assetId]);

  // Clamp scrollSec whenever zoomX or totalDurSec changes
  const maxZoomX = useMemo(() => {
    if (!asset || totalDurSec <= 0) return 64;
    // Allow zooming down to ~0.35 samples/pixel on a 900px canvas!
    const samplesTotal = Math.max(1, totalDurSec * asset.sampleRate);
    return clamp(samplesTotal / 220, 8, 4096);
  }, [asset, totalDurSec]);

  useEffect(() => {
    const safeZoom = clamp(zoomX, 1, maxZoomX);
    if (Math.abs(safeZoom - zoomX) > 0.001) {
      setZoomX(safeZoom);
    }
    const vis = totalDurSec / Math.max(1, safeZoom);
    const maxScroll = Math.max(0, totalDurSec - vis);
    if (scrollSec > maxScroll) {
      setScrollSec(maxScroll);
    }
  }, [zoomX, maxZoomX, totalDurSec, scrollSec]);

  // Canvas & DOM refs
  const containerRef = useRef<HTMLDivElement>(null);
  const rulerCanvasRef = useRef<HTMLCanvasElement>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement>(null);
  const timecodeRef = useRef<HTMLSpanElement>(null);
  const meterBarRef = useRef<HTMLDivElement>(null);
  const meterDbRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef<DragMode>({ kind: 'none' });
  const activePointerIdRef = useRef<number | null>(null);
  const minimapDragRef = useRef<MinimapDragMode>({ kind: 'none' });
  const minimapPointerIdRef = useRef<number | null>(null);

  const visibleDurSec = totalDurSec > 0 ? totalDurSec / Math.max(1, zoomX) : 0;
  const viewStartSec = clamp(scrollSec, 0, Math.max(0, totalDurSec - visibleDurSec));
  const viewEndSec = Math.min(totalDurSec, viewStartSec + visibleDurSec);

  const secToX = useCallback(
    (sec: number, widthPx: number): number => {
      if (visibleDurSec <= 0) return 0;
      return ((sec - viewStartSec) / visibleDurSec) * widthPx;
    },
    [viewStartSec, visibleDurSec],
  );

  const xToSec = useCallback(
    (xPx: number, widthPx: number): number => {
      if (widthPx <= 0 || visibleDurSec <= 0) return 0;
      return clamp(viewStartSec + (xPx / widthPx) * visibleDurSec, 0, totalDurSec);
    },
    [viewStartSec, visibleDurSec, totalDurSec],
  );

  // Zoom anchored cleanly at a specific normalized anchor [0..1] (e.g. mouse X)
  const applyHorizontalZoom = useCallback(
    (factor: number, anchorFrac = 0.5) => {
      if (totalDurSec <= 0) return;
      const nextZoom = clamp(zoomX * factor, 1, maxZoomX);
      const oldVis = totalDurSec / Math.max(1, zoomX);
      const newVis = totalDurSec / Math.max(1, nextZoom);
      const anchorSec = viewStartSec + clamp(anchorFrac, 0, 1) * oldVis;
      const nextScroll = clamp(
        anchorSec - clamp(anchorFrac, 0, 1) * newVis,
        0,
        Math.max(0, totalDurSec - newVis),
      );
      setZoomX(nextZoom);
      setScrollSec(nextScroll);
    },
    [zoomX, maxZoomX, totalDurSec, viewStartSec],
  );

  const handleFitFullView = useCallback(() => {
    setZoomX(1);
    setScrollSec(0);
  }, []);

  const handleZoomToSelection = useCallback(() => {
    if (!selectionSec || totalDurSec <= 0) return;
    const span = selectionSec.endSec - selectionSec.startSec;
    if (span < 0.005) return;
    const paddedSpan = Math.min(totalDurSec, span * 1.12);
    const nextZoom = clamp(totalDurSec / paddedSpan, 1, maxZoomX);
    const nextVis = totalDurSec / nextZoom;
    const center = (selectionSec.startSec + selectionSec.endSec) * 0.5;
    setZoomX(nextZoom);
    setScrollSec(clamp(center - nextVis * 0.5, 0, Math.max(0, totalDurSec - nextVis)));
  }, [selectionSec, totalDurSec, maxZoomX]);

  // --- NON-DESTRUCTIVE EDITING ACTIONS ---
  const handleSplitAtTime = useCallback(
    (timeSec?: number) => {
      if (!editDocument || !hasRealPcm) return;
      const t = timeSec ?? getLivePlayheadSec();
      const next = splitDocumentAtTime(editDocument, t);
      if (next === editDocument) {
        onNotify?.(
          'Coloca el cursor dentro de una región (lejos de los bordes) para dividir.',
          'warn',
        );
        return;
      }
      onCommitEdit(next, `Dividir en ${formatTimecodeMs(t, false)}`);
      gameAudio.playCrispClick();
    },
    [editDocument, hasRealPcm, getLivePlayheadSec, onCommitEdit, onNotify],
  );

  const handleTrimSelection = useCallback(() => {
    if (!editDocument || !hasRealPcm || !selectionSec) return;
    const next = trimDocumentToRange(
      editDocument,
      selectionSec.startSec,
      selectionSec.endSec,
    );
    if (next === editDocument) {
      onNotify?.('Selecciona un rango válido para recortar.', 'warn');
      return;
    }
    onSelectionChange(null);
    onSeek(0);
    setZoomX(1);
    setScrollSec(0);
    onCommitEdit(next, 'Recortar a selección');
    gameAudio.playConfirmSelect();
  }, [
    editDocument,
    hasRealPcm,
    selectionSec,
    onSelectionChange,
    onSeek,
    onCommitEdit,
    onNotify,
  ]);

  const handleDeleteSelection = useCallback(() => {
    if (!editDocument || !hasRealPcm || !selectionSec) return;
    const next = deleteRangeFromDocument(
      editDocument,
      selectionSec.startSec,
      selectionSec.endSec,
    );
    if (next === editDocument) {
      onNotify?.(
        'No se puede eliminar la totalidad del audio; conserva al menos un fragmento.',
        'warn',
      );
      return;
    }
    const nextCursor = Math.min(selectionSec.startSec, getDocumentDurationSec(next));
    onSelectionChange(null);
    onSeek(nextCursor);
    onCommitEdit(next, 'Eliminar selección');
    gameAudio.playCrispClick();
  }, [
    editDocument,
    hasRealPcm,
    selectionSec,
    onSelectionChange,
    onSeek,
    onCommitEdit,
    onNotify,
  ]);

  const handleAddMarkerAtTime = useCallback(
    (timeSec?: number) => {
      if (!editDocument || !hasRealPcm) return;
      const t = timeSec ?? getLivePlayheadSec();
      const { document: next, marker } = addMarker(editDocument, {
        timeSec: t,
        kind: 'cue',
      });
      onCommitEdit(next, `Marcador ${marker.label}`);
      gameAudio.playCrispClick();
    },
    [editDocument, hasRealPcm, getLivePlayheadSec, onCommitEdit],
  );

  const handleApplySilenceRemoval = useCallback(() => {
    if (!editDocument || !asset) return;
    const { document: next, removedCount, removedSec } = removeSilencesFromDocument(
      editDocument,
      asset,
      silenceOpts,
    );
    if (removedCount === 0 || next === editDocument) {
      onNotify?.('No se detectaron silencios con los parámetros actuales.', 'warn');
      return;
    }
    onSelectionChange(null);
    onSeek(0);
    setZoomX(1);
    setScrollSec(0);
    setOpenPopover(null);
    onCommitEdit(
      next,
      `Eliminar silencios (${removedCount} · -${numEs.format(removedSec)} s)`,
    );
    gameAudio.playConfirmSelect();
    onNotify?.(
      `${removedCount} silencio(s) eliminado(s) no destructivamente (-${numEs.format(removedSec)} s).`,
      'ok',
    );
  }, [
    editDocument,
    asset,
    silenceOpts,
    onSelectionChange,
    onSeek,
    onCommitEdit,
    onNotify,
  ]);

  const handleJumpMarker = useCallback(
    (direction: 'prev' | 'next') => {
      const cur = getLivePlayheadSec();
      const times = (editDocument?.markers ?? [])
        .map((m) => m.timeSec)
        .sort((a, b) => a - b);
      if (direction === 'prev') {
        const prev = [...times].reverse().find((t) => t < cur - 0.08);
        onSeek(prev !== undefined ? prev : 0);
      } else {
        const next = times.find((t) => t > cur + 0.08);
        if (next !== undefined) onSeek(next);
        else onSeek(totalDurSec);
      }
    },
    [editDocument?.markers, getLivePlayheadSec, onSeek, totalDurSec],
  );

  useImperativeHandle(
    ref,
    () => ({
      split: () => handleSplitAtTime(),
      trim: handleTrimSelection,
      deleteSelection: handleDeleteSelection,
      addMarker: () => handleAddMarkerAtTime(),
      zoomIn: () => applyHorizontalZoom(1.5, 0.5),
      zoomOut: () => applyHorizontalZoom(1 / 1.5, 0.5),
      fitView: handleFitFullView,
      zoomToSelection: handleZoomToSelection,
      toggleZoomY: () =>
        setZoomY((v) => clamp(Number((v * 1.25).toFixed(2)), 0.5, 8)),
      resetZoomY: () => setZoomY(1),
      openPopover: (kind) =>
        setOpenPopover((cur) => (kind !== null && cur === kind ? null : kind)),
      jumpMarker: handleJumpMarker,
    }),
    [
      handleSplitAtTime,
      handleTrimSelection,
      handleDeleteSelection,
      handleAddMarkerAtTime,
      applyHorizontalZoom,
      handleFitFullView,
      handleZoomToSelection,
      handleJumpMarker,
    ],
  );

  // Target region for Fades popover (region under playhead or first region)
  const activeRegionForInspector: PlacedWaveformRegion | null = useMemo(() => {
    if (!editDocument || placedRegions.length === 0) return null;
    return (
      findRegionAtTime(editDocument, playheadSecRef.current) ?? placedRegions[0]
    );
  }, [editDocument, placedRegions, openPopover, playheadSecRef]);

  // --- SCOPED CONFIGURABLE KEYBOARD SHORTCUTS (via unified shortcutRegistry) ---
  useEffect(() => {
    if (shortcutsDisabled || mode === 'strip') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextEditingTarget(e.target)) return;

      // Escape: close context menu / popovers / clear selection
      if (e.key === 'Escape') {
        if (contextMenu) {
          e.preventDefault();
          e.stopPropagation();
          setContextMenu(null);
          return;
        }
        if (openPopover) {
          e.preventDefault();
          e.stopPropagation();
          setOpenPopover(null);
          return;
        }
        if (selectionSec) {
          e.preventDefault();
          e.stopPropagation();
          onSelectionChange(null);
          return;
        }
        return;
      }

      if (
        (shortcutRegistry.matches(e, 'general.redo') ||
          shortcutRegistry.matches(e, 'general.redo_alt')) &&
        canRedoEdit
      ) {
        e.preventDefault();
        e.stopPropagation();
        onRedoEdit();
        return;
      }
      if (shortcutRegistry.matches(e, 'general.undo') && canUndoEdit) {
        e.preventDefault();
        e.stopPropagation();
        onUndoEdit();
        return;
      }

      if (shortcutRegistry.matches(e, 'transport.toggle_loop')) {
        e.preventDefault();
        onToggleLoop();
        return;
      }

      if (!hasRealPcm) return;

      if (shortcutRegistry.matches(e, 'waveform.split')) {
        e.preventDefault();
        handleSplitAtTime();
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.add_marker')) {
        e.preventDefault();
        handleAddMarkerAtTime();
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.trim') && selectionSec) {
        e.preventDefault();
        handleTrimSelection();
        return;
      }
      if (
        (shortcutRegistry.matches(e, 'waveform.delete_selection') ||
          e.key === 'Backspace') &&
        selectionSec
      ) {
        e.preventDefault();
        handleDeleteSelection();
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.fit_view') || e.key === '0') {
        e.preventDefault();
        handleFitFullView();
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.zoom_selection') && selectionSec) {
        e.preventDefault();
        handleZoomToSelection();
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.zoom_v_in')) {
        e.preventDefault();
        setZoomY((v) => clamp(Number((v * 1.25).toFixed(2)), 0.5, 8));
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.zoom_v_out')) {
        e.preventDefault();
        setZoomY((v) => clamp(Number((v / 1.25).toFixed(2)), 0.5, 8));
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.zoom_in')) {
        e.preventDefault();
        applyHorizontalZoom(1.45, 0.5);
        return;
      }
      if (shortcutRegistry.matches(e, 'waveform.zoom_out')) {
        e.preventDefault();
        applyHorizontalZoom(1 / 1.45, 0.5);
        return;
      }

      // Nudge playhead (ArrowLeft / ArrowRight; Shift for 0.1x fine step)
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const step = e.shiftKey
          ? Math.max(0.002, visibleDurSec * 0.003)
          : Math.max(0.05, visibleDurSec * 0.03);
        const nextSec = clamp(getLivePlayheadSec() + dir * step, 0, totalDurSec);
        onSeek(nextSec);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    shortcutsDisabled,
    mode,
    contextMenu,
    openPopover,
    selectionSec,
    canUndoEdit,
    canRedoEdit,
    hasRealPcm,
    visibleDurSec,
    totalDurSec,
    onSelectionChange,
    onUndoEdit,
    onRedoEdit,
    onToggleLoop,
    handleSplitAtTime,
    handleAddMarkerAtTime,
    handleTrimSelection,
    handleDeleteSelection,
    handleFitFullView,
    handleZoomToSelection,
    applyHorizontalZoom,
    getLivePlayheadSec,
    onSeek,
  ]);

  // Close context menu on outside pointerdown
  useEffect(() => {
    if (!contextMenu) return;
    const onGlobalDown = () => setContextMenu(null);
    window.addEventListener('pointerdown', onGlobalDown);
    return () => window.removeEventListener('pointerdown', onGlobalDown);
  }, [contextMenu]);

  // --- LIVE 60 FPS RENDERING REF SNAPSHOT ---
  const renderRef = useRef({
    clip,
    asset,
    pyramid,
    editDocument,
    placedRegions,
    totalDurSec,
    viewStartSec,
    viewEndSec,
    visibleDurSec,
    zoomX,
    zoomY,
    selectionSec,
    detectedSilences,
    hoverTimeSec,
    liveFadePreview,
    liveMarkerPreview,
    dspBypass,
    clipAudioState,
    playbackSourceMode,
    webSpeechDurationSec,
    webSpeechVoiceName,
    statusBannerText: (statusBannerText ?? null) as string | null,
    errorBannerText: (errorBannerText ?? null) as string | null,
    mode,
    getLivePlayheadSec,
  });
  renderRef.current = {
    clip,
    asset,
    pyramid,
    editDocument,
    placedRegions,
    totalDurSec,
    viewStartSec,
    viewEndSec,
    visibleDurSec,
    zoomX,
    zoomY,
    selectionSec,
    detectedSilences,
    hoverTimeSec,
    liveFadePreview,
    liveMarkerPreview,
    dspBypass,
    clipAudioState,
    playbackSourceMode,
    webSpeechDurationSec,
    webSpeechVoiceName,
    statusBannerText: statusBannerText ?? null,
    errorBannerText: errorBannerText ?? null,
    mode,
    getLivePlayheadSec,
  };

  // --- 60 FPS CANVAS 2D RENDER LOOP (Ruler + Main Waveform + Overview Minimap) ---
  useEffect(() => {
    let raf = 0;

    const drawAll = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        raf = requestAnimationFrame(drawAll);
        return;
      }

      const st = renderRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const livePlaySec = st.getLivePlayheadSec();
      if (isPlayingRef.current) {
        playheadSecRef.current = livePlaySec;
      }

      // Update live timecode & compact VU bar directly via DOM refs (zero React re-renders!)
      if (timecodeRef.current) {
        timecodeRef.current.textContent = `${formatTimecodeMs(livePlaySec, st.mode === 'expanded')} / ${formatTimecodeMs(st.totalDurSec, st.mode === 'expanded')}`;
      }
      if (meterBarRef.current || meterDbRef.current) {
        const liveMetrics = audioCore.analyzer.getLiveMetrics();
        const peakDb = isPlayingRef.current
          ? liveMetrics.source !== 'idle'
            ? liveMetrics.peakDb
            : st.clip?.wetPeakDb ?? -96
          : st.clip
            ? st.dspBypass
              ? st.clip.dryPeakDb
              : st.clip.wetPeakDb
            : -96;
        const pct =
          peakDb <= -60 ? 0 : clamp(((peakDb + 60) / 60) * 100, 0, 100);
        if (meterBarRef.current) {
          meterBarRef.current.style.width = `${pct.toFixed(1)}%`;
          meterBarRef.current.style.backgroundColor =
            peakDb > 0
              ? THEME.dangerRed
              : peakDb > -2.5
                ? THEME.warningAmber
                : THEME.accentPrimary;
        }
        if (meterDbRef.current) {
          if (!st.clip && st.playbackSourceMode === 'web_speech') {
            meterDbRef.current.textContent = 'En vivo';
            meterDbRef.current.style.color = THEME.warningAmber;
          } else {
            meterDbRef.current.textContent =
              peakDb <= -90
                ? '-∞ dBFS'
                : `${peakDb >= 0 ? '+' : ''}${peakDb.toFixed(1)} dBFS`;
            meterDbRef.current.style.color =
              peakDb > 0
                ? THEME.dangerRed
                : peakDb > -2.5
                  ? THEME.warningAmber
                  : THEME.accentLight;
          }
        }
      }

      const mapSecToX = (sec: number, w: number) =>
        st.visibleDurSec > 0 ? ((sec - st.viewStartSec) / st.visibleDurSec) * w : 0;

      // 1. TOP ADAPTIVE TIME RULER CANVAS
      const rulerCanvas = rulerCanvasRef.current;
      if (rulerCanvas) {
        const rect = rulerCanvas.getBoundingClientRect();
        const cssW = Math.max(120, Math.floor(rect.width));
        const cssH = Math.max(20, Math.floor(rect.height));
        const tW = Math.floor(cssW * dpr);
        const tH = Math.floor(cssH * dpr);
        if (rulerCanvas.width !== tW || rulerCanvas.height !== tH) {
          rulerCanvas.width = tW;
          rulerCanvas.height = tH;
        }
        const rCtx = rulerCanvas.getContext('2d');
        if (rCtx) {
          rCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          rCtx.fillStyle = DESIGN_TOKENS.bgSecondary;
          rCtx.fillRect(0, 0, cssW, cssH);

          // Bottom hairline
          rCtx.strokeStyle = THEME.borderSubtle;
          rCtx.lineWidth = 1;
          rCtx.beginPath();
          rCtx.moveTo(0, cssH - 0.5);
          rCtx.lineTo(cssW, cssH - 0.5);
          rCtx.stroke();

          if (st.totalDurSec > 0 && st.visibleDurSec > 0) {
            const majorStep = chooseRulerStep(st.visibleDurSec, cssW);
            const minorStep = majorStep / 4;
            const firstMinor = Math.floor(st.viewStartSec / minorStep) * minorStep;

            // Minor ticks
            rCtx.strokeStyle = 'rgba(164, 174, 188, 0.16)';
            rCtx.beginPath();
            for (let t = firstMinor; t <= st.viewEndSec + minorStep; t += minorStep) {
              const x = Math.round(mapSecToX(t, cssW)) + 0.5;
              if (x < 0 || x > cssW) continue;
              rCtx.moveTo(x, cssH - 5);
              rCtx.lineTo(x, cssH);
            }
            rCtx.stroke();

            // Major ticks + labels
            const firstMajor = Math.floor(st.viewStartSec / majorStep) * majorStep;
            rCtx.strokeStyle = 'rgba(164, 174, 188, 0.34)';
            rCtx.fillStyle = THEME.textMuted;
            rCtx.font = `10px ${THEME.fontMono}`;
            rCtx.textAlign = 'left';
            for (let t = firstMajor; t <= st.viewEndSec + majorStep; t += majorStep) {
              if (t < -0.0001) continue;
              const x = Math.round(mapSecToX(t, cssW)) + 0.5;
              if (x < -2 || x > cssW + 2) continue;
              rCtx.beginPath();
              rCtx.moveTo(x, cssH - 11);
              rCtx.lineTo(x, cssH);
              rCtx.stroke();
              if (x < cssW - 44) {
                rCtx.fillText(formatRulerLabel(t, majorStep), x + 4, 12);
              }
            }

            // Selection span indicator along ruler bottom
            if (st.selectionSec && st.selectionSec.endSec > st.selectionSec.startSec) {
              const sx = clamp(mapSecToX(st.selectionSec.startSec, cssW), 0, cssW);
              const ex = clamp(mapSecToX(st.selectionSec.endSec, cssW), 0, cssW);
              if (ex > sx) {
                rCtx.fillStyle = 'rgba(126, 154, 132, 0.32)';
                rCtx.fillRect(sx, cssH - 4, ex - sx, 4);
              }
            }

            // Draggable Marker Flags on ruler
            if (st.editDocument) {
              const liveMkRuler = st.liveMarkerPreview;
              for (const mk of st.editDocument.markers) {
                const mkTime =
                  liveMkRuler !== null && liveMkRuler.markerId === mk.id
                    ? liveMkRuler.timeSec
                    : mk.timeSec;
                const mx = mapSecToX(mkTime, cssW);
                if (mx < -16 || mx > cssW + 16) continue;
                const col = mk.color || MARKER_COLORS[mk.kind] || THEME.accentLight;
                const label = mk.label.slice(0, 10);
                rCtx.font = `600 9px ${THEME.fontMono}`;
                const tw = Math.min(72, Math.max(18, rCtx.measureText(label).width + 8));

                rCtx.fillStyle = col;
                rCtx.beginPath();
                rCtx.moveTo(mx, cssH);
                rCtx.lineTo(mx, 2);
                rCtx.lineTo(mx + tw, 2);
                rCtx.lineTo(mx + tw, 14);
                rCtx.lineTo(mx + 4, 14);
                rCtx.closePath();
                rCtx.fill();

                rCtx.fillStyle = '#121417';
                rCtx.textAlign = 'left';
                rCtx.fillText(label, mx + 4, 11);
              }
            }

            // Hover timecode pill on ruler
            if (st.hoverTimeSec !== null) {
              const hx = mapSecToX(st.hoverTimeSec, cssW);
              if (hx >= 0 && hx <= cssW) {
                rCtx.strokeStyle = 'rgba(230, 234, 239, 0.45)';
                rCtx.beginPath();
                rCtx.moveTo(hx + 0.5, 0);
                rCtx.lineTo(hx + 0.5, cssH);
                rCtx.stroke();

                const txt = formatTimecodeMs(st.hoverTimeSec, true);
                rCtx.font = `600 9.5px ${THEME.fontMono}`;
                const boxW = rCtx.measureText(txt).width + 10;
                const boxX = clamp(hx - boxW / 2, 2, cssW - boxW - 2);
                rCtx.fillStyle = '#23272E';
                rCtx.fillRect(boxX, 2, boxW, 14);
                rCtx.strokeStyle = THEME.accentPrimary;
                rCtx.strokeRect(boxX + 0.5, 2.5, boxW - 1, 13);
                rCtx.fillStyle = THEME.accentLight;
                rCtx.textAlign = 'left';
                rCtx.fillText(txt, boxX + 5, 12);
              }
            }

            // Playhead scrub triangle on ruler
            const playX = mapSecToX(livePlaySec, cssW);
            if (playX >= -6 && playX <= cssW + 6) {
              rCtx.fillStyle = isPlayingRef.current
                ? THEME.textPrimary
                : THEME.accentLight;
              rCtx.beginPath();
              rCtx.moveTo(playX - 5.5, cssH - 9);
              rCtx.lineTo(playX + 5.5, cssH - 9);
              rCtx.lineTo(playX, cssH);
              rCtx.closePath();
              rCtx.fill();
            }
          }
        }
      }

      // 2. MAIN HIGH-DPI MULTI-RESOLUTION WAVEFORM CANVAS
      const waveCanvas = waveCanvasRef.current;
      if (waveCanvas) {
        const rect = waveCanvas.getBoundingClientRect();
        const cssW = Math.max(120, Math.floor(rect.width));
        const cssH = Math.max(64, Math.floor(rect.height));
        const tW = Math.floor(cssW * dpr);
        const tH = Math.floor(cssH * dpr);
        if (waveCanvas.width !== tW || waveCanvas.height !== tH) {
          waveCanvas.width = tW;
          waveCanvas.height = tH;
        }
        const ctx = waveCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          // Deep matte studio well
          ctx.fillStyle = DESIGN_TOKENS.canvasBg;
          ctx.fillRect(0, 0, cssW, cssH);

          const midY = cssH * 0.5;
          const ampHalfH = cssH * 0.45;

          // Subtle amplitude / dB reference gridlines (-6 dB = 0.5, -12 dB = 0.25)
          ctx.strokeStyle = 'rgba(164, 174, 188, 0.06)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (const frac of [0.25, 0.5, 0.75]) {
            const gy = Math.round(midY - ampHalfH * frac) + 0.5;
            const gyNeg = Math.round(midY + ampHalfH * frac) + 0.5;
            ctx.moveTo(0, gy);
            ctx.lineTo(cssW, gy);
            ctx.moveTo(0, gyNeg);
            ctx.lineTo(cssW, gyNeg);
          }
          ctx.stroke();

          // Crisp center zero-crossing line
          ctx.strokeStyle = 'rgba(164, 174, 188, 0.16)';
          ctx.beginPath();
          ctx.moveTo(0, Math.round(midY) + 0.5);
          ctx.lineTo(cssW, Math.round(midY) + 0.5);
          ctx.stroke();

          // Error / WebSpeech / Honest Empty State (ZERO fake waveforms!)
          const errBanner = st.errorBannerText;
          if (!st.clip && typeof errBanner === 'string' && errBanner.length > 0) {
            ctx.fillStyle = 'rgba(196, 102, 102, 0.10)';
            ctx.fillRect(0, 0, cssW, cssH);
            ctx.fillStyle = THEME.dangerRed;
            ctx.font = `600 11px ${THEME.fontMono}`;
            ctx.textAlign = 'center';
            ctx.fillText('Error de síntesis', cssW / 2, midY - 6);
            ctx.fillStyle = THEME.textSecondary;
            ctx.font = `10px ${THEME.fontSans}`;
            const msg =
              errBanner.length > 96
                ? `${errBanner.slice(0, 93)}...`
                : errBanner;
            ctx.fillText(msg, cssW / 2, midY + 12);
          } else if (!st.clip && st.playbackSourceMode === 'web_speech') {
            const dur = Math.max(0.4, st.webSpeechDurationSec);
            const curRatio = clamp(livePlaySec / dur, 0, 1);
            const playX = curRatio * cssW;

            if (playX > 0) {
              ctx.fillStyle = 'rgba(126, 154, 132, 0.12)';
              ctx.fillRect(0, 0, playX, cssH);
            }
            ctx.fillStyle = 'rgba(126, 154, 132, 0.25)';
            ctx.fillRect(0, midY - 2, cssW, 4);
            if (playX > 0) {
              ctx.fillStyle = THEME.accentPrimary;
              ctx.fillRect(0, midY - 2, playX, 4);
            }

            ctx.fillStyle = THEME.textSecondary;
            ctx.font = `11px ${THEME.fontMono}`;
            ctx.textAlign = 'center';
            ctx.fillText(
              `Vista previa en vivo (${st.webSpeechVoiceName}) — sin audio guardado`,
              cssW / 2,
              midY - 12,
            );
            ctx.fillStyle = THEME.textMuted;
            ctx.font = `10px ${THEME.fontSans}`;
            ctx.fillText(
              'Importa un archivo WAV, MP3 u OGG o genera una voz para editar la forma de onda',
              cssW / 2,
              midY + 18,
            );

            ctx.strokeStyle = isPlayingRef.current
              ? THEME.textPrimary
              : THEME.accentLight;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(playX, 0);
            ctx.lineTo(playX, cssH);
            ctx.stroke();
          } else if (!st.pyramid || !st.editDocument || st.placedRegions.length === 0) {
            ctx.fillStyle = st.statusBannerText ? THEME.accentLight : THEME.textSecondary;
            ctx.font = `12.5px ${THEME.fontSans}`;
            ctx.textAlign = 'center';
            ctx.fillText(
              st.statusBannerText ||
                'Aún no hay audio guardado — importa un archivo WAV, MP3 u OGG o genera una voz',
              cssW / 2,
              midY - 8,
            );
          } else {
            const pyr = st.pyramid;
            const sr = Math.max(8000, st.editDocument.sampleRate);
            const samplesPerPixel = (st.visibleDurSec * sr) / Math.max(1, cssW);
            const isSampleMode = samplesPerPixel <= 2;
            const pyramidLevel = isSampleMode
              ? null
              : pyr.pickLevelForSamplesPerPixel(samplesPerPixel);
            const yScale = ampHalfH * st.zoomY;

            // Draw every visible non-destructive region from the single immutable PCM pyramid
            for (const p of st.placedRegions) {
              if (p.timelineEndSec < st.viewStartSec || p.timelineStartSec > st.viewEndSec) {
                continue;
              }
              const rx0 = mapSecToX(p.timelineStartSec, cssW);
              const rx1 = mapSecToX(p.timelineEndSec, cssW);
              const drawX0 = Math.max(0, Math.floor(rx0));
              const drawX1 = Math.min(cssW, Math.ceil(rx1));
              if (drawX1 <= drawX0) continue;

              // Live drag preview overrides fade lengths before pointerup commit
              const liveFade = st.liveFadePreview;
              const effectiveFadeIn =
                liveFade !== null &&
                liveFade.regionId === p.region.id &&
                typeof liveFade.fadeInSec === 'number'
                  ? liveFade.fadeInSec
                  : p.region.fadeInSec;
              const effectiveFadeOut =
                liveFade !== null &&
                liveFade.regionId === p.region.id &&
                typeof liveFade.fadeOutSec === 'number'
                  ? liveFade.fadeOutSec
                  : p.region.fadeOutSec;

              const effRegion =
                effectiveFadeIn !== p.region.fadeInSec ||
                effectiveFadeOut !== p.region.fadeOutSec
                  ? {
                      ...p.region,
                      fadeInSec: effectiveFadeIn,
                      fadeOutSec: effectiveFadeOut,
                    }
                  : p.region;

            // Alternating subtle region surface background
              ctx.fillStyle = p.index % 2 === 0 ? DESIGN_TOKENS.bgSecondary : DESIGN_TOKENS.bgPrimary;
              ctx.fillRect(drawX0, 0, drawX1 - drawX0, cssH);

              ctx.save();
              ctx.beginPath();
              ctx.rect(drawX0, 0, drawX1 - drawX0, cssH);
              ctx.clip();

              const peakColor = st.dspBypass ? DESIGN_TOKENS.waveInactive : DESIGN_TOKENS.wavePeak;
              const rmsColor = st.dspBypass ? DESIGN_TOKENS.textSecondary : DESIGN_TOKENS.waveRms;

              if (isSampleMode) {
                // EXACT INDIVIDUAL SAMPLE-LEVEL POLYLINE + SAMPLE DOTS (<= 2 samples/pixel)
                const visStartLocalSec = Math.max(0, st.viewStartSec - p.timelineStartSec);
                const visEndLocalSec = Math.min(
                  p.durationSec,
                  st.viewEndSec - p.timelineStartSec,
                );
                const startSampleIdx = Math.max(
                  p.region.sourceStartSample,
                  p.region.sourceStartSample + Math.floor(visStartLocalSec * sr) - 1,
                );
                const endSampleIdx = Math.min(
                  p.region.sourceEndSample - 1,
                  p.region.sourceStartSample + Math.ceil(visEndLocalSec * sr) + 1,
                );

                ctx.strokeStyle = rmsColor;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                let started = false;
                for (let sIdx = startSampleIdx; sIdx <= endSampleIdx; sIdx++) {
                  const localSec = (sIdx - p.region.sourceStartSample) / sr;
                  const tSec = p.timelineStartSec + localSec;
                  const x = mapSecToX(tSec, cssW);
                  const gain = evaluateRegionGainAtLocalSec(
                    effRegion,
                    p.durationSec,
                    localSec,
                  );
                  const val = pyr.getSampleAt(sIdx) * gain;
                  const y = clamp(midY - val * yScale, 1, cssH - 1);
                  if (!started) {
                    ctx.moveTo(x, y);
                    started = true;
                  } else {
                    ctx.lineTo(x, y);
                  }
                }
                ctx.stroke();

                // Draw crisp sample dots when zoomed deep enough (<= 0.75 samples/pixel)
                if (samplesPerPixel <= 0.75) {
                  const dotR = samplesPerPixel <= 0.25 ? 2.4 : 1.7;
                  ctx.fillStyle = '#D7E7DA';
                  for (let sIdx = startSampleIdx; sIdx <= endSampleIdx; sIdx++) {
                    const localSec = (sIdx - p.region.sourceStartSample) / sr;
                    const tSec = p.timelineStartSec + localSec;
                    const x = mapSecToX(tSec, cssW);
                    const gain = evaluateRegionGainAtLocalSec(
                      effRegion,
                      p.durationSec,
                      localSec,
                    );
                    const val = pyr.getSampleAt(sIdx) * gain;
                    const y = clamp(midY - val * yScale, 1, cssH - 1);
                    ctx.beginPath();
                    ctx.arc(x, y, Math.max(0, dotR), 0, Math.PI * 2);
                    ctx.fill();
                  }
                }
              } else {
                // MULTI-RESOLUTION PYRAMID PEAK ENVELOPE (#7E9A84) + RMS INNER BODY (#9EBCA4)
                for (let px = drawX0; px < drawX1; px++) {
                  const t0 = st.viewStartSec + (px / cssW) * st.visibleDurSec;
                  const t1 = st.viewStartSec + ((px + 1) / cssW) * st.visibleDurSec;
                  const local0 = clamp(t0 - p.timelineStartSec, 0, p.durationSec);
                  const local1 = clamp(t1 - p.timelineStartSec, local0, p.durationSec);
                  const s0 = p.region.sourceStartSample + Math.floor(local0 * sr);
                  const s1 = Math.min(
                    p.region.sourceEndSample,
                    Math.max(
                      s0 + 1,
                      p.region.sourceStartSample + Math.ceil(local1 * sr),
                    ),
                  );
                  const summary = pyr.queryRangeSummary(s0, s1, pyramidLevel);
                  const localMid = (local0 + local1) * 0.5;
                  const gain = evaluateRegionGainAtLocalSec(
                    effRegion,
                    p.durationSec,
                    localMid,
                  );

                  const mn = summary.min * gain;
                  const mx = summary.max * gain;
                  const rms = summary.rms * gain;
                  const isClip = !st.dspBypass && Math.max(Math.abs(mn), Math.abs(mx)) >= 0.995;

                  const yTop = clamp(midY - mx * yScale, 1, cssH - 1);
                  const yBot = clamp(midY - mn * yScale, 1, cssH - 1);
                  const peakH = Math.max(1, yBot - yTop);

                  ctx.fillStyle = isClip ? THEME.dangerRed : peakColor;
                  ctx.fillRect(px, yTop, 1, peakH);

                  if (!isClip && rms > 0.002) {
                    const rmsTop = clamp(midY - rms * yScale, 1, cssH - 1);
                    const rmsBot = clamp(midY + rms * yScale, 1, cssH - 1);
                    const rmsH = Math.max(1, rmsBot - rmsTop);
                    ctx.fillStyle = rmsColor;
                    ctx.fillRect(px, rmsTop, 1, rmsH);
                  }
                }
              }

              // Interactive Fade-In shaded curve & top-left handle
              const fadeInEndX = mapSecToX(p.timelineStartSec + effectiveFadeIn, cssW);
              if (effectiveFadeIn > 0.002 && fadeInEndX > rx0 + 1) {
                const steps = Math.max(12, Math.min(48, Math.ceil(fadeInEndX - rx0)));
                ctx.beginPath();
                ctx.moveTo(rx0, 0);
                for (let i = 0; i <= steps; i++) {
                  const frac = i / steps;
                  const x = rx0 + frac * (fadeInEndX - rx0);
                  const g = evaluateFadeGain(frac, effRegion.fadeInCurve, false);
                  ctx.lineTo(x, (1 - g) * cssH);
                }
                ctx.lineTo(rx0, cssH);
                ctx.closePath();
                ctx.fillStyle = 'rgba(18, 20, 23, 0.52)';
                ctx.fill();

                ctx.strokeStyle = '#B8D1BE';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                for (let i = 0; i <= steps; i++) {
                  const frac = i / steps;
                  const x = rx0 + frac * (fadeInEndX - rx0);
                  const g = evaluateFadeGain(frac, effRegion.fadeInCurve, false);
                  const y = (1 - g) * cssH;
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.stroke();
              }

              // Interactive Fade-Out shaded curve & top-right handle
              const fadeOutStartX = mapSecToX(p.timelineEndSec - effectiveFadeOut, cssW);
              if (effectiveFadeOut > 0.002 && rx1 > fadeOutStartX + 1) {
                const steps = Math.max(12, Math.min(48, Math.ceil(rx1 - fadeOutStartX)));
                ctx.beginPath();
                ctx.moveTo(fadeOutStartX, 0);
                ctx.lineTo(rx1, 0);
                ctx.lineTo(rx1, cssH);
                for (let i = steps; i >= 0; i--) {
                  const frac = i / steps;
                  const x = fadeOutStartX + frac * (rx1 - fadeOutStartX);
                  const g = evaluateFadeGain(frac, effRegion.fadeOutCurve, true);
                  ctx.lineTo(x, (1 - g) * cssH);
                }
                ctx.closePath();
                ctx.fillStyle = 'rgba(18, 20, 23, 0.52)';
                ctx.fill();

                ctx.strokeStyle = '#B8D1BE';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                for (let i = 0; i <= steps; i++) {
                  const frac = i / steps;
                  const x = fadeOutStartX + frac * (rx1 - fadeOutStartX);
                  const g = evaluateFadeGain(frac, effRegion.fadeOutCurve, true);
                  const y = (1 - g) * cssH;
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                }
                ctx.stroke();
              }

              // Draggable corner fade handles (top-left & top-right of each region)
              if (rx1 - rx0 >= 26) {
                const inHandleX = clamp(fadeInEndX, rx0 + 5, rx1 - 12);
                const outHandleX = clamp(fadeOutStartX, rx0 + 12, rx1 - 5);

                ctx.fillStyle =
                  effectiveFadeIn > 0.002 ? THEME.accentLight : 'rgba(147, 176, 153, 0.72)';
                ctx.fillRect(inHandleX - 4, 2, 8, 8);
                ctx.strokeStyle = '#121417';
                ctx.lineWidth = 1;
                ctx.strokeRect(inHandleX - 4, 2, 8, 8);

                ctx.fillStyle =
                  effectiveFadeOut > 0.002 ? THEME.accentLight : 'rgba(147, 176, 153, 0.72)';
                ctx.fillRect(outHandleX - 4, 2, 8, 8);
                ctx.strokeStyle = '#121417';
                ctx.strokeRect(outHandleX - 4, 2, 8, 8);
              }

              // Region header chip (when multiple regions or expanded mode)
              if (
                (st.placedRegions.length > 1 || st.mode === 'expanded') &&
                rx1 - rx0 > 58
              ) {
                const chipTxt = `R${p.index + 1} · ${numEs.format(p.durationSec)}s`;
                ctx.font = `600 9px ${THEME.fontMono}`;
                const cw = ctx.measureText(chipTxt).width + 10;
                const cx = Math.max(drawX0 + 14, rx0 + 14);
                if (cx + cw < rx1 - 14) {
                  ctx.fillStyle = 'rgba(23, 25, 29, 0.84)';
                  ctx.fillRect(cx, 3, cw, 14);
                  ctx.strokeStyle = THEME.borderStrong;
                  ctx.lineWidth = 1;
                  ctx.strokeRect(cx + 0.5, 3.5, cw - 1, 13);
                  ctx.fillStyle = THEME.textSecondary;
                  ctx.textAlign = 'left';
                  ctx.fillText(chipTxt, cx + 5, 13);
                }
              }

              ctx.restore();

              // Region boundary split seam
              if (p.index > 0 && rx0 >= 0 && rx0 <= cssW) {
                ctx.strokeStyle = 'rgba(201, 162, 91, 0.65)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(Math.round(rx0) + 0.5, 0);
                ctx.lineTo(Math.round(rx0) + 0.5, cssH);
                ctx.stroke();
              }
            }

            // Detected Silence Preview Shading (Amber translucent overlay while Silence Popover is open)
            if (st.detectedSilences.length > 0) {
              for (const sil of st.detectedSilences) {
                const sx = mapSecToX(sil.startSec, cssW);
                const ex = mapSecToX(sil.endSec, cssW);
                if (ex < 0 || sx > cssW) continue;
                const drawS = Math.max(0, sx);
                const drawE = Math.min(cssW, ex);
                if (drawE <= drawS) continue;

                ctx.fillStyle = 'rgba(201, 162, 91, 0.22)';
                ctx.fillRect(drawS, 0, drawE - drawS, cssH);

                ctx.save();
                ctx.strokeStyle = 'rgba(201, 162, 91, 0.78)';
                ctx.setLineDash([3, 3]);
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(drawS + 0.5, 0);
                ctx.lineTo(drawS + 0.5, cssH);
                ctx.moveTo(drawE - 0.5, 0);
                ctx.lineTo(drawE - 0.5, cssH);
                ctx.stroke();
                ctx.restore();
              }
            }

            // Selection Highlight Band + Draggable Edge Handles
            if (st.selectionSec && st.selectionSec.endSec > st.selectionSec.startSec) {
              const sx = mapSecToX(st.selectionSec.startSec, cssW);
              const ex = mapSecToX(st.selectionSec.endSec, cssW);
              const drawS = Math.max(0, sx);
              const drawE = Math.min(cssW, ex);
              if (drawE > drawS) {
                ctx.fillStyle = 'rgba(126, 154, 132, 0.20)';
                ctx.fillRect(drawS, 0, drawE - drawS, cssH);
              }
              ctx.strokeStyle = THEME.accentLight;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              if (sx >= 0 && sx <= cssW) {
                ctx.moveTo(sx + 0.5, 0);
                ctx.lineTo(sx + 0.5, cssH);
              }
              if (ex >= 0 && ex <= cssW) {
                ctx.moveTo(ex - 0.5, 0);
                ctx.lineTo(ex - 0.5, cssH);
              }
              ctx.stroke();

              // Mid-edge grip tabs
              ctx.fillStyle = THEME.accentLight;
              if (sx >= -3 && sx <= cssW + 3) {
                ctx.fillRect(sx - 2, midY - 12, 4, 24);
              }
              if (ex >= -3 && ex <= cssW + 3) {
                ctx.fillRect(ex - 2, midY - 12, 4, 24);
              }
            }

            // Vertical Dashed Markers
            const liveMkWave = st.liveMarkerPreview;
            for (const mk of st.editDocument.markers) {
              const mkTime =
                liveMkWave !== null && liveMkWave.markerId === mk.id
                  ? liveMkWave.timeSec
                  : mk.timeSec;
              const mx = mapSecToX(mkTime, cssW);
              if (mx < -2 || mx > cssW + 2) continue;
              ctx.save();
              ctx.strokeStyle = mk.color || MARKER_COLORS[mk.kind] || THEME.accentLight;
              ctx.setLineDash([4, 3]);
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(Math.round(mx) + 0.5, 0);
              ctx.lineTo(Math.round(mx) + 0.5, cssH);
              ctx.stroke();
              ctx.restore();
            }

            // Subtle corner badges: Zoom Y / Sample-Level Indicator
            if (isSampleMode || Math.abs(st.zoomY - 1) > 0.05) {
              const tag = isSampleMode
                ? `Nivel de muestra (${samplesPerPixel.toFixed(2)} m/px)${Math.abs(st.zoomY - 1) > 0.05 ? ` · V ${st.zoomY.toFixed(1)}x` : ''}`
                : `Zoom V ${st.zoomY.toFixed(1)}x`;
              ctx.font = `600 9px ${THEME.fontMono}`;
              const tw = ctx.measureText(tag).width + 10;
              ctx.fillStyle = 'rgba(18, 20, 23, 0.82)';
              ctx.fillRect(cssW - tw - 6, cssH - 18, tw, 14);
              ctx.fillStyle = isSampleMode ? THEME.accentLight : THEME.textSecondary;
              ctx.textAlign = 'left';
              ctx.fillText(tag, cssW - tw - 1, cssH - 8);
            }

            // 60 FPS Continuous Playhead Line
            const playX = mapSecToX(livePlaySec, cssW);
            if (playX >= -2 && playX <= cssW + 2) {
              ctx.strokeStyle = isPlayingRef.current
                ? '#F0F4F8'
                : THEME.accentLight;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(playX, 0);
              ctx.lineTo(playX, cssH);
              ctx.stroke();
            }
          }
        }
      }

      // 3. OVERVIEW MINIMAP SCROLLBAR CANVAS (Coarsest Pyramid Silhouette + Draggable Viewport)
      const miniCanvas = minimapCanvasRef.current;
      if (miniCanvas) {
        const rect = miniCanvas.getBoundingClientRect();
        const cssW = Math.max(120, Math.floor(rect.width));
        const cssH = Math.max(16, Math.floor(rect.height));
        const tW = Math.floor(cssW * dpr);
        const tH = Math.floor(cssH * dpr);
        if (miniCanvas.width !== tW || miniCanvas.height !== tH) {
          miniCanvas.width = tW;
          miniCanvas.height = tH;
        }
        const mCtx = miniCanvas.getContext('2d');
        if (mCtx) {
          mCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          mCtx.fillStyle = DESIGN_TOKENS.bgPrimary;
          mCtx.fillRect(0, 0, cssW, cssH);

          if (st.pyramid && st.editDocument && st.placedRegions.length > 0 && st.totalDurSec > 0) {
            const pyr = st.pyramid;
            const sr = Math.max(8000, st.editDocument.sampleRate);
            const totalSamplesPerPx = (st.totalDurSec * sr) / Math.max(1, cssW);
            const miniLevel = pyr.pickLevelForSamplesPerPixel(totalSamplesPerPx);
            const mMid = cssH * 0.5;
            const mAmp = cssH * 0.42;

            // Real full-document peak silhouette
            mCtx.fillStyle = 'rgba(126, 154, 132, 0.42)';
            for (const p of st.placedRegions) {
              const px0 = Math.floor((p.timelineStartSec / st.totalDurSec) * cssW);
              const px1 = Math.ceil((p.timelineEndSec / st.totalDurSec) * cssW);
              for (let px = Math.max(0, px0); px < Math.min(cssW, px1); px += 2) {
                const t0 = (px / cssW) * st.totalDurSec;
                const t1 = ((px + 2) / cssW) * st.totalDurSec;
                const l0 = clamp(t0 - p.timelineStartSec, 0, p.durationSec);
                const l1 = clamp(t1 - p.timelineStartSec, l0, p.durationSec);
                const s0 = p.region.sourceStartSample + Math.floor(l0 * sr);
                const s1 = Math.min(
                  p.region.sourceEndSample,
                  Math.max(s0 + 1, p.region.sourceStartSample + Math.ceil(l1 * sr)),
                );
                const sum = pyr.queryRangeSummary(s0, s1, miniLevel);
                const peak = Math.max(Math.abs(sum.min), Math.abs(sum.max));
                const h = Math.max(1, Math.min(1, peak) * mAmp);
                mCtx.fillRect(px, mMid - h, 1.5, h * 2);
              }
            }

            // Selection range on minimap
            if (st.selectionSec && st.selectionSec.endSec > st.selectionSec.startSec) {
              const sx = (st.selectionSec.startSec / st.totalDurSec) * cssW;
              const ex = (st.selectionSec.endSec / st.totalDurSec) * cssW;
              mCtx.fillStyle = 'rgba(147, 176, 153, 0.25)';
              mCtx.fillRect(sx, 0, Math.max(2, ex - sx), cssH);
            }

            // Dimmed outside viewport + crisp viewport window
            const vx0 = (st.viewStartSec / st.totalDurSec) * cssW;
            const vx1 = (st.viewEndSec / st.totalDurSec) * cssW;
            const vw = Math.max(14, vx1 - vx0);
            mCtx.fillStyle = 'rgba(12, 14, 17, 0.56)';
            if (vx0 > 0) mCtx.fillRect(0, 0, vx0, cssH);
            if (vx0 + vw < cssW) mCtx.fillRect(vx0 + vw, 0, cssW - (vx0 + vw), cssH);

            mCtx.strokeStyle = THEME.accentLight;
            mCtx.lineWidth = 1.25;
            mCtx.strokeRect(vx0 + 0.5, 0.5, vw - 1, cssH - 1);

            // Resize edge handles
            mCtx.fillStyle = THEME.accentPrimary;
            mCtx.fillRect(vx0, 2, 3, cssH - 4);
            mCtx.fillRect(vx0 + vw - 3, 2, 3, cssH - 4);

            // Playhead dot/line on minimap
            const pX = clamp((livePlaySec / st.totalDurSec) * cssW, 0, cssW);
            mCtx.fillStyle = '#F0F4F8';
            mCtx.fillRect(pX - 0.5, 0, 1.5, cssH);
          }
        }
      }

      raf = requestAnimationFrame(drawAll);
    };

    raf = requestAnimationFrame(drawAll);
    return () => cancelAnimationFrame(raf);
  }, [audioCore, playheadSecRef, isPlayingRef]);

  // --- HIT-TESTING HELPERS FOR RULER & WAVEFORM CANVAS ---
  const findHitMarker = useCallback(
    (xPx: number, widthPx: number, tolerancePx = 10): WaveformMarker | null => {
      if (!editDocument) return null;
      for (const mk of editDocument.markers) {
        const mx = secToX(mk.timeSec, widthPx);
        if (Math.abs(xPx - mx) <= tolerancePx || (xPx >= mx && xPx <= mx + 34)) {
          return mk;
        }
      }
      return null;
    },
    [editDocument, secToX],
  );

  const findHitFadeHandle = useCallback(
    (
      xPx: number,
      yPx: number,
      widthPx: number,
    ):
      | { kind: 'fade_in'; placed: PlacedWaveformRegion }
      | { kind: 'fade_out'; placed: PlacedWaveformRegion }
      | null => {
      if (yPx > 22) return null;
      for (const p of placedRegions) {
        const rx0 = secToX(p.timelineStartSec, widthPx);
        const rx1 = secToX(p.timelineEndSec, widthPx);
        if (rx1 - rx0 < 26) continue;
        const inHandleX = clamp(
          secToX(p.timelineStartSec + p.region.fadeInSec, widthPx),
          rx0 + 5,
          rx1 - 12,
        );
        const outHandleX = clamp(
          secToX(p.timelineEndSec - p.region.fadeOutSec, widthPx),
          rx0 + 12,
          rx1 - 5,
        );
        if (Math.abs(xPx - inHandleX) <= 9) {
          return { kind: 'fade_in', placed: p };
        }
        if (Math.abs(xPx - outHandleX) <= 9) {
          return { kind: 'fade_out', placed: p };
        }
      }
      return null;
    },
    [placedRegions, secToX],
  );

  // --- RULER POINTER HANDLERS (Scrubbing + Marker Dragging) ---
  const handleRulerPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2 || totalDurSec <= 0) return;
    e.stopPropagation();
    const canvas = rulerCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;

    if (e.currentTarget.isConnected) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
    }
    activePointerIdRef.current = e.pointerId;

    const hitMk = findHitMarker(x, rect.width, 10);
    if (hitMk && hasRealPcm) {
      dragRef.current = { kind: 'marker', markerId: hitMk.id };
      setLiveMarkerPreview({ markerId: hitMk.id, timeSec: hitMk.timeSec });
      return;
    }

    dragRef.current = { kind: 'scrub' };
    onSeek(xToSec(x, rect.width));
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = rulerCanvasRef.current;
    if (!canvas || totalDurSec <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const sec = xToSec(x, rect.width);
    setHoverTimeSec(sec);

    if (activePointerIdRef.current !== e.pointerId) return;
    const d = dragRef.current;
    if (d.kind === 'scrub') {
      onSeek(sec);
    } else if (d.kind === 'marker') {
      setLiveMarkerPreview({ markerId: d.markerId, timeSec: sec });
    }
  };

  const handleRulerPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const d = dragRef.current;
    if (d.kind === 'marker' && liveMarkerPreview && editDocument) {
      const next = moveMarker(
        editDocument,
        liveMarkerPreview.markerId,
        liveMarkerPreview.timeSec,
      );
      if (next !== editDocument) {
        onCommitEdit(next, 'Mover marcador');
      }
      setLiveMarkerPreview(null);
    }
    dragRef.current = { kind: 'none' };
    activePointerIdRef.current = null;
  };

  // --- WAVEFORM CANVAS POINTER HANDLERS ---
  const handleWavePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    if (totalDurSec <= 0) return;
    e.stopPropagation();
    setContextMenu(null);

    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sec = xToSec(x, rect.width);

    if (e.currentTarget.isConnected) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors
      }
    }
    activePointerIdRef.current = e.pointerId;

    // Middle-button or Shift+Drag -> horizontal pan
    if (e.button === 1 || (e.shiftKey && zoomX > 1.01)) {
      dragRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startScrollSec: viewStartSec,
      };
      return;
    }

    if (!hasRealPcm) {
      dragRef.current = { kind: 'scrub' };
      onSeek(sec);
      return;
    }

    // 1. Check fade handle hit
    const fadeHit = findHitFadeHandle(x, y, rect.width);
    if (fadeHit) {
      const p = fadeHit.placed;
      if (fadeHit.kind === 'fade_in') {
        dragRef.current = {
          kind: 'fade_in',
          regionId: p.region.id,
          regionStartSec: p.timelineStartSec,
          regionDurSec: p.durationSec,
          maxFadeSec: Math.max(0, p.durationSec - p.region.fadeOutSec),
        };
      } else {
        dragRef.current = {
          kind: 'fade_out',
          regionId: p.region.id,
          regionEndSec: p.timelineEndSec,
          regionDurSec: p.durationSec,
          maxFadeSec: Math.max(0, p.durationSec - p.region.fadeInSec),
        };
      }
      return;
    }

    // 2. Check selection edge handles
    if (selectionSec && selectionSec.endSec > selectionSec.startSec) {
      const sx = secToX(selectionSec.startSec, rect.width);
      const ex = secToX(selectionSec.endSec, rect.width);
      if (Math.abs(x - sx) <= 8) {
        dragRef.current = {
          kind: 'resize_sel_start',
          fixedEndSec: selectionSec.endSec,
        };
        return;
      }
      if (Math.abs(x - ex) <= 8) {
        dragRef.current = {
          kind: 'resize_sel_end',
          fixedStartSec: selectionSec.startSec,
        };
        return;
      }
    }

    // 3. Default: drag to select range, or click to set playhead
    dragRef.current = { kind: 'select', anchorSec: sec, moved: false };
    onSeek(sec);
  };

  const handleWavePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = waveCanvasRef.current;
    if (!canvas || totalDurSec <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sec = xToSec(x, rect.width);
    setHoverTimeSec(sec);

    if (activePointerIdRef.current !== e.pointerId) {
      // Hover cursor affordance
      if (hasRealPcm) {
        if (findHitFadeHandle(x, y, rect.width)) {
          setCursorHoverStyle('ew-resize');
          return;
        }
        if (selectionSec && selectionSec.endSec > selectionSec.startSec) {
          const sx = secToX(selectionSec.startSec, rect.width);
          const ex = secToX(selectionSec.endSec, rect.width);
          if (Math.abs(x - sx) <= 8 || Math.abs(x - ex) <= 8) {
            setCursorHoverStyle('ew-resize');
            return;
          }
        }
      }
      setCursorHoverStyle(e.shiftKey && zoomX > 1.01 ? 'grab' : 'crosshair');
      return;
    }

    const d = dragRef.current;
    if (d.kind === 'pan') {
      const dxPx = e.clientX - d.startClientX;
      const dtSec = (dxPx / Math.max(1, rect.width)) * visibleDurSec;
      setScrollSec(
        clamp(d.startScrollSec - dtSec, 0, Math.max(0, totalDurSec - visibleDurSec)),
      );
    } else if (d.kind === 'scrub') {
      onSeek(sec);
    } else if (d.kind === 'fade_in') {
      const rawFade = sec - d.regionStartSec;
      const prevFade = liveFadePreview?.fadeInSec ?? 0;
      const fadeLen = clamp(
        e.shiftKey ? prevFade + (rawFade - prevFade) * 0.1 : rawFade,
        0,
        d.maxFadeSec,
      );
      setLiveFadePreview({ regionId: d.regionId, fadeInSec: fadeLen });
    } else if (d.kind === 'fade_out') {
      const rawFade = d.regionEndSec - sec;
      const prevFade = liveFadePreview?.fadeOutSec ?? 0;
      const fadeLen = clamp(
        e.shiftKey ? prevFade + (rawFade - prevFade) * 0.1 : rawFade,
        0,
        d.maxFadeSec,
      );
      setLiveFadePreview({ regionId: d.regionId, fadeOutSec: fadeLen });
    } else if (d.kind === 'resize_sel_start') {
      const prev = selectionSec?.startSec ?? sec;
      const adj = e.shiftKey ? prev + (sec - prev) * 0.1 : sec;
      const a = Math.min(adj, d.fixedEndSec);
      const b = Math.max(adj, d.fixedEndSec);
      if (b - a >= 0.01) onSelectionChange({ startSec: a, endSec: b });
    } else if (d.kind === 'resize_sel_end') {
      const prev = selectionSec?.endSec ?? sec;
      const adj = e.shiftKey ? prev + (sec - prev) * 0.1 : sec;
      const a = Math.min(d.fixedStartSec, adj);
      const b = Math.max(d.fixedStartSec, adj);
      if (b - a >= 0.01) onSelectionChange({ startSec: a, endSec: b });
    } else if (d.kind === 'select') {
      const pxDelta = Math.abs(x - secToX(d.anchorSec, rect.width));
      if (pxDelta > 4) {
        d.moved = true;
        const a = Math.min(d.anchorSec, sec);
        const b = Math.max(d.anchorSec, sec);
        onSelectionChange({ startSec: a, endSec: b });
      }
    }
  };

  const finishWaveDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    const d = dragRef.current;
    if (d.kind === 'select' && !d.moved) {
      onSelectionChange(null);
      onSeek(d.anchorSec);
    } else if (
      (d.kind === 'fade_in' || d.kind === 'fade_out') &&
      liveFadePreview &&
      editDocument
    ) {
      const next = setRegionFades(editDocument, liveFadePreview.regionId, {
        fadeInSec: liveFadePreview.fadeInSec,
        fadeOutSec: liveFadePreview.fadeOutSec,
      });
      if (next !== editDocument) {
        onCommitEdit(
          next,
          d.kind === 'fade_in' ? 'Ajustar entrada suave' : 'Ajustar salida suave',
        );
      }
      setLiveFadePreview(null);
    }
    dragRef.current = { kind: 'none' };
    activePointerIdRef.current = null;
  };

  const handleWaveDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!hasRealPcm || !editDocument) return;
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sec = xToSec(e.clientX - rect.left, rect.width);
    const reg = findRegionAtTime(editDocument, sec);
    if (!reg) return;
    const alreadySelectingRegion =
      selectionSec &&
      Math.abs(selectionSec.startSec - reg.timelineStartSec) < 0.01 &&
      Math.abs(selectionSec.endSec - reg.timelineEndSec) < 0.01;
    if (alreadySelectingRegion) {
      onSelectionChange({ startSec: 0, endSec: totalDurSec });
    } else {
      onSelectionChange({
        startSec: reg.timelineStartSec,
        endSec: reg.timelineEndSec,
      });
    }
  };

  // --- WHEEL ZOOM (Horizontal at cursor X, Shift+Wheel Vertical, deltaX Pan) ---
  const handleWaveWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!hasRealPcm || totalDurSec <= 0) return;
    e.preventDefault();
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const anchorFrac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);

    // Horizontal trackpad scroll -> pan
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 2) {
      const panSec = (e.deltaX / Math.max(1, rect.width)) * visibleDurSec * 0.85;
      setScrollSec(
        clamp(viewStartSec + panSec, 0, Math.max(0, totalDurSec - visibleDurSec)),
      );
      return;
    }

    // Shift + Wheel -> Vertical Amplitude Zoom (0.5x .. 8.0x)
    if (e.shiftKey) {
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setZoomY((v) => clamp(Number((v * factor).toFixed(2)), 0.5, 8));
      return;
    }

    // Standard Wheel or Ctrl+Wheel -> Smooth Horizontal Zoom anchored at cursor X
    const factor = e.deltaY < 0 ? 1.28 : 1 / 1.28;
    applyHorizontalZoom(factor, anchorFrac);
  };

  // --- CONTEXT MENU HANDLER ---
  const openContextMenuAt = (
    e: React.MouseEvent<HTMLCanvasElement>,
    fromRuler: boolean,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (!hasRealPcm || !editDocument) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const timeSec = xToSec(x, rect.width);
    const hitReg = findRegionAtTime(editDocument, timeSec);
    const hitMk = findHitMarker(x, rect.width, fromRuler ? 14 : 9);

    const menuW = 224;
    const menuH = 340;
    const cx = clamp(
      e.clientX,
      8,
      Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 900) - menuW - 8),
    );
    const cy = clamp(
      e.clientY,
      8,
      Math.max(8, (typeof window !== 'undefined' ? window.innerHeight : 640) - menuH - 8),
    );

    setContextMenu({
      x: cx,
      y: cy,
      timeSec,
      hitRegionId: hitReg?.region.id ?? null,
      hitMarker: hitMk,
    });
  };

  // --- OVERVIEW MINIMAP POINTER HANDLERS ---
  const handleMinimapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasRealPcm || totalDurSec <= 0) return;
    e.stopPropagation();
    const canvas = minimapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const clickSec = clamp((x / Math.max(1, rect.width)) * totalDurSec, 0, totalDurSec);

    if (e.currentTarget.isConnected) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    minimapPointerIdRef.current = e.pointerId;

    const vx0 = (viewStartSec / totalDurSec) * rect.width;
    const vx1 = (viewEndSec / totalDurSec) * rect.width;

    if (Math.abs(x - vx0) <= 8) {
      minimapDragRef.current = { kind: 'resize_left', fixedRightSec: viewEndSec };
    } else if (Math.abs(x - vx1) <= 8) {
      minimapDragRef.current = { kind: 'resize_right', fixedLeftSec: viewStartSec };
    } else if (x >= vx0 && x <= vx1) {
      minimapDragRef.current = {
        kind: 'move',
        grabOffsetSec: clickSec - viewStartSec,
      };
    } else {
      const nextStart = clamp(
        clickSec - visibleDurSec * 0.5,
        0,
        Math.max(0, totalDurSec - visibleDurSec),
      );
      setScrollSec(nextStart);
      minimapDragRef.current = {
        kind: 'move',
        grabOffsetSec: visibleDurSec * 0.5,
      };
    }
  };

  const handleMinimapPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (minimapPointerIdRef.current !== e.pointerId || totalDurSec <= 0) return;
    const canvas = minimapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const sec = clamp((x / Math.max(1, rect.width)) * totalDurSec, 0, totalDurSec);
    const d = minimapDragRef.current;
    const minVis = totalDurSec / maxZoomX;

    if (d.kind === 'move') {
      setScrollSec(
        clamp(sec - d.grabOffsetSec, 0, Math.max(0, totalDurSec - visibleDurSec)),
      );
    } else if (d.kind === 'resize_left') {
      const left = clamp(sec, 0, Math.max(0, d.fixedRightSec - minVis));
      const span = Math.max(minVis, d.fixedRightSec - left);
      setZoomX(clamp(totalDurSec / span, 1, maxZoomX));
      setScrollSec(left);
    } else if (d.kind === 'resize_right') {
      const right = clamp(sec, Math.min(totalDurSec, d.fixedLeftSec + minVis), totalDurSec);
      const span = Math.max(minVis, right - d.fixedLeftSec);
      setZoomX(clamp(totalDurSec / span, 1, maxZoomX));
      setScrollSec(d.fixedLeftSec);
    }
  };

  const handleMinimapPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (minimapPointerIdRef.current !== e.pointerId) return;
    minimapDragRef.current = { kind: 'none' };
    minimapPointerIdRef.current = null;
  };

  const activeClipBadge =
    clipAudioState === 'imported'
      ? { label: 'Audio importado', color: THEME.importedLight, bg: THEME.importedTint, border: THEME.importedBorder }
      : clipAudioState === 'generated'
        ? { label: 'Audio generado', color: THEME.accentLight, bg: THEME.accentTint, border: THEME.accentPrimary }
        : clipAudioState === 'synthesis_error'
          ? { label: 'Error', color: THEME.dangerRed, bg: 'rgba(196,102,102,0.16)', border: THEME.dangerRed }
          : { label: 'Sin audio PCM', color: THEME.textMuted, bg: THEME.bgDeep, border: THEME.borderSubtle };

  const isExpanded = mode === 'expanded';
  const isStrip = mode === 'strip';

  return (
    <div
      ref={containerRef}
      className={`relative flex flex-col select-none ${
        isExpanded
          ? embedded
            ? 'flex-1 min-h-0 gap-1.5 p-2 overflow-hidden'
            : 'flex-1 min-h-0 gap-2 p-3 overflow-hidden'
          : 'gap-2 px-3 py-2 shrink-0'
      }`}
      style={{
        backgroundColor: isStrip ? 'var(--vf-bg-secondary)' : 'var(--vf-bg-primary)',
        boxShadow: isDragOver
          ? 'inset 0 0 0 1px var(--vf-accent)'
          : undefined,
      }}
      onDragOver={(e) => {
        if (!onDropAudioFiles) return;
        e.preventDefault();
        e.stopPropagation();
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!onDropAudioFiles) return;
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
      }}
      onDrop={(e) => {
        if (!onDropAudioFiles) return;
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          onDropAudioFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* CALM TOOLBAR: 4–6 frequent actions + compact `⋯` overflow menu */}
      {!embedded && (
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 px-1">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className="text-[13.5px] font-semibold tracking-tight mr-2 whitespace-nowrap"
            style={{ color: '#E6EAEF' }}
          >
            {isExpanded ? clipTitle : tr('Forma de onda', 'Waveform')}
          </span>

          <button
            type="button"
            disabled={!hasRealPcm}
            title={tr('Dividir en el cursor (S)', 'Split at playhead (S)')}
            onClick={() => handleSplitAtTime()}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer whitespace-nowrap"
          >
            {t('edit.split')}
          </button>

          <button
            type="button"
            disabled={!hasRealPcm || !selectionSec}
            title={tr('Recortar a la selección (T)', 'Trim to selection (T)')}
            onClick={handleTrimSelection}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium hover:bg-[#1E2228] disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer whitespace-nowrap"
            style={{ color: selectionSec ? THEME.accentLight : '#A7B0BA' }}
          >
            {t('edit.trim')}
          </button>

          <button
            type="button"
            disabled={!hasRealPcm}
            title={tr('Entrada suave y salida suave', 'Fade in and fade out')}
            onClick={() => {
              setOpenPopover((p) => (p === 'fades' ? null : 'fades'));
              gameAudio.playCrispClick();
            }}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium hover:bg-[#1E2228] disabled:opacity-35 cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: openPopover === 'fades' ? '#212A24' : 'transparent',
              color: openPopover === 'fades' ? THEME.accentLight : '#C6CDD5',
            }}
          >
            {tr('Suavizados', 'Fades')}
          </button>

          <button
            type="button"
            disabled={!hasRealPcm}
            title={tr('Detectar y eliminar silencios', 'Detect and remove silences')}
            onClick={() => {
              setOpenPopover((p) => (p === 'silences' ? null : 'silences'));
              gameAudio.playCrispClick();
            }}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium hover:bg-[#1E2228] disabled:opacity-35 cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: openPopover === 'silences' ? 'rgba(201, 162, 91, 0.14)' : 'transparent',
              color: openPopover === 'silences' ? THEME.warningAmber : '#C6CDD5',
            }}
          >
            {tr('Silencios', 'Silences')}
          </button>
        </div>

        {/* Right: Undo/Redo + Compact Zoom + `⋯` overflow */}
        <div className="flex items-center gap-1 shrink-0">
          {hasRealPcm && (
            <span
              className="hidden sm:inline font-mono text-[11.5px] mr-2 whitespace-nowrap"
              style={{ color: '#7D8694', fontVariantNumeric: 'tabular-nums' }}
              title={activeClipBadge.label}
            >
              {editDocument ? `${intEs.format(editDocument.sampleRate / 1000)} kHz` : ''}
            </span>
          )}

          <button
            type="button"
            disabled={!canUndoEdit}
            title="Deshacer (Ctrl+Z)"
            onClick={onUndoEdit}
            className="w-7 h-7 rounded-[4px] text-[13px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-30 cursor-pointer"
          >
            ↶
          </button>
          <button
            type="button"
            disabled={!canRedoEdit}
            title="Rehacer (Ctrl+Y)"
            onClick={onRedoEdit}
            className="w-7 h-7 rounded-[4px] text-[13px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-30 cursor-pointer"
          >
            ↷
          </button>

          <button
            type="button"
            disabled={!hasRealPcm}
            title="Alejar (-)"
            onClick={() => applyHorizontalZoom(1 / 1.5, 0.5)}
            className="w-7 h-7 rounded-[4px] font-mono text-[13px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-30 cursor-pointer"
          >
            −
          </button>
          <button
            type="button"
            disabled={!hasRealPcm}
            title="Acercar (+)"
            onClick={() => applyHorizontalZoom(1.5, 0.5)}
            className="w-7 h-7 rounded-[4px] font-mono text-[13px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-30 cursor-pointer"
          >
            +
          </button>

          <StudioMoreMenu
            ariaLabel="Más acciones de forma de onda"
            items={[
              {
                id: 'del_sel',
                label: 'Eliminar selección',
                shortcut: 'Supr',
                disabled: !hasRealPcm || !selectionSec,
                danger: Boolean(selectionSec),
                onSelect: handleDeleteSelection,
              },
              ...(!isStrip
                ? [
                    {
                      id: 'add_mk',
                      label: 'Añadir marcador',
                      shortcut: 'M',
                      disabled: !hasRealPcm,
                      onSelect: () => handleAddMarkerAtTime(),
                    },
                  ]
                : []),
              ...(docEdited
                ? [
                    {
                      id: 'reset_orig',
                      label: 'Restablecer audio original',
                      onSelect: onResetEdit,
                    },
                  ]
                : []),
              { id: 'sep1', separator: true },
              {
                id: 'fit',
                label: 'Ajustar onda completa',
                shortcut: 'F',
                disabled: !hasRealPcm,
                onSelect: handleFitFullView,
              },
              ...(selectionSec
                ? [
                    {
                      id: 'zoom_sel',
                      label: 'Zoom a selección',
                      shortcut: 'Z',
                      onSelect: handleZoomToSelection,
                    },
                  ]
                : []),
              ...(!isStrip
                ? [
                    {
                      id: 'zv_in',
                      label: `Aumentar escala vertical (${zoomY.toFixed(1)}x)`,
                      disabled: !hasRealPcm,
                      onSelect: () =>
                        setZoomY((v) => clamp(Number((v * 1.25).toFixed(2)), 0.5, 8)),
                    },
                    {
                      id: 'zv_reset',
                      label: 'Restablecer escala vertical (1,0x)',
                      disabled: Math.abs(zoomY - 1) <= 0.05,
                      onSelect: () => setZoomY(1),
                    },
                    { id: 'sep2', separator: true },
                    {
                      id: 'shortcuts',
                      label: 'Ver atajos de teclado',
                      onSelect: () =>
                        setOpenPopover((p) => (p === 'shortcuts' ? null : 'shortcuts')),
                    },
                  ]
                : []),
              ...(onToggleExpand
                ? [
                    {
                      id: 'expand',
                      label: isExpanded ? 'Compactar vista' : 'Ampliar vista',
                      onSelect: onToggleExpand,
                    },
                  ]
                : []),
            ]}
          />
        </div>
      </div>
      )}

      {/* INLINE POPOVERS (FADES / SILENCES / SHORTCUTS) */}
      {openPopover === 'fades' && editDocument && activeRegionForInspector && (
        <div
          className="rounded-md border p-2.5 flex flex-wrap items-end justify-between gap-2.5 text-xs shrink-0"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.accentPrimary,
          }}
        >
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-mono" style={{ color: THEME.accentLight }}>
                Región #{activeRegionForInspector.index + 1} ({numEs.format(activeRegionForInspector.durationSec)} s)
              </span>
              <span className="text-[10px]" style={{ color: THEME.textMuted }}>
                También puedes arrastrar las esquinas de la onda
              </span>
            </div>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px]" style={{ color: THEME.textSecondary }}>
                Entrada suave (ms)
              </span>
              <input
                type="number"
                min={0}
                max={Math.round(activeRegionForInspector.durationSec * 1000)}
                step={10}
                value={Math.round(activeRegionForInspector.region.fadeInSec * 1000)}
                onChange={(e) => {
                  const ms = Math.max(0, Number(e.target.value) || 0);
                  const next = setRegionFades(
                    editDocument,
                    activeRegionForInspector.region.id,
                    { fadeInSec: ms / 1000 },
                  );
                  onCommitEdit(next, 'Ajustar entrada suave');
                }}
                className="w-20 rounded border px-1.5 py-1 text-xs font-mono"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px]" style={{ color: THEME.textSecondary }}>
                Curva entrada
              </span>
              <select
                value={activeRegionForInspector.region.fadeInCurve}
                onChange={(e) => {
                  const next = setRegionFades(
                    editDocument,
                    activeRegionForInspector.region.id,
                    { fadeInCurve: e.target.value as FadeCurveType },
                  );
                  onCommitEdit(next, 'Curva de entrada');
                }}
                className="rounded border px-1.5 py-1 text-xs"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                {(['linear', 'equal_power', 'exponential'] as FadeCurveType[]).map((c) => (
                  <option key={c} value={c}>
                    {FADE_CURVE_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px]" style={{ color: THEME.textSecondary }}>
                Salida suave (ms)
              </span>
              <input
                type="number"
                min={0}
                max={Math.round(activeRegionForInspector.durationSec * 1000)}
                step={10}
                value={Math.round(activeRegionForInspector.region.fadeOutSec * 1000)}
                onChange={(e) => {
                  const ms = Math.max(0, Number(e.target.value) || 0);
                  const next = setRegionFades(
                    editDocument,
                    activeRegionForInspector.region.id,
                    { fadeOutSec: ms / 1000 },
                  );
                  onCommitEdit(next, 'Ajustar salida suave');
                }}
                className="w-20 rounded border px-1.5 py-1 text-xs font-mono"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                Curva salida
              </span>
              <select
                value={activeRegionForInspector.region.fadeOutCurve}
                onChange={(e) => {
                  const next = setRegionFades(
                    editDocument,
                    activeRegionForInspector.region.id,
                    { fadeOutCurve: e.target.value as FadeCurveType },
                  );
                  onCommitEdit(next, 'Curva de salida');
                }}
                className="rounded border px-1.5 py-1 text-xs"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                {(['linear', 'equal_power', 'exponential'] as FadeCurveType[]).map((c) => (
                  <option key={c} value={c}>
                    {FADE_CURVE_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px]" style={{ color: THEME.textSecondary }}>
                Ganancia región (dB)
              </span>
              <input
                type="number"
                min={-24}
                max={24}
                step={0.5}
                value={activeRegionForInspector.region.gainDb}
                onChange={(e) => {
                  const next = setRegionFades(
                    editDocument,
                    activeRegionForInspector.region.id,
                    { gainDb: Number(e.target.value) || 0 },
                  );
                  onCommitEdit(next, 'Ganancia de región');
                }}
                className="w-16 rounded border px-1.5 py-1 text-xs font-mono"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = setRegionFades(
                  editDocument,
                  activeRegionForInspector.region.id,
                  { fadeInSec: 0, fadeOutSec: 0, gainDb: 0 },
                );
                onCommitEdit(next, 'Quitar suavizados');
              }}
              className="px-2.5 py-1 rounded border text-[11.5px]"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              Quitar suavizados
            </button>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="p-1 rounded"
              style={{ color: THEME.textMuted }}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {openPopover === 'silences' && hasRealPcm && (
        <div
          className="rounded-md border p-2.5 flex flex-wrap items-end justify-between gap-2.5 text-xs shrink-0"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.warningAmber,
          }}
        >
          <div className="flex flex-wrap items-end gap-2.5">
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px]" style={{ color: THEME.textSecondary }}>
                Umbral ({silenceOpts.thresholdDb} dBFS)
              </span>
              <input
                type="range"
                min={-65}
                max={-15}
                step={1}
                value={silenceOpts.thresholdDb}
                onChange={(e) =>
                  setSilenceOpts((o) => ({
                    ...o,
                    thresholdDb: Number(e.target.value),
                  }))
                }
                className="w-28 h-1.5"
                style={{ accentColor: THEME.warningAmber }}
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px]" style={{ color: THEME.textSecondary }}>
                Duración mín. (ms)
              </span>
              <input
                type="number"
                min={60}
                max={3000}
                step={20}
                value={silenceOpts.minSilenceMs}
                onChange={(e) =>
                  setSilenceOpts((o) => ({
                    ...o,
                    minSilenceMs: Math.max(60, Number(e.target.value) || 200),
                  }))
                }
                className="w-20 rounded border px-1.5 py-1 text-xs font-mono"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10px]" style={{ color: THEME.textSecondary }}>
                Margen (ms)
              </span>
              <input
                type="number"
                min={0}
                max={250}
                step={5}
                value={silenceOpts.paddingMs}
                onChange={(e) =>
                  setSilenceOpts((o) => ({
                    ...o,
                    paddingMs: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-16 rounded border px-1.5 py-1 text-xs font-mono"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                Suavizado (ms)
              </span>
              <input
                type="number"
                min={4}
                max={25}
                step={1}
                value={silenceOpts.microFadeMs ?? 8}
                onChange={(e) =>
                  setSilenceOpts((o) => ({
                    ...o,
                    microFadeMs: clamp(Number(e.target.value) || 8, 4, 25),
                  }))
                }
                className="w-14 rounded border px-1.5 py-1 text-xs font-mono"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              />
            </label>

            <div className="text-[10.5px] font-mono px-2 py-1 rounded border" style={{ backgroundColor: THEME.bgDeep, borderColor: THEME.borderSubtle, color: detectedSilences.length > 0 ? THEME.warningAmber : THEME.textMuted }}>
              {detectedSilences.length} silencio(s) · -{numEs.format(totalDetectedSilenceSec)} s
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={detectedSilences.length === 0}
              onClick={handleApplySilenceRemoval}
              className="px-2.5 py-1 rounded text-xs font-bold disabled:opacity-40"
              style={{
                backgroundColor: THEME.accentPrimary,
                color: THEME.bgDeep,
              }}
            >
              Aplicar
            </button>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="p-1 rounded"
              style={{ color: THEME.textMuted }}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {openPopover === 'shortcuts' && (
        <div
          className="rounded-md border p-2.5 text-[11px] flex flex-col gap-1.5 shrink-0"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.borderStrong,
          }}
        >
          <div className="flex items-center justify-between">
            <span className="font-bold" style={{ color: THEME.accentLight }}>
              Atajos del Editor de Onda
            </span>
            <button
              type="button"
              aria-label="Cerrar atajos"
              onClick={() => setOpenPopover(null)}
              className="p-1 rounded hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
              style={{ color: THEME.textSecondary }}
            >
              <X size={14} />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-3 gap-y-1 font-mono text-[10px]">
            <span><strong style={{ color: THEME.textPrimary }}>Espacio</strong> · Reproducir / Pausar</span>
            <span><strong style={{ color: THEME.textPrimary }}>L</strong> · Alternar bucle</span>
            <span><strong style={{ color: THEME.textPrimary }}>S</strong> · Dividir en cursor</span>
            <span><strong style={{ color: THEME.textPrimary }}>T</strong> · Recortar selección</span>
            <span><strong style={{ color: THEME.textPrimary }}>Supr</strong> · Eliminar selección</span>
            <span><strong style={{ color: THEME.textPrimary }}>M</strong> · Añadir marcador</span>
            <span><strong style={{ color: THEME.textPrimary }}>+ / -</strong> · Zoom horizontal</span>
            <span><strong style={{ color: THEME.textPrimary }}>Shift + / -</strong> · Zoom vertical</span>
            <span><strong style={{ color: THEME.textPrimary }}>F / 0</strong> · Ajustar vista</span>
            <span><strong style={{ color: THEME.textPrimary }}>Z</strong> · Zoom a selección</span>
            <span><strong style={{ color: THEME.textPrimary }}>← / →</strong> · Mover cursor</span>
            <span><strong style={{ color: THEME.textPrimary }}>Ctrl+Z / Y</strong> · Deshacer / Rehacer</span>
          </div>
        </div>
      )}

      {/* CANVAS STACK: BORDERLESS DARK PCM CANVAS */}
      <div
        className={`relative w-full rounded-[6px] overflow-hidden flex flex-col ${
          isExpanded ? 'flex-1 min-h-[220px]' : ''
        }`}
        style={{
          backgroundColor: '#101215',
          outline: isDragOver ? `1px dashed ${THEME.accentPrimary}` : 'none',
        }}
      >
        {/* 1. Adaptive Time Ruler */}
        <canvas
          ref={rulerCanvasRef}
          aria-label="Regla temporal interactiva"
          className={`w-full block cursor-pointer touch-none shrink-0 ${
            isExpanded ? 'h-[28px]' : 'h-[22px]'
          }`}
          onPointerDown={handleRulerPointerDown}
          onPointerMove={handleRulerPointerMove}
          onPointerUp={handleRulerPointerUp}
          onPointerCancel={handleRulerPointerUp}
          onLostPointerCapture={handleRulerPointerUp}
          onPointerLeave={() => setHoverTimeSec(null)}
          onContextMenu={(e) => openContextMenuAt(e, true)}
        />

        {/* 2. Main High-DPI Multi-Resolution Waveform Canvas */}
        <canvas
          ref={waveCanvasRef}
          aria-label="Editor interactivo de forma de onda PCM"
          className={`w-full block touch-none ${
            isExpanded
              ? 'flex-1 min-h-[160px]'
              : isStrip
                ? 'h-[78px]'
                : 'h-[108px] sm:h-[126px]'
          }`}
          style={{ cursor: cursorHoverStyle }}
          onWheel={handleWaveWheel}
          onPointerDown={handleWavePointerDown}
          onPointerMove={handleWavePointerMove}
          onPointerUp={finishWaveDrag}
          onPointerCancel={finishWaveDrag}
          onLostPointerCapture={finishWaveDrag}
          onPointerLeave={() => setHoverTimeSec(null)}
          onDoubleClick={handleWaveDoubleClick}
          onContextMenu={(e) => openContextMenuAt(e, false)}
        />

        {/* 3. Overview Minimap Scrollbar */}
        {!isStrip && (
          <canvas
            ref={minimapCanvasRef}
            aria-label="Mapa general y desplazamiento horizontal de la forma de onda"
            className={`w-full block border-t cursor-grab touch-none shrink-0 ${
              isExpanded ? 'h-[26px]' : 'h-[18px]'
            }`}
            style={{ borderColor: THEME.borderSubtle }}
            onPointerDown={handleMinimapPointerDown}
            onPointerMove={handleMinimapPointerMove}
            onPointerUp={handleMinimapPointerUp}
            onPointerCancel={handleMinimapPointerUp}
            onLostPointerCapture={handleMinimapPointerUp}
          />
        )}

        {/* Useful Empty State Actions when no PCM audio is loaded */}
        {!hasRealPcm && !isStrip && !statusBannerText && !errorBannerText && !isDragOver && (
          <div className="pointer-events-none absolute inset-x-0 bottom-6 flex justify-center px-3 z-10">
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
              {onTriggerImportAudio && (
                <button
                  type="button"
                  onClick={onTriggerImportAudio}
                  className="h-8 px-3.5 rounded-[6px] text-[12.5px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    color: THEME.accentTextOn,
                  }}
                >
                  {t('common.importAudioLocal')}
                </button>
              )}
              {onTriggerGenerateActive && (
                <button
                  type="button"
                  onClick={onTriggerGenerateActive}
                  className="h-8 px-3.5 rounded-[6px] border text-[12.5px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.accentMuted,
                    color: THEME.accentLight,
                  }}
                >
                  {t('header.tab.generate')}
                </button>
              )}
              {onOpenLibrary && (
                <button
                  type="button"
                  onClick={onOpenLibrary}
                  className="h-8 px-3.5 rounded-[6px] border text-[12.5px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgChrome,
                    borderColor: THEME.borderStrong,
                    color: THEME.textSecondary,
                  }}
                >
                  {t('vp.openFullLibrary')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Drag & Drop Audio Import Curtain (Desaturated Sage Highlight) */}
        {isDragOver && (
          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center border-2 border-dashed text-xs font-semibold px-3 text-center"
            style={{
              backgroundColor: 'rgba(18, 20, 23, 0.88)',
              borderColor: THEME.accentPrimary,
              borderRadius: '2px',
              color: THEME.accentLight,
            }}
          >
            Suelta aquí tus archivos de audio (WAV, MP3, OGG, FLAC, M4A, WebM, AAC)
          </div>
        )}
      </div>

      {/* INLINE SELECTION BANNER (When a selection range exists) */}
      {hasRealPcm && selectionSec && selectionSec.endSec > selectionSec.startSec + 0.005 && (
        <div
          className="rounded-md border px-2 py-1 flex flex-wrap items-center justify-between gap-2 text-[10.5px] shrink-0"
          style={{
            backgroundColor: THEME.accentTint,
            borderColor: THEME.accentMuted,
          }}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono">
            <span className="font-bold" style={{ color: THEME.accentLight }}>
              Selección:
            </span>
            <span style={{ color: THEME.textPrimary }}>
              {formatTimecodeMs(selectionSec.startSec, true)} →{' '}
              {formatTimecodeMs(selectionSec.endSec, true)}
            </span>
            <span style={{ color: THEME.accentLight }}>
              ({numEs.format(selectionSec.endSec - selectionSec.startSec)} s)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onPlaySelection(selectionSec, false)}
              className="px-2.5 py-1 rounded-[5px] font-semibold text-[11.5px] flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: THEME.accentPrimary,
                color: THEME.accentTextOn,
              }}
            >
              <Play size={11} />
              <span>Reproducir selección</span>
            </button>
            <button
              type="button"
              onClick={() => onPlaySelection(selectionSec, true)}
              className="px-2.5 py-1 rounded-[5px] border text-[11.5px] font-medium cursor-pointer"
              style={{
                backgroundColor: loopEnabled ? THEME.bgDeep : THEME.bgSurface,
                borderColor: loopEnabled ? THEME.accentLight : THEME.borderStrong,
                color: loopEnabled ? THEME.accentLight : THEME.textSecondary,
              }}
            >
              Repetir selección
            </button>
            <button
              type="button"
              onClick={() => onSelectionChange(null)}
              className="px-2 py-1 rounded-[5px] border text-[11.5px] cursor-pointer"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                color: THEME.textSecondary,
              }}
            >
              Limpiar
            </button>
          </div>
        </div>
      )}

      {/* EXPANDED MODE: REGIONS & MARKERS METADATA STRIP */}
      {!embedded && isExpanded && hasRealPcm && editDocument && (
        <div
          className="rounded-md border p-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] shrink-0 max-h-[126px] overflow-y-auto touch-auto"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
          }}
        >
          {/* Regions list */}
          <div className="flex flex-col gap-1 min-w-0">
            <div
              className="text-[10px] font-mono uppercase tracking-wider"
              style={{ color: THEME.textMuted }}
            >
              Regiones no destructivas ({placedRegions.length})
            </div>
            <div className="flex flex-wrap gap-1">
              {placedRegions.map((p) => (
                <button
                  key={p.region.id}
                  type="button"
                  onClick={() => {
                    onSelectionChange({
                      startSec: p.timelineStartSec,
                      endSec: p.timelineEndSec,
                    });
                    onSeek(p.timelineStartSec);
                    gameAudio.playCrispClick();
                  }}
                  className="px-2 py-0.5 rounded border text-[10px] font-mono flex items-center gap-1.5 hover:opacity-90"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  <span style={{ color: THEME.accentLight }}>R{p.index + 1}</span>
                  <span>{numEs.format(p.durationSec)}s</span>
                  {(p.region.fadeInSec > 0.002 || p.region.fadeOutSec > 0.002) && (
                    <span style={{ color: THEME.textMuted }}>
                      F:{Math.round(p.region.fadeInSec * 1000)}/{Math.round(p.region.fadeOutSec * 1000)}ms
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Markers list */}
          <div className="flex flex-col gap-1 min-w-0">
            <div
              className="text-[10px] font-mono uppercase tracking-wider"
              style={{ color: THEME.textMuted }}
            >
              Marcadores ({editDocument.markers.length})
            </div>
            {editDocument.markers.length === 0 ? (
              <span className="text-[10px]" style={{ color: THEME.textMuted }}>
                Pulsa «+ Marcador» o tecla M para añadir marcadores en la regla.
              </span>
            ) : (
              <div className="flex flex-wrap gap-1">
                {editDocument.markers.map((mk) => (
                  <div
                    key={mk.id}
                    className="px-1.5 py-0.5 rounded border text-[10px] font-mono flex items-center gap-1"
                    style={{
                      backgroundColor: THEME.bgSurface,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  >
                    {renamingMarkerId === mk.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => {
                          if (renameDraft.trim()) {
                            onCommitEdit(
                              updateMarker(editDocument, mk.id, {
                                label: renameDraft.trim(),
                              }),
                              'Renombrar marcador',
                            );
                          }
                          setRenamingMarkerId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (renameDraft.trim()) {
                              onCommitEdit(
                                updateMarker(editDocument, mk.id, {
                                  label: renameDraft.trim(),
                                }),
                                'Renombrar marcador',
                              );
                            }
                            setRenamingMarkerId(null);
                          }
                          if (e.key === 'Escape') setRenamingMarkerId(null);
                        }}
                        className="w-20 bg-[#121417] px-1 rounded border text-[10px]"
                        style={{ borderColor: THEME.accentPrimary }}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onSeek(mk.timeSec);
                          gameAudio.playCrispClick();
                        }}
                        onDoubleClick={() => {
                          setRenamingMarkerId(mk.id);
                          setRenameDraft(mk.label);
                        }}
                        className="flex items-center gap-1"
                        title="Clic para saltar · Doble clic para renombrar"
                      >
                        <span style={{ color: THEME.accentLight }}>{mk.label}</span>
                        <span style={{ color: THEME.textMuted }}>
                          {formatTimecodeMs(mk.timeSec, false)}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Eliminar marcador ${mk.label}`}
                      onClick={() => {
                        onCommitEdit(
                          removeMarker(editDocument, mk.id),
                          'Eliminar marcador',
                        );
                        gameAudio.playCrispClick();
                      }}
                      style={{ color: THEME.textMuted }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* INTEGRATED CALM TRANSPORT STRIP (zero nested borders) */}
      {!embedded && !isStrip && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 px-1 shrink-0">
          {/* Left: Volume + A/B + Bypass */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label={masterMuted ? 'Activar volumen' : 'Silenciar'}
              onClick={onToggleMute}
              className="w-8 h-8 rounded-[4px] flex items-center justify-center shrink-0 hover:bg-[#1E2228] cursor-pointer"
              style={{
                color: masterMuted ? THEME.dangerRed : '#9BA4AE',
              }}
            >
              {masterMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={masterMuted ? 0 : masterVolume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Volumen maestro"
              className="w-16 sm:w-20 h-1 cursor-pointer touch-auto"
              style={{ accentColor: THEME.accentPrimary }}
            />

            <div className="flex items-center rounded-[4px] p-0.5 text-[12px] font-mono" style={{ backgroundColor: '#181B20' }}>
              {(['A', 'B'] as const).map((slot) => (
                <button
                  key={slot}
                  type="button"
                  title={`Ranura ${slot} (Alt+${slot})`}
                  onClick={() => {
                    onSelectAbSlot(slot);
                    gameAudio.playCrispClick();
                  }}
                  className="px-2 py-0.5 rounded-[3px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: activeAbSlot === slot ? '#242E27' : 'transparent',
                    color: activeAbSlot === slot ? THEME.accentLight : '#8A93A0',
                  }}
                >
                  {slot}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleBypass}
              className="text-[12px] px-2 py-1 rounded-[4px] hover:bg-[#1E2228] whitespace-nowrap cursor-pointer"
              style={{
                color: dspBypass ? THEME.warningAmber : '#9BA4AE',
              }}
            >
              {dspBypass ? 'Efectos desactivados' : 'Sin efectos'}
            </button>

            {onToggleMonitorDock && (
              <button
                type="button"
                onClick={() => {
                  onToggleMonitorDock();
                  gameAudio.playCrispClick();
                }}
                className="text-[12px] px-2 py-1 rounded-[4px] hover:bg-[#1E2228] whitespace-nowrap cursor-pointer"
                style={{
                  color: showMonitorDock ? THEME.accentLight : '#9BA4AE',
                }}
              >
                Monitor
              </button>
            )}
          </div>

          {/* Center: Core Transport Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
              onClick={onTogglePlay}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] active:bg-[var(--vf-accent-active)] transition-colors cursor-pointer"
              style={{
                color: 'var(--vf-accent-text-on)',
              }}
            >
              {isPlaying ? <Pause size={16} /> : <Play size={16} className="translate-x-[1px]" />}
            </button>

            <button
              type="button"
              aria-label="Detener"
              title="Detener"
              onClick={() => {
                onStop();
                gameAudio.playCrispClick();
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
            >
              <IconStop size={11} />
            </button>

            <button
              type="button"
              aria-label="Alternar bucle"
              title="Bucle (L)"
              onClick={onToggleLoop}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#1E2228] cursor-pointer"
              style={{
                backgroundColor: loopEnabled ? '#212A24' : 'transparent',
                color: loopEnabled ? THEME.accentLight : '#9BA4AE',
              }}
            >
              <IconLoop size={14} />
            </button>
          </div>

          {/* Right: Live Level Bar + Timecode */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2">
              <div className="w-16 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: '#1C2026' }}>
                <div ref={meterBarRef} className="h-full" style={{ width: '0%', backgroundColor: THEME.accentPrimary }} />
              </div>
              <span
                ref={meterDbRef}
                className="text-[11.5px] font-mono w-14 text-right whitespace-nowrap"
                style={{ color: '#A7B0BA', fontVariantNumeric: 'tabular-nums' }}
              >
                -∞ dBFS
              </span>
            </div>

            <span
              ref={timecodeRef}
              className="text-[12.5px] font-mono whitespace-nowrap"
              style={{ color: '#C6CDD5', fontVariantNumeric: 'tabular-nums' }}
            >
              {formatTimecodeMs(0, isExpanded)} / {formatTimecodeMs(totalDurSec, isExpanded)}
            </span>
          </div>
        </div>
      )}

      {/* Inline marker rename bar (replaces blocking window.prompt) */}
      {renamingMarkerId && !isExpanded && editDocument && (
        <div
          className="absolute top-10 left-1/2 -translate-x-1/2 z-40 border px-2.5 py-1.5 flex items-center gap-1.5 text-xs"
          style={{
            backgroundColor: THEME.bgChrome,
            borderColor: THEME.accentPrimary,
            borderRadius: '2px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.52)',
          }}
        >
          <span className="text-[10.5px]" style={{ color: THEME.textSecondary }}>
            Marcador:
          </span>
          <input
            type="text"
            autoFocus
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameDraft.trim()) {
                onCommitEdit(
                  updateMarker(editDocument, renamingMarkerId, {
                    label: renameDraft.trim(),
                  }),
                  'Renombrar marcador',
                );
                setRenamingMarkerId(null);
              }
              if (e.key === 'Escape') setRenamingMarkerId(null);
            }}
            className="w-32 border px-1.5 py-0.5 text-xs bg-[#101215]"
            style={{
              borderColor: THEME.borderStrong,
              borderRadius: '2px',
              color: THEME.textPrimary,
            }}
          />
          <button
            type="button"
            onClick={() => {
              if (renameDraft.trim()) {
                onCommitEdit(
                  updateMarker(editDocument, renamingMarkerId, {
                    label: renameDraft.trim(),
                  }),
                  'Renombrar marcador',
                );
              }
              setRenamingMarkerId(null);
            }}
            className="px-2 py-0.5 text-[10.5px] font-bold"
            style={{
              backgroundColor: THEME.accentPrimary,
              borderRadius: '2px',
              color: THEME.bgDeep,
            }}
          >
            OK
          </button>
          <button
            type="button"
            onClick={() => setRenamingMarkerId(null)}
            className="p-0.5"
            style={{ color: THEME.textMuted }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* UNIFIED RIGHT-CLICK CONTEXT MENU */}
      {contextMenu &&
        editDocument &&
        (() => {
          const items: StudioContextMenuItem[] = [
            {
              id: 'play_here',
              label: 'Reproducir desde aquí',
              shortcut: formatTimecodeMs(contextMenu.timeSec, false),
              onSelect: () => onPlayFromSec(contextMenu.timeSec),
            },
            ...(selectionSec
              ? [
                  {
                    id: 'play_sel',
                    label: 'Reproducir selección',
                    onSelect: () => onPlaySelection(selectionSec, false),
                  } as StudioContextMenuItem,
                  {
                    id: 'loop_sel',
                    label: 'Repetir selección',
                    onSelect: () => onPlaySelection(selectionSec, true),
                  } as StudioContextMenuItem,
                ]
              : []),
            { id: 'sep1', separator: true },
            {
              id: 'split',
              label: 'Dividir en cursor',
              shortcut: shortcutRegistry.getDisplayLabel('waveform.split'),
              onSelect: () => handleSplitAtTime(contextMenu.timeSec),
            },
            {
              id: 'trim',
              label: 'Recortar a selección',
              shortcut: shortcutRegistry.getDisplayLabel('waveform.trim'),
              disabled: !selectionSec,
              onSelect: handleTrimSelection,
            },
            {
              id: 'del_sel',
              label: 'Eliminar selección',
              shortcut: shortcutRegistry.getDisplayLabel('waveform.delete_selection'),
              disabled: !selectionSec,
              danger: Boolean(selectionSec),
              onSelect: handleDeleteSelection,
            },
            ...(contextMenu.hitRegionId
              ? [
                  { id: 'sep2', separator: true } as StudioContextMenuItem,
                  {
                    id: 'fade_in',
                    label: 'Entrada suave hasta el cursor',
                    onSelect: () => {
                      const reg = placedRegions.find(
                        (p) => p.region.id === contextMenu.hitRegionId,
                      );
                      if (!reg) return;
                      onCommitEdit(
                        setRegionFades(editDocument, reg.region.id, {
                          fadeInSec: clamp(
                            contextMenu.timeSec - reg.timelineStartSec,
                            0,
                            reg.durationSec,
                          ),
                        }),
                        'Entrada suave hasta el cursor',
                      );
                    },
                  } as StudioContextMenuItem,
                  {
                    id: 'fade_out',
                    label: 'Salida suave desde el cursor',
                    onSelect: () => {
                      const reg = placedRegions.find(
                        (p) => p.region.id === contextMenu.hitRegionId,
                      );
                      if (!reg) return;
                      onCommitEdit(
                        setRegionFades(editDocument, reg.region.id, {
                          fadeOutSec: clamp(
                            reg.timelineEndSec - contextMenu.timeSec,
                            0,
                            reg.durationSec,
                          ),
                        }),
                        'Salida suave desde el cursor',
                      );
                    },
                  } as StudioContextMenuItem,
                  {
                    id: 'clear_fades',
                    label: 'Quitar suavizados',
                    onSelect: () =>
                      onCommitEdit(
                        setRegionFades(editDocument, contextMenu.hitRegionId!, {
                          fadeInSec: 0,
                          fadeOutSec: 0,
                        }),
                        'Quitar suavizados',
                      ),
                  } as StudioContextMenuItem,
                ]
              : []),
            { id: 'sep3', separator: true },
            ...(contextMenu.hitMarker
              ? [
                  {
                    id: 'rename_mk',
                    label: `Renombrar marcador «${contextMenu.hitMarker.label}»`,
                    onSelect: () => {
                      setRenamingMarkerId(contextMenu.hitMarker!.id);
                      setRenameDraft(contextMenu.hitMarker!.label);
                    },
                  } as StudioContextMenuItem,
                  {
                    id: 'del_mk',
                    label: 'Eliminar marcador',
                    danger: true,
                    onSelect: () =>
                      onCommitEdit(
                        removeMarker(editDocument, contextMenu.hitMarker!.id),
                        'Eliminar marcador',
                      ),
                  } as StudioContextMenuItem,
                ]
              : [
                  {
                    id: 'add_mk',
                    label: 'Añadir marcador aquí',
                    shortcut: shortcutRegistry.getDisplayLabel('waveform.add_marker'),
                    onSelect: () => handleAddMarkerAtTime(contextMenu.timeSec),
                  } as StudioContextMenuItem,
                ]),
            {
              id: 'silences',
              label: 'Eliminar silencios…',
              onSelect: () => setOpenPopover('silences'),
            },
            { id: 'sep4', separator: true },
            ...(selectionSec
              ? [
                  {
                    id: 'zoom_sel',
                    label: 'Zoom a selección',
                    shortcut: shortcutRegistry.getDisplayLabel('waveform.zoom_selection'),
                    onSelect: handleZoomToSelection,
                  } as StudioContextMenuItem,
                ]
              : []),
            {
              id: 'fit',
              label: 'Ajustar a vista',
              shortcut: shortcutRegistry.getDisplayLabel('waveform.fit_view'),
              onSelect: handleFitFullView,
            },
            ...(docEdited
              ? [
                  { id: 'sep5', separator: true } as StudioContextMenuItem,
                  {
                    id: 'reset_orig',
                    label: 'Restablecer audio original',
                    onSelect: onResetEdit,
                  } as StudioContextMenuItem,
                ]
              : []),
          ];
          return (
            <StudioContextMenu
              open
              x={contextMenu.x}
              y={contextMenu.y}
              items={items}
              ariaLabel="Opciones del editor de forma de onda"
              onClose={() => setContextMenu(null)}
            />
          );
        })()}
    </div>
  );
});
WaveformEditor.displayName = 'WaveformEditor';
