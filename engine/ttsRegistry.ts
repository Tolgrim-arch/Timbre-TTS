import {
  TTSProvider,
  TTSProviderStatusDetail,
  TTSVoice,
} from './ttsProvider';

type RegistryListener = () => void;

export type TTSRegistryEventType =
  | 'provider_registered'
  | 'provider_unregistered'
  | 'provider_updated'
  | 'active_provider_changed';

export interface TTSRegistryEvent {
  type: TTSRegistryEventType;
  providerId: string;
  timestamp: number;
}

type RegistryEventListener = (event: TTSRegistryEvent) => void;

/**
 * Central, engine-agnostic registry of local TTS providers.
 * UI components, VoiceLibraryStore, and core playback/export code interact
 * exclusively with `TTSProviderRegistry` and `TTSProvider`, never importing
 * concrete engines.
 */
export class TTSProviderRegistry {
  private providers = new Map<string, TTSProvider>();
  private providerUnsubs = new Map<string, () => void>();
  private activeProviderId: string | null = null;
  private listeners = new Set<RegistryListener>();
  private eventListeners = new Set<RegistryEventListener>();

  registerProvider(provider: TTSProvider): void {
    if (this.providers.has(provider.id)) {
      this.unregisterProvider(provider.id);
    }

    this.providers.set(provider.id, provider);
    let isInitialSubscribeSync = true;
    const unsub = provider.subscribe(() => {
      if (isInitialSubscribeSync) return;
      this.notify({
        type: 'provider_updated',
        providerId: provider.id,
        timestamp: Date.now(),
      });
    });
    isInitialSubscribeSync = false;
    this.providerUnsubs.set(provider.id, unsub);

    // Choose an immediately ready zero-download provider as default active if none selected
    if (!this.activeProviderId) {
      this.activeProviderId = provider.id;
    } else {
      const current = this.providers.get(this.activeProviderId);
      if (
        current &&
        current.getStatus() !== 'ready' &&
        provider.getStatus() === 'ready' &&
        !provider.capabilities.requiresModelDownload
      ) {
        this.activeProviderId = provider.id;
      }
    }

    this.notify({
      type: 'provider_registered',
      providerId: provider.id,
      timestamp: Date.now(),
    });
  }

  unregisterProvider(id: string): void {
    const unsub = this.providerUnsubs.get(id);
    if (unsub) {
      unsub();
      this.providerUnsubs.delete(id);
    }
    this.providers.delete(id);

    if (this.activeProviderId === id) {
      const remaining = this.listProviders();
      const readyFirst = remaining.find((p) => p.getStatus() === 'ready');
      this.activeProviderId = readyFirst?.id ?? remaining[0]?.id ?? null;
    }

    this.notify({
      type: 'provider_unregistered',
      providerId: id,
      timestamp: Date.now(),
    });
  }

  listProviders(): TTSProvider[] {
    return Array.from(this.providers.values());
  }

  getProvider(id: string): TTSProvider | undefined {
    return this.providers.get(id);
  }

  getActiveProvider(): TTSProvider | undefined {
    if (this.activeProviderId) {
      const found = this.providers.get(this.activeProviderId);
      if (found) return found;
    }
    const all = this.listProviders();
    return all.find((p) => p.getStatus() === 'ready') ?? all[0];
  }

  setActiveProvider(id: string): boolean {
    if (!this.providers.has(id)) return false;
    if (this.activeProviderId === id) return true;
    this.activeProviderId = id;
    this.notify({
      type: 'active_provider_changed',
      providerId: id,
      timestamp: Date.now(),
    });
    return true;
  }

  getVoicesByProvider(providerId: string): TTSVoice[] {
    const provider = this.providers.get(providerId);
    return provider ? provider.getVoices() : [];
  }

  getAllVoices(): TTSVoice[] {
    const result: TTSVoice[] = [];
    for (const provider of this.providers.values()) {
      result.push(...provider.getVoices());
    }
    return result;
  }

  findVoice(
    voiceId: string,
  ): { voice: TTSVoice; provider: TTSProvider } | undefined {
    for (const provider of this.providers.values()) {
      const voice = provider.getVoices().find((v) => v.id === voiceId);
      if (voice) {
        return { voice, provider };
      }
    }
    return undefined;
  }

  findVoiceByProvider(
    providerId: string,
    voiceId: string,
  ): { voice: TTSVoice; provider: TTSProvider } | undefined {
    const provider = this.providers.get(providerId);
    if (!provider) return undefined;
    const voice = provider.getVoices().find((v) => v.id === voiceId);
    if (!voice) return undefined;
    return { voice, provider };
  }

  getDefaultReadyVoice(): TTSVoice | undefined {
    const providers = this.listProviders();
    // Prefer ready real-TTS zero-download providers first (so script lines work out of the box)
    const immediateTts = providers.filter(
      (p) =>
        p.getStatus() === 'ready' &&
        !p.capabilities.requiresModelDownload &&
        !p.capabilities.isTestEnvironment,
    );
    for (const p of immediateTts) {
      const voices = p.getVoices();
      const esVoice = voices.find((v) => v.languageGroup === 'es');
      if (esVoice) return esVoice;
      if (voices[0]) return voices[0];
    }
    // Then any ready provider (including DevelopmentAudioProvider imported samples or ready Kokoro)
    for (const p of providers) {
      if (p.getStatus() === 'ready') {
        const voices = p.getVoices();
        if (voices[0]) return voices[0];
      }
    }
    return this.getAllVoices()[0];
  }

  getStatusSnapshot(): Record<string, TTSProviderStatusDetail> {
    const out: Record<string, TTSProviderStatusDetail> = {};
    for (const [id, provider] of this.providers.entries()) {
      out[id] = provider.getStatusDetail();
    }
    return out;
  }

  subscribe(listener: RegistryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeEvents(listener: RegistryEventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  private notify(event: TTSRegistryEvent): void {
    for (const listener of this.listeners) {
      listener();
    }
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }
}
