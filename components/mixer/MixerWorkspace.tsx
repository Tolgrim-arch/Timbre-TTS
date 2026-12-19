import {
  Activity,
  Pause,
  Play,
  RotateCw,
  Shield,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bs1770ComplianceReport,
  EffectChainConfig,
  LOUDNESS_TARGET_PRESETS,
  MixerMetersSnapshot,
  MultitrackLoudnessAnalysisResult,
  MultitrackMixdownMasteringOptions,
  MultitrackMixdownResult,
  MultitrackProject,
  MultitrackTrack,
  TRACK_COLOR_PALETTE,
  TRACK_TYPE_META,
  TrackType,
  addClipFromAsset,
  cloneEffectChainConfig,
  countActiveEffectModules,
  createDefaultEffectChainConfig,
  createTrack,
  getAudioCore,
  getClipEndSec,
  isTrackAudible,
  removeTrack,
  resolveTrackColorSwatch,
  updateMasterChannel,
  updateMasterLoudness,
  updateTrack,
  verifyBs1770Compliance,
} from '../../audio/core';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import type { MasteringPreset } from '../../presets';
import { isTextEditingTarget, shortcutRegistry } from '../../shortcuts/shortcutRegistry';
import { clamp, gameAudio } from '../../utils/helper';
import {
  StudioContextMenu,
  StudioContextMenuItem,
  StudioMoreMenu,
} from '../ui';
import { RotaryKnob } from '../voiceDesigner/RotaryKnob';
import { ChannelLevelMeter } from './ChannelLevelMeter';
import { VerticalStudioFader } from './VerticalStudioFader';

export interface MixerWorkspaceProps {
  project: MultitrackProject;
  /** Collapsible bottom console drawer mode inside `Editar audio` (no duplicate transport bar). */
  embedded?: boolean;
  panelHeightPx?: number;
  onClose?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  isPlaying: boolean;
  loopEnabled: boolean;
  masteringOptions?: MultitrackMixdownMasteringOptions;
  masteringPresets: MasteringPreset[];
  activeMasteringPresetId: string;
  shortcutsDisabled?: boolean;
  onChangeProject: (
    next: MultitrackProject,
    undoLabel?: string,
    liveOnly?: boolean,
  ) => void;
  onUndo: () => void;
  onRedo: () => void;
  onTogglePlay: (fromSec?: number) => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onEditTrackEffects: (trackId: string) => void;
  onEditMasterEffects: () => void;
  onApplyMasteringPreset: (preset: MasteringPreset) => void;
  onOpenMultitrack: () => void;
  onMixdownCompleted?: (result: MultitrackMixdownResult) => void;
  onNotify: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}

