import {
  EFFECT_MODULE_DEFINITIONS,
  EffectChainConfig,
  cloneEffectChainConfig,
  syncLegacyDspFromEffectChain,
} from '../audio/core/effects';
import { BUILT_IN_PRESETS, VocalPreset } from '../constants';
import type { TTSProvider, TTSVoice } from '../engine/ttsProvider';
import type { TTSProviderRegistry } from '../engine/ttsRegistry';
import {
  createFactoryPresets,
  structuredClonePreset,
} from './factoryPresets';
import {
  PRESET_SCHEMA_VERSION,
  PresetValidationReport,
  sanitizeMasteringConfig,
  serializePresetBundle,
  validatePresetBundleJson,
} from './presetSchema';
import {
  FactoryPresetUserMeta,
  loadPersistedPresetStore,
  savePersistedPresetStore,
} from './presetStorage';
import {
  EffectPreset,
  MasteringConfig,
  MasteringPreset,
  PresetBindingResolutionEvent,
  PresetCategory,
  PresetImportConflictStrategy,
  PresetSortMode,
  PresetStoreSnapshot,
  ProcessingPreset,
  StudioPreset,
  VoicePreset,
} from './presetTypes';

type StoreListener = () => void;

export interface VoiceBindingEvaluation {
  providerRegistered: boolean;
  providerAvailable: boolean;
  voiceMatched: boolean;
  modelMatched: boolean;
  resolved: boolean;
  matchedProvider?: TTSProvider;
  matchedVoice?: TTSVoice;
  statusLabel: string;
}

/**
 * Evaluates whether a `VoicePreset`'s target engine & voice/model are currently
 * available on `TTSProviderRegistry`. Works cleanly even for unknown or future provider IDs.
 */
export function evaluateVoicePresetBinding(
  preset: VoicePreset,
  registry: TTSProviderRegistry,
): VoiceBindingEvaluation {
  const provider = registry.getProvider(preset.targetProviderId);
  if (!provider) {
    return {
      providerRegistered: false,
      providerAvailable: false,
      voiceMatched: false,
      modelMatched: false,
      resolved: false,
      statusLabel: `Motor pendiente: ${preset.targetProviderName} (no instalado)`,
    };
  }

  const detail = provider.getStatusDetail();
  const providerAvailable = detail.engineState === 'available';
  if (!providerAvailable) {
    return {
      providerRegistered: true,
      providerAvailable: false,
      voiceMatched: false,
      modelMatched: false,
      resolved: false,
      matchedProvider: provider,
      statusLabel:
        detail.engineState === 'disconnected'
          ? `Motor desconectado: ${provider.name}`
          : `Motor no instalado: ${provider.name}`,
    };
  }

  const voices = provider.getVoices();
  let matchedVoice = voices.find((v) => v.id === preset.targetVoiceId);

  // Special ergonomic match for generic system Spanish voice or default server voice
  if (!matchedVoice && voices.length > 0) {
    if (
      preset.targetVoiceId === 'default_es' &&
      preset.language?.toLowerCase().startsWith('es')
    ) {
      matchedVoice =
        voices.find((v) => v.languageGroup === 'es') ?? voices[0];
    } else if (preset.targetVoiceId === 'default') {
      matchedVoice = voices[0];
    } else {
      const lowerTarget = preset.targetVoiceName.trim().toLowerCase();
      matchedVoice = voices.find(
        (v) => v.name.trim().toLowerCase() === lowerTarget,
      );
    }
  }

  const modelMatched =
    !preset.targetModelId ||
    preset.targetModelId === 'default' ||
    !detail.loadedModelId ||
    detail.loadedModelId === preset.targetModelId ||
    matchedVoice?.modelId === preset.targetModelId;

  const voiceMatched = Boolean(matchedVoice);
  const resolved = providerAvailable && voiceMatched;

  return {
    providerRegistered: true,
    providerAvailable,
    voiceMatched,
    modelMatched,
    resolved,
    matchedProvider: provider,
    matchedVoice,
    statusLabel: resolved
      ? `Vinculado · ${provider.name} (${matchedVoice?.name ?? preset.targetVoiceName})`
      : `Motor conectado (${provider.name}), voz «${preset.targetVoiceId}» no expuesta`,
  };
}

