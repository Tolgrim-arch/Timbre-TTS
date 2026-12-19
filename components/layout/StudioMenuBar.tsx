import { Pause, Play, Settings, Shield, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { THEME } from '../../constants';
import {
  StudioContextMenu,
  StudioContextMenuItem,
  StudioTooltip,
  IconFolder,
  IconSave,
  IconUndo,
  IconRedo,
  IconReset,
} from '../ui';
import {
  ALL_PANEL_IDS,
  ALL_WORKSPACE_IDS,
  PANEL_META,
  PanelId,
  WORKSPACE_DEFINITIONS,
  WorkspaceDockLayout,
  WorkspaceId,
  findPanelZone,
} from './dockLayoutTypes';
import { shortcutRegistry, useShortcutsSnapshot } from '../../shortcuts/shortcutRegistry';
import { getPanelIcon } from './DockZone';

export type TopMenuKey =
  | 'archivo'
  | 'editar'
  | 'voz'
  | 'audio'
  | 'vista'
  | 'ventana'
  | 'ayuda';

export interface StudioMenuBarProps {
  activeWorkspace: WorkspaceId;
  currentLayout: WorkspaceDockLayout;
  projectName: string;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  isPlaying: boolean;
  loopEnabled: boolean;
  dspBypass: boolean;
  providerBadgeLabel: string;
  providerBadgeTone: 'ok' | 'warn' | 'err';
  emblemUrl?: string;
  emblemLoaded?: boolean;
  onSelectWorkspace: (ws: WorkspaceId) => void;
  onToggleDock: (zone: 'left' | 'right' | 'bottom') => void;
  onFocusPanel: (panelId: PanelId) => void;
  onResetCurrentWorkspace: () => void;
  onResetAllWorkspaces: () => void;
  // Archivo
  onNewProject: () => void;
  onOpenProjects: () => void;
  onSaveProject: () => void;
  onDuplicateProject: () => void;
  onImportAudio: () => void;
  onImportProject: () => void;
  onExportPortableProject: () => void;
  onGoToExport: () => void;
  onOpenPreferences: () => void;
  // Editar
  onUndo: () => void;
  onRedo: () => void;
  onFocusScriptSearch: () => void;
  onOpenHistory: () => void;
  // Voz
  onOpenVoiceComparator: () => void;
  onOpenPronunciation: () => void;
  // Audio
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onToggleGlobalBypass: () => void;
  onToggleAbSlot: () => void;
  onPruneMemory: () => void;
  // Ayuda
  onOpenShortcuts: () => void;
  onOpenCommandPalette: () => void;
  onOpenDiagnostics: () => void;
  onOpenAbout: () => void;
  onOpenMenu: () => void;
}

const MENU_LIST: { id: TopMenuKey; label: string }[] = [
  { id: 'archivo', label: 'Archivo' },
  { id: 'editar', label: 'Editar' },
  { id: 'voz', label: 'Voz' },
  { id: 'audio', label: 'Audio' },
  { id: 'vista', label: 'Vista' },
  { id: 'ventana', label: 'Ventana' },
  { id: 'ayuda', label: 'Ayuda' },
];

const EmblemMark = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="4" y="7" width="2" height="6" fill="#93B099" />
    <rect x="8" y="4" width="2" height="9" fill="#93B099" />
    <rect x="12" y="2" width="2" height="11" fill="#7E9A84" />
    <rect x="16" y="4" width="2" height="9" fill="#93B099" />
    <rect x="20" y="7" width="2" height="6" fill="#93B099" />
    <path d="M3 15h18l-2 4H5l-2-4Z" fill="#20242A" stroke="#7E9A84" strokeWidth="1.2" />
  </svg>
);

