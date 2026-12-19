import { useEffect, useState } from 'react';

export const SHORTCUTS_STORAGE_KEY = 'voiceforge_shortcuts_v1';

export type ShortcutCategoryId =
  | 'general'
  | 'workspaces'
  | 'transport'
  | 'script'
  | 'waveform'
  | 'multitrack'
  | 'view';

export const SHORTCUT_CATEGORY_LABELS: Record<ShortcutCategoryId, string> = {
  general: 'General',
  workspaces: 'Espacios de trabajo',
  transport: 'Transporte y Audio',
  script: 'Guion',
  waveform: 'Editor de Onda',
  multitrack: 'Multipista y Mezclador',
  view: 'Vista y Paneles',
};

export interface ShortcutDefinition {
  id: string;
  label: string;
  description: string;
  category: ShortcutCategoryId;
  defaultCombo: string; // Empty string '' means unbound by default
  allowInInput?: boolean;
}

export interface ShortcutBindingState {
  combo: string;
  enabled: boolean;
}

export interface ShortcutConflict {
  commandId: string;
  label: string;
  category: ShortcutCategoryId;
  combo: string;
}

export interface ShortcutSnapshot {
  bindings: Record<string, ShortcutBindingState>;
  modifiedCount: number;
  version: number;
}

/**
 * Authoritative registry of ALL configurable studio keyboard shortcuts.
 * Uses platform-agnostic `Mod` (maps to Ctrl on Windows/Linux and Cmd on macOS).
 */
