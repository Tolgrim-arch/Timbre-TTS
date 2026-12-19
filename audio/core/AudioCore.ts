import { AudioAnalyzer, RealTimeMonitorSnapshot } from './AudioAnalyzer';
import { AudioBufferManager } from './AudioBufferManager';
import { AudioExporter } from './AudioExporter';
import { AudioRenderer } from './AudioRenderer';
import { AudioTransport } from './AudioTransport';
import { ChainParitySummary } from './dsp/dspAlgorithms';
import { MultitrackEngine } from './multitrack/multitrackEngine';
import { EffectChainConfig } from './effects/effectTypes';
import { AudioCoreDiagnostics } from './types';

/**
 * Unified, strictly TTS-independent Audio Processing Core facade for VoiceForge Studio.
 *
 * Exposes all 7 decoupled audio core modules through one consistent internal API:
 * - `buffers` / `assets` (`AudioBufferManager`): Single shared `AudioContext`, `AudioWorklet`
 *   loader, immutable `AudioAsset` storage, lazy `AudioBuffer` caching, memory stats & pruning.
 * - `transport` (`AudioTransport`): Centralized single-source PCM playback, volume/mute, loop,
 *   range selection, timeline sequence playback, and real-time `EffectsChain` control.
 * - `renderer` (`AudioRenderer`): Non-destructive `OfflineAudioContext` + `EffectsChain`
 *   rendering for single assets and multi-clip timelines.
 * - `analyzer` (`AudioAnalyzer`): Real-time (`AudioWorklet` + `AnalyserNode`) and offline PCM
 *   metrics & cached waveform peak buckets.
 * - `exporter` (`AudioExporter`): 16-bit / 32-bit WAV encoding, JSON manifests, and full
 *   binary + shared-context playability verification.
 */
export class AudioCore {
  readonly buffers: AudioBufferManager;
  readonly assets: AudioBufferManager;
  readonly analyzer: AudioAnalyzer;
  readonly transport: AudioTransport;
  readonly renderer: AudioRenderer;
  readonly exporter: AudioExporter;
  readonly multitrack: MultitrackEngine;

  private listeners = new Set<() => void>();
  private unsubBuffers: () => void;
  private unsubTransport: () => void;

  constructor() {
    this.buffers = new AudioBufferManager();
    this.assets = this.buffers;
    this.analyzer = new AudioAnalyzer();
    this.transport = new AudioTransport(this.buffers, this.analyzer);
    this.renderer = new AudioRenderer(this.analyzer);
    this.exporter = new AudioExporter(this.buffers);
    this.multitrack = new MultitrackEngine(this);

    // Keep analyzer peak cache & transport WSOLA buffer cache clean whenever assets are evicted or replaced
    this.buffers.setOnAssetReleasedHook((assetId) => {
      this.analyzer.invalidateAssetCache(assetId);
      this.transport.invalidateAssetTimePitchCache(assetId);
    });

    this.unsubBuffers = this.buffers.subscribe(() => this.emit());
    this.unsubTransport = this.transport.subscribe(() => this.emit());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  getDiagnostics(): AudioCoreDiagnostics {
    const worklet = this.buffers.getWorkletStatus();
    return {
      contextState: this.buffers.getContextState(),
      sampleRate: this.buffers.getSampleRate(),
      workletState: worklet.state,
      workletDetail: worklet.detail,
      memory: this.buffers.getMemoryStats(),
    };
  }

  getChainParitySummary(overrideChain?: EffectChainConfig): ChainParitySummary {
    return this.transport.getChainParitySummary(overrideChain);
  }

  getMonitorSnapshot(): RealTimeMonitorSnapshot {
    return this.transport.getMonitorSnapshot();
  }

  async dispose(): Promise<void> {
    this.unsubBuffers();
    this.unsubTransport();
    this.multitrack.dispose();
    this.transport.dispose();
    this.analyzer.clearCache();
    await this.buffers.dispose();
    this.listeners.clear();
  }
}

let sharedAudioCoreInstance: AudioCore | null = null;

/**
 * Returns the single shared `AudioCore` instance for VoiceForge Studio.
 */
export function getAudioCore(): AudioCore {
  if (!sharedAudioCoreInstance) {
    sharedAudioCoreInstance = new AudioCore();
  }
  return sharedAudioCoreInstance;
}
