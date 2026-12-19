export type PanelId =
  | 'script'
  | 'library'
  | 'presets'
  | 'designer'
  | 'waveform'
  | 'multitrack'
  | 'mixer'
  | 'export'
  | 'inspector'
  | 'monitor';

export type DockZoneId = 'left' | 'center' | 'right' | 'bottom';

export type WorkspaceId =
  | 'script'
  | 'library'
  | 'designer'
  | 'waveform'
  | 'mixer'
  | 'export';

export interface DockZoneState {
  panels: PanelId[];
  activePanel: PanelId | null;
}

export interface WorkspaceDockLayout {
  leftWidthPx: number;
  rightWidthPx: number;
  bottomHeightPx: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  bottomCollapsed: boolean;
  zones: Record<DockZoneId, DockZoneState>;
}

export interface DockLayoutPersistState {
  version: 1;
  activeWorkspace: WorkspaceId;
  workspaces: Record<WorkspaceId, WorkspaceDockLayout>;
}

export const ALL_PANEL_IDS: readonly PanelId[] = [
  'script',
  'library',
  'presets',
  'designer',
  'waveform',
  'multitrack',
  'mixer',
  'export',
  'inspector',
  'monitor',
] as const;

export const ALL_DOCK_ZONES: readonly DockZoneId[] = [
  'left',
  'center',
  'right',
  'bottom',
] as const;

export const ALL_WORKSPACE_IDS: readonly WorkspaceId[] = [
  'script',
  'library',
  'designer',
  'waveform',
  'mixer',
  'export',
] as const;

export const DOCK_SIZE_CONSTRAINTS = {
  left: { min: 190, max: 480, defaultPx: 268 },
  right: { min: 220, max: 520, defaultPx: 280 },
  bottom: { min: 96, max: 440, defaultPx: 184 },
} as const;

export interface PanelMetadata {
  id: PanelId;
  title: string;
  shortTitle: string;
  description: string;
}

export const PANEL_META: Record<PanelId, PanelMetadata> = {
  script: {
    id: 'script',
    title: 'Editor de Guion',
    shortTitle: 'Guion',
    description: 'Edición de bloques, diálogos, pausas, pronunciación y síntesis en lote.',
  },
  library: {
    id: 'library',
    title: 'Biblioteca de Voces',
    shortTitle: 'Voces',
    description: 'Catálogo agnóstico de voces, muestras locales y comparador multivoz.',
  },
  presets: {
    id: 'presets',
    title: 'Preajustes',
    shortTitle: 'Preajustes',
    description: 'Preajustes en 4 categorías: Voz, Efectos, Procesamiento y Masterización.',
  },
  designer: {
    id: 'designer',
    title: 'Diseñar voz',
    shortTitle: 'Diseñar',
    description: 'Cadena de efectos de voz reordenable con 14 efectos reales.',
  },
  waveform: {
    id: 'waveform',
    title: 'Editor de audio',
    shortTitle: 'Audio',
    description: 'Edición de forma de onda con entradas y salidas suaves y marcadores.',
  },
  multitrack: {
    id: 'multitrack',
    title: 'Multipista',
    shortTitle: 'Multipista',
    description: 'Línea de tiempo con pistas, transiciones suaves y reducción automática de música.',
  },
  mixer: {
    id: 'mixer',
    title: 'Mezclador',
    shortTitle: 'Mezclador',
    description: 'Consola con volumen por pista, canal Master y medición de sonoridad.',
  },
  export: {
    id: 'export',
    title: 'Exportación',
    shortTitle: 'Exportar',
    description: 'Exportación en WAV, FLAC, Opus, AAC, ZIP y Ren\'Py.',
  },
  inspector: {
    id: 'inspector',
    title: 'Inspector de efectos',
    shortTitle: 'Inspector',
    description: 'Ajustes rápidos de velocidad, tono, dinámica y cadena de efectos.',
  },
  monitor: {
    id: 'monitor',
    title: 'Monitor',
    shortTitle: 'Monitor',
    description: 'Medidores de nivel máximo, saturación y espectro de frecuencias en vivo.',
  },
};

export interface WorkspaceDefinition {
  id: WorkspaceId;
  label: string;
  shortLabel: string;
  shortcut: string;
  description: string;
  defaultLayout: WorkspaceDockLayout;
}

