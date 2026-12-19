import type { Bs1770LoudnessReport } from '../dsp/loudnessBs1770';
import type { MasterLoudnessConfig } from '../dsp/loudnessNormalizer';
import type { EffectChainConfig } from '../effects/effectTypes';
import type { WavBitDepth, WavVerificationResult } from '../types';
import type { FadeCurveType } from '../waveform/WaveformEditModel';

export interface TrackColorSwatch {
  readonly id: string;
  readonly label: string;
  readonly hex: string;
  readonly light: string;
  readonly tint: string;
  readonly border: string;
}

/**
 * Curated dark-studio muted swatch palette synchronized across
 * the Mixer console strips and Multitrack Timeline headers/clips.
 */
export const TRACK_COLOR_PALETTE: readonly TrackColorSwatch[] = [
  {
    id: 'sage',
    label: 'Verde salvia',
    hex: '#7E9A84',
    light: '#A9C4AF',
    tint: 'rgba(126, 154, 132, 0.22)',
    border: '#5E7A64',
  },
  {
    id: 'slate_blue',
    label: 'Azul pizarra',
    hex: '#6F93A8',
    light: '#9BBFD4',
    tint: 'rgba(111, 147, 168, 0.22)',
    border: '#4F7083',
  },
  {
    id: 'warm_amber',
    label: 'Ámbar cálido',
    hex: '#C9A25B',
    light: '#DFC186',
    tint: 'rgba(201, 162, 91, 0.22)',
    border: '#9A7A40',
  },
  {
    id: 'dusty_teal',
    label: 'Verde azulado',
    hex: '#6C9B92',
    light: '#9AC6BD',
    tint: 'rgba(108, 155, 146, 0.22)',
    border: '#4F7B73',
  },
  {
    id: 'terracotta',
    label: 'Terracota mate',
    hex: '#B8786A',
    light: '#D4A094',
    tint: 'rgba(184, 120, 106, 0.22)',
    border: '#8E594E',
  },
  {
    id: 'plum_slate',
    label: 'Ciruela gris',
    hex: '#9A85A8',
    light: '#C0B0CC',
    tint: 'rgba(154, 133, 168, 0.22)',
    border: '#766383',
  },
  {
    id: 'graphite_silver',
    label: 'Plata grafito',
    hex: '#929BA8',
    light: '#BCC4D0',
    tint: 'rgba(146, 155, 168, 0.22)',
    border: '#6C7582',
  },
];

export type TrackType = 'voice' | 'character' | 'music' | 'sfx';

export interface TrackTypeVisualMeta {
  readonly type: TrackType;
  readonly label: string;
  readonly shortLabel: string;
  readonly accent: string;
  readonly light: string;
  readonly tint: string;
  readonly border: string;
}

/**
 * Distinct, restrained studio track accents harmonized with VoiceForge's
 * dark charcoal (#121417 / #17191D) + desaturated sage (#7E9A84) palette.
 */
export const TRACK_TYPE_META: Record<TrackType, TrackTypeVisualMeta> = {
  voice: {
    type: 'voice',
    label: 'Voz',
    shortLabel: 'VOZ',
    accent: '#7E9A84',
    light: '#A9C4AF',
    tint: 'rgba(126, 154, 132, 0.22)',
    border: '#5E7A64',
  },
  character: {
    type: 'character',
    label: 'Personaje',
    shortLabel: 'PERS',
    accent: '#6C9B92',
    light: '#9AC6BD',
    tint: 'rgba(108, 155, 146, 0.22)',
    border: '#4F7B73',
  },
  music: {
    type: 'music',
    label: 'Música',
    shortLabel: 'MÚS',
    accent: '#6F93A8',
    light: '#9BBFD4',
    tint: 'rgba(111, 147, 168, 0.22)',
    border: '#4F7083',
  },
  sfx: {
    type: 'sfx',
    label: 'SFX',
    shortLabel: 'SFX',
    accent: '#C9A25B',
    light: '#DFC186',
    tint: 'rgba(201, 162, 91, 0.22)',
    border: '#9A7A40',
  },
};

export interface VolumeAutomationPoint {
  id: string;
  timeSec: number;
  /** Automation gain offset in dB (-24 .. +12 dB). */
  gainDb: number;
}

export interface MultitrackTrack {
  id: string;
  name: string;
  type: TrackType;
  /** Customizable studio hex color synced across Mixer & Multitrack Timeline. */
  color: string;
  /** Track fader level in dB (-60 .. +12 dB). */
  volumeDb: number;
  /** Stereo pan (-1 Left .. 0 Center .. +1 Right). */
  pan: number;
  muted: boolean;
  solo: boolean;
  /** Track-level modular DSP chain (efectos por pista). */
  effectChain: EffectChainConfig;
  bypassEffects: boolean;
  /** Sorted time-based volume automation nodes. */
  automation: VolumeAutomationPoint[];
  automationEnabled: boolean;
  showAutomationLane: boolean;
  /** For `music` tracks: automatically attenuates on real voice PCM activity. */
  duckingEnabled: boolean;
  heightPx: number;
  collapsed: boolean;
}