export const DEFAULT_SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  // General
  {
    id: 'general.command_palette',
    label: 'Paleta de comandos',
    description: 'Abre la búsqueda instantánea de acciones y preajustes.',
    category: 'general',
    defaultCombo: 'Mod+K',
    allowInInput: true,
  },
  {
    id: 'general.save_project',
    label: 'Guardar proyecto',
    description: 'Guarda el proyecto actual y sus audios localmente.',
    category: 'general',
    defaultCombo: 'Mod+S',
    allowInInput: true,
  },
  {
    id: 'general.undo',
    label: 'Deshacer',
    description: 'Revierte la última acción realizada.',
    category: 'general',
    defaultCombo: 'Mod+Z',
  },
  {
    id: 'general.redo',
    label: 'Rehacer',
    description: 'Vuelve a aplicar la última acción deshecha.',
    category: 'general',
    defaultCombo: 'Mod+Shift+Z',
    allowInInput: true,
  },
  {
    id: 'general.redo_alt',
    label: 'Rehacer (alternativo)',
    description: 'Atajo alternativo para rehacer cambios.',
    category: 'general',
    defaultCombo: 'Mod+Y',
  },
  {
    id: 'general.open_preferences',
    label: 'Abrir Preferencias',
    description: 'Abre Preferencias, motores de voz, atajos y diagnóstico.',
    category: 'general',
    defaultCombo: 'Mod+,',
    allowInInput: true,
  },
  {
    id: 'general.open_history',
    label: 'Historial de cambios',
    description: 'Muestra u oculta el historial de hasta 100 acciones.',
    category: 'general',
    defaultCombo: 'Mod+Shift+H',
  },
  {
    id: 'general.open_menu',
    label: 'Menú del estudio / Cerrar',
    description: 'Cierra la ventana activa o abre el menú del estudio.',
    category: 'general',
    defaultCombo: 'Escape',
    allowInInput: true,
  },

  // Espacios de trabajo
  {
    id: 'workspace.script',
    label: 'Espacio: Generar voz',
    description: 'Cambia al espacio principal Generar voz.',
    category: 'workspaces',
    defaultCombo: 'Alt+1',
  },
  {
    id: 'workspace.designer',
    label: 'Espacio: Diseñar voz',
    description: 'Abre el espacio de efectos de voz.',
    category: 'workspaces',
    defaultCombo: 'Alt+2',
  },
  {
    id: 'workspace.waveform',
    label: 'Espacio: Editar audio',
    description: 'Cambia al espacio Editar audio (un audio, multipista y mezclador).',
    category: 'workspaces',
    defaultCombo: 'Alt+3',
  },
  {
    id: 'workspace.library',
    label: 'Espacio: Biblioteca',
    description: 'Cambia al espacio Biblioteca (Voces, Preajustes y Proyectos).',
    category: 'workspaces',
    defaultCombo: 'Alt+4',
  },
  {
    id: 'workspace.mixer',
    label: 'Editar audio: Mezclador',
    description: 'Abre el Mezclador dentro de Editar audio.',
    category: 'workspaces',
    defaultCombo: 'Alt+5',
  },
  {
    id: 'workspace.export',
    label: 'Abrir Exportación avanzada',
    description: 'Abre las opciones completas de exportación en varios formatos.',
    category: 'workspaces',
    defaultCombo: 'Alt+6',
  },

  // Transporte y Audio
  {
    id: 'transport.play_pause',
    label: 'Reproducir / Pausar',
    description: 'Inicia o pausa la reproducción de audio.',
    category: 'transport',
    defaultCombo: 'Space',
  },
  {
    id: 'transport.stop',
    label: 'Detener reproducción',
    description: 'Detiene y devuelve el cursor al inicio.',
    category: 'transport',
    defaultCombo: 'Shift+Space',
  },
  {
    id: 'transport.toggle_loop',
    label: 'Repetir audio (bucle)',
    description: 'Activa o desactiva la repetición automática en bucle.',
    category: 'transport',
    defaultCombo: 'L',
  },
  {
    id: 'transport.toggle_bypass',
    label: 'Desactivar efectos',
    description: 'Alterna entre la voz con efectos y la voz original sin procesar.',
    category: 'transport',
    defaultCombo: 'Alt+D',
  },
  {
    id: 'transport.slot_a',
    label: 'Comparar versión A',
    description: 'Activa los efectos guardados en la versión A.',
    category: 'transport',
    defaultCombo: 'Alt+A',
  },
  {
    id: 'transport.slot_b',
    label: 'Comparar versión B',
    description: 'Activa los efectos guardados en la versión B.',
    category: 'transport',
    defaultCombo: 'Alt+B',
  },
  {
    id: 'transport.toggle_mute',
    label: 'Silenciar / Activar volumen',
    description: 'Alterna el silencio de la salida general de audio.',
    category: 'transport',
    defaultCombo: 'Alt+M',
  },

  // Guion
  {
    id: 'script.generate_active',
    label: 'Generar bloque activo',
    description: 'Sintetiza o preescucha el bloque de guion activo.',
    category: 'script',
    defaultCombo: 'Mod+Enter',
    allowInInput: true,
  },
  {
    id: 'script.find_replace',
    label: 'Buscar y reemplazar',
    description: 'Abre la barra de búsqueda y reemplazo en el guion.',
    category: 'script',
    defaultCombo: 'Mod+F',
    allowInInput: true,
  },
  {
    id: 'script.new_block',
    label: 'Nuevo bloque de guion',
    description: 'Añade un nuevo bloque al final del guion.',
    category: 'script',
    defaultCombo: 'Alt+N',
  },

  // Editor de Onda
  {
    id: 'waveform.split',
    label: 'Dividir en cursor',
    description: 'Divide la región de onda o clip activo en el cursor.',
    category: 'waveform',
    defaultCombo: 'S',
  },
  {
    id: 'waveform.trim',
    label: 'Recortar a selección',
    description: 'Recorta la forma de onda al rango seleccionado.',
    category: 'waveform',
    defaultCombo: 'T',
  },
  {
    id: 'waveform.add_marker',
    label: 'Añadir marcador',
    description: 'Inserta un marcador en la posición actual del cursor.',
    category: 'waveform',
    defaultCombo: 'M',
  },
  {
    id: 'waveform.delete_selection',
    label: 'Eliminar selección',
    description: 'Elimina de forma no destructiva la selección o clip.',
    category: 'waveform',
    defaultCombo: 'Delete',
  },
  {
    id: 'waveform.fit_view',
    label: 'Ajustar onda completa',
    description: 'Restablece el zoom horizontal para ver todo el audio.',
    category: 'waveform',
    defaultCombo: 'F',
  },
  {
    id: 'waveform.zoom_selection',
    label: 'Zoom a selección',
    description: 'Acerca el visor exactamente al rango seleccionado.',
    category: 'waveform',
    defaultCombo: 'Z',
  },
  {
    id: 'waveform.zoom_in',
    label: 'Acercar zoom horizontal',
    description: 'Aumenta el zoom horizontal en onda o multipista.',
    category: 'waveform',
    defaultCombo: '=',
  },
  {
    id: 'waveform.zoom_out',
    label: 'Alejar zoom horizontal',
    description: 'Reduce el zoom horizontal en onda o multipista.',
    category: 'waveform',
    defaultCombo: '-',
  },
  {
    id: 'waveform.zoom_v_in',
    label: 'Aumentar zoom vertical',
    description: 'Amplía la escala vertical de amplitud de la onda.',
    category: 'waveform',
    defaultCombo: 'Shift+=',
  },
  {
    id: 'waveform.zoom_v_out',
    label: 'Reducir zoom vertical',
    description: 'Reduce la escala vertical de amplitud de la onda.',
    category: 'waveform',
    defaultCombo: 'Shift+-',
  },

  // Multipista y Mezclador
  {
    id: 'multitrack.duplicate_clip',
    label: 'Duplicar clip seleccionado',
    description: 'Crea una copia inmediata del clip seleccionado.',
    category: 'multitrack',
    defaultCombo: 'D',
  },
  {
    id: 'multitrack.toggle_snap',
    label: 'Alternar ajuste magnético',
    description: 'Activa o desactiva el imán a rejilla y bordes.',
    category: 'multitrack',
    defaultCombo: 'N',
  },
  {
    id: 'multitrack.fit_zoom',
    label: 'Ajustar línea multipista',
    description: 'Ajusta el zoom para visualizar todos los clips.',
    category: 'multitrack',
    defaultCombo: 'Alt+F',
  },

  // Vista y Paneles
  {
    id: 'view.toggle_left',
    label: 'Plegar / Expandir panel izquierdo',
    description: 'Alterna la visibilidad del panel lateral izquierdo.',
    category: 'view',
    defaultCombo: 'Alt+[',
  },
  {
    id: 'view.toggle_right',
    label: 'Plegar / Expandir panel derecho',
    description: 'Alterna la visibilidad del panel lateral derecho.',
    category: 'view',
    defaultCombo: 'Alt+]',
  },
  {
    id: 'view.toggle_bottom',
    label: 'Plegar / Expandir panel inferior',
    description: 'Alterna la visibilidad del panel inferior.',
    category: 'view',
    defaultCombo: 'Alt+\\',
  },
];