/**
 * Applies a single `EffectPreset` to ONLY its matching DSP module inside an
 * active `EffectChainConfig`, leaving every other module and order untouched.
 */
export function applyEffectPresetToChain(
  currentChain: EffectChainConfig,
  effectPreset: EffectPreset,
): EffectChainConfig {
  const cloned = cloneEffectChainConfig(currentChain);
  return {
    version: 1,
    modules: cloned.modules.map((mod) => {
      if (mod.type !== effectPreset.effectType) return mod;
      if (mod.availability === 'extension_only') return mod;
      const def = EFFECT_MODULE_DEFINITIONS[mod.type];
      const nextParams = { ...def.defaultParams, ...mod.params };
      for (const [k, v] of Object.entries(effectPreset.moduleParams)) {
        if (k in def.defaultParams) {
          nextParams[k] = v;
        }
      }
      return {
        ...mod,
        enabled: effectPreset.enabled,
        params: nextParams,
      };
    }),
  };
}

/**
 * Non-destructively mirrors the active `MasteringConfig`'s output gain and
 * brickwall limiter settings onto a chain for live auditioning ↔ WAV export parity.
 */
export function applyMasteringToEffectChain(
  currentChain: EffectChainConfig,
  mastering: MasteringConfig,
): EffectChainConfig {
  const cloned = cloneEffectChainConfig(currentChain);
  return {
    version: 1,
    modules: cloned.modules.map((mod) => {
      if (mod.type === 'limiter') {
        return {
          ...mod,
          enabled: mastering.limiterEnabled,
          params: {
            ...mod.params,
            ceilingDb: mastering.limiterCeilingDb,
            inputDriveDb: mastering.limiterDriveDb,
            releaseMs: mastering.limiterReleaseMs,
          },
        };
      }
      return mod;
    }),
  };
}

/**
 * Converts a `ProcessingPreset` into a legacy `VocalPreset` view so existing
 * script block dropdowns & timeline metadata stay 100% unified.
 */
export function processingPresetToLegacyVocalPreset(
  preset: ProcessingPreset,
): VocalPreset {
  const syncedDsp = syncLegacyDspFromEffectChain(
    preset.chainConfig,
    BUILT_IN_PRESETS[0].dsp,
  );
  return {
    id: preset.id,
    name: preset.name,
    category: preset.folder || 'Procesamiento',
    description: preset.description,
    defaultVoiceId: '',
    preferredGender: 'male',
    isBuiltIn: preset.isFactory,
    dsp: syncedDsp,
  };
}

export interface CreatePresetInput {
  name: string;
  description: string;
  folder: string;
  tags: string[];
  favorite?: boolean;
}

/**
 * Decoupled, engine-independent Preset & Vocal Identity Store.
 *
 * - Manages all 4 strictly separated categories (`voice`, `effect`, `processing`, `mastering`).
 * - Subscribes to `TTSProviderRegistry` to detect when disconnected/uninstalled
 *   engines come online and automatically resolves deferred `VoicePreset` bindings.
 * - Persists custom presets & factory metadata to localStorage without ever overwriting user presets on factory reset.
 */
export class PresetStore {
  private readonly registry: TTSProviderRegistry;
  private factoryPresets: StudioPreset[] = [];
  private userPresets: StudioPreset[] = [];
  private factoryMeta: Record<string, FactoryPresetUserMeta> = {};
  private lastResolutionEvent: PresetBindingResolutionEvent | null = null;
  private listeners = new Set<StoreListener>();
  private unsubRegistry: (() => void) | null = null;

