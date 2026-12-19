import { Pause, Play, Repeat, Volume2, VolumeX } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getAudioCore } from '../../audio/core';
import { useI18n } from '../../i18n';
import { DESIGN_TOKENS } from '../../styles/designTokens';
import { clamp, gameAudio } from '../../utils/helper';
import { QuickExportPopover } from '../studio/QuickExportPopover';
import { IconStop, StudioTooltip } from '../ui';
import { IconNextSkip, IconPrevSkip } from './EditAudioIcons';

export interface EditAudioTransportBarProps {
  mode: 'waveform' | 'multitrack';
  isPlaying: boolean;
  loopEnabled: boolean;
  durationSec: number;
  statusLabel?: string | null;
  hasSelection?: boolean;
  selectionRangeLabel?: string | null;
  masterVolume: number;
  masterMuted: boolean;
  canExportActiveWav: boolean;
  canExportMixdownWav: boolean;
  mixdownLabel?: string;
  isExportingWav?: boolean;
  /** Optional A/B + Bypass controls (used in single-audio mode) */
  activeAbSlot?: 'A' | 'B';
  dspBypass?: boolean;
  onSelectAbSlot?: (slot: 'A' | 'B') => void;
  onToggleBypass?: () => void;
  /** Real 60 FPS live timecode getter */
  getLivePlayheadSec: () => number;
  /** Optional multitrack project ref getter for live peak metering */
  getMultitrackPeakDb?: () => number;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onPrevMarker: () => void;
  onNextMarker: () => void;
  onSeek?: (timeSec: number) => void;
  onVolumeChange: (nextVol: number) => void;
  onToggleMute: () => void;
  onExportActiveWav: () => void;
  onExportMixdownWav: () => void;
  onOpenAdvancedExport: () => void;
}