export const WORKSPACE_DEFINITIONS: Record<WorkspaceId, WorkspaceDefinition> = {
  script: {
    id: 'script',
    label: 'Guion',
    shortLabel: 'Guion',
    shortcut: 'Alt+1',
    description: 'Redacción narrativa, biblioteca, inspector DSP y línea multipista.',
    defaultLayout: {
      leftWidthPx: 272,
      rightWidthPx: 280,
      bottomHeightPx: 184,
      leftCollapsed: false,
      rightCollapsed: false,
      bottomCollapsed: false,
      zones: {
        left: { panels: ['library', 'presets'], activePanel: 'library' },
        center: { panels: ['script', 'waveform'], activePanel: 'script' },
        right: { panels: ['inspector', 'monitor'], activePanel: 'inspector' },
        bottom: { panels: ['multitrack'], activePanel: 'multitrack' },
      },
    },
  },
  library: {
    id: 'library',
    label: 'Biblioteca de Voces',
    shortLabel: 'Voces',
    shortcut: 'Alt+2',
    description: 'Exploración detallada de voces, filtros, muestras locales y comparador.',
    defaultLayout: {
      leftWidthPx: 248,
      rightWidthPx: 280,
      bottomHeightPx: 156,
      leftCollapsed: false,
      rightCollapsed: false,
      bottomCollapsed: true,
      zones: {
        left: { panels: ['presets'], activePanel: 'presets' },
        center: { panels: ['library'], activePanel: 'library' },
        right: { panels: ['inspector', 'monitor'], activePanel: 'inspector' },
        bottom: { panels: ['waveform', 'multitrack'], activePanel: 'waveform' },
      },
    },
  },
  designer: {
    id: 'designer',
    label: 'Diseñador Vocal',
    shortLabel: 'Diseñador',
    shortcut: 'Alt+3',
    description: 'Esculpido DSP modular con gráficas interactivas y audición en onda.',
    defaultLayout: {
      leftWidthPx: 256,
      rightWidthPx: 296,
      bottomHeightPx: 176,
      leftCollapsed: false,
      rightCollapsed: false,
      bottomCollapsed: false,
      zones: {
        left: { panels: ['presets', 'library'], activePanel: 'presets' },
        center: { panels: ['designer'], activePanel: 'designer' },
        right: { panels: ['monitor', 'inspector'], activePanel: 'monitor' },
        bottom: { panels: ['waveform'], activePanel: 'waveform' },
      },
    },
  },
  waveform: {
    id: 'waveform',
    label: 'Editor de Audio',
    shortLabel: 'Audio',
    shortcut: 'Alt+4',
    description: 'Edición precisa de forma de onda PCM multirresolución con monitorización.',
    defaultLayout: {
      leftWidthPx: 232,
      rightWidthPx: 280,
      bottomHeightPx: 150,
      leftCollapsed: false,
      rightCollapsed: false,
      bottomCollapsed: false,
      zones: {
        left: { panels: ['library', 'presets'], activePanel: 'library' },
        center: { panels: ['waveform'], activePanel: 'waveform' },
        right: { panels: ['monitor', 'inspector'], activePanel: 'monitor' },
        bottom: { panels: ['multitrack'], activePanel: 'multitrack' },
      },
    },
  },
  mixer: {
    id: 'mixer',
    label: 'Mezclador',
    shortLabel: 'Mezclador',
    shortcut: 'Alt+5',
    description: 'Consola de mezcla panorámica con canal Master y medición ITU-R BS.1770.',
    defaultLayout: {
      leftWidthPx: 248,
      rightWidthPx: 288,
      bottomHeightPx: 176,
      leftCollapsed: true,
      rightCollapsed: false,
      bottomCollapsed: false,
      zones: {
        left: { panels: ['library', 'presets'], activePanel: 'library' },
        center: { panels: ['mixer'], activePanel: 'mixer' },
        right: { panels: ['monitor', 'designer'], activePanel: 'monitor' },
        bottom: { panels: ['multitrack'], activePanel: 'multitrack' },
      },
    },
  },
  export: {
    id: 'export',
    label: 'Exportación',
    shortLabel: 'Exportar',
    shortcut: 'Alt+6',
    description: 'Pipeline offline multiformato, perfil Ren\'Py y verificación binaria.',
    defaultLayout: {
      leftWidthPx: 248,
      rightWidthPx: 280,
      bottomHeightPx: 164,
      leftCollapsed: false,
      rightCollapsed: false,
      bottomCollapsed: false,
      zones: {
        left: { panels: ['library', 'presets'], activePanel: 'library' },
        center: { panels: ['export'], activePanel: 'export' },
        right: { panels: ['monitor', 'inspector'], activePanel: 'monitor' },
        bottom: { panels: ['multitrack'], activePanel: 'multitrack' },
      },
    },
  },
};