const DEFINITION_MAP: Record<string, ShortcutDefinition> = {};
for (const def of DEFAULT_SHORTCUT_DEFINITIONS) {
  DEFINITION_MAP[def.id] = def;
}

export function getShortcutDefinition(id: string): ShortcutDefinition | undefined {
  return DEFINITION_MAP[id];
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

/**
 * Checks whether an event target is an editable text input control.
 */
export function isTextEditingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(el.closest?.('input, textarea, select, [contenteditable="true"]'));
}

/**
 * Canonicalize a key name for consistent combo comparison across browsers & layouts.
 */
function normalizeKeyName(rawKey: string, code?: string): string {
  if (!rawKey) return '';
  if (rawKey === ' ' || code === 'Space' || rawKey === 'Spacebar') return 'Space';
  if (rawKey === 'Esc') return 'Escape';
  if (rawKey === 'Del') return 'Delete';
  if (rawKey === '+') return '=';
  if (rawKey === '_') return '-';
  if (rawKey === 'Control' || rawKey === 'Shift' || rawKey === 'Alt' || rawKey === 'Meta') {
    return '';
  }
  if (rawKey.length === 1) {
    return rawKey.toUpperCase();
  }
  return rawKey;
}

/**
 * Converts a `KeyboardEvent` into a canonical combo string like `Mod+Shift+Z` or `Space`.
 * Returns `''` if only modifier keys are pressed.
 */
