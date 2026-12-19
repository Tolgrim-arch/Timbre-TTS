import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Star, X } from 'lucide-react';
import { getAudioCore } from '../audio/core';
import { THEME } from '../constants';
import { type AppLocale, getTranslation, useI18n, type TranslationKey } from '../i18n';
import { VoiceLibraryStore, VoiceResource } from '../library';
import { formatEngineStateStyle } from '../StudioModals';
import { MenuOverlay } from '../utils/helper';

function formatKhz(sr: number | null | undefined, locale: AppLocale): string {
  if (!sr || sr <= 0) return getTranslation(locale, 'common.notDocumented');
  const khzFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (sr === 24000) return '24 kHz';
  if (sr === 44100) return `${khzFmt.format(44.1)} kHz`;
  if (sr === 48000) return '48 kHz';
  return `${khzFmt.format(sr / 1000)} kHz`;
}
void formatKhz;

function formatGenderEs(
  g: 'female' | 'male' | 'neutral' | undefined,
  locale: AppLocale = 'en',
): string | null {
  if (g === 'female') return getTranslation(locale, 'vp.genderFemale');
  if (g === 'male') return getTranslation(locale, 'vp.genderMale');
  if (g === 'neutral') return getTranslation(locale, 'vp.genderNeutral');
  return null;
}

const IconUpload = ({ size = 11 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
  </svg>
);

const IconCompare = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="7" height="16" rx="1.5" />
    <rect x="14" y="4" width="7" height="16" rx="1.5" />
  </svg>
);

/**
 * Genuine mini PCM waveform rendered strictly from real `AudioAsset` peak buckets
 * via `AudioCore.analyzer.extractWaveformPeaks`. Never fabricates waveform data.
 */
const MiniSampleWaveform: React.FC<{
  assetId: string;
  isPlaying: boolean;
  isImportedOrigin: boolean;
}> = ({ assetId, isPlaying, isImportedOrigin }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const audioCore = getAudioCore();
    const asset = audioCore.buffers.getAsset(assetId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = Math.max(120, canvas.clientWidth || 200);
    const height = Math.max(40, canvas.clientHeight || 48);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = THEME.bgDeep;
    ctx.fillRect(0, 0, width, height);

    // Subtle center baseline
    ctx.strokeStyle = THEME.borderSubtle;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    if (!asset || asset.isDisposed() || asset.length === 0) {
      return;
    }

    const buckets = Math.max(32, Math.min(120, Math.floor(width / 2.5)));
    const peaks = audioCore.analyzer.extractWaveformPeaks(asset, buckets);
    const count = Math.floor(peaks.length / 2);
    if (count <= 0) return;

    const barStep = width / count;
    const barW = Math.max(1, barStep * 0.68);
    const midY = height / 2;
    const maxAmp = Math.max(2, height * 0.44);

    ctx.fillStyle = isPlaying
      ? THEME.accentLight
      : isImportedOrigin
        ? THEME.importedSlate
        : THEME.accentPrimary;

    for (let i = 0; i < count; i++) {
      const minV = Number.isFinite(peaks[i * 2]) ? peaks[i * 2] : 0;
      const maxV = Number.isFinite(peaks[i * 2 + 1]) ? peaks[i * 2 + 1] : 0;
      const top = midY - Math.max(0, maxV) * maxAmp;
      const bottom = midY - Math.min(0, minV) * maxAmp;
      const barH = Math.max(1.5, bottom - top);
      ctx.fillRect(i * barStep, top, barW, barH);
    }
  }, [assetId, isPlaying, isImportedOrigin]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-12 rounded border block"
      style={{
        backgroundColor: THEME.bgDeep,
        borderColor: isPlaying ? THEME.accentPrimary : THEME.borderSubtle,
      }}
    />
  );
};

export interface VoiceComparisonPanelProps {
  store: VoiceLibraryStore;
  voices: VoiceResource[];
  playingVoiceStableId: string | null;
  hasActiveClipPcm: boolean;
  onPlayVoiceSample: (voice: VoiceResource) => void;
  onStopPlayback: () => void;
  onSelectVoice: (voice: VoiceResource) => void;
  onAttachSampleFile: (voice: VoiceResource, file: File) => Promise<void>;
  onSaveActiveClipAsSample: (voice: VoiceResource) => Promise<void>;
  onClose: () => void;
}

