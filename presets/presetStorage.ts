import { sanitizeStudioPreset } from './presetSchema';
import { StudioPreset } from './presetTypes';

const PRESETS_STORAGE_KEY = 'voiceforge_studio_presets_v1';

export interface FactoryPresetUserMeta {
  favorite?: boolean;
  tags?: string[];
  folder?: string;
}

export interface PersistedPresetStoreState {
  version: 1;
  savedAt: number;
  userPresets: StudioPreset[];
  factoryMeta: Record<string, FactoryPresetUserMeta>;
}

export function loadPersistedPresetStore(): PersistedPresetStoreState | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return null;
  }
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPresetStoreState>;
    if (!parsed || typeof parsed !== 'object') return null;

    const userPresets: StudioPreset[] = [];
    if (Array.isArray(parsed.userPresets)) {
      for (const item of parsed.userPresets) {
        const res = sanitizeStudioPreset(item);
        if (res.preset) {
          userPresets.push({ ...res.preset, isFactory: false });
        }
      }
    }

    const factoryMeta: Record<string, FactoryPresetUserMeta> = {};
    if (parsed.factoryMeta && typeof parsed.factoryMeta === 'object') {
      for (const [id, meta] of Object.entries(parsed.factoryMeta)) {
        if (!meta || typeof meta !== 'object') continue;
        const clean: FactoryPresetUserMeta = {};
        if (typeof meta.favorite === 'boolean') {
          clean.favorite = meta.favorite;
        }
        if (Array.isArray(meta.tags)) {
          clean.tags = meta.tags
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 32))
            .slice(0, 16);
        }
        if (typeof meta.folder === 'string' && meta.folder.trim()) {
          clean.folder = meta.folder.trim().slice(0, 48);
        }
        factoryMeta[id] = clean;
      }
    }

    return {
      version: 1,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      userPresets,
      factoryMeta,
    };
  } catch {
    return null;
  }
}

export function savePersistedPresetStore(
  state: Omit<PersistedPresetStoreState, 'version' | 'savedAt'>,
): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    const payload: PersistedPresetStoreState = {
      version: 1,
      savedAt: Date.now(),
      userPresets: state.userPresets,
      factoryMeta: state.factoryMeta,
    };
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