  constructor(registry: TTSProviderRegistry) {
    this.registry = registry;
    this.factoryPresets = createFactoryPresets();

    const persisted = loadPersistedPresetStore();
    if (persisted) {
      this.userPresets = persisted.userPresets;
      this.factoryMeta = persisted.factoryMeta;
      this.applyFactoryMetaOverrides();
    }

    // Initial silent evaluation of deferred voice bindings against already-ready providers
    this.reconcileVoiceBindings(false);

    // Subscribe to TTSProviderRegistry for automatic restoration when a provider connects!
    this.unsubRegistry = this.registry.subscribeEvents((ev) => {
      if (
        ev.type === 'provider_updated' ||
        ev.type === 'provider_registered' ||
        ev.type === 'provider_unregistered'
      ) {
        this.reconcileVoiceBindings(true, ev.providerId);
      }
    });
  }

  dispose(): void {
    this.unsubRegistry?.();
    this.unsubRegistry = null;
    this.listeners.clear();
  }

  private applyFactoryMetaOverrides(): void {
    this.factoryPresets = this.factoryPresets.map((p) => {
      const meta = this.factoryMeta[p.id];
      if (!meta) return p;
      return {
        ...p,
        favorite:
          typeof meta.favorite === 'boolean' ? meta.favorite : p.favorite,
        tags: Array.isArray(meta.tags) ? [...meta.tags] : p.tags,
        folder: typeof meta.folder === 'string' ? meta.folder : p.folder,
      };
    });
  }

