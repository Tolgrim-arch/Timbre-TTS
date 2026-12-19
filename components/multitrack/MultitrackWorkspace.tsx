import {
  Activity,
  Pause,
  Play,
  Settings,
  Volume2,
  VolumeX,
  X,
  Zap,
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
  EffectChainConfig,
  FadeCurveType,
  MultitrackClip,
  MultitrackMarker,
  MultitrackMixdownMasteringOptions,
  MultitrackMixdownResult,
  MultitrackProject,
  MultitrackTrack,
  TRACK_TYPE_META,
  TrackType,
  addAutomationPoint,
  addClipFromAsset,
  addMultitrackMarker,
  analyzeVoiceActivityAndDucking,
  clearAutomation,
  cloneEffectChainConfig,
  cloneMultitrackProject,
  computeTrackCrossfades,
  countActiveEffectModules,
  createTrack,
  duplicateClip,
  getAudioCore,
  getClipDurationSec,
  getClipEndSec,
  getProjectContentEndSec,
  getProjectDurationSec,
  isTrackAudible,
  moveAutomationPoint,
  moveClip,
  moveMultitrackMarker,
  removeAutomationPoint,
  removeClip,
  removeMultitrackMarker,
  removeTrack,
  renameMultitrackMarker,
  replaceClipAudio,
  resolveTrackColorSwatch,
  snapTime,
  splitClipAtTime,
  trimClipLeft,
  trimClipRight,
  updateClip,
  updateDuckingConfig,
  updateTrack,
} from '../../audio/core';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { isTextEditingTarget, shortcutRegistry } from '../../shortcuts/shortcutRegistry';
import { clamp, gameAudio } from '../../utils/helper';
import {
  StudioContextMenu,
  StudioContextMenuItem,
  StudioMoreMenu,
} from '../ui';
import { MultitrackClipWaveform } from './MultitrackClipWaveform';

export interface ScriptBlockImportItem {
  blockId: string;
  title: string;
  assetId: string;
  origin: 'imported' | 'generated';
  pauseBeforeMs: number;
  pauseAfterMs: number;
  isCharacter?: boolean;
}

export interface MultitrackWorkspaceHandle {
  addTrack: (type: TrackType) => void;
  triggerImportAudio: () => void;
  importScriptBlocks: () => void;
  splitSelectedClip: (clipId?: string) => void;
  duplicateSelectedClip: (clipId?: string) => void;
  deleteSelectedClip: (clipId?: string) => void;
  replaceClipFile: (clipId: string) => void;
  replaceClipAsset: (clipId: string, assetId: string) => void;
  addMarker: () => void;
  toggleSnap: () => void;
  setGridStep: (stepSec: number) => void;
  toggleDuckingPopover: () => void;
  fitZoom: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  muteAllTracks: () => void;
  clearMuteSolo: () => void;
  exportMixdown: () => Promise<void>;
  jumpMarker: (direction: 'prev' | 'next') => void;
  resetPlayheadVisual: (sec: number) => void;
}

