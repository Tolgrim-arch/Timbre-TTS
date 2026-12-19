import React, { useState } from 'react';
import { THEME } from '../../constants';
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconDesigner,
  IconDockBottom,
  IconDockLeft,
  IconDockRight,
  IconExport,
  IconInspector,
  IconLibrary,
  IconMixer,
  IconMonitor,
  IconMoreDots,
  IconMultitrack,
  IconPresets,
  IconReset,
  IconScript,
  IconWaveform,
  StudioContextMenu,
  StudioContextMenuItem,
  StudioTooltip,
} from '../ui';
import {
  DockZoneId,
  PANEL_META,
  PanelId,
} from './dockLayoutTypes';

const DOCK_DRAG_MIME = 'application/x-voiceforge-panel';

export function getPanelIcon(panelId: PanelId, size = 13): React.ReactNode {
  switch (panelId) {
    case 'script':
      return <IconScript size={size} />;
    case 'library':
      return <IconLibrary size={size} />;
    case 'presets':
      return <IconPresets size={size} />;
    case 'designer':
      return <IconDesigner size={size} />;
    case 'waveform':
      return <IconWaveform size={size} />;
    case 'multitrack':
      return <IconMultitrack size={size} />;
    case 'mixer':
      return <IconMixer size={size} />;
    case 'export':
      return <IconExport size={size} />;
    case 'inspector':
      return <IconInspector size={size} />;
    case 'monitor':
      return <IconMonitor size={size} />;
  }
}

export interface DockZoneProps {
  zoneId: DockZoneId;
  panels: PanelId[];
  activePanel: PanelId | null;
  collapsed?: boolean;
  canCollapse?: boolean;
  style?: React.CSSProperties;
  className?: string;
  renderPanel: (panelId: PanelId, zoneId: DockZoneId) => React.ReactNode;
  onSelectTab: (zoneId: DockZoneId, panelId: PanelId) => void;
  onToggleCollapse?: (zoneId: DockZoneId) => void;
  onMovePanel: (
    panelId: PanelId,
    targetZone: DockZoneId,
    insertIndex?: number,
  ) => void;
  onReorderPanel: (
    zoneId: DockZoneId,
    fromPanelId: PanelId,
    toPanelId: PanelId,
  ) => void;
  onResetWorkspace: () => void;
}

const ZONE_LABELS: Record<DockZoneId, string> = {
  left: 'Panel izquierdo',
  center: 'Área central',
  right: 'Panel derecho',
  bottom: 'Panel inferior',
};

/**
 * Professional flat matte desktop dock container with:
 * - Compact 26px header strip with monochrome SVG studio icons
 * - Drag-and-drop tab reordering & cross-dock moving (2px sage drop indicator)
 * - Right-click & chevron context menu for moving/collapsing/resetting
 * - Sleek 22px collapsed vertical/horizontal rail
 */