const num1 = new Intl.NumberFormat('es', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const num2 = new Intl.NumberFormat('es', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const intEs = new Intl.NumberFormat('es', { maximumFractionDigits: 0 });

function formatTimecodeMs(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function formatLufs(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '−∞';
  return num1.format(val);
}

function formatDbfs(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= -80) {
    return '−∞';
  }
  return `${val > 0 ? '+' : ''}${num1.format(val)}`;
}

function formatSignedDb(val: number): string {
  if (!Number.isFinite(val)) return '0,0 dB';
  return `${val > 0 ? '+' : ''}${num1.format(val)} dB`;
}

function formatPanLabel(pan: number): string {
  if (Math.abs(pan) < 0.03) return 'C';
  return pan < 0
    ? `L ${Math.round(-pan * 100)}`
    : `R ${Math.round(pan * 100)}`;
}

export const MixerWorkspace: React.FC<MixerWorkspaceProps> = ({
  project,
  embedded = false,
  panelHeightPx = 292,
  onClose,
  canUndo,
  canRedo,
  isPlaying,
  loopEnabled,
  masteringOptions,
  masteringPresets,
  activeMasteringPresetId,
  shortcutsDisabled = false,
  onChangeProject,
  onUndo,
  onRedo,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onEditTrackEffects,
  onEditMasterEffects,
  onApplyMasteringPreset,
  onOpenMultitrack,
  onMixdownCompleted,
  onNotify,
}) => {
  const { t, tr } = useI18n();
  const audioCore = getAudioCore();
  const isCompactDrawer = Boolean(embedded && panelHeightPx < 400);
  const stripFaderHeight = embedded
    ? clamp(Math.round(panelHeightPx - 196), 80, 154)
    : 154;
  const masterFaderHeight = embedded
    ? clamp(Math.round(panelHeightPx - 186), 80, 164)
    : 164;
  const projectRef = useRef(project);
  projectRef.current = project;

  const [selectedTrackId, setSelectedTrackId] = useState<string>(
    () => project.tracks[0]?.id ?? '',
  );
  const [editingTrackNameId, setEditingTrackNameId] = useState<string | null>(
    null,
  );
  const [trackNameDraft, setTrackNameDraft] = useState('');
  const [colorPickerTrackId, setColorPickerTrackId] = useState<string | null>(
    null,
  );
  const [isAnalyzingLoudness, setIsAnalyzingLoudness] = useState(false);
  const [loudnessAnalysis, setLoudnessAnalysis] =
    useState<MultitrackLoudnessAnalysisResult | null>(null);
  const [complianceReport, setComplianceReport] =
    useState<Bs1770ComplianceReport | null>(null);
  const [isExportingMix, setIsExportingMix] = useState(false);
  const [lastMixResult, setLastMixResult] =
    useState<MultitrackMixdownResult | null>(null);
  const [showLoudnessDrawerMobile, setShowLoudnessDrawerMobile] =
    useState(false);
  const [copiedFxChain, setCopiedFxChain] = useState<EffectChainConfig | null>(
    null,
  );
  const [stripContextMenu, setStripContextMenu] = useState<{
    track: MultitrackTrack;
    x: number;
    y: number;
  } | null>(null);

  const importAudioInputRef = useRef<HTMLInputElement>(null);
  const timecodeRef = useRef<HTMLSpanElement>(null);

  // Real metering snapshot polled from MultitrackEngine (ZERO fake idle values!)
  const [meters, setMeters] = useState<MixerMetersSnapshot>(() =>
    audioCore.multitrack.getMixerMetersSnapshot(project),
  );

  // Poll real AnalyserNode levels ONLY at 30 FPS while playing, and read one honest idle snapshot when stopped
  useEffect(() => {
    const syncOnce = () => {
      setMeters(audioCore.multitrack.getMixerMetersSnapshot(projectRef.current));
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecodeMs(
          audioCore.multitrack.getCurrentTimeSec(),
        );
      }
    };
    syncOnce();
    if (!isPlaying) return;

    let rafId = 0;
    let lastDrawMs = 0;
    const tick = (nowMs: number) => {
      if (timecodeRef.current) {
        timecodeRef.current.textContent = formatTimecodeMs(
          audioCore.multitrack.getCurrentTimeSec(),
        );
      }
      if (nowMs - lastDrawMs >= 33) {
        lastDrawMs = nowMs;
        setMeters(
          audioCore.multitrack.getMixerMetersSnapshot(projectRef.current),
        );
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioCore.multitrack, project.tracks.length]);

  // Keep selectedTrackId valid
  useEffect(() => {
    if (
      project.tracks.length > 0 &&
      !project.tracks.some((t) => t.id === selectedTrackId)
    ) {
      setSelectedTrackId(project.tracks[0].id);
    }
  }, [project.tracks, selectedTrackId]);

  // Configurable keyboard shortcuts via unified shortcutRegistry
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
      if (!e.repeat && shortcutRegistry.matches(e, 'transport.play_pause')) {
        e.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsDisabled, onUndo, onRedo, onTogglePlay]);

  const anyTrackSolo = useMemo(
    () => project.tracks.some((t) => t.solo),
    [project.tracks],
  );
  const anyTrackMuted = useMemo(
    () => project.tracks.some((t) => t.muted),
    [project.tracks],
  );
  const anyClipped = useMemo(
    () =>
      meters.master.clipped ||
      Object.values(meters.tracks).some((t) => t.clipped),
    [meters],
  );

  // --- ACTIONS ---
  const handleAddTrack = useCallback(
    (type: TrackType) => {
      const { project: next, track } = createTrack(project, type);
      onChangeProject(next, `Añadir pista ${TRACK_TYPE_META[type].label}`);
      setSelectedTrackId(track.id);
      gameAudio.playCrispClick();
    },
    [project, onChangeProject],
  );

  const handleImportAudioFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files);
      if (arr.length === 0) return;
      const targetId = selectedTrackId || project.tracks[0]?.id;
      if (!targetId) return;

      let working = projectRef.current;
      let cursorSec = 0;
      for (const c of working.clips) {
        if (c.trackId === targetId) {
          cursorSec = Math.max(cursorSec, getClipEndSec(c) + 0.15);
        }
      }
      let added = 0;
      for (const file of arr) {
        try {
          const asset = await audioCore.buffers.importFromFile(file);
          const { project: updated, clip } = addClipFromAsset(
            working,
            targetId,
            asset,
            cursorSec,
            { sourceOrigin: 'imported' },
          );
          working = updated;
          cursorSec = getClipEndSec(clip) + 0.15;
          added += 1;
        } catch (err) {
          onNotify(
            err instanceof Error
              ? err.message
              : `No se pudo decodificar «${file.name}».`,
            'err',
          );
        }
      }
      if (added > 0) {
        onChangeProject(working, `Importar ${added} clip(s) desde Mezclador`);
        gameAudio.playConfirmSelect();
        onNotify(
          `${added} archivo(s) importado(s) en la pista seleccionada.`,
          'ok',
        );
      }
    },
    [selectedTrackId, project.tracks, audioCore.buffers, onChangeProject, onNotify],
  );

  const handleClearAllMuteSolo = useCallback(() => {
    const next: MultitrackProject = {
      ...project,
      tracks: project.tracks.map((t) => ({ ...t, muted: false, solo: false })),
      version: project.version + 1,
    };
    onChangeProject(next, 'Quitar silencio y solo');
    gameAudio.playCrispClick();
  }, [project, onChangeProject]);

  const handleClearClipIndicators = useCallback(
    (target: 'all' | 'master' | string = 'all') => {
      audioCore.multitrack.clearClipIndicators(target);
      setMeters(audioCore.multitrack.getMixerMetersSnapshot(projectRef.current));
      gameAudio.playCrispClick();
    },
    [audioCore.multitrack],
  );

  const handleToggleTrackEffectModule = useCallback(
    (track: MultitrackTrack, moduleId: string) => {
      const nextChain = {
        ...track.effectChain,
        modules: track.effectChain.modules.map((m) =>
          m.id === moduleId && m.availability === 'implemented'
            ? { ...m, enabled: !m.enabled }
            : m,
        ),
      };
      onChangeProject(
        updateTrack(project, track.id, { effectChain: nextChain }),
        `Alternar inserto en ${track.name}`,
      );
      gameAudio.playCrispClick();
    },
    [project, onChangeProject],
  );

  const handleToggleMasterEffectModule = useCallback(
    (moduleId: string) => {
      const nextChain = {
        ...project.master.effectChain,
        modules: project.master.effectChain.modules.map((m) =>
          m.id === moduleId && m.availability === 'implemented'
            ? { ...m, enabled: !m.enabled }
            : m,
        ),
      };
      onChangeProject(
        updateMasterChannel(project, { effectChain: nextChain }),
        'Alternar inserto en Canal Master',
      );
      gameAudio.playCrispClick();
    },
    [project, onChangeProject],
  );

  const handleAnalyzeMixLoudness = useCallback(async () => {
    if (isAnalyzingLoudness) return;
    setIsAnalyzingLoudness(true);
    try {
      const sr = masteringOptions?.sampleRate ?? 48000;
      const result = await audioCore.multitrack.analyzeProjectLoudness(
        projectRef.current,
        sr,
      );
      setLoudnessAnalysis(result);
      const nextProj = updateMasterLoudness(projectRef.current, {
        computedGainDb: result.suggestedGainDb,
        measuredPreLufs: result.before.integratedLufs,
        measuredPostLufs: result.afterProjected.integratedLufs,
        measuredTruePeakDbtp: Number.isFinite(result.afterProjected.truePeakDbtp)
          ? result.afterProjected.truePeakDbtp
          : null,
      });
      onChangeProject(nextProj, undefined, true);
      gameAudio.playConfirmSelect();
      onNotify(
        result.before.integratedLufs !== null
          ? `Análisis BS.1770 completado: ${formatLufs(result.before.integratedLufs)} LUFS · Ajuste proyectado ${formatSignedDb(result.suggestedGainDb)}.`
          : 'Análisis BS.1770 completado: señal por debajo de la puerta absoluta (−70 LKFS).',
        'ok',
      );
    } catch (err) {
      gameAudio.playErrorBuzz();
      onNotify(
        err instanceof Error
          ? err.message
          : 'No se pudo analizar la sonoridad de la mezcla.',
        'err',
      );
    } finally {
      setIsAnalyzingLoudness(false);
    }
  }, [isAnalyzingLoudness, masteringOptions?.sampleRate, audioCore.multitrack, onChangeProject, onNotify]);

  const handleRunComplianceCheck = useCallback(() => {
    const report = verifyBs1770Compliance();
    setComplianceReport(report);
    gameAudio.playConfirmSelect();
    onNotify(
      report.passed
        ? `Calibración ITU-R BS.1770-4 verificada (error máx. ${num2.format(report.maxAbsErrorLu)} LU).`
        : 'Alguna prueba de calibración superó la tolerancia.',
      report.passed ? 'ok' : 'warn',
    );
  }, [onNotify]);

  const handleExportMixdown = useCallback(async () => {
    if (isExportingMix) return;
    setIsExportingMix(true);
    try {
      const result = await audioCore.multitrack.renderMultitrackMixdown(
        projectRef.current,
        {
          mastering: masteringOptions,
          triggerDownload: true,
        },
      );
      setLastMixResult(result);
      if (result.loudnessBefore && result.loudnessAfter) {
        setLoudnessAnalysis({
          before: result.loudnessBefore,
          afterProjected: result.loudnessAfter,
          suggestedGainDb: result.appliedNormalizationGainDb ?? 0,
          projectedLimiterGrDb: result.maxLimiterGrDb ?? 0,
          analyzedAt: Date.now(),
        });
      }
      onMixdownCompleted?.(result);
      gameAudio.playConfirmSelect();
      onNotify(
        `Mezcla exportada (${result.wavFilename} · ${formatLufs(result.loudnessAfter?.integratedLufs)} LUFS · ${formatDbfs(result.loudnessAfter?.truePeakDbtp)} dBTP).`,
        'ok',
      );
    } catch (err) {
      gameAudio.playErrorBuzz();
      onNotify(
        err instanceof Error
          ? err.message
          : 'Error al exportar la mezcla WAV.',
        'err',
      );
    } finally {
      setIsExportingMix(false);
    }
  }, [isExportingMix, audioCore.multitrack, masteringOptions, onMixdownCompleted, onNotify]);

  const loudnessCfg = project.master.loudness;
  const masterActiveModules = useMemo(
    () =>
      project.master.effectChain.modules.filter(
        (m) => m.availability === 'implemented' && m.enabled,
      ),
    [project.master.effectChain.modules],
  );
  const masterFxCount = countActiveEffectModules(
    project.master.effectChain,
    project.master.bypassEffects,
  );
  const masterPeakMax = Math.max(
    meters.master.peakLeftDbfs,
    meters.master.peakRightDbfs,
  );
  const limiterGrAbs = Math.max(0, -(meters.master.limiterGrDb || 0));

  const renderLoudnessPanelContent = () => (
    <div className="flex flex-col gap-2.5 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Activity size={13} style={{ color: THEME.accentLight }} />
          <span
            className="text-[11px] font-bold uppercase tracking-wider truncate"
            style={{ color: THEME.textPrimary }}
          >
            {t('edit.mixer.loudnessTitle')}
          </span>
        </div>
        <button
          type="button"
          title={tr('Reiniciar acumulador Integrado (I) y retención de picos', 'Reset integrated meter and peak hold')}
          onClick={() => {
            audioCore.multitrack.resetLoudnessMeter();
            setMeters(audioCore.multitrack.getMixerMetersSnapshot(projectRef.current));
            gameAudio.playCrispClick();
          }}
          className="px-1.5 py-0.5 rounded border text-[10px] font-mono flex items-center gap-1 hover:opacity-90"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.borderSubtle,
            color: THEME.textSecondary,
          }}
        >
          <RotateCw size={10} />
          <span>{t('common.reset')}</span>
        </button>
      </div>

      {/* Flat Live vs Idle Readout Grid (zero box-inside-box) */}
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 font-mono">
          <div className="flex flex-col">
            <span className="text-[11px] font-sans" style={{ color: '#7D8694' }}>
              {t('edit.mixer.momentary')}
            </span>
            <span
              className="text-[15px] font-medium"
              style={{
                color: meters.master.momentaryLufs !== null ? THEME.accentLight : '#8A93A0',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatLufs(meters.master.momentaryLufs)}{' '}
              <span className="text-[10.5px] font-normal text-[#7D8694]">LUFS</span>
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[11px] font-sans" style={{ color: '#7D8694' }}>
              {t('edit.mixer.shortTerm')}
            </span>
            <span
              className="text-[15px] font-medium"
              style={{
                color: meters.master.shortTermLufs !== null ? '#E6EAEF' : '#8A93A0',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatLufs(meters.master.shortTermLufs)}{' '}
              <span className="text-[10.5px] font-normal text-[#7D8694]">LUFS</span>
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[11px] font-sans" style={{ color: '#7D8694' }}>
              {t('edit.mixer.integrated')}
            </span>
            <span
              className="text-[15px] font-medium"
              style={{
                color:
                  (meters.master.integratedLufs ??
                    loudnessAnalysis?.before.integratedLufs ??
                    null) !== null
                    ? THEME.accentLight
                    : '#8A93A0',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatLufs(
                meters.master.integratedLufs ??
                  loudnessAnalysis?.before.integratedLufs,
              )}{' '}
              <span className="text-[10.5px] font-normal text-[#7D8694]">LUFS</span>
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[11px] font-sans" style={{ color: '#7D8694' }}>
              {t('edit.mixer.lra')}
            </span>
            <span
              className="text-[15px] font-medium"
              style={{ color: '#C6CDD5', fontVariantNumeric: 'tabular-nums' }}
            >
              {loudnessAnalysis
                ? num1.format(loudnessAnalysis.before.lraLu)
                : '0,0'}{' '}
              <span className="text-[10.5px] font-normal text-[#7D8694]">LU</span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-4 font-mono text-[12px]">
          <div className="flex items-center justify-between" title="Pico verdadero (dBTP): nivel máximo real entre muestras digitales">
            <span className="font-sans text-[11.5px]" style={{ color: '#7D8694' }}>True Peak</span>
            <span
              style={{
                color:
                  (Number.isFinite(meters.master.truePeakDbtp)
                    ? meters.master.truePeakDbtp
                    : loudnessAnalysis?.before.truePeakDbtp ?? -Infinity) >
                  loudnessCfg.peakCeilingDb + 0.05
                    ? THEME.dangerRed
                    : '#C6CDD5',
              }}
            >
              {formatDbfs(
                Number.isFinite(meters.master.truePeakDbtp)
                  ? meters.master.truePeakDbtp
                  : loudnessAnalysis?.before.truePeakDbtp,
              )}
            </span>
          </div>
          <div className="flex items-center justify-between" title={t('edit.mixer.maxLevel')}>
            <span className="font-sans text-[11.5px]" style={{ color: '#7D8694' }}>{t('edit.mixer.maxLevel')}</span>
            <span
              style={{
                color: masterPeakMax >= -0.1 ? THEME.dangerRed : '#C6CDD5',
              }}
            >
              {formatDbfs(
                Number.isFinite(masterPeakMax)
                  ? masterPeakMax
                  : loudnessAnalysis?.before.samplePeakDbfs,
              )}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={isAnalyzingLoudness || project.clips.length === 0}
          onClick={() => void handleAnalyzeMixLoudness()}
          className="w-full py-2 px-3 rounded-[4px] text-[12.5px] font-medium text-[#ECEFF3] hover:bg-[#222830] disabled:opacity-40 cursor-pointer transition-colors"
          style={{ backgroundColor: '#1B1F25' }}
        >
          {isAnalyzingLoudness
            ? t('edit.mixer.analyzing')
            : t('edit.mixer.analyze')}
        </button>

        {loudnessAnalysis && (
          <div
            className="rounded border px-2 py-1.5 text-[10px] font-mono flex flex-col gap-0.5"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderStrong,
              color: THEME.textSecondary,
            }}
          >
            <div className="flex justify-between">
              <span>Entrada medida:</span>
              <span style={{ color: THEME.textPrimary }}>
                {formatLufs(loudnessAnalysis.before.integratedLufs)} LUFS ·{' '}
                {formatDbfs(loudnessAnalysis.before.truePeakDbtp)} dBTP
              </span>
            </div>
            <div className="flex justify-between">
              <span>Ajuste normalización:</span>
              <span style={{ color: THEME.accentLight }}>
                {formatSignedDb(loudnessAnalysis.suggestedGainDb)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Salida proyectada:</span>
              <span style={{ color: THEME.accentLight }}>
                {formatLufs(loudnessAnalysis.afterProjected.integratedLufs)} LUFS ·{' '}
                {formatDbfs(loudnessAnalysis.afterProjected.truePeakDbtp)} dBTP
              </span>
            </div>
            {loudnessAnalysis.projectedLimiterGrDb > 0.05 && (
              <div className="flex justify-between">
                <span>GR máx. limitador:</span>
                <span style={{ color: THEME.warningAmber }}>
                  −{num1.format(loudnessAnalysis.projectedLimiterGrDb)} dB
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Loudness Normalization Controls (flat open group) */}
      <div className="pt-3 flex flex-col gap-2.5">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="font-medium text-[13px]" style={{ color: '#E6EAEF' }}>
            {t('edit.mixer.lufsNorm')}
          </span>
          <input
            type="checkbox"
            checked={loudnessCfg.normalizationEnabled}
            onChange={(e) => {
              onChangeProject(
                updateMasterLoudness(project, {
                  normalizationEnabled: e.target.checked,
                }),
                'Alternar normalización LUFS',
              );
              gameAudio.playCrispClick();
            }}
            className="w-4 h-4 cursor-pointer"
            style={{ accentColor: THEME.accentPrimary }}
          />
        </label>

        <div className="grid grid-cols-2 gap-1">
          {LOUDNESS_TARGET_PRESETS.map((std) => {
            const active = Math.abs(loudnessCfg.targetLufs - std.targetLufs) < 0.2;
            return (
              <button
                key={std.id}
                type="button"
                title={std.description}
                onClick={() => {
                  onChangeProject(
                    updateMasterLoudness(project, {
                      targetLufs: std.targetLufs,
                      peakCeilingDb: std.recommendedCeilingDb,
                      normalizationEnabled: true,
                    }),
                    `Estándar ${std.shortLabel}`,
                  );
                  gameAudio.playCrispClick();
                }}
                className="px-2 py-1 rounded-[4px] text-[11.5px] font-mono text-center hover:bg-[#1E2228] cursor-pointer"
                style={{
                  backgroundColor: active ? '#212A24' : 'transparent',
                  color: active ? THEME.accentLight : '#9BA4AE',
                }}
              >
                {std.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10.5px] font-mono">
            <span style={{ color: THEME.textSecondary }}>Objetivo</span>
            <span style={{ color: THEME.accentLight }}>
              {num1.format(loudnessCfg.targetLufs)} LUFS
            </span>
          </div>
          <input
            type="range"
            aria-label="Sonoridad objetivo en LUFS"
            min={-30}
            max={-6}
            step={0.5}
            value={loudnessCfg.targetLufs}
            onChange={(e) =>
              onChangeProject(
                updateMasterLoudness(project, {
                  targetLufs: Number(e.target.value),
                }),
                undefined,
                true,
              )
            }
            className="w-full h-1.5 cursor-pointer"
            style={{ accentColor: THEME.accentPrimary }}
          />
        </div>
      </div>

      {/* Peak / True Peak Brickwall Limiter Controls (flat) */}
      <div className="pt-3 flex flex-col gap-2.5">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="font-medium text-[13px] flex items-center gap-1.5" style={{ color: '#E6EAEF' }}>
            <Shield size={13} style={{ color: loudnessCfg.peakLimiterEnabled ? THEME.warningAmber : '#8A93A0' }} />
            <span>{t('edit.mixer.limiterTitle')}</span>
          </span>
          <input
            type="checkbox"
            checked={loudnessCfg.peakLimiterEnabled}
            onChange={(e) => {
              onChangeProject(
                updateMasterLoudness(project, {
                  peakLimiterEnabled: e.target.checked,
                }),
                'Alternar limitador de picos Master',
              );
              gameAudio.playCrispClick();
            }}
            className="w-4 h-4 cursor-pointer"
            style={{ accentColor: THEME.warningAmber }}
          />
        </label>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10.5px] font-mono">
            <span style={{ color: THEME.textSecondary }}>Techo máximo</span>
            <span style={{ color: THEME.warningAmber }}>
              {num1.format(loudnessCfg.peakCeilingDb)} dBTP
            </span>
          </div>
          <input
            type="range"
            aria-label="Techo del limitador de picos en dBTP"
            min={-6.0}
            max={-0.1}
            step={0.1}
            value={loudnessCfg.peakCeilingDb}
            onChange={(e) =>
              onChangeProject(
                updateMasterLoudness(project, {
                  peakCeilingDb: Number(e.target.value),
                }),
                undefined,
                true,
              )
            }
            className="w-full h-1.5 cursor-pointer"
            style={{ accentColor: THEME.warningAmber }}
          />
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10.5px] font-mono">
            <span style={{ color: THEME.textSecondary }}>Relajación</span>
            <span style={{ color: THEME.textPrimary }}>
              {Math.round(loudnessCfg.limiterReleaseMs)} ms
            </span>
          </div>
          <input
            type="range"
            aria-label="Tiempo de relajación del limitador en ms"
            min={10}
            max={300}
            step={5}
            value={loudnessCfg.limiterReleaseMs}
            onChange={(e) =>
              onChangeProject(
                updateMasterLoudness(project, {
                  limiterReleaseMs: Number(e.target.value),
                }),
                undefined,
                true,
              )
            }
            className="w-full h-1.5 cursor-pointer"
            style={{ accentColor: THEME.warningAmber }}
          />
        </div>
      </div>

      {/* Synced Mastering Preset Selector */}
      <div className="pt-3 flex flex-col gap-1.5">
        <span className="text-[12.5px] font-medium" style={{ color: '#9BA4AE' }}>
          {t('edit.mixer.mastering')}
        </span>
        <select
          aria-label="Preajuste de masterización en Mezclador"
          value={activeMasteringPresetId}
          onChange={(e) => {
            const found = masteringPresets.find((m) => m.id === e.target.value);
            if (found) onApplyMasteringPreset(found);
          }}
          className="w-full rounded-[4px] px-2.5 py-1.5 text-[12.5px]"
          style={{
            backgroundColor: '#1B1F25',
            color: '#E6EAEF',
          }}
        >
          {masteringPresets.map((mp) => (
            <option key={mp.id} value={mp.id}>
              {mp.name}
            </option>
          ))}
        </select>
      </div>

      {/* Deterministic BS.1770 Calibration Verification */}
      <div className="pt-2 flex flex-col gap-2">
        <button
          type="button"
          onClick={handleRunComplianceCheck}
          className="w-full py-1.5 px-2.5 rounded-[4px] text-[12.5px] font-medium text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] transition-colors cursor-pointer"
        >
          {t('edit.mixer.verifyCalib')}
        </button>

        {complianceReport && (
          <div className="flex flex-col gap-1 font-mono text-[9.5px]">
            <div className="flex items-center justify-between">
              <span
                className="font-bold"
                style={{
                  color: complianceReport.passed
                    ? THEME.accentLight
                    : THEME.dangerRed,
                }}
              >
                {complianceReport.passed
                  ? 'Calibración verificada'
                  : 'Fuera de tolerancia'}
              </span>
              <span style={{ color: THEME.textMuted }}>
                Δ máx {num2.format(complianceReport.maxAbsErrorLu)} LU
              </span>
            </div>
            {complianceReport.cases.map((c) => (
              <div
                key={c.id}
                className="rounded border px-1.5 py-1 flex flex-col gap-0.5"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: c.passed
                    ? 'rgba(126, 154, 132, 0.35)'
                    : THEME.dangerRed,
                }}
              >
                <span style={{ color: THEME.textSecondary }}>{c.label}</span>
                <div className="flex justify-between">
                  <span style={{ color: THEME.textMuted }}>
                    Esp: {num2.format(c.expectedValue)} {c.unit}
                  </span>
                  <span
                    style={{
                      color: c.passed ? THEME.accentLight : THEME.dangerRed,
                    }}
                  >
                    Med: {num2.format(c.measuredValue)} {c.unit} (
                    {c.delta >= 0 ? '+' : ''}
                    {num2.format(c.delta)})
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {lastMixResult && (
        <div
          className="rounded border px-2 py-1.5 text-[10px] font-mono flex flex-col gap-0.5"
          style={{
            backgroundColor: THEME.accentTint,
            borderColor: THEME.accentPrimary,
            color: THEME.textPrimary,
          }}
        >
          <span className="font-bold" style={{ color: THEME.accentLight }}>
            Última mezcla WAV verificada
          </span>
          <span className="truncate">{lastMixResult.wavFilename}</span>
          <span>
            {intEs.format(lastMixResult.verification.sampleCount)} muestras ·{' '}
            {formatLufs(lastMixResult.loudnessAfter?.integratedLufs)} LUFS ·{' '}
            {formatDbfs(lastMixResult.loudnessAfter?.truePeakDbtp)} dBTP
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden select-none relative"
      style={{ backgroundColor: THEME.bgDeep, color: THEME.textPrimary }}
      onClick={() => {
        if (colorPickerTrackId) setColorPickerTrackId(null);
      }}
    >
      <input
        ref={importAudioInputRef}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm,.aac,.opus"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleImportAudioFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* ================================================================== */}
      {/* CALM MIXER CONSOLE TOOLBAR (slim drawer header when embedded)      */}
      {/* ================================================================== */}
      {embedded ? (
        <div
          className="h-8 px-3 flex items-center justify-between gap-2 shrink-0 border-b"
          style={{
            backgroundColor: 'var(--vf-bg-secondary)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="text-[12px] font-semibold whitespace-nowrap"
              style={{ color: 'var(--vf-text-primary)' }}
            >
              {t('edit.mixer')}
            </span>
            <span
              className="hidden sm:inline text-[11px] font-mono whitespace-nowrap"
              style={{ color: 'var(--vf-text-tertiary)' }}
            >
              {project.tracks.length} {t('common.tracks')}
            </span>
            <StudioMoreMenu
              align="left"
              label={t('edit.addTrack')}
              ariaLabel={t('edit.addTrack')}
              className="!h-6 !px-2 !text-[11.5px]"
              items={(['voice', 'character', 'music', 'sfx'] as TrackType[]).map((t) => ({
                id: `add_${t}`,
                label: `Pista de ${TRACK_TYPE_META[t].label}`,
                onSelect: () => handleAddTrack(t),
              }))}
            />
            <button
              type="button"
              onClick={() => {
                gameAudio.playCrispClick();
                importAudioInputRef.current?.click();
              }}
              className="h-6 px-2 rounded-[5px] text-[11.5px] font-medium text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer whitespace-nowrap"
            >
              + Audio
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {anyClipped && (
              <button
                type="button"
                title="Saturación de audio: baja el volumen para evitar distorsión"
                onClick={() => handleClearClipIndicators('all')}
                className="h-6 px-2 rounded-[5px] text-[11px] font-mono font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--vf-error-soft)',
                  color: 'var(--vf-error)',
                }}
              >
                Limpiar saturación
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowLoudnessDrawerMobile((v) => !v);
                gameAudio.playCrispClick();
              }}
              className="h-6 px-2 rounded-[5px] text-[11.5px] font-medium hover:bg-[var(--vf-bg-elevated)] cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: showLoudnessDrawerMobile ? 'var(--vf-accent-soft)' : 'transparent',
                color: showLoudnessDrawerMobile ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
              }}
            >
              LUFS BS.1770
            </button>

            <StudioMoreMenu
              ariaLabel="Más acciones del mezclador"
              items={[
                {
                  id: 'analyze',
                  label: isAnalyzingLoudness ? 'Analizando sonoridad…' : 'Analizar sonoridad BS.1770',
                  disabled: isAnalyzingLoudness || project.clips.length === 0,
                  onSelect: () => void handleAnalyzeMixLoudness(),
                },
                {
                  id: 'clear_ms',
                  label: 'Quitar silencio y solo',
                  disabled: !anyTrackSolo && !anyTrackMuted,
                  onSelect: handleClearAllMuteSolo,
                },
                {
                  id: 'clear_clip',
                  label: 'Limpiar avisos de saturación',
                  disabled: !anyClipped,
                  onSelect: () => handleClearClipIndicators('all'),
                },
              ]}
            />

            {onClose && (
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  onClose();
                }}
                aria-label={t('edit.hideMixer')}
                title={t('edit.hideMixer')}
                className="h-6 px-2 rounded-[5px] text-[11.5px] font-medium flex items-center gap-1 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer whitespace-nowrap"
              >
                <X size={13} />
                <span className="hidden sm:inline">{t('edit.hideMixer')}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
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
              aria-label={isPlaying ? 'Pausar mezcla' : 'Reproducir mezcla'}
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
                if (timecodeRef.current) {
                  timecodeRef.current.textContent = '00:00.000';
                }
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
                importAudioInputRef.current?.click();
              }}
              className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer whitespace-nowrap"
            >
              + Audio
            </button>

            <StudioMoreMenu
              align="left"
              label="+ Pista"
              ariaLabel="Añadir pista al mezclador"
              items={(['voice', 'character', 'music', 'sfx'] as TrackType[]).map((t) => ({
                id: `add_${t}`,
                label: `Pista de ${TRACK_TYPE_META[t].label}`,
                onSelect: () => handleAddTrack(t),
              }))}
            />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {anyClipped && (
              <button
                type="button"
                title="Saturación de audio: baja el volumen para evitar distorsión"
                onClick={() => handleClearClipIndicators('all')}
                className="px-2.5 py-1.5 rounded-[4px] text-[12px] font-mono font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'rgba(196, 102, 102, 0.16)',
                  color: THEME.dangerRed,
                }}
              >
                Limpiar saturación
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowLoudnessDrawerMobile((v) => !v);
                gameAudio.playCrispClick();
              }}
              className="lg:hidden px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium hover:bg-[#1E2228] cursor-pointer"
              style={{ color: showLoudnessDrawerMobile ? THEME.accentLight : '#A7B0BA' }}
            >
              LUFS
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
              ariaLabel="Más acciones del mezclador"
              items={[
                {
                  id: 'loop',
                  label: loopEnabled ? 'Desactivar repetición' : 'Repetir audio',
                  checked: loopEnabled,
                  onSelect: onToggleLoop,
                },
                {
                  id: 'clear_ms',
                  label: 'Quitar silencio y solo',
                  disabled: !anyTrackSolo && !anyTrackMuted,
                  onSelect: handleClearAllMuteSolo,
                },
                {
                  id: 'clear_clip',
                  label: 'Limpiar avisos de saturación',
                  disabled: !anyClipped,
                  onSelect: () => handleClearClipIndicators('all'),
                },
                { id: 'sep1', separator: true },
                {
                  id: 'mt',
                  label: 'Ir a Multipista',
                  onSelect: onOpenMultitrack,
                },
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

      {/* ================================================================== */}
      {/* MAIN STUDIO CONSOLE BODY: STRIPS + PINNED MASTER + BS.1770 PANEL   */}
      {/* ================================================================== */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* HORIZONTAL SCROLLABLE TRACK CHANNEL STRIPS */}
        <div className="flex-1 min-w-0 min-h-0 overflow-x-auto overflow-y-hidden touch-auto flex items-stretch gap-2 p-2.5">
          {project.tracks.length === 0 ? (
            <div
              className="flex-1 min-w-[260px] border border-dashed p-6 flex flex-col items-center justify-center gap-2.5 text-center text-xs"
              style={{
                borderColor: THEME.borderStrong,
                borderRadius: '3px',
                color: THEME.textSecondary,
              }}
            >
              <span>Aún no hay pistas en el mezclador.</span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddTrack('voice')}
                  className="px-3 py-1.5 font-bold text-xs"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    borderRadius: '2px',
                    color: THEME.bgDeep,
                  }}
                >
                  + Pista de Voz
                </button>
                <button
                  type="button"
                  onClick={() => handleAddTrack('music')}
                  className="px-3 py-1.5 border font-semibold text-xs"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderStrong,
                    borderRadius: '2px',
                    color: THEME.textPrimary,
                  }}
                >
                  + Pista de Música
                </button>
                <button
                  type="button"
                  onClick={onOpenMultitrack}
                  className="px-3 py-1.5 border font-semibold text-xs"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                    borderRadius: '2px',
                    color: THEME.accentLight,
                  }}
                >
                  Ir a Multipista
                </button>
              </div>
            </div>
          ) : (
            project.tracks.map((track) => {
            const swatch = resolveTrackColorSwatch(track.color, track.type);
            const meta = TRACK_TYPE_META[track.type];
            const audible = isTrackAudible(track, project.tracks);
            const isSelected = selectedTrackId === track.id;
            const trackMeter = meters.tracks[track.id];
            const peakDb = trackMeter?.peakDbfs ?? -Infinity;
            const rmsDb = trackMeter?.rmsDbfs ?? -Infinity;
            const holdDb = trackMeter?.peakHoldDbfs ?? -Infinity;
            const clipped = trackMeter?.clipped ?? false;
            const clipCount = trackMeter?.clipCount ?? 0;
            const activeModules = track.effectChain.modules.filter(
              (m) => m.availability === 'implemented' && m.enabled,
            );
            const clipCountOnTrack = project.clips.filter(
              (c) => c.trackId === track.id,
            ).length;

            return (
              <div
                key={track.id}
                onClick={() => setSelectedTrackId(track.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedTrackId(track.id);
                  setStripContextMenu({ track, x: e.clientX, y: e.clientY });
                }}
                className={`${isCompactDrawer ? 'w-[136px]' : 'w-[148px]'} shrink-0 flex flex-col justify-between overflow-y-auto overflow-x-hidden relative transition-colors rounded-[6px]`}
                style={{
                  backgroundColor: isSelected ? '#1D2229' : '#15181C',
                  opacity: audible ? 1 : 0.64,
                }}
              >
                {/* Identifying Thin Top Accent Strip */}
                <div
                  className="h-[2px] w-full shrink-0"
                  style={{ backgroundColor: swatch.hex, opacity: isSelected ? 1 : 0.55 }}
                />

                {/* Top Section: Color Swatch + Type + Editable Name */}
                <div className={`${isCompactDrawer ? 'px-2 pt-1.5 pb-1 gap-1' : 'px-2.5 pt-2.5 pb-1.5 gap-1.5'} flex flex-col shrink-0`}>
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        title="Cambiar color identificativo de pista"
                        onClick={(e) => {
                          e.stopPropagation();
                          setColorPickerTrackId((cur) =>
                            cur === track.id ? null : track.id,
                          );
                          gameAudio.playCrispClick();
                        }}
                        className="w-3.5 h-3.5 rounded-full border shrink-0 hover:scale-110 transition-transform"
                        style={{
                          backgroundColor: swatch.hex,
                          borderColor: THEME.textPrimary,
                        }}
                      />
                      <span
                        className="text-[8.5px] font-mono font-bold px-1 rounded shrink-0"
                        style={{
                          backgroundColor: swatch.tint,
                          color: swatch.light,
                        }}
                      >
                        {meta.shortLabel}
                      </span>
                      <span
                        className="text-[8.5px] font-mono"
                        style={{ color: THEME.textMuted }}
                      >
                        {clipCountOnTrack}c
                      </span>
                    </div>

                    <button
                      type="button"
                      title="Eliminar pista"
                      disabled={project.tracks.length <= 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeProject(
                          removeTrack(project, track.id),
                          `Eliminar pista ${track.name}`,
                        );
                        gameAudio.playCrispClick();
                      }}
                      className="w-4 h-4 rounded text-[11px] leading-none disabled:opacity-25 hover:bg-[#2A2F37]"
                      style={{ color: THEME.textMuted }}
                    >
                      ×
                    </button>
                  </div>

                  {/* Color Swatch Picker Popover */}
                  {colorPickerTrackId === track.id && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="rounded border p-1.5 flex flex-wrap gap-1.5 justify-center"
                      style={{
                        backgroundColor: THEME.bgDeep,
                        borderColor: THEME.borderStrong,
                      }}
                    >
                      {TRACK_COLOR_PALETTE.map((sw) => (
                        <button
                          key={sw.id}
                          type="button"
                          title={sw.label}
                          onClick={() => {
                            onChangeProject(
                              updateTrack(project, track.id, { color: sw.hex }),
                              `Color de pista: ${sw.label}`,
                            );
                            setColorPickerTrackId(null);
                            gameAudio.playCrispClick();
                          }}
                          className="w-4 h-4 rounded-full border"
                          style={{
                            backgroundColor: sw.hex,
                            borderColor:
                              sw.hex.toLowerCase() === track.color.toLowerCase()
                                ? '#FFFFFF'
                                : THEME.bgDeep,
                          }}
                        />
                      ))}
                    </div>
                  )}

                  {/* Editable Track Name */}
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
                        if (e.key === 'Escape') setEditingTrackNameId(null);
                      }}
                      className="w-full text-[11px] px-1 py-0.5 rounded border bg-[#121417]"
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
                      className="text-[11px] font-bold truncate text-left hover:underline"
                      style={{ color: THEME.textPrimary }}
                    >
                      {track.name}
                    </button>
                  )}
                </div>

                {/* Inserts / Track FX Chain Rack */}
                <div className={`${isCompactDrawer ? 'px-2 py-0.5 gap-1' : 'px-2.5 py-2 gap-1.5'} flex flex-col shrink-0`}>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditTrackEffects(track.id);
                        gameAudio.playCrispClick();
                      }}
                      className="text-[9px] font-mono font-semibold hover:underline cursor-pointer truncate"
                      style={{
                        color:
                          activeModules.length > 0 && !track.bypassEffects
                            ? THEME.accentLight
                            : THEME.textSecondary,
                      }}
                    >
                      FX ({activeModules.length})
                    </button>
                    <button
                      type="button"
                      title={
                        track.bypassEffects
                          ? 'Efectos desactivados: pulsa para reactivarlos'
                          : 'Desactivar efectos de esta pista'
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeProject(
                          updateTrack(project, track.id, {
                            bypassEffects: !track.bypassEffects,
                          }),
                          `Desactivar o activar efectos en ${track.name}`,
                        );
                        gameAudio.playCrispClick();
                      }}
                      className="px-1 rounded border text-[8.5px] font-mono font-bold cursor-pointer"
                      style={{
                        backgroundColor: track.bypassEffects
                          ? 'rgba(201, 162, 91, 0.2)'
                          : THEME.bgSurface,
                        borderColor: track.bypassEffects
                          ? THEME.warningAmber
                          : THEME.borderSubtle,
                        color: track.bypassEffects
                          ? THEME.warningAmber
                          : THEME.textSecondary,
                      }}
                    >
                      {track.bypassEffects ? 'NO' : 'SÍ'}
                    </button>
                  </div>

                  {!isCompactDrawer && (
                    <>
                      <div className="flex flex-col gap-0.5 min-h-[42px]">
                        {activeModules.length === 0 ? (
                          <span
                            className="text-[9.5px] italic"
                            style={{ color: THEME.textMuted }}
                          >
                            Sin efectos activos
                          </span>
                        ) : (
                          activeModules.slice(0, 3).map((mod) => (
                            <button
                              key={mod.id}
                              type="button"
                              title={`Desactivar ${mod.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleTrackEffectModule(track, mod.id);
                              }}
                              className="w-full px-1.5 py-0.5 rounded border text-left flex items-center justify-between gap-1 text-[9.5px]"
                              style={{
                                backgroundColor: THEME.bgSurface,
                                borderColor: track.bypassEffects
                                  ? THEME.borderSubtle
                                  : THEME.accentMuted,
                                color: track.bypassEffects
                                  ? THEME.textMuted
                                  : THEME.textPrimary,
                              }}
                            >
                              <span className="truncate">{mod.name}</span>
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: track.bypassEffects
                                    ? THEME.warningAmber
                                    : THEME.accentLight,
                                }}
                              />
                            </button>
                          ))
                        )}
                        {activeModules.length > 3 && (
                          <span
                            className="text-[9px] font-mono text-center"
                            style={{ color: THEME.accentLight }}
                          >
                            +{activeModules.length - 3} módulo(s)
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditTrackEffects(track.id);
                          gameAudio.playCrispClick();
                        }}
                        className="w-full py-0.5 rounded border text-[9.5px] font-semibold hover:opacity-90"
                        style={{
                          backgroundColor:
                            activeModules.length > 0 && !track.bypassEffects
                              ? THEME.accentTint
                              : THEME.bgSurface,
                          borderColor:
                            activeModules.length > 0 && !track.bypassEffects
                              ? THEME.accentPrimary
                              : THEME.borderSubtle,
                          color:
                            activeModules.length > 0 && !track.bypassEffects
                              ? THEME.accentLight
                              : THEME.textSecondary,
                        }}
                      >
                        Editar FX ({activeModules.length})
                      </button>
                    </>
                  )}
                </div>

                {/* Pan + Mute / Solo Console Switches */}
                <div className={`${isCompactDrawer ? 'px-2 py-1 gap-1' : 'px-2.5 py-2 gap-1.5'} flex flex-col items-center shrink-0`}>
                  {isCompactDrawer ? (
                    <div className="w-full flex items-center gap-1 text-[9px] font-mono">
                      <span style={{ color: THEME.textMuted }}>P</span>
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
                        className="flex-1 h-1 cursor-pointer min-w-0"
                        style={{ accentColor: swatch.hex }}
                      />
                      <span className="w-7 text-right shrink-0" style={{ color: THEME.textMuted }}>
                        {formatPanLabel(track.pan).replace(' ', '')}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center">
                      <RotaryKnob
                        label="Paneo"
                        value={Math.round(track.pan * 100)}
                        min={-100}
                        max={100}
                        step={1}
                        defaultValue={0}
                        bipolar
                        size={44}
                        precision={0}
                        onChange={(v) =>
                          onChangeProject(
                            updateTrack(project, track.id, { pan: v / 100 }),
                            undefined,
                            true,
                          )
                        }
                      />
                      <span
                        className="text-[9px] font-mono -mt-0.5"
                        style={{ color: THEME.textMuted }}
                      >
                        {formatPanLabel(track.pan)}
                      </span>
                    </div>
                  )}

                  <div className="w-full grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      title="Silenciar pista"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeProject(
                          updateTrack(project, track.id, {
                            muted: !track.muted,
                          }),
                          `Silenciar ${track.name}`,
                        );
                        gameAudio.playCrispClick();
                      }}
                      className={`${isCompactDrawer ? 'h-5 text-[10px]' : 'h-7 text-[11px]'} rounded border font-mono font-bold cursor-pointer`}
                      style={{
                        backgroundColor: track.muted
                          ? 'rgba(196, 102, 102, 0.28)'
                          : THEME.bgDeep,
                        borderColor: track.muted
                          ? THEME.dangerRed
                          : THEME.borderSubtle,
                        color: track.muted ? THEME.dangerRed : THEME.textSecondary,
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
                          updateTrack(project, track.id, { solo: !track.solo }),
                          `Solo ${track.name}`,
                        );
                        gameAudio.playCrispClick();
                      }}
                      className={`${isCompactDrawer ? 'h-5 text-[10px]' : 'h-7 text-[11px]'} rounded border font-mono font-bold cursor-pointer`}
                      style={{
                        backgroundColor: track.solo
                          ? 'rgba(201, 162, 91, 0.28)'
                          : THEME.bgDeep,
                        borderColor: track.solo
                          ? THEME.warningAmber
                          : THEME.borderSubtle,
                        color: track.solo
                          ? THEME.warningAmber
                          : THEME.textSecondary,
                      }}
                    >
                      S
                    </button>
                  </div>

                  {!isCompactDrawer &&
                    track.type === 'music' &&
                    track.duckingEnabled &&
                    project.ducking.enabled && (
                      <span
                        title="La música baja automáticamente mientras se habla"
                        className="w-full text-center text-[8.5px] font-mono font-bold px-1 py-0.5 rounded border"
                        style={{
                          backgroundColor: 'rgba(201, 162, 91, 0.14)',
                          borderColor: 'rgba(201, 162, 91, 0.45)',
                          color: THEME.warningAmber,
                        }}
                      >
                        REDUCIR MÚSICA
                      </span>
                    )}
                </div>

                {/* Vertical Fader + Real Vertical Signal Meter + Saturation LED */}
                <div className={`flex-1 min-h-0 px-2 ${isCompactDrawer ? 'py-1 gap-1' : 'py-2 gap-1.5'} flex flex-col items-center justify-between`}>
                  {/* Clickable SAT LED & Peak Readout */}
                  <button
                    type="button"
                    title={
                      clipped
                        ? `Saturación de audio: baja el volumen para evitar distorsión (${clipCount} picos). Pulsa para limpiar.`
                        : 'Nivel máximo de audio (sin saturación)'
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      handleClearClipIndicators(track.id);
                    }}
                    className="w-full py-0.5 px-1.5 rounded border flex items-center justify-between font-mono text-[9.5px]"
                    style={{
                      backgroundColor: clipped
                        ? 'rgba(196, 102, 102, 0.28)'
                        : THEME.bgDeep,
                      borderColor: clipped
                        ? THEME.dangerRed
                        : THEME.borderSubtle,
                      color: clipped ? '#F4A6A6' : THEME.textSecondary,
                    }}
                  >
                    <span className="font-bold">
                      {clipped ? 'SAT' : 'MAX'}
                    </span>
                    <span>{formatDbfs(peakDb)}</span>
                  </button>

                  <div className="flex items-start justify-center gap-2">
                    <VerticalStudioFader
                      label={`Fader de ${track.name}`}
                      valueDb={track.volumeDb}
                      accentColor={swatch.hex}
                      muted={!audible}
                      heightPx={stripFaderHeight}
                      onChange={(nextDb) =>
                        onChangeProject(
                          updateTrack(project, track.id, { volumeDb: nextDb }),
                          undefined,
                          true,
                        )
                      }
                      onCommit={() =>
                        onChangeProject(
                          projectRef.current,
                          `Volumen ${track.name}`,
                          false,
                        )
                      }
                    />
                    <ChannelLevelMeter
                      mode="mono"
                      peakLeftDbfs={peakDb}
                      rmsLeftDbfs={rmsDb}
                      peakHoldLeftDbfs={holdDb}
                      heightPx={stripFaderHeight}
                      showScale
                    />
                  </div>
                </div>
              </div>
            );
          })
          )}

          {/* Quick Add Track End Card */}
          <div
            className="w-[104px] shrink-0 border border-dashed p-2 flex flex-col items-center justify-center gap-1.5"
            style={{
              backgroundColor: THEME.bgChrome,
              borderColor: THEME.borderStrong,
              borderRadius: '2px',
            }}
          >
            <span
              className="text-[10px] font-mono uppercase text-center"
              style={{ color: THEME.textMuted }}
            >
              Nueva pista
            </span>
            {(['voice', 'character', 'music', 'sfx'] as TrackType[]).map((t) => {
              const meta = TRACK_TYPE_META[t];
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleAddTrack(t)}
                  className="w-full py-1 rounded border text-[10px] font-semibold hover:opacity-90"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: meta.border,
                    color: meta.light,
                  }}
                >
                  + {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ================================================================ */}
        {/* PINNED RIGHT-SIDE MASTER CHANNEL STRIP                           */}
        {/* ================================================================ */}
        <div
          className="w-[172px] sm:w-[186px] shrink-0 border-l flex flex-col justify-between overflow-y-auto touch-auto"
          style={{
            backgroundColor: 'var(--vf-bg-secondary)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          {/* Subtle Sage Top Line */}
          <div
            className="h-[2px] w-full shrink-0"
            style={{ backgroundColor: THEME.accentPrimary }}
          />

          <div
            className={`${isCompactDrawer ? 'px-2 py-1' : 'px-2.5 py-2'} border-b flex items-center justify-between gap-1 shrink-0`}
            style={{ borderColor: THEME.borderSubtle }}
            title="Controla el volumen y los efectos finales de toda la mezcla"
          >
            <span
              className="text-[10.5px] font-mono font-bold tracking-wider uppercase"
              style={{ color: THEME.accentLight }}
            >
              {t('edit.mixer.masterChannel')}
            </span>
            <span
              className="text-[9px] font-mono px-1 rounded"
              style={{
                backgroundColor: THEME.accentTint,
                color: THEME.accentLight,
              }}
            >
              L / R
            </span>
          </div>

          {/* Master Effects Chain Inserts */}
          <div
            className={`${isCompactDrawer ? 'px-2 py-1 gap-1' : 'px-2.5 py-1.5 gap-1'} border-b flex flex-col shrink-0`}
            style={{
              backgroundColor: '#121519',
              borderColor: THEME.borderSubtle,
            }}
          >
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  onEditMasterEffects();
                  gameAudio.playCrispClick();
                }}
                className="text-[9px] font-mono font-bold hover:underline cursor-pointer"
                style={{ color: THEME.accentLight }}
              >
                FX Master ({masterFxCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeProject(
                    updateMasterChannel(project, {
                      bypassEffects: !project.master.bypassEffects,
                    }),
                    'Alternar efectos Master',
                  );
                  gameAudio.playCrispClick();
                }}
                title={
                  project.master.bypassEffects
                    ? 'Efectos finales desactivados'
                    : 'Desactivar efectos finales'
                }
                className="px-1.5 rounded border text-[8.5px] font-mono font-bold cursor-pointer"
                style={{
                  backgroundColor: project.master.bypassEffects
                    ? 'rgba(201, 162, 91, 0.2)'
                    : THEME.bgSurface,
                  borderColor: project.master.bypassEffects
                    ? THEME.warningAmber
                    : THEME.borderSubtle,
                  color: project.master.bypassEffects
                    ? THEME.warningAmber
                    : THEME.accentLight,
                }}
              >
                {project.master.bypassEffects ? 'NO' : 'SÍ'}
              </button>
            </div>

            {!isCompactDrawer && (
              <>
                <div className="flex flex-col gap-0.5 min-h-[40px]">
                  {masterActiveModules.length === 0 ? (
                    <span
                      className="text-[9.5px] italic"
                      style={{ color: THEME.textMuted }}
                    >
                      Cadena Master limpia
                    </span>
                  ) : (
                    masterActiveModules.slice(0, 3).map((mod) => (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => handleToggleMasterEffectModule(mod.id)}
                        className="w-full px-1.5 py-0.5 rounded border text-left flex items-center justify-between gap-1 text-[9.5px]"
                        style={{
                          backgroundColor: THEME.bgSurface,
                          borderColor: project.master.bypassEffects
                            ? THEME.borderSubtle
                            : THEME.accentPrimary,
                          color: project.master.bypassEffects
                            ? THEME.textMuted
                            : THEME.textPrimary,
                        }}
                      >
                        <span className="truncate">{mod.name}</span>
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: project.master.bypassEffects
                              ? THEME.warningAmber
                              : THEME.accentLight,
                          }}
                        />
                      </button>
                    ))
                  )}
                  {masterActiveModules.length > 3 && (
                    <span
                      className="text-[9px] font-mono text-center"
                      style={{ color: THEME.accentLight }}
                    >
                      +{masterActiveModules.length - 3} módulo(s)
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onEditMasterEffects();
                    gameAudio.playCrispClick();
                  }}
                  className="w-full py-1 rounded border text-[10px] font-bold hover:opacity-95"
                  style={{
                    backgroundColor: THEME.accentTint,
                    borderColor: THEME.accentPrimary,
                    color: THEME.accentLight,
                  }}
                >
                  Editar FX Master ({masterFxCount})
                </button>
              </>
            )}
          </div>

          {/* Master Limiter Quick Strip + Live GR Meter */}
          <div
            className="px-2.5 py-1.5 border-b flex flex-col gap-1 shrink-0"
            style={{ borderColor: THEME.borderSubtle }}
          >
            <div className="flex items-center justify-between text-[9.5px] font-mono">
              <button
                type="button"
                onClick={() => {
                  onChangeProject(
                    updateMasterLoudness(project, {
                      peakLimiterEnabled: !loudnessCfg.peakLimiterEnabled,
                    }),
                    'Alternar limitador Master',
                  );
                  gameAudio.playCrispClick();
                }}
                className="font-bold flex items-center gap-1"
                style={{
                  color: loudnessCfg.peakLimiterEnabled
                    ? THEME.warningAmber
                    : THEME.textMuted,
                }}
              >
                <Shield size={10} />
                <span>LIM {loudnessCfg.peakLimiterEnabled ? 'SÍ' : 'NO'}</span>
              </button>
              <span style={{ color: THEME.textSecondary }}>
                {num1.format(loudnessCfg.peakCeilingDb)} dBTP
              </span>
            </div>

            {/* Real-time Gain Reduction Bar */}
            <div className="flex items-center gap-1.5 font-mono text-[9px]">
              <span style={{ color: THEME.textMuted }}>GR</span>
              <div
                className="flex-1 h-1.5 rounded-full overflow-hidden border"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <div
                  className="h-full ml-auto transition-[width] duration-75"
                  style={{
                    width: `${clamp((limiterGrAbs / 12) * 100, 0, 100)}%`,
                    backgroundColor: THEME.warningAmber,
                  }}
                />
              </div>
              <span
                className="w-8 text-right"
                style={{
                  color:
                    limiterGrAbs > 0.1 ? THEME.warningAmber : THEME.textMuted,
                }}
              >
                {limiterGrAbs > 0.1 ? `−${num1.format(limiterGrAbs)}` : '0,0'}
              </span>
            </div>

            {/* Master Mute Switch */}
            <button
              type="button"
              onClick={() => {
                onChangeProject(
                  updateMasterChannel(project, {
                    muted: !project.master.muted,
                  }),
                  'Silenciar Canal Master',
                );
                gameAudio.playCrispClick();
              }}
              className="mt-0.5 w-full h-7 rounded border text-[11px] font-bold flex items-center justify-center gap-1.5"
              style={{
                backgroundColor: project.master.muted
                  ? 'rgba(196, 102, 102, 0.28)'
                  : THEME.bgSurface,
                borderColor: project.master.muted
                  ? THEME.dangerRed
                  : THEME.borderSubtle,
                color: project.master.muted
                  ? THEME.dangerRed
                  : THEME.textPrimary,
              }}
            >
              {project.master.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              <span>{project.master.muted ? t('edit.mixer.outputMuted') : t('edit.mixer.muteMaster')}</span>
            </button>
          </div>

          {/* Master Fader + Stereo L/R Real Meter + Master Saturation LED */}
          <div className="flex-1 min-h-0 px-2.5 py-2 flex flex-col items-center justify-between gap-1.5">
            <button
              type="button"
              title={
                meters.master.clipped
                  ? `Saturación de audio: baja el volumen general para evitar distorsión (${meters.master.clipCount} picos). Pulsa para limpiar.`
                  : 'Nivel máximo de la mezcla general (sin saturación)'
              }
              onClick={() => handleClearClipIndicators('master')}
              className="w-full py-0.5 px-2 rounded border flex items-center justify-between font-mono text-[10px]"
              style={{
                backgroundColor: meters.master.clipped
                  ? 'rgba(196, 102, 102, 0.3)'
                  : THEME.bgDeep,
                borderColor: meters.master.clipped
                  ? THEME.dangerRed
                  : THEME.borderSubtle,
                color: meters.master.clipped ? '#F4A6A6' : THEME.accentLight,
              }}
            >
              <span className="font-bold">
                {meters.master.clipped ? 'SATURADO' : 'MÁX L/R'}
              </span>
              <span>{formatDbfs(masterPeakMax)}</span>
            </button>

            <div className="flex items-start justify-center gap-2.5">
              <VerticalStudioFader
                label="Fader Master"
                valueDb={project.master.volumeDb}
                accentColor={THEME.accentPrimary}
                muted={project.master.muted}
                heightPx={masterFaderHeight}
                onChange={(nextDb) =>
                  onChangeProject(
                    updateMasterChannel(project, { volumeDb: nextDb }),
                    undefined,
                    true,
                  )
                }
                onCommit={() =>
                  onChangeProject(projectRef.current, 'Volumen Master', false)
                }
              />
              <ChannelLevelMeter
                mode="stereo"
                peakLeftDbfs={meters.master.peakLeftDbfs}
                rmsLeftDbfs={meters.master.rmsLeftDbfs}
                peakHoldLeftDbfs={meters.master.peakHoldLeftDbfs}
                peakRightDbfs={meters.master.peakRightDbfs}
                rmsRightDbfs={meters.master.rmsRightDbfs}
                peakHoldRightDbfs={meters.master.peakHoldRightDbfs}
                heightPx={masterFaderHeight}
                showScale
              />
            </div>
          </div>
        </div>

        {/* ================================================================ */}
        {/* DOCKED RIGHT ITU-R BS.1770 LOUDNESS & NORMALIZATION PANEL        */}
        {/* ================================================================ */}
        <aside
          className={`${embedded ? 'hidden xl:block' : 'hidden lg:block'} w-[288px] shrink-0 border-l overflow-y-auto touch-auto px-4 py-3`}
          style={{
            backgroundColor: 'var(--vf-bg-secondary)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          {renderLoudnessPanelContent()}
        </aside>

        {/* Unified Right-Click Context Menu for Mixer Channel Strips */}
        {stripContextMenu &&
          (() => {
            const trk = stripContextMenu.track;
            const items: StudioContextMenuItem[] = [
              {
                id: 'reset_ch',
                label: 'Restablecer canal (0 dB / Centro)',
                onSelect: () => {
                  onChangeProject(
                    updateTrack(project, trk.id, {
                      volumeDb: 0,
                      pan: 0,
                      muted: false,
                      solo: false,
                      bypassEffects: false,
                      effectChain: createDefaultEffectChainConfig(),
                    }),
                    `Restablecer canal ${trk.name}`,
                  );
                  onNotify(`Canal «${trk.name}» restablecido.`, 'ok');
                },
              },
              { id: 'sep1', separator: true },
              {
                id: 'copy_fx',
                label: 'Copiar cadena FX',
                onSelect: () => {
                  setCopiedFxChain(cloneEffectChainConfig(trk.effectChain));
                  onNotify(`Cadena FX copiada desde «${trk.name}».`, 'ok');
                },
              },
              {
                id: 'paste_fx',
                label: 'Pegar cadena FX',
                disabled: !copiedFxChain,
                onSelect: () => {
                  if (!copiedFxChain) return;
                  onChangeProject(
                    updateTrack(project, trk.id, {
                      effectChain: cloneEffectChainConfig(copiedFxChain),
                    }),
                    `Pegar FX en ${trk.name}`,
                  );
                  onNotify(`Cadena FX pegada en «${trk.name}».`, 'ok');
                },
              },
              {
                id: 'edit_fx',
                label: 'Editar FX en Diseñador Vocal',
                onSelect: () => onEditTrackEffects(trk.id),
              },
              { id: 'sep2', separator: true },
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
                  setSelectedTrackId(copy.id);
                },
              },
              {
                id: 'del_trk',
                label: 'Eliminar pista',
                danger: true,
                disabled: project.tracks.length <= 1,
                onSelect: () => {
                  onChangeProject(
                    removeTrack(project, trk.id),
                    `Eliminar pista ${trk.name}`,
                  );
                },
              },
            ];
            return (
              <StudioContextMenu
                open
                x={stripContextMenu.x}
                y={stripContextMenu.y}
                items={items}
                ariaLabel={`Opciones de canal ${trk.name}`}
                onClose={() => setStripContextMenu(null)}
              />
            );
          })()}

        {/* Slide-Over Drawer for BS.1770 Loudness Panel */}
        {showLoudnessDrawerMobile && (
          <div
            className={`${embedded ? 'xl:hidden' : 'lg:hidden'} absolute inset-0 z-30 flex justify-end`}
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
            onClick={() => setShowLoudnessDrawerMobile(false)}
          >
            <div
              className="w-[300px] max-w-[90vw] h-full border-l overflow-y-auto touch-auto p-2.5 flex flex-col gap-2"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderStrong,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowLoudnessDrawerMobile(false)}
                  className="p-1 rounded border"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  <X size={14} />
                </button>
              </div>
              {renderLoudnessPanelContent()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
