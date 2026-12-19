import {
  ChevronDown,
  ChevronRight,
  Mic,
  Play,
  RotateCw,
  Square,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  THEME,
  VocalPreset,
  VoiceDspParams,
} from '../../constants';
import {
  CLIP_AUDIO_STATE_LABELS,
  ClipAudioState,
  EngineAvailabilityState,
  TTSProvider,
  TTSVoice,
} from '../../engine/ttsProvider';
import { VoiceResource } from '../../library';
import {
  ScriptBlock,
  buildBlocksFromImportDrafts,
  detectScriptFileFormat,
  parseSrtScript,
  parseTxtScript,
} from '../../script';
import { useI18n, type TranslationKey } from '../../i18n';
import { clamp, gameAudio } from '../../utils/helper';
import { InfoHint, StudioTooltip } from '../ui';
import {
  VoiceSelectorPanel,
  formatDocumentedCharacteristics,
  getDocumentedLanguageLabel,
  getVoiceSamplePlayability,
  getVoiceSampleTooltip,
} from '../voicePicker';

const CJK_CHAR_RE =
  /[\u3040-\u309f\u30a0-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const HAS_CJK_CHAR_RE =
  /[\u3040-\u309f\u30a0-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function countWords(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  const cjkMatches = clean.match(CJK_CHAR_RE);
  if (!cjkMatches || cjkMatches.length === 0) {
    return clean.split(/\s+/).filter(Boolean).length;
  }
  const nonCjk = clean.replace(CJK_CHAR_RE, ' ');
  const nonCjkWords = nonCjk
    .split(/\s+/)
    .map((tok) => tok.replace(/[^\p{L}\p{N}]+/gu, ''))
    .filter(Boolean).length;
  return cjkMatches.length + nonCjkWords;
}

const IconWaveformMark = ({ size = 16 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 12v0" />
    <path d="M7 8v8" />
    <path d="M11 4v16" />
    <path d="M15 7v10" />
    <path d="M19 10v4" />
  </svg>
);

interface EssentialSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  formatValue: (v: number) => string;
  onChange: (next: number) => void;
}

/**
 * Calm, matte essential DSP slider:
 * - Quiet rounded hairline track with muted sage fill and crisp circular handle
 * - Click/drag, Shift = fine 0.1x precision, Alt+Click resets, double-click readout edits
 */
const EssentialSlider: React.FC<EssentialSliderProps> = ({
  id,
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  formatValue,
  onChange,
}) => {
  const { t, tr } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number | null;
    startX: number;
    startVal: number;
    width: number;
  }>({ pointerId: null, startX: 0, startVal: defaultValue, width: 160 });

  const safeVal = Number.isFinite(value) ? clamp(value, min, max) : defaultValue;
  const range = Math.max(1e-6, max - min);
  const pct = clamp(((safeVal - min) / range) * 100, 0, 100);

  const snapAndClamp = (raw: number, fine = false) => {
    const effStep = fine ? step * 0.1 : step;
    const snapped = effStep > 0 ? Math.round(raw / effStep) * effStep : raw;
    return clamp(Number(snapped.toFixed(4)), min, max);
  };

  const commit = () => {
    setEditing(false);
    const cleaned = draft.trim().replace(',', '.').replace(/[^0-9.+-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      onChange(clamp(parsed, min, max));
    }
  };

  return (
    <div
      className="flex flex-col gap-1.5"
      data-dragging={isDragging ? 'true' : undefined}
    >
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-[13.5px] font-medium"
          style={{ color: 'var(--vf-text-primary)' }}
        >
          {label}
        </label>

        {editing ? (
          <input
            type="text"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setEditing(false);
            }}
            aria-label={tr(`Valor de ${label}`, `${label} value`, `${label} 数值`, `${label} の値`, `${label} 값`, `Значение: ${label}`)}
            className="w-16 text-right font-mono text-[12px] px-1.5 py-0.5 rounded-[4px] border focus:outline-none"
            style={{
              backgroundColor: 'var(--vf-bg-primary)',
              borderColor: 'var(--vf-accent)',
              color: 'var(--vf-text-primary)',
              fontVariantNumeric: 'tabular-nums',
            }}
          />
        ) : (
          <button
            type="button"
            onDoubleClick={() => {
              setDraft(String(Number(safeVal.toFixed(2))));
              setEditing(true);
            }}
            onClick={(e) => {
              if (e.altKey) {
                onChange(defaultValue);
              }
            }}
            title={t('gen.sliderTitle')}
            className="vf-slider-value font-mono text-[12px] tabular-nums cursor-pointer hover:text-[var(--vf-text-primary)] transition-colors"
            style={{ color: 'var(--vf-text-secondary)', fontVariantNumeric: 'tabular-nums' }}
          >
            {formatValue(safeVal)}
          </button>
        )}
      </div>

      <div
        id={id}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={safeVal}
        className="relative h-5 flex items-center cursor-pointer touch-none select-none focus:outline-none"
        onDoubleClick={() => onChange(defaultValue)}
        onWheel={(e) => {
          e.preventDefault();
          const dir = e.deltaY < 0 ? 1 : -1;
          onChange(
            snapAndClamp(
              safeVal + dir * step * (e.shiftKey ? 0.1 : 1),
              e.shiftKey,
            ),
          );
        }}
        onKeyDown={(e) => {
          const mult = e.shiftKey ? 0.1 : 1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(snapAndClamp(safeVal + step * mult, e.shiftKey));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(snapAndClamp(safeVal - step * mult, e.shiftKey));
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(defaultValue);
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.altKey) {
            onChange(defaultValue);
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const width = Math.max(40, rect.width);
          const norm = clamp((e.clientX - rect.left) / width, 0, 1);
          const clickedVal = e.shiftKey
            ? safeVal
            : snapAndClamp(min + norm * range, false);
          if (!e.shiftKey) {
            onChange(clickedVal);
          }
          dragRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startVal: clickedVal,
            width,
          };
          setIsDragging(true);
          if (e.currentTarget.isConnected) {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }
        }}
        onPointerMove={(e) => {
          if (dragRef.current.pointerId !== e.pointerId) return;
          const dx = e.clientX - dragRef.current.startX;
          const mult = e.shiftKey ? 0.1 : 1;
          onChange(
            snapAndClamp(
              dragRef.current.startVal +
                (dx / dragRef.current.width) * range * mult,
              e.shiftKey,
            ),
          );
        }}
        onPointerUp={(e) => {
          if (dragRef.current.pointerId !== e.pointerId) return;
          dragRef.current.pointerId = null;
          setIsDragging(false);
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
          }
        }}
        onPointerCancel={() => {
          dragRef.current.pointerId = null;
          setIsDragging(false);
        }}
        onLostPointerCapture={() => {
          dragRef.current.pointerId = null;
          setIsDragging(false);
        }}
      >
        <div
          className="pointer-events-none w-full h-[4px] rounded-sm overflow-hidden"
          style={{ backgroundColor: 'var(--vf-bg-elevated)' }}
        >
          <div
            className="h-full rounded-sm"
            style={{
              width: `${pct}%`,
              backgroundColor: 'var(--vf-accent)',
            }}
          />
        </div>
        <div
          className="vf-slider-thumb pointer-events-none absolute w-[13px] h-[13px] rounded-full -translate-x-1/2 border-2"
          style={{
            left: `${pct}%`,
            backgroundColor: 'var(--vf-accent-hover)',
            borderColor: 'var(--vf-bg-secondary)',
          }}
        />
      </div>
    </div>
  );
};