export interface MultitrackWorkspaceProps {
  project: MultitrackProject;
  /** When hosted inside `Editar audio`, hides duplicate inner toolbar & bottom inspector strip. */
  embedded?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  isPlaying: boolean;
  loopEnabled: boolean;
  masterVolume: number;
  masterMuted: boolean;
  masteringOptions?: MultitrackMixdownMasteringOptions;
  scriptImportableBlocks: ScriptBlockImportItem[];
  shortcutsDisabled?: boolean;
  onSelectionChange?: (sel: { trackId: string; clipId: string | null }) => void;
  onSnapStateChange?: (snapEnabled: boolean, gridStepSec: number) => void;
  onChangeProject: (
    next: MultitrackProject,
    undoLabel?: string,
    liveOnly?: boolean,
  ) => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePlay: (fromSec?: number) => void;
  onStop: () => void;
  onSeek: (timeSec: number) => void;
  onToggleLoop: () => void;
  onEditClipEffects: (clipId: string) => void;
  onEditTrackEffects: (trackId: string) => void;
  onOpenClipInWaveform: (clip: MultitrackClip) => void;
  onOpenMixer?: () => void;
  onMixdownCompleted?: (result: MultitrackMixdownResult) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

type ClipDragState =
  | {
      mode: 'move';
      clipId: string;
      originTrackId: string;
      originStartSec: number;
      startClientX: number;
      startClientY: number;
      baseProject: MultitrackProject;
    }
  | {
      mode: 'trim-left';
      clipId: string;
      originStartSec: number;
      assetDurationSec: number;
      startClientX: number;
      baseProject: MultitrackProject;
    }
  | {
      mode: 'trim-right';
      clipId: string;
      originEndSec: number;
      assetDurationSec: number;
      startClientX: number;
      baseProject: MultitrackProject;
    }
  | {
      mode: 'fade-in' | 'fade-out';
      clipId: string;
      originFadeSec: number;
      clipDurationSec: number;
      startClientX: number;
      baseProject: MultitrackProject;
    }
  | {
      mode: 'marker';
      markerId: string;
      originTimeSec: number;
      startClientX: number;
      baseProject: MultitrackProject;
    }
  | {
      mode: 'auto-point';
      trackId: string;
      pointId: string;
      laneRectTop: number;
      laneHeight: number;
      baseProject: MultitrackProject;
    };

const numEs = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
const intEs = new Intl.NumberFormat('es', { maximumFractionDigits: 0 });

const RULER_HEIGHT_PX = 28;
const AUTO_DB_MIN = -24;
const AUTO_DB_MAX = 12;

function formatTimecodeMs(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function formatRulerTick(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  if (Math.abs(rem - Math.round(rem)) < 0.01) {
    return `${String(mins).padStart(2, '0')}:${String(Math.round(rem)).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

function dbToAutoY(db: number, heightPx: number): number {
  const norm = clamp(
    (db - AUTO_DB_MIN) / (AUTO_DB_MAX - AUTO_DB_MIN),
    0,
    1,
  );
  const pad = 8;
  return pad + (1 - norm) * Math.max(10, heightPx - pad * 2);
}

function autoYToDb(yPx: number, heightPx: number): number {
  const pad = 8;
  const usable = Math.max(10, heightPx - pad * 2);
  const norm = clamp(1 - (yPx - pad) / usable, 0, 1);
  return Math.round((AUTO_DB_MIN + norm * (AUTO_DB_MAX - AUTO_DB_MIN)) * 2) / 2;
}

function pickRulerStepSec(pxPerSec: number): {
  majorSec: number;
  minorDiv: number;
} {
  if (pxPerSec >= 240) return { majorSec: 0.5, minorDiv: 5 };
  if (pxPerSec >= 110) return { majorSec: 1, minorDiv: 4 };
  if (pxPerSec >= 55) return { majorSec: 2, minorDiv: 4 };
  if (pxPerSec >= 26) return { majorSec: 5, minorDiv: 5 };
  return { majorSec: 10, minorDiv: 5 };
}

export const MultitrackWorkspace = forwardRef<MultitrackWorkspaceHandle, MultitrackWorkspaceProps>(({
  project,
  embedded = false,
  canUndo,
  canRedo,
  isPlaying,
  loopEnabled,
  masterVolume,
  masterMuted,
  masteringOptions,
  scriptImportableBlocks,
  shortcutsDisabled = false,
  onSelectionChange,
  onSnapStateChange,
  onChangeProject,
  onUndo,
  onRedo,
  onTogglePlay,
  onStop,
  onSeek,
  onToggleLoop,
  onEditClipEffects,
  onEditTrackEffects,
  onOpenClipInWaveform,
  onOpenMixer,
  onMixdownCompleted,
  onNotify,
}, ref) => {
  const { t, tr } = useI18n();
  const audioCore = getAudioCore();

  const [selectedTrackId, setSelectedTrackId] = useState<string>(
    () => project.tracks[0]?.id ?? '',
  );
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [bulkGainDraft, setBulkGainDraft] = useState('0');
  const [copiedFxChain, setCopiedFxChain] = useState<EffectChainConfig | null>(
    null,
  );
  const [pxPerSec, setPxPerSec] = useState<number>(84);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [gridStepSec, setGridStepSec] = useState<number>(0.25);
  const [snapGuideSec, setSnapGuideSec] = useState<number | null>(null);
  const [showDuckingPopover, setShowDuckingPopover] = useState<boolean>(false);
  const [isExportingMix, setIsExportingMix] = useState<boolean>(false);
  const [lastMixResult, setLastMixResult] =
    useState<MultitrackMixdownResult | null>(null);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);
  const [editingTrackNameId, setEditingTrackNameId] = useState<string | null>(
    null,
  );
  const [trackNameDraft, setTrackNameDraft] = useState<string>('');
  const [contextMenu, setContextMenu] = useState<
    | { kind: 'clip'; clipId: string; x: number; y: number }
    | { kind: 'track'; trackId: string; x: number; y: number }
    | { kind: 'marker'; markerId: string; x: number; y: number }
    | null
  >(null);
  const [renamingMarkerId, setRenamingMarkerId] = useState<string | null>(null);
  const [markerNameDraft, setMarkerNameDraft] = useState<string>('');

  // High-frequency 60 FPS playhead DOM refs (zero React re-renders during playback!)
  const playheadSecRef = useRef<number>(0);
  const playheadLineRef = useRef<HTMLDivElement>(null);
  const playheadHeadRef = useRef<HTMLDivElement>(null);
  const timecodeRef = useRef<HTMLSpanElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const headersScrollRef = useRef<HTMLDivElement>(null);
  const lanesRootRef = useRef<HTMLDivElement>(null);
  const importTrackAudioInputRef = useRef<HTMLInputElement>(null);
  const replaceClipAudioInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetClipIdRef = useRef<string | null>(null);
  const activeDragRef = useRef<ClipDragState | null>(null);
  const latestProjectRef = useRef(project);
  latestProjectRef.current = project;

  // Keep selectedTrackId valid if tracks change
  useEffect(() => {
    if (
      project.tracks.length > 0 &&
      !project.tracks.some((t) => t.id === selectedTrackId)
    ) {
      setSelectedTrackId(project.tracks[0].id);
    }
    if (selectedClipId && !project.clips.some((c) => c.id === selectedClipId)) {
      setSelectedClipId(null);
    }
  }, [project.tracks, project.clips, selectedTrackId, selectedClipId]);

  // Notify host (e.g. `Editar audio` contextual Inspector) of selection & snap changes
  useEffect(() => {
    onSelectionChange?.({ trackId: selectedTrackId, clipId: selectedClipId });
  }, [selectedTrackId, selectedClipId, onSelectionChange]);

  useEffect(() => {
    onSnapStateChange?.(snapEnabled, gridStepSec);
  }, [snapEnabled, gridStepSec, onSnapStateChange]);

  const selectedClip = useMemo(
    () => project.clips.find((c) => c.id === selectedClipId) ?? null,
    [project.clips, selectedClipId],
  );
  const selectedTrack = useMemo(
    () =>
      project.tracks.find(
        (t) => t.id === (selectedClip?.trackId ?? selectedTrackId),
      ) ??
      project.tracks[0] ??
      null,
    [project.tracks, selectedClip, selectedTrackId],
  );

  // Real PCM Voice Activity Detection & Music Ducking analysis
  const vadAnalysis = useMemo(
    () => analyzeVoiceActivityAndDucking(project, audioCore.buffers),
    [project, audioCore.buffers],
  );

  // Crossfade windows per track
  const crossfadesByTrack = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeTrackCrossfades>>();
    for (const track of project.tracks) {
      map.set(track.id, computeTrackCrossfades(project.clips, track.id));
    }
    return map;
  }, [project.tracks, project.clips]);

  // Timeline visual duration & width
  const timelineDurationSec = useMemo(
    () => Math.max(16, getProjectDurationSec(project, 14) + 4),
    [project],
  );
  const timelineWidthPx = useMemo(
    () => Math.max(760, Math.ceil(timelineDurationSec * pxPerSec)),
    [timelineDurationSec, pxPerSec],
  );

  const availableAssets = useMemo(
    () => audioCore.buffers.listAssets().filter((a) => !a.isDisposed()),
    [audioCore.buffers, project.version],
  );

  const updatePlayheadVisual = useCallback(
    (sec: number) => {
      const safe = Math.max(0, sec);
      playheadSecRef.current = safe;
      const xPx = safe * pxPerSec;
      if (playheadLineRef.current) {
        playheadLineRef.current.style.transform = `translate3d(${xPx.toFixed(2)}px, 0, 0)`;
      }
      if (playheadHeadRef.current) {
        playheadHeadRef.current.style.transform = `translate3d(${xPx.toFixed(2)}px, 0, 0)`;
      }
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecodeMs(safe);
      }
    },
    [pxPerSec],
  );

  // 60 FPS smooth playhead loop synced directly to MultitrackEngine / AudioContext.currentTime
  useEffect(() => {
    updatePlayheadVisual(audioCore.multitrack.getCurrentTimeSec());
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      updatePlayheadVisual(audioCore.multitrack.getCurrentTimeSec());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioCore.multitrack, updatePlayheadVisual]);

  const computeSnapForTime = useCallback(
    (rawSec: number, excludeClipId?: string) => {
      if (!snapEnabled) {
        return { snappedSec: Math.max(0, rawSec), snapGuideSec: null };
      }
      const clipEdgesSec: number[] = [];
      for (const c of latestProjectRef.current.clips) {
        if (c.id === excludeClipId) continue;
        clipEdgesSec.push(c.startTimeSec, getClipEndSec(c));
      }
      const thresholdSec = Math.max(0.03, 10 / Math.max(20, pxPerSec));
      return snapTime(
        rawSec,
        {
          gridStepSec,
          playheadSec: playheadSecRef.current,
          markers: latestProjectRef.current.markers,
          clipEdgesSec,
        },
        thresholdSec,
      );
    },
    [snapEnabled, gridStepSec, pxPerSec],
  );

  // --- TRACK & CLIP ACTIONS ---
  const handleAddTrack = useCallback(
    (type: TrackType) => {
      const { project: next, track } = createTrack(project, type);
      onChangeProject(next, `Añadir pista ${TRACK_TYPE_META[type].label}`);
      setSelectedTrackId(track.id);
      setSelectedClipId(null);
      gameAudio.playCrispClick();
    },
    [project, onChangeProject],
  );

  const handleDeleteTrack = useCallback(
    (trackId: string) => {
      if (project.tracks.length <= 1) {
        onNotify('La línea temporal requiere al menos una pista.', 'warn');
        return;
      }
      const trk = project.tracks.find((t) => t.id === trackId);
      const next = removeTrack(project, trackId);
      onChangeProject(next, `Eliminar pista ${trk?.name ?? ''}`);
      gameAudio.playCrispClick();
    },
    [project, onChangeProject, onNotify],
  );

  const handleImportFilesToTrack = useCallback(
    async (files: FileList | File[], targetTrackId: string, dropStartSec?: number) => {
      const fileArr = Array.from(files);
      if (fileArr.length === 0) return;

      let working = latestProjectRef.current;
      let cursorSec =
        typeof dropStartSec === 'number'
          ? Math.max(0, dropStartSec)
          : Math.max(0, playheadSecRef.current);
      let importedCount = 0;
      let lastClipId: string | null = null;

      for (const file of fileArr) {
        try {
          const asset = await audioCore.buffers.importFromFile(file);
          const { project: updated, clip } = addClipFromAsset(
            working,
            targetTrackId,
            asset,
            cursorSec,
            { sourceOrigin: 'imported' },
          );
          working = updated;
          lastClipId = clip.id;
          cursorSec = getClipEndSec(clip) + 0.15;
          importedCount += 1;
        } catch (err) {
          onNotify(
            err instanceof Error
              ? err.message
              : `No se pudo decodificar «${file.name}».`,
            'err',
          );
        }
      }

      if (importedCount > 0) {
        onChangeProject(
          working,
          importedCount === 1
            ? 'Importar clip a pista'
            : `Importar ${importedCount} clips a pista`,
        );
        setSelectedTrackId(targetTrackId);
        if (lastClipId) setSelectedClipId(lastClipId);
        gameAudio.playConfirmSelect();
        onNotify(
          `${importedCount} archivo(s) de audio añadidos a la pista sin modificar los originales.`,
          'ok',
        );
      }
    },
    [audioCore.buffers, onChangeProject, onNotify],
  );

  const handleImportScriptBlocks = useCallback(() => {
    if (scriptImportableBlocks.length === 0) {
      gameAudio.playErrorBuzz();
      onNotify(
        'Aún no hay bloques del guion con audio guardado. Genera una voz en el Guion o importa archivos WAV, MP3 u OGG directamente en las pistas.',
        'warn',
      );
      return;
    }

    let working = project;
    let voiceTrack = working.tracks.find((t) => t.type === 'voice');
    if (!voiceTrack) {
      const created = createTrack(working, 'voice', 'Voz / Narración');
      working = created.project;
      voiceTrack = created.track;
    }
    let charTrack = working.tracks.find((t) => t.type === 'character');
    if (!charTrack) {
      const created = createTrack(working, 'character', 'Personaje');
      working = created.project;
      charTrack = created.track;
    }

    let cursorSec = 0;
    let added = 0;
    let lastClipId: string | null = null;

    for (let i = 0; i < scriptImportableBlocks.length; i++) {
      const blk = scriptImportableBlocks[i];
      const asset = audioCore.buffers.getAsset(blk.assetId);
      if (!asset || asset.isDisposed() || asset.length === 0) continue;

      cursorSec += Math.max(0, blk.pauseBeforeMs / 1000);
      const targetTrack = blk.isCharacter ? charTrack : voiceTrack;
      const res = addClipFromAsset(working, targetTrack.id, asset, cursorSec, {
        name: blk.title,
        sourceOrigin: blk.origin,
        scriptBlockId: blk.blockId,
      });
      working = res.project;
      lastClipId = res.clip.id;
      cursorSec = getClipEndSec(res.clip) + Math.max(0, blk.pauseAfterMs / 1000);
      added += 1;
    }

    if (added > 0) {
      onChangeProject(working, `Importar ${added} bloques del guion`);
      if (lastClipId) setSelectedClipId(lastClipId);
      gameAudio.playConfirmSelect();
      onNotify(
        `${added} bloque(s) del guion importados a pistas de Voz/Personaje.`,
        'ok',
      );
    }
  }, [scriptImportableBlocks, project, audioCore.buffers, onChangeProject, onNotify]);

  const handleSplitSelectedClip = useCallback(
    (explicitClipId?: string) => {
      const targetId = explicitClipId ?? selectedClipId;
      if (!targetId) {
        onNotify('Selecciona un clip para dividir en el cursor.', 'warn');
        return;
      }
      const { project: next, rightClip } = splitClipAtTime(
        project,
        targetId,
        playheadSecRef.current,
      );
      if (!rightClip) {
        onNotify(
          'Sitúa el cabezal de reproducción dentro del clip para dividirlo.',
          'warn',
        );
        return;
      }
      onChangeProject(next, 'Dividir clip multipista');
      setSelectedClipId(rightClip.id);
      gameAudio.playCrispClick();
    },
    [selectedClipId, project, onChangeProject, onNotify],
  );

  const handleDuplicateSelectedClip = useCallback(
    (explicitClipId?: string) => {
      const targetId = explicitClipId ?? selectedClipId;
      if (!targetId) return;
      const { project: next, duplicatedClip } = duplicateClip(project, targetId);
      if (!duplicatedClip) return;
      onChangeProject(next, 'Duplicar clip');
      setSelectedClipId(duplicatedClip.id);
      gameAudio.playCrispClick();
    },
    [selectedClipId, project, onChangeProject],
  );

  const handleDeleteSelectedClip = useCallback(
    (explicitClipId?: string) => {
      const targetId = explicitClipId ?? selectedClipId;
      if (!targetId) return;
      const next = removeClip(project, targetId);
      onChangeProject(next, 'Eliminar clip');
      if (selectedClipId === targetId) setSelectedClipId(null);
      gameAudio.playCrispClick();
    },
    [selectedClipId, project, onChangeProject],
  );

  const handleReplaceClipFromFile = useCallback(
    async (clipId: string, file: File) => {
      try {
        const newAsset = await audioCore.buffers.importFromFile(file);
        const next = replaceClipAudio(latestProjectRef.current, clipId, newAsset);
        onChangeProject(next, 'Sustituir audio de clip');
        gameAudio.playConfirmSelect();
        onNotify(
          `Audio sustituido por «${file.name}» conservando posición y cadena de efectos.`,
          'ok',
        );
      } catch (err) {
        gameAudio.playErrorBuzz();
        onNotify(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el archivo de sustitución.',
          'err',
        );
      }
    },
    [audioCore.buffers, onChangeProject, onNotify],
  );

  const handleReplaceClipFromExistingAsset = useCallback(
    (clipId: string, assetId: string) => {
      const asset = audioCore.buffers.getAsset(assetId);
      if (!asset || asset.isDisposed()) return;
      const next = replaceClipAudio(project, clipId, asset);
      onChangeProject(next, 'Sustituir audio de clip');
      gameAudio.playConfirmSelect();
      onNotify(
        `Audio sustituido por «${asset.name}» conservando posición y efectos.`,
        'ok',
      );
    },
    [audioCore.buffers, project, onChangeProject, onNotify],
  );

  const handleAddMarkerAtPlayhead = useCallback(() => {
    const { project: next, marker } = addMultitrackMarker(
      project,
      playheadSecRef.current,
    );
    onChangeProject(next, `Añadir marcador ${marker.label}`);
    gameAudio.playCrispClick();
  }, [project, onChangeProject]);

  const handleFitZoom = useCallback(() => {
    const scrollEl = scrollContainerRef.current;
    const contentEnd = Math.max(8, getProjectContentEndSec(project) + 1.5);
    const availW = scrollEl ? Math.max(320, scrollEl.clientWidth - 24) : 900;
    setPxPerSec(clamp(availW / contentEnd, 22, 260));
    gameAudio.playCrispClick();
  }, [project]);

  const handleExportMixdown = useCallback(async () => {
    if (isExportingMix) return;
    setIsExportingMix(true);
    try {
      const result = await audioCore.multitrack.renderMultitrackMixdown(
        project,
        {
          mastering: masteringOptions,
          triggerDownload: true,
        },
      );
      setLastMixResult(result);
      onMixdownCompleted?.(result);
      gameAudio.playConfirmSelect();
      onNotify(
        `Mezcla multipista verificada (${result.clipCount} clips · ${(result.wavBytes / 1024).toFixed(1)} KB · ${numEs.format(result.durationSec)} s · ${result.channels === 2 ? 'Estéreo' : 'Mono'}).`,
        'ok',
      );
    } catch (err) {
      gameAudio.playErrorBuzz();
      onNotify(
        err instanceof Error
          ? err.message
          : 'No se pudo exportar la mezcla multipista.',
        'err',
      );
    } finally {
      setIsExportingMix(false);
    }
  }, [
    isExportingMix,
    audioCore.multitrack,
    project,
    masteringOptions,
    onMixdownCompleted,
    onNotify,
  ]);

  const handleJumpMarker = useCallback(
    (direction: 'prev' | 'next') => {
      const cur = playheadSecRef.current;
      const times = project.markers
        .map((m) => m.timeSec)
        .sort((a, b) => a - b);
      if (direction === 'prev') {
        const prev = [...times].reverse().find((t) => t < cur - 0.08);
        const target = prev !== undefined ? prev : 0;
        updatePlayheadVisual(target);
        onSeek(target);
      } else {
        const next = times.find((t) => t > cur + 0.08);
        const target =
          next !== undefined ? next : getProjectContentEndSec(project);
        updatePlayheadVisual(target);
        onSeek(target);
      }
    },
    [project, updatePlayheadVisual, onSeek],
  );

  useImperativeHandle(
    ref,
    () => ({
      addTrack: handleAddTrack,
      triggerImportAudio: () => importTrackAudioInputRef.current?.click(),
      importScriptBlocks: handleImportScriptBlocks,
      splitSelectedClip: handleSplitSelectedClip,
      duplicateSelectedClip: handleDuplicateSelectedClip,
      deleteSelectedClip: handleDeleteSelectedClip,
      replaceClipFile: (clipId: string) => {
        replaceTargetClipIdRef.current = clipId;
        replaceClipAudioInputRef.current?.click();
      },
      replaceClipAsset: handleReplaceClipFromExistingAsset,
      addMarker: handleAddMarkerAtPlayhead,
      toggleSnap: () => setSnapEnabled((v) => !v),
      setGridStep: (stepSec: number) => {
        setGridStepSec(stepSec);
        setSnapEnabled(true);
      },
      toggleDuckingPopover: () => setShowDuckingPopover((v) => !v),
      fitZoom: handleFitZoom,
      zoomIn: () => setPxPerSec((z) => clamp(z * 1.25, 20, 340)),
      zoomOut: () => setPxPerSec((z) => clamp(z / 1.25, 20, 340)),
      muteAllTracks: () =>
        onChangeProject(
          {
            ...project,
            tracks: project.tracks.map((t) => ({ ...t, muted: true })),
            version: project.version + 1,
          },
          'Silenciar todas las pistas',
        ),
      clearMuteSolo: () =>
        onChangeProject(
          {
            ...project,
            tracks: project.tracks.map((t) => ({
              ...t,
              muted: false,
              solo: false,
            })),
            version: project.version + 1,
          },
          'Quitar silencio y solo',
        ),
      exportMixdown: handleExportMixdown,
      jumpMarker: handleJumpMarker,
      resetPlayheadVisual: updatePlayheadVisual,
    }),
    [
      handleAddTrack,
      handleImportScriptBlocks,
      handleSplitSelectedClip,
      handleDuplicateSelectedClip,
      handleDeleteSelectedClip,
      handleReplaceClipFromExistingAsset,
      handleAddMarkerAtPlayhead,
      handleFitZoom,
      onChangeProject,
      project,
      handleExportMixdown,
      handleJumpMarker,
      updatePlayheadVisual,
    ],
  );

  // --- CONFIGURABLE KEYBOARD SHORTCUTS (via unified shortcutRegistry) ---
  useEffect(() => {
    if (shortcutsDisabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextEditingTarget(e.target)) return;

      if (
        shortcutRegistry.matches(e, 'general.redo') ||
        shortcutRegistry.matches(e, 'general.redo_alt')
      ) {
        e.preventDefault();
        onRedo();
        return;
      }
      if (shortcutRegistry.matches(e, 'general.undo')) {
        e.preventDefault();
        onUndo();
        return;
      }
      if (e.repeat) return;

      if (shortcutRegistry.matches(e, 'waveform.split')) {
        e.preventDefault();
        handleSplitSelectedClip();
      } else if (shortcutRegistry.matches(e, 'multitrack.duplicate_clip')) {
        e.preventDefault();
        handleDuplicateSelectedClip();
      } else if (shortcutRegistry.matches(e, 'waveform.add_marker')) {
        e.preventDefault();
        handleAddMarkerAtPlayhead();
      } else if (shortcutRegistry.matches(e, 'multitrack.toggle_snap')) {
        e.preventDefault();
        setSnapEnabled((v) => !v);
      } else if (shortcutRegistry.matches(e, 'multitrack.fit_zoom')) {
        e.preventDefault();
        handleFitZoom();
      } else if (
        (shortcutRegistry.matches(e, 'waveform.delete_selection') ||
          e.key === 'Backspace') &&
        (selectedClipId || selectedClipIds.size > 0)
      ) {
        e.preventDefault();
        if (selectedClipIds.size > 1) {
          let working = latestProjectRef.current;
          for (const cid of selectedClipIds) {
            working = removeClip(working, cid);
          }
          onChangeProject(working, `Eliminar ${selectedClipIds.size} clips`);
          setSelectedClipIds(new Set());
          setSelectedClipId(null);
        } else {
          handleDeleteSelectedClip();
        }
      } else if (shortcutRegistry.matches(e, 'waveform.zoom_in')) {
        e.preventDefault();
        setPxPerSec((z) => clamp(z * 1.22, 20, 340));
      } else if (shortcutRegistry.matches(e, 'waveform.zoom_out')) {
        e.preventDefault();
        setPxPerSec((z) => clamp(z / 1.22, 20, 340));
      } else if (shortcutRegistry.matches(e, 'transport.play_pause')) {
        e.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutsDisabled,
    selectedClipId,
    selectedClipIds,
    handleSplitSelectedClip,
    handleDuplicateSelectedClip,
    handleAddMarkerAtPlayhead,
    handleDeleteSelectedClip,
    handleFitZoom,
    onChangeProject,
    onUndo,
    onRedo,
    onTogglePlay,
  ]);

  // --- GLOBAL POINTER DRAG LOOP FOR CLIPS, TRIMS, FADES, MARKERS & AUTOMATION ---
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = activeDragRef.current;
      if (!drag) return;

      const curProject = latestProjectRef.current;

      if (drag.mode === 'move') {
        const dxSec = (e.clientX - drag.startClientX) / pxPerSec;
        const rawStart = Math.max(
          0,
          drag.originStartSec + (e.shiftKey ? dxSec * 0.25 : dxSec),
        );
        const { snappedSec, snapGuideSec: guide } = e.shiftKey
          ? { snappedSec: rawStart, snapGuideSec: null }
          : computeSnapForTime(rawStart, drag.clipId);
        setSnapGuideSec(guide);

        // Determine target track under pointer Y
        let targetTrackId = drag.originTrackId;
        if (lanesRootRef.current) {
          const lanesRect = lanesRootRef.current.getBoundingClientRect();
          const relY = e.clientY - lanesRect.top;
          let accY = 0;
          for (const trk of curProject.tracks) {
            const h = trk.collapsed ? 40 : trk.heightPx;
            if (relY >= accY && relY < accY + h) {
              targetTrackId = trk.id;
              break;
            }
            accY += h;
          }
        }

        const next = moveClip(
          drag.baseProject,
          drag.clipId,
          targetTrackId,
          snappedSec,
        );
        onChangeProject(next, undefined, true);
      } else if (drag.mode === 'trim-left') {
        const dxSec = (e.clientX - drag.startClientX) / pxPerSec;
        const rawStart = Math.max(
          0,
          drag.originStartSec + (e.shiftKey ? dxSec * 0.25 : dxSec),
        );
        const { snappedSec, snapGuideSec: guide } = e.shiftKey
          ? { snappedSec: rawStart, snapGuideSec: null }
          : computeSnapForTime(rawStart, drag.clipId);
        setSnapGuideSec(guide);
        const next = trimClipLeft(
          drag.baseProject,
          drag.clipId,
          snappedSec,
          drag.assetDurationSec,
        );
        onChangeProject(next, undefined, true);
      } else if (drag.mode === 'trim-right') {
        const dxSec = (e.clientX - drag.startClientX) / pxPerSec;
        const rawEnd = Math.max(
          0.05,
          drag.originEndSec + (e.shiftKey ? dxSec * 0.25 : dxSec),
        );
        const { snappedSec, snapGuideSec: guide } = e.shiftKey
          ? { snappedSec: rawEnd, snapGuideSec: null }
          : computeSnapForTime(rawEnd, drag.clipId);
        setSnapGuideSec(guide);
        const next = trimClipRight(
          drag.baseProject,
          drag.clipId,
          snappedSec,
          drag.assetDurationSec,
        );
        onChangeProject(next, undefined, true);
      } else if (drag.mode === 'fade-in') {
        const dxSec = (e.clientX - drag.startClientX) / pxPerSec;
        const nextFade = clamp(
          drag.originFadeSec + (e.shiftKey ? dxSec * 0.15 : dxSec),
          0,
          drag.clipDurationSec * 0.9,
        );
        const next = updateClip(drag.baseProject, drag.clipId, {
          fadeInSec: nextFade,
        });
        onChangeProject(next, undefined, true);
      } else if (drag.mode === 'fade-out') {
        const dxSec = (drag.startClientX - e.clientX) / pxPerSec;
        const nextFade = clamp(
          drag.originFadeSec + (e.shiftKey ? dxSec * 0.15 : dxSec),
          0,
          drag.clipDurationSec * 0.9,
        );
        const next = updateClip(drag.baseProject, drag.clipId, {
          fadeOutSec: nextFade,
        });
        onChangeProject(next, undefined, true);
      } else if (drag.mode === 'marker') {
        const dxSec = (e.clientX - drag.startClientX) / pxPerSec;
        const rawTime = Math.max(
          0,
          drag.originTimeSec + (e.shiftKey ? dxSec * 0.25 : dxSec),
        );
        const { snappedSec, snapGuideSec: guide } = e.shiftKey
          ? { snappedSec: rawTime, snapGuideSec: null }
          : computeSnapForTime(rawTime);
        setSnapGuideSec(guide);
        const next = moveMultitrackMarker(
          drag.baseProject,
          drag.markerId,
          snappedSec,
        );
        onChangeProject(next, undefined, true);
      } else if (drag.mode === 'auto-point') {
        const scrollEl = scrollContainerRef.current;
        if (!scrollEl) return;
        const rect = scrollEl.getBoundingClientRect();
        const xInTimeline = e.clientX - rect.left + scrollEl.scrollLeft;
        const rawTime = Math.max(0, xInTimeline / pxPerSec);
        const { snappedSec } = computeSnapForTime(rawTime);
        const relY = e.clientY - drag.laneRectTop;
        const db = autoYToDb(relY, drag.laneHeight);
        const next = moveAutomationPoint(
          drag.baseProject,
          drag.trackId,
          drag.pointId,
          snappedSec,
          db,
        );
        onChangeProject(next, undefined, true);
      }
    };

    const onPointerUp = () => {
      const drag = activeDragRef.current;
      if (!drag) return;
      activeDragRef.current = null;
      setSnapGuideSec(null);
      // Commit final state cleanly into Undo history
      const labelMap: Record<ClipDragState['mode'], string> = {
        move: 'Mover clip',
        'trim-left': 'Recortar inicio de clip',
        'trim-right': 'Recortar final de clip',
        'fade-in': 'Ajustar entrada suave',
        'fade-out': 'Ajustar salida suave',
        marker: 'Mover marcador',
        'auto-point': 'Editar automatización de volumen',
      };
      onChangeProject(latestProjectRef.current, labelMap[drag.mode], false);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [pxPerSec, computeSnapForTime, onChangeProject]);

  // Adaptive ruler ticks
  const rulerTicks = useMemo(() => {
    const { majorSec, minorDiv } = pickRulerStepSec(pxPerSec);
    const minorStep = majorSec / minorDiv;
    const ticks: Array<{ sec: number; isMajor: boolean }> = [];
    const count = Math.ceil(timelineDurationSec / minorStep);
    for (let i = 0; i <= count; i++) {
      const sec = Number((i * minorStep).toFixed(4));
      ticks.push({ sec, isMajor: i % minorDiv === 0 });
    }
    return ticks;
  }, [pxPerSec, timelineDurationSec]);

  const scrubRulerAtClientX = useCallback(
    (clientX: number) => {
      const scrollEl = scrollContainerRef.current;
      if (!scrollEl) return;
      const rect = scrollEl.getBoundingClientRect();
      const xPx = clientX - rect.left + scrollEl.scrollLeft;
      const rawSec = Math.max(0, xPx / pxPerSec);
      updatePlayheadVisual(rawSec);
      onSeek(rawSec);
    },
    [pxPerSec, updatePlayheadVisual, onSeek],
  );

  // Build SVG path for real VAD ducking envelope overlay on music tracks
  const buildDuckingOverlayPath = useCallback(
    (heightPx: number): string => {
      if (vadAnalysis.envelope.length < 2) return '';
      const pts: string[] = [];
      const topY = 6;
      const usableH = Math.max(12, heightPx - 14);
      const mapGainDbToY = (gainDb: number) => {
        const frac = clamp(-gainDb / 24, 0, 1);
        return topY + frac * usableH;
      };
      for (const pt of vadAnalysis.envelope) {
        pts.push(
          `${(pt.timeSec * pxPerSec).toFixed(1)},${mapGainDbToY(pt.gainDb).toFixed(1)}`,
        );
      }
      const last = vadAnalysis.envelope[vadAnalysis.envelope.length - 1];
      pts.push(`${timelineWidthPx.toFixed(1)},${mapGainDbToY(last.gainDb).toFixed(1)}`);
      return pts.join(' ');
    },
    [vadAnalysis.envelope, pxPerSec, timelineWidthPx],
  );

  const selectedClipAsset = selectedClip
    ? audioCore.buffers.getAsset(selectedClip.assetId)
    : undefined;

  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden select-none relative"
      style={{ backgroundColor: THEME.bgDeep, color: THEME.textPrimary }}
      onClick={() => {
        if (contextMenu) setContextMenu(null);
      }}
    >
      {/* Hidden file inputs for importing track audio and replacing clip audio */}
      <input
        ref={importTrackAudioInputRef}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm,.aac,.opus"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0 && selectedTrack) {
            void handleImportFilesToTrack(e.target.files, selectedTrack.id);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={replaceClipAudioInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm,.aac,.opus"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const clipId = replaceTargetClipIdRef.current ?? selectedClipId;
          if (file && clipId) {
            void handleReplaceClipFromFile(clipId, file);
          }
          replaceTargetClipIdRef.current = null;
          e.target.value = '';
        }}
      />

      {/* ==================================================================== */}
      {/* CALM MULTITRACK TOOLBAR (4–6 frequent actions + `⋯` overflow menu)   */}
      {/* ==================================================================== */}
      {!embedded && (
      <div
        className="px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 border-b"
        style={{
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              onTogglePlay();
              gameAudio.playCrispClick();
            }}
            aria-label={isPlaying ? 'Pausar multipista' : 'Reproducir multipista'}
            className="h-9 px-3 rounded-[6px] text-[13.5px] font-medium flex items-center gap-1.5 hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
            style={{
              backgroundColor: isPlaying
                ? 'var(--vf-accent-soft)'
                : 'var(--vf-bg-elevated)',
              color: isPlaying
                ? 'var(--vf-accent)'
                : 'var(--vf-text-primary)',
            }}
          >
            {isPlaying ? <Pause size={16} /> : <Play size={16} />}
            <span>{isPlaying ? 'Pausa' : 'Reproducir'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onStop();
              updatePlayheadVisual(0);
              gameAudio.playCrispClick();
            }}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
          >
            Detener
          </button>

          <span
            ref={timecodeRef}
            className="px-2 font-mono text-[12.5px]"
            style={{ color: '#C6CDD5', fontVariantNumeric: 'tabular-nums' }}
          >
            00:00.000
          </span>

          <button
            type="button"
            onClick={() => {
              gameAudio.playCrispClick();
              importTrackAudioInputRef.current?.click();
            }}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer whitespace-nowrap"
          >
            + Audio
          </button>

          <StudioMoreMenu
            align="left"
            label="+ Pista"
            ariaLabel="Añadir pista"
            items={(['voice', 'character', 'music', 'sfx'] as TrackType[]).map((t) => ({
              id: `add_${t}`,
              label: `Pista de ${TRACK_TYPE_META[t].label}`,
              onSelect: () => handleAddTrack(t),
            }))}
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowDuckingPopover((v) => !v);
              gameAudio.playCrispClick();
            }}
            title="Reduce automáticamente el volumen de la música mientras se habla"
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center gap-1.5 hover:bg-[#1E2228] cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: project.ducking.enabled ? 'rgba(201, 162, 91, 0.14)' : 'transparent',
              color: project.ducking.enabled ? THEME.warningAmber : '#9BA4AE',
            }}
          >
            <Zap size={12} />
            <span>Reducir música</span>
          </button>

          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Deshacer (Ctrl+Z)"
            className="w-7 h-7 rounded-[4px] text-[13px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-30 cursor-pointer"
          >
            ↶
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Rehacer (Ctrl+Y)"
            className="w-7 h-7 rounded-[4px] text-[13px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-30 cursor-pointer"
          >
            ↷
          </button>

          <StudioMoreMenu
            ariaLabel="Más acciones de multipista"
            items={[
              {
                id: 'imp_script',
                label: `Importar guion (${scriptImportableBlocks.length})`,
                onSelect: handleImportScriptBlocks,
              },
              {
                id: 'loop',
                label: loopEnabled ? 'Desactivar bucle' : 'Activar bucle',
                checked: loopEnabled,
                onSelect: onToggleLoop,
              },
              { id: 'sep1', separator: true },
              {
                id: 'split',
                label: 'Dividir clip en cursor',
                shortcut: 'S',
                disabled: !selectedClipId,
                onSelect: () => handleSplitSelectedClip(),
              },
              {
                id: 'dup',
                label: 'Duplicar clip',
                shortcut: 'D',
                disabled: !selectedClipId,
                onSelect: () => handleDuplicateSelectedClip(),
              },
              {
                id: 'replace',
                label: 'Sustituir audio del clip…',
                disabled: !selectedClipId,
                onSelect: () => {
                  if (!selectedClipId) return;
                  replaceTargetClipIdRef.current = selectedClipId;
                  replaceClipAudioInputRef.current?.click();
                },
              },
              {
                id: 'del',
                label: 'Eliminar clip',
                shortcut: 'Supr',
                danger: true,
                disabled: !selectedClipId,
                onSelect: () => handleDeleteSelectedClip(),
              },
              { id: 'sep2', separator: true },
              {
                id: 'snap',
                label: `Imán magnético (${gridStepSec} s)`,
                checked: snapEnabled,
                onSelect: () => setSnapEnabled((v) => !v),
              },
              {
                id: 'marker',
                label: 'Añadir marcador',
                shortcut: 'M',
                onSelect: handleAddMarkerAtPlayhead,
              },
              {
                id: 'fit',
                label: 'Ajustar zoom',
                onSelect: handleFitZoom,
              },
              {
                id: 'mute_all',
                label: 'Silenciar todas las pistas',
                onSelect: () =>
                  onChangeProject(
                    {
                      ...project,
                      tracks: project.tracks.map((t) => ({ ...t, muted: true })),
                      version: project.version + 1,
                    },
                    'Silenciar todas las pistas',
                  ),
              },
              {
                id: 'clear_ms',
                label: 'Quitar silencio y solo',
                onSelect: () =>
                  onChangeProject(
                    {
                      ...project,
                      tracks: project.tracks.map((t) => ({ ...t, muted: false, solo: false })),
                      version: project.version + 1,
                    },
                    'Quitar silencio y solo',
                  ),
              },
              ...(onOpenMixer
                ? [
                    { id: 'sep3', separator: true },
                    {
                      id: 'mixer',
                      label: 'Ir al Mezclador',
                      onSelect: onOpenMixer,
                    },
                  ]
                : []),
            ]}
          />

          <button
            type="button"
            disabled={isExportingMix || project.clips.length === 0}
            onClick={() => void handleExportMixdown()}
            className="h-9 px-3.5 rounded-[6px] text-[13.5px] font-semibold whitespace-nowrap bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] disabled:opacity-40 cursor-pointer transition-colors"
            style={{
              color: 'var(--vf-accent-text-on)',
            }}
          >
            {isExportingMix ? 'Exportando…' : 'Exportar'}
          </button>
        </div>
      </div>
      )}

      {/* Multi-Clip Bulk Actions Inline Bar */}
      {selectedClipIds.size > 1 && (
        <div
          className="px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0"
          style={{
            backgroundColor: THEME.accentTint,
            borderColor: THEME.accentPrimary,
          }}
        >
          <div className="flex items-center gap-2">
            <span className="font-bold" style={{ color: THEME.accentLight }}>
              {selectedClipIds.size} clips seleccionados
            </span>
            <button
              type="button"
              onClick={() => setSelectedClipIds(new Set())}
              className="underline text-[10px]"
              style={{ color: THEME.textSecondary }}
            >
              Deseleccionar
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                let working = project;
                const newSel = new Set<string>();
                for (const cid of selectedClipIds) {
                  const res = duplicateClip(working, cid);
                  working = res.project;
                  if (res.duplicatedClip) newSel.add(res.duplicatedClip.id);
                }
                onChangeProject(working, `Duplicar ${selectedClipIds.size} clips`);
                setSelectedClipIds(newSel);
              }}
              className="px-2 py-0.5 border font-semibold"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                borderRadius: '2px',
                color: THEME.textPrimary,
              }}
            >
              Duplicar
            </button>

            <div
              className="flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                borderRadius: '2px',
              }}
            >
              <span style={{ color: THEME.textMuted }}>Ganancia dB</span>
              <input
                type="number"
                min={-24}
                max={18}
                step={0.5}
                value={bulkGainDraft}
                onChange={(e) => setBulkGainDraft(e.target.value)}
                className="w-11 bg-transparent text-right focus:outline-none"
                style={{ color: THEME.textPrimary }}
              />
              <button
                type="button"
                onClick={() => {
                  const g = clamp(Number(bulkGainDraft) || 0, -24, 18);
                  let working = project;
                  for (const cid of selectedClipIds) {
                    working = updateClip(working, cid, { gainDb: g });
                  }
                  onChangeProject(
                    working,
                    `Ganancia ${g.toFixed(1)} dB en ${selectedClipIds.size} clips`,
                  );
                }}
                className="px-1 font-bold"
                style={{
                  backgroundColor: THEME.accentTint,
                  borderRadius: '2px',
                  color: THEME.accentLight,
                }}
              >
                OK
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const chosen = project.clips.filter((c) =>
                  selectedClipIds.has(c.id),
                );
                const nextBypass = chosen.some((c) => !c.bypassEffects);
                let working = project;
                for (const c of chosen) {
                  working = updateClip(working, c.id, {
                    bypassEffects: nextBypass,
                  });
                }
                onChangeProject(
                  working,
                  nextBypass
                    ? `Desactivar efectos en ${chosen.length} clips`
                    : `Activar efectos en ${chosen.length} clips`,
                );
              }}
              className="px-2 py-0.5 border font-semibold"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
                borderRadius: '2px',
                color: THEME.warningAmber,
              }}
            >
              Desactivar efectos
            </button>

            <button
              type="button"
              onClick={() => {
                let working = project;
                for (const cid of selectedClipIds) {
                  working = removeClip(working, cid);
                }
                onChangeProject(
                  working,
                  `Eliminar ${selectedClipIds.size} clips`,
                );
                setSelectedClipIds(new Set());
                setSelectedClipId(null);
              }}
              className="px-2 py-0.5 border font-semibold"
              style={{
                backgroundColor: 'rgba(196, 102, 102, 0.16)',
                borderColor: THEME.dangerRed,
                borderRadius: '2px',
                color: THEME.dangerRed,
              }}
            >
              Eliminar clips
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* EXPANDABLE REAL VAD MUSIC DUCKING CONFIG STRIP                       */}
      {/* ==================================================================== */}
      {showDuckingPopover && (
        <div
          className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-3 text-xs shrink-0"
          style={{
            backgroundColor: '#191C21',
            borderColor: 'rgba(201, 162, 91, 0.35)',
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={project.ducking.enabled}
                onChange={(e) =>
                  onChangeProject(
                    updateDuckingConfig(project, { enabled: e.target.checked }),
                    'Reducir música mientras se habla',
                  )
                }
                style={{ accentColor: THEME.warningAmber }}
              />
              <span style={{ color: THEME.warningAmber }}>
                Reducir música mientras se habla
              </span>
            </label>

            <span
              className="font-mono text-[10.5px] px-2 py-0.5 rounded border"
              title="Detección de voz automática sobre los audios de las pistas"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              {vadAnalysis.intervals.length} tramo(s) de voz ·{' '}
              {numEs.format(vadAnalysis.activeSpeechSec)} s detectados
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
            <label className="flex items-center gap-1.5">
              <span style={{ color: THEME.textMuted }}>Umbral</span>
              <input
                type="range"
                min={-65}
                max={-15}
                step={1}
                value={project.ducking.thresholdDb}
                onChange={(e) =>
                  onChangeProject(
                    updateDuckingConfig(project, {
                      thresholdDb: Number(e.target.value),
                    }),
                    undefined,
                    true,
                  )
                }
                className="w-20"
                style={{ accentColor: THEME.warningAmber }}
              />
              <span>{project.ducking.thresholdDb} dB</span>
            </label>

            <label className="flex items-center gap-1.5">
              <span style={{ color: THEME.textMuted }}>Atenuación</span>
              <input
                type="range"
                min={-24}
                max={-2}
                step={1}
                value={project.ducking.duckingDb}
                onChange={(e) =>
                  onChangeProject(
                    updateDuckingConfig(project, {
                      duckingDb: Number(e.target.value),
                    }),
                    undefined,
                    true,
                  )
                }
                className="w-20"
                style={{ accentColor: THEME.warningAmber }}
              />
              <span>{project.ducking.duckingDb} dB</span>
            </label>

            <label className="flex items-center gap-1.5">
              <span style={{ color: THEME.textSecondary }}>Ataque</span>
              <input
                type="number"
                min={10}
                max={400}
                step={10}
                value={project.ducking.attackMs}
                onChange={(e) =>
                  onChangeProject(
                    updateDuckingConfig(project, {
                      attackMs: Number(e.target.value) || 60,
                    }),
                    'Ajustar ataque (reducción de música)',
                  )
                }
                className="w-14 rounded border px-1 py-0.5 bg-[#121417]"
                style={{ borderColor: THEME.borderSubtle }}
              />
              <span>ms</span>
            </label>

            <label className="flex items-center gap-1.5">
              <span style={{ color: THEME.textSecondary }}>Retención</span>
              <input
                type="number"
                min={30}
                max={1200}
                step={20}
                value={project.ducking.holdMs}
                onChange={(e) =>
                  onChangeProject(
                    updateDuckingConfig(project, {
                      holdMs: Number(e.target.value) || 220,
                    }),
                    'Ajustar retención (reducción de música)',
                  )
                }
                className="w-14 rounded border px-1 py-0.5 bg-[#121417]"
                style={{ borderColor: THEME.borderSubtle }}
              />
              <span>ms</span>
            </label>

            <label className="flex items-center gap-1.5">
              <span style={{ color: THEME.textSecondary }}>Recuperación</span>
              <input
                type="number"
                min={50}
                max={2000}
                step={25}
                value={project.ducking.releaseMs}
                onChange={(e) =>
                  onChangeProject(
                    updateDuckingConfig(project, {
                      releaseMs: Number(e.target.value) || 450,
                    }),
                    'Ajustar recuperación (reducción de música)',
                  )
                }
                className="w-14 rounded border px-1 py-0.5 bg-[#121417]"
                style={{ borderColor: THEME.borderSubtle }}
              />
              <span>ms</span>
            </label>

            <button
              type="button"
              onClick={() => setShowDuckingPopover(false)}
              className="p-1 rounded hover:bg-[#23272E]"
              style={{ color: THEME.textMuted }}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MAIN SPLIT MULTITRACK AREA (LEFT TRACK HEADERS + RIGHT LANES)        */}
      {/* ==================================================================== */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT COLUMN: TRACK HEADERS */}
        <div
          className="w-[218px] sm:w-[244px] shrink-0 border-r flex flex-col overflow-hidden"
          style={{
            backgroundColor: THEME.bgPanel,
            borderColor: THEME.borderSubtle,
          }}
        >
          {/* Ruler spacer header */}
          <div
            className="px-2.5 flex items-center justify-between border-b shrink-0 text-[10px] font-mono uppercase tracking-wider"
            style={{
              height: RULER_HEIGHT_PX,
              backgroundColor: THEME.bgSurface,
              borderColor: THEME.borderSubtle,
              color: THEME.textMuted,
            }}
          >
            <span>{tr('Pistas', 'Tracks')} ({project.tracks.length})</span>
            <span>
              {masterMuted ? (
                <VolumeX size={12} style={{ color: THEME.dangerRed }} />
              ) : (
                `${Math.round(masterVolume * 100)}%`
              )}
            </span>
          </div>

          {/* Vertically synced track header rows */}
          <div
            ref={headersScrollRef}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden touch-auto"
            onScroll={(e) => {
              if (scrollContainerRef.current) {
                scrollContainerRef.current.scrollTop =
                  e.currentTarget.scrollTop;
              }
            }}
          >
            {project.tracks.map((track) => {
              const meta = TRACK_TYPE_META[track.type];
              const swatch = resolveTrackColorSwatch(track.color, track.type);
              const isSelected = selectedTrack?.id === track.id;
              const audible = isTrackAudible(track, project.tracks);
              const fxCount = countActiveEffectModules(
                track.effectChain,
                track.bypassEffects,
              );
              const rowH = track.collapsed ? 40 : track.heightPx;

              return (
                <div
                  key={track.id}
                  onClick={() => {
                    setSelectedTrackId(track.id);
                    if (selectedClip && selectedClip.trackId !== track.id) {
                      setSelectedClipId(null);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedTrackId(track.id);
                    setContextMenu({
                      kind: 'track',
                      trackId: track.id,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  className="px-2.5 py-2 flex flex-col justify-between relative transition-colors"
                  style={{
                    height: rowH,
                    backgroundColor: isSelected ? '#1C2127' : '#14171B',
                    borderLeft: `2px solid ${swatch.hex}`,
                    opacity: audible ? 1 : 0.62,
                  }}
                >
                  {/* Row 1: Track Name + Type Pill + Mute/Solo/Delete */}
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <span
                        className="text-[8.5px] font-mono font-bold px-1 rounded shrink-0"
                        style={{
                          backgroundColor: swatch.tint,
                          color: swatch.light,
                        }}
                      >
                        {meta.shortLabel}
                      </span>
                      {editingTrackNameId === track.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={trackNameDraft}
                          onChange={(e) => setTrackNameDraft(e.target.value)}
                          onBlur={() => {
                            onChangeProject(
                              updateTrack(project, track.id, {
                                name: trackNameDraft,
                              }),
                              'Renombrar pista',
                            );
                            setEditingTrackNameId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              onChangeProject(
                                updateTrack(project, track.id, {
                                  name: trackNameDraft,
                                }),
                                'Renombrar pista',
                              );
                              setEditingTrackNameId(null);
                            }
                            if (e.key === 'Escape') {
                              setEditingTrackNameId(null);
                            }
                          }}
                          className="w-full text-[11px] px-1 rounded border bg-[#121417]"
                          style={{
                            borderColor: THEME.accentPrimary,
                            color: THEME.textPrimary,
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingTrackNameId(track.id);
                            setTrackNameDraft(track.name);
                          }}
                          title="Doble clic para renombrar pista"
                          className="text-[11px] font-semibold truncate text-left"
                          style={{ color: THEME.textPrimary }}
                        >
                          {track.name}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        title="Silenciar pista"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeProject(
                            updateTrack(project, track.id, {
                              muted: !track.muted,
                            }),
                            undefined,
                            true,
                          );
                          gameAudio.playCrispClick();
                        }}
                        className="w-5 h-5 rounded border text-[9.5px] font-mono font-bold"
                        style={{
                          backgroundColor: track.muted
                            ? 'rgba(196, 102, 102, 0.25)'
                            : THEME.bgDeep,
                          borderColor: track.muted
                            ? THEME.dangerRed
                            : THEME.borderSubtle,
                          color: track.muted
                            ? THEME.dangerRed
                            : THEME.textMuted,
                        }}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        title="Escuchar solo esta pista"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChangeProject(
                            updateTrack(project, track.id, {
                              solo: !track.solo,
                            }),
                            undefined,
                            true,
                          );
                          gameAudio.playCrispClick();
                        }}
                        className="w-5 h-5 rounded border text-[9.5px] font-mono font-bold"
                        style={{
                          backgroundColor: track.solo
                            ? 'rgba(201, 162, 91, 0.26)'
                            : THEME.bgDeep,
                          borderColor: track.solo
                            ? THEME.warningAmber
                            : THEME.borderSubtle,
                          color: track.solo
                            ? THEME.warningAmber
                            : THEME.textMuted,
                        }}
                      >
                        S
                      </button>
                      <button
                        type="button"
                        title="Eliminar pista"
                        disabled={project.tracks.length <= 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTrack(track.id);
                        }}
                        className="w-5 h-5 rounded text-[10px] disabled:opacity-25 hover:bg-[#2A2F37]"
                        style={{ color: THEME.textMuted }}
                      >
                        ×
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Volume + Pan Sliders & FX / Auto / Duck Buttons */}
                  {!track.collapsed && (
                    <div className="flex flex-col gap-1 mt-1">
                      <div className="flex items-center gap-1.5 text-[9.5px] font-mono">
                        <span
                          className="w-6 shrink-0"
                          style={{ color: THEME.textMuted }}
                        >
                          VOL
                        </span>
                        <input
                          type="range"
                          aria-label={`Volumen de ${track.name}`}
                          min={-48}
                          max={12}
                          step={0.5}
                          value={track.volumeDb}
                          onChange={(e) =>
                            onChangeProject(
                              updateTrack(project, track.id, {
                                volumeDb: Number(e.target.value),
                              }),
                              undefined,
                              true,
                            )
                          }
                          className="flex-1 h-1 cursor-pointer"
                          style={{ accentColor: swatch.hex }}
                        />
                        <span
                          className="w-10 text-right shrink-0"
                          style={{ color: THEME.textSecondary }}
                        >
                          {track.volumeDb > 0
                            ? `+${track.volumeDb.toFixed(0)}`
                            : track.volumeDb.toFixed(0)}
                          dB
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        {/* Pan mini slider */}
                        <div className="flex items-center gap-1 text-[9px] font-mono min-w-0 flex-1">
                          <span style={{ color: THEME.textMuted }}>PAN</span>
                          <input
                            type="range"
                            aria-label={`Paneo de ${track.name}`}
                            min={-1}
                            max={1}
                            step={0.05}
                            value={track.pan}
                            onChange={(e) =>
                              onChangeProject(
                                updateTrack(project, track.id, {
                                  pan: Number(e.target.value),
                                }),
                                undefined,
                                true,
                              )
                            }
                            className="w-14 h-1 cursor-pointer"
                            style={{ accentColor: swatch.hex }}
                          />
                          <span
                            className="w-6 text-right"
                            style={{ color: THEME.textMuted }}
                          >
                            {Math.abs(track.pan) < 0.04
                              ? 'C'
                              : track.pan < 0
                                ? `L${Math.round(-track.pan * 100)}`
                                : `R${Math.round(track.pan * 100)}`}
                          </span>
                        </div>

                        {/* Track FX / Auto / Duck buttons */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditTrackEffects(track.id);
                              gameAudio.playCrispClick();
                            }}
                            title="Editar cadena de efectos de esta pista"
                            className="px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold"
                            style={{
                              backgroundColor:
                                fxCount > 0 ? THEME.accentTint : THEME.bgDeep,
                              borderColor:
                                fxCount > 0
                                  ? THEME.accentPrimary
                                  : THEME.borderSubtle,
                              color:
                                fxCount > 0
                                  ? THEME.accentLight
                                  : THEME.textSecondary,
                            }}
                          >
                            FX{fxCount > 0 ? `·${fxCount}` : ''}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onChangeProject(
                                updateTrack(project, track.id, {
                                  showAutomationLane: !track.showAutomationLane,
                                }),
                              );
                              gameAudio.playCrispClick();
                            }}
                            title="Mostrar/ocultar curva de volumen"
                            className="px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-bold cursor-pointer"
                            style={{
                              backgroundColor: track.showAutomationLane
                                ? 'rgba(126, 154, 132, 0.25)'
                                : THEME.bgDeep,
                              borderColor: track.showAutomationLane
                                ? THEME.accentPrimary
                                : THEME.borderSubtle,
                              color: track.showAutomationLane
                                ? THEME.accentLight
                                : THEME.textSecondary,
                            }}
                          >
                            Curva
                          </button>

                          {track.type === 'music' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onChangeProject(
                                  updateTrack(project, track.id, {
                                    duckingEnabled: !track.duckingEnabled,
                                  }),
                                  'Alternar reducción de música en pista',
                                );
                                gameAudio.playCrispClick();
                              }}
                              title="Reducir automáticamente esta música mientras se habla"
                              className="px-1.5 py-0.5 rounded border text-[9.5px] font-mono font-bold cursor-pointer"
                              style={{
                                backgroundColor:
                                  track.duckingEnabled &&
                                  project.ducking.enabled
                                    ? 'rgba(201, 162, 91, 0.22)'
                                    : THEME.bgDeep,
                                borderColor:
                                  track.duckingEnabled &&
                                  project.ducking.enabled
                                    ? THEME.warningAmber
                                    : THEME.borderSubtle,
                                color:
                                  track.duckingEnabled &&
                                  project.ducking.enabled
                                    ? THEME.warningAmber
                                    : THEME.textSecondary,
                              }}
                            >
                              Bajar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT SCROLLABLE TIMELINE RULER + TRACK LANES */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-w-0 min-h-0 overflow-auto touch-auto relative"
          style={{ backgroundColor: THEME.bgDeep }}
          onScroll={(e) => {
            if (headersScrollRef.current) {
              headersScrollRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
              setPxPerSec((z) => clamp(z * factor, 20, 340));
            }
          }}
        >
          <div
            className="relative"
            style={{ width: timelineWidthPx, minHeight: '100%' }}
          >
            {/* ADAPTIVE TIME RULER + MARKERS (Sticky Top) */}
            <div
              className="sticky top-0 z-20 border-b relative cursor-pointer"
              style={{
                height: RULER_HEIGHT_PX,
                backgroundColor: THEME.bgSurface,
                borderColor: THEME.borderSubtle,
              }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).dataset.markerHandle) return;
                scrubRulerAtClientX(e.clientX);
              }}
            >
              {rulerTicks.map((tk) => (
                <div
                  key={tk.sec}
                  className="absolute top-0 bottom-0 pointer-events-none"
                  style={{ left: tk.sec * pxPerSec }}
                >
                  <div
                    className="absolute bottom-0 w-px"
                    style={{
                      height: tk.isMajor ? 11 : 5,
                      backgroundColor: tk.isMajor
                        ? THEME.borderStrong
                        : THEME.borderSubtle,
                    }}
                  />
                  {tk.isMajor && (
                    <span
                      className="absolute top-0.5 left-1 text-[9.5px] font-mono whitespace-nowrap"
                      style={{ color: THEME.textMuted }}
                    >
                      {formatRulerTick(tk.sec)}
                    </span>
                  )}
                </div>
              ))}

              {/* Draggable Timeline Markers */}
              {project.markers.map((marker: MultitrackMarker) => (
                <div
                  key={marker.id}
                  data-marker-handle="true"
                  title={`${marker.label} (${formatTimecodeMs(marker.timeSec)}) · Arrastra para mover, clic derecho para opciones`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    if (e.button === 2) return;
                    activeDragRef.current = {
                      mode: 'marker',
                      markerId: marker.id,
                      originTimeSec: marker.timeSec,
                      startClientX: e.clientX,
                      baseProject: cloneMultitrackProject(project),
                    };
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      kind: 'marker',
                      markerId: marker.id,
                      x: e.clientX,
                      y: e.clientY,
                    });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setRenamingMarkerId(marker.id);
                    setMarkerNameDraft(marker.label);
                  }}
                  className="absolute top-0.5 z-30 flex items-center cursor-ew-resize"
                  style={{ left: marker.timeSec * pxPerSec }}
                >
                  {renamingMarkerId === marker.id ? (
                    <input
                      type="text"
                      autoFocus
                      data-marker-handle="true"
                      value={markerNameDraft}
                      onChange={(e) => setMarkerNameDraft(e.target.value)}
                      onBlur={() => {
                        if (markerNameDraft.trim()) {
                          onChangeProject(
                            renameMultitrackMarker(
                              project,
                              marker.id,
                              markerNameDraft.trim(),
                            ),
                            'Renombrar marcador',
                          );
                        }
                        setRenamingMarkerId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && markerNameDraft.trim()) {
                          onChangeProject(
                            renameMultitrackMarker(
                              project,
                              marker.id,
                              markerNameDraft.trim(),
                            ),
                            'Renombrar marcador',
                          );
                          setRenamingMarkerId(null);
                        }
                        if (e.key === 'Escape') setRenamingMarkerId(null);
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      className="w-24 px-1 py-0.5 text-[9.5px] font-mono border bg-[#101215]"
                      style={{
                        borderColor: THEME.accentPrimary,
                        borderRadius: '2px',
                        color: THEME.textPrimary,
                      }}
                    />
                  ) : (
                    <span
                      data-marker-handle="true"
                      className="px-1.5 py-0.5 rounded-sm text-[9px] font-mono font-bold shadow"
                      style={{
                        backgroundColor: marker.color ?? THEME.warningAmber,
                        color: THEME.bgDeep,
                      }}
                    >
                      {marker.label}
                    </span>
                  )}
                </div>
              ))}

              {/* Playhead Cap */}
              <div
                ref={playheadHeadRef}
                className="pointer-events-none absolute top-0 bottom-0 left-0 z-30"
                style={{
                  transform: 'translate3d(0px, 0, 0)',
                  willChange: 'transform',
                }}
              >
                <div
                  className="-ml-[5px] w-[11px] h-[10px]"
                  style={{
                    backgroundColor: THEME.accentLight,
                    clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
                  }}
                />
              </div>
            </div>

            {/* TRACK LANES CONTAINER */}
            <div ref={lanesRootRef} className="relative">
              {/* Subtle vertical grid lines */}
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                {rulerTicks
                  .filter((t) => t.isMajor)
                  .map((tk) => (
                    <div
                      key={`grid_${tk.sec}`}
                      className="absolute top-0 bottom-0 w-px"
                      style={{
                        left: tk.sec * pxPerSec,
                        backgroundColor: 'rgba(255, 255, 255, 0.022)',
                      }}
                    />
                  ))}
                {/* Marker vertical guide lines */}
                {project.markers.map((m) => (
                  <div
                    key={`mline_${m.id}`}
                    className="absolute top-0 bottom-0 w-px"
                    style={{
                      left: m.timeSec * pxPerSec,
                      backgroundColor: 'rgba(201, 162, 91, 0.28)',
                    }}
                  />
                ))}
              </div>

              {/* Empty Timeline Onboarding Helper (Zero TTS needed!) */}
              {project.clips.length === 0 && (
                <div className="pointer-events-none absolute inset-x-0 top-5 z-10 flex justify-center px-4">
                  <div
                    className="pointer-events-auto border px-5 py-3.5 max-w-lg rounded-[8px] text-center flex flex-col items-center gap-2.5"
                    style={{
                      backgroundColor: THEME.bgPanel,
                      borderColor: THEME.borderStrong,
                    }}
                  >
                    <div className="text-[14px] font-semibold" style={{ color: THEME.textPrimary }}>
                      {tr('Línea de tiempo lista para editar', 'Timeline ready to edit')}
                    </div>
                    <p
                      className="text-[12.5px] leading-snug"
                      style={{ color: THEME.textSecondary }}
                    >
                      {tr(
                        'Arrastra y suelta archivos WAV, MP3, OGG o FLAC sobre cualquier pista, o trae los bloques del guion para mezclar voces, música que baja automáticamente al hablar y efectos.',
                        'Drag and drop WAV, MP3, OGG, or FLAC files onto any track, or bring script blocks to mix voices, auto-ducked music, and sound effects.',
                      )}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => importTrackAudioInputRef.current?.click()}
                        className="h-9 px-3.5 rounded-[6px] text-[13px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: THEME.accentPrimary,
                          color: THEME.accentTextOn,
                        }}
                      >
                        {t('common.importAudioLocal')}
                      </button>
                      {scriptImportableBlocks.length > 0 && (
                        <button
                          type="button"
                          onClick={handleImportScriptBlocks}
                          className="h-9 px-3.5 rounded-[6px] border text-[13px] font-medium cursor-pointer"
                          style={{
                            backgroundColor: THEME.bgSurface,
                            borderColor: THEME.accentMuted,
                            color: THEME.accentLight,
                          }}
                        >
                          {tr(
                            `Traer ${scriptImportableBlocks.length} bloque(s) del guion`,
                            `Import ${scriptImportableBlocks.length} script block(s)`,
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Individual Track Lanes */}
              {project.tracks.map((track: MultitrackTrack) => {
                const swatch = resolveTrackColorSwatch(track.color, track.type);
                const rowH = track.collapsed ? 40 : track.heightPx;
                const trackClips = project.clips.filter(
                  (c) => c.trackId === track.id,
                );
                const trackCrossfades = crossfadesByTrack.get(track.id) ?? [];
                const isDropTarget = dragOverTrackId === track.id;
                const isSelectedTrack = selectedTrack?.id === track.id;
                const showDuckOverlay =
                  track.type === 'music' &&
                  track.duckingEnabled &&
                  project.ducking.enabled &&
                  vadAnalysis.intervals.length > 0;

                return (
                  <div
                    key={track.id}
                    className="relative transition-colors"
                    style={{
                      height: rowH,
                      backgroundColor: isDropTarget
                        ? 'rgba(126, 154, 132, 0.14)'
                        : isSelectedTrack
                          ? '#13161A'
                          : 'transparent',
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTrackId(track.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverTrackId === track.id) {
                        setDragOverTrackId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverTrackId(null);
                      if (!e.dataTransfer.files?.length) return;
                      const scrollEl = scrollContainerRef.current;
                      let dropSec = 0;
                      if (scrollEl) {
                        const rect = scrollEl.getBoundingClientRect();
                        const xPx = e.clientX - rect.left + scrollEl.scrollLeft;
                        dropSec = computeSnapForTime(Math.max(0, xPx / pxPerSec))
                          .snappedSec;
                      }
                      void handleImportFilesToTrack(
                        e.dataTransfer.files,
                        track.id,
                        dropSec,
                      );
                    }}
                    onPointerDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      setSelectedTrackId(track.id);
                      setSelectedClipId(null);
                      scrubRulerAtClientX(e.clientX);
                    }}
                  >
                    {/* CLIPS ON THIS TRACK */}
                    {trackClips.map((clip) => {
                      const clipDur = getClipDurationSec(clip);
                      const leftPx = clip.startTimeSec * pxPerSec;
                      const widthPx = Math.max(18, clipDur * pxPerSec);
                      const isClipSelected =
                        selectedClipId === clip.id ||
                        selectedClipIds.has(clip.id);
                      const clipFxCount = countActiveEffectModules(
                        clip.effectChain,
                        clip.bypassEffects,
                      );
                      const fadeInPx = clamp(
                        clip.fadeInSec * pxPerSec,
                        0,
                        widthPx * 0.85,
                      );
                      const fadeOutPx = clamp(
                        clip.fadeOutSec * pxPerSec,
                        0,
                        widthPx * 0.85,
                      );
                      const clipH = Math.max(24, rowH - 8);

                      return (
                        <div
                          key={clip.id}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (e.button === 2) return;
                            setSelectedTrackId(track.id);
                            if (e.shiftKey || e.ctrlKey || e.metaKey) {
                              setSelectedClipIds((prev) => {
                                const next = new Set(prev);
                                if (selectedClipId) next.add(selectedClipId);
                                if (next.has(clip.id)) next.delete(clip.id);
                                else next.add(clip.id);
                                return next;
                              });
                              setSelectedClipId(clip.id);
                              return;
                            }
                            setSelectedClipIds(new Set([clip.id]));
                            setSelectedClipId(clip.id);
                            activeDragRef.current = {
                              mode: 'move',
                              clipId: clip.id,
                              originTrackId: track.id,
                              originStartSec: clip.startTimeSec,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              baseProject: cloneMultitrackProject(project),
                            };
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedTrackId(track.id);
                            setSelectedClipId(clip.id);
                            setContextMenu({
                              kind: 'clip',
                              clipId: clip.id,
                              x: e.clientX,
                              y: e.clientY,
                            });
                          }}
                          className="absolute top-1 bottom-1 rounded overflow-hidden border cursor-grab active:cursor-grabbing group"
                          style={{
                            left: leftPx,
                            width: widthPx,
                            backgroundColor: isClipSelected
                              ? swatch.tint
                              : 'rgba(29, 32, 37, 0.92)',
                            borderColor: isClipSelected
                              ? swatch.light
                              : swatch.border,
                            boxShadow: isClipSelected
                              ? `0 0 0 1px ${swatch.light}`
                              : 'none',
                          }}
                        >
                          {/* Clip Header Strip */}
                          <div
                            className="h-4 px-1.5 flex items-center justify-between gap-1 text-[9.5px] border-b pointer-events-none"
                            style={{
                              backgroundColor: swatch.tint,
                              borderColor: 'rgba(255,255,255,0.08)',
                              color: THEME.textPrimary,
                            }}
                          >
                            <span className="truncate font-semibold">
                              {clip.name}
                            </span>
                            <span className="flex items-center gap-1 shrink-0 font-mono text-[8.5px]">
                              {clipFxCount > 0 && (
                                <span
                                  className="px-1 rounded font-bold"
                                  style={{
                                    backgroundColor: THEME.accentPrimary,
                                    color: THEME.bgDeep,
                                  }}
                                >
                                  FX·{clipFxCount}
                                </span>
                              )}
                              <span style={{ color: swatch.light }}>
                                {numEs.format(clipDur)}s
                              </span>
                            </span>
                          </div>

                          {/* Real Multi-Resolution PCM Waveform */}
                          <div
                            className="absolute left-0 right-0 bottom-0 top-4"
                            style={{ opacity: track.muted ? 0.45 : 0.95 }}
                          >
                            <MultitrackClipWaveform
                              assetId={clip.assetId}
                              sourceStartSec={clip.sourceStartSec}
                              sourceEndSec={clip.sourceEndSec}
                              gainDb={clip.gainDb}
                              fadeInSec={clip.fadeInSec}
                              fadeOutSec={clip.fadeOutSec}
                              fadeInCurve={clip.fadeInCurve}
                              fadeOutCurve={clip.fadeOutCurve}
                              widthPx={widthPx}
                              heightPx={Math.max(16, clipH - 16)}
                              waveColor={swatch.hex}
                              rmsColor={swatch.light}
                            />
                          </div>

                          {/* SVG Fade-In / Fade-Out Envelope Lines */}
                          {(fadeInPx > 2 || fadeOutPx > 2) && (
                            <svg
                              className="pointer-events-none absolute inset-0 w-full h-full"
                              preserveAspectRatio="none"
                            >
                              {fadeInPx > 2 && (
                                <>
                                  <polygon
                                    points={`0,16 ${fadeInPx},16 0,${clipH}`}
                                    fill="rgba(18, 20, 23, 0.48)"
                                  />
                                  <line
                                    x1={0}
                                    y1={clipH}
                                    x2={fadeInPx}
                                    y2={16}
                                    stroke={swatch.light}
                                    strokeWidth={1.3}
                                  />
                                </>
                              )}
                              {fadeOutPx > 2 && (
                                <>
                                  <polygon
                                    points={`${widthPx - fadeOutPx},16 ${widthPx},16 ${widthPx},${clipH}`}
                                    fill="rgba(18, 20, 23, 0.48)"
                                  />
                                  <line
                                    x1={widthPx - fadeOutPx}
                                    y1={16}
                                    x2={widthPx}
                                    y2={clipH}
                                    stroke={swatch.light}
                                    strokeWidth={1.3}
                                  />
                                </>
                              )}
                            </svg>
                          )}

                          {/* Draggable Fade-In Handle (Top-Left) */}
                          <div
                            title={`Entrada suave: ${numEs.format(clip.fadeInSec)} s (arrastra)`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setSelectedClipId(clip.id);
                              activeDragRef.current = {
                                mode: 'fade-in',
                                clipId: clip.id,
                                originFadeSec: clip.fadeInSec,
                                clipDurationSec: clipDur,
                                startClientX: e.clientX,
                                baseProject: cloneMultitrackProject(project),
                              };
                            }}
                            className="absolute top-4 w-2.5 h-2.5 rounded-full border cursor-ew-resize opacity-75 hover:opacity-100 z-20"
                            style={{
                              left: Math.max(1, fadeInPx - 4),
                              backgroundColor: swatch.light,
                              borderColor: THEME.bgDeep,
                            }}
                          />

                          {/* Draggable Fade-Out Handle (Top-Right) */}
                          <div
                            title={`Salida suave: ${numEs.format(clip.fadeOutSec)} s (arrastra)`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setSelectedClipId(clip.id);
                              activeDragRef.current = {
                                mode: 'fade-out',
                                clipId: clip.id,
                                originFadeSec: clip.fadeOutSec,
                                clipDurationSec: clipDur,
                                startClientX: e.clientX,
                                baseProject: cloneMultitrackProject(project),
                              };
                            }}
                            className="absolute top-4 w-2.5 h-2.5 rounded-full border cursor-ew-resize opacity-75 hover:opacity-100 z-20"
                            style={{
                              right: Math.max(1, fadeOutPx - 4),
                              backgroundColor: swatch.light,
                              borderColor: THEME.bgDeep,
                            }}
                          />

                          {/* Left Trim Handle */}
                          <div
                            title="Arrastra para recortar inicio (no destructivo)"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const asset = audioCore.buffers.getAsset(
                                clip.assetId,
                              );
                              if (!asset) return;
                              setSelectedClipId(clip.id);
                              activeDragRef.current = {
                                mode: 'trim-left',
                                clipId: clip.id,
                                originStartSec: clip.startTimeSec,
                                assetDurationSec: asset.durationSec,
                                startClientX: e.clientX,
                                baseProject: cloneMultitrackProject(project),
                              };
                            }}
                            className="absolute top-0 bottom-0 left-0 w-2 cursor-ew-resize hover:bg-white/25 z-10"
                          />

                          {/* Right Trim Handle */}
                          <div
                            title="Arrastra para recortar final (no destructivo)"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const asset = audioCore.buffers.getAsset(
                                clip.assetId,
                              );
                              if (!asset) return;
                              setSelectedClipId(clip.id);
                              activeDragRef.current = {
                                mode: 'trim-right',
                                clipId: clip.id,
                                originEndSec: getClipEndSec(clip),
                                assetDurationSec: asset.durationSec,
                                startClientX: e.clientX,
                                baseProject: cloneMultitrackProject(project),
                              };
                            }}
                            className="absolute top-0 bottom-0 right-0 w-2 cursor-ew-resize hover:bg-white/25 z-10"
                          />
                        </div>
                      );
                    })}

                    {/* AUTOMATIC CROSSFADE OVERLAP ZONES */}
                    {trackCrossfades.map((xf) => {
                      const xLeft = xf.overlapStartSec * pxPerSec;
                      const xWidth = Math.max(6, xf.durationSec * pxPerSec);
                      return (
                        <div
                          key={xf.id}
                          title={`Fundido cruzado automático (${numEs.format(xf.durationSec)} s · igual potencia)`}
                          className="pointer-events-none absolute top-1 bottom-1 z-10 border-x"
                          style={{
                            left: xLeft,
                            width: xWidth,
                            backgroundColor: 'rgba(201, 162, 91, 0.16)',
                            borderColor: 'rgba(201, 162, 91, 0.55)',
                          }}
                        >
                          <svg
                            className="w-full h-full"
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                          >
                            <line
                              x1="0"
                              y1="15"
                              x2="100"
                              y2="95"
                              stroke="#E5C88B"
                              strokeWidth="2.2"
                              vectorEffect="non-scaling-stroke"
                            />
                            <line
                              x1="0"
                              y1="95"
                              x2="100"
                              y2="15"
                              stroke="#E5C88B"
                              strokeWidth="2.2"
                              vectorEffect="non-scaling-stroke"
                            />
                          </svg>
                        </div>
                      );
                    })}

                    {/* REAL VAD DUCKING CURVE OVERLAY ON MUSIC TRACKS */}
                    {showDuckOverlay && (
                      <svg
                        className="pointer-events-none absolute inset-0 w-full h-full z-10"
                        width={timelineWidthPx}
                        height={rowH}
                      >
                        <polyline
                          fill="none"
                          stroke="rgba(201, 162, 91, 0.85)"
                          strokeWidth="1.6"
                          strokeDasharray="4 2"
                          points={buildDuckingOverlayPath(rowH)}
                        />
                      </svg>
                    )}

                    {/* INLINE VOLUME AUTOMATION OVERLAY */}
                    {track.showAutomationLane && !track.collapsed && (
                      <div
                        className="absolute inset-0 z-20 cursor-crosshair"
                        style={{ backgroundColor: 'rgba(18, 20, 23, 0.28)' }}
                        title="Haz clic para añadir nodo de volumen; arrastra los puntos; doble clic en un punto para eliminarlo"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if ((e.target as HTMLElement).dataset.autoDot) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const xPx = e.clientX - rect.left;
                          const yPx = e.clientY - rect.top;
                          const { snappedSec } = computeSnapForTime(
                            Math.max(0, xPx / pxPerSec),
                          );
                          const db = autoYToDb(yPx, rowH);
                          const { project: next } = addAutomationPoint(
                            project,
                            track.id,
                            snappedSec,
                            db,
                          );
                          onChangeProject(
                            next,
                            'Añadir punto de automatización',
                          );
                          gameAudio.playCrispClick();
                        }}
                      >
                        {/* 0 dB unity reference dashed line */}
                        <div
                          className="pointer-events-none absolute left-0 right-0 border-t border-dashed"
                          style={{
                            top: dbToAutoY(0, rowH),
                            borderColor: 'rgba(147, 176, 153, 0.35)',
                          }}
                        />

                        <svg
                          className="pointer-events-none absolute inset-0 w-full h-full"
                          width={timelineWidthPx}
                          height={rowH}
                        >
                          {(() => {
                            const pts = track.automation;
                            if (pts.length === 0) {
                              const y0 = dbToAutoY(0, rowH);
                              return (
                                <line
                                  x1={0}
                                  y1={y0}
                                  x2={timelineWidthPx}
                                  y2={y0}
                                  stroke={THEME.accentLight}
                                  strokeWidth="1.8"
                                />
                              );
                            }
                            const firstY = dbToAutoY(pts[0].gainDb, rowH);
                            const lastY = dbToAutoY(
                              pts[pts.length - 1].gainDb,
                              rowH,
                            );
                            const poly = [
                              `0,${firstY.toFixed(1)}`,
                              ...pts.map(
                                (p) =>
                                  `${(p.timeSec * pxPerSec).toFixed(1)},${dbToAutoY(p.gainDb, rowH).toFixed(1)}`,
                              ),
                              `${timelineWidthPx.toFixed(1)},${lastY.toFixed(1)}`,
                            ].join(' ');
                            return (
                              <polyline
                                fill="none"
                                stroke={THEME.accentLight}
                                strokeWidth="2"
                                points={poly}
                              />
                            );
                          })()}
                        </svg>

                        {/* Draggable Automation Keyframe Dots */}
                        {track.automation.map((pt) => {
                          const cx = pt.timeSec * pxPerSec;
                          const cy = dbToAutoY(pt.gainDb, rowH);
                          return (
                            <div
                              key={pt.id}
                              data-auto-dot="true"
                              title={`${formatTimecodeMs(pt.timeSec)} · ${pt.gainDb > 0 ? '+' : ''}${pt.gainDb.toFixed(1)} dB (doble clic elimina)`}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                const laneRect =
                                  e.currentTarget.parentElement?.getBoundingClientRect();
                                if (!laneRect) return;
                                activeDragRef.current = {
                                  mode: 'auto-point',
                                  trackId: track.id,
                                  pointId: pt.id,
                                  laneRectTop: laneRect.top,
                                  laneHeight: rowH,
                                  baseProject: cloneMultitrackProject(project),
                                };
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                onChangeProject(
                                  removeAutomationPoint(
                                    project,
                                    track.id,
                                    pt.id,
                                  ),
                                  'Eliminar nodo de automatización',
                                );
                                gameAudio.playCrispClick();
                              }}
                              className="absolute -ml-1.5 -mt-1.5 w-3 h-3 rounded-full border cursor-move hover:scale-125 transition-transform"
                              style={{
                                left: cx,
                                top: cy,
                                backgroundColor: THEME.accentLight,
                                borderColor: THEME.bgDeep,
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* MAGNETIC SNAP GUIDE LINE */}
              {snapGuideSec !== null && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] z-30"
                  style={{
                    left: snapGuideSec * pxPerSec,
                    backgroundColor: 'var(--vf-accent)',
                  }}
                />
              )}

              {/* 60 FPS VERTICAL PLAYHEAD LINE */}
              <div
                ref={playheadLineRef}
                className="pointer-events-none absolute top-0 bottom-0 left-0 w-[1.5px] z-30"
                style={{
                  transform: 'translate3d(0px, 0, 0)',
                  willChange: 'transform',
                  backgroundColor: THEME.accentLight,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* BOTTOM INLINE SELECTED CLIP / TRACK INSPECTOR STRIP                  */}
      {/* ==================================================================== */}
      {!embedded && (
      <div
        className="border-t px-3 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0"
        style={{
          backgroundColor: THEME.bgPanel,
          borderColor: THEME.borderSubtle,
        }}
      >
        {selectedClip ? (
          <>
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className="text-[10px] font-mono uppercase font-bold px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: THEME.accentTint,
                      color: THEME.accentLight,
                    }}
                  >
                    Clip
                  </span>
                  <span className="font-bold truncate max-w-[180px]">
                    {selectedClip.name}
                  </span>
                  <span
                    className="text-[10px] font-mono"
                    style={{ color: THEME.textMuted }}
                  >
                    {selectedClipAsset
                      ? `${Math.round(selectedClipAsset.sampleRate / 100) / 10} kHz · ${selectedClip.sourceOrigin === 'imported' ? 'Importado' : 'Generado'}`
                      : 'Recurso PCM'}
                  </span>
                </div>
                <div
                  className="text-[10px] font-mono flex flex-wrap gap-2"
                  style={{ color: THEME.textSecondary }}
                >
                  <span>Inicio {formatTimecodeMs(selectedClip.startTimeSec)}</span>
                  <span>
                    Recorte {numEs.format(selectedClip.sourceStartSec)}s–
                    {numEs.format(selectedClip.sourceEndSec)}s
                  </span>
                  <span>
                    Duración {numEs.format(getClipDurationSec(selectedClip))} s
                  </span>
                </div>
              </div>

              {/* Clip Gain, Fade In, Fade Out, Curve */}
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px]">
                <label className="flex items-center gap-1">
                  <span style={{ color: THEME.textMuted }}>Ganancia</span>
                  <input
                    type="range"
                    min={-24}
                    max={18}
                    step={0.5}
                    value={selectedClip.gainDb}
                    onChange={(e) =>
                      onChangeProject(
                        updateClip(project, selectedClip.id, {
                          gainDb: Number(e.target.value),
                        }),
                        undefined,
                        true,
                      )
                    }
                    className="w-16"
                    style={{ accentColor: THEME.accentPrimary }}
                  />
                  <span className="w-10">
                    {selectedClip.gainDb > 0 ? '+' : ''}
                    {selectedClip.gainDb.toFixed(1)}dB
                  </span>
                </label>

                <label className="flex items-center gap-1" title="Entrada suave">
                  <span style={{ color: THEME.textMuted }}>Ent.</span>
                  <input
                    type="number"
                    min={0}
                    max={getClipDurationSec(selectedClip)}
                    step={0.05}
                    value={Number(selectedClip.fadeInSec.toFixed(2))}
                    onChange={(e) =>
                      onChangeProject(
                        updateClip(project, selectedClip.id, {
                          fadeInSec: Math.max(0, Number(e.target.value) || 0),
                        }),
                        'Ajustar entrada suave',
                      )
                    }
                    className="w-14 rounded border px-1 py-0.5 bg-[#121417]"
                    style={{ borderColor: THEME.borderSubtle }}
                  />
                  <span>s</span>
                </label>

                <label className="flex items-center gap-1" title="Salida suave">
                  <span style={{ color: THEME.textMuted }}>Sal.</span>
                  <input
                    type="number"
                    min={0}
                    max={getClipDurationSec(selectedClip)}
                    step={0.05}
                    value={Number(selectedClip.fadeOutSec.toFixed(2))}
                    onChange={(e) =>
                      onChangeProject(
                        updateClip(project, selectedClip.id, {
                          fadeOutSec: Math.max(0, Number(e.target.value) || 0),
                        }),
                        'Ajustar salida suave',
                      )
                    }
                    className="w-14 rounded border px-1 py-0.5 bg-[#121417]"
                    style={{ borderColor: THEME.borderSubtle }}
                  />
                  <span>s</span>
                </label>

                <select
                  aria-label="Curva de entrada y salida"
                  value={selectedClip.fadeInCurve}
                  onChange={(e) => {
                    const curve = e.target.value as FadeCurveType;
                    onChangeProject(
                      updateClip(project, selectedClip.id, {
                        fadeInCurve: curve,
                        fadeOutCurve: curve,
                      }),
                      'Cambiar curva de fundido',
                    );
                  }}
                  className="rounded border px-1.5 py-0.5 bg-[#121417]"
                  style={{
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  <option value="equal_power">Igual potencia</option>
                  <option value="linear">Lineal</option>
                  <option value="exponential">Exponencial</option>
                </select>
              </div>
            </div>

            {/* Right: Replace Audio (Local or Existing Asset) + Clip FX Editor + Bypass */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  replaceTargetClipIdRef.current = selectedClip.id;
                  replaceClipAudioInputRef.current?.click();
                }}
                className="h-7 px-2.5 rounded border text-[11px] font-semibold"
                style={{
                  backgroundColor: THEME.importedTint,
                  borderColor: THEME.importedBorder,
                  color: THEME.importedLight,
                }}
              >
                Sustituir audio (archivo)…
              </button>

              {availableAssets.length > 1 && (
                <select
                  aria-label="Sustituir audio con recurso cargado"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      handleReplaceClipFromExistingAsset(
                        selectedClip.id,
                        e.target.value,
                      );
                    }
                  }}
                  className="h-7 rounded border px-1.5 text-[10.5px] max-w-[160px]"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  <option value="">Sustituir con recurso…</option>
                  {availableAssets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({numEs.format(a.durationSec)}s)
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => onEditClipEffects(selectedClip.id)}
                className="h-7 px-2.5 rounded border text-[11px] font-bold flex items-center gap-1"
                style={{
                  backgroundColor: THEME.accentTint,
                  borderColor: THEME.accentPrimary,
                  color: THEME.accentLight,
                }}
              >
                <Activity size={12} />
                <span>
                  Editar FX del clip (
                  {countActiveEffectModules(
                    selectedClip.effectChain,
                    selectedClip.bypassEffects,
                  )}
                  )
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onChangeProject(
                    updateClip(project, selectedClip.id, {
                      bypassEffects: !selectedClip.bypassEffects,
                    }),
                    'Desactivar o activar efectos del clip',
                  );
                  gameAudio.playCrispClick();
                }}
                className="h-7 px-2 rounded border text-[10.5px] font-mono"
                style={{
                  backgroundColor: selectedClip.bypassEffects
                    ? 'rgba(201, 162, 91, 0.16)'
                    : THEME.bgSurface,
                  borderColor: selectedClip.bypassEffects
                    ? THEME.warningAmber
                    : THEME.borderSubtle,
                  color: selectedClip.bypassEffects
                    ? THEME.warningAmber
                    : THEME.textSecondary,
                }}
              >
                {selectedClip.bypassEffects ? 'Efectos desactivados' : 'Desactivar efectos'}
              </button>
            </div>
          </>
        ) : selectedTrack ? (
          <>
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <span
                className="text-[10px] font-mono uppercase font-bold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: TRACK_TYPE_META[selectedTrack.type].tint,
                  color: TRACK_TYPE_META[selectedTrack.type].light,
                }}
              >
                Pista · {TRACK_TYPE_META[selectedTrack.type].label}
              </span>
              <span className="font-bold">{selectedTrack.name}</span>
              <span
                className="text-[10.5px] font-mono"
                style={{ color: THEME.textSecondary }}
              >
                Vol{' '}
                {selectedTrack.volumeDb > 0
                  ? `+${selectedTrack.volumeDb.toFixed(1)}`
                  : selectedTrack.volumeDb.toFixed(1)}{' '}
                dB · Pan{' '}
                {Math.abs(selectedTrack.pan) < 0.04
                  ? 'Centro'
                  : selectedTrack.pan < 0
                    ? `Izq ${Math.round(-selectedTrack.pan * 100)}%`
                    : `Der ${Math.round(selectedTrack.pan * 100)}%`}{' '}
                · {selectedTrack.automation.length} nodo(s) auto
              </span>
              {lastMixResult && (
                <span
                  className="text-[10px] font-mono px-2 py-0.5 rounded border"
                  style={{
                    backgroundColor: THEME.accentTint,
                    borderColor: THEME.accentPrimary,
                    color: THEME.accentLight,
                  }}
                >
                  Última mezcla: {lastMixResult.wavFilename} (
                  {intEs.format(lastMixResult.verification.sampleCount)}{' '}
                  muestras · OK)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {selectedTrack.automation.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeProject(
                      clearAutomation(project, selectedTrack.id),
                      'Limpiar automatización de pista',
                    );
                    gameAudio.playCrispClick();
                  }}
                  className="h-7 px-2 rounded border text-[10.5px]"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  Limpiar automatización
                </button>
              )}

              <button
                type="button"
                onClick={() => onEditTrackEffects(selectedTrack.id)}
                className="h-7 px-2.5 rounded border text-[11px] font-bold flex items-center gap-1"
                style={{
                  backgroundColor: THEME.accentTint,
                  borderColor: THEME.accentPrimary,
                  color: THEME.accentLight,
                }}
              >
                <Settings size={12} />
                <span>
                  Editar FX de pista (
                  {countActiveEffectModules(
                    selectedTrack.effectChain,
                    selectedTrack.bypassEffects,
                  )}
                  )
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onChangeProject(
                    updateTrack(project, selectedTrack.id, {
                      bypassEffects: !selectedTrack.bypassEffects,
                    }),
                    'Desactivar o activar efectos de la pista',
                  );
                  gameAudio.playCrispClick();
                }}
                className="h-7 px-2 rounded border text-[10.5px] font-mono"
                style={{
                  backgroundColor: selectedTrack.bypassEffects
                    ? 'rgba(201, 162, 91, 0.16)'
                    : THEME.bgSurface,
                  borderColor: selectedTrack.bypassEffects
                    ? THEME.warningAmber
                    : THEME.borderSubtle,
                  color: selectedTrack.bypassEffects
                    ? THEME.warningAmber
                    : THEME.textSecondary,
                }}
              >
                {selectedTrack.bypassEffects ? 'Efectos desactivados' : 'Desactivar efectos'}
              </button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 text-xs" style={{ color: THEME.textMuted }}>
            <Volume2 size={13} />
            <span>Selecciona una pista o un clip para inspeccionarlo.</span>
          </div>
        )}
      </div>
      )}

      {/* UNIFIED RIGHT-CLICK CONTEXT MENU FOR CLIPS, TRACKS & MARKERS */}
      {contextMenu &&
        (() => {
          let items: StudioContextMenuItem[] = [];
          if (contextMenu.kind === 'clip') {
            const clip = project.clips.find((c) => c.id === contextMenu.clipId);
            if (!clip) return null;
            items = [
              {
                id: 'play',
                label: 'Reproducir desde aquí',
                onSelect: () => {
                  updatePlayheadVisual(clip.startTimeSec);
                  onTogglePlay(clip.startTimeSec);
                },
              },
              {
                id: 'split',
                label: 'Dividir en cursor',
                shortcut: shortcutRegistry.getDisplayLabel('waveform.split'),
                onSelect: () => handleSplitSelectedClip(clip.id),
              },
              {
                id: 'dup',
                label: 'Duplicar clip',
                shortcut: shortcutRegistry.getDisplayLabel('multitrack.duplicate_clip'),
                onSelect: () => handleDuplicateSelectedClip(clip.id),
              },
              { id: 'sep1', separator: true },
              {
                id: 'copy_fx',
                label: 'Copiar FX del clip',
                onSelect: () => {
                  setCopiedFxChain(cloneEffectChainConfig(clip.effectChain));
                  onNotify(`FX copiados desde «${clip.name}».`, 'ok');
                },
              },
              {
                id: 'paste_fx',
                label: 'Pegar FX en el clip',
                disabled: !copiedFxChain,
                onSelect: () => {
                  if (!copiedFxChain) return;
                  onChangeProject(
                    updateClip(project, clip.id, {
                      effectChain: cloneEffectChainConfig(copiedFxChain),
                    }),
                    `Pegar FX en ${clip.name}`,
                  );
                },
              },
              {
                id: 'edit_fx',
                label: 'Editar FX en Diseñador Vocal',
                onSelect: () => onEditClipEffects(clip.id),
              },
              {
                id: 'replace',
                label: 'Sustituir audio del clip…',
                onSelect: () => {
                  replaceTargetClipIdRef.current = clip.id;
                  replaceClipAudioInputRef.current?.click();
                },
              },
              {
                id: 'open_wave',
                label: 'Abrir en Editor de Onda',
                onSelect: () => onOpenClipInWaveform(clip),
              },
              { id: 'sep2', separator: true },
              {
                id: 'del',
                label:
                  selectedClipIds.size > 1
                    ? `Eliminar clips (${selectedClipIds.size})`
                    : 'Eliminar clip',
                shortcut: shortcutRegistry.getDisplayLabel('waveform.delete_selection'),
                danger: true,
                onSelect: () => {
                  if (selectedClipIds.size > 1) {
                    let working = project;
                    for (const cid of selectedClipIds) {
                      working = removeClip(working, cid);
                    }
                    onChangeProject(
                      working,
                      `Eliminar ${selectedClipIds.size} clips`,
                    );
                    setSelectedClipIds(new Set());
                    setSelectedClipId(null);
                  } else {
                    handleDeleteSelectedClip(clip.id);
                  }
                },
              },
            ];
          } else if (contextMenu.kind === 'track') {
            const trk = project.tracks.find((t) => t.id === contextMenu.trackId);
            if (!trk) return null;
            items = [
              {
                id: 'edit_fx',
                label: 'Editar FX en Diseñador Vocal',
                onSelect: () => onEditTrackEffects(trk.id),
              },
              {
                id: 'copy_fx',
                label: 'Copiar cadena FX de pista',
                onSelect: () => {
                  setCopiedFxChain(cloneEffectChainConfig(trk.effectChain));
                  onNotify(`FX copiados desde «${trk.name}».`, 'ok');
                },
              },
              {
                id: 'paste_fx',
                label: 'Pegar cadena FX en pista',
                disabled: !copiedFxChain,
                onSelect: () => {
                  if (!copiedFxChain) return;
                  onChangeProject(
                    updateTrack(project, trk.id, {
                      effectChain: cloneEffectChainConfig(copiedFxChain),
                    }),
                    `Pegar FX en ${trk.name}`,
                  );
                },
              },
              { id: 'sep1', separator: true },
              {
                id: 'rename',
                label: 'Renombrar pista',
                onSelect: () => {
                  setEditingTrackNameId(trk.id);
                  setTrackNameDraft(trk.name);
                },
              },
              {
                id: 'dup_trk',
                label: 'Duplicar pista',
                onSelect: () => {
                  const { project: next, track: copy } = createTrack(
                    project,
                    trk.type,
                    `${trk.name} (Copia)`,
                  );
                  onChangeProject(
                    updateTrack(next, copy.id, {
                      volumeDb: trk.volumeDb,
                      pan: trk.pan,
                      color: trk.color,
                      effectChain: cloneEffectChainConfig(trk.effectChain),
                    }),
                    `Duplicar pista ${trk.name}`,
                  );
                },
              },
              {
                id: 'del_trk',
                label: 'Eliminar pista',
                danger: true,
                disabled: project.tracks.length <= 1,
                onSelect: () => handleDeleteTrack(trk.id),
              },
            ];
          } else {
            const marker = project.markers.find(
              (m) => m.id === contextMenu.markerId,
            );
            if (!marker) return null;
            items = [
              {
                id: 'rename_mk',
                label: 'Renombrar marcador en línea',
                onSelect: () => {
                  setRenamingMarkerId(marker.id);
                  setMarkerNameDraft(marker.label);
                },
              },
              {
                id: 'goto_mk',
                label: `Ir al marcador (${formatTimecodeMs(marker.timeSec)})`,
                onSelect: () => {
                  updatePlayheadVisual(marker.timeSec);
                  onSeek(marker.timeSec);
                },
              },
              { id: 'sep1', separator: true },
              {
                id: 'del_mk',
                label: 'Eliminar marcador',
                danger: true,
                onSelect: () =>
                  onChangeProject(
                    removeMultitrackMarker(project, marker.id),
                    'Eliminar marcador',
                  ),
              },
            ];
          }

          return (
            <StudioContextMenu
              open
              x={contextMenu.x}
              y={contextMenu.y}
              items={items}
              ariaLabel="Opciones de multipista"
              onClose={() => setContextMenu(null)}
            />
          );
        })()}
    </div>
  );
});
MultitrackWorkspace.displayName = 'MultitrackWorkspace';
