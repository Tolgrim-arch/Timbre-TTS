import { X } from 'lucide-react';
import React, { useState } from 'react';
import {
  AudioAsset,
  EffectChainConfig,
  FadeCurveType,
  MultitrackClip,
  MultitrackProject,
  MultitrackTrack,
  TRACK_COLOR_PALETTE,
  TRACK_TYPE_META,
  WaveformEditDocument,
  clearAutomation,
  countActiveEffectModules,
  getClipDurationSec,
  getDocumentDurationSec,
  getPlacedRegions,
  isDocumentEdited,
  removeMarker,
  resolveTrackColorSwatch,
  setRegionFades,
  updateClip,
  updateMarker,
  updateTrack,
} from '../../audio/core';
import { type AppLocale, useI18n } from '../../i18n';
import { clamp, gameAudio } from '../../utils/helper';
import type { SynthesizedClip } from '../../voiceEngine';
import type { WaveformSelectionSec } from '../waveform/WaveformEditor';
import { IconSplitCut, IconDuplicateClip, IconTrash } from './EditAudioIcons';

export interface EditAudioInspectorProps {
  mode: 'waveform' | 'multitrack';
  /** Multitrack state */
  project: MultitrackProject;
  selectedClip: MultitrackClip | null;
  selectedTrack: MultitrackTrack | null;
  selectedClipAsset?: AudioAsset | null;
  availableAssets: AudioAsset[];
  onChangeProject: (
    next: MultitrackProject,
    undoLabel?: string,
    liveOnly?: boolean,
  ) => void;
  onSplitClip: (clipId: string) => void;
  onDuplicateClip: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
  onReplaceClipFile: (clipId: string) => void;
  onReplaceClipAsset: (clipId: string, assetId: string) => void;
  onOpenClipInWaveform: (clip: MultitrackClip) => void;
  onEditClipEffects: (clipId: string) => void;
  onEditTrackEffects: (trackId: string) => void;
  onOpenDuckingConfig: () => void;

  /** Single-audio waveform state */
  activeClip: SynthesizedClip | null;
  activeClipAssetLength?: number;
  activeClipTitle: string;
  editDocument: WaveformEditDocument | null;
  activeChain: EffectChainConfig;
  dspBypass: boolean;
  onToggleGlobalBypass: () => void;
  onToggleSegmentModule: (moduleId: string, enabled: boolean) => void;
  onEditSegmentEffects: () => void;
  onCommitWaveformEdit: (nextDoc: WaveformEditDocument, label: string) => void;
  onResetWaveformOriginal: () => void;
  onSelectWaveformRange: (sel: WaveformSelectionSec | null) => void;
  onSeekWaveform: (sec: number) => void;
  onAddWaveformMarker: () => void;

  onClose: () => void;
}

