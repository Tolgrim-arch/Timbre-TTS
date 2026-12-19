import React, { useEffect, useRef } from 'react';
import {
  dbToLinear,
  evaluateFadeGain,
  getAudioCore,
} from '../../audio/core';
import type { FadeCurveType } from '../../audio/core';

export interface MultitrackClipWaveformProps {
  assetId: string;
  sourceStartSec: number;
  sourceEndSec: number;
  gainDb: number;
  fadeInSec: number;
  fadeOutSec: number;
  fadeInCurve: FadeCurveType;
  fadeOutCurve: FadeCurveType;
  widthPx: number;
  heightPx: number;
  waveColor: string;
  rmsColor: string;
}

/**
 * Renders genuine multi-resolution PCM peak & RMS silhouettes inside a multitrack
 * clip using `AudioCore.analyzer.getOrBuildPeakPyramid(asset)` (zero fake/random waves!).
 */
export const MultitrackClipWaveform: React.FC<MultitrackClipWaveformProps> =
  React.memo(
    ({
      assetId,
      sourceStartSec,
      sourceEndSec,
      gainDb,
      fadeInSec,
      fadeOutSec,
      fadeInCurve,
      fadeOutCurve,
      widthPx,
      heightPx,
      waveColor,
      rmsColor,
    }) => {
      const canvasRef = useRef<HTMLCanvasElement>(null);

      useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const cssW = Math.max(8, Math.floor(widthPx));
        const cssH = Math.max(16, Math.floor(heightPx));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const backingW = Math.max(8, Math.floor(cssW * dpr));
        const backingH = Math.max(16, Math.floor(cssH * dpr));

        if (canvas.width !== backingW || canvas.height !== backingH) {
          canvas.width = backingW;
          canvas.height = backingH;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const audioCore = getAudioCore();
        const asset = audioCore.buffers.getAsset(assetId);
        if (!asset || asset.isDisposed() || asset.length === 0) return;

        const pyramid = audioCore.analyzer.getOrBuildPeakPyramid(asset);
        const sr = Math.max(8000, asset.sampleRate);
        const startSample = Math.max(
          0,
          Math.min(asset.length - 1, Math.floor(sourceStartSec * sr)),
        );
        const endSample = Math.max(
          startSample + 1,
          Math.min(asset.length, Math.ceil(sourceEndSec * sr)),
        );
        const spanSamples = endSample - startSample;
        const clipDur = Math.max(0.001, sourceEndSec - sourceStartSec);
        const samplesPerPx = spanSamples / Math.max(1, cssW);
        const level = pyramid.pickLevelForSamplesPerPixel(samplesPerPx);

        const midY = cssH * 0.52;
        const halfH = Math.max(4, cssH * 0.42);
        const gainLin = dbToLinear(gainDb);

        // Center zero line
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fillRect(0, Math.round(midY), cssW, 1);

        // Peak envelope bars
        ctx.fillStyle = waveColor;
        for (let x = 0; x < cssW; x++) {
          const s0 = startSample + (x / cssW) * spanSamples;
          const s1 = startSample + ((x + 1) / cssW) * spanSamples;
          const summary = pyramid.queryRangeSummary(s0, s1, level);

          const localSec = (x / Math.max(1, cssW)) * clipDur;
          let env = gainLin;
          if (fadeInSec > 0.001 && localSec < fadeInSec) {
            env *= evaluateFadeGain(localSec / fadeInSec, fadeInCurve, false);
          }
          const fromEnd = clipDur - localSec;
          if (fadeOutSec > 0.001 && fromEnd < fadeOutSec) {
            env *= evaluateFadeGain(
              1 - fromEnd / fadeOutSec,
              fadeOutCurve,
              true,
            );
          }

          const yTop = midY - Math.min(1, Math.max(-1, summary.max * env)) * halfH;
          const yBot = midY - Math.min(1, Math.max(-1, summary.min * env)) * halfH;
          const barTop = Math.min(yTop, yBot);
          const barH = Math.max(1, Math.abs(yBot - yTop));
          ctx.fillRect(x, barTop, 1, barH);
        }

        // Inner RMS core silhouette
        ctx.fillStyle = rmsColor;
        for (let x = 0; x < cssW; x++) {
          const s0 = startSample + (x / cssW) * spanSamples;
          const s1 = startSample + ((x + 1) / cssW) * spanSamples;
          const summary = pyramid.queryRangeSummary(s0, s1, level);

          const localSec = (x / Math.max(1, cssW)) * clipDur;
          let env = gainLin;
          if (fadeInSec > 0.001 && localSec < fadeInSec) {
            env *= evaluateFadeGain(localSec / fadeInSec, fadeInCurve, false);
          }
          const fromEnd = clipDur - localSec;
          if (fadeOutSec > 0.001 && fromEnd < fadeOutSec) {
            env *= evaluateFadeGain(
              1 - fromEnd / fadeOutSec,
              fadeOutCurve,
              true,
            );
          }

          const r = Math.min(1, summary.rms * env) * halfH;
          if (r >= 0.5) {
            ctx.fillRect(x, midY - r, 1, Math.max(1, r * 2));
          }
        }
      }, [
        assetId,
        sourceStartSec,
        sourceEndSec,
        gainDb,
        fadeInSec,
        fadeOutSec,
        fadeInCurve,
        fadeOutCurve,
        widthPx,
        heightPx,
        waveColor,
        rmsColor,
      ]);

      return (
        <canvas
          ref={canvasRef}
          className="pointer-events-none block w-full h-full"
          style={{ width: '100%', height: '100%' }}
        />
      );
    },
  );

MultitrackClipWaveform.displayName = 'MultitrackClipWaveform';
