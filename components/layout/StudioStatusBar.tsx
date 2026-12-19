import React from 'react';
import { THEME } from '../../constants';
import { WORKSPACE_DEFINITIONS, WorkspaceId } from './dockLayoutTypes';

export interface StudioStatusBarProps {
  isDirty: boolean;
  lastSavedLabel: string | null;
  activeProviderName: string;
  engineStateLabel: string;
  engineTone: 'ok' | 'warn' | 'err';
  audioStateLabel: string;
  audioTone: 'ok' | 'warn' | 'err' | 'muted';
  sampleRateHz: number;
  workletState: 'active' | 'fallback' | 'idle' | string;
  pcmMemoryLabel: string;
  activeWorkspace: WorkspaceId;
  onClickEngine: () => void;
  onClickMemory: () => void;
}

const khzFmt = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });

/**
 * Compact 21px single-line bottom desktop status bar with crisp `tabular-nums`
 * readouts for save state, TTS provider, audio origin, AudioContext, Worklet,
 * PCM memory usage, and active workspace shortcut hint.
 */
export const StudioStatusBar: React.FC<StudioStatusBarProps> = ({
  isDirty,
  lastSavedLabel,
  activeProviderName,
  engineStateLabel,
  engineTone,
  audioStateLabel,
  audioTone,
  sampleRateHz,
  workletState,
  pcmMemoryLabel,
  activeWorkspace,
  onClickEngine,
  onClickMemory,
}) => {
  const wsDef = WORKSPACE_DEFINITIONS[activeWorkspace];
  const engineColor =
    engineTone === 'err'
      ? THEME.dangerRed
      : engineTone === 'warn'
        ? THEME.warningAmber
        : THEME.accentLight;
  const audioColor =
    audioTone === 'err'
      ? THEME.dangerRed
      : audioTone === 'warn'
        ? THEME.warningAmber
        : audioTone === 'ok'
          ? THEME.accentLight
          : THEME.textMuted;

  return (
    <footer
      role="status"
      aria-label="Barra de estado del estudio"
      className="w-full h-[21px] shrink-0 border-t px-2 flex items-center justify-between gap-2 text-[10px] font-mono select-none overflow-x-auto whitespace-nowrap"
      style={{
        backgroundColor: THEME.bgChrome,
        borderColor: THEME.borderSubtle,
        color: THEME.textSecondary,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {/* Save State */}
        <span className="flex items-center gap-1 shrink-0">
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: isDirty
                ? THEME.warningAmber
                : THEME.accentPrimary,
            }}
          />
          <span style={{ color: isDirty ? THEME.warningAmber : THEME.textSecondary }}>
            {isDirty ? 'Sin guardar' : 'Guardado'}
          </span>
          {!isDirty && lastSavedLabel && (
            <span style={{ color: THEME.textMuted }}>({lastSavedLabel})</span>
          )}
        </span>

        <span className="h-3 w-px" style={{ backgroundColor: THEME.borderSubtle }} />

        {/* Provider & Engine State */}
        <button
          type="button"
          onClick={onClickEngine}
          className="flex items-center gap-1 hover:underline shrink-0"
          style={{ color: THEME.textSecondary }}
        >
          <span style={{ color: THEME.textMuted }}>Motor:</span>
          <span className="truncate max-w-[140px]">{activeProviderName}</span>
          <span
            className="px-1 border text-[9.5px]"
            style={{
              borderRadius: '2px',
              borderColor: engineColor,
              color: engineColor,
              backgroundColor: THEME.bgDeep,
            }}
          >
            {engineStateLabel}
          </span>
        </button>

        <span className="hidden sm:inline-block h-3 w-px" style={{ backgroundColor: THEME.borderSubtle }} />

        {/* Active Audio State */}
        <span className="hidden sm:flex items-center gap-1 shrink-0">
          <span style={{ color: THEME.textMuted }}>Audio:</span>
          <span style={{ color: audioColor }}>{audioStateLabel}</span>
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {/* Shared AudioContext + AudioWorklet */}
        <span className="hidden md:flex items-center gap-1.5">
          <span style={{ color: THEME.textSecondary }}>
            {sampleRateHz > 0
              ? `${khzFmt.format(sampleRateHz / 1000)} kHz`
              : 'En espera'}
          </span>
          <span
            className="px-1 border text-[9.5px]"
            style={{
              borderRadius: '2px',
              borderColor:
                workletState === 'active'
                  ? THEME.accentPrimary
                  : workletState === 'fallback'
                    ? THEME.warningAmber
                    : THEME.borderSubtle,
              color:
                workletState === 'active'
                  ? THEME.accentLight
                  : workletState === 'fallback'
                    ? THEME.warningAmber
                    : THEME.textMuted,
              backgroundColor: THEME.bgDeep,
            }}
          >
            {workletState === 'active'
              ? 'AudioWorklet'
              : workletState === 'fallback'
                ? 'Audio estándar'
                : 'En espera'}
          </span>
        </span>

        <span className="hidden md:inline-block h-3 w-px" style={{ backgroundColor: THEME.borderSubtle }} />

        {/* Audio Memory */}
        <button
          type="button"
          onClick={onClickMemory}
          title="Liberar memoria de audio no usada"
          className="hover:underline"
          style={{ color: THEME.textSecondary }}
        >
          Memoria {pcmMemoryLabel}
        </button>

        <span className="hidden lg:inline-block h-3 w-px" style={{ backgroundColor: THEME.borderSubtle }} />

        {/* Active Workspace & Shortcut Hint */}
        <span className="hidden lg:inline" style={{ color: THEME.textMuted }}>
          Espacio: <strong style={{ color: THEME.textSecondary }}>{wsDef.label}</strong> ({wsDef.shortcut})
        </span>
      </div>
    </footer>
  );
};