export function eventToComboString(e: KeyboardEvent): string {
  const key = normalizeKeyName(e.key, e.code);
  if (!key) return '';

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/**
 * Normalizes a persisted/user combo string.
 */
export function normalizeComboString(combo: string): string {
  const trimmed = combo.trim();
  if (!trimmed) return '';
  const tokens = trimmed.split('+').map((t) => t.trim()).filter(Boolean);
  let hasMod = false;
  let hasAlt = false;
  let hasShift = false;
  let key = '';

  for (const raw of tokens) {
    const lower = raw.toLowerCase();
    if (lower === 'mod' || lower === 'ctrl' || lower === 'cmd' || lower === 'meta' || lower === 'control') {
      hasMod = true;
    } else if (lower === 'alt' || lower === 'option') {
      hasAlt = true;
    } else if (lower === 'shift' || lower === 'mayus' || lower === 'mayús') {
      hasShift = true;
    } else {
      key = normalizeKeyName(raw, raw === 'Space' ? 'Space' : undefined);
    }
  }
  if (!key) return '';
  const out: string[] = [];
  if (hasMod) out.push('Mod');
  if (hasAlt) out.push('Alt');
  if (hasShift) out.push('Shift');
  out.push(key);
  return out.join('+');
}

/**
 * Renders a combo string as an idiomatic Spanish keyboard badge label.
 */
export function formatShortcutLabel(combo: string): string {
  const normalized = normalizeComboString(combo);
  if (!normalized) return 'Sin asignar';
  const mac = isMacPlatform();
  return normalized
    .split('+')
    .map((part) => {
      switch (part) {
        case 'Mod':
          return mac ? '⌘' : 'Ctrl';
        case 'Alt':
          return mac ? '⌥' : 'Alt';
        case 'Shift':
          return 'Shift';
        case 'Space':
          return 'Espacio';
        case 'Delete':
          return 'Supr';
        case 'Backspace':
          return 'Retroceso';
        case 'Escape':
          return 'Esc';
        case 'Enter':
          return 'Intro';
        case 'ArrowLeft':
          return '←';
        case 'ArrowRight':
          return '→';
        case 'ArrowUp':
          return '↑';
        case 'ArrowDown':
          return '↓';
        case '=':
          return '+';
        default:
          return part;
      }
    })
    .join('+');
}

function buildDefaultBindings(): Record<string, ShortcutBindingState> {
  const out: Record<string, ShortcutBindingState> = {};
  for (const def of DEFAULT_SHORTCUT_DEFINITIONS) {
    out[def.id] = {
      combo: normalizeComboString(def.defaultCombo),
      enabled: true,
    };
  }
  return out;
}

class ShortcutRegistry {
  private bindings: Record<string, ShortcutBindingState>;
  private listeners = new Set<() => void>();
  private version = 1;

  constructor() {
    this.bindings = buildDefaultBindings();
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return;
    }
    try {
      const raw = localStorage.getItem(SHORTCUTS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        version?: number;
        overrides?: Record<string, Partial<ShortcutBindingState>>;
      };
      if (!parsed || typeof parsed !== 'object' || !parsed.overrides) return;
      for (const [id, ov] of Object.entries(parsed.overrides)) {
        if (!DEFINITION_MAP[id] || !ov || typeof ov !== 'object') continue;
        this.bindings[id] = {
          combo:
            typeof ov.combo === 'string'
              ? normalizeComboString(ov.combo)
              : this.bindings[id].combo,
          enabled:
            typeof ov.enabled === 'boolean'
              ? ov.enabled
              : this.bindings[id].enabled,
        };
      }
    } catch {
      // Ignore malformed JSON cleanly
    }
  }

  private persistToStorage(): void {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return;
    }
    try {
      const overrides: Record<string, ShortcutBindingState> = {};
      for (const def of DEFAULT_SHORTCUT_DEFINITIONS) {
        const cur = this.bindings[def.id];
        if (!cur) continue;
        const defCombo = normalizeComboString(def.defaultCombo);
        if (cur.combo !== defCombo || !cur.enabled) {
          overrides[def.id] = { combo: cur.combo, enabled: cur.enabled };
        }
      }
      localStorage.setItem(
        SHORTCUTS_STORAGE_KEY,
        JSON.stringify({ version: 1, overrides }),
      );
    } catch {
      // Ignore quota / privacy errors
    }
  }

  private emit(): void {
    this.version += 1;
    this.persistToStorage();
    for (const listener of this.listeners) {
      listener();
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getModifiedCount(): number {
    let count = 0;
    for (const def of DEFAULT_SHORTCUT_DEFINITIONS) {
      const cur = this.bindings[def.id];
      if (!cur) continue;
      if (cur.combo !== normalizeComboString(def.defaultCombo) || !cur.enabled) {
        count += 1;
      }
    }
    return count;
  }

  public getSnapshot(): ShortcutSnapshot {
    const copy: Record<string, ShortcutBindingState> = {};
    for (const [id, st] of Object.entries(this.bindings)) {
      copy[id] = { ...st };
    }
    return {
      bindings: copy,
      modifiedCount: this.getModifiedCount(),
      version: this.version,
    };
  }

  public getBinding(commandId: string): ShortcutBindingState {
    return (
      this.bindings[commandId] ?? {
        combo: normalizeComboString(DEFINITION_MAP[commandId]?.defaultCombo ?? ''),
        enabled: true,
      }
    );
  }

  public getCombo(commandId: string): string {
    const b = this.getBinding(commandId);
    return b.enabled ? b.combo : '';
  }

  public getDisplayLabel(commandId: string): string {
    const b = this.getBinding(commandId);
    if (!b.enabled || !b.combo) return '';
    return formatShortcutLabel(b.combo);
  }

  public matches(e: KeyboardEvent, commandId: string): boolean {
    const def = DEFINITION_MAP[commandId];
    const binding = this.bindings[commandId];
    if (!def || !binding || !binding.enabled || !binding.combo) return false;
    const eventCombo = eventToComboString(e);
    if (!eventCombo) return false;
    return eventCombo === binding.combo;
  }

  public findConflicts(commandId: string, combo: string): ShortcutConflict[] {
    const clean = normalizeComboString(combo);
    if (!clean) return [];
    const conflicts: ShortcutConflict[] = [];
    for (const def of DEFAULT_SHORTCUT_DEFINITIONS) {
      if (def.id === commandId) continue;
      const cur = this.bindings[def.id];
      if (cur?.enabled && cur.combo === clean) {
        conflicts.push({
          commandId: def.id,
          label: def.label,
          category: def.category,
          combo: clean,
        });
      }
    }
    return conflicts;
  }

  public setBinding(
    commandId: string,
    combo: string,
    options?: { replaceConflicts?: boolean },
  ): ShortcutConflict[] {
    if (!DEFINITION_MAP[commandId]) return [];
    const clean = normalizeComboString(combo);
    const conflicts = this.findConflicts(commandId, clean);
    if (options?.replaceConflicts && conflicts.length > 0) {
      for (const c of conflicts) {
        this.bindings[c.commandId] = {
          ...this.bindings[c.commandId],
          combo: '',
        };
      }
    }
    this.bindings[commandId] = {
      combo: clean,
      enabled: clean ? true : this.bindings[commandId]?.enabled ?? true,
    };
    this.emit();
    return options?.replaceConflicts ? [] : conflicts;
  }

  public setEnabled(commandId: string, enabled: boolean): void {
    if (!DEFINITION_MAP[commandId]) return;
    this.bindings[commandId] = {
      combo: this.bindings[commandId]?.combo ?? normalizeComboString(DEFINITION_MAP[commandId].defaultCombo),
      enabled,
    };
    this.emit();
  }

  public resetOne(commandId: string): void {
    const def = DEFINITION_MAP[commandId];
    if (!def) return;
    this.bindings[commandId] = {
      combo: normalizeComboString(def.defaultCombo),
      enabled: true,
    };
    this.emit();
  }

  public resetAll(): void {
    this.bindings = buildDefaultBindings();
    this.emit();
  }
}

export const shortcutRegistry = new ShortcutRegistry();

export function useShortcutsSnapshot(): ShortcutSnapshot {
  const [snap, setSnap] = useState<ShortcutSnapshot>(() =>
    shortcutRegistry.getSnapshot(),
  );
  useEffect(() => shortcutRegistry.subscribe(() => setSnap(shortcutRegistry.getSnapshot())), []);
  return snap;
}
