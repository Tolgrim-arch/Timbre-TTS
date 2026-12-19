import { Download, Pause, Play, Repeat, Upload, Volume2, VolumeX } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { THEME } from '../../constants';
import { useI18n } from '../../i18n';
import { DESIGN_TOKENS } from '../../styles/designTokens';
import { clamp, gameAudio } from '../../utils/helper';
import type { SynthesizedClip } from '../../voiceEngine';
import { QuickExportPopover } from './QuickExportPopover';

export interface CompactAudioPlayerBarProps {
  clip: SynthesizedClip | null;
  durationSec: number;
  isPlaying: boolean;
  isLiveSpeechOnly?: boolean;
  loopEnabled?: boolean;
  onToggleLoop?: () => void;
  originalBypass?: boolean;
  onToggleOriginalBypass?: (bypass: boolean) => void;
  onImportAudio?: () => void;
  masterVolume: number;
  masterMuted: boolean;
  canExportActiveWav: boolean;
  canExportMixdownWav: boolean;
  mixdownLabel?: string;
  isExportingWav?: boolean;
  playheadSecRef: React.MutableRefObject<number>;
  getLivePlayheadSec: () => number;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onVolumeChange: (nextVol: number) => void;
  onToggleMute: () => void;
  onExportActiveWav: () => void;
  onExportMixdownWav: () => void;
  onOpenAdvancedExport: () => void;
  /** Optional subtle note shown when empty */
  emptyHint?: string;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? Math.floor(sec) : 0);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Single-row compact bottom player bar (~66px):
 * - Left: circular 40px Play/Pause + tabular timecode (`00:00 / 00:00` with PCM;
 *   elapsed-only `00:08` during live preview without PCM duration).
 * - Center: stacked flex column — quiet status label strictly ABOVE the waveform /
 *   hairline progress track (`mb-1`), zero overlap. Real PCM bars rendered from clip peaks.
 * - Right: directly usable mute toggle + inline sage volume slider (0–100%) + Exportar popover.
 */
