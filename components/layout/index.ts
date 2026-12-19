export {
  ALL_DOCK_ZONES,
  ALL_PANEL_IDS,
  ALL_WORKSPACE_IDS,
  DOCK_SIZE_CONSTRAINTS,
  PANEL_META,
  WORKSPACE_DEFINITIONS,
  clampDockSize,
  cloneWorkspaceLayout,
  createDefaultPersistState,
  ensureValidWorkspaceLayout,
  findPanelZone,
  movePanelToZone,
  openOrFocusPanel,
  reorderPanelInZone,
  resetWorkspaceLayout,
  setActivePanelInZone,
  toggleZoneCollapsed,
  type DockLayoutPersistState,
  type DockZoneId,
  type DockZoneState,
  type PanelId,
  type PanelMetadata,
  type WorkspaceDefinition,
  type WorkspaceDockLayout,
  type WorkspaceId,
} from './dockLayoutTypes';

export {
  DOCK_LAYOUT_STORAGE_KEY,
  clearDockLayoutState,
  loadDockLayoutState,
  saveDockLayoutState,
} from './dockLayoutStorage';

export { DockSplitHandle, type DockSplitHandleProps } from './DockSplitHandle';
export { DockZone, getPanelIcon, type DockZoneProps } from './DockZone';
export { StudioMenuBar, type StudioMenuBarProps, type TopMenuKey } from './StudioMenuBar';
export { StudioStatusBar, type StudioStatusBarProps } from './StudioStatusBar';
