import React, { useEffect, useRef, useState } from 'react';
import { THEME } from './constants';
import type { ClipAudioState } from './engine/ttsProvider';
import type { SynthesizedClip } from './voiceEngine';

interface WaveformCanvasProps {
  clip: SynthesizedClip | null;
  clipAudioState?: ClipAudioState | null;
  playbackSourceMode?: 'pcm' | 'web_speech';
  webSpeechDurationSec?: number;
  webSpeechVoiceName?: string;
  statusBannerText?: string | null;
  errorBannerText?: string | null;
  emptyStateText?: string;
  bypassDsp: boolean;
  zoom: number;
  rangeStartRatio: number;
  rangeEndRatio: number;
  playheadSecRef: React.MutableRefObject<number>;
  isPlayingRef: React.MutableRefObject<boolean>;
  getLivePlayheadSec?: () => number;
  onSeek: (timeSec: number) => void;
  onRangeChange: (startRatio: number, endRatio: number) => void;
  onZoomWheel: (deltaZoom: number) => void;
  onDropAudioFiles?: (files: FileList) => void;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  clip,
  clipAudioState = null,
  playbackSourceMode = 'pcm',
  webSpeechDurationSec = 1,
  webSpeechVoiceName = 'Voz del sistema',
  statusBannerText = null,
  errorBannerText = null,
  emptyStateText = 'Sin audio PCM — Arrastra un archivo WAV/MP3/OGG aquí o genera voz con un proveedor',
  bypassDsp,
  zoom,
  rangeStartRatio,
  rangeEndRatio,
  playheadSecRef,
  isPlayingRef,
  getLivePlayheadSec,
  onSeek,
  onRangeChange,
  onZoomWheel,
  onDropAudioFiles,
}: WaveformCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startRatio: number;
    moved: boolean;
  }>({ active: false, pointerId: null, startRatio: 0, moved: false });

  const propsRef = useRef<{
    clip: SynthesizedClip | null;
    clipAudioState: ClipAudioState | null;
    playbackSourceMode: 'pcm' | 'web_speech';
    webSpeechDurationSec: number;
    webSpeechVoiceName: string;
    statusBannerText: string | null;
    errorBannerText: string | null;
    emptyStateText: string;
    bypassDsp: boolean;
    zoom: number;
    rangeStartRatio: number;
    rangeEndRatio: number;
    getLivePlayheadSec?: () => number;
  }>({
    clip,
    clipAudioState,
    playbackSourceMode,
    webSpeechDurationSec,
    webSpeechVoiceName,
    statusBannerText,
    errorBannerText,
    emptyStateText,
    bypassDsp,
    zoom,
    rangeStartRatio,
    rangeEndRatio,
    getLivePlayheadSec,
  });
  propsRef.current = {
    clip,
    clipAudioState,
    playbackSourceMode,
    webSpeechDurationSec,
    webSpeechVoiceName,
    statusBannerText,
    errorBannerText,
    emptyStateText,
    bypassDsp,
    zoom,
    rangeStartRatio,
    rangeEndRatio,
    getLivePlayheadSec,
  };

  useEffect(() => {
    let raf = 0;
    const render = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        raf = requestAnimationFrame(render);
        return;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const cssW = Math.max(140, Math.floor(rect.width));
        const cssH = Math.max(76, Math.floor(rect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.floor(cssW * dpr);
        const targetH = Math.floor(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const {
            clip: c,
            clipAudioState: cState,
            playbackSourceMode: sourceMode,
            webSpeechDurationSec: wsDur,
            webSpeechVoiceName: wsVoiceName,
            statusBannerText: statusMsg,
            errorBannerText: errMsg,
            emptyStateText: emptyText,
            bypassDsp: bypass,
            zoom: z,
            rangeStartRatio: rStart,
            rangeEndRatio: rEnd,
            getLivePlayheadSec: readLiveSec,
          } = propsRef.current;

          const livePlayheadSec = readLiveSec
            ? readLiveSec()
            : playheadSecRef.current;
          if (isPlayingRef.current) {
            playheadSecRef.current = livePlayheadSec;
          }

          // Deep charcoal waveform well
          ctx.fillStyle = THEME.bgDeep;
          ctx.fillRect(0, 0, cssW, cssH);

          // Compact ruler strip
          const rulerH = 18;
          ctx.fillStyle = THEME.bgPanel;
          ctx.fillRect(0, 0, cssW, rulerH);
          ctx.strokeStyle = THEME.borderSubtle;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, rulerH + 0.5);
          ctx.lineTo(cssW, rulerH + 0.5);
          ctx.stroke();

          const bodyY = rulerH;
          const bodyH = Math.max(24, cssH - rulerH);
          const midY = bodyY + bodyH / 2;

          // Subtle zero-axis & ±6dB reference guides
          ctx.strokeStyle = 'rgba(164, 174, 188, 0.12)';
          ctx.beginPath();
          ctx.moveTo(0, midY);
          ctx.lineTo(cssW, midY);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(164, 174, 188, 0.06)';
          ctx.beginPath();
          ctx.moveTo(0, bodyY + bodyH * 0.25);
          ctx.lineTo(cssW, bodyY + bodyH * 0.25);
          ctx.moveTo(0, bodyY + bodyH * 0.75);
          ctx.lineTo(cssW, bodyY + bodyH * 0.75);
          ctx.stroke();

          if (!c && typeof errMsg === 'string' && errMsg.length > 0) {
            ctx.fillStyle = 'rgba(196, 102, 102, 0.10)';
            ctx.fillRect(0, bodyY, cssW, bodyH);
            ctx.fillStyle = THEME.dangerRed;
            ctx.font = `600 11px ${THEME.fontMono}`;
            ctx.textAlign = 'center';
            ctx.fillText('Error de síntesis', cssW / 2, midY - 6);
            ctx.fillStyle = THEME.textSecondary;
            ctx.font = `10px ${THEME.fontSans}`;
            const clippedMsg =
              errMsg.length > 96 ? `${errMsg.slice(0, 93)}...` : errMsg;
            ctx.fillText(clippedMsg, cssW / 2, midY + 12);
          } else if (sourceMode === 'web_speech') {
            const dur = Math.max(0.4, wsDur);
            const curSec = Math.max(0, Math.min(dur, livePlayheadSec));
            const curRatio = Math.max(0, Math.min(1, curSec / dur));

            const tickCount = Math.max(4, Math.min(10, Math.floor(cssW / 76)));
            ctx.fillStyle = THEME.textMuted;
            ctx.font = `10px ${THEME.fontMono}`;
            ctx.textAlign = 'left';
            for (let t = 0; t <= tickCount; t++) {
              const frac = t / tickCount;
              const x = frac * cssW;
              const sec = frac * dur;
              ctx.strokeStyle = THEME.borderSubtle;
              ctx.beginPath();
              ctx.moveTo(x + 0.5, 0);
              ctx.lineTo(x + 0.5, rulerH);
              ctx.stroke();
              if (x < cssW - 36) {
                ctx.fillText(`${sec.toFixed(2)}s`, x + 4, 12);
              }
            }

            const playX = curRatio * cssW;
            if (playX > 0) {
              ctx.fillStyle = 'rgba(126, 154, 132, 0.14)';
              ctx.fillRect(0, bodyY, playX, bodyH);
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
              `Reproducción en vivo (${wsVoiceName}) — sin búfer PCM bruto`,
              cssW / 2,
              midY - 12,
            );
            ctx.fillStyle = THEME.textMuted;
            ctx.font = `10px ${THEME.fontSans}`;
            ctx.fillText(
              'Arrastra un archivo WAV/MP3/OGG aquí para probar forma de onda, DSP y exportación WAV',
              cssW / 2,
              midY + 20,
            );

            ctx.strokeStyle = isPlayingRef.current
              ? THEME.textPrimary
              : THEME.accentLight;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(playX, 0);
            ctx.lineTo(playX, cssH);
            ctx.stroke();

            ctx.fillStyle = isPlayingRef.current
              ? THEME.textPrimary
              : THEME.accentLight;
            ctx.beginPath();
            ctx.moveTo(playX - 4.5, 0);
            ctx.lineTo(playX + 4.5, 0);
            ctx.lineTo(playX, 7);
            ctx.closePath();
            ctx.fill();
          } else if (!c) {
            ctx.fillStyle = statusMsg ? THEME.accentLight : THEME.textMuted;
            ctx.font = `11px ${THEME.fontMono}`;
            ctx.textAlign = 'center';
            ctx.fillText(statusMsg || emptyText, cssW / 2, midY + 4);
          } else {
            const dur = Math.max(0.05, c.durationSec);
            const curSec = livePlayheadSec;
            const curRatio = Math.max(0, Math.min(1, curSec / dur));
            const isImportedClip =
              c.audioState === 'imported' || cState === 'imported';

            const visibleSpan = 1 / Math.max(1, z);
            const winStart = Math.max(
              0,
              Math.min(1 - visibleSpan, curRatio - visibleSpan * 0.5),
            );
            const winEnd = Math.min(1, winStart + visibleSpan);

            const ratioToX = (ratio: number) =>
              ((ratio - winStart) / Math.max(0.0001, winEnd - winStart)) * cssW;

            const tickCount = Math.max(4, Math.min(10, Math.floor(cssW / 76)));
            ctx.fillStyle = THEME.textMuted;
            ctx.font = `10px ${THEME.fontMono}`;
            ctx.textAlign = 'left';
            for (let t = 0; t <= tickCount; t++) {
              const frac = t / tickCount;
              const x = frac * cssW;
              const sec = (winStart + frac * (winEnd - winStart)) * dur;
              ctx.strokeStyle = THEME.borderSubtle;
              ctx.beginPath();
              ctx.moveTo(x + 0.5, 0);
              ctx.lineTo(x + 0.5, rulerH);
              ctx.stroke();
              if (x < cssW - 36) {
                ctx.fillText(`${sec.toFixed(2)}s`, x + 4, 12);
              }
            }

            if (rEnd > rStart + 0.005 && (rStart > 0.003 || rEnd < 0.997)) {
              const sx = Math.max(0, ratioToX(rStart));
              const ex = Math.min(cssW, ratioToX(rEnd));
              if (ex > sx) {
                ctx.fillStyle = isImportedClip
                  ? THEME.importedTint
                  : 'rgba(126, 154, 132, 0.16)';
                ctx.fillRect(sx, bodyY, ex - sx, bodyH);
                ctx.strokeStyle = isImportedClip
                  ? 'rgba(151, 184, 204, 0.6)'
                  : 'rgba(143, 173, 150, 0.55)';
                ctx.beginPath();
                ctx.moveTo(sx + 0.5, bodyY);
                ctx.lineTo(sx + 0.5, cssH);
                ctx.moveTo(ex - 0.5, bodyY);
                ctx.lineTo(ex - 0.5, cssH);
                ctx.stroke();
              }
            }

            const peaks = bypass ? c.dryPeaks : c.wetPeaks;
            const totalBuckets = Math.floor(peaks.length / 2);
            const ampScale = bodyH * 0.43;

            const desiredBarPitch = 4;
            const barCount = Math.max(24, Math.floor(cssW / desiredBarPitch));
            const barW = Math.max(1.5, cssW / barCount - 1.5);

            for (let i = 0; i < barCount; i++) {
              const frac0 = winStart + (i / barCount) * visibleSpan;
              const frac1 = winStart + ((i + 1) / barCount) * visibleSpan;
              const b0 = Math.max(0, Math.floor(frac0 * totalBuckets));
              const b1 = Math.min(
                totalBuckets,
                Math.max(b0 + 1, Math.ceil(frac1 * totalBuckets)),
              );

              let peakAbs = 0;
              for (let b = b0; b < b1; b++) {
                const mn = Math.abs(peaks[b * 2] ?? 0);
                const mx = Math.abs(peaks[b * 2 + 1] ?? 0);
                if (mn > peakAbs) peakAbs = mn;
                if (mx > peakAbs) peakAbs = mx;
              }

              const x = (i / barCount) * cssW;
              const barRatio = (frac0 + frac1) * 0.5;
              const isPastPlayhead = barRatio <= curRatio;
              const isClipBar = !bypass && peakAbs > 0.995;

              const halfH = Math.max(1.5, Math.min(1.04, peakAbs) * ampScale);
              const yTop = midY - halfH;
              const h = halfH * 2;

              if (isClipBar) {
                ctx.fillStyle = THEME.dangerRed;
              } else if (bypass) {
                ctx.fillStyle = isPastPlayhead ? '#A4B2C2' : '#5F6B7A';
              } else if (isImportedClip) {
                ctx.fillStyle = isPastPlayhead
                  ? THEME.importedLight
                  : THEME.importedSlate;
              } else {
                ctx.fillStyle = isPastPlayhead
                  ? THEME.accentLight
                  : THEME.accentPrimary;
              }

              ctx.fillRect(x, yTop, barW, h);
            }

            const playX = ratioToX(curRatio);
            if (playX >= -2 && playX <= cssW + 2) {
              const headColor = isPlayingRef.current
                ? THEME.textPrimary
                : isImportedClip
                  ? THEME.importedLight
                  : THEME.accentLight;
              ctx.strokeStyle = headColor;
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(playX, 0);
              ctx.lineTo(playX, cssH);
              ctx.stroke();

              ctx.fillStyle = headColor;
              ctx.beginPath();
              ctx.moveTo(playX - 4.5, 0);
              ctx.lineTo(playX + 4.5, 0);
              ctx.lineTo(playX, 7);
              ctx.closePath();
              ctx.fill();
            }
          }
        }
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [playheadSecRef, isPlayingRef]);

  const clientXToRatio = (clientX: number): number => {
    const canvas = canvasRef.current;
    const { clip: c, playbackSourceMode: mode } = propsRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    const localFrac = Math.max(
      0,
      Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)),
    );
    if (mode === 'web_speech') {
      return localFrac;
    }
    if (!c) return 0;
    const dur = Math.max(0.05, c.durationSec);
    const curRatio = Math.max(0, Math.min(1, playheadSecRef.current / dur));
    const visibleSpan = 1 / Math.max(1, propsRef.current.zoom);
    const winStart = Math.max(
      0,
      Math.min(1 - visibleSpan, curRatio - visibleSpan * 0.5),
    );
    return Math.max(0, Math.min(1, winStart + localFrac * visibleSpan));
  };

  return (
    <div
      className="relative w-full h-[96px] sm:h-[112px] rounded-md border overflow-hidden select-none touch-none transition-colors"
      style={{
        borderColor: isDragOver ? THEME.importedLight : THEME.borderSubtle,
        backgroundColor: THEME.bgDeep,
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
      <canvas
        ref={canvasRef}
        aria-label="Visualizador interactivo de forma de onda PCM"
        className="w-full h-full block cursor-crosshair touch-none"
        onWheel={(e) => {
          e.preventDefault();
          onZoomWheel(e.deltaY < 0 ? 0.5 : -0.5);
        }}
        onPointerDown={(e) => {
          const activeDur =
            playbackSourceMode === 'web_speech'
              ? Math.max(0.4, webSpeechDurationSec)
              : clip?.durationSec ?? 0;
          if (activeDur <= 0) return;
          e.stopPropagation();
          if (e.currentTarget.isConnected) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic pointer errors
            }
          }
          const ratio = clientXToRatio(e.clientX);
          dragStateRef.current = {
            active: true,
            pointerId: e.pointerId,
            startRatio: ratio,
            moved: false,
          };
          onSeek(ratio * activeDur);
        }}
        onPointerMove={(e) => {
          const st = dragStateRef.current;
          if (
            !st.active ||
            st.pointerId !== e.pointerId ||
            playbackSourceMode === 'web_speech' ||
            !clip
          ) {
            return;
          }
          const ratio = clientXToRatio(e.clientX);
          if (Math.abs(ratio - st.startRatio) > 0.015) {
            st.moved = true;
            const a = Math.min(st.startRatio, ratio);
            const b = Math.max(st.startRatio, ratio);
            onRangeChange(a, b);
          }
        }}
        onPointerUp={(e) => {
          const st = dragStateRef.current;
          if (st.pointerId !== e.pointerId) return;
          const activeDur =
            playbackSourceMode === 'web_speech'
              ? Math.max(0.4, webSpeechDurationSec)
              : clip?.durationSec ?? 0;
          if (!st.moved && activeDur > 0) {
            onRangeChange(0, 1);
            onSeek(st.startRatio * activeDur);
          }
          dragStateRef.current = {
            active: false,
            pointerId: null,
            startRatio: 0,
            moved: false,
          };
        }}
        onPointerCancel={() => {
          dragStateRef.current = {
            active: false,
            pointerId: null,
            startRatio: 0,
            moved: false,
          };
        }}
        onLostPointerCapture={() => {
          dragStateRef.current = {
            active: false,
            pointerId: null,
            startRatio: 0,
            moved: false,
          };
        }}
      />

      {isDragOver && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center border-2 border-dashed rounded-md text-xs font-semibold px-3 text-center"
          style={{
            backgroundColor: 'rgba(18, 20, 23, 0.86)',
            borderColor: THEME.importedLight,
            color: THEME.importedLight,
          }}
        >
          Suelta aquí tus archivos de audio (WAV, MP3, OGG, FLAC, M4A, WebM, AAC)
        </div>
      )}
    </div>
  );
};