export function cloneWorkspaceLayout(
  layout: WorkspaceDockLayout,
): WorkspaceDockLayout {
  return {
    leftWidthPx: layout.leftWidthPx,
    rightWidthPx: layout.rightWidthPx,
    bottomHeightPx: layout.bottomHeightPx,
    leftCollapsed: layout.leftCollapsed,
    rightCollapsed: layout.rightCollapsed,
    bottomCollapsed: layout.bottomCollapsed,
    zones: {
      left: {
        panels: [...layout.zones.left.panels],
        activePanel: layout.zones.left.activePanel,
      },
      center: {
        panels: [...layout.zones.center.panels],
        activePanel: layout.zones.center.activePanel,
      },
      right: {
        panels: [...layout.zones.right.panels],
        activePanel: layout.zones.right.activePanel,
      },
      bottom: {
        panels: [...layout.zones.bottom.panels],
        activePanel: layout.zones.bottom.activePanel,
      },
    },
  };
}

export function createDefaultPersistState(): DockLayoutPersistState {
  const workspaces = {} as Record<WorkspaceId, WorkspaceDockLayout>;
  for (const id of ALL_WORKSPACE_IDS) {
    workspaces[id] = cloneWorkspaceLayout(WORKSPACE_DEFINITIONS[id].defaultLayout);
  }
  return {
    version: 1,
    activeWorkspace: 'script',
    workspaces,
  };
}

export function clampDockSize(
  zone: 'left' | 'right' | 'bottom',
  value: number,
): number {
  const c = DOCK_SIZE_CONSTRAINTS[zone];
  if (!Number.isFinite(value)) return c.defaultPx;
  return Math.round(Math.max(c.min, Math.min(c.max, value)));
}

export function findPanelZone(
  layout: WorkspaceDockLayout,
  panelId: PanelId,
): DockZoneId | null {
  for (const zoneId of ALL_DOCK_ZONES) {
    if (layout.zones[zoneId].panels.includes(panelId)) {
      return zoneId;
    }
  }
  return null;
}

export function setActivePanelInZone(
  layout: WorkspaceDockLayout,
  zoneId: DockZoneId,
  panelId: PanelId,
): WorkspaceDockLayout {
  const next = cloneWorkspaceLayout(layout);
  if (!next.zones[zoneId].panels.includes(panelId)) {
    next.zones[zoneId].panels.push(panelId);
  }
  next.zones[zoneId].activePanel = panelId;
  if (zoneId === 'left') next.leftCollapsed = false;
  if (zoneId === 'right') next.rightCollapsed = false;
  if (zoneId === 'bottom') next.bottomCollapsed = false;
  return next;
}

export function toggleZoneCollapsed(
  layout: WorkspaceDockLayout,
  zoneId: 'left' | 'right' | 'bottom',
  force?: boolean,
): WorkspaceDockLayout {
  const next = cloneWorkspaceLayout(layout);
  if (zoneId === 'left') {
    next.leftCollapsed = force !== undefined ? force : !next.leftCollapsed;
  } else if (zoneId === 'right') {
    next.rightCollapsed = force !== undefined ? force : !next.rightCollapsed;
  } else {
    next.bottomCollapsed = force !== undefined ? force : !next.bottomCollapsed;
  }
  return next;
}

export function movePanelToZone(
  layout: WorkspaceDockLayout,
  panelId: PanelId,
  targetZone: DockZoneId,
  insertIndex?: number,
): WorkspaceDockLayout {
  const next = cloneWorkspaceLayout(layout);
  const sourceZone = findPanelZone(next, panelId);

  if (sourceZone === targetZone) {
    const list = next.zones[targetZone].panels;
    const fromIdx = list.indexOf(panelId);
    if (fromIdx < 0) return next;
    if (typeof insertIndex === 'number') {
      list.splice(fromIdx, 1);
      const bounded = Math.max(0, Math.min(list.length, insertIndex));
      list.splice(bounded, 0, panelId);
    }
    next.zones[targetZone].activePanel = panelId;
    return next;
  }

  // Prevent emptying the center dock completely
  if (sourceZone === 'center' && next.zones.center.panels.length <= 1) {
    return layout;
  }

  if (sourceZone) {
    const srcList = next.zones[sourceZone].panels.filter((p) => p !== panelId);
    next.zones[sourceZone].panels = srcList;
    if (next.zones[sourceZone].activePanel === panelId) {
      next.zones[sourceZone].activePanel = srcList[0] ?? null;
    }
  }

  const dstList = next.zones[targetZone].panels.filter((p) => p !== panelId);
  if (typeof insertIndex === 'number') {
    const bounded = Math.max(0, Math.min(dstList.length, insertIndex));
    dstList.splice(bounded, 0, panelId);
  } else {
    dstList.push(panelId);
  }
  next.zones[targetZone].panels = dstList;
  next.zones[targetZone].activePanel = panelId;

  // Ensure target zone expands when user explicitly moves a panel there
  if (targetZone === 'left') next.leftCollapsed = false;
  if (targetZone === 'right') next.rightCollapsed = false;
  if (targetZone === 'bottom') next.bottomCollapsed = false;

  return next;
}