export interface MultitrackClip {
  id: string;
  trackId: string;
  /** Immutable `AudioAsset` ID in `AudioCore.buffers` (never mutated destructively). */
  assetId: string;
  name: string;
  sourceOrigin: 'imported' | 'generated';
  scriptBlockId?: string | null;
  /** Placement start on the multitrack timeline in seconds. */
  startTimeSec: number;
  /** Non-destructive trim start inside the source `AudioAsset` (seconds). */
  sourceStartSec: number;
  /** Non-destructive trim end inside the source `AudioAsset` (seconds). */
  sourceEndSec: number;
  /** Clip-level trim gain in dB (-24 .. +24 dB). */
  gainDb: number;
  fadeInSec: number;
  fadeOutSec: number;
  fadeInCurve: FadeCurveType;
  fadeOutCurve: FadeCurveType;
  /** Clip-level modular DSP chain (efectos por clip). */
  effectChain: EffectChainConfig;
  bypassEffects: boolean;
}

export type CrossfadeCurveType = 'equal_power' | 'linear';

export interface MultitrackCrossfade {
  id: string;
  trackId: string;
  outClipId: string;
  inClipId: string;
  overlapStartSec: number;
  overlapEndSec: number;
  durationSec: number;
  curve: CrossfadeCurveType;
}

export interface MultitrackMarker {
  id: string;
  timeSec: number;
  label: string;
  color?: string;
}

export interface VoiceDuckingConfig {
  enabled: boolean;
  /** Real PCM RMS threshold in dBFS above which voice activity triggers ducking. */
  thresholdDb: number;
  /** Target attenuation in dB applied to ducked music tracks (negative, e.g. -10 dB). */
  duckingDb: number;
  /** Attack time in milliseconds for ducking dip. */
  attackMs: number;
  /** Hold time in milliseconds bridging short pauses between words. */
  holdMs: number;
  /** Smooth release recovery time in milliseconds after speech ends. */
  releaseMs: number;
  /** Minimum contiguous speech activity duration in ms to trigger ducking. */
  minSpeechMs: number;
  /** Track types scanned for real voice PCM activity. */
  sourceTrackTypes: ('voice' | 'character')[];
}

export interface VoiceActivityInterval {
  startSec: number;
  endSec: number;
  durationSec: number;
  peakDb: number;
  avgRmsDb: number;
}

export interface DuckingEnvelopePoint {
  timeSec: number;
  gainLinear: number;
  gainDb: number;
}

export interface VoiceDuckingAnalysis {
  intervals: VoiceActivityInterval[];
  envelope: DuckingEnvelopePoint[];
  activeSpeechSec: number;
  analyzedClipCount: number;
}

export interface MultitrackMasterChannel {
  /** Master fader level in dB (-60 .. +12 dB, default 0). */
  volumeDb: number;
  muted: boolean;
  /** Dedicated non-destructive modular Master EffectsChain. */
  effectChain: EffectChainConfig;
  bypassEffects: boolean;
  /** ITU-R BS.1770-4 Loudness Normalization & Peak Limiter settings. */
  loudness: MasterLoudnessConfig;
}

export interface MultitrackProject {
  id: string;
  name: string;
  tracks: MultitrackTrack[];
  clips: MultitrackClip[];
  markers: MultitrackMarker[];
  ducking: VoiceDuckingConfig;
  master: MultitrackMasterChannel;
  version: number;
}

export interface TrackMeterSnapshot {
  trackId: string;
  peakDbfs: number;
  rmsDbfs: number;
  peakHoldDbfs: number;
  clipped: boolean;
  clipCount: number;
  active: boolean;
}

export interface MasterMeterSnapshot {
  peakLeftDbfs: number;
  peakRightDbfs: number;
  rmsLeftDbfs: number;
  rmsRightDbfs: number;
  peakHoldLeftDbfs: number;
  peakHoldRightDbfs: number;
  clipped: boolean;
  clipCount: number;
  /** Live peak limiter gain reduction in dB (0 when idle, negative dB when limiting). */
  limiterGrDb: number;
  momentaryLufs: number | null;
  shortTermLufs: number | null;
  integratedLufs: number | null;
  truePeakDbtp: number;
  active: boolean;
}

export interface MixerMetersSnapshot {
  playing: boolean;
  timestampMs: number;
  tracks: Record<string, TrackMeterSnapshot>;
  master: MasterMeterSnapshot;
}

export interface MultitrackLoudnessAnalysisResult {
  before: Bs1770LoudnessReport;
  afterProjected: Bs1770LoudnessReport;
  suggestedGainDb: number;
  projectedLimiterGrDb: number;
  analyzedAt: number;
}

export interface SnapResult {
  snappedSec: number;
  snapGuideSec: number | null;
}

export interface MultitrackMixdownMasteringOptions {
  sampleRate?: number;
  bitDepth?: WavBitDepth;
  channels?: 'mono' | 'stereo';
  enableNormalization?: boolean;
  targetLoudnessLufs?: number;
  targetPeakDbfs?: number;
  outputGainDb?: number;
  subSonicHighPassHz?: number;
  limiterEnabled?: boolean;
  limiterCeilingDb?: number;
  limiterDriveDb?: number;
  limiterReleaseMs?: number;
}

export interface MultitrackMixdownResult {
  wavFilename: string;
  jsonFilename: string;
  wavBlob: Blob;
  jsonBlob: Blob;
  wavBytes: number;
  jsonBytes: number;
  sampleRate: number;
  bitDepth: WavBitDepth;
  channels: number;
  durationSec: number;
  peakDb: number;
  rmsDb: number;
  trackCount: number;
  clipCount: number;
  duckedTrackCount: number;
  voiceIntervalCount: number;
  verification: WavVerificationResult;
  /** Verifiable ITU-R BS.1770-4 measurements before & after Master normalization/limiting. */
  loudnessBefore?: Bs1770LoudnessReport;
  loudnessAfter?: Bs1770LoudnessReport;
  appliedNormalizationGainDb?: number;
  maxLimiterGrDb?: number;
}
