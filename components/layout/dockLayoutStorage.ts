import {
  ALL_WORKSPACE_IDS,
  DockLayoutPersistState,
  WorkspaceDockLayout,
  WorkspaceId,
  createDefaultPersistState,
  ensureValidWorkspaceLayout,
} from './dockLayoutTypes';

/**
 * Versioned localStorage key storing strictly tiny docking layout JSON
 * (sizes, collapsed flags, tab orders, active workspace). ZERO audio/Base64.
 */
export const DOCK_LAYOUT_STORAGE_KEY = 'voiceforge_dock_layout_v1';

export function loadDockLayoutState(): DockLayoutPersistState {
  const defaults = createDefaultPersistState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return defaults;
  }

  try {
    const rawText = window.localStorage.getItem(DOCK_LAYOUT_STORAGE_KEY);
    if (!rawText) return defaults;
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
      return defaults;
    }

    const activeWorkspace: WorkspaceId =
      typeof parsed.activeWorkspace === 'string' &&
      (ALL_WORKSPACE_IDS as readonly string[]).includes(parsed.activeWorkspace)
        ? (parsed.activeWorkspace as WorkspaceId)
        : defaults.activeWorkspace;

    const rawWorkspaces =
      parsed.workspaces && typeof parsed.workspaces === 'object'
        ? (parsed.workspaces as Record<string, unknown>)
        : {};

    const workspaces = {} as Record<WorkspaceId, WorkspaceDockLayout>;
    for (const id of ALL_WORKSPACE_IDS) {
      workspaces[id] = ensureValidWorkspaceLayout(rawWorkspaces[id], id);
    }

    return {
      version: 1,
      activeWorkspace,
      workspaces,
    };
  } catch {
    return defaults;
  }
}

export function saveDockLayoutState(state: DockLayoutPersistState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload = JSON.stringify({
      version: 1,
      activeWorkspace: state.activeWorkspace,
      workspaces: state.workspaces,
    });
    // Strict sanity guard: never persist oversized payloads
    if (payload.length > 64 * 1024) return;
    window.localStorage.setItem(DOCK_LAYOUT_STORAGE_KEY, payload);
  } catch {
    // Ignore storage quota or private mode errors gracefully
  }
}

export function clearDockLayoutState(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(DOCK_LAYOUT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
