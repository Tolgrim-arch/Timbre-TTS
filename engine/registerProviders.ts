import { loadStudioPreferences } from '../storage/preferencesStorage';
import { DevelopmentAudioProvider } from './providers/developmentAudioProvider';
import { KokoroTTSProvider } from './providers/kokoroProvider';
import { LocalBackendProvider } from './providers/localBackendProvider';
import { PiperTTSProvider } from './providers/piperProvider';
import { WebSpeechTTSProvider } from './providers/webSpeechProvider';
import { TTSProviderRegistry } from './ttsRegistry';

/**
 * Single provider bootstrap point for VoiceForge Studio.
 *
 * Adding a new local or neural TTS engine (e.g., Piper ONNX, Sherpa-ONNX,
 * XTTS local server, Supertonic, etc.) requires ONLY implementing `TTSProvider`
 * and calling `ttsRegistry.registerProvider(...)` below—zero React UI edits
 * and zero `AudioCore`/DSP/export edits. See `docs/REGISTERING_TTS_PROVIDER.md`.
 *
 * ZERO AUTO-DOWNLOAD & NON-BLOCKING OFFLINE POLICY:
 * - `DevelopmentAudioProvider` is immediately available (`Motor disponible`) for
 *   importing local audio samples (WAV/MP3/OGG/FLAC/M4A/WebM/AAC) to test DSP,
 *   presets, waveform, timeline, and WAV export with zero downloads.
 * - `WebSpeechTTSProvider` is immediately available (`Motor disponible`) on startup
 *   with zero downloads for live OS voice auditioning.
 * - `LocalBackendProvider` starts cleanly in `'disconnected'` (`Motor desconectado`)
 *   using the persisted URL from `StudioPreferences` (default `http://127.0.0.1:7860`)
 *   and performs zero blocking requests on startup.
 * - `KokoroTTSProvider` starts in `'not_installed'` (`Motor no instalado`) and
 *   performs zero network requests or Worker/ONNX allocations until explicitly
 *   downloaded by the user.
 */
const initialPrefs = loadStudioPreferences();

export const ttsRegistry = new TTSProviderRegistry();

export const developmentAudioProvider = new DevelopmentAudioProvider();
export const webSpeechProvider = new WebSpeechTTSProvider();
export const localBackendProvider = new LocalBackendProvider({
  baseUrl: initialPrefs.localBackendUrl,
  timeoutMs: initialPrefs.localBackendTimeoutMs,
  pollIntervalMs: initialPrefs.localBackendPollIntervalMs,
  preferAsync: initialPrefs.localBackendPreferAsync,
});
export const kokoroProvider = new KokoroTTSProvider(undefined, {
  device:
    initialPrefs.providerConfigs['kokoro']?.device === 'webgpu' ||
    initialPrefs.providerConfigs['kokoro']?.device === 'wasm' ||
    initialPrefs.providerConfigs['kokoro']?.device === 'auto'
      ? (initialPrefs.providerConfigs['kokoro'].device as
          | 'auto'
          | 'webgpu'
          | 'wasm')
      : initialPrefs.executionAcceleration,
  dtype:
    initialPrefs.providerConfigs['kokoro']?.dtype === 'fp32' ||
    initialPrefs.providerConfigs['kokoro']?.dtype === 'fp16' ||
    initialPrefs.providerConfigs['kokoro']?.dtype === 'q8' ||
    initialPrefs.providerConfigs['kokoro']?.dtype === 'q4' ||
    initialPrefs.providerConfigs['kokoro']?.dtype === 'auto'
      ? (initialPrefs.providerConfigs['kokoro'].dtype as
          | 'auto'
          | 'fp32'
          | 'fp16'
          | 'q8'
          | 'q4')
      : 'auto',
  useWorker:
    typeof initialPrefs.providerConfigs['kokoro']?.useWorker === 'boolean'
      ? (initialPrefs.providerConfigs['kokoro'].useWorker as boolean)
      : initialPrefs.preferWebWorker,
});

export const piperProvider = new PiperTTSProvider();

ttsRegistry.registerProvider(developmentAudioProvider);
ttsRegistry.registerProvider(webSpeechProvider);
ttsRegistry.registerProvider(localBackendProvider);
ttsRegistry.registerProvider(kokoroProvider);
ttsRegistry.registerProvider(piperProvider);

// Restore any additional custom provider configs persisted in StudioPreferences (zero auto-downloads)
for (const provider of ttsRegistry.listProviders()) {
  if (!provider.capabilities.supportsConfig) continue;
  const savedBag = initialPrefs.providerConfigs[provider.id];
  if (savedBag && Object.keys(savedBag).length > 0 && provider.id !== 'local-backend') {
    void provider.updateConfig(savedBag);
  }
}

// Default active provider: prefer Web Speech if ready, else Development Audio Provider
if (webSpeechProvider.getStatus() === 'ready') {
  ttsRegistry.setActiveProvider(webSpeechProvider.id);
} else {
  ttsRegistry.setActiveProvider(developmentAudioProvider.id);
}