export interface GenerateVoiceViewProps {
  activeBlock: ScriptBlock | null;
  blockCount: number;
  estimatedDurationSec: number;
  activeVoice: TTSVoice | undefined;
  activeVoiceStableId: string | null;
  voiceResources: VoiceResource[];
  presets: VocalPreset[];
  activePreset: VocalPreset | undefined;
  activeDsp: VoiceDspParams;
  providers: TTSProvider[];
  activeProvider: TTSProvider | undefined;
  focusEngineState: EngineAvailabilityState;
  activeClipAudioState: ClipAudioState | null;
  activeClipAudioError: string | null;
  isActiveLiveSpeechOnly: boolean;
  isGenerating: boolean;
  generationProgressLabel?: string | null;
  isPreviewingSample: boolean;
  playingVoiceStableId?: string | null;
  dspBypass: boolean;
  activeAbSlot: 'A' | 'B';
  onUpdateActiveText: (text: string) => void;
  onReplaceAllBlocks: (blocks: ScriptBlock[], undoLabel: string) => void;
  onImportAudioFile: () => void;
  onDropAudioFile?: (file: File) => void;
  onGenerateVoice: () => void;
  onCancelGeneration: () => void;
  onSelectVoiceResource: (resource: VoiceResource) => void;
  onPlayVoiceSample: (resource?: VoiceResource) => void;
  onToggleFavorite?: (voiceId: string) => void;
  onSelectPreset: (preset: VocalPreset) => void;
  onDspChange: <K extends keyof VoiceDspParams>(
    key: K,
    value: VoiceDspParams[K],
  ) => void;
  onSelectActiveProvider: (providerId: string) => void;
  onToggleDspBypass: () => void;
  onSelectAbSlot: (slot: 'A' | 'B') => void;
  onOpenPronunciationModal: () => void;
  onRequestBulkActions?: () => void;
  onOpenLibrary: () => void;
  onOpenDesigner: () => void;
  onOpenEnginePreferences: () => void;
  onOpenProjects: () => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
  /** Optional controlled state for `Vista → Modo por bloques` */
  scriptBlockModeOpen?: boolean;
  onToggleScriptBlockMode?: (open: boolean) => void;
  /** Full existing ScriptEditorPanel revealed strictly on user request */
  advancedScriptEditor: React.ReactNode;
}

/**
 * Workspace 1 (DEFAULT on startup): `Generar voz`.
 * Calm, spacious ~70% / ~30% two-column layout with flat matte surfaces, single sage accent,
 * dominant script editor & `Generar voz` CTA, and strict Progressive Disclosure.
 */