function formatTimecodeMs(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/**
 * Unified compact single-row bottom transport & player bar (`56px`) for `Editar audio`.
 * Drives both `Un único audio`, `Multipista`, and the collapsible `Mezclador` without
 * stacking duplicate transport bars. Live timecode & real PCM peak meter update at 60 FPS
 * via DOM refs (zero React re-renders during playback).
 */
export const EditAudioTransportBar: React.FC<EditAudioTransportBarProps> = ({
  mode,
  isPlaying,
  loopEnabled,
  durationSec,
  statusLabel,
  hasSelection = false,
  selectionRangeLabel,
  masterVolume,
  masterMuted,
  canExportActiveWav,
  canExportMixdownWav,
  mixdownLabel,
  isExportingWav = false,
  activeAbSlot,
  dspBypass,
  onSelectAbSlot,
  onToggleBypass,
  getLivePlayheadSec,
  getMultitrackPeakDb,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onPrevMarker,
  onNextMarker,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onExportActiveWav,
  onExportMixdownWav,
  onOpenAdvancedExport,
}) => {
  const { t, tr } = useI18n();
  const audioCore = getAudioCore();
  const timeRef = useRef<HTMLSpanElement>(null);
  const meterFillRef = useRef<HTMLDivElement>(null);
  const meterDbRef = useRef<HTMLSpanElement>(null);
  const scrubTrackRef = useRef<HTMLDivElement>(null);
  const scrubFillRef = useRef<HTMLDivElement>(null);
  const scrubHoverLineRef = useRef<HTMLDivElement>(null);
  const scrubHoverPillRef = useRef<HTMLDivElement>(null);
  const exportBtnRef = useRef<HTMLButtonElement>(null);
  const isScrubbingRef = useRef(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [showExportPopover, setShowExportPopover] = useState(false);

  const livePropsRef = useRef({
    durationSec,
    getLivePlayheadSec,
    getMultitrackPeakDb,
    mode,
    isPlaying,
  });
  livePropsRef.current = {
    durationSec,
    getLivePlayheadSec,
    getMultitrackPeakDb,
    mode,
    isPlaying,
  };

  useEffect(() => {
    let rafId = 0;

    const paint = () => {
      const {
        durationSec: totalSec,
        getLivePlayheadSec: getSec,
        getMultitrackPeakDb: getMtPeak,
        mode: activeMode,
        isPlaying: playingNow,
      } = livePropsRef.current;
      const cur = Math.max(0, Number.isFinite(getSec()) ? getSec() : 0);

      if (timeRef.current) {
        timeRef.current.textContent =
          totalSec > 0
            ? `${formatTimecodeMs(cur)} / ${formatTimecodeMs(totalSec)}`
            : formatTimecodeMs(cur);
      }

      if (scrubFillRef.current) {
        const frac = totalSec > 0 ? clamp(cur / totalSec, 0, 1) * 100 : 0;
        scrubFillRef.current.style.width = `${frac.toFixed(2)}%`;
      }

      if (meterFillRef.current || meterDbRef.current) {
        let peakDb = -Infinity;
        if (playingNow) {
          if (activeMode === 'multitrack' && getMtPeak) {
            peakDb = getMtPeak();
          } else {
            const live = audioCore.analyzer.getLiveMetrics();
            if (live.source !== 'idle') {
              peakDb = live.peakDb;
            }
          }
        }
        const pct =
          !Number.isFinite(peakDb) || peakDb <= -60
            ? 0
            : clamp(((peakDb + 60) / 60) * 100, 0, 100);
        if (meterFillRef.current) {
          meterFillRef.current.style.width = `${pct.toFixed(1)}%`;
          meterFillRef.current.style.backgroundColor =
            peakDb > 0
              ? DESIGN_TOKENS.error
              : peakDb > -3
                ? DESIGN_TOKENS.warning
                : DESIGN_TOKENS.accent;
        }
        if (meterDbRef.current) {
          if (!Number.isFinite(peakDb) || peakDb <= -80) {
            meterDbRef.current.textContent = '−∞ dB';
            meterDbRef.current.style.color = DESIGN_TOKENS.textSecondary;
          } else {
            meterDbRef.current.textContent = `${peakDb > 0 ? '+' : ''}${peakDb.toFixed(1)} dB`;
            meterDbRef.current.style.color =
              peakDb > 0
                ? DESIGN_TOKENS.error
                : peakDb > -3
                  ? DESIGN_TOKENS.warning
                  : DESIGN_TOKENS.accent;
          }
        }
      }

      if (playingNow) {
        rafId = requestAnimationFrame(paint);
      }
    };

    paint();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [audioCore.analyzer, isPlaying, durationSec, mode]);

  const updateScrubHover = (clientX: number | null) => {
    const track = scrubTrackRef.current;
    const line = scrubHoverLineRef.current;
    const pill = scrubHoverPillRef.current;
    if (!track || !line || !pill || clientX === null || durationSec <= 0 || !onSeek) {
      if (line) line.style.opacity = '0';
      if (pill) pill.style.opacity = '0';
      return;
    }
    const rect = track.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const localX = clamp(clientX - rect.left, 0, width);
    const hoverSec = (localX / width) * durationSec;
    line.style.left = `${localX.toFixed(1)}px`;
    line.style.opacity = '1';
    pill.textContent = formatTimecodeMs(hoverSec).slice(0, 5);
    const clampedX = clamp(localX, 24, Math.max(24, width - 24));
    pill.style.left = `${clampedX.toFixed(1)}px`;
    pill.style.opacity = '1';
  };

  const seekAtClientX = (clientX: number) => {
    const track = scrubTrackRef.current;
    if (!track || !onSeek || durationSec <= 0) return;
    const rect = track.getBoundingClientRect();
    const frac = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    onSeek(frac * durationSec);
    updateScrubHover(clientX);
  };

  const closeExportPopover = (restoreFocus = false) => {
    setShowExportPopover(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => exportBtnRef.current?.focus());
    }
  };

  return (
    <div
      className="w-full shrink-0 border-t px-3 sm:px-5 h-[56px] flex items-center justify-between gap-2 sm:gap-4 relative z-20"
      style={{
        backgroundColor: 'var(--vf-bg-secondary)',
        borderColor: 'var(--vf-border-subtle)',
      }}
    >
      {/* Sleek top-edge interactive scrub bar with hover hairline & floating time pill */}
      {onSeek && durationSec > 0 && (
        <div
          ref={scrubTrackRef}
          role="slider"
          tabIndex={0}
          data-dragging={isScrubbing ? 'true' : undefined}
          aria-label={t('player.positionAria')}
          aria-valuemin={0}
          aria-valuemax={Number(Math.max(durationSec, 0).toFixed(2))}
          aria-valuenow={Number(clamp(getLivePlayheadSec(), 0, Math.max(durationSec, 0)).toFixed(2))}
          onPointerDown={(e) => {
            e.stopPropagation();
            isScrubbingRef.current = true;
            setIsScrubbing(true);
            if (e.currentTarget.isConnected) {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore
              }
            }
            seekAtClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (isScrubbingRef.current) {
              seekAtClientX(e.clientX);
            } else {
              updateScrubHover(e.clientX);
            }
          }}
          onPointerLeave={() => {
            if (!isScrubbingRef.current) updateScrubHover(null);
          }}
          onPointerUp={(e) => {
            if (!isScrubbingRef.current) return;
            isScrubbingRef.current = false;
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
            isScrubbingRef.current = false;
            setIsScrubbing(false);
            updateScrubHover(null);
          }}
          onLostPointerCapture={() => {
            isScrubbingRef.current = false;
            setIsScrubbing(false);
            updateScrubHover(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              onSeek(clamp(getLivePlayheadSec() + 1, 0, durationSec));
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              onSeek(clamp(getLivePlayheadSec() - 1, 0, durationSec));
            }
          }}
          className={`absolute left-0 right-0 -top-[5px] h-[10px] flex items-center touch-none select-none z-10 ${
            isScrubbing ? 'cursor-grabbing' : 'cursor-pointer'
          }`}
        >
          <div className="w-full h-[2px] relative" style={{ backgroundColor: 'transparent' }}>
            <div
              ref={scrubFillRef}
              className="h-full"
              style={{
                width: '0%',
                backgroundColor: 'var(--vf-accent)',
              }}
            />
          </div>
          <div
            ref={scrubHoverLineRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 w-px -translate-x-1/2"
            style={{
              opacity: 0,
              backgroundColor: 'var(--vf-text-primary)',
              transition: 'opacity var(--vf-dur-fast) var(--vf-ease-out)',
            }}
          />
          <div
            ref={scrubHoverPillRef}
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
      )}

      {/* Left: Transport Controls + Live Tabular Timecode */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <StudioTooltip content={t('edit.transport.prevMarker')} side="top">
          <button
            type="button"
            aria-label={t('edit.transport.prevMarker')}
            onClick={() => {
              gameAudio.playCrispClick();
              onPrevMarker();
            }}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
          >
            <IconPrevSkip size={13} />
          </button>
        </StudioTooltip>

        <StudioTooltip
          content={isPlaying ? t('common.pause') : t('common.play')}
          shortcut={tr('Espacio', 'Space', '空格', 'Space', 'Space', 'Пробел')}
          side="top"
        >
          <button
            type="button"
            aria-label={isPlaying ? t('common.pause') : t('common.play')}
            onClick={() => {
              gameAudio.playCrispClick();
              onTogglePlay();
            }}
            className="vf-pressable w-9 h-9 rounded-full flex items-center justify-center bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] active:bg-[var(--vf-accent-active)] cursor-pointer shrink-0"
            style={{ color: 'var(--vf-accent-text-on)' }}
          >
            {isPlaying ? (
              <Pause size={16} />
            ) : (
              <Play size={16} className="translate-x-[1px]" />
            )}
          </button>
        </StudioTooltip>

        <StudioTooltip content={t('edit.transport.stopTitle')} shortcut={tr('Shift+Espacio', 'Shift+Space', 'Shift+空格', 'Shift+Space', 'Shift+Space', 'Shift+Пробел')} side="top">
          <button
            type="button"
            aria-label={t('common.stop')}
            onClick={() => {
              gameAudio.playCrispClick();
              onStop();
            }}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
          >
            <IconStop size={11} />
          </button>
        </StudioTooltip>

        <StudioTooltip content={t('edit.transport.loopTitle')} shortcut="L" side="top">
          <button
            type="button"
            aria-label={loopEnabled ? t('player.loopDisableAria') : t('player.loopEnableAria')}
            aria-pressed={loopEnabled}
            onClick={() => {
              gameAudio.playCrispClick();
              onToggleLoop();
            }}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center transition-colors hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
            style={{
              backgroundColor: loopEnabled ? 'var(--vf-accent-soft)' : 'transparent',
              color: loopEnabled ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
            }}
          >
            <Repeat size={14} />
          </button>
        </StudioTooltip>

        <StudioTooltip content={t('edit.transport.nextMarker')} side="top">
          <button
            type="button"
            aria-label={t('edit.transport.nextMarker')}
            onClick={() => {
              gameAudio.playCrispClick();
              onNextMarker();
            }}
            className="w-7 h-7 rounded-[6px] hidden min-[420px]:flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
          >
            <IconNextSkip size={13} />
          </button>
        </StudioTooltip>

        <span
          ref={timeRef}
          className="ml-1.5 font-mono text-[12px] tracking-tight whitespace-nowrap"
          style={{
            color: 'var(--vf-text-primary)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {durationSec > 0
            ? `00:00.000 / ${formatTimecodeMs(durationSec)}`
            : '00:00.000'}
        </span>
      </div>

      {/* Center: Subtle Real PCM Level Indicator + Selection / Clip Status */}
      <div className="hidden md:flex items-center justify-center gap-3 min-w-0 flex-1 px-2">
        <div className="flex items-center gap-2 shrink-0" title={t('edit.transport.peakLevel')}>
          <div
            className="w-20 lg:w-24 h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--vf-bg-primary)' }}
          >
            <div
              ref={meterFillRef}
              className="h-full"
              style={{ width: '0%', backgroundColor: 'var(--vf-accent)' }}
            />
          </div>
          <span
            ref={meterDbRef}
            className="font-mono text-[11.5px] w-14 text-right whitespace-nowrap"
            style={{ color: 'var(--vf-text-secondary)', fontVariantNumeric: 'tabular-nums' }}
          >
            −∞ dB
          </span>
        </div>

        {(hasSelection && selectionRangeLabel) || statusLabel ? (
          <span
            className="text-[12px] truncate max-w-[260px]"
            style={{
              color: hasSelection ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
            }}
          >
            {hasSelection && selectionRangeLabel ? selectionRangeLabel : statusLabel}
          </span>
        ) : null}
      </div>

      {/* Right: Optional A/B + Bypass (single audio), Inline Volume, Contextual Export */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {mode === 'waveform' && onSelectAbSlot && activeAbSlot && (
          <div
            className="hidden lg:flex items-center rounded-[5px] p-0.5 border"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              borderColor: 'var(--vf-border-subtle)',
            }}
          >
            {(['A', 'B'] as const).map((slot) => (
              <StudioTooltip key={slot} content={tr(`Comparar versión ${slot}`, `Compare slot ${slot}`, `对比版本 ${slot}`, `スロット ${slot} を比較`, `슬롯 ${slot} 비교`, `Сравнить слот ${slot}`)} shortcut={`Alt+${slot}`} side="top">
                <button
                  type="button"
                  onClick={() => {
                    onSelectAbSlot(slot);
                    gameAudio.playCrispClick();
                  }}
                  className="px-1.5 py-0.5 rounded-[3px] text-[11px] font-mono font-medium cursor-pointer"
                  style={{
                    backgroundColor: activeAbSlot === slot ? 'var(--vf-accent-soft)' : 'transparent',
                    color: activeAbSlot === slot ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                  }}
                >
                  {slot}
                </button>
              </StudioTooltip>
            ))}
          </div>
        )}

        {mode === 'waveform' && onToggleBypass && (
          <StudioTooltip content={tr('Escuchar el audio original sin efectos', 'Listen to original dry audio without effects', '试听无效果的原始干声', 'エフェクトなしのオリジナル音声を試聴', '효과 없는 원본 오디오 듣기', 'Прослушать оригинал без эффектов')} shortcut="Alt+D" side="top">
            <button
              type="button"
              aria-pressed={Boolean(dspBypass)}
              onClick={onToggleBypass}
              className="hidden sm:inline-flex items-center h-7 px-2 rounded-[5px] text-[11.5px] font-medium hover:bg-[var(--vf-bg-elevated)] whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: dspBypass ? 'var(--vf-warning-soft)' : 'transparent',
                color: dspBypass ? 'var(--vf-warning)' : 'var(--vf-text-secondary)',
              }}
            >
              {dspBypass ? t('gen.effectsDisabled') : t('edit.transport.noEffects')}
            </button>
          </StudioTooltip>
        )}

        <div className="flex items-center gap-1.5" aria-label={t('player.masterVolAria')}>
          <StudioTooltip content={masterMuted ? t('common.unmute') : t('common.mute')} shortcut="Alt+M" side="top">
            <button
              type="button"
              aria-label={masterMuted ? t('common.unmute') : t('common.mute')}
              onClick={onToggleMute}
              className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
              style={{
                color:
                  masterMuted || masterVolume <= 0.001
                    ? 'var(--vf-error)'
                    : 'var(--vf-text-secondary)',
              }}
            >
              {masterMuted || masterVolume <= 0.001 ? (
                <VolumeX size={15} />
              ) : (
                <Volume2 size={15} />
              )}
            </button>
          </StudioTooltip>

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

        <div className="relative shrink-0">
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
            className="vf-pressable h-8 px-3 rounded-[6px] text-[12.5px] font-semibold whitespace-nowrap bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] cursor-pointer"
            style={{ color: 'var(--vf-accent-text-on)' }}
          >
            {isExportingWav ? t('common.exporting') : t('common.export')}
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