export function reorderPanelInZone(
  layout: WorkspaceDockLayout,
  zoneId: DockZoneId,
  fromPanelId: PanelId,
  toPanelId: PanelId,
): WorkspaceDockLayout {
  if (fromPanelId === toPanelId) return layout;
  const src = findPanelZone(layout, fromPanelId);
  if (src !== zoneId) {
    const targetIdx = layout.zones[zoneId].panels.indexOf(toPanelId);
    return movePanelToZone(
      layout,
      fromPanelId,
      zoneId,
      targetIdx >= 0 ? targetIdx : undefined,
    );
  }
  const next = cloneWorkspaceLayout(layout);
  const list = next.zones[zoneId].panels;
  const fromIdx = list.indexOf(fromPanelId);
  const toIdx = list.indexOf(toPanelId);
  if (fromIdx < 0 || toIdx < 0) return layout;
  const [moved] = list.splice(fromIdx, 1);
  list.splice(toIdx, 0, moved);
  next.zones[zoneId].activePanel = moved;
  return next;
}

export function openOrFocusPanel(
  layout: WorkspaceDockLayout,
  panelId: PanelId,
  fallbackZone: DockZoneId = 'center',
): WorkspaceDockLayout {
  const existing = findPanelZone(layout, panelId);
  if (existing) {
    return setActivePanelInZone(layout, existing, panelId);
  }
  return movePanelToZone(layout, panelId, fallbackZone);
}

export function resetWorkspaceLayout(
  workspaceId: WorkspaceId,
): WorkspaceDockLayout {
  return cloneWorkspaceLayout(WORKSPACE_DEFINITIONS[workspaceId].defaultLayout);
}

export function ensureValidWorkspaceLayout(
  raw: unknown,
  fallbackId: WorkspaceId,
): WorkspaceDockLayout {
  const def = WORKSPACE_DEFINITIONS[fallbackId].defaultLayout;
  if (!raw || typeof raw !== 'object') return cloneWorkspaceLayout(def);

  const obj = raw as Record<string, unknown>;
  const rawZones = (obj.zones && typeof obj.zones === 'object'
    ? obj.zones
    : {}) as Record<string, unknown>;

  const seen = new Set<PanelId>();
  const zones = {} as Record<DockZoneId, DockZoneState>;
  const validPanelSet = new Set<string>(ALL_PANEL_IDS);

  for (const zId of ALL_DOCK_ZONES) {
    const rz = (rawZones[zId] && typeof rawZones[zId] === 'object'
      ? rawZones[zId]
      : null) as Record<string, unknown> | null;
    const rawPanels = Array.isArray(rz?.panels) ? rz!.panels : def.zones[zId].panels;
    const cleanPanels: PanelId[] = [];
    for (const p of rawPanels) {
      if (typeof p === 'string' && validPanelSet.has(p) && !seen.has(p as PanelId)) {
        seen.add(p as PanelId);
        cleanPanels.push(p as PanelId);
      }
    }
    const rawActive = rz?.activePanel;
    const activePanel =
      typeof rawActive === 'string' && cleanPanels.includes(rawActive as PanelId)
        ? (rawActive as PanelId)
        : cleanPanels[0] ?? null;
    zones[zId] = { panels: cleanPanels, activePanel };
  }

  // Guarantee center zone always has at least one panel
  if (zones.center.panels.length === 0) {
    const fallbackPanel = def.zones.center.panels[0];
    zones.center.panels = [fallbackPanel];
    zones.center.activePanel = fallbackPanel;
  }

  return {
    leftWidthPx: clampDockSize('left', Number(obj.leftWidthPx ?? def.leftWidthPx)),
    rightWidthPx: clampDockSize('right', Number(obj.rightWidthPx ?? def.rightWidthPx)),
    bottomHeightPx: clampDockSize(
      'bottom',
      Number(obj.bottomHeightPx ?? def.bottomHeightPx),
    ),
    leftCollapsed:
      typeof obj.leftCollapsed === 'boolean' ? obj.leftCollapsed : def.leftCollapsed,
    rightCollapsed:
      typeof obj.rightCollapsed === 'boolean'
        ? obj.rightCollapsed
        : def.rightCollapsed,
    bottomCollapsed:
      typeof obj.bottomCollapsed === 'boolean'
        ? obj.bottomCollapsed
        : def.bottomCollapsed,
    zones,
  };
}