function formatTimeMs(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function formatPanText(
  pan: number,
  centerLabel: string,
  locale: AppLocale,
): string {
  if (Math.abs(pan) < 0.04) return centerLabel;
  if (locale === 'ru') {
    return pan < 0
      ? `Лев ${Math.round(-pan * 100)}%`
      : `Прав ${Math.round(pan * 100)}%`;
  }
  if (locale === 'ko') {
    return pan < 0
      ? `좌 ${Math.round(-pan * 100)}%`
      : `우 ${Math.round(pan * 100)}%`;
  }
  if (locale === 'zh-CN' || locale === 'ja') {
    return pan < 0
      ? `左 ${Math.round(-pan * 100)}%`
      : `右 ${Math.round(pan * 100)}%`;
  }
  return pan < 0
    ? `${locale === 'en' ? 'L' : 'Izq'} ${Math.round(-pan * 100)}%`
    : `${locale === 'en' ? 'R' : 'Der'} ${Math.round(pan * 100)}%`;
}

/**
 * Sleek selection-driven right inspector pane (`~288px`) for `Editar audio`.
 * Strictly displays Track / Clip effects ONLY when a corresponding selection exists.
 */
export const EditAudioInspector: React.FC<EditAudioInspectorProps> = ({
  mode,
  project,
  selectedClip,
  selectedTrack,
  selectedClipAsset,
  availableAssets,
  onChangeProject,
  onSplitClip,
  onDuplicateClip,
  onDeleteClip,
  onReplaceClipFile,
  onReplaceClipAsset,
  onOpenClipInWaveform,
  onEditClipEffects,
  onEditTrackEffects,
  onOpenDuckingConfig,
  activeClip,
  activeClipAssetLength,
  activeClipTitle,
  editDocument,
  activeChain,
  dspBypass,
  onToggleGlobalBypass,
  onToggleSegmentModule,
  onEditSegmentEffects,
  onCommitWaveformEdit,
  onResetWaveformOriginal,
  onSelectWaveformRange,
  onSeekWaveform,
  onAddWaveformMarker,
  onClose,
}) => {
  const { locale, t, tr, isEn, formatNumber } = useI18n();
  const fmt2 = (v: number) => formatNumber(v, { maximumFractionDigits: 2 });
  const fmtKhz = (sr: number) =>
    `${formatNumber(Math.round(sr / 100) / 10, { maximumFractionDigits: 1 })} kHz`;
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');

  const renderEffectsSection = (opts: {
    title: string;
    chain: EffectChainConfig;
    bypassed: boolean;
    onToggleBypass: () => void;
    onToggleModule: (moduleId: string, enabled: boolean) => void;
    onOpenDesigner: () => void;
  }) => {
    const activeModules = opts.chain.modules.filter(
      (m) => m.availability === 'implemented' && m.enabled,
    );
    const fxCount = countActiveEffectModules(opts.chain, opts.bypassed);

    return (
      <section className="flex flex-col gap-2 pt-3 border-t" style={{ borderColor: 'var(--vf-border-subtle)' }}>
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11.5px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--vf-text-secondary)' }}
          >
            {opts.title} {fxCount > 0 ? `(${fxCount})` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              opts.onToggleBypass();
              gameAudio.playCrispClick();
            }}
            className="px-2 py-0.5 rounded-[4px] text-[11px] font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: opts.bypassed ? 'var(--vf-warning-soft)' : 'var(--vf-bg-elevated)',
              color: opts.bypassed ? 'var(--vf-warning)' : 'var(--vf-text-secondary)',
            }}
          >
            {opts.bypassed ? t('gen.effectsDisabled') : t('gen.disableEffects')}
          </button>
        </div>

        {activeModules.length === 0 ? (
          <p className="text-[12px]" style={{ color: 'var(--vf-text-secondary)' }}>
            {t('edit.noActiveEffects')}
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {activeModules.map((mod) => (
              <div
                key={mod.id}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-[5px] text-[12px]"
                style={{
                  backgroundColor: 'var(--vf-bg-primary)',
                  opacity: opts.bypassed ? 0.55 : 1,
                }}
              >
                <span className="truncate" style={{ color: 'var(--vf-text-primary)' }}>
                  {mod.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    opts.onToggleModule(mod.id, false);
                    gameAudio.playCrispClick();
                  }}
                  title={tr(`Desactivar ${mod.name}`, `Disable ${mod.name}`)}
                  className="text-[11.5px] px-1.5 py-0.5 rounded-[4px] text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
                >
                  {t('common.remove')}
                </button>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            gameAudio.playCrispClick();
            opts.onOpenDesigner();
          }}
          className="w-full h-8 px-3 rounded-[6px] text-[12.5px] font-medium flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: 'var(--vf-accent-soft)',
            color: 'var(--vf-accent)',
          }}
        >
          {t('edit.editInDesigner')}
        </button>
      </section>
    );
  };

  // --- PANEL TITLE ---
  const headerTitle =
    mode === 'multitrack'
      ? selectedClip
        ? t('edit.selectedClip')
        : selectedTrack
          ? t('edit.selectedTrack')
          : t('edit.inspector')
      : t('edit.activeAudio');

  return (
    <aside
      aria-label={t('edit.inspector')}
      className="w-[288px] max-w-[85vw] h-full shrink-0 border-l flex flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--vf-bg-secondary)',
        borderColor: 'var(--vf-border-subtle)',
      }}
    >
      {/* Slim Header */}
      <div
        className="h-9 px-3.5 flex items-center justify-between gap-2 shrink-0 border-b"
        style={{ borderColor: 'var(--vf-border-subtle)' }}
      >
        <span
          className="text-[13px] font-semibold truncate"
          style={{ color: 'var(--vf-text-primary)' }}
        >
          {headerTitle}
        </span>
        <button
          type="button"
          aria-label={t('edit.hideInspector')}
          onClick={() => {
            gameAudio.playCrispClick();
            onClose();
          }}
          className="w-6 h-6 rounded-[4px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-auto p-3.5 flex flex-col gap-3.5 text-[12.5px]">
        {/* === MULTITRACK: CLIP SELECTED === */}
        {mode === 'multitrack' && selectedClip && (() => {
          const clipDur = getClipDurationSec(selectedClip);
          const ownerTrack = project.tracks.find((t) => t.id === selectedClip.trackId);
          const swatch = ownerTrack
            ? resolveTrackColorSwatch(ownerTrack.color, ownerTrack.type)
            : null;

          return (
            <>
              <div className="flex flex-col gap-1">
                {renamingId === selectedClip.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onBlur={() => {
                      if (nameDraft.trim()) {
                        onChangeProject(
                          updateClip(project, selectedClip.id, { name: nameDraft.trim() }),
                          'Renombrar clip',
                        );
                      }
                      setRenamingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && nameDraft.trim()) {
                        onChangeProject(
                          updateClip(project, selectedClip.id, { name: nameDraft.trim() }),
                          'Renombrar clip',
                        );
                        setRenamingId(null);
                      }
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    className="vf-input h-8 text-[13px] px-2"
                  />
                ) : (
                  <button
                    type="button"
                    onDoubleClick={() => {
                      setRenamingId(selectedClip.id);
                      setNameDraft(selectedClip.name);
                    }}
                    title={tr('Doble clic para renombrar clip', 'Double click to rename clip')}
                    className="text-left text-[14px] font-semibold truncate hover:underline cursor-pointer"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {selectedClip.name}
                  </button>
                )}

                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                  {ownerTrack && swatch && (
                    <span
                      className="px-1.5 py-0.5 rounded-[4px] font-medium"
                      style={{ backgroundColor: swatch.tint, color: swatch.light }}
                    >
                      {ownerTrack.name}
                    </span>
                  )}
                  <span className="font-mono">
                    {selectedClip.sourceOrigin === 'imported' ? t('common.imported') : t('common.generated')}
                    {selectedClipAsset ? ` · ${fmtKhz(selectedClipAsset.sampleRate)}` : ''}
                  </span>
                </div>
              </div>

              {/* Non-destructive timing readout */}
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                <div className="flex flex-col gap-0.5 p-2 rounded-[5px]" style={{ backgroundColor: 'var(--vf-bg-primary)' }}>
                  <span className="font-sans text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.start')}</span>
                  <span style={{ color: 'var(--vf-text-primary)' }}>{formatTimeMs(selectedClip.startTimeSec)}</span>
                </div>
                <div className="flex flex-col gap-0.5 p-2 rounded-[5px]" style={{ backgroundColor: 'var(--vf-bg-primary)' }}>
                  <span className="font-sans text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.trimRange')}</span>
                  <span style={{ color: 'var(--vf-text-primary)' }}>
                    {formatNumber(selectedClip.sourceStartSec, { maximumFractionDigits: 2 })}–{formatNumber(selectedClip.sourceEndSec, { maximumFractionDigits: 2 })}s
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 p-2 rounded-[5px]" style={{ backgroundColor: 'var(--vf-bg-primary)' }}>
                  <span className="font-sans text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.duration')}</span>
                  <span style={{ color: 'var(--vf-accent)' }}>{formatNumber(clipDur, { maximumFractionDigits: 2 })} s</span>
                </div>
              </div>

              {/* Gain */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.gain')}</span>
                  <span className="font-mono text-[11.5px]" style={{ color: 'var(--vf-text-primary)' }}>
                    {selectedClip.gainDb > 0 ? '+' : ''}
                    {formatNumber(selectedClip.gainDb, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-24}
                  max={18}
                  step={0.5}
                  value={selectedClip.gainDb}
                  onChange={(e) =>
                    onChangeProject(
                      updateClip(project, selectedClip.id, { gainDb: Number(e.target.value) }),
                      undefined,
                      true,
                    )
                  }
                  onPointerUp={() => onChangeProject(project, 'Ganancia de clip', false)}
                  className="w-full h-1.5 vf-slider"
                />
              </div>

              {/* Fades */}
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[11.5px]">
                  <span style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.fadeIn')}</span>
                  <input
                    type="number"
                    min={0}
                    max={clipDur}
                    step={0.05}
                    value={Number(selectedClip.fadeInSec.toFixed(2))}
                    onChange={(e) =>
                      onChangeProject(
                        updateClip(project, selectedClip.id, {
                          fadeInSec: Math.max(0, Number(e.target.value) || 0),
                        }),
                        tr('Ajustar entrada suave', 'Adjust fade in'),
                      )
                    }
                    className="vf-input h-8 px-2 font-mono text-[12px]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px]">
                  <span style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.fadeOut')}</span>
                  <input
                    type="number"
                    min={0}
                    max={clipDur}
                    step={0.05}
                    value={Number(selectedClip.fadeOutSec.toFixed(2))}
                    onChange={(e) =>
                      onChangeProject(
                        updateClip(project, selectedClip.id, {
                          fadeOutSec: Math.max(0, Number(e.target.value) || 0),
                        }),
                        tr('Ajustar salida suave', 'Adjust fade out'),
                      )
                    }
                    className="vf-input h-8 px-2 font-mono text-[12px]"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-[11.5px]">
                <span style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.fadeCurve')}</span>
                <select
                  value={selectedClip.fadeInCurve}
                  onChange={(e) => {
                    const curve = e.target.value as FadeCurveType;
                    onChangeProject(
                      updateClip(project, selectedClip.id, {
                        fadeInCurve: curve,
                        fadeOutCurve: curve,
                      }),
                      tr('Cambiar curva de fundido', 'Change fade curve'),
                    );
                  }}
                  className="vf-select h-8 px-2 text-[12px]"
                >
                  <option value="equal_power">{t('edit.curveEqualPower')}</option>
                  <option value="linear">{t('edit.curveLinear')}</option>
                  <option value="exponential">{t('edit.curveExponential')}</option>
                </select>
              </label>

              {/* Clip Source Actions */}
              <div className="flex flex-col gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onReplaceClipFile(selectedClip.id)}
                  className="w-full h-8 px-3 rounded-[6px] text-[12px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: 'var(--vf-imported-soft)',
                    color: 'var(--vf-imported-light)',
                  }}
                >
                  {t('edit.replaceAudio')}
                </button>

                {availableAssets.length > 1 && (
                  <select
                    aria-label={t('edit.replaceWithAsset')}
                    value=""
                    onChange={(e) => {
                      if (e.target.value) {
                        onReplaceClipAsset(selectedClip.id, e.target.value);
                      }
                    }}
                    className="vf-select h-8 px-2 text-[12px]"
                  >
                    <option value="">{t('edit.replaceWithAsset')}</option>
                    {availableAssets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({fmt2(a.durationSec)}s)
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => onOpenClipInWaveform(selectedClip)}
                  className="w-full h-8 px-3 rounded-[6px] text-[12px] font-medium cursor-pointer bg-[var(--vf-bg-elevated)] hover:opacity-90"
                  style={{ color: 'var(--vf-text-primary)' }}
                >
                  {t('edit.openInSingleEditor')}
                </button>

                <div className="grid grid-cols-3 gap-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onSplitClip(selectedClip.id)}
                    title={tr('Dividir en cursor (S)', 'Split at playhead (S)')}
                    className="h-8 rounded-[5px] text-[12px] flex items-center justify-center gap-1 bg-[var(--vf-bg-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
                    style={{ color: 'var(--vf-text-secondary)' }}
                  >
                    <IconSplitCut size={12} />
                    <span>{t('edit.split')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateClip(selectedClip.id)}
                    title={tr('Duplicar clip (D)', 'Duplicate clip (D)')}
                    className="h-8 rounded-[5px] text-[12px] flex items-center justify-center gap-1 bg-[var(--vf-bg-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
                    style={{ color: 'var(--vf-text-secondary)' }}
                  >
                    <IconDuplicateClip size={12} />
                    <span>{t('common.duplicate')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteClip(selectedClip.id)}
                    title={tr('Eliminar clip (Supr)', 'Delete clip (Del)')}
                    className="h-8 rounded-[5px] text-[12px] flex items-center justify-center gap-1 bg-[var(--vf-bg-primary)] hover:bg-[var(--vf-error-soft)] cursor-pointer"
                    style={{ color: 'var(--vf-error)' }}
                  >
                    <IconTrash size={12} />
                    <span>{t('common.remove')}</span>
                  </button>
                </div>
              </div>

              {/* Clip Effects (Strictly because a Clip is selected!) */}
              {renderEffectsSection({
                title: t('edit.clipEffects'),
                chain: selectedClip.effectChain,
                bypassed: selectedClip.bypassEffects,
                onToggleBypass: () =>
                  onChangeProject(
                    updateClip(project, selectedClip.id, {
                      bypassEffects: !selectedClip.bypassEffects,
                    }),
                    'Desactivar o activar efectos del clip',
                  ),
                onToggleModule: (moduleId, enabled) => {
                  const nextChain = {
                    ...selectedClip.effectChain,
                    modules: selectedClip.effectChain.modules.map((m) =>
                      m.id === moduleId && m.availability === 'implemented'
                        ? { ...m, enabled }
                        : m,
                    ),
                  };
                  onChangeProject(
                    updateClip(project, selectedClip.id, { effectChain: nextChain }),
                    'Activar o desactivar efecto del clip',
                  );
                },
                onOpenDesigner: () => onEditClipEffects(selectedClip.id),
              })}
            </>
          );
        })()}

        {/* === MULTITRACK: TRACK SELECTED (no clip selected) === */}
        {mode === 'multitrack' && !selectedClip && selectedTrack && (() => {
          const meta = TRACK_TYPE_META[selectedTrack.type];
          const swatch = resolveTrackColorSwatch(selectedTrack.color, selectedTrack.type);

          return (
            <>
              <div className="flex flex-col gap-1">
                {renamingId === selectedTrack.id ? (
                  <input
                    type="text"
                    autoFocus
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onBlur={() => {
                      if (nameDraft.trim()) {
                        onChangeProject(
                          updateTrack(project, selectedTrack.id, { name: nameDraft.trim() }),
                          'Renombrar pista',
                        );
                      }
                      setRenamingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && nameDraft.trim()) {
                        onChangeProject(
                          updateTrack(project, selectedTrack.id, { name: nameDraft.trim() }),
                          'Renombrar pista',
                        );
                        setRenamingId(null);
                      }
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    className="vf-input h-8 text-[13px] px-2"
                  />
                ) : (
                  <button
                    type="button"
                    onDoubleClick={() => {
                      setRenamingId(selectedTrack.id);
                      setNameDraft(selectedTrack.name);
                    }}
                    title={tr('Doble clic para renombrar pista', 'Double click to rename track')}
                    className="text-left text-[14px] font-semibold truncate hover:underline cursor-pointer"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {selectedTrack.name}
                  </button>
                )}

                <span
                  className="self-start text-[11px] font-medium px-1.5 py-0.5 rounded-[4px]"
                  style={{ backgroundColor: swatch.tint, color: swatch.light }}
                >
                  {locale === 'ru'
                    ? selectedTrack.type === 'voice'
                      ? 'Голос'
                      : selectedTrack.type === 'character'
                        ? 'Персонаж'
                        : selectedTrack.type === 'music'
                          ? 'Музыка'
                          : 'SFX'
                    : locale === 'ko'
                      ? selectedTrack.type === 'voice'
                        ? '음성'
                        : selectedTrack.type === 'character'
                          ? '캐릭터'
                          : selectedTrack.type === 'music'
                            ? '음악'
                            : '효과음'
                      : locale === 'ja'
                        ? selectedTrack.type === 'voice'
                          ? '音声'
                          : selectedTrack.type === 'character'
                            ? 'キャラクター'
                            : selectedTrack.type === 'music'
                              ? '音楽'
                              : '効果音'
                        : locale === 'zh-CN'
                          ? selectedTrack.type === 'voice'
                            ? '人声'
                            : selectedTrack.type === 'character'
                              ? '角色'
                              : selectedTrack.type === 'music'
                                ? '音乐'
                                : '音效'
                          : isEn
                            ? selectedTrack.type === 'voice'
                              ? 'Voice'
                              : selectedTrack.type === 'character'
                                ? 'Character'
                                : selectedTrack.type === 'music'
                                  ? 'Music'
                                  : 'SFX'
                            : meta.label}
                </span>
              </div>

              {/* Color Swatch Picker */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('edit.trackColor')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {TRACK_COLOR_PALETTE.map((sw) => {
                    const active = sw.hex.toLowerCase() === selectedTrack.color.toLowerCase();
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        title={sw.label}
                        onClick={() => {
                          onChangeProject(
                            updateTrack(project, selectedTrack.id, { color: sw.hex }),
                            `Color de pista: ${sw.label}`,
                          );
                          gameAudio.playCrispClick();
                        }}
                        className="w-5 h-5 rounded-full border cursor-pointer transition-transform hover:scale-110"
                        style={{
                          backgroundColor: sw.hex,
                          borderColor: active ? '#E8EAED' : 'var(--vf-bg-primary)',
                        }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Volume & Pan */}
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.volume')}</span>
                    <span className="font-mono text-[11.5px]" style={{ color: 'var(--vf-text-primary)' }}>
                      {selectedTrack.volumeDb > 0 ? '+' : ''}
                      {formatNumber(selectedTrack.volumeDb, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-48}
                    max={12}
                    step={0.5}
                    value={selectedTrack.volumeDb}
                    onChange={(e) =>
                      onChangeProject(
                        updateTrack(project, selectedTrack.id, {
                          volumeDb: Number(e.target.value),
                        }),
                        undefined,
                        true,
                      )
                    }
                    onPointerUp={() =>
                      onChangeProject(project, tr('Volumen de pista', 'Track volume'), false)
                    }
                    className="w-full h-1.5 vf-slider"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span style={{ color: 'var(--vf-text-secondary)' }}>{t('edit.pan')}</span>
                    <span className="font-mono text-[11.5px]" style={{ color: 'var(--vf-text-primary)' }}>
                      {formatPanText(selectedTrack.pan, t('edit.center'), locale)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={selectedTrack.pan}
                    onChange={(e) =>
                      onChangeProject(
                        updateTrack(project, selectedTrack.id, {
                          pan: Number(e.target.value),
                        }),
                        undefined,
                        true,
                      )
                    }
                    onPointerUp={() =>
                      onChangeProject(project, tr('Paneo de pista', 'Track pan'), false)
                    }
                    className="w-full h-1.5 vf-slider"
                  />
                </div>
              </div>

              {/* Mute / Solo */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  title={tr('Silenciar esta pista', 'Mute this track')}
                  onClick={() => {
                    onChangeProject(
                      updateTrack(project, selectedTrack.id, { muted: !selectedTrack.muted }),
                      `${t('common.mute')} ${selectedTrack.name}`,
                    );
                    gameAudio.playCrispClick();
                  }}
                  className="h-8 rounded-[6px] text-[12px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: selectedTrack.muted
                      ? 'var(--vf-error-soft)'
                      : 'var(--vf-bg-primary)',
                    color: selectedTrack.muted ? 'var(--vf-error)' : 'var(--vf-text-secondary)',
                  }}
                >
                  {selectedTrack.muted ? t('edit.muted') : t('edit.muteBtn')}
                </button>
                <button
                  type="button"
                  title={tr('Escuchar solo esta pista', 'Solo this track')}
                  onClick={() => {
                    onChangeProject(
                      updateTrack(project, selectedTrack.id, { solo: !selectedTrack.solo }),
                      `Solo ${selectedTrack.name}`,
                    );
                    gameAudio.playCrispClick();
                  }}
                  className="h-8 rounded-[6px] text-[12px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: selectedTrack.solo
                      ? 'var(--vf-warning-soft)'
                      : 'var(--vf-bg-primary)',
                    color: selectedTrack.solo ? 'var(--vf-warning)' : 'var(--vf-text-secondary)',
                  }}
                >
                  {selectedTrack.solo ? t('edit.soloActive') : t('edit.soloBtn')}
                </button>
              </div>

              {/* Automation Toggle */}
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer text-[12px]">
                  <span style={{ color: 'var(--vf-text-secondary)' }}>
                    {t('edit.volumeAutomation')}
                  </span>
                  <input
                    type="checkbox"
                    checked={selectedTrack.showAutomationLane}
                    onChange={(e) =>
                      onChangeProject(
                        updateTrack(project, selectedTrack.id, {
                          showAutomationLane: e.target.checked,
                        }),
                      )
                    }
                    className="w-4 h-4 cursor-pointer"
                    style={{ accentColor: 'var(--vf-accent)' }}
                  />
                </label>
                {selectedTrack.automation.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeProject(
                        clearAutomation(project, selectedTrack.id),
                        tr('Limpiar automatización de pista', 'Clear track automation'),
                      );
                      gameAudio.playCrispClick();
                    }}
                    className="self-start text-[11.5px] underline cursor-pointer"
                    style={{ color: 'var(--vf-text-secondary)' }}
                  >
                    {tr(
                      `Limpiar ${selectedTrack.automation.length} nodo(s)`,
                      `Clear ${selectedTrack.automation.length} node(s)`,
                    )}
                  </button>
                )}
              </div>

              {/* Ducking toggle on music tracks */}
              {selectedTrack.type === 'music' && (
                <div className="flex flex-col gap-1.5">
                  <label
                    className="flex items-center justify-between gap-2 cursor-pointer text-[12px]"
                    title={tr(
                      'Baja automáticamente el volumen de esta música cuando hay voz en las otras pistas',
                      'Automatically lowers this music track whenever speech plays on other tracks',
                    )}
                  >
                    <span style={{ color: 'var(--vf-text-secondary)' }}>
                      {t('edit.duckMusic')}
                    </span>
                    <input
                      type="checkbox"
                      checked={selectedTrack.duckingEnabled}
                      onChange={(e) =>
                        onChangeProject(
                          updateTrack(project, selectedTrack.id, {
                            duckingEnabled: e.target.checked,
                          }),
                          tr('Alternar reducción automática de música', 'Toggle auto-ducking'),
                        )
                      }
                      className="w-4 h-4 cursor-pointer"
                      style={{ accentColor: 'var(--vf-warning)' }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={onOpenDuckingConfig}
                    className="self-start text-[11.5px] underline cursor-pointer"
                    style={{ color: 'var(--vf-warning)' }}
                  >
                    {t('edit.adjustDucking')}
                  </button>
                </div>
              )}

              {/* Track Effects (Strictly because a Track is selected!) */}
              {renderEffectsSection({
                title: t('edit.trackEffects'),
                chain: selectedTrack.effectChain,
                bypassed: selectedTrack.bypassEffects,
                onToggleBypass: () =>
                  onChangeProject(
                    updateTrack(project, selectedTrack.id, {
                      bypassEffects: !selectedTrack.bypassEffects,
                    }),
                    'Desactivar o activar efectos de la pista',
                  ),
                onToggleModule: (moduleId, enabled) => {
                  const nextChain = {
                    ...selectedTrack.effectChain,
                    modules: selectedTrack.effectChain.modules.map((m) =>
                      m.id === moduleId && m.availability === 'implemented'
                        ? { ...m, enabled }
                        : m,
                    ),
                  };
                  onChangeProject(
                    updateTrack(project, selectedTrack.id, { effectChain: nextChain }),
                    'Activar o desactivar efecto de la pista',
                  );
                },
                onOpenDesigner: () => onEditTrackEffects(selectedTrack.id),
              })}
            </>
          );
        })()}

        {/* === MULTITRACK: NOTHING SELECTED === */}
        {mode === 'multitrack' && !selectedClip && !selectedTrack && (
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--vf-text-secondary)' }}>
            {t('edit.emptyMtInspector')}
          </p>
        )}

        {/* === SINGLE-AUDIO WAVEFORM MODE === */}
        {mode === 'waveform' && (() => {
          const regions = editDocument ? getPlacedRegions(editDocument) : [];
          const docEdited = Boolean(
            editDocument &&
              activeClip &&
              typeof activeClipAssetLength === 'number' &&
              activeClipAssetLength > 0 &&
              isDocumentEdited(editDocument, activeClipAssetLength),
          );
          const totalDur = editDocument ? getDocumentDurationSec(editDocument) : activeClip?.durationSec ?? 0;

          if (!activeClip || !editDocument) {
            return (
              <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--vf-text-secondary)' }}>
                {t('edit.emptyWaveInspector')}
              </p>
            );
          }

          return (
            <>
              <div className="flex flex-col gap-1">
                <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--vf-text-primary)' }}>
                  {activeClipTitle}
                </div>
                <div className="text-[11.5px] font-mono" style={{ color: 'var(--vf-text-secondary)' }}>
                  {activeClip.audioState === 'imported' ? t('clip.imported') : t('clip.generated')} ·{' '}
                  {fmtKhz(editDocument.sampleRate)} · {fmt2(totalDur)} s
                </div>
                {docEdited && (
                  <button
                    type="button"
                    onClick={onResetWaveformOriginal}
                    className="self-start mt-1 text-[11.5px] underline cursor-pointer"
                    style={{ color: 'var(--vf-warning)' }}
                  >
                    {t('edit.resetOriginal')}
                  </button>
                )}
              </div>

              {/* Regions */}
              <section className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--vf-border-subtle)' }}>
                <span className="text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('edit.regions')} ({regions.length})
                </span>
                <div className="flex flex-col gap-1 max-h-[140px] overflow-y-auto">
                  {regions.map((p) => (
                    <div
                      key={p.region.id}
                      className="flex flex-col gap-1 p-2 rounded-[5px]"
                      style={{ backgroundColor: 'var(--vf-bg-primary)' }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11.5px]">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectWaveformRange({
                              startSec: p.timelineStartSec,
                              endSec: p.timelineEndSec,
                            });
                            onSeekWaveform(p.timelineStartSec);
                            gameAudio.playCrispClick();
                          }}
                          className="font-mono font-semibold hover:underline cursor-pointer"
                          style={{ color: 'var(--vf-accent)' }}
                        >
                          R{p.index + 1} · {fmt2(p.durationSec)} s
                        </button>
                        <span className="font-mono text-[11px]" style={{ color: 'var(--vf-text-secondary)' }}>
                          {tr('Suav.', 'Fade')} {Math.round(p.region.fadeInSec * 1000)}/{Math.round(p.region.fadeOutSec * 1000)} ms
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <label className="flex flex-col gap-0.5" title={tr('Entrada suave en milisegundos', 'Fade in (ms)')}>
                          <span style={{ color: 'var(--vf-text-secondary)' }}>{tr('Entrada (ms)', 'Fade in (ms)')}</span>
                          <input
                            type="number"
                            min={0}
                            max={Math.round(p.durationSec * 1000)}
                            step={10}
                            value={Math.round(p.region.fadeInSec * 1000)}
                            onChange={(e) => {
                              const ms = Math.max(0, Number(e.target.value) || 0);
                              onCommitWaveformEdit(
                                setRegionFades(editDocument, p.region.id, { fadeInSec: ms / 1000 }),
                                tr('Ajustar entrada suave', 'Adjust fade in'),
                              );
                            }}
                            className="w-full h-7 px-1.5 rounded-[4px] border font-mono text-[11.5px]"
                            style={{
                              backgroundColor: 'var(--vf-bg-secondary)',
                              borderColor: 'var(--vf-border-subtle)',
                              color: 'var(--vf-text-primary)',
                            }}
                          />
                        </label>
                        <label className="flex flex-col gap-0.5" title={tr('Salida suave en milisegundos', 'Fade out (ms)')}>
                          <span style={{ color: 'var(--vf-text-secondary)' }}>{tr('Salida (ms)', 'Fade out (ms)')}</span>
                          <input
                            type="number"
                            min={0}
                            max={Math.round(p.durationSec * 1000)}
                            step={10}
                            value={Math.round(p.region.fadeOutSec * 1000)}
                            onChange={(e) => {
                              const ms = Math.max(0, Number(e.target.value) || 0);
                              onCommitWaveformEdit(
                                setRegionFades(editDocument, p.region.id, { fadeOutSec: ms / 1000 }),
                                tr('Ajustar salida suave', 'Adjust fade out'),
                              );
                            }}
                            className="w-full h-7 px-1.5 rounded-[4px] border font-mono text-[11.5px]"
                            style={{
                              backgroundColor: 'var(--vf-bg-secondary)',
                              borderColor: 'var(--vf-border-subtle)',
                              color: 'var(--vf-text-primary)',
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Markers */}
              <section className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--vf-border-subtle)' }}>
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--vf-text-secondary)' }}>
                    {t('edit.markers')} ({editDocument.markers.length})
                  </span>
                  <button
                    type="button"
                    onClick={onAddWaveformMarker}
                    className="text-[11px] font-medium cursor-pointer"
                    style={{ color: 'var(--vf-accent)' }}
                  >
                    {t('edit.add')}
                  </button>
                </div>

                {editDocument.markers.length === 0 ? (
                  <p className="text-[11.5px]" style={{ color: 'var(--vf-text-secondary)' }}>
                    {t('edit.noMarkers')}
                  </p>
                ) : (
                  <div className="flex flex-col gap-1 max-h-[120px] overflow-y-auto">
                    {editDocument.markers.map((mk) => (
                      <div
                        key={mk.id}
                        className="flex items-center justify-between gap-2 px-2 py-1 rounded-[5px] text-[11.5px]"
                        style={{ backgroundColor: 'var(--vf-bg-primary)' }}
                      >
                        {renamingId === mk.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            onBlur={() => {
                              if (nameDraft.trim()) {
                                onCommitWaveformEdit(
                                  updateMarker(editDocument, mk.id, { label: nameDraft.trim() }),
                                  'Renombrar marcador',
                                );
                              }
                              setRenamingId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && nameDraft.trim()) {
                                onCommitWaveformEdit(
                                  updateMarker(editDocument, mk.id, { label: nameDraft.trim() }),
                                  'Renombrar marcador',
                                );
                                setRenamingId(null);
                              }
                              if (e.key === 'Escape') setRenamingId(null);
                            }}
                            className="flex-1 h-6 px-1 rounded-[4px] border text-[11px]"
                            style={{
                              backgroundColor: 'var(--vf-bg-secondary)',
                              borderColor: 'var(--vf-accent)',
                              color: 'var(--vf-text-primary)',
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onSeekWaveform(mk.timeSec);
                              gameAudio.playCrispClick();
                            }}
                            onDoubleClick={() => {
                              setRenamingId(mk.id);
                              setNameDraft(mk.label);
                            }}
                            title={tr('Clic para saltar · Doble clic para renombrar', 'Click to jump · Double click to rename')}
                            className="flex items-center gap-2 min-w-0 truncate cursor-pointer"
                          >
                            <span style={{ color: 'var(--vf-accent)' }} className="truncate font-medium">
                              {mk.label}
                            </span>
                            <span className="font-mono text-[11px]" style={{ color: 'var(--vf-text-secondary)' }}>
                              {formatTimeMs(mk.timeSec)}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={tr(`Eliminar marcador ${mk.label}`, `Delete marker ${mk.label}`)}
                          onClick={() => {
                            onCommitWaveformEdit(
                              removeMarker(editDocument, mk.id),
                              tr('Eliminar marcador', 'Delete marker'),
                            );
                            gameAudio.playCrispClick();
                          }}
                          className="text-[var(--vf-text-secondary)] hover:text-[var(--vf-error)] cursor-pointer shrink-0"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Effects of active audio asset */}
              {renderEffectsSection({
                title: t('edit.activeAudioEffects'),
                chain: activeChain,
                bypassed: dspBypass,
                onToggleBypass: onToggleGlobalBypass,
                onToggleModule: onToggleSegmentModule,
                onOpenDesigner: onEditSegmentEffects,
              })}
            </>
          );
        })()}
      </div>
    </aside>
  );
};

// Keep clamp helper used if needed for future range guards
void clamp;
