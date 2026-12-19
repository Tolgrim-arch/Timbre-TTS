import React, { useState } from 'react';
import {
  EFFECT_MODULE_DEFINITIONS,
  EffectChainConfig,
  EffectModuleInstance,
  getSortedModules,
} from '../../audio/core';
import { THEME } from '../../constants';
import { gameAudio } from '../../utils/helper';
import { InfoHint, StudioMoreMenu } from '../ui';

export interface SignalChainRackProps {
  chain: EffectChainConfig;
  selectedModuleId: string;
  globalBypass: boolean;
  activeSlot: 'A' | 'B';
  onSelectSlot: (slot: 'A' | 'B') => void;
  onCopySlot: (from: 'A' | 'B', to: 'A' | 'B') => void;
  onSelectModule: (moduleId: string) => void;
  onToggleModule: (moduleId: string, enabled: boolean) => void;
  onReorderModule: (fromIndex: number, toIndex: number) => void;
  onResetModule: (moduleId: string) => void;
  onToggleGlobalBypass: () => void;
  onResetChain: () => void;
}

/**
 * Calm, flattened reorderable Signal Chain Rack (`Cadena de señal`).
 * Zero box-inside-box borders; uses matte surface contrast, single active highlight,
 * hover-revealed `⋯` overflow menu for reorder/reset, and full drag-and-drop support.
 */
export const SignalChainRack: React.FC<SignalChainRackProps> = ({
  chain,
  selectedModuleId,
  globalBypass,
  onSelectModule,
  onToggleModule,
  onReorderModule,
  onResetModule,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const modules: EffectModuleInstance[] = getSortedModules(chain);
  const activeCount = modules.filter(
    (m) => m.enabled && m.availability === 'implemented',
  ).length;

  return (
    <div
      className="flex flex-col h-full min-h-0 overflow-hidden"
      style={{ backgroundColor: 'var(--vf-bg-secondary)' }}
    >
      {/* Calm Rack Heading */}
      <div className="px-3 py-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-[15px] font-semibold truncate"
            style={{ color: 'var(--vf-text-primary)' }}
          >
            Cadena de efectos
          </span>
          <InfoHint content="Arrastra los efectos o usa el menú ⋯ para cambiar el orden en que se procesa la voz. El audio original nunca se modifica." />
        </div>
        <span
          className="text-[11.5px] font-mono shrink-0"
          style={{ color: 'var(--vf-text-tertiary)', fontVariantNumeric: 'tabular-nums' }}
        >
          {activeCount}/{modules.length - 1}
        </span>
      </div>

      {/* Flattened Reorderable Module List */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-auto px-2 pb-2 flex flex-col gap-0.5">
        {modules.map((mod, idx) => {
          const isSelected = mod.id === selectedModuleId;
          const isExtension = mod.availability === 'extension_only';
          const isActive = mod.enabled && !isExtension && !globalBypass;
          const def = EFFECT_MODULE_DEFINITIONS[mod.type];
          const isDropAbove =
            dropTargetIndex === idx && dragIndex !== null && dragIndex > idx;
          const isDropBelow =
            dropTargetIndex === idx && dragIndex !== null && dragIndex < idx;

          return (
            <div
              key={mod.id}
              draggable
              onDragStart={(e) => {
                setDragIndex(idx);
                e.dataTransfer.effectAllowed = 'move';
                try {
                  e.dataTransfer.setData('text/plain', String(idx));
                } catch {
                  // Ignore
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dropTargetIndex !== idx) setDropTargetIndex(idx);
              }}
              onDragLeave={() => {
                if (dropTargetIndex === idx) setDropTargetIndex(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== idx) {
                  onReorderModule(dragIndex, idx);
                  gameAudio.playCrispClick();
                }
                setDragIndex(null);
                setDropTargetIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDropTargetIndex(null);
              }}
              onClick={() => {
                onSelectModule(mod.id);
                gameAudio.playCrispClick();
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectModule(mod.id);
                }
              }}
              className="group relative rounded-[6px] px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors hover:bg-[var(--vf-bg-elevated)]"
              style={{
                backgroundColor: isSelected ? 'var(--vf-accent-soft)' : 'transparent',
                borderLeft: isSelected
                  ? '2px solid var(--vf-accent)'
                  : '2px solid transparent',
                opacity: dragIndex === idx ? 0.5 : 1,
                boxShadow: isDropAbove
                  ? 'inset 0 2px 0 0 var(--vf-accent)'
                  : isDropBelow
                    ? 'inset 0 -2px 0 0 var(--vf-accent)'
                    : undefined,
              }}
            >
              {/* Left: Power dot + Index & Module Name */}
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <button
                  type="button"
                  disabled={isExtension}
                  aria-label={
                    isExtension
                      ? `${mod.name} (no disponible)`
                      : `${mod.enabled ? 'Desactivar' : 'Activar'} ${mod.name}`
                  }
                  title={
                    isExtension
                      ? 'No disponible: requiere vocoder espectral real LPC/cepstral.'
                      : mod.enabled
                        ? 'Desactivar módulo'
                        : 'Activar módulo'
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isExtension) return;
                    onToggleModule(mod.id, !mod.enabled);
                    gameAudio.playCrispClick();
                  }}
                  className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 hover:bg-[#2A3038] disabled:cursor-not-allowed"
                >
                  <span
                    className="w-2 h-2 rounded-full transition-colors"
                    style={{
                      backgroundColor: isExtension
                        ? '#3E4550'
                        : isActive
                          ? THEME.accentPrimary
                          : mod.enabled && globalBypass
                            ? THEME.warningAmber
                            : '#3E4550',
                    }}
                  />
                </button>

                <span
                  className="text-[13px] truncate"
                  style={{
                    color: isExtension
                      ? '#6D7684'
                      : isSelected
                        ? '#ECEFF3'
                        : mod.enabled
                          ? '#C6CDD5'
                          : '#7D8694',
                    fontWeight: isSelected ? 500 : 400,
                  }}
                >
                  {def?.shortName ?? mod.name}
                </span>
              </div>

              {/* Right: Extension status OR hover-revealed `⋯` menu */}
              <div className="flex items-center gap-1 shrink-0">
                {isExtension && (
                  <span
                    className="text-[11px] pr-1"
                    style={{ color: '#7D8694' }}
                  >
                    No disp.
                  </span>
                )}
                <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <StudioMoreMenu
                    ariaLabel={`Opciones de ${mod.name}`}
                    items={[
                      {
                        id: 'toggle',
                        label: mod.enabled ? 'Desactivar' : 'Activar',
                        disabled: isExtension,
                        onSelect: () => onToggleModule(mod.id, !mod.enabled),
                      },
                      { id: 'sep1', separator: true },
                      {
                        id: 'up',
                        label: 'Mover antes',
                        disabled: idx === 0,
                        onSelect: () => onReorderModule(idx, idx - 1),
                      },
                      {
                        id: 'down',
                        label: 'Mover después',
                        disabled: idx === modules.length - 1,
                        onSelect: () => onReorderModule(idx, idx + 1),
                      },
                      ...(!isExtension
                        ? [
                            { id: 'sep2', separator: true },
                            {
                              id: 'reset',
                              label: 'Restablecer módulo',
                              onSelect: () => onResetModule(mod.id),
                            },
                          ]
                        : []),
                    ]}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
