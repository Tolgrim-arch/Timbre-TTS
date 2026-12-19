/**
 * Core audio processing types for VoiceForge Studio.
 * Strictly decoupled from TTS providers and UI frameworks.
 */

import type { EffectChainConfig } from './effects/effectTypes';

export type AudioAssetOrigin = 'imported' | 'generated';

export interface AudioDspParams {
  rate: number; // 0.65 .. 1.55 (Playback speed / tempo)
  pitchSemitones: number; // -12 .. +12 semitones
  formantRatio: number; // Legacy field preserved for backward compatibility (never faked)
  warmth: number; // 0 .. 100 (%)
  presence: number; // 0 .. 100 (%)
  compression: number; // 0 .. 100 (%)
  gainDb: number; // -24 .. +24 dB
  reverbMix: number; // 0 .. 0.85
  fxEq: boolean;
  fxCompressor: boolean;
  fxDeEsser: boolean;
  fxReverb: boolean;
  fxRadio: boolean;
  fxRobotic: boolean;
  /** Optional brickwall safety limiter (-0.2 dBFS / -1 dBFS ceiling) */
  safetyLimiter?: boolean;
  /** Authoritative modular 15-stage reorderable Voice Designer effect chain */
  effectChain?: EffectChainConfig;
}

export const DEFAULT_AUDIO_DSP_PARAMS: AudioDspParams = {
  rate: 1.0,
  pitchSemitones: 0,
  formantRatio: 1.0,
  warmth: 40,
  presence: 55,
  compression: 30,
  gainDb: 0,
  reverbMix: 0.14,
  fxEq: true,
  fxCompressor: true,
  fxDeEsser: false,
  fxReverb: false,
  fxRadio: false,
  fxRobotic: false,
  safetyLimiter: false,
};

export interface AudioClipEditSettings {
  trimStartSec: number;
  trimEndSec: number;
  gainDb: number;
  fadeInSec: number;
  fadeOutSec: number;
}

export interface AudioAssetMetadata {
  sourceFileName?: string;
  formatLabel?: string;
  mimeType?: string;
  originalChannels?: number;
  fileSizeBytes?: number;
  providerLabel?: string;
  voiceLabel?: string;
  custom?: Record<string, string | number | boolean | undefined>;
}

export interface PlaybackSelectionRange {
  startSec: number;
  endSec: number;
}

export type TransportStatus = 'idle' | 'playing' | 'paused';

export interface TransportStateSnapshot {
  status: TransportStatus;
  assetId: string | null;
  currentTimeSec: number;
  durationSec: number;
  volume: number; // 0 .. 1
  muted: boolean;
  loop: boolean;
  selection: PlaybackSelectionRange | null;
  playbackRate: number;
  bypassDsp: boolean;
  isTimelineSequence: boolean;
  activeTimelineClipId: string | null;
}

export type WorkletStatusState = 'uninitialized' | 'active' | 'fallback';

export interface WorkletMeterTelemetry {
  peakLinear: number;
  rmsLinear: number;
  peakDb: number;
  rmsDb: number;
  clippedSamples: number;
  isClipping: boolean;
  timestampMs: number;
}

export interface LiveAudioMetrics {
  peakLinear: number;
  peakDb: number;
  rmsLinear: number;
  rmsDb: number;
  isClipping: boolean;
  clippedSamples: number;
  source: 'worklet' | 'analyser' | 'idle';
}

export interface OfflineAudioAnalysis {
  peakLinear: number;
  peakDb: number;
  rmsLinear: number;
  rmsDb: number;
  clippingSampleCount: number;
  dcOffset: number;
  activeSpeechDurationSec: number;
  durationSec: number;
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  hasNonFinite: boolean;
}

export type WavBitDepth = 16 | 32;

export interface WavVerificationResult {
  valid: boolean;
  errors: string[];
  codec: string;
  riffHeaderValid: boolean;
  waveHeaderValid: boolean;
  fmtChunkValid: boolean;
  dataChunkValid: boolean;
  channels: number;
  bitsPerSample: number;
  sampleRate: number;
  sampleCount: number;
  durationSec: number;
  byteLength: number;
  peakDb: number;
  rmsDb: number;
  hasNonFiniteSamples: boolean;
  isNonSilent: boolean;
  decodeVerified?: boolean;
  decodedDurationSec?: number;
  decodedSampleRate?: number;
}

export interface AudioBufferMemoryStats {
  assetCount: number;
  cachedAudioBufferCount: number;
  totalPcmBytes: number;
  totalPcmMb: number;
}

export interface AudioCoreDiagnostics {
  contextState: AudioContextState | 'uninitialized';
  sampleRate: number;
  workletState: WorkletStatusState;
  workletDetail: string;
  memory: AudioBufferMemoryStats;
}

export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-6) return -96;
  return 20 * Math.log10(linear);
}

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db)) return 1;
  return Math.pow(10, db / 20);
}

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}