export const CompactAudioPlayerBar: React.FC<CompactAudioPlayerBarProps> = ({
  clip,
  durationSec,
  isPlaying,
  isLiveSpeechOnly = false,
  loopEnabled = false,
  onToggleLoop,
  originalBypass = false,
  onToggleOriginalBypass,
  onImportAudio,
  masterVolume,
  masterMuted,
  canExportActiveWav,
  canExportMixdownWav,
  mixdownLabel,
  isExportingWav = false,
  playheadSecRef,
  getLivePlayheadSec,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onExportActiveWav,
  onExportMixdownWav,
  onOpenAdvancedExport,
  emptyHint,
}) => {
  const { t } = useI18n();
  const resolvedEmptyHint = emptyHint ?? t('player.emptyHint');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const waveBoxRef = useRef<HTMLDivElement>(null);
  const timeTextRef = useRef<HTMLSpanElement>(null);
  const hoverLineRef = useRef<HTMLDivElement>(null);
  const hoverPillRef = useRef<HTMLDivElement>(null);
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const [showExportPopover, setShowExportPopover] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const expWrapRef = useRef<HTMLDivElement>(null);
  const isSeekingRef = useRef(false);

  const peaks = clip?.wetPeaks ?? null;
  const hasRealPcm = Boolean(
    clip && peaks && peaks.length >= 2 && clip.durationSec > 0,
  );
  // Real PCM duration for seek & `00:00 / 00:00`. Live speech without PCM tracks elapsed-only.
  const pcmDuration = hasRealPcm ? Math.max(0, clip!.durationSec) : 0;
  const seekDuration = hasRealPcm
    ? pcmDuration
    : isLiveSpeechOnly
      ? Math.max(0, durationSec)
      : 0;

  // 60 FPS real PCM vertical-bar waveform + timecode update (zero React re-renders!)
  const latestRef = useRef({
    peaks,
    hasRealPcm,
    pcmDuration,
    seekDuration,
    isPlaying,
    isLiveSpeechOnly,
  });
  latestRef.current = {
    peaks,
    hasRealPcm,
    pcmDuration,
    seekDuration,
    isPlaying,
    isLiveSpeechOnly,
  };

  useEffect(() => {
    let rafId = 0;

    const paint = () => {
      const {
        peaks: pks,
        hasRealPcm: hasPcm,
        pcmDuration: pDur,
        seekDuration: sDur,
        isPlaying: isPlayingNow,
        isLiveSpeechOnly: liveOnly,
      } = latestRef.current;
      const rawTime = getLivePlayheadSec();
      const safeRawTime = Number.isFinite(rawTime) ? Math.max(0, rawTime) : 0;
      const curTime =
        sDur > 0
          ? clamp(safeRawTime, 0, sDur)
          : isPlayingNow
            ? safeRawTime
            : 0;
      if (sDur > 0) {
        playheadSecRef.current = curTime;
      }

      if (timeTextRef.current) {
        if (hasPcm && pDur > 0) {
          timeTextRef.current.textContent = `${formatClock(curTime)} / ${formatClock(pDur)}`;
        } else if (liveOnly || isPlayingNow) {
          // Elapsed-only during live preview without PCM duration (never shows `/ 00:00`)
          timeTextRef.current.textContent = formatClock(curTime);
        } else {
          timeTextRef.current.textContent = '00:00 / 00:00';
        }
      }

      const canvas = canvasRef.current;
      const box = waveBoxRef.current;
      if (!canvas || !box) return;

      const rect = box.getBoundingClientRect();
      const width = Math.max(60, Math.floor(rect.width));
      const height = Math.max(10, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const midY = height / 2;
      const progressFrac = sDur > 0 ? clamp(curTime / sDur, 0, 1) : 0;
      const progressX = progressFrac * width;

      if (!hasPcm || !pks || pks.length < 2) {
        // Honest flat hairline progress track (ZERO fake/random bars)
        const trackY = Math.round(midY);
        const trackH = 2;
        const radius = 1;

        ctx.fillStyle = DESIGN_TOKENS.bgElevated;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(0, trackY - 1, width, trackH, radius);
        } else {
          ctx.rect(0, trackY - 1, width, trackH);
        }
        ctx.fill();

        if (sDur > 0 && (isPlayingNow || progressFrac > 0)) {
          const fillW = Math.min(width, Math.max(3, progressX));
          ctx.fillStyle = DESIGN_TOKENS.accent;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(0, trackY - 1, fillW, trackH, radius);
          } else {
            ctx.rect(0, trackY - 1, fillW, trackH);
          }
          ctx.fill();

          const dotX = clamp(progressX, 4, Math.max(4, width - 4));
          ctx.fillStyle = DESIGN_TOKENS.accentHover;
          ctx.beginPath();
          ctx.arc(dotX, trackY, Math.max(0, isPlayingNow ? 4 : 3), 0, Math.PI * 2);
          ctx.fill();
        } else if (isPlayingNow) {
          const segW = Math.min(width * 0.28, Math.max(36, width * 0.18));
          const cycleMs = 1800;
          const phase = (performance.now() % cycleMs) / cycleMs;
          const startX = -segW + phase * (width + segW);
          const drawX0 = Math.max(0, startX);
          const drawX1 = Math.min(width, startX + segW);
          if (drawX1 > drawX0) {
            ctx.fillStyle = DESIGN_TOKENS.accent;
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
              ctx.roundRect(drawX0, trackY - 1, drawX1 - drawX0, trackH, radius);
            } else {
              ctx.rect(drawX0, trackY - 1, drawX1 - drawX0, trackH);
            }
            ctx.fill();
          }
        }
        return;
      }

      // Crisp real PCM vertical bars in calm sage
      const barWidth = 2;
      const gap = 2;
      const stride = barWidth + gap;
      const barCount = Math.max(8, Math.floor(width / stride));
      const pairCount = Math.floor(pks.length / 2);
      const maxHalfH = Math.max(4, height / 2 - 3);

      for (let i = 0; i < barCount; i++) {
        const startPair = Math.floor((i / barCount) * pairCount);
        const endPair = Math.max(
          startPair + 1,
          Math.floor(((i + 1) / barCount) * pairCount),
        );
        let peakMag = 0;
        for (let k = startPair; k < endPair && k < pairCount; k++) {
          const minV = Math.abs(pks[k * 2] ?? 0);
          const maxV = Math.abs(pks[k * 2 + 1] ?? 0);
          const m = minV > maxV ? minV : maxV;
          if (m > peakMag) peakMag = m;
        }
        const amp = clamp(peakMag, 0, 1);
        const halfH = Math.max(1.5, amp * maxHalfH);
        const x = i * stride;
        ctx.fillStyle = x <= progressX ? DESIGN_TOKENS.accent : DESIGN_TOKENS.waveUnplayed;
        ctx.fillRect(x, midY - halfH, barWidth, halfH * 2);
      }

      if (progressFrac > 0 && progressFrac < 1) {
        ctx.fillStyle = DESIGN_TOKENS.playhead;
        ctx.fillRect(Math.round(progressX), 2, 1.5, Math.max(0, height - 4));
      }
    };

    const tick = () => {
      paint();
      if (latestRef.current.isPlaying) {
        rafId = requestAnimationFrame(tick);
      }
    };

    tick();
    const onResize = () => paint();
    window.addEventListener('resize', onResize);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [
    hasRealPcm,
    peaks,
    pcmDuration,
    seekDuration,
    isPlaying,
    isLiveSpeechOnly,
    getLivePlayheadSec,
    playheadSecRef,
  ]);

  const updateHoverPreview = (clientX: number | null) => {
    const line = hoverLineRef.current;
    const pill = hoverPillRef.current;
    const box = waveBoxRef.current;
    if (!line || !pill || !box || clientX === null || seekDuration <= 0) {
      if (line) line.style.opacity = '0';
      if (pill) pill.style.opacity = '0';
      return;
    }
    const rect = box.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const localX = clamp(clientX - rect.left, 0, width);
    const frac = localX / width;
    const hoverSec = frac * seekDuration;
    line.style.left = `${localX.toFixed(1)}px`;
    line.style.opacity = '1';
    pill.textContent = formatClock(hoverSec);
    const clampedPillX = clamp(localX, 22, Math.max(22, width - 22));
    pill.style.left = `${clampedPillX.toFixed(1)}px`;
    pill.style.opacity = '1';
  };

  const seekFromClientX = (clientX: number) => {
    const box = waveBoxRef.current;
    if (!box || seekDuration <= 0) return;
    const rect = box.getBoundingClientRect();
    const frac = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    onSeek(frac * seekDuration);
    updateHoverPreview(clientX);
  };

  const closeExportPopover = (restoreFocus = false) => {
    setShowExportPopover(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => exportBtnRef.current?.focus());
    }
  };

  return (
    <div
      className="w-full shrink-0 border-t px-4 sm:px-6 h-[64px] flex items-center gap-3 sm:gap-4 relative z-20"
      style={{
        backgroundColor: 'var(--vf-bg-secondary)',
        borderColor: 'var(--vf-border-subtle)',
      }}
    >
      {/* Left: Clean Play/Pause + optional Loop + Tabular Timecode (zero nested box) */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            gameAudio.playCrispClick();
            onTogglePlay();
          }}
          aria-label={isPlaying ? t('player.pauseAria') : t('player.playAria')}
          title={isPlaying ? t('player.pauseTitle') : t('player.playTitle')}
          className="vf-pressable w-10 h-10 rounded-full flex items-center justify-center shrink-0 hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
          style={{
            backgroundColor: isPlaying
              ? 'var(--vf-accent-soft)'
              : 'var(--vf-bg-elevated)',
            color: isPlaying
              ? 'var(--vf-accent)'
              : 'var(--vf-text-primary)',
          }}
        >
          {isPlaying ? (
            <Pause size={18} />
          ) : (
            <Play size={18} className="translate-x-[1px]" />
          )}
        </button>

        {onToggleLoop && (
          <button
            type="button"
            onClick={() => {
              gameAudio.playCrispClick();
              onToggleLoop();
            }}
            aria-label={loopEnabled ? t('player.loopDisableAria') : t('player.loopEnableAria')}
            aria-pressed={loopEnabled}
            title={loopEnabled ? t('player.loopActiveTitle') : t('player.loopTitle')}
            className="w-8 h-8 rounded-[6px] hidden sm:flex items-center justify-center shrink-0 transition-colors hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
            style={{
              backgroundColor: loopEnabled ? 'var(--vf-accent-soft)' : 'transparent',
              color: loopEnabled ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
            }}
          >
            <Repeat size={15} />
          </button>
        )}

        <span
          ref={timeTextRef}
          className="font-mono text-[12px] tracking-tight whitespace-nowrap hidden min-[440px]:inline"
          style={{
            color:
              hasRealPcm || isLiveSpeechOnly || isPlaying
                ? 'var(--vf-text-primary)'
                : 'var(--vf-text-secondary)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {hasRealPcm
            ? `00:00 / ${formatClock(pcmDuration)}`
            : isLiveSpeechOnly || isPlaying
              ? '00:00'
              : '00:00 / 00:00'}
        </span>
      </div>

      {/* Center: Dedicated stacked flex column — status label strictly ABOVE the track/waveform */}
      <div className="flex-1 min-w-0 flex flex-col justify-center">
        {!hasRealPcm && (
          <div className="flex items-center gap-2 min-w-0 mb-1.5">
            <span
              className="text-[12px] leading-tight truncate select-none"
              style={{
                color: isLiveSpeechOnly || isPlaying ? THEME.accentLight : 'var(--vf-text-secondary)',
              }}
            >
              {isLiveSpeechOnly || isPlaying
                ? t('player.livePreview')
                : resolvedEmptyHint}
            </span>
            {onImportAudio && !isLiveSpeechOnly && !isPlaying && (
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  onImportAudio();
                }}
                className="vf-pressable inline-flex items-center gap-1 text-[12px] font-medium whitespace-nowrap hover:underline cursor-pointer shrink-0"
                style={{ color: 'var(--vf-accent)' }}
              >
                <Upload size={12} />
                <span>{t('common.importAudio')}</span>
              </button>
            )}
          </div>
        )}

        <div
          ref={waveBoxRef}
          role="slider"
          tabIndex={seekDuration > 0 ? 0 : -1}
          data-dragging={isScrubbing ? 'true' : undefined}
          aria-label={t('player.positionAria')}
          aria-valuemin={0}
          aria-valuemax={Number(Math.max(seekDuration, 0).toFixed(2))}
          aria-valuenow={Number(
            clamp(playheadSecRef.current, 0, Math.max(seekDuration, 0)).toFixed(2),
          )}
          onPointerDown={(e) => {
            if (seekDuration <= 0) return;
            isSeekingRef.current = true;
            setIsScrubbing(true);
            if (e.currentTarget.isConnected) {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore synthetic capture error
              }
            }
            seekFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (seekDuration <= 0) return;
            if (isSeekingRef.current) {
              seekFromClientX(e.clientX);
            } else {
              updateHoverPreview(e.clientX);
            }
          }}
          onPointerLeave={() => {
            if (!isSeekingRef.current) {
              updateHoverPreview(null);
            }
          }}
          onPointerUp={(e) => {
            if (!isSeekingRef.current) return;
            isSeekingRef.current = false;
            setIsScrubbing(false);
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                // Ignore
              }
            }
          }}
          onPointerCancel={() => {
            isSeekingRef.current = false;
            setIsScrubbing(false);
            updateHoverPreview(null);
          }}
          onLostPointerCapture={() => {
            isSeekingRef.current = false;
            setIsScrubbing(false);
            updateHoverPreview(null);
          }}
          onKeyDown={(e) => {
            if (seekDuration <= 0) return;
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              onSeek(clamp(playheadSecRef.current + 1, 0, seekDuration));
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              onSeek(clamp(playheadSecRef.current - 1, 0, seekDuration));
            }
          }}
          className={`w-full relative flex items-center touch-none select-none ${
            hasRealPcm ? 'h-[36px]' : 'h-[12px]'
          } ${seekDuration > 0 ? (isScrubbing ? 'cursor-grabbing' : 'cursor-pointer') : 'cursor-default'}`}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full block"
            aria-hidden="true"
          />
          {/* Sleek non-overlapping hairline hover seek cursor + floating timestamp pill */}
          <div
            ref={hoverLineRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 w-px -translate-x-1/2"
            style={{
              opacity: 0,
              backgroundColor: 'var(--vf-text-secondary)',
              transition: 'opacity var(--vf-dur-fast) var(--vf-ease-out)',
            }}
          />
          <div
            ref={hoverPillRef}
            aria-hidden="true"
            className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded-[4px] border font-mono text-[10.5px] leading-none whitespace-nowrap"
            style={{
              opacity: 0,
              backgroundColor: 'var(--vf-bg-elevated)',
              borderColor: 'var(--vf-border-subtle)',
              color: 'var(--vf-text-primary)',
              fontVariantNumeric: 'tabular-nums',
              boxShadow: 'var(--vf-shadow-popover)',
              transition: 'opacity var(--vf-dur-fast) var(--vf-ease-out)',
            }}
          >
            00:00
          </div>
        </div>
      </div>

      {/* Right: Optional Original/Procesada toggle + Mute + Volume Slider + Exportar */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {onToggleOriginalBypass && (
          <div
            role="group"
            aria-label={t('player.compareOrigProcAria')}
            className="hidden md:flex items-center rounded-[6px] p-0.5 border shrink-0"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              borderColor: 'var(--vf-border-subtle)',
            }}
          >
            <button
              type="button"
              aria-pressed={originalBypass}
              onClick={() => {
                if (!originalBypass) {
                  gameAudio.playCrispClick();
                  onToggleOriginalBypass(true);
                }
              }}
              className="h-7 px-2.5 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: originalBypass ? 'var(--vf-bg-elevated)' : 'transparent',
                color: originalBypass ? 'var(--vf-warning)' : 'var(--vf-text-secondary)',
              }}
            >
              {t('common.original')}
            </button>
            <button
              type="button"
              aria-pressed={!originalBypass}
              onClick={() => {
                if (originalBypass) {
                  gameAudio.playCrispClick();
                  onToggleOriginalBypass(false);
                }
              }}
              className="h-7 px-2.5 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: !originalBypass ? 'var(--vf-accent-soft)' : 'transparent',
                color: !originalBypass ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
              }}
            >
              {t('common.processed')}
            </button>
          </div>
        )}

        <div className="flex items-center gap-2" aria-label={t('player.masterVolAria')}>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={masterMuted ? t('common.unmute') : t('common.mute')}
            title={masterMuted ? t('common.unmute') : t('common.mute')}
            className="w-8 h-8 rounded-[6px] flex items-center justify-center transition-colors hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
            style={{
              color:
                masterMuted || masterVolume <= 0.001
                  ? 'var(--vf-error)'
                  : 'var(--vf-text-secondary)',
            }}
          >
            {masterMuted || masterVolume <= 0.001 ? (
              <VolumeX size={16} />
            ) : (
              <Volume2 size={16} />
            )}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={masterMuted ? 0 : masterVolume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            aria-label={t('player.volLevelAria')}
            className="hidden min-[520px]:block w-16 sm:w-20 h-1 cursor-pointer vf-slider"
          />
        </div>

        {/* Contextual Exportar ghost button + Popover */}
        <div ref={expWrapRef} className="relative shrink-0">
          <button
            ref={exportBtnRef}
            type="button"
            data-export-toggle="true"
            aria-haspopup="menu"
            aria-expanded={showExportPopover}
            onClick={() => {
              setShowExportPopover((v) => !v);
              gameAudio.playCrispClick();
            }}
            className="vf-pressable h-9 px-3 rounded-[6px] text-[13.5px] font-medium flex items-center gap-2 whitespace-nowrap hover:bg-[var(--vf-bg-elevated)] hover:text-[var(--vf-text-primary)] cursor-pointer"
            style={{
              backgroundColor: showExportPopover
                ? 'var(--vf-bg-elevated)'
                : 'transparent',
              color: showExportPopover
                ? 'var(--vf-accent)'
                : 'var(--vf-text-primary)',
            }}
          >
            <Download size={16} className="shrink-0" />
            <span className="max-[400px]:hidden">{t('common.export')}</span>
          </button>

          <QuickExportPopover
            open={showExportPopover}
            canExportActiveWav={canExportActiveWav}
            canExportMixdownWav={canExportMixdownWav}
            mixdownLabel={mixdownLabel}
            isExporting={isExportingWav}
            anchor="above"
            onExportActiveWav={() => {
              closeExportPopover(false);
              onExportActiveWav();
            }}
            onExportMixdownWav={() => {
              closeExportPopover(false);
              onExportMixdownWav();
            }}
            onOpenAdvancedExport={() => {
              closeExportPopover(false);
              onOpenAdvancedExport();
            }}
            onClose={() => closeExportPopover(true)}
          />
        </div>
      </div>
    </div>
  );
};