  private persist(): void {
    savePersistedPresetStore({
      userPresets: this.userPresets,
      factoryMeta: this.factoryMeta,
    });
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Re-evaluates all `VoicePreset` deferred bindings against `TTSProviderRegistry`.
   * When a previously pending preset resolves on a newly available provider, records
   * a `PresetBindingResolutionEvent` so the studio can auto-notify & restore blocks!
   */
  reconcileVoiceBindings(
    emitResolutionEvent = true,
    triggerProviderId?: string,
  ): PresetBindingResolutionEvent | null {
    const newlyResolvedIds: string[] = [];
    const newlyResolvedNames: string[] = [];
    let resolvedProviderId = triggerProviderId ?? '';
    let resolvedProviderName = '';
    let changed = false;
    const now = Date.now();

    const updateList = (list: StudioPreset[]): StudioPreset[] =>
      list.map((p) => {
        if (p.category !== 'voice') return p;
        const evalRes = evaluateVoicePresetBinding(p, this.registry);
        const nextPending = !evalRes.resolved;
        if (p.pendingEngineBinding !== nextPending) {
          changed = true;
          if (p.pendingEngineBinding && !nextPending) {
            newlyResolvedIds.push(p.id);
            newlyResolvedNames.push(p.name);
            resolvedProviderId = p.targetProviderId;
            resolvedProviderName =
              evalRes.matchedProvider?.name ?? p.targetProviderName;
          }
          return {
            ...p,
            pendingEngineBinding: nextPending,
            resolvedAt: nextPending ? p.resolvedAt ?? null : now,
          };
        }
        return p;
      });

    this.factoryPresets = updateList(this.factoryPresets);
    this.userPresets = updateList(this.userPresets);

    let event: PresetBindingResolutionEvent | null = null;
    if (emitResolutionEvent && newlyResolvedIds.length > 0) {
      event = {
        providerId: resolvedProviderId,
        providerName: resolvedProviderName || resolvedProviderId,
        resolvedPresetIds: newlyResolvedIds,
        resolvedPresetNames: newlyResolvedNames,
        timestamp: now,
      };
      this.lastResolutionEvent = event;
    }

    if (changed) {
      this.persist();
      this.emit();
    }
    return event;
  }

  getAllPresets(): StudioPreset[] {
    return [...this.factoryPresets, ...this.userPresets];
  }

  /**
   * Returns a cloned snapshot of all custom user presets across all 4 categories
   * (`voice`, `effect`, `processing`, `mastering`) for project persistence.
   */
  getUserPresetsSnapshot(): StudioPreset[] {
    return this.userPresets.map((p) => structuredClonePreset(p));
  }

  /**
   * Merges custom presets restored from a saved/imported project without losing
   * existing studio presets or factory presets.
   */
  mergeProjectPresetsSnapshot(incoming: readonly StudioPreset[]): number {
    if (!Array.isArray(incoming) || incoming.length === 0) return 0;
    const existingIds = new Set(this.getAllPresets().map((p) => p.id));
    let added = 0;
    const toAdd: StudioPreset[] = [];
    for (const raw of incoming) {
      if (!raw || existingIds.has(raw.id)) continue;
      const clone = structuredClonePreset(raw);
      clone.isFactory = false;
      if (clone.category === 'voice') {
        const evalRes = evaluateVoicePresetBinding(clone, this.registry);
        clone.pendingEngineBinding = !evalRes.resolved;
        clone.resolvedAt = evalRes.resolved ? Date.now() : null;
      }
      existingIds.add(clone.id);
      toAdd.push(clone);
      added += 1;
    }
    if (added > 0) {
      this.userPresets = [...toAdd, ...this.userPresets];
      this.persist();
      this.emit();
    }
    return added;
  }

  getPresetById(id: string): StudioPreset | undefined {
    return (
      this.userPresets.find((p) => p.id === id) ??
      this.factoryPresets.find((p) => p.id === id)
    );
  }

  getPresetsByCategory<C extends PresetCategory>(
    category: C,
  ): Extract<StudioPreset, { category: C }>[] {
    return this.getAllPresets().filter(
      (p): p is Extract<StudioPreset, { category: C }> =>
        p.category === category,
    );
  }

  evaluateVoiceBinding(preset: VoicePreset): VoiceBindingEvaluation {
    return evaluateVoicePresetBinding(preset, this.registry);
  }

  getSnapshot(): PresetStoreSnapshot {
    const presets = this.getAllPresets();
    const folderSet = new Set<string>();
    const tagSet = new Set<string>();
    const countsByCategory: Record<PresetCategory | 'all', number> = {
      all: presets.length,
      voice: 0,
      effect: 0,
      processing: 0,
      mastering: 0,
    };
    const pendingVoicePresetIds: string[] = [];

    for (const p of presets) {
      countsByCategory[p.category] += 1;
      if (p.folder) folderSet.add(p.folder);
      for (const t of p.tags) tagSet.add(t);
      if (p.category === 'voice' && p.pendingEngineBinding) {
        pendingVoicePresetIds.push(p.id);
      }
    }

    return {
      presets,
      folders: Array.from(folderSet).sort((a, b) => a.localeCompare(b, 'es')),
      allTags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'es')),
      countsByCategory,
      pendingVoicePresetIds,
      lastResolutionEvent: this.lastResolutionEvent,
    };
  }

  clearLastResolutionEvent(): void {
    if (!this.lastResolutionEvent) return;
    this.lastResolutionEvent = null;
    this.emit();
  }

  filterAndSort(options: {
    category?: PresetCategory | 'all';
    search?: string;
    onlyFavorites?: boolean;
    folder?: string;
    tag?: string;
    sort?: PresetSortMode;
  }): StudioPreset[] {
    const {
      category = 'all',
      search = '',
      onlyFavorites = false,
      folder = '',
      tag = '',
      sort = 'favorites_first',
    } = options;

    const q = search.trim().toLowerCase();
    const filtered = this.getAllPresets().filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (onlyFavorites && !p.favorite) return false;
      if (folder && p.folder !== folder) return false;
      if (
        tag &&
        !p.tags.some((t) => t.toLowerCase() === tag.toLowerCase())
      ) {
        return false;
      }
      if (q) {
        const hay = [
          p.name,
          p.description,
          p.folder,
          ...p.tags,
          p.category === 'voice'
            ? `${p.targetProviderName} ${p.targetProviderId} ${p.targetVoiceName} ${p.targetVoiceId} ${p.targetModelId ?? ''}`
            : '',
          p.category === 'effect'
            ? EFFECT_MODULE_DEFINITIONS[p.effectType]?.name ?? p.effectType
            : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const catOrder: Record<PresetCategory, number> = {
      processing: 0,
      effect: 1,
      voice: 2,
      mastering: 3,
    };

    return filtered.sort((a, b) => {
      if (sort === 'favorites_first') {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        if (a.isFactory !== b.isFactory) return a.isFactory ? 1 : -1;
        return a.name.localeCompare(b.name, 'es');
      }
      if (sort === 'name_asc') {
        return a.name.localeCompare(b.name, 'es');
      }
      if (sort === 'category') {
        const d = catOrder[a.category] - catOrder[b.category];
        return d !== 0 ? d : a.name.localeCompare(b.name, 'es');
      }
      // recent
      return b.updatedAt - a.updatedAt;
    });
  }

  // --- CRUD OPERATIONS ---

  createProcessingPreset(
    meta: CreatePresetInput,
    chainConfig: EffectChainConfig,
  ): ProcessingPreset {
    const now = Date.now();
    const clonedChain = cloneEffectChainConfig(chainConfig);
    for (const m of clonedChain.modules) {
      if (m.type === 'formant_shift' && m.availability === 'extension_only') {
        m.enabled = false;
      }
    }
    const created: ProcessingPreset = {
      id: `proc_user_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: meta.name.trim() || 'Cadena DSP Personalizada',
      description: meta.description.trim(),
      category: 'processing',
      folder: meta.folder.trim() || 'Personalizados',
      tags: this.normalizeTags(meta.tags),
      favorite: Boolean(meta.favorite),
      isFactory: false,
      createdAt: now,
      updatedAt: now,
      schemaVersion: PRESET_SCHEMA_VERSION,
      chainConfig: clonedChain,
    };
    this.userPresets = [created, ...this.userPresets];
    this.persist();
    this.emit();
    return created;
  }

  createEffectPreset(
    meta: CreatePresetInput,
    payload: Pick<EffectPreset, 'effectType' | 'moduleParams' | 'enabled'>,
  ): EffectPreset {
    const now = Date.now();
    const created: EffectPreset = {
      id: `fxp_user_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: meta.name.trim() || 'Efecto Personalizado',
      description: meta.description.trim(),
      category: 'effect',
      folder: meta.folder.trim() || 'Efectos Personalizados',
      tags: this.normalizeTags(meta.tags),
      favorite: Boolean(meta.favorite),
      isFactory: false,
      createdAt: now,
      updatedAt: now,
      schemaVersion: PRESET_SCHEMA_VERSION,
      effectType: payload.effectType,
      moduleParams: { ...payload.moduleParams },
      enabled:
        payload.effectType === 'formant_shift' ? false : payload.enabled,
    };
    this.userPresets = [created, ...this.userPresets];
    this.persist();
    this.emit();
    return created;
  }

  createMasteringPreset(
    meta: CreatePresetInput,
    mastering: MasteringConfig,
  ): MasteringPreset {
    const now = Date.now();
    const created: MasteringPreset = {
      id: `mst_user_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: meta.name.trim() || 'Masterización Personalizada',
      description: meta.description.trim(),
      category: 'mastering',
      folder: meta.folder.trim() || 'Masterización',
      tags: this.normalizeTags(meta.tags),
      favorite: Boolean(meta.favorite),
      isFactory: false,
      createdAt: now,
      updatedAt: now,
      schemaVersion: PRESET_SCHEMA_VERSION,
      mastering: sanitizeMasteringConfig(mastering),
    };
    this.userPresets = [created, ...this.userPresets];
    this.persist();
    this.emit();
    return created;
  }

  createVoicePreset(
    meta: CreatePresetInput,
    payload: Pick<
      VoicePreset,
      | 'targetProviderId'
      | 'targetProviderName'
      | 'targetVoiceId'
      | 'targetVoiceName'
      | 'targetModelId'
      | 'language'
      | 'neuralParams'
    >,
  ): VoicePreset {
    const now = Date.now();
    const draft: VoicePreset = {
      id: `vp_user_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: meta.name.trim() || 'Identidad Vocal',
      description: meta.description.trim(),
      category: 'voice',
      folder: meta.folder.trim() || 'Identidades Vocales',
      tags: this.normalizeTags(meta.tags),
      favorite: Boolean(meta.favorite),
      isFactory: false,
      createdAt: now,
      updatedAt: now,
      schemaVersion: PRESET_SCHEMA_VERSION,
      targetProviderId: payload.targetProviderId.trim(),
      targetProviderName:
        payload.targetProviderName.trim() || payload.targetProviderId.trim(),
      targetVoiceId: payload.targetVoiceId.trim(),
      targetVoiceName:
        payload.targetVoiceName.trim() || payload.targetVoiceId.trim(),
      targetModelId: payload.targetModelId?.trim() || null,
      language: payload.language?.trim() || 'es',
      neuralParams: { ...payload.neuralParams },
      pendingEngineBinding: true,
      resolvedAt: null,
    };
    const evalRes = evaluateVoicePresetBinding(draft, this.registry);
    draft.pendingEngineBinding = !evalRes.resolved;
    draft.resolvedAt = evalRes.resolved ? now : null;

    this.userPresets = [draft, ...this.userPresets];
    this.persist();
    this.emit();
    return draft;
  }

  updateUserPreset(
    id: string,
    patch: {
      name?: string;
      description?: string;
      folder?: string;
      tags?: string[];
      favorite?: boolean;
      targetProviderId?: string;
      targetProviderName?: string;
      targetVoiceId?: string;
      targetVoiceName?: string;
      targetModelId?: string | null;
      language?: string | null;
      neuralParams?: VoicePreset['neuralParams'];
      mastering?: MasteringConfig;
    },
  ): StudioPreset | null {
    const idx = this.userPresets.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const current = this.userPresets[idx];
    const now = Date.now();

    let updated: StudioPreset = {
      ...current,
      name:
        typeof patch.name === 'string' && patch.name.trim()
          ? patch.name.trim().slice(0, 80)
          : current.name,
      description:
        typeof patch.description === 'string'
          ? patch.description.trim().slice(0, 320)
          : current.description,
      folder:
        typeof patch.folder === 'string' && patch.folder.trim()
          ? patch.folder.trim().slice(0, 48)
          : current.folder,
      tags: Array.isArray(patch.tags)
        ? this.normalizeTags(patch.tags)
        : current.tags,
      favorite:
        typeof patch.favorite === 'boolean' ? patch.favorite : current.favorite,
      updatedAt: now,
    };

    if (updated.category === 'voice') {
      const vp: VoicePreset = {
        ...updated,
        targetProviderId:
          typeof patch.targetProviderId === 'string' &&
          patch.targetProviderId.trim()
            ? patch.targetProviderId.trim()
            : updated.targetProviderId,
        targetProviderName:
          typeof patch.targetProviderName === 'string' &&
          patch.targetProviderName.trim()
            ? patch.targetProviderName.trim()
            : updated.targetProviderName,
        targetVoiceId:
          typeof patch.targetVoiceId === 'string' && patch.targetVoiceId.trim()
            ? patch.targetVoiceId.trim()
            : updated.targetVoiceId,
        targetVoiceName:
          typeof patch.targetVoiceName === 'string' &&
          patch.targetVoiceName.trim()
            ? patch.targetVoiceName.trim()
            : updated.targetVoiceName,
        targetModelId:
          patch.targetModelId !== undefined
            ? patch.targetModelId
            : updated.targetModelId,
        language:
          patch.language !== undefined ? patch.language : updated.language,
        neuralParams: patch.neuralParams
          ? { ...updated.neuralParams, ...patch.neuralParams }
          : updated.neuralParams,
      };
      const evalRes = evaluateVoicePresetBinding(vp, this.registry);
      vp.pendingEngineBinding = !evalRes.resolved;
      vp.resolvedAt = evalRes.resolved ? now : null;
      updated = vp;
    } else if (updated.category === 'mastering' && patch.mastering) {
      updated = {
        ...updated,
        mastering: sanitizeMasteringConfig(patch.mastering),
      };
    }

    this.userPresets = [
      ...this.userPresets.slice(0, idx),
      updated,
      ...this.userPresets.slice(idx + 1),
    ];
    this.persist();
    this.emit();
    return updated;
  }

  duplicatePreset(id: string): StudioPreset | null {
    const source = this.getPresetById(id);
    if (!source) return null;
    const now = Date.now();
    const copy = structuredClonePreset(source);
    copy.id = `${source.category}_dup_${now}_${Math.random().toString(36).slice(2, 6)}`;
    copy.name = `${source.name} (Copia)`;
    copy.isFactory = false;
    copy.createdAt = now;
    copy.updatedAt = now;
    this.userPresets = [copy, ...this.userPresets];
    this.persist();
    this.emit();
    return copy;
  }

  deleteUserPreset(id: string): boolean {
    const idx = this.userPresets.findIndex((p) => p.id === id);
    if (idx === -1) return false;
    this.userPresets = this.userPresets.filter((p) => p.id !== id);
    this.persist();
    this.emit();
    return true;
  }

  toggleFavorite(id: string): boolean {
    const userIdx = this.userPresets.findIndex((p) => p.id === id);
    if (userIdx !== -1) {
      const nextFav = !this.userPresets[userIdx].favorite;
      this.userPresets = this.userPresets.map((p) =>
        p.id === id ? { ...p, favorite: nextFav, updatedAt: Date.now() } : p,
      );
      this.persist();
      this.emit();
      return nextFav;
    }
    const facIdx = this.factoryPresets.findIndex((p) => p.id === id);
    if (facIdx !== -1) {
      const nextFav = !this.factoryPresets[facIdx].favorite;
      this.factoryPresets = this.factoryPresets.map((p) =>
        p.id === id ? { ...p, favorite: nextFav } : p,
      );
      this.factoryMeta[id] = {
        ...(this.factoryMeta[id] ?? {}),
        favorite: nextFav,
      };
      this.persist();
      this.emit();
      return nextFav;
    }
    return false;
  }

  addTag(id: string, rawTag: string): void {
    const clean = rawTag.trim().slice(0, 32);
    if (!clean) return;
    const updateTags = (tags: string[]) => this.normalizeTags([...tags, clean]);

    if (this.userPresets.some((p) => p.id === id)) {
      this.userPresets = this.userPresets.map((p) =>
        p.id === id
          ? { ...p, tags: updateTags(p.tags), updatedAt: Date.now() }
          : p,
      );
      this.persist();
      this.emit();
      return;
    }

    const fac = this.factoryPresets.find((p) => p.id === id);
    if (fac) {
      const nextTags = updateTags(fac.tags);
      this.factoryPresets = this.factoryPresets.map((p) =>
        p.id === id ? { ...p, tags: nextTags } : p,
      );
      this.factoryMeta[id] = {
        ...(this.factoryMeta[id] ?? {}),
        tags: nextTags,
      };
      this.persist();
      this.emit();
    }
  }

  removeTag(id: string, tagToRemove: string): void {
    const lower = tagToRemove.toLowerCase();
    const filterTags = (tags: string[]) =>
      tags.filter((t) => t.toLowerCase() !== lower);

    if (this.userPresets.some((p) => p.id === id)) {
      this.userPresets = this.userPresets.map((p) =>
        p.id === id
          ? { ...p, tags: filterTags(p.tags), updatedAt: Date.now() }
          : p,
      );
      this.persist();
      this.emit();
      return;
    }

    const fac = this.factoryPresets.find((p) => p.id === id);
    if (fac) {
      const nextTags = filterTags(fac.tags);
      this.factoryPresets = this.factoryPresets.map((p) =>
        p.id === id ? { ...p, tags: nextTags } : p,
      );
      this.factoryMeta[id] = {
        ...(this.factoryMeta[id] ?? {}),
        tags: nextTags,
      };
      this.persist();
      this.emit();
    }
  }

  /**
   * Restores all factory presets to their calibrated defaults without touching any user presets.
   */
  resetFactoryPresets(): void {
    this.factoryMeta = {};
    this.factoryPresets = createFactoryPresets();
    this.reconcileVoiceBindings(false);
    this.persist();
    this.emit();
  }

  // --- VERSIONED JSON IMPORT / EXPORT ---

  exportPresetsToJson(options?: {
    category?: PresetCategory | 'all';
    presetId?: string;
  }): { json: string; filename: string; count: number } {
    let target: StudioPreset[] = [];
    let slug = 'todos';

    if (options?.presetId) {
      const single = this.getPresetById(options.presetId);
      if (single) {
        target = [single];
        slug =
          single.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '') || single.id;
      }
    } else if (options?.category && options.category !== 'all') {
      target = this.getPresetsByCategory(options.category);
      slug = options.category;
    } else {
      target = this.getAllPresets();
    }

    return {
      json: serializePresetBundle(target),
      filename: `voiceforge_presets_${slug}_v${PRESET_SCHEMA_VERSION}.json`,
      count: target.length,
    };
  }

  importPresetsFromJson(
    rawJson: string,
    conflictStrategy: PresetImportConflictStrategy = 'keep_both',
  ): {
    report: PresetValidationReport;
    importedCount: number;
    replacedCount: number;
  } {
    const report = validatePresetBundleJson(rawJson);
    if (!report.valid || report.presets.length === 0) {
      return { report, importedCount: 0, replacedCount: 0 };
    }

    let importedCount = 0;
    let replacedCount = 0;
    const now = Date.now();
    const existingAllIds = new Set(this.getAllPresets().map((p) => p.id));

    for (const incoming of report.presets) {
      const clone = structuredClonePreset(incoming);
      clone.isFactory = false;
      clone.updatedAt = now;

      if (clone.category === 'voice') {
        const evalRes = evaluateVoicePresetBinding(clone, this.registry);
        clone.pendingEngineBinding = !evalRes.resolved;
        clone.resolvedAt = evalRes.resolved ? now : null;
      }

      const existingUserIdx = this.userPresets.findIndex(
        (u) =>
          u.id === clone.id ||
          (u.category === clone.category &&
            u.name.toLowerCase() === clone.name.toLowerCase()),
      );

      if (existingUserIdx !== -1 && conflictStrategy === 'replace_existing') {
        clone.id = this.userPresets[existingUserIdx].id;
        this.userPresets = [
          ...this.userPresets.slice(0, existingUserIdx),
          clone,
          ...this.userPresets.slice(existingUserIdx + 1),
        ];
        replacedCount += 1;
        importedCount += 1;
      } else {
        if (existingAllIds.has(clone.id)) {
          clone.id = `${clone.category}_imp_${now}_${Math.random().toString(36).slice(2, 6)}`;
          if (
            this.getAllPresets().some(
              (p) =>
                p.category === clone.category &&
                p.name.toLowerCase() === clone.name.toLowerCase(),
            )
          ) {
            clone.name = `${clone.name} (Importado)`;
          }
        }
        existingAllIds.add(clone.id);
        this.userPresets = [clone, ...this.userPresets];
        importedCount += 1;
      }
    }

    this.persist();
    this.emit();
    return { report, importedCount, replacedCount };
  }

  private normalizeTags(tags: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of tags) {
      const clean = raw.trim().slice(0, 32);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
      if (out.length >= 16) break;
    }
    return out;
  }
}