export const GenerateVoiceView: React.FC<GenerateVoiceViewProps> = ({
  activeBlock,
  blockCount,
  estimatedDurationSec,
  activeVoice,
  activeVoiceStableId,
  voiceResources,
  presets,
  activePreset,
  activeDsp,
  providers,
  activeProvider,
  focusEngineState,
  activeClipAudioState,
  activeClipAudioError,
  isActiveLiveSpeechOnly,
  isGenerating,
  generationProgressLabel,
  isPreviewingSample,
  playingVoiceStableId = null,
  dspBypass,
  activeAbSlot,
  onUpdateActiveText,
  onReplaceAllBlocks,
  onImportAudioFile,
  onDropAudioFile,
  onGenerateVoice,
  onCancelGeneration,
  onSelectVoiceResource,
  onPlayVoiceSample,
  onToggleFavorite,
  onSelectPreset,
  onDspChange,
  onSelectActiveProvider,
  onToggleDspBypass,
  onSelectAbSlot,
  onOpenPronunciationModal,
  onRequestBulkActions,
  onOpenLibrary,
  onOpenDesigner,
  onOpenEnginePreferences,
  onOpenProjects,
  onNotify,
  scriptBlockModeOpen,
  onToggleScriptBlockMode,
  advancedScriptEditor,
}) => {
  const { locale, t, tr, formatNumber, formatDuration } = useI18n();
  void providers;
  void onSelectActiveProvider;
  const [showImportMenu, setShowImportMenu] = useState(false);
  const [showVoicePicker, setShowVoicePicker] = useState(false);
  const [initialDetailsVoiceId, setInitialDetailsVoiceId] = useState<
    string | null
  >(null);
  const [localAdvancedScript, setLocalAdvancedScript] = useState(false);
  const showAdvancedScript =
    scriptBlockModeOpen !== undefined ? scriptBlockModeOpen : localAdvancedScript;
  const setShowAdvancedScript = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(showAdvancedScript) : next;
    if (onToggleScriptBlockMode) {
      onToggleScriptBlockMode(resolved);
    } else {
      setLocalAdvancedScript(resolved);
    }
  };
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);
  const [showEngineUnavailableNotice, setShowEngineUnavailableNotice] =
    useState(false);
  const [isEditorDragOver, setIsEditorDragOver] = useState(false);

  const importMenuRef = useRef<HTMLDivElement>(null);
  const importBtnRef = useRef<HTMLButtonElement>(null);
  const voiceTriggerRef = useRef<HTMLButtonElement>(null);
  const scriptFileInputRef = useRef<HTMLInputElement>(null);

  const scriptText = activeBlock?.text ?? '';
  const wordCount = useMemo(() => countWords(scriptText), [scriptText]);

  const activeVoiceResource = useMemo(
    () =>
      voiceResources.find((vr) => vr.id === activeVoiceStableId) ??
      voiceResources.find(
        (vr) =>
          activeVoice &&
          vr.voiceId === activeVoice.id &&
          vr.sourceEngine.providerId === activeVoice.providerId,
      ) ??
      null,
    [voiceResources, activeVoiceStableId, activeVoice],
  );

  // Dismiss import popover cleanly on outside click / Escape with keyboard navigation & focus restore
  useEffect(() => {
    if (!showImportMenu) return;
    const menuEl = importMenuRef.current?.querySelector<HTMLElement>('[role="menu"]');
    const items = menuEl
      ? Array.from(menuEl.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'))
      : [];
    const raf = requestAnimationFrame(() => items[0]?.focus());
    const onDown = (e: PointerEvent) => {
      if (
        importMenuRef.current &&
        !importMenuRef.current.contains(e.target as Node)
      ) {
        setShowImportMenu(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowImportMenu(false);
        requestAnimationFrame(() => importBtnRef.current?.focus());
        return;
      }
      if (items.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = curIdx < 0 ? 0 : (curIdx + step + items.length) % items.length;
        items[nextIdx]?.focus();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [showImportMenu]);

  const handleScriptFileChange = async (file: File) => {
    try {
      const rawText = await file.text();
      const fmt = detectScriptFileFormat(file.name, rawText);
      const parsed =
        fmt === 'srt'
          ? parseSrtScript(rawText, { detectSpeakerPrefix: true })
          : parseTxtScript(rawText, {
              splitMode: 'paragraphs',
              detectSpeakerPrefix: true,
              defaultPauseAfterMs: 300,
            });
      if (parsed.drafts.length === 0) {
        onNotify(
          parsed.warnings[0] ??
            tr(
              'No se encontró texto importable en el archivo.',
              'No importable text found in file.',
            ),
          'warn',
        );
        return;
      }
      const nextBlocks = buildBlocksFromImportDrafts(
        parsed.drafts,
        {
          voiceId: activeVoice?.id ?? null,
          providerId: activeVoice?.providerId ?? null,
          presetId: activePreset?.id ?? null,
          emotion: activeBlock?.emotion ?? 'neutral',
        },
        presets,
      );
      onReplaceAllBlocks(
        nextBlocks,
        tr(
          `Importar guion ${fmt.toUpperCase()} (${nextBlocks.length} bloques)`,
          `Import ${fmt.toUpperCase()} script (${nextBlocks.length} blocks)`,
        ),
      );
      if (nextBlocks.length > 1) {
        setShowAdvancedScript(true);
      }
      gameAudio.playConfirmSelect();
      onNotify(
        tr(
          `Guion importado: ${nextBlocks.length} bloque(s) desde ${file.name}.`,
          `Script imported: ${nextBlocks.length} block(s) from ${file.name}.`,
        ),
        'ok',
      );
    } catch (err) {
      gameAudio.playErrorBuzz();
      onNotify(
        err instanceof Error
          ? err.message
          : tr(
              'No se pudo leer el archivo de guion.',
              'Could not read the script file.',
            ),
        'err',
      );
    }
  };

  const handleEditorDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const file = e.dataTransfer.files?.[0];
    setIsEditorDragOver(false);
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();

    if (/\.(txt|srt)$/i.test(file.name) || file.type === 'text/plain') {
      void handleScriptFileChange(file);
    } else if (
      file.type.startsWith('audio/') ||
      /\.(wav|mp3|ogg|flac|m4a|webm|aac|opus)$/i.test(file.name)
    ) {
      if (onDropAudioFile) {
        onDropAudioFile(file);
      } else {
        onImportAudioFile();
      }
    } else {
      onNotify(
        tr(
          'Formato no admitido. Arrastra un guion (.txt / .srt) o audio (.wav / .mp3 / .ogg).',
          'Unsupported format. Drop a script (.txt / .srt) or audio (.wav / .mp3 / .ogg).',
        ),
        'warn',
      );
    }
  };

  // Documented right-side metadata (honest: never fabricates language or traits!)
  const documentedVoiceLang = activeVoiceResource
    ? getDocumentedLanguageLabel(activeVoiceResource)
    : activeVoice?.languageLabel &&
        activeVoice.languageLabel.trim() &&
        activeVoice.languageLabel.toLowerCase() !== 'desconocido' &&
        activeVoice.languageLabel.toLowerCase() !== 'unknown'
      ? activeVoice.languageLabel.trim()
      : null;

  const documentedVoiceChars = activeVoiceResource
    ? formatDocumentedCharacteristics(activeVoiceResource, locale)
    : '';

  const activeVoiceSubtitle = useMemo(() => {
    if (!activeVoiceResource && !activeVoice) return t('gen.selectVoice');
    const parts = [documentedVoiceLang, documentedVoiceChars].filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : t('gen.langUnspecified');
  }, [
    activeVoiceResource,
    activeVoice,
    documentedVoiceLang,
    documentedVoiceChars,
    t,
  ]);

  const activeVoicePlayability = activeVoiceResource
    ? getVoiceSamplePlayability(activeVoiceResource)
    : 'none';

  const activeVoiceSampleTooltip = activeVoiceResource
    ? getVoiceSampleTooltip(activeVoiceResource, isPreviewingSample, locale)
    : t('gen.selectVoiceForSample');

  const isSelectedVoiceUnavailable =
    activeVoiceResource !== null &&
    (activeVoiceResource.availability === 'not_installed' ||
      activeVoiceResource.availability === 'disconnected');

  const isEngineIncapableOrUnavailable =
    !activeProvider ||
    focusEngineState === 'not_installed' ||
    focusEngineState === 'disconnected' ||
    Boolean(activeProvider.capabilities.isTestEnvironment);

  // Dismiss contextual notice automatically if an eligible TTS engine becomes ready
  useEffect(() => {
    if (!isEngineIncapableOrUnavailable && showEngineUnavailableNotice) {
      setShowEngineUnavailableNotice(false);
    }
  }, [isEngineIncapableOrUnavailable, showEngineUnavailableNotice]);

  // Single quiet contextual right-meta hint (zero permanent alarms!)
  const voiceRightMetaLabel =
    showEngineUnavailableNotice || activeClipAudioError
      ? ''
      : documentedVoiceLang ??
        (isActiveLiveSpeechOnly ? t('gen.systemVoice') : '');

  return (
    <div
      className="flex-1 min-h-0 w-full grid grid-cols-1 lg:grid-cols-[minmax(0,7fr)_minmax(300px,3fr)] overflow-y-auto lg:overflow-hidden touch-auto"
      style={{ backgroundColor: 'var(--vf-bg-primary)', color: 'var(--vf-text-primary)' }}
    >
      {/* Hidden input for importing .txt / .srt script files */}
      <input
        ref={scriptFileInputRef}
        type="file"
        accept=".txt,.srt,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleScriptFileChange(f);
          e.target.value = '';
        }}
      />

      {/* ================================================================== */}
      {/* CENTRAL COLUMN (~70%): Tu guion + Dominant CTA + Quiet Link Row    */}
      {/* ================================================================== */}
      <section
        aria-label={t('gen.title')}
        className="min-w-0 flex flex-col lg:h-full lg:min-h-0 lg:overflow-y-auto touch-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5 gap-3.5"
        style={{ backgroundColor: 'var(--vf-bg-primary)' }}
      >
        {/* Calm heading + borderless Importar ghost action */}
        <div className="flex items-center justify-between gap-3 shrink-0">
          <h1
            className="text-[22px] font-semibold tracking-tight leading-[1.25]"
            style={{ color: 'var(--vf-text-primary)' }}
          >
            {t('gen.title')}
          </h1>

          <div ref={importMenuRef} className="relative">
            <button
              ref={importBtnRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={showImportMenu}
              onClick={() => {
                setShowImportMenu((v) => !v);
                gameAudio.playCrispClick();
              }}
              className="vf-pressable h-9 px-3 rounded-[6px] text-[13.5px] font-medium flex items-center gap-2 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
            >
              <Upload size={16} />
              <span>{t('gen.import')}</span>
            </button>

            {showImportMenu && (
              <div
                role="menu"
                aria-label={t('gen.importMenuAria')}
                className="vf-enter-popover absolute right-0 top-[calc(100%+6px)] z-40 w-[264px] rounded-[6px] p-1.5 flex flex-col gap-0.5"
                style={{
                  backgroundColor: 'var(--vf-bg-elevated)',
                  border: '1px solid var(--vf-border-subtle)',
                  boxShadow: 'var(--vf-shadow-popover)',
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowImportMenu(false);
                    scriptFileInputRef.current?.click();
                  }}
                  className="w-full h-9 px-3 rounded-[4px] text-left text-[13.5px] text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-secondary)] cursor-pointer"
                >
                  {t('gen.importScript')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowImportMenu(false);
                    onImportAudioFile();
                  }}
                  className="w-full h-9 px-3 rounded-[4px] text-left text-[13.5px] text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-secondary)] cursor-pointer"
                >
                  {t('gen.importAudio')}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Spacious, calm matte script textarea — whisper-quiet surface without heavy frame */}
        <div
          className="relative flex-1 min-h-[240px] flex flex-col"
          onDragOver={(e) => {
            const hasFiles =
              e.dataTransfer.types &&
              Array.from(e.dataTransfer.types).includes('Files');
            if (!hasFiles) return;
            e.preventDefault();
            if (!isEditorDragOver) setIsEditorDragOver(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node)) return;
            setIsEditorDragOver(false);
          }}
          onDrop={handleEditorDrop}
        >
          <textarea
            value={scriptText}
            onChange={(e) => onUpdateActiveText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                if (isGenerating || !activeBlock) return;
                if (scriptText.trim().length === 0) {
                  gameAudio.playErrorBuzz();
                  onNotify(t('gen.ctaEmptyTitle'), 'warn');
                  return;
                }
                if (isEngineIncapableOrUnavailable) {
                  gameAudio.playCrispClick();
                  setShowEngineUnavailableNotice(true);
                  return;
                }
                setShowEngineUnavailableNotice(false);
                gameAudio.playCrispClick();
                onGenerateVoice();
              }
            }}
            placeholder={t('gen.textareaPlaceholder')}
            aria-label={t('gen.textareaAria')}
            wrap="soft"
            spellCheck
            className="flex-1 min-h-[240px] w-full rounded-[6px] border px-4 py-4 text-[15.5px] leading-[1.65] resize-none whitespace-pre-wrap break-words overflow-x-hidden overflow-y-auto focus:outline-none focus:border-[var(--vf-accent)] transition-colors"
            style={{
              backgroundColor: 'var(--vf-bg-secondary)',
              borderColor: isEditorDragOver
                ? 'var(--vf-accent)'
                : 'var(--vf-border-subtle)',
              color: 'var(--vf-text-primary)',
              overflowWrap: 'break-word',
              whiteSpace: 'pre-wrap',
            }}
          />

          {isEditorDragOver && (
            <div
              className="pointer-events-none absolute inset-0 rounded-[6px] border flex items-center justify-center text-[14px] font-medium px-4 text-center"
              style={{
                backgroundColor: 'rgba(30, 38, 33, 0.9)',
                borderColor: THEME.accentPrimary,
                color: '#E6EAEF',
              }}
            >
              {t('gen.dropHint')}
            </div>
          )}
        </div>

        {/* Calm Metadata Row */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] shrink-0"
          style={{ color: 'var(--vf-text-tertiary)' }}
        >
        <span className="flex items-center gap-1.5">
          <span className="font-mono">{formatNumber(wordCount, { maximumFractionDigits: 0 })}</span>
          <span>
            {locale === 'zh-CN' && HAS_CJK_CHAR_RE.test(scriptText)
              ? '字/词'
              : locale === 'ja' && HAS_CJK_CHAR_RE.test(scriptText)
                ? '文字'
                : t('common.words')}{' '}
            ·
          </span>
          <span className="font-mono">~{formatDuration(estimatedDurationSec)}</span>
        </span>
          {voiceRightMetaLabel && (
            <span>{voiceRightMetaLabel}</span>
          )}
        </div>

        {/* Dominant Primary CTA Button: Generar voz (44px, ONLY filled sage button) */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isGenerating || !activeBlock}
            title={
              scriptText.trim().length === 0
                ? t('gen.ctaEmptyTitle')
                : `${t('gen.ctaReadyTitle')} (Ctrl+Enter)`
            }
            onClick={() => {
              if (scriptText.trim().length === 0) {
                gameAudio.playErrorBuzz();
                onNotify(t('gen.ctaEmptyTitle'), 'warn');
                return;
              }
              if (isEngineIncapableOrUnavailable) {
                gameAudio.playCrispClick();
                setShowEngineUnavailableNotice(true);
                return;
              }
              setShowEngineUnavailableNotice(false);
              gameAudio.playCrispClick();
              onGenerateVoice();
            }}
            className="vf-pressable flex-1 h-11 rounded-[6px] text-[14px] font-semibold flex items-center justify-center gap-2 bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] active:bg-[var(--vf-accent-active)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            style={{ color: 'var(--vf-accent-text-on)' }}
          >
            {isGenerating ? (
              <>
                <RotateCw size={20} className="animate-spin" />
                <span>{generationProgressLabel || t('gen.ctaGenerating')}</span>
              </>
            ) : (
              <>
                <IconWaveformMark size={20} />
                <span>{t('gen.cta')}</span>
              </>
            )}
          </button>

          {isGenerating && (
            <button
              type="button"
              onClick={onCancelGeneration}
              className="h-11 px-4 rounded-[6px] text-[13.5px] font-medium text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          )}
        </div>

        {/* Contextual inline explanation ONLY after user clicks Generar voz with unavailable/test engine or synthesis error */}
        {(showEngineUnavailableNotice || activeClipAudioError) && (
          <div
            role="status"
            className="rounded-[6px] border px-4 py-3 flex flex-col gap-2.5 text-[13px] shrink-0"
            style={{
              backgroundColor: 'var(--vf-bg-secondary)',
              borderColor: 'var(--vf-border-subtle)',
              borderLeft: `2px solid ${
                activeClipAudioError ? THEME.dangerRed : THEME.warningAmber
              }`,
              color: 'var(--vf-text-primary)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 flex-1 leading-snug" style={{ color: 'var(--vf-text-secondary)' }}>
                {activeClipAudioError
                  ? activeClipAudioError
                  : t('gen.engineUnavailable')}
              </p>
              {showEngineUnavailableNotice && !activeClipAudioError && (
                <button
                  type="button"
                  aria-label={t('notice.hideAria')}
                  onClick={() => setShowEngineUnavailableNotice(false)}
                  className="p-1 rounded-[4px] text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  onOpenEnginePreferences();
                }}
                className="h-8 px-3 rounded-[5px] text-[12.5px] font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--vf-accent-soft)',
                  color: 'var(--vf-accent)',
                }}
              >
                {t('gen.configureInPrefs')}
              </button>
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  onImportAudioFile();
                }}
                className="h-8 px-3 rounded-[5px] border text-[12.5px] font-medium text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--vf-bg-primary)',
                  borderColor: 'var(--vf-border-subtle)',
                }}
              >
                {t('common.importAudioLocal')}
              </button>
              {showEngineUnavailableNotice && !activeClipAudioError && (
                <button
                  type="button"
                  onClick={() => setShowEngineUnavailableNotice(false)}
                  className="h-8 px-2.5 rounded-[5px] text-[12px] font-medium text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
                >
                  {t('gen.understood')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Discreet secondary links row */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 shrink-0">
          <button
            type="button"
            aria-expanded={showAdvancedScript}
            onClick={() => {
              setShowAdvancedScript((v) => !v);
              gameAudio.playCrispClick();
            }}
            className="flex items-center gap-1 text-[13px] font-medium px-2 py-1 rounded-[4px] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
            style={{ color: showAdvancedScript ? 'var(--vf-accent)' : 'var(--vf-text-secondary)' }}
          >
            {showAdvancedScript ? (
              <ChevronDown size={14} />
            ) : (
              <ChevronRight size={14} />
            )}
            <span>
              {t('gen.blockMode')}{blockCount > 1 ? ` (${blockCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              gameAudio.playCrispClick();
              onOpenPronunciationModal();
            }}
            className="text-[13px] font-medium px-2 py-1 rounded-[4px] text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
          >
            {t('gen.dictionary')}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowAdvancedScript(true);
              onRequestBulkActions?.();
              gameAudio.playCrispClick();
            }}
            className="text-[13px] font-medium px-2 py-1 rounded-[4px] text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
          >
            {t('gen.bulkActions')}
          </button>
        </div>

        {/* Multi-block ScriptEditorPanel — revealed strictly on demand */}
        {showAdvancedScript && (
          <div
            className="vf-enter-section rounded-[6px] overflow-hidden flex flex-col min-h-[380px] shrink-0"
            style={{ backgroundColor: 'var(--vf-bg-secondary)' }}
          >
            {advancedScriptEditor}
          </div>
        )}
      </section>

      {/* ================================================================== */}
      {/* RIGHT COLUMN (~30%): Open matte Configuración surface              */}
      {/* ================================================================== */}
      <aside
        aria-label={t('gen.settings')}
        className="min-w-0 flex flex-col lg:h-full lg:min-h-0 lg:overflow-y-auto touch-auto border-t lg:border-t-0 lg:border-l px-5 sm:px-6 py-4 sm:py-5 gap-4 sm:gap-5"
        style={{
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
        }}
      >
        {/* Heading */}
        <h2
          className="text-[15px] font-semibold tracking-tight leading-[1.25]"
          style={{ color: 'var(--vf-text-primary)' }}
        >
          {t('gen.settings')}
        </h2>

        {/* Voz section (clean compact Voice Selector + discreet Escuchar muestra beneath it) */}
        <div className="flex flex-col gap-2">
          <span
            className="text-[13px] font-medium"
            style={{ color: 'var(--vf-text-secondary)' }}
          >
            {t('gen.voice')}
          </span>

          <button
            ref={voiceTriggerRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={showVoicePicker}
            onClick={() => {
              setInitialDetailsVoiceId(null);
              setShowVoicePicker(true);
              gameAudio.playCrispClick();
            }}
            className="w-full rounded-[6px] border p-2.5 flex items-center gap-3 text-left transition-colors hover:border-[var(--vf-border-strong)] cursor-pointer"
            style={{
              backgroundColor: 'var(--vf-bg-elevated)',
              borderColor: showVoicePicker
                ? 'var(--vf-accent)'
                : 'var(--vf-border-subtle)',
            }}
          >
            <div
              className="w-9 h-9 rounded-[6px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--vf-bg-secondary)',
                color: 'var(--vf-text-secondary)',
              }}
            >
              <Mic size={16} />
            </div>

            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <span
                className="text-[13.5px] font-medium truncate"
                style={{ color: 'var(--vf-text-primary)' }}
              >
                {activeVoiceResource?.name ||
                  activeVoice?.name ||
                  t('gen.noVoiceSelected')}
              </span>
              <span
                className="text-[11.5px] truncate"
                style={{
                  color:
                    documentedVoiceLang || documentedVoiceChars
                      ? 'var(--vf-text-secondary)'
                      : 'var(--vf-text-tertiary)',
                }}
              >
                {activeVoiceSubtitle}
              </span>
            </div>

            <ChevronDown
              size={16}
              className="shrink-0"
              style={{ color: 'var(--vf-text-secondary)' }}
            />
          </button>

          {/* Discreet Escuchar muestra button right beneath the selector */}
          <div className="flex items-center justify-between gap-2">
            <StudioTooltip content={activeVoiceSampleTooltip} side="bottom">
              <span className="inline-flex">
                <button
                  type="button"
                  disabled={
                    !activeVoiceResource ||
                    (!isPreviewingSample && activeVoicePlayability === 'none')
                  }
                  onClick={() => {
                    if (activeVoiceResource) {
                      onPlayVoiceSample(activeVoiceResource);
                    }
                  }}
                  className="h-8 px-2.5 -ml-2 rounded-[6px] text-[12.5px] font-medium flex items-center gap-1.5 transition-colors hover:bg-[var(--vf-bg-elevated)] hover:text-[var(--vf-text-primary)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  style={{
                    color: isPreviewingSample
                      ? 'var(--vf-accent)'
                      : 'var(--vf-text-secondary)',
                  }}
                >
                  {isPreviewingSample ? (
                    <Square size={13} fill="currentColor" />
                  ) : (
                    <Play size={14} />
                  )}
                  <span>
                    {isPreviewingSample ? t('gen.stopSample') : t('gen.playSample')}
                  </span>
                </button>
              </span>
            </StudioTooltip>
          </div>

          {/* Honest, calm status notice if selected voice is not installed / unavailable */}
          {isSelectedVoiceUnavailable && activeVoiceResource && (
            <div
              role="status"
              className="rounded-[6px] border px-3 py-2 flex flex-col gap-1.5 text-[12px]"
              style={{
                backgroundColor: 'var(--vf-bg-primary)',
                borderColor: 'var(--vf-border-subtle)',
                borderLeft: '2px solid var(--vf-warning)',
                color: 'var(--vf-text-secondary)',
              }}
            >
              <span style={{ color: 'var(--vf-warning)' }}>
                {activeVoiceResource.availability === 'not_installed'
                  ? t('gen.voiceNotInstalled')
                  : t('gen.voiceUnavailable')}
              </span>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setInitialDetailsVoiceId(activeVoiceResource.id);
                    setShowVoicePicker(true);
                    gameAudio.playCrispClick();
                  }}
                  className="text-[12px] font-medium text-[var(--vf-text-primary)] hover:text-[var(--vf-accent)] underline underline-offset-2 cursor-pointer"
                >
                  {t('gen.viewDetails')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    onOpenEnginePreferences();
                  }}
                  className="text-[12px] font-medium text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] underline underline-offset-2 cursor-pointer"
                >
                  {t('gen.configureInPrefs')}
                </button>
              </div>
            </div>
          )}

          {/* Clear notice when using browser Local OS (web-speech) voice, which cannot be exported */}
          {!isSelectedVoiceUnavailable &&
            activeVoiceResource?.providerId === 'web-speech' && (
              <div
                role="status"
                className="rounded-[6px] border px-3 py-2 flex flex-col gap-1.5 text-[12px]"
                style={{
                  backgroundColor: 'var(--vf-bg-primary)',
                  borderColor: 'var(--vf-border-subtle)',
                  borderLeft: '2px solid var(--vf-info, #60A5FA)',
                  color: 'var(--vf-text-secondary)',
                }}
              >
                <span>
                  {language === 'es'
                    ? 'Solo vista previa en vivo: el navegador no permite exportar voces Local SO. Para exportar WAV/MP3, usa Kokoro.'
                    : 'Live preview only: browsers cannot export Local OS voices. To export WAV/MP3, use Kokoro.'}
                </span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      gameAudio.playCrispClick();
                      onOpenEnginePreferences();
                    }}
                    className="text-[12px] font-medium text-[var(--vf-text-primary)] hover:text-[var(--vf-accent)] underline underline-offset-2 cursor-pointer"
                  >
                    {language === 'es'
                      ? 'Instalar / configurar Kokoro'
                      : 'Install / configure Kokoro'}
                  </button>
                </div>
              </div>
            )}

          {/* Spacious contextual Voice Selector Panel */}
          <VoiceSelectorPanel
            open={showVoicePicker}
            anchorEl={voiceTriggerRef.current}
            voices={voiceResources}
            activeVoiceStableId={activeVoiceStableId}
            playingVoiceStableId={
              playingVoiceStableId ??
              (isPreviewingSample ? activeVoiceStableId : null)
            }
            initialDetailsVoiceId={initialDetailsVoiceId}
            onClose={() => {
              setShowVoicePicker(false);
              setInitialDetailsVoiceId(null);
            }}
            onSelectVoice={(voice) => {
              onSelectVoiceResource(voice);
            }}
            onPlayVoiceSample={(voice) => {
              onPlayVoiceSample(voice);
            }}
            onToggleFavorite={(voiceId) => {
              onToggleFavorite?.(voiceId);
            }}
            onOpenLibrary={onOpenLibrary}
            onOpenPreferences={onOpenEnginePreferences}
          />
        </div>

        {/* Preajuste section */}
        <div className="flex flex-col gap-2">
          <label
            htmlFor="vf-quick-preset"
            className="text-[13px] font-medium"
            style={{ color: 'var(--vf-text-secondary)' }}
          >
            {t('gen.preset')}
          </label>
          <select
            id="vf-quick-preset"
            value={activePreset?.id ?? ''}
            onChange={(e) => {
              const found = presets.find((p) => p.id === e.target.value);
              if (found) onSelectPreset(found);
            }}
            className="w-full h-9 rounded-[6px] border px-3 text-[13.5px] font-medium focus:outline-none focus:border-[var(--vf-accent)] cursor-pointer"
            style={{
              backgroundColor: 'var(--vf-bg-elevated)',
              borderColor: 'var(--vf-border-subtle)',
              color: 'var(--vf-text-primary)',
            }}
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        {/* 4 Essential Real DSP / WSOLA Sliders */}
        <div className="flex flex-col gap-4">
          <EssentialSlider
            id="vf-essential-rate"
            label={t('gen.speed')}
            value={activeDsp.rate}
            min={0.5}
            max={2.0}
            step={0.01}
            defaultValue={1.0}
            formatValue={(v) =>
              `${formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`
            }
            onChange={(v) => onDspChange('rate', v)}
          />

          <EssentialSlider
            id="vf-essential-pitch"
            label={t('gen.pitch')}
            value={activeDsp.pitchSemitones}
            min={-12}
            max={12}
            step={0.5}
            defaultValue={0}
            formatValue={(v) =>
              `${v > 0 ? '+' : ''}${
                Number.isInteger(v)
                  ? formatNumber(v, { maximumFractionDigits: 0 })
                  : formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
              } st`
            }
            onChange={(v) => onDspChange('pitchSemitones', v)}
          />

          <EssentialSlider
            id="vf-essential-warmth"
            label={t('gen.warmth')}
            value={activeDsp.warmth}
            min={0}
            max={100}
            step={1}
            defaultValue={35}
            formatValue={(v) => `${Math.round(v)}%`}
            onChange={(v) => onDspChange('warmth', v)}
          />

          <EssentialSlider
            id="vf-essential-clarity"
            label={t('gen.clarity')}
            value={activeDsp.presence}
            min={0}
            max={100}
            step={1}
            defaultValue={45}
            formatValue={(v) => `${Math.round(v)}%`}
            onChange={(v) => onDspChange('presence', v)}
          />
        </div>

        {/* Collapsed disclosure row: Ajustes avanzados */}
        <div className="pt-1">
          <button
            type="button"
            aria-expanded={showAdvancedSettings}
            onClick={() => {
              setShowAdvancedSettings((v) => !v);
              gameAudio.playCrispClick();
            }}
            className="w-full flex items-center justify-between text-[13px] font-medium py-1.5 rounded-[4px] transition-colors hover:text-[var(--vf-text-primary)] cursor-pointer"
            style={{
              color: showAdvancedSettings ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
            }}
          >
            <span>{t('gen.advancedSettings')}</span>
            {showAdvancedSettings ? (
              <ChevronDown size={15} />
            ) : (
              <ChevronRight size={15} />
            )}
          </button>

          {showAdvancedSettings && (
            <div className="vf-enter-section mt-4 flex flex-col gap-4">
              {/* Audio Origin Readout (clean, zero infrastructure controls here) */}
              {activeClipAudioState && (
                <div
                  className="text-[12.5px] flex items-center justify-between"
                  style={{ color: 'var(--vf-text-secondary)' }}
                >
                  <span>{t('gen.currentAudioState')}</span>
                  <span style={{ color: 'var(--vf-text-primary)' }}>
                    {t(`clip.${activeClipAudioState}` as TranslationKey) ||
                      CLIP_AUDIO_STATE_LABELS[activeClipAudioState]}
                  </span>
                </div>
              )}

              {/* Disable Effects & Original / Processed quick comparison */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onToggleDspBypass();
                    gameAudio.playCrispClick();
                  }}
                  className="flex-1 h-9 rounded-[5px] text-[12.5px] font-medium transition-colors hover:bg-[var(--vf-bg-elevated)] cursor-pointer"
                  style={{
                    backgroundColor: dspBypass
                      ? 'var(--vf-warning-soft)'
                      : 'var(--vf-bg-primary)',
                    color: dspBypass ? THEME.warningAmber : 'var(--vf-text-secondary)',
                  }}
                >
                  {dspBypass ? t('gen.effectsDisabled') : t('gen.disableEffects')}
                </button>

                <div
                  className="flex items-center gap-0.5 h-9 rounded-[5px] p-0.5"
                  style={{ backgroundColor: 'var(--vf-bg-primary)' }}
                  title={t('gen.abTitle')}
                >
                  {(['A', 'B'] as const).map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => {
                        onSelectAbSlot(slot);
                        gameAudio.playCrispClick();
                      }}
                      className="px-3 h-full rounded-[4px] text-[12px] font-mono font-medium cursor-pointer"
                      style={{
                        backgroundColor:
                          activeAbSlot === slot ? 'var(--vf-accent-soft)' : 'transparent',
                        color:
                          activeAbSlot === slot ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                      }}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clean non-redundant workspace links */}
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    onOpenDesigner();
                  }}
                  className="w-full py-2 px-2.5 rounded-[5px] text-[13px] font-medium flex items-center justify-between text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <span>{t('gen.customizeInDesigner')}</span>
                    <InfoHint content={t('gen.customizeInDesignerHint')} />
                  </span>
                  <ChevronRight size={14} style={{ color: 'var(--vf-text-tertiary)' }} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    gameAudio.playCrispClick();
                    onOpenProjects();
                  }}
                  className="w-full py-2 px-2.5 rounded-[5px] text-[13px] font-medium flex items-center justify-between text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
                >
                  <span>{t('gen.manageProjects')}</span>
                  <ChevronRight size={14} style={{ color: 'var(--vf-text-tertiary)' }} />
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