export const DockZone: React.FC<DockZoneProps> = ({
  zoneId,
  panels,
  activePanel,
  collapsed = false,
  canCollapse = zoneId !== 'center',
  style,
  className = '',
  renderPanel,
  onSelectTab,
  onToggleCollapse,
  onMovePanel,
  onReorderPanel,
  onResetWorkspace,
}) => {
  const [draggingPanelId, setDraggingPanelId] = useState<PanelId | null>(null);
  const [dropHeaderActive, setDropHeaderActive] = useState(false);
  const [dropTargetTab, setDropTargetTab] = useState<PanelId | null>(null);
  const [menuState, setMenuState] = useState<{
    open: boolean;
    x: number;
    y: number;
    panelId: PanelId | null;
  }>({ open: false, x: 0, y: 0, panelId: null });

  const resolvedActive: PanelId | null =
    activePanel && panels.includes(activePanel)
      ? activePanel
      : panels[0] ?? null;

  const isSideDock = zoneId === 'left' || zoneId === 'right';
  const isBottomDock = zoneId === 'bottom';

  const readDraggedPanel = (e: React.DragEvent): PanelId | null => {
    try {
      const fromMime = e.dataTransfer.getData(DOCK_DRAG_MIME) as PanelId;
      if (fromMime && PANEL_META[fromMime]) return fromMime;
    } catch {
      // Ignore
    }
    try {
      const fallback = e.dataTransfer.getData('text/plain') as PanelId;
      if (fallback && PANEL_META[fallback]) return fallback;
    } catch {
      // Ignore
    }
    return draggingPanelId;
  };

  const openPanelMenu = (
    x: number,
    y: number,
    panelId: PanelId | null,
  ) => {
    setMenuState({ open: true, x, y, panelId });
  };

  const buildContextItems = (): StudioContextMenuItem[] => {
    const targetPanel = menuState.panelId ?? resolvedActive;
    const items: StudioContextMenuItem[] = [];

    if (targetPanel) {
      items.push({
        id: 'move_left',
        label: 'Mover a panel izquierdo',
        icon: <IconDockLeft size={13} />,
        disabled: zoneId === 'left',
        onSelect: () => onMovePanel(targetPanel, 'left'),
      });
      items.push({
        id: 'move_right',
        label: 'Mover a panel derecho',
        icon: <IconDockRight size={13} />,
        disabled: zoneId === 'right',
        onSelect: () => onMovePanel(targetPanel, 'right'),
      });
      items.push({
        id: 'move_bottom',
        label: 'Mover a panel inferior',
        icon: <IconDockBottom size={13} />,
        disabled: zoneId === 'bottom',
        onSelect: () => onMovePanel(targetPanel, 'bottom'),
      });
      items.push({
        id: 'move_center',
        label: 'Mover a área central',
        icon: <IconScript size={13} />,
        disabled: zoneId === 'center',
        onSelect: () => onMovePanel(targetPanel, 'center'),
      });
      items.push({ id: 'sep1', separator: true });
    }

    if (canCollapse && onToggleCollapse) {
      items.push({
        id: 'toggle_collapse',
        label: collapsed ? 'Expandir panel' : 'Plegar panel',
        icon: isSideDock
          ? collapsed
            ? zoneId === 'left'
              ? <IconChevronRight size={13} />
              : <IconChevronLeft size={13} />
            : zoneId === 'left'
              ? <IconChevronLeft size={13} />
              : <IconChevronRight size={13} />
          : collapsed
            ? <IconChevronUp size={13} />
            : <IconChevronDown size={13} />,
        onSelect: () => onToggleCollapse(zoneId),
      });
    }

    items.push({
      id: 'reset_workspace',
      label: 'Restablecer distribución de este espacio',
      icon: <IconReset size={13} />,
      onSelect: onResetWorkspace,
    });

    return items;
  };

  // Collapsed rail view (22px sleek matte bar with clickable tab labels)
  if (collapsed && canCollapse) {
    if (isSideDock) {
      return (
        <aside
          aria-label={`${ZONE_LABELS[zoneId]} (plegado)`}
          className="h-full w-[22px] shrink-0 flex flex-col items-center py-1.5 gap-2 border-r border-l select-none"
          style={{
            backgroundColor: THEME.bgChrome,
            borderColor: THEME.borderSubtle,
            borderLeftWidth: zoneId === 'right' ? 1 : 0,
            borderRightWidth: zoneId === 'left' ? 1 : 0,
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDropHeaderActive(true);
          }}
          onDragLeave={() => setDropHeaderActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDropHeaderActive(false);
            const p = readDraggedPanel(e);
            if (p) onMovePanel(p, zoneId);
          }}
        >
          <StudioTooltip
            content={`Expandir ${ZONE_LABELS[zoneId].toLowerCase()}`}
            side={zoneId === 'left' ? 'right' : 'left'}
          >
            <button
              type="button"
              aria-label={`Expandir ${ZONE_LABELS[zoneId]}`}
              onClick={() => onToggleCollapse?.(zoneId)}
              className="w-[18px] h-[18px] flex items-center justify-center hover:text-[#E6EAEF]"
              style={{
                color: dropHeaderActive ? THEME.accentLight : THEME.textMuted,
              }}
            >
              {zoneId === 'left' ? (
                <IconChevronRight size={12} />
              ) : (
                <IconChevronLeft size={12} />
              )}
            </button>
          </StudioTooltip>

          <div className="flex flex-col items-center gap-2 overflow-hidden flex-1 py-1">
            {panels.length === 0 ? (
              <span
                className="text-[10px] font-medium tracking-wide"
                style={{
                  writingMode: 'vertical-rl',
                  transform: 'rotate(180deg)',
                  color: THEME.textMuted,
                }}
              >
                {zoneId === 'left' ? 'Izquierdo' : 'Derecho'}
              </span>
            ) : (
              panels.map((pId) => {
                const isAct = pId === resolvedActive;
                return (
                  <button
                    key={pId}
                    type="button"
                    aria-label={`Abrir ${PANEL_META[pId].title}`}
                    onClick={() => onSelectTab(zoneId, pId)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openPanelMenu(e.clientX, e.clientY, pId);
                    }}
                    className="py-1.5 px-0.5 flex items-center justify-center hover:text-[#E6EAEF] transition-colors"
                    style={{
                      writingMode: 'vertical-rl',
                      transform: 'rotate(180deg)',
                      color: isAct ? THEME.accentLight : THEME.textSecondary,
                      borderLeft:
                        zoneId === 'right' && isAct
                          ? `2px solid ${THEME.accentPrimary}`
                          : undefined,
                      borderRight:
                        zoneId === 'left' && isAct
                          ? `2px solid ${THEME.accentPrimary}`
                          : undefined,
                    }}
                  >
                    <span className="text-[10px] font-medium whitespace-nowrap">
                      {PANEL_META[pId].shortTitle}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <StudioContextMenu
            open={menuState.open}
            x={menuState.x}
            y={menuState.y}
            items={buildContextItems()}
            onClose={() => setMenuState((m) => ({ ...m, open: false }))}
          />
        </aside>
      );
    }

    // Bottom collapsed horizontal strip (22px tall)
    return (
      <section
        aria-label={`${ZONE_LABELS[zoneId]} (plegado)`}
        className="w-full h-[22px] shrink-0 flex items-center justify-between px-2 border-t select-none"
        style={{
          backgroundColor: THEME.bgChrome,
          borderColor: dropHeaderActive ? THEME.accentPrimary : THEME.borderSubtle,
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDropHeaderActive(true);
        }}
        onDragLeave={() => setDropHeaderActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropHeaderActive(false);
          const p = readDraggedPanel(e);
          if (p) onMovePanel(p, zoneId);
        }}
      >
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
          <StudioTooltip content="Expandir panel inferior" side="top">
            <button
              type="button"
              aria-label="Expandir panel inferior"
              onClick={() => onToggleCollapse?.(zoneId)}
              className="flex items-center gap-1 text-[10.5px] font-medium pr-2 hover:text-[#E6EAEF]"
              style={{ color: THEME.textSecondary }}
            >
              <IconChevronUp size={12} />
              <span>Panel inferior</span>
            </button>
          </StudioTooltip>
          {panels.map((pId) => (
            <button
              key={pId}
              type="button"
              onClick={() => onSelectTab(zoneId, pId)}
              className="px-2 h-[18px] text-[10px] font-medium flex items-center gap-1 hover:text-[#E6EAEF]"
              style={{
                color:
                  pId === resolvedActive ? THEME.accentLight : THEME.textMuted,
              }}
            >
              {getPanelIcon(pId, 11)}
              <span>{PANEL_META[pId].shortTitle}</span>
            </button>
          ))}
        </div>
        <StudioContextMenu
          open={menuState.open}
          x={menuState.x}
          y={menuState.y}
          items={buildContextItems()}
          onClose={() => setMenuState((m) => ({ ...m, open: false }))}
        />
      </section>
    );
  }

  return (
    <div
      data-dock-zone={zoneId}
      className={`flex flex-col min-w-0 min-h-0 overflow-hidden ${className}`}
      style={{
        backgroundColor: THEME.bgPanel,
        borderColor: THEME.borderSubtle,
        borderRightWidth: zoneId === 'left' ? 1 : 0,
        borderLeftWidth: zoneId === 'right' ? 1 : 0,
        borderTopWidth: isBottomDock ? 1 : 0,
        ...style,
      }}
    >
      {/* Compact 26px Matte Dock Tab Header */}
      <div
        role="tablist"
        aria-label={ZONE_LABELS[zoneId]}
        className="h-[26px] shrink-0 flex items-center justify-between border-b select-none px-1 gap-1"
        style={{
          backgroundColor: THEME.bgChrome,
          borderColor: dropHeaderActive ? THEME.accentPrimary : THEME.borderSubtle,
          boxShadow: dropHeaderActive
            ? `inset 0 -2px 0 0 ${THEME.accentPrimary}`
            : undefined,
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (!dropHeaderActive) setDropHeaderActive(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDropHeaderActive(false);
            setDropTargetTab(null);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDropHeaderActive(false);
          setDropTargetTab(null);
          const p = readDraggedPanel(e);
          if (p) {
            onMovePanel(p, zoneId);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          openPanelMenu(e.clientX, e.clientY, resolvedActive);
        }}
      >
        {/* Tabs Strip */}
        <div className="flex items-center h-full min-w-0 overflow-x-auto gap-0.5 flex-1">
          {panels.length === 0 ? (
            <span
              className="px-2 text-[10px] truncate"
              style={{ color: THEME.textMuted }}
            >
              Arrastra una pestaña aquí
            </span>
          ) : (
            panels.map((pId) => {
              const meta = PANEL_META[pId];
              const isAct = pId === resolvedActive;
              const isDropHere = dropTargetTab === pId;
              return (
                <StudioTooltip
                  key={pId}
                  content={meta.description}
                  side={isBottomDock ? 'top' : 'bottom'}
                  delayMs={550}
                >
                  <button
                    type="button"
                    role="tab"
                    draggable
                    aria-selected={isAct}
                    data-panel-tab={pId}
                    onClick={() => onSelectTab(zoneId, pId)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openPanelMenu(e.clientX, e.clientY, pId);
                    }}
                    onDragStart={(e) => {
                      setDraggingPanelId(pId);
                      e.dataTransfer.effectAllowed = 'move';
                      try {
                        e.dataTransfer.setData(DOCK_DRAG_MIME, pId);
                        e.dataTransfer.setData('text/plain', pId);
                      } catch {
                        // Ignore
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'move';
                      if (dropTargetTab !== pId) setDropTargetTab(pId);
                    }}
                    onDragLeave={(e) => {
                      e.stopPropagation();
                      if (dropTargetTab === pId) setDropTargetTab(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDropHeaderActive(false);
                      setDropTargetTab(null);
                      const dragged = readDraggedPanel(e);
                      if (dragged && dragged !== pId) {
                        onReorderPanel(zoneId, dragged, pId);
                      }
                    }}
                    onDragEnd={() => {
                      setDraggingPanelId(null);
                      setDropHeaderActive(false);
                      setDropTargetTab(null);
                    }}
                    className="h-[25px] px-2 flex items-center gap-1.5 text-[11px] whitespace-nowrap shrink-0 cursor-grab active:cursor-grabbing focus:outline-none transition-colors"
                    style={{
                      backgroundColor: isAct ? THEME.bgPanel : 'transparent',
                      color: isAct ? THEME.textPrimary : THEME.textSecondary,
                      borderBottom: isAct
                        ? `2px solid ${THEME.accentPrimary}`
                        : '2px solid transparent',
                      borderLeft: isDropHere
                        ? `2px solid ${THEME.accentLight}`
                        : '1px solid transparent',
                      opacity: draggingPanelId === pId ? 0.45 : 1,
                    }}
                  >
                    <span
                      className="shrink-0"
                      style={{
                        color: isAct ? THEME.accentLight : THEME.textMuted,
                      }}
                    >
                      {getPanelIcon(pId, 12)}
                    </span>
                    <span className="font-medium">{meta.shortTitle}</span>
                  </button>
                </StudioTooltip>
              );
            })
          )}
        </div>

        {/* Right Header Controls: Context Menu Chevron + Collapse Toggle */}
        <div className="flex items-center gap-0.5 shrink-0">
          <StudioTooltip
            content="Opciones del panel (mover, plegar, restablecer)"
            side={isBottomDock ? 'top' : 'bottom'}
          >
            <button
              type="button"
              aria-label={`Opciones de ${ZONE_LABELS[zoneId]}`}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openPanelMenu(r.right - 208, r.bottom + 2, resolvedActive);
              }}
              className="w-5 h-5 flex items-center justify-center hover:bg-[#20242A] hover:text-[#E6EAEF]"
              style={{
                borderRadius: '2px',
                color: THEME.textMuted,
              }}
            >
              <IconMoreDots size={12} />
            </button>
          </StudioTooltip>

          {canCollapse && onToggleCollapse && (
            <StudioTooltip
              content={`Plegar ${ZONE_LABELS[zoneId].toLowerCase()}`}
              side={isBottomDock ? 'top' : 'bottom'}
            >
              <button
                type="button"
                aria-label={`Plegar ${ZONE_LABELS[zoneId]}`}
                onClick={() => onToggleCollapse(zoneId)}
                className="w-5 h-5 flex items-center justify-center hover:bg-[#20242A] hover:text-[#E6EAEF]"
                style={{
                  borderRadius: '2px',
                  color: THEME.textMuted,
                }}
              >
                {zoneId === 'left' ? (
                  <IconChevronLeft size={12} />
                ) : zoneId === 'right' ? (
                  <IconChevronRight size={12} />
                ) : (
                  <IconChevronDown size={12} />
                )}
              </button>
            </StudioTooltip>
          )}
        </div>
      </div>

      {/* Active Panel Content */}
      <div className="flex-1 min-h-0 min-w-0 overflow-hidden flex flex-col">
        {resolvedActive ? (
          renderPanel(resolvedActive, zoneId)
        ) : (
          <div
            className="flex-1 flex items-center justify-center p-4 text-[11px] text-center"
            style={{ color: THEME.textMuted }}
          >
            Sin paneles acoplados en esta zona. Arrastra una pestaña o usa el menú Ventana.
          </div>
        )}
      </div>

      <StudioContextMenu
        open={menuState.open}
        x={menuState.x}
        y={menuState.y}
        items={buildContextItems()}
        ariaLabel={`Opciones de ${ZONE_LABELS[zoneId]}`}
        onClose={() => setMenuState((m) => ({ ...m, open: false }))}
      />
    </div>
  );
};