export const VoiceComparisonPanel: React.FC<VoiceComparisonPanelProps> = ({
  store,
  voices,
  playingVoiceStableId,
  hasActiveClipPcm,
  onPlayVoiceSample,
  onStopPlayback,
  onSelectVoice,
  onAttachSampleFile,
  onSaveActiveClipAsSample,
  onClose,
}) => {
  const { locale, t, tr, formatNumber } = useI18n();
  const [isPlayingSequence, setIsPlayingSequence] = useState(false);
  const [sequenceVoiceId, setSequenceVoiceId] = useState<string | null>(null);
  const seqAbortRef = useRef(false);
  const seqGapTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachTargetRef = useRef<VoiceResource | null>(null);

  const voicesWithRealSample = useMemo(() => {
    const audioCore = getAudioCore();
    return voices.filter((v) => {
      if (!v.sampleAudio) return false;
      const asset = audioCore.buffers.getAsset(v.sampleAudio.assetId);
      return Boolean(asset && !asset.isDisposed() && asset.length > 0);
    });
  }, [voices]);

  useEffect(() => {
    return () => {
      seqAbortRef.current = true;
      if (seqGapTimerRef.current !== null) {
        window.clearTimeout(seqGapTimerRef.current);
      }
    };
  }, []);

  const stopSequence = () => {
    seqAbortRef.current = true;
    if (seqGapTimerRef.current !== null) {
      window.clearTimeout(seqGapTimerRef.current);
      seqGapTimerRef.current = null;
    }
    setIsPlayingSequence(false);
    setSequenceVoiceId(null);
    onStopPlayback();
  };

  const handleToggleSequence = async () => {
    if (isPlayingSequence) {
      stopSequence();
      return;
    }
    if (voicesWithRealSample.length === 0) return;

    onStopPlayback();
    seqAbortRef.current = false;
    setIsPlayingSequence(true);

    const audioCore = getAudioCore();

    for (const voice of voicesWithRealSample) {
      if (seqAbortRef.current) break;
      const sample = voice.sampleAudio;
      if (!sample) continue;

      setSequenceVoiceId(voice.id);
      store.recordRecent(voice.id);

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };

        void audioCore.transport
          .play({
            assetId: sample.assetId,
            offsetSec: 0,
            loop: false,
            bypassDsp: true,
            onEnded: finish,
          })
          .then((started) => {
            if (!started) finish();
          })
          .catch(() => finish());
      });

      if (seqAbortRef.current) break;
      // Short 220 ms breathing gap between compared samples
      await new Promise<void>((r) => {
        seqGapTimerRef.current = window.setTimeout(() => {
          seqGapTimerRef.current = null;
          r();
        }, 220);
      });
    }

    setIsPlayingSequence(false);
    setSequenceVoiceId(null);
  };

  const handleClose = () => {
    stopSequence();
    onClose();
  };

  const activePlayingId = sequenceVoiceId ?? playingVoiceStableId;

  return (
    <MenuOverlay
      tone="neutral"
      zIndex={47}
      layout="fill"
      backdropClassName="bg-black/80"
    >
      <div className="min-h-full w-full flex items-center justify-center p-2 sm:p-4">
        <div
          className="w-full max-w-6xl max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col border p-5 [@media(max-height:450px)]:p-3 gap-4 [@media(max-height:450px)]:gap-2 rounded-[6px]"
          style={{
            backgroundColor: '#15181C',
            borderColor: '#2A3038',
            color: THEME.textPrimary,
            boxShadow: '0 20px 56px rgba(0, 0, 0, 0.65)',
          }}
        >
          {/* Hidden local sample picker */}
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm,.aac,.opus"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              const target = attachTargetRef.current;
              if (file && target) {
                void onAttachSampleFile(target, file);
              }
              e.target.value = '';
            }}
          />

          {/* Header */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 shrink-0"
            style={{ borderColor: THEME.borderSubtle }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span style={{ color: THEME.accentLight }}>
                <IconCompare size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold truncate">
                  {t('cmp.title', { count: voices.length })}
                </h2>
                <div
                  className="text-[11.5px] truncate"
                  style={{ color: THEME.textSecondary }}
                >
                  {t('cmp.subtitle')}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={voicesWithRealSample.length === 0}
                onClick={() => void handleToggleSequence()}
                className="min-h-[36px] px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                style={{
                  backgroundColor: isPlayingSequence
                    ? THEME.warningAmber
                    : THEME.accentPrimary,
                  color: THEME.bgDeep,
                }}
              >
                {isPlayingSequence ? <Pause size={13} /> : <Play size={13} />}
                <span>
                  {isPlayingSequence
                    ? t('cmp.stopSeq')
                    : t('cmp.playSeq', { count: voicesWithRealSample.length })}
                </span>
              </button>

              {voices.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    stopSequence();
                    store.clearCompareVoices();
                  }}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-md border text-xs font-semibold"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderSubtle,
                    color: THEME.textSecondary,
                  }}
                >
                  {t('cmp.clear')}
                </button>
              )}

              <button
                type="button"
                onClick={handleClose}
                aria-label={t('common.close')}
                className="min-w-[36px] min-h-[36px] rounded-lg border flex items-center justify-center"
                style={{
                  backgroundColor: THEME.bgSurface,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textPrimary,
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {voices.length === 0 ? (
            <div
              className="rounded-lg border border-dashed p-6 text-center text-xs"
              style={{
                borderColor: THEME.borderStrong,
                color: THEME.textMuted,
              }}
            >
              {t('cmp.empty')}
            </div>
          ) : (
            <div className="w-full overflow-x-auto touch-auto pb-1">
              <div
                className="grid gap-3 min-w-max sm:min-w-0"
                style={{
                  gridTemplateColumns: `repeat(${Math.min(Math.max(voices.length, 1), 3)}, minmax(255px, 1fr))`,
                }}
              >
                {voices.map((voice, idx) => {
                  const slotLetter = String.fromCharCode(65 + idx);
                  const availStyle = formatEngineStateStyle(voice.availability);
                  const isPlayingThis = activePlayingId === voice.id;
                  const sample = voice.sampleAudio;
                  const audioCore = getAudioCore();
                  const realAsset = sample
                    ? audioCore.buffers.getAsset(sample.assetId)
                    : undefined;
                  const hasRealAsset = Boolean(
                    sample &&
                      realAsset &&
                      !realAsset.isDisposed() &&
                      realAsset.length > 0,
                  );

                  const charsText =
                    [
                      formatGenderEs(voice.vocalCharacteristics.gender, locale),
                      voice.vocalCharacteristics.timbre,
                      voice.vocalCharacteristics.style,
                      voice.vocalCharacteristics.pitchProfile,
                    ]
                      .filter(Boolean)
                      .join(' · ') || t('common.notDocumentedPl');

                  return (
                    <div
                      key={voice.id}
                      className="rounded-[6px] p-4 flex flex-col gap-3 transition-colors"
                      style={{
                        backgroundColor: isPlayingThis ? '#1F2822' : '#1A1E24',
                        borderLeft: isPlayingThis
                          ? `2px solid ${THEME.accentPrimary}`
                          : '2px solid transparent',
                      }}
                    >
                      {/* Column Header */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-5 h-5 rounded font-mono text-[10px] font-bold flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: isPlayingThis
                                  ? THEME.accentPrimary
                                  : THEME.accentTint,
                                color: isPlayingThis
                                  ? THEME.bgDeep
                                  : THEME.accentLight,
                              }}
                            >
                              {slotLetter}
                            </span>
                            <span className="text-xs sm:text-sm font-bold truncate">
                              {voice.name}
                            </span>
                          </div>
                          <div
                            className="text-[9px] font-mono truncate mt-0.5"
                            style={{ color: THEME.textMuted }}
                          >
                            {voice.id}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => store.toggleFavorite(voice.id)}
                            aria-label={`Favorito ${voice.name}`}
                            className="w-6 h-6 rounded border flex items-center justify-center"
                            style={{
                              backgroundColor: THEME.bgDeep,
                              borderColor: THEME.borderSubtle,
                              color: voice.isFavorite
                                ? THEME.warningAmber
                                : THEME.textMuted,
                            }}
                          >
                            <Star
                              size={11}
                              fill={
                                voice.isFavorite ? THEME.warningAmber : 'none'
                              }
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isPlayingThis) stopSequence();
                              store.removeCompareVoice(voice.id);
                            }}
                            aria-label={`Quitar ${voice.name} del comparador`}
                            className="w-6 h-6 rounded border flex items-center justify-center"
                            style={{
                              backgroundColor: THEME.bgDeep,
                              borderColor: THEME.borderSubtle,
                              color: THEME.textMuted,
                            }}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      </div>

                      {/* Real Sample Audio Comparison Box */}
                      <div
                        className="rounded-md border p-2.5 flex flex-col gap-2"
                        style={{
                          backgroundColor: hasRealAsset
                            ? THEME.importedTint
                            : THEME.bgDeep,
                          borderColor: hasRealAsset
                            ? THEME.importedBorder
                            : THEME.borderSubtle,
                        }}
                      >
                        {hasRealAsset && sample ? (
                          <>
                            <div className="flex items-center justify-between gap-2 text-[10px]">
                              <span
                                className="font-semibold truncate"
                                style={{ color: THEME.importedLight }}
                                title={sample.fileName}
                              >
                                {sample.fileName}
                              </span>
                              <span
                                className="font-mono text-[9px] px-1.5 py-0.5 rounded border shrink-0"
                                style={{
                                  backgroundColor: THEME.bgDeep,
                                  borderColor: THEME.importedBorder,
                                  color: THEME.importedLight,
                                }}
                              >
                                {sample.origin === 'generated'
                                  ? t('common.generatedFem')
                                  : t('common.importedFem')}
                              </span>
                            </div>

                            <MiniSampleWaveform
                              assetId={sample.assetId}
                              isPlaying={isPlayingThis}
                              isImportedOrigin={sample.origin === 'imported'}
                            />

                            <div
                              className="grid grid-cols-3 gap-1 text-[9px] font-mono"
                              style={{ color: THEME.textSecondary }}
                            >
                              <div>
                                <span style={{ color: THEME.textMuted }}>
                                  {tr('Dur', 'Dur', '时长', '長さ', '길이', 'Длит.')}:{' '}
                                </span>
                                {formatNumber(sample.durationSec, { maximumFractionDigits: 2 })} s
                              </div>
                              <div>
                                <span style={{ color: THEME.textMuted }}>
                                  {tr('Pico', 'Peak', '峰值', 'ピーク', '피크', 'Пик')}:{' '}
                                </span>
                                {typeof sample.peakDbfs === 'number'
                                  ? `${sample.peakDbfs.toFixed(1)} dB`
                                  : '—'}
                              </div>
                              <div>
                                <span style={{ color: THEME.textMuted }}>
                                  RMS:{' '}
                                </span>
                                {typeof sample.rmsDbfs === 'number'
                                  ? `${sample.rmsDbfs.toFixed(1)} dB`
                                  : '—'}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                if (isPlayingSequence) stopSequence();
                                onPlayVoiceSample(voice);
                              }}
                              className="w-full min-h-[34px] rounded font-bold text-xs flex items-center justify-center gap-1.5"
                              style={{
                                backgroundColor: isPlayingThis
                                  ? THEME.accentPrimary
                                  : THEME.importedSlate,
                                color: THEME.bgDeep,
                              }}
                            >
                              {isPlayingThis ? (
                                <>
                                  <Pause size={12} />
                                  <span>{t('common.stop')} {slotLetter}</span>
                                </>
                              ) : (
                                <>
                                  <Play size={12} />
                                  <span>{t('gen.playSample')} {slotLetter}</span>
                                </>
                              )}
                            </button>
                          </>
                        ) : (
                          <div className="flex flex-col gap-2 py-1 text-center">
                            <span
                              className="text-[11px] leading-snug"
                              style={{ color: THEME.warningAmber }}
                            >
                              {t('cmp.noSample')}
                            </span>
                            <div className="flex flex-col gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  attachTargetRef.current = voice;
                                  fileInputRef.current?.click();
                                }}
                                className="w-full min-h-[34px] rounded-[5px] border text-[11.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                                style={{
                                  backgroundColor: THEME.bgSurface,
                                  borderColor: THEME.importedBorder,
                                  color: THEME.importedLight,
                                }}
                              >
                                <IconUpload size={12} />
                                <span>{t('cmp.attachLocal')}</span>
                              </button>
                              {hasActiveClipPcm && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onSaveActiveClipAsSample(voice)
                                  }
                                  className="w-full min-h-[32px] rounded-[5px] border text-[11.5px] font-medium cursor-pointer"
                                  style={{
                                    backgroundColor: THEME.bgPanel,
                                    borderColor: THEME.accentMuted,
                                    color: THEME.accentLight,
                                  }}
                                >
                                  {t('cmp.saveCurrentClip')}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Documented Technical Metadata Table */}
                      <div
                        className="rounded border p-2 flex flex-col gap-1 text-[10px]"
                        style={{
                          backgroundColor: THEME.bgDeep,
                          borderColor: THEME.borderSubtle,
                        }}
                      >
                        <div className="flex justify-between gap-2">
                          <span style={{ color: THEME.textMuted }}>{t('cmp.state')}</span>
                          <span
                            className="font-mono font-semibold"
                            style={{ color: availStyle.color }}
                          >
                            {t(`engine.${voice.availability}` as TranslationKey)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span style={{ color: THEME.textMuted }}>{t('cmp.engine')}</span>
                          <span className="font-mono text-right truncate">
                            {voice.sourceEngine.providerName}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span style={{ color: THEME.textMuted }}>{t('cmp.model')}</span>
                          <span
                            className="font-mono text-right truncate"
                            style={{
                              color: voice.modelId
                                ? THEME.textPrimary
                                : THEME.textMuted,
                            }}
                            title={voice.modelId ?? t('common.notDocumented')}
                          >
                            {voice.modelId ?? t('common.notDocumented')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span style={{ color: THEME.textMuted }}>{t('cmp.language')}</span>
                          <span className="font-mono text-right truncate">
                            {voice.languageLabel ??
                              voice.language ??
                              t('common.notDocumented')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span style={{ color: THEME.textMuted }}>{t('cmp.accent')}</span>
                          <span
                            className="font-mono text-right truncate"
                            style={{
                              color: voice.accent
                                ? THEME.textPrimary
                                : THEME.textMuted,
                            }}
                          >
                            {voice.accent ?? t('common.notDocumented')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span style={{ color: THEME.textMuted }}>
                            {t('cmp.license')}
                          </span>
                          <span
                            className="font-mono text-right truncate"
                            style={{
                              color: voice.license
                                ? THEME.textPrimary
                                : THEME.textMuted,
                            }}
                          >
                            {voice.license ?? t('common.notDocumentedFem')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span style={{ color: THEME.textMuted }}>
                            {t('cmp.sampleRate')}
                          </span>
                          <span className="font-mono text-right">
                            {voice.capabilities.sampleRate
                              ? `${formatNumber(voice.capabilities.sampleRate / 1000, { maximumFractionDigits: 1 })} kHz`
                              : t('common.notDocumented')}
                          </span>
                        </div>
                        <div className="pt-1 border-t" style={{ borderColor: THEME.borderSubtle }}>
                          <span style={{ color: THEME.textMuted }}>
                            {t('cmp.characteristics')}:{' '}
                          </span>
                          <span style={{ color: THEME.textSecondary }}>
                            {charsText}
                          </span>
                        </div>
                      </div>

                      {/* Capabilities + Tags */}
                      <div className="flex flex-wrap gap-1">
                        {voice.capabilities.outputsPcmBuffer && (
                          <span
                            className="text-[9px] px-1.5 py-0.5 rounded border"
                            style={{
                              backgroundColor: THEME.accentTint,
                              borderColor: THEME.accentMuted,
                              color: THEME.accentLight,
                            }}
                          >
                            {t('vp.wavExportable')}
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
                            {t('vp.supportsDsp')}
                          </span>
                        )}
                        {voice.tags.slice(0, 5).map((t) => (
                          <span
                            key={t}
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
                      </div>

                      {/* Select Voice into Active Segment */}
                      <button
                        type="button"
                        onClick={() => {
                          stopSequence();
                          onSelectVoice(voice);
                          onClose();
                        }}
                        className="mt-auto w-full min-h-[34px] rounded border text-xs font-semibold"
                        style={{
                          backgroundColor: THEME.bgPanel,
                          borderColor: THEME.accentPrimary,
                          color: THEME.accentLight,
                        }}
                      >
                        {t('cmp.assignActive')}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </MenuOverlay>
  );
};