export const StudioMenuBar: React.FC<StudioMenuBarProps> = ({
  activeWorkspace,
  currentLayout,
  projectName,
  isDirty,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  isPlaying,
  loopEnabled,
  dspBypass,
  providerBadgeLabel,
  providerBadgeTone,
  emblemUrl,
  emblemLoaded,
  onSelectWorkspace,
  onToggleDock,
  onFocusPanel,
  onResetCurrentWorkspace,
  onResetAllWorkspaces,
  onNewProject,
  onOpenProjects,
  onSaveProject,
  onDuplicateProject,
  onImportAudio,
  onImportProject,
  onExportPortableProject,
  onGoToExport,
  onOpenPreferences,
  onUndo,
  onRedo,
  onFocusScriptSearch,
  onOpenHistory,
  onOpenVoiceComparator,
  onOpenPronunciation,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onToggleGlobalBypass,
  onToggleAbSlot,
  onPruneMemory,
  onOpenShortcuts,
  onOpenCommandPalette,
  onOpenDiagnostics,
  onOpenAbout,
  onOpenMenu,
}) => {
  const shortcutsSnap = useShortcutsSnapshot();
  void shortcutsSnap.version;
  const cmdPaletteKey =
    shortcutRegistry.getDisplayLabel('general.command_palette') || 'Ctrl+K';
  const saveKey = shortcutRegistry.getDisplayLabel('general.save_project');
  const undoKey = shortcutRegistry.getDisplayLabel('general.undo');
  const redoKey = shortcutRegistry.getDisplayLabel('general.redo');
  const playKey = shortcutRegistry.getDisplayLabel('transport.play_pause');
  const loopKey = shortcutRegistry.getDisplayLabel('transport.toggle_loop');
  const findKey = shortcutRegistry.getDisplayLabel('script.find_replace');
  const prefsKey = shortcutRegistry.getDisplayLabel('general.open_preferences');

  const [openMenu, setOpenMenu] = useState<{
    id: TopMenuKey;
    x: number;
    y: number;
  } | null>(null);
  const [emblemBroken, setEmblemBroken] = useState(false);

  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openMenu]);

  const buildMenuItems = (id: TopMenuKey): StudioContextMenuItem[] => {
    switch (id) {
      case 'archivo':
        return [
          { id: 'new', label: 'Nuevo proyecto', onSelect: onNewProject },
          { id: 'open', label: 'Abrir / Proyectos…', icon: <IconFolder size={12} />, onSelect: onOpenProjects },
          { id: 'save', label: 'Guardar', shortcut: saveKey, icon: <IconSave size={12} />, onSelect: onSaveProject },
          { id: 'dup', label: 'Duplicar proyecto', onSelect: onDuplicateProject },
          { id: 'sep1', separator: true },
          { id: 'imp_audio', label: 'Importar audio local…', onSelect: onImportAudio },
          { id: 'imp_proj', label: 'Importar proyecto portable…', onSelect: onImportProject },
          { id: 'exp_proj', label: 'Exportar proyecto portable…', onSelect: onExportPortableProject },
          { id: 'sep2', separator: true },
          { id: 'go_exp', label: 'Ir a Exportación…', onSelect: onGoToExport },
          { id: 'prefs', label: 'Preferencias…', shortcut: prefsKey, icon: <Settings size={12} />, onSelect: onOpenPreferences },
        ];
      case 'editar':
        return [
          {
            id: 'cmd',
            label: 'Paleta de comandos…',
            shortcut: cmdPaletteKey,
            onSelect: onOpenCommandPalette,
          },
          { id: 'sep0', separator: true },
          {
            id: 'undo',
            label: `Deshacer (${undoCount})`,
            shortcut: undoKey,
            icon: <IconUndo size={12} />,
            disabled: !canUndo,
            onSelect: onUndo,
          },
          {
            id: 'redo',
            label: `Rehacer (${redoCount})`,
            shortcut: redoKey,
            icon: <IconRedo size={12} />,
            disabled: !canRedo,
            onSelect: onRedo,
          },
          { id: 'sep1', separator: true },
          { id: 'find', label: 'Buscar y reemplazar en guion', shortcut: findKey, onSelect: onFocusScriptSearch },
          { id: 'history', label: 'Historial de comandos…', onSelect: onOpenHistory },
        ];
      case 'voz':
        return [
          { id: 'lib', label: 'Biblioteca de voces', onSelect: () => onSelectWorkspace('library') },
          { id: 'comp', label: 'Comparador multivoz', onSelect: onOpenVoiceComparator },
          { id: 'pron', label: 'Diccionario de pronunciación…', onSelect: onOpenPronunciation },
          { id: 'presets', label: 'Preajustes e identidades…', onSelect: () => onFocusPanel('presets') },
        ];
      case 'audio':
        return [
          {
            id: 'play',
            label: isPlaying ? 'Pausar' : 'Reproducir / Pausar',
            shortcut: playKey,
            icon: isPlaying ? <Pause size={12} /> : <Play size={12} />,
            onSelect: onTogglePlay,
          },
          { id: 'stop', label: 'Detener', onSelect: onStop },
          {
            id: 'loop',
            label: 'Repetir audio',
            shortcut: loopKey,
            checked: loopEnabled,
            onSelect: onToggleLoop,
          },
          { id: 'sep1', separator: true },
          {
            id: 'bypass',
            label: 'Desactivar efectos',
            checked: dspBypass,
            onSelect: onToggleGlobalBypass,
          },
          { id: 'ab', label: 'Comparar versiones (A / B)', shortcut: 'Alt+A/B', onSelect: onToggleAbSlot },
          { id: 'sep2', separator: true },
          { id: 'prune', label: 'Liberar memoria no usada', onSelect: onPruneMemory },
        ];
      case 'vista':
        return ALL_WORKSPACE_IDS.map((wsId) => ({
          id: `ws_${wsId}`,
          label: WORKSPACE_DEFINITIONS[wsId].label,
          shortcut: WORKSPACE_DEFINITIONS[wsId].shortcut,
          checked: activeWorkspace === wsId,
          onSelect: () => onSelectWorkspace(wsId),
        }));
      case 'ventana': {
        const panelItems: StudioContextMenuItem[] = ALL_PANEL_IDS.map((pId) => ({
          id: `panel_${pId}`,
          label: PANEL_META[pId].title,
          icon: getPanelIcon(pId, 12),
          checked: findPanelZone(currentLayout, pId) !== null,
          onSelect: () => onFocusPanel(pId),
        }));
        return [
          {
            id: 'dock_left',
            label: 'Panel izquierdo',
            checked: !currentLayout.leftCollapsed,
            onSelect: () => onToggleDock('left'),
          },
          {
            id: 'dock_right',
            label: 'Panel derecho',
            checked: !currentLayout.rightCollapsed,
            onSelect: () => onToggleDock('right'),
          },
          {
            id: 'dock_bottom',
            label: 'Panel inferior',
            checked: !currentLayout.bottomCollapsed,
            onSelect: () => onToggleDock('bottom'),
          },
          { id: 'sep1', separator: true },
          ...panelItems,
          { id: 'sep2', separator: true },
          {
            id: 'reset_ws',
            label: 'Restablecer distribución actual',
            icon: <IconReset size={12} />,
            onSelect: onResetCurrentWorkspace,
          },
          {
            id: 'reset_all',
            label: 'Restablecer todos los espacios',
            danger: true,
            onSelect: onResetAllWorkspaces,
          },
        ];
      }
      case 'ayuda':
        return [
          { id: 'shortcuts', label: 'Atajos de teclado', onSelect: onOpenShortcuts },
          { id: 'diag', label: 'Diagnóstico', icon: <Shield size={12} />, onSelect: onOpenDiagnostics },
          { id: 'sep1', separator: true },
          { id: 'about', label: 'Acerca de Timbre TTS', onSelect: onOpenAbout },
        ];
    }
  };

  return (
    <header
      className="w-full max-w-full overflow-x-hidden flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1 px-2 py-1 border-b shrink-0 z-30"
      style={{
        backgroundColor: THEME.bgChrome,
        borderColor: THEME.borderSubtle,
      }}
    >
      {/* Left group: Brand + compact desktop Menu Bar */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
        <div className="flex items-center gap-1.5 shrink-0 pr-1">
          <div
            className="w-5 h-5 border flex items-center justify-center overflow-hidden shrink-0"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderStrong,
              borderRadius: '2px',
            }}
          >
            {!emblemBroken && (emblemLoaded || emblemUrl) ? (
              <img
                src={emblemUrl}
                alt="Timbre TTS"
                onError={() => setEmblemBroken(true)}
                className="w-4 h-4 object-contain block"
              />
            ) : (
              <EmblemMark />
            )}
          </div>
          <span className="inline-flex items-baseline gap-1 leading-none whitespace-nowrap">
            <span
              className="text-[13px] font-bold tracking-tight"
              style={{ color: 'var(--vf-text-primary)' }}
            >
              timbre<span style={{ color: 'var(--vf-accent)' }}>.</span>
            </span>
            <span
              className="text-[10.5px] font-medium uppercase tracking-[0.1em] max-[400px]:hidden"
              style={{ color: 'var(--vf-text-secondary)' }}
            >
              TTS
            </span>
          </span>
        </div>

        <span
          className="hidden md:inline-block h-3.5 w-px"
          style={{ backgroundColor: THEME.borderSubtle }}
        />

        {/* Desktop Menu Bar (24px row height, flat matte) */}
        <nav
          aria-label="Barra de menús"
          className="hidden md:flex flex-wrap items-center gap-0.5 min-w-0"
        >
          {MENU_LIST.map((m) => {
            const isOpen = openMenu?.id === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={(e) => {
                  if (isOpen) {
                    setOpenMenu(null);
                  } else {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setOpenMenu({ id: m.id, x: rect.left, y: rect.bottom + 1 });
                  }
                }}
                onPointerEnter={(e) => {
                  if (openMenu && openMenu.id !== m.id) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setOpenMenu({ id: m.id, x: rect.left, y: rect.bottom + 1 });
                  }
                }}
                className="h-[24px] px-2 text-[11.5px] font-medium whitespace-nowrap transition-colors"
                style={{
                  borderRadius: '2px',
                  backgroundColor: isOpen ? THEME.bgSurface : 'transparent',
                  color: isOpen ? THEME.textPrimary : THEME.textSecondary,
                }}
              >
                {m.label}
              </button>
            );
          })}
        </nav>

        <span
          className="hidden lg:inline-block h-3.5 w-px mx-0.5"
          style={{ backgroundColor: THEME.borderSubtle }}
        />

        {/* Compact 6-Workspace Switcher (direct top chrome access) */}
        <nav
          aria-label="Espacios de trabajo"
          className="hidden lg:flex flex-wrap items-center gap-0.5 min-w-0 p-0.5 border"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            borderRadius: '3px',
          }}
        >
          {ALL_WORKSPACE_IDS.map((wsId) => {
            const def = WORKSPACE_DEFINITIONS[wsId];
            const active = activeWorkspace === wsId;
            return (
              <StudioTooltip
                key={wsId}
                content={def.description}
                shortcut={def.shortcut}
                side="bottom"
              >
                <button
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectWorkspace(wsId)}
                  className="h-[21px] px-2 text-[11px] font-medium whitespace-nowrap transition-colors"
                  style={{
                    borderRadius: '2px',
                    backgroundColor: active ? THEME.accentTint : 'transparent',
                    color: active ? THEME.accentLight : THEME.textSecondary,
                    border: active
                      ? `1px solid ${THEME.accentPrimary}`
                      : '1px solid transparent',
                  }}
                >
                  {def.label}
                </button>
              </StudioTooltip>
            );
          })}
        </nav>
      </div>

      {/* Right group: Command Palette, Project, Undo/Redo, Save, Engine State & Menu */}
      <div className="flex flex-wrap items-center gap-1 min-w-0 shrink-0">
        <StudioTooltip
          content="Abrir Paleta de comandos"
          shortcut={cmdPaletteKey}
          side="bottom"
        >
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Buscar comando"
            aria-keyshortcuts="Control+K Meta+K"
            className="h-[24px] px-1.5 sm:px-2 border text-[10.5px] flex items-center gap-1.5 shrink-0 hover:bg-[#20242A]"
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: THEME.borderSubtle,
              borderRadius: '2px',
              color: THEME.textSecondary,
            }}
          >
            <span className="max-[480px]:hidden truncate max-w-[104px]">
              Buscar comando…
            </span>
            <kbd
              className="font-mono text-[9.5px] px-1 border"
              style={{
                backgroundColor: THEME.bgPanel,
                borderColor: THEME.borderSubtle,
                borderRadius: '2px',
                color: THEME.accentLight,
              }}
            >
              {cmdPaletteKey}
            </kbd>
          </button>
        </StudioTooltip>

        <StudioTooltip
          content={`Proyecto activo: ${projectName}${isDirty ? ' (Sin guardar)' : ' (Guardado)'}`}
          side="bottom"
        >
          <button
            type="button"
            onClick={onOpenProjects}
            className="h-[24px] px-1.5 border text-[10.5px] font-medium flex items-center gap-1.5 max-w-[116px] sm:max-w-[160px] hover:bg-[#20242A]"
            style={{
              backgroundColor: THEME.bgDeep,
              borderColor: isDirty ? THEME.warningAmber : THEME.borderSubtle,
              borderRadius: '2px',
              color: THEME.textPrimary,
            }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: isDirty
                  ? THEME.warningAmber
                  : THEME.accentPrimary,
              }}
            />
            <span className="truncate">{projectName}</span>
            {isDirty && (
              <span
                className="max-[1080px]:hidden text-[9.5px] font-mono shrink-0"
                style={{ color: THEME.warningAmber }}
              >
                Sin guardar
              </span>
            )}
          </button>
        </StudioTooltip>

        <div
          className="flex items-center h-[24px] border overflow-hidden shrink-0"
          style={{
            backgroundColor: THEME.bgDeep,
            borderColor: THEME.borderSubtle,
            borderRadius: '2px',
          }}
        >
          <StudioTooltip content="Deshacer" shortcut={undoKey}>
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              aria-label="Deshacer"
              className="h-full px-1.5 flex items-center justify-center disabled:opacity-30 hover:bg-[#20242A]"
              style={{ color: THEME.textSecondary }}
            >
              <IconUndo size={12} />
            </button>
          </StudioTooltip>
          <StudioTooltip content="Rehacer" shortcut={redoKey}>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              aria-label="Rehacer"
              className="h-full px-1.5 border-l flex items-center justify-center disabled:opacity-30 hover:bg-[#20242A]"
              style={{
                borderColor: THEME.borderSubtle,
                color: THEME.textSecondary,
              }}
            >
              <IconRedo size={12} />
            </button>
          </StudioTooltip>
        </div>

        <StudioTooltip content="Guardar proyecto en IndexedDB" shortcut={saveKey}>
          <button
            type="button"
            onClick={onSaveProject}
            className="h-[24px] px-2 border text-[10.5px] font-semibold whitespace-nowrap flex items-center gap-1 shrink-0"
            style={{
              backgroundColor: isDirty ? THEME.accentPrimary : THEME.bgPanel,
              borderColor: isDirty ? THEME.accentPrimary : THEME.borderSubtle,
              borderRadius: '2px',
              color: isDirty ? THEME.bgDeep : THEME.accentLight,
            }}
          >
            <IconSave size={11} />
            <span>{isDirty ? 'Guardar' : 'Guardado'}</span>
          </button>
        </StudioTooltip>

        <button
          type="button"
          onClick={onOpenPreferences}
          className="max-[400px]:hidden h-[24px] px-1.5 border text-[10px] font-mono whitespace-nowrap flex items-center gap-1 shrink-0 hover:bg-[#20242A]"
          style={{
            backgroundColor:
              providerBadgeTone === 'err'
                ? 'rgba(196, 102, 102, 0.14)'
                : providerBadgeTone === 'warn'
                  ? 'rgba(201, 162, 91, 0.12)'
                  : THEME.accentTint,
            borderColor:
              providerBadgeTone === 'err'
                ? THEME.dangerRed
                : providerBadgeTone === 'warn'
                  ? 'rgba(201, 162, 91, 0.5)'
                  : THEME.accentPrimary,
            borderRadius: '2px',
            color:
              providerBadgeTone === 'err'
                ? THEME.dangerRed
                : providerBadgeTone === 'warn'
                  ? THEME.warningAmber
                  : THEME.accentLight,
          }}
        >
          <span>{providerBadgeLabel}</span>
        </button>

        <StudioTooltip content="Menú del estudio" shortcut="Esc">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Abrir Menú del Estudio"
            className="h-[24px] px-2 border text-[10.5px] font-semibold whitespace-nowrap shrink-0 hover:bg-[#20242A]"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.borderSubtle,
              borderRadius: '2px',
              color: THEME.textPrimary,
            }}
          >
            Menú
          </button>
        </StudioTooltip>
      </div>

      {/* Portal Dropdown Menu */}
      {openMenu && (
        <StudioContextMenu
          open
          x={openMenu.x}
          y={openMenu.y}
          items={buildMenuItems(openMenu.id)}
          ariaLabel={`Menú ${openMenu.id}`}
          onClose={() => setOpenMenu(null)}
        />
      )}

      {/* Subtle close helper for accessibility */}
      {openMenu && (
        <button
          type="button"
          className="sr-only"
          onClick={() => setOpenMenu(null)}
          aria-label="Cerrar menú"
        >
          <X size={10} />
        </button>
      )}
    </header>
  );
};
