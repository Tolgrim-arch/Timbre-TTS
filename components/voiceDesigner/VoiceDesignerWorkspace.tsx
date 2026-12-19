import {
  Activity,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Copy,
  GripVertical,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AbSnapshotSlot,
  ChainParitySummary,
  EFFECT_MODULE_DEFINITIONS,
  EffectChainConfig,
  EffectModuleInstance,
  EffectModuleParams,
  EffectModuleType,
  PlaybackSelectionRange,
  SaturationMode,
  cloneEffectChainConfig,
  getAudioCore,
  getModuleByType,
  getSortedModules,
} from '../../audio/core';
import { THEME, VocalPreset } from '../../constants';
import { useI18n, type TranslationKey } from '../../i18n';
import type { EffectPreset } from '../../presets';
import { clamp, gameAudio } from '../../utils/helper';
import type { SynthesizedClip } from '../../voiceEngine';
import { AudioMonitorPanel } from '../AudioMonitorPanel';
import { InfoHint, StudioMoreMenu, StudioTooltip } from '../ui';
import { DynamicsCurveGraph } from './DynamicsCurveGraph';
import { EqResponseGraph } from './EqResponseGraph';
import { PrecisionSlider } from './PrecisionSlider';
import { SaturationCurveGraph } from './SaturationCurveGraph';

export interface SaveIdentityPresetInput {
  name: string;
  folder: string;
  tags: string[];
  description: string;
}

export interface VoiceDesignerWorkspaceProps {
  activeBlockTitle: string;
  activeTargetLabel?: string;
  activeClip: SynthesizedClip | null;
  chain: EffectChainConfig;
  activeSlot: AbSnapshotSlot;
  globalBypass: boolean;
  paritySummary: ChainParitySummary;
  isPlaying: boolean;
  loopEnabled: boolean;
  selectionRange: PlaybackSelectionRange | null;
  presets: VocalPreset[];
  presetFolders?: string[];
  activePresetId: string;
  onSelectSlot: (slot: AbSnapshotSlot) => void;
  onCopySlot: (from: AbSnapshotSlot, to: AbSnapshotSlot) => void;
  onUpdateModuleParams: (
    moduleId: string,
    patch: Partial<EffectModuleParams>,
  ) => void;
  onApplyChain?: (nextChain: EffectChainConfig, undoLabel?: string) => void;
  onToggleModule: (moduleId: string, enabled: boolean) => void;
  onReorderModule: (fromIndex: number, toIndex: number) => void;
  onResetModule: (moduleId: string) => void;
  onResetChain: () => void;
  onToggleGlobalBypass: () => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onPreviewFragment: () => void;
  onClearSelection: () => void;
  onTriggerImportAudio: () => void;
  onApplyPreset: (preset: VocalPreset) => void;
  onSavePreset: (name: string) => void;
  onSaveIdentityPreset?: (meta: SaveIdentityPresetInput) => void;
  effectPresets?: EffectPreset[];
  onApplyEffectPreset?: (preset: EffectPreset) => void;
  onSaveEffectPreset?: (moduleType: EffectModuleType, name: string) => void;
  onOpenPresetManager?: () => void;
  waveformStrip?: React.ReactNode;
}

function formatFreqPlain(hz: number, locale: string): string {
  if (hz >= 1000) {
    return `${new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(hz / 1000)} kHz`;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.round(hz))} Hz`;
}
const EMPTY_EFFECT_PRESETS: EffectPreset[] = [];
const DEFAULT_IDENTITY_FOLDERS = [
  'Identidades DSP',
  'Personalizados',
  'Narradores',
  'Personajes',
  'Diálogos',
  'Criaturas y Sci-Fi',
];

const PLAIN_MODULE_META: Record<
  EffectModuleType,
  { title: string; subtitle: string; help: string }
> = {
  parametric_eq: {
    title: 'Ecualización',
    subtitle: 'Permite ajustar graves, medios y agudos',
    help: 'Moldea el equilibrio tonal de la voz en 4 zonas de frecuencia (graves, medios-graves, medios-agudos y agudos). Arrastra los puntos sobre la gráfica o usa los deslizadores.',
  },
  compressor: {
    title: 'Compresión',
    subtitle: 'Equilibra los volúmenes para que la voz suene uniforme',
    help: 'Reduce los picos demasiado fuertes y levanta las partes suaves para que el diálogo mantenga un volumen constante y fácil de entender.',
  },
  de_esser: {
    title: 'Suavizador de eses (De-esser)',
    subtitle: 'Reduce sonidos sibilantes fuertes como «s» o «ch»',
    help: 'Detecta y atenúa automáticamente los silbidos molestos en consonantes como «s», «z» o «ch» sin apagar el resto de la voz.',
  },
  formant_shift: {
    title: 'Formantes',
    subtitle: 'Extensión deshabilitada: aún no hay un algoritmo real instalado',
    help: 'Permite cambiar el tamaño aparente de la garganta sin alterar el tono; aún no hay un algoritmo real instalado. Timbre TTS no simula este efecto con ecualización.',
  },
  soft_saturation: {
    title: 'Saturación',
    subtitle: 'Añade calidez armónica o textura rasgada',
    help: 'Introduce distorsión armónica controlada inspirada en cinta o válvulas para dar densidad, carácter o textura áspera a la voz.',
  },
  reverb: {
    title: 'Reverberación',
    subtitle: 'Recrea la acústica de una sala o espacio',
    help: 'Añade reflexiones sonoras naturales para situar la voz dentro de una habitación pequeña, una sala amplia o una cámara resonante.',
  },
  delay: {
    title: 'Eco (Delay)',
    subtitle: 'Genera repeticiones controladas',
    help: 'Crea repeticiones breves o espaciadas del audio original. Con tiempos muy cortos genera efecto metálico; con tiempos largos crea eco de espacio.',
  },
  limiter: {
    title: 'Limitador de volumen',
    subtitle: 'Evita que el audio sature y distorsione',
    help: 'Actúa como un techo de seguridad que frena los picos más altos para impedir saturación y distorsión.',
  },
  filters: {
    title: 'Filtros de graves y agudos',
    subtitle: 'Recorta ruidos muy graves o muy agudos innecesarios',
    help: 'Elimina golpes de micrófono o zumbidos graves (filtro de graves) y siseo excesivo en los extremos agudos (filtro de agudos).',
  },
  noise_gate: {
    title: 'Puerta de ruido',
    subtitle: 'Silencia ruidos de fondo en pausas',
    help: 'Atenúa automáticamente el sonido cuando no se está hablando para limpiar zumbidos, ventiladores o respiraciones suaves entre frases.',
  },
  gain: {
    title: 'Ganancia',
    subtitle: 'Ajusta el nivel general de volumen',
    help: 'Sube o baja el volumen global de entrada de la cadena en decibelios (dB), la unidad estándar de intensidad sonora.',
  },
  time_stretch: {
    title: 'Ajuste de velocidad',
    subtitle: 'Cambia el ritmo sin cambiar el tono',
    help: 'Acelera o ralentiza la locución manteniendo lo grave o aguda que suena la voz.',
  },
  pitch_shift: {
    title: 'Ajuste de tono',
    subtitle: 'Cambia lo grave o aguda sin cambiar la velocidad',
    help: 'Desplaza la altura tonal en semitonos (medios pasos musicales) y centésimas manteniendo intacta la duración del audio.',
  },
  vocal_presence: {
    title: 'Presencia vocal',
    subtitle: 'Realza el primer plano y el aire en los agudos',
    help: 'Ajusta con precisión la zona de claridad vocal y el brillo superior que ayudan a que la voz destaque en la mezcla.',
  },
  warmth: {
    title: 'Calidez',
    subtitle: 'Refuerza el cuerpo grave y suaviza el timbre',
    help: 'Añade redondez en las frecuencias bajas y armónicos suaves para que la voz se perciba más cercana y agradable.',
  },
};

const SCALABLE_MACRO_TYPES: ReadonlySet<EffectModuleType> = new Set([
  'warmth',
  'vocal_presence',
  'reverb',
  'delay',
  'soft_saturation',
  'parametric_eq',
  'compressor',
  'de_esser',
  'gain',
]);

/** Counts how many enabled character-shaping effects currently carry non-neutral values. */
function countActiveScalableEffects(chain: EffectChainConfig): number {
  let count = 0;
  for (const mod of chain.modules) {
    if (!mod.enabled || mod.availability !== 'implemented') continue;
    if (!SCALABLE_MACRO_TYPES.has(mod.type)) continue;
    const p = mod.params;
    switch (mod.type) {
      case 'warmth':
        if (Math.abs(Number(p.amount) || 0) > 0.2 || Math.abs(Number(p.harmonicDrive) || 0) > 0.2) {
          count += 1;
        }
        break;
      case 'vocal_presence':
        if (Math.abs(Number(p.amount) || 0) > 0.2 || Math.abs(Number(p.airDb) || 0) > 0.05) {
          count += 1;
        }
        break;
      case 'reverb':
      case 'delay':
      case 'soft_saturation':
        if (Math.abs(Number(p.mix) || 0) > 0.2) count += 1;
        break;
      case 'parametric_eq':
        if (
          Math.abs(Number(p.b1GainDb) || 0) > 0.05 ||
          Math.abs(Number(p.b2GainDb) || 0) > 0.05 ||
          Math.abs(Number(p.b3GainDb) || 0) > 0.05 ||
          Math.abs(Number(p.b4GainDb) || 0) > 0.05
        ) {
          count += 1;
        }
        break;
      case 'compressor':
        if (
          Math.abs((Number(p.ratio) || 1) - 1) > 0.05 ||
          Math.abs(Number(p.makeupGainDb) || 0) > 0.05
        ) {
          count += 1;
        }
        break;
      case 'de_esser':
        if (Math.abs(Number(p.maxReductionDb) || 0) > 0.1) count += 1;
        break;
      case 'gain':
        if (Math.abs(Number(p.gainDb) || 0) > 0.05) count += 1;
        break;
    }
  }
  return count;
}

/**
 * Proportionally scales active character-shaping DSP modules against their neutral
 * values (`0%` = transparent/dry relative to those effects, `100%` = baseline mix).
 * Leaves `time_stretch`, `pitch_shift`, `formant_shift`, cleanup `filters`, and safety `limiter` untouched.
 */
function scaleEffectChainIntensity(
  baseChain: EffectChainConfig,
  intensityPct: number,
): EffectChainConfig {
  const k = clamp(intensityPct / 100, 0, 1);
  const cloned = cloneEffectChainConfig(baseChain);
  return {
    version: 1,
    modules: cloned.modules.map((mod) => {
      if (!mod.enabled || mod.availability !== 'implemented') return mod;
      if (!SCALABLE_MACRO_TYPES.has(mod.type)) return mod;
      const p = { ...mod.params };
      switch (mod.type) {
        case 'warmth':
          p.amount = Number(((Number(p.amount) || 0) * k).toFixed(0));
          p.harmonicDrive = Number(((Number(p.harmonicDrive) || 0) * k).toFixed(0));
          break;
        case 'vocal_presence':
          p.amount = Number(((Number(p.amount) || 0) * k).toFixed(0));
          p.airDb = Number(((Number(p.airDb) || 0) * k).toFixed(1));
          break;
        case 'reverb':
        case 'delay':
        case 'soft_saturation':
          p.mix = Number(((Number(p.mix) || 0) * k).toFixed(0));
          break;
        case 'parametric_eq':
          p.b1GainDb = Number(((Number(p.b1GainDb) || 0) * k).toFixed(1));
          p.b2GainDb = Number(((Number(p.b2GainDb) || 0) * k).toFixed(1));
          p.b3GainDb = Number(((Number(p.b3GainDb) || 0) * k).toFixed(1));
          p.b4GainDb = Number(((Number(p.b4GainDb) || 0) * k).toFixed(1));
          break;
        case 'compressor': {
          const baseRatio = Math.max(1, Number(p.ratio) || 1);
          p.ratio = Number((1 + (baseRatio - 1) * k).toFixed(1));
          p.thresholdDb = Number(((Number(p.thresholdDb) || 0) * k).toFixed(1));
          p.makeupGainDb = Number(((Number(p.makeupGainDb) || 0) * k).toFixed(1));
          break;
        }
        case 'de_esser':
          p.maxReductionDb = Number(((Number(p.maxReductionDb) || 0) * k).toFixed(1));
          break;
        case 'gain':
          p.gainDb = Number(((Number(p.gainDb) || 0) * k).toFixed(1));
          break;
      }
      return { ...mod, params: p };
    }),
  };
}

/**
 * Calm, Plain-Language Two-Level Voice Designer Workspace (`Diseñar voz`).
 *
 * - **Header Row:** Title, target context, Preset dropdown, `Importar audio` link,
 *   unmistakable click-free **`Original` | `Procesada`** comparison switch, and
 *   **`Guardar identidad`** button (honestly distinguishing DSP chains from neural models).
 * - **Nivel esencial (expanded by default):** 7 clean horizontal `PrecisionSlider`s
 *   (NO rotary knobs!) bound strictly to distinct, real, existing DSP parameters with
 *   jargon-free Spanish tooltips via `StudioTooltip` / `InfoHint`.
 * - **Nivel avanzado (collapsed by default):** Full access to all 15 modules (each
 *   collapsed individually by default, drag-and-drop reorderable, horizontal sliders +
 *   interactive EQ/Dynamics/Saturation graphs, honest disabled Formantes extension),
 *   live `A / B` snapshot comparison, and collapsible real-time monitoring.
 */
export const VoiceDesignerWorkspace: React.FC<VoiceDesignerWorkspaceProps> = ({
  activeBlockTitle,
  activeTargetLabel,
  activeClip,
  chain,
  activeSlot,
  globalBypass,
  paritySummary,
  isPlaying,
  selectionRange,
  presets,
  presetFolders,
  activePresetId,
  onSelectSlot,
  onCopySlot,
  onUpdateModuleParams,
  onApplyChain,
  onToggleModule,
  onReorderModule,
  onResetModule,
  onResetChain,
  onToggleGlobalBypass,
  onPreviewFragment,
  onClearSelection,
  onTriggerImportAudio,
  onApplyPreset,
  onSavePreset,
  onSaveIdentityPreset,
  effectPresets = EMPTY_EFFECT_PRESETS,
  onApplyEffectPreset,
  onSaveEffectPreset,
  onOpenPresetManager,
  waveformStrip,
}) => {
  const { locale, t, tr, formatNumber } = useI18n();
  const fmt1 = (v: number) =>
    formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const fmt2 = (v: number) =>
    formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sortedModules = useMemo(() => getSortedModules(chain), [chain]);

  // Progressive disclosure state: Essential expanded by default, Advanced & every module collapsed by default
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [expandedModuleIds, setExpandedModuleIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [showMonitorPanel, setShowMonitorPanel] = useState(false);
  const [selectedEqBand, setSelectedEqBand] = useState<number>(2);

  // Drag-and-drop reorder state for Advanced modules
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  // Save Vocal Identity popover/panel state
  const [showSaveIdentity, setShowSaveIdentity] = useState(false);
  const [identityName, setIdentityName] = useState('');
  const [identityFolder, setIdentityFolder] = useState(() =>
    tr('Identidades DSP', 'DSP Identities', '声音配置预设', 'DSP プリセット', 'DSP 프리셋', 'Профили DSP'),
  );
  const [identityTags, setIdentityTags] = useState('');
  const [identityDesc, setIdentityDesc] = useState('');
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const savePopoverRef = useRef<HTMLDivElement>(null);
  const saveTriggerRef = useRef<HTMLButtonElement>(null);
  const saveCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (saveCloseTimerRef.current !== null) {
        window.clearTimeout(saveCloseTimerRef.current);
      }
    };
  }, []);

  // Inline Save individual Effect Preset state inside Advanced modules
  const [savingEffectModuleId, setSavingEffectModuleId] = useState<string | null>(null);
  const [effectPresetDraftName, setEffectPresetDraftName] = useState('');

  // Honest real macro scaling baseline for `Intensidad de procesamiento`
  const [intensityPct, setIntensityPct] = useState<number>(100);
  const baselineChainRef = useRef<EffectChainConfig>(cloneEffectChainConfig(chain));
  const isScalingMacroRef = useRef(false);
  const lastExternalChainRef = useRef<EffectChainConfig>(chain);

  // Sync baseline when chain changes externally (preset change, individual slider, A/B switch, reset)
  useEffect(() => {
    if (isScalingMacroRef.current) {
      isScalingMacroRef.current = false;
      lastExternalChainRef.current = chain;
      return;
    }
    if (lastExternalChainRef.current !== chain) {
      lastExternalChainRef.current = chain;
      baselineChainRef.current = cloneEffectChainConfig(chain);
      setIntensityPct(100);
    }
  }, [chain]);

  // Close Save Identity popover on Escape or outside click (with focus restoration)
  useEffect(() => {
    if (!showSaveIdentity) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setShowSaveIdentity(false);
        requestAnimationFrame(() => saveTriggerRef.current?.focus());
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-save-identity-toggle="true"]')) return;
      if (
        savePopoverRef.current &&
        !savePopoverRef.current.contains(e.target as Node)
      ) {
        setShowSaveIdentity(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    const timer = window.setTimeout(() => {
      window.addEventListener('pointerdown', onPointerDown, true);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [showSaveIdentity]);

  // Live De-esser sibilance reduction bar ref (60 FPS, zero React re-renders)
  const deEsserGrBarRef = useRef<HTMLDivElement>(null);
  const deEsserGrTextRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!showAdvanced || !isPlaying) return;
    const audioCore = getAudioCore();
    let rafId = 0;
    const tick = () => {
      const tel = audioCore.transport.getEffectsTelemetry();
      if (deEsserGrBarRef.current) {
        const pct = clamp((Math.abs(tel.deEsserReductionDb) / 18) * 100, 0, 100);
        deEsserGrBarRef.current.style.width = `${pct.toFixed(1)}%`;
      }
      if (deEsserGrTextRef.current) {
        deEsserGrTextRef.current.textContent = `${new Intl.NumberFormat(locale, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }).format(tel.deEsserReductionDb)} dB`;
      }
      rafId = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [showAdvanced, isPlaying, locale]);

  // --- ESSENTIAL MODULE LOOKUPS (STRICTLY DISTINCT REAL DSP PARAMETERS) ---
  const tsMod = getModuleByType(chain, 'time_stretch');
  const psMod = getModuleByType(chain, 'pitch_shift');
  const revMod = getModuleByType(chain, 'reverb');
  const warmMod = getModuleByType(chain, 'warmth');
  const presMod = getModuleByType(chain, 'vocal_presence');
  const eqMod = getModuleByType(chain, 'parametric_eq');

  const speedValue =
    tsMod && tsMod.enabled
      ? clamp(Number(tsMod.params.speedFactor) || 1, 0.5, 2.0)
      : 1.0;
  const pitchValue =
    psMod && psMod.enabled
      ? clamp(Number(psMod.params.semitones) || 0, -12, 12)
      : 0;
  const depthValue =
    revMod && revMod.enabled
      ? clamp(Number(revMod.params.mix) || 0, 0, 100)
      : 0;
  const warmthValue =
    warmMod && warmMod.enabled
      ? clamp(Number(warmMod.params.amount) || 0, 0, 100)
      : 0;
  const clarityValue =
    presMod && presMod.enabled
      ? clamp(Number(presMod.params.airDb) || 0, 0, 9)
      : 0;
  const presenceValue =
    presMod && presMod.enabled
      ? clamp(Number(presMod.params.amount) || 0, 0, 100)
      : 0;

  const activeScalableCount = useMemo(
    () =>
      countActiveScalableEffects(
        isScalingMacroRef.current ? baselineChainRef.current : chain,
      ),
    [chain],
  );

  // Atomic module updater (supports enabling/disabling automatically when moving Essential sliders)
  const applyModuleUpdate = (
    mod: EffectModuleInstance | undefined,
    enabled: boolean,
    paramPatch: Partial<EffectModuleParams>,
    undoLabel: string,
  ) => {
    if (!mod || mod.availability === 'extension_only') return;
    if (onApplyChain) {
      const nextChain: EffectChainConfig = {
        version: 1,
        modules: chain.modules.map((m) => {
          if (m.id !== mod.id) return m;
          const merged: EffectModuleParams = { ...m.params };
          for (const [k, v] of Object.entries(paramPatch)) {
            if (v !== undefined) merged[k] = v;
          }
          return { ...m, enabled, params: merged };
        }),
      };
      onApplyChain(nextChain, undoLabel);
      return;
    }
    if (mod.enabled !== enabled) {
      onToggleModule(mod.id, enabled);
    }
    onUpdateModuleParams(mod.id, paramPatch);
  };

  const handleEssentialSpeed = (nextSpeed: number) => {
    const clean = clamp(Number(nextSpeed.toFixed(2)), 0.5, 2.0);
    const shouldEnable = Math.abs(clean - 1.0) >= 0.005;
    applyModuleUpdate(tsMod, shouldEnable, { speedFactor: clean }, 'Ajustar velocidad');
  };

  const handleEssentialPitch = (nextSemitones: number) => {
    const clean = clamp(Number(nextSemitones.toFixed(1)), -12, 12);
    const existingCents = Number(psMod?.params.cents) || 0;
    const shouldEnable = Math.abs(clean) >= 0.05 || Math.abs(existingCents) >= 1;
    applyModuleUpdate(psMod, shouldEnable, { semitones: clean }, 'Ajustar tono');
  };

  const handleEssentialDepth = (nextMix: number) => {
    const clean = Math.round(clamp(nextMix, 0, 100));
    applyModuleUpdate(revMod, clean > 0, { mix: clean }, 'Ajustar profundidad');
  };

  const handleEssentialWarmth = (nextAmount: number) => {
    const clean = Math.round(clamp(nextAmount, 0, 100));
    applyModuleUpdate(warmMod, clean > 0, { amount: clean }, 'Ajustar calidez');
  };

  const handleEssentialClarity = (nextAirDb: number) => {
    const clean = clamp(Number(nextAirDb.toFixed(1)), 0, 9);
    const curAmount = presMod?.enabled ? Number(presMod.params.amount) || 0 : 0;
    const shouldEnable = clean > 0 || curAmount > 0;
    const patch: Partial<EffectModuleParams> = presMod?.enabled
      ? { airDb: clean }
      : { airDb: clean, amount: 0 };
    applyModuleUpdate(presMod, shouldEnable, patch, 'Ajustar claridad');
  };

  const handleEssentialPresence = (nextAmount: number) => {
    const clean = Math.round(clamp(nextAmount, 0, 100));
    const curAir = presMod?.enabled ? Number(presMod.params.airDb) || 0 : 0;
    const shouldEnable = clean > 0 || curAir > 0;
    const patch: Partial<EffectModuleParams> = presMod?.enabled
      ? { amount: clean }
      : { amount: clean, airDb: 0 };
    applyModuleUpdate(presMod, shouldEnable, patch, 'Ajustar presencia');
  };

  const handleEssentialIntensity = (nextPct: number) => {
    const clean = Math.round(clamp(nextPct, 0, 100));
    if (activeScalableCount === 0) return;
    setIntensityPct(clean);
    const scaled = scaleEffectChainIntensity(baselineChainRef.current, clean);
    isScalingMacroRef.current = true;
    if (onApplyChain) {
      onApplyChain(scaled, 'Ajustar intensidad de procesamiento');
    } else {
      for (const sm of scaled.modules) {
        if (!SCALABLE_MACRO_TYPES.has(sm.type) || !sm.enabled) continue;
        onUpdateModuleParams(sm.id, sm.params);
      }
    }
  };

  const handleResetEssential = () => {
    onResetChain();
    setIntensityPct(100);
    gameAudio.playCrispClick();
  };

  const handleSwitchOriginalProcessed = (wantOriginal: boolean) => {
    if (wantOriginal !== globalBypass) {
      onToggleGlobalBypass();
      gameAudio.playCrispClick();
    }
  };

  const handleOpenSaveIdentity = () => {
    const baseName = activeBlockTitle
      ? `${tr('Identidad', 'Identity', '声音配置', '声の設定', '음성 설정', 'Профиль')} · ${activeBlockTitle.replace(/^FX (Clip|Pista|Track) · /, '')}`
      : tr('Mi identidad DSP', 'My DSP Identity', '我的声音配置', 'マイ DSP 設定', '내 DSP 설정', 'Мой профиль DSP');
    setIdentityName(baseName.slice(0, 60));
    setIdentityTags('');
    setIdentityDesc('');
    setSaveFeedback(null);
    setShowSaveIdentity((v) => !v);
    gameAudio.playCrispClick();
  };

  const handleConfirmSaveIdentity = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName =
      identityName.trim() || tr('Identidad DSP personalizada', 'Custom DSP Identity');
    const cleanFolder =
      identityFolder.trim() || tr('Identidades DSP', 'DSP Identities');
    const cleanTags = identityTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const cleanDesc =
      identityDesc.trim() ||
      tr(
        'Cadena de procesamiento vocal guardada desde Diseñar voz (no es un modelo neuronal).',
        'Vocal processing chain saved from Design Voice (not a neural model).',
      );

    if (onSaveIdentityPreset) {
      onSaveIdentityPreset({
        name: cleanName,
        folder: cleanFolder,
        tags: cleanTags.length > 0 ? cleanTags : ['dsp', 'identity'],
        description: cleanDesc,
      });
    } else {
      onSavePreset(cleanName);
    }
    setSaveFeedback(
      tr(
        `Identidad «${cleanName}» guardada en «${cleanFolder}».`,
        `Identity "${cleanName}" saved to "${cleanFolder}".`,
      ),
    );
    gameAudio.playConfirmSelect();
    if (saveCloseTimerRef.current !== null) {
      window.clearTimeout(saveCloseTimerRef.current);
    }
    saveCloseTimerRef.current = window.setTimeout(() => {
      saveCloseTimerRef.current = null;
      setShowSaveIdentity(false);
      setSaveFeedback(null);
      requestAnimationFrame(() => saveTriggerRef.current?.focus());
    }, 1100);
  };

  const availableFolders = useMemo(() => {
    const merged = new Set<string>(DEFAULT_IDENTITY_FOLDERS);
    for (const f of presetFolders ?? []) {
      if (f.trim()) merged.add(f.trim());
    }
    return Array.from(merged);
  }, [presetFolders]);

  const toggleModuleExpanded = (modId: string) => {
    setExpandedModuleIds((prev) => {
      const next = new Set(prev);
      if (next.has(modId)) next.delete(modId);
      else next.add(modId);
      return next;
    });
    gameAudio.playCrispClick();
  };

  const activeAdvancedCount = sortedModules.filter(
    (m) => m.enabled && m.availability === 'implemented',
  ).length;

  const targetDescriptor = activeTargetLabel
    ? activeTargetLabel
    : activeClip
      ? `${activeBlockTitle} · ${fmt1(activeClip.durationSec)} s`
      : activeBlockTitle || tr('Sin audio cargado', 'No audio loaded');

  // --- ADVANCED MODULE CONTROL BODY (Horizontal PrecisionSliders, Zero Rotary Knob Spam!) ---
  const renderAdvancedModuleControls = (mod: EffectModuleInstance) => {
    const def = EFFECT_MODULE_DEFINITIONS[mod.type];
    const p = mod.params;
    const d = def.defaultParams;
    const isExtension = mod.availability === 'extension_only';
    const disabled = !mod.enabled || isExtension;
    const setParam = (key: string, val: number | string | boolean) => {
      if (isExtension) return;
      onUpdateModuleParams(mod.id, { [key]: val });
    };

    switch (mod.type) {
      case 'parametric_eq': {
        const bandLabels = [
          'Banda 1 · Graves',
          'Banda 2 · Medios-graves',
          'Banda 3 · Medios-agudos',
          'Banda 4 · Agudos',
        ];
        const b = selectedEqBand + 1;
        const bEnabled = Boolean(p[`b${b}Enabled`]);
        const bType = String(p[`b${b}Type`] ?? 'peaking');
        return (
          <div className="flex flex-col gap-4">
            <EqResponseGraph
              chain={chain}
              selectedBandIndex={selectedEqBand}
              onSelectBand={setSelectedEqBand}
              onUpdateEqBand={(bIdx, patch) => {
                const bn = bIdx + 1;
                const next: Partial<EffectModuleParams> = {};
                if (patch.freqHz !== undefined) next[`b${bn}FreqHz`] = patch.freqHz;
                if (patch.gainDb !== undefined) next[`b${bn}GainDb`] = patch.gainDb;
                if (patch.q !== undefined) next[`b${bn}Q`] = patch.q;
                onUpdateModuleParams(mod.id, next);
              }}
              isPlaying={isPlaying}
            />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {bandLabels.map((label, i) => {
                const bn = i + 1;
                const active = selectedEqBand === i;
                const on = Boolean(p[`b${bn}Enabled`]);
                const f = Math.round(Number(p[`b${bn}FreqHz`]) || 1000);
                const g = Number(p[`b${bn}GainDb`]) || 0;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setSelectedEqBand(i);
                      gameAudio.playCrispClick();
                    }}
                    className="rounded-[6px] border px-2.5 py-2 text-left transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--vf-accent-soft)' : 'var(--vf-bg-primary)',
                      borderColor: active ? 'var(--vf-accent)' : 'var(--vf-border-subtle)',
                      opacity: on ? 1 : 0.6,
                    }}
                  >
                    <div className="text-[12px] font-medium truncate" style={{ color: 'var(--vf-text-primary)' }}>
                      {label}
                    </div>
                    <div className="text-[11px] font-mono" style={{ color: 'var(--vf-text-secondary)' }}>
                      {formatFreqPlain(f, locale)} · {g > 0 ? `+${fmt1(g)}` : fmt1(g)} dB
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 text-[13px] font-medium cursor-pointer" style={{ color: 'var(--vf-text-primary)' }}>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={bEnabled}
                  onChange={(e) => {
                    setParam(`b${b}Enabled`, e.target.checked);
                    gameAudio.playCrispClick();
                  }}
                  style={{ accentColor: THEME.accentPrimary }}
                />
                <span>Activar {bandLabels[selectedEqBand].toLowerCase()}</span>
              </label>

              {(b === 1 || b === 4) && (
                <div className="flex items-center gap-1">
                  {(b === 1
                    ? [
                        { id: 'lowshelf', label: 'Repisa (todos los graves)' },
                        { id: 'peaking', label: 'Campana (zona concreta)' },
                      ]
                    : [
                        { id: 'highshelf', label: 'Repisa (todos los agudos)' },
                        { id: 'peaking', label: 'Campana (zona concreta)' },
                      ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={disabled || !bEnabled}
                      onClick={() => {
                        setParam(`b${b}Type`, opt.id);
                        gameAudio.playCrispClick();
                      }}
                      className="px-2.5 py-1 rounded-[4px] text-[12px] disabled:opacity-40 cursor-pointer"
                      style={{
                        backgroundColor: bType === opt.id ? 'var(--vf-accent-soft)' : 'transparent',
                        color: bType === opt.id ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-3">
              <PrecisionSlider
                label="Frecuencia"
                value={Number(p[`b${b}FreqHz`]) || 1000}
                min={30}
                max={18000}
                step={10}
                defaultValue={Number(d[`b${b}FreqHz`])}
                unit="Hz"
                precision={0}
                disabled={disabled || !bEnabled}
                tooltip="Elige qué zona de la voz afecta esta banda (valores bajos = graves, altos = agudos). Se mide en hercios (Hz)."
                onChange={(v) => setParam(`b${b}FreqHz`, v)}
              />
              <PrecisionSlider
                label="Volumen de la banda"
                value={Number(p[`b${b}GainDb`]) || 0}
                min={-18}
                max={18}
                step={0.1}
                defaultValue={Number(d[`b${b}GainDb`])}
                unit="dB"
                bipolar
                disabled={disabled || !bEnabled}
                tooltip="Sube o baja la fuerza de esta zona de frecuencias. Se mide en decibelios (dB), la unidad de intensidad."
                onChange={(v) => setParam(`b${b}GainDb`, v)}
              />
              <PrecisionSlider
                label="Anchura de la curva (Q)"
                value={Number(p[`b${b}Q`]) || 1.0}
                min={0.3}
                max={12.0}
                step={0.05}
                defaultValue={Number(d[`b${b}Q`])}
                precision={2}
                disabled={disabled || !bEnabled}
                tooltip="Factor Q: valores bajos afectan una zona amplia y suave; valores altos ajustan un punto muy estrecho y preciso."
                onChange={(v) => setParam(`b${b}Q`, v)}
              />
            </div>
          </div>
        );
      }

      case 'compressor':
        return (
          <div className="flex flex-col gap-4">
            <DynamicsCurveGraph
              mode="compressor"
              thresholdDb={Number(p.thresholdDb) || -18}
              ratio={Number(p.ratio) || 3.5}
              kneeDb={Number(p.kneeDb) || 12}
              makeupGainDb={Number(p.makeupGainDb) || 0}
              isPlaying={isPlaying}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
              <PrecisionSlider
                label="Umbral"
                value={Number(p.thresholdDb) || -18}
                min={-60}
                max={0}
                step={0.5}
                defaultValue={Number(d.thresholdDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Nivel en decibelios (dB) a partir del cual el compresor empieza a suavizar las partes más fuertes."
                onChange={(v) => setParam('thresholdDb', v)}
              />
              <PrecisionSlider
                label="Relación"
                value={Number(p.ratio) || 3.5}
                min={1}
                max={20}
                step={0.1}
                defaultValue={Number(d.ratio)}
                unit=":1"
                disabled={disabled}
                tooltip="Indica con qué firmeza baja el volumen cuando supera el umbral (2:1 es suave; 6:1 o más es firme)."
                onChange={(v) => setParam('ratio', v)}
              />
              <PrecisionSlider
                label="Suavizado de entrada"
                value={Number(p.kneeDb) || 12}
                min={0}
                max={40}
                step={0.5}
                defaultValue={Number(d.kneeDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Suaviza el paso entre voz sin comprimir y comprimida (técnicamente llamado «rodilla» o knee, en decibelios)."
                onChange={(v) => setParam('kneeDb', v)}
              />
              <PrecisionSlider
                label="Tiempo de ataque"
                value={Number(p.attackMs) || 10}
                min={1}
                max={200}
                step={1}
                defaultValue={Number(d.attackMs)}
                unit="ms"
                precision={0}
                disabled={disabled}
                tooltip="Rapidez con la que actúa cuando sube el volumen, en milisegundos (ms: milésimas de segundo)."
                onChange={(v) => setParam('attackMs', v)}
              />
              <PrecisionSlider
                label="Tiempo de liberación"
                value={Number(p.releaseMs) || 140}
                min={30}
                max={1000}
                step={5}
                defaultValue={Number(d.releaseMs)}
                unit="ms"
                precision={0}
                disabled={disabled}
                tooltip="Tiempo en milisegundos (ms) que tarda en soltar la compresión después de un pico fuerte."
                onChange={(v) => setParam('releaseMs', v)}
              />
              <PrecisionSlider
                label="Compensación de volumen"
                value={Number(p.makeupGainDb) || 0}
                min={0}
                max={24}
                step={0.2}
                defaultValue={Number(d.makeupGainDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Recupera el volumen general en decibelios (dB) después de suavizar los picos."
                onChange={(v) => setParam('makeupGainDb', v)}
              />
            </div>
          </div>
        );

      case 'de_esser':
        return (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[12.5px]">
                <span style={{ color: 'var(--vf-text-secondary)' }}>
                  Reducción activa de sibilancia
                </span>
                <span
                  ref={deEsserGrTextRef}
                  className="font-mono font-medium"
                  style={{ color: 'var(--vf-warning)' }}
                >
                  {locale === 'es' || locale === 'ru' ? '0,0 dB' : '0.0 dB'}
                </span>
              </div>
              <div
                className="w-full h-2 rounded-full overflow-hidden"
                style={{ backgroundColor: 'var(--vf-bg-primary)' }}
              >
                <div
                  ref={deEsserGrBarRef}
                  className="h-full"
                  style={{ width: '0%', backgroundColor: 'var(--vf-warning)' }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
              <PrecisionSlider
                label="Frecuencia de eses"
                value={Number(p.freqHz) || 6500}
                min={4000}
                max={10000}
                step={50}
                defaultValue={Number(d.freqHz)}
                unit="Hz"
                precision={0}
                disabled={disabled}
                tooltip="Zona aguda donde suenan las «s» o «ch» más fuertes, medida en hercios (Hz)."
                onChange={(v) => setParam('freqHz', v)}
              />
              <PrecisionSlider
                label="Precisión de la zona (Q)"
                value={Number(p.q) || 2.8}
                min={1.0}
                max={8.0}
                step={0.1}
                defaultValue={Number(d.q)}
                precision={1}
                disabled={disabled}
                tooltip="Factor Q: valores altos se concentran solo en el silbido exacto sin afectar el brillo natural."
                onChange={(v) => setParam('q', v)}
              />
              <PrecisionSlider
                label="Umbral de activación"
                value={Number(p.thresholdDb) || -24}
                min={-45}
                max={-5}
                step={0.5}
                defaultValue={Number(d.thresholdDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Nivel en decibelios (dB) a partir del cual se empiezan a suavizar las eses."
                onChange={(v) => setParam('thresholdDb', v)}
              />
              <PrecisionSlider
                label="Reducción máxima"
                value={Number(p.maxReductionDb) || 7.5}
                min={0}
                max={18}
                step={0.5}
                defaultValue={Number(d.maxReductionDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Límite máximo en decibelios (dB) que puede bajar cada sonido sibilante fuerte."
                onChange={(v) => setParam('maxReductionDb', v)}
              />
            </div>
          </div>
        );

      case 'formant_shift':
        return (
          <div className="flex flex-col gap-3 py-2 max-w-xl">
            <div className="flex items-center gap-2">
              <span
                className="text-[12.5px] font-medium px-2 py-0.5 rounded-[4px]"
                style={{
                  backgroundColor: 'var(--vf-warning-soft)',
                  color: 'var(--vf-warning)',
                }}
              >
                {tr('Extensión deshabilitada', 'Disabled extension')}
              </span>
            </div>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--vf-text-secondary)' }}>
              {tr(
                'Permite cambiar el tamaño aparente de la garganta sin alterar el tono; aún no hay un algoritmo real instalado. Timbre TTS no simula este efecto mediante ecualización estática.',
                'Shifts perceived vocal-tract size independently of pitch; no real spectral algorithm is installed yet. Timbre TTS never fakes this effect with static EQ.',
              )}
            </p>
            <PrecisionSlider
              label={tr('Desplazamiento de formantes', 'Formant shift')}
              value={0}
              min={-6}
              max={6}
              step={0.1}
              defaultValue={0}
              unit={t('vd.semitones')}
              bipolar
              disabled
              tooltip={tr(
                'Permite cambiar el tamaño aparente de la garganta sin alterar el tono; aún no hay un algoritmo real instalado.',
                'Shifts perceived vocal-tract size independently of pitch; no real spectral algorithm is installed yet.',
              )}
              onChange={() => {}}
            />
          </div>
        );

      case 'soft_saturation': {
        const satMode: SaturationMode =
          p.mode === 'cubic' || p.mode === 'tube' ? p.mode : 'tanh';
        return (
          <div className="flex flex-col gap-4">
            <SaturationCurveGraph
              mode={satMode}
              driveDb={Number(p.driveDb) || 0}
              mix={Number(p.mix) || 0}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'tanh', label: 'Cinta cálida' },
                  { id: 'cubic', label: 'Suave y redonda' },
                  { id: 'tube', label: 'Válvula (más riqueza)' },
                ] as { id: SaturationMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setParam('mode', m.id);
                    gameAudio.playCrispClick();
                  }}
                  className="px-3 py-1.5 rounded-[5px] border text-[12.5px] font-medium disabled:opacity-40 cursor-pointer"
                  style={{
                    backgroundColor: satMode === m.id ? 'var(--vf-accent-soft)' : 'var(--vf-bg-primary)',
                    borderColor: satMode === m.id ? 'var(--vf-accent)' : 'var(--vf-border-subtle)',
                    color: satMode === m.id ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
              <PrecisionSlider
                label="Empuje armónico"
                value={Number(p.driveDb) || 0}
                min={0}
                max={24}
                step={0.2}
                defaultValue={Number(d.driveDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Intensidad con la que se satura la señal (en decibelios, dB). Valores altos añaden textura rasgada."
                onChange={(v) => setParam('driveDb', v)}
              />
              <PrecisionSlider
                label="Suavizado de agudos"
                value={Number(p.toneHz) || 9500}
                min={2000}
                max={18000}
                step={100}
                defaultValue={Number(d.toneHz)}
                unit="Hz"
                precision={0}
                disabled={disabled}
                tooltip="Recorta el brillo áspero generado por la saturación por encima de esta frecuencia en hercios (Hz)."
                onChange={(v) => setParam('toneHz', v)}
              />
              <PrecisionSlider
                label="Mezcla con la voz original"
                value={Number(p.mix) || 0}
                min={0}
                max={100}
                step={1}
                defaultValue={Number(d.mix)}
                unit="%"
                precision={0}
                disabled={disabled}
                tooltip="0% deja la voz limpia; 100% aplica toda la saturación."
                onChange={(v) => setParam('mix', v)}
              />
              <PrecisionSlider
                label="Nivel de salida"
                value={Number(p.outputDb) || 0}
                min={-12}
                max={6}
                step={0.2}
                defaultValue={Number(d.outputDb)}
                unit="dB"
                bipolar
                disabled={disabled}
                tooltip="Ajusta el volumen final de este módulo en decibelios (dB) para compensar la ganancia extra."
                onChange={(v) => setParam('outputDb', v)}
              />
            </div>
          </div>
        );
      }

      case 'reverb':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
            <PrecisionSlider
              label="Retardo inicial"
              value={Number(p.preDelayMs) || 18}
              min={0}
              max={120}
              step={1}
              defaultValue={Number(d.preDelayMs)}
              unit="ms"
              precision={0}
              disabled={disabled}
              tooltip="Pequeña pausa en milisegundos (ms) antes de que empiece la reverberación para mantener cada palabra nítida."
              onChange={(v) => setParam('preDelayMs', v)}
            />
            <PrecisionSlider
              label="Duración de la cola"
              value={Number(p.decaySec) || 1.35}
              min={0.2}
              max={6.0}
              step={0.05}
              defaultValue={Number(d.decaySec)}
              unit="s"
              precision={2}
              disabled={disabled}
              tooltip="Tiempo en segundos que tarda en apagarse el eco ambiental de la sala."
              onChange={(v) => setParam('decaySec', v)}
            />
            <PrecisionSlider
              label="Amortiguación de agudos"
              value={Number(p.dampingHz) || 5800}
              min={1000}
              max={14000}
              step={100}
              defaultValue={Number(d.dampingHz)}
              unit="Hz"
              precision={0}
              disabled={disabled}
              tooltip="Valores bajos simulan una sala cálida y con alfombras; valores altos una sala dura y brillante (en hercios, Hz)."
              onChange={(v) => setParam('dampingHz', v)}
            />
            <PrecisionSlider
              label="Tamaño de la sala"
              value={Number(p.roomSize) || 48}
              min={0}
              max={100}
              step={1}
              defaultValue={Number(d.roomSize)}
              unit="%"
              precision={0}
              disabled={disabled}
              tooltip="Controla si el espacio suena íntimo y pequeño o amplio y abierto."
              onChange={(v) => setParam('roomSize', v)}
            />
            <PrecisionSlider
              label="Mezcla de espacio"
              value={Number(p.mix) || 20}
              min={0}
              max={100}
              step={1}
              defaultValue={Number(d.mix)}
              unit="%"
              precision={0}
              disabled={disabled}
              tooltip="Cantidad de reverberación añadida a la voz original."
              onChange={(v) => setParam('mix', v)}
            />
          </div>
        );

      case 'delay':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
            <PrecisionSlider
              label="Tiempo de repetición"
              value={Number(p.timeMs) || 240}
              min={10}
              max={1000}
              step={5}
              defaultValue={Number(d.timeMs)}
              unit="ms"
              precision={0}
              disabled={disabled}
              tooltip="Distancia entre la voz original y su eco en milisegundos (ms: milésimas de segundo)."
              onChange={(v) => setParam('timeMs', v)}
            />
            <PrecisionSlider
              label="Repeticiones (realimentación)"
              value={Number(p.feedback) || 28}
              min={0}
              max={85}
              step={1}
              defaultValue={Number(d.feedback)}
              unit="%"
              precision={0}
              disabled={disabled}
              tooltip="Porcentaje del eco que vuelve a repetirse antes de apagarse."
              onChange={(v) => setParam('feedback', v)}
            />
            <PrecisionSlider
              label="Corte de graves del eco"
              value={Number(p.lowCutHz) || 180}
              min={40}
              max={800}
              step={10}
              defaultValue={Number(d.lowCutHz)}
              unit="Hz"
              precision={0}
              disabled={disabled}
              tooltip="Evita que las repeticiones acumulen graves pesados (en hercios, Hz)."
              onChange={(v) => setParam('lowCutHz', v)}
            />
            <PrecisionSlider
              label="Corte de agudos del eco"
              value={Number(p.highCutHz) || 4800}
              min={1200}
              max={16000}
              step={100}
              defaultValue={Number(d.highCutHz)}
              unit="Hz"
              precision={0}
              disabled={disabled}
              tooltip="Hace que cada repetición suene ligeramente más suave y lejana (en hercios, Hz)."
              onChange={(v) => setParam('highCutHz', v)}
            />
            <PrecisionSlider
              label="Mezcla de eco"
              value={Number(p.mix) || 22}
              min={0}
              max={100}
              step={1}
              defaultValue={Number(d.mix)}
              unit="%"
              precision={0}
              disabled={disabled}
              tooltip="Volumen relativo del eco respecto a la voz original."
              onChange={(v) => setParam('mix', v)}
            />
          </div>
        );

      case 'limiter':
        return (
          <div className="flex flex-col gap-4">
            <DynamicsCurveGraph
              mode="limiter"
              ceilingDb={Number(p.ceilingDb) || -0.5}
              inputDriveDb={Number(p.inputDriveDb) || 0}
              isPlaying={isPlaying}
            />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-3">
              <PrecisionSlider
                label="Techo máximo"
                value={Number(p.ceilingDb) || -0.5}
                min={-6.0}
                max={-0.1}
                step={0.1}
                defaultValue={Number(d.ceilingDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Nivel máximo permitido en decibelios (dBFS: relativo al máximo digital de 0 dB) para evitar distorsión."
                onChange={(v) => setParam('ceilingDb', v)}
              />
              <PrecisionSlider
                label="Empuje de entrada"
                value={Number(p.inputDriveDb) || 0}
                min={0}
                max={12}
                step={0.1}
                defaultValue={Number(d.inputDriveDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Sube el volumen general antes del techo máximo para ganar fuerza sin saturar (en decibelios, dB)."
                onChange={(v) => setParam('inputDriveDb', v)}
              />
              <PrecisionSlider
                label="Tiempo de recuperación"
                value={Number(p.releaseMs) || 65}
                min={10}
                max={300}
                step={5}
                defaultValue={Number(d.releaseMs)}
                unit="ms"
                precision={0}
                disabled={disabled}
                tooltip="Rapidez en milisegundos (ms) con la que vuelve al volumen normal tras contener un pico."
                onChange={(v) => setParam('releaseMs', v)}
              />
            </div>
          </div>
        );

      case 'filters':
        return (
          <div className="flex flex-col gap-4">
            <EqResponseGraph
              chain={chain}
              selectedBandIndex={selectedEqBand}
              onSelectBand={setSelectedEqBand}
              onUpdateEqBand={(bIdx, patch) => {
                if (!eqMod) return;
                const b = bIdx + 1;
                const next: Partial<EffectModuleParams> = {};
                if (patch.freqHz !== undefined) next[`b${b}FreqHz`] = patch.freqHz;
                if (patch.gainDb !== undefined) next[`b${b}GainDb`] = patch.gainDb;
                if (patch.q !== undefined) next[`b${b}Q`] = patch.q;
                onUpdateModuleParams(eqMod.id, next);
              }}
              isPlaying={isPlaying}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Corte de graves (paso alto) */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-[13px] font-medium cursor-pointer" style={{ color: 'var(--vf-text-primary)' }}>
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={Boolean(p.hpfEnabled)}
                      onChange={(e) => {
                        setParam('hpfEnabled', e.target.checked);
                        gameAudio.playCrispClick();
                      }}
                      style={{ accentColor: THEME.accentPrimary }}
                    />
                    <span>Filtro de graves (HPF)</span>
                    <InfoHint
                      content="Elimina ruidos muy graves (golpes de mesa, aire o zumbidos) dejando pasar la voz natural."
                      size={13}
                    />
                  </label>
                  <div className="flex items-center gap-1">
                    {([12, 24] as const).map((slope) => (
                      <button
                        key={slope}
                        type="button"
                        disabled={disabled || !Boolean(p.hpfEnabled)}
                        onClick={() => {
                          setParam('hpfSlope', slope);
                          gameAudio.playCrispClick();
                        }}
                        className="px-2 py-0.5 rounded-[4px] text-[11.5px] font-mono disabled:opacity-40 cursor-pointer"
                        title={`Pendiente de ${slope} decibelios por octava (${slope === 24 ? 'corte más brusco' : 'corte más suave'})`}
                        style={{
                          backgroundColor: Number(p.hpfSlope) === slope ? 'var(--vf-accent-soft)' : 'transparent',
                          color: Number(p.hpfSlope) === slope ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                        }}
                      >
                        {slope === 12 ? 'Suave' : 'Fuerte'}
                      </button>
                    ))}
                  </div>
                </div>
                <PrecisionSlider
                  label="Frecuencia de corte"
                  value={Number(p.hpfFreqHz) || 80}
                  min={20}
                  max={500}
                  step={1}
                  defaultValue={Number(d.hpfFreqHz)}
                  unit="Hz"
                  precision={0}
                  disabled={disabled || !Boolean(p.hpfEnabled)}
                  tooltip="Recorta todo lo que esté por debajo de esta frecuencia en hercios (Hz). Para voces suele funcionar bien entre 70 y 110 Hz."
                  onChange={(v) => setParam('hpfFreqHz', v)}
                />
                <PrecisionSlider
                  label="Resonancia (Q)"
                  value={Number(p.hpfQ) || 0.71}
                  min={0.5}
                  max={4.0}
                  step={0.05}
                  defaultValue={Number(d.hpfQ)}
                  precision={2}
                  disabled={disabled || !Boolean(p.hpfEnabled)}
                  tooltip="Factor Q: controla si el borde del corte es totalmente plano (0,71) o resalta ligeramente esa frecuencia."
                  onChange={(v) => setParam('hpfQ', v)}
                />
              </div>

              {/* Corte de agudos (paso bajo) */}
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-[13px] font-medium cursor-pointer" style={{ color: 'var(--vf-text-primary)' }}>
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={Boolean(p.lpfEnabled)}
                      onChange={(e) => {
                        setParam('lpfEnabled', e.target.checked);
                        gameAudio.playCrispClick();
                      }}
                      style={{ accentColor: THEME.accentPrimary }}
                    />
                    <span>Filtro de agudos (LPF)</span>
                    <InfoHint
                      content="Suaviza o recorta frecuencias muy agudas innecesarias (siseo digital o ruido de fondo agudo)."
                      size={13}
                    />
                  </label>
                  <div className="flex items-center gap-1">
                    {([12, 24] as const).map((slope) => (
                      <button
                        key={slope}
                        type="button"
                        disabled={disabled || !Boolean(p.lpfEnabled)}
                        onClick={() => {
                          setParam('lpfSlope', slope);
                          gameAudio.playCrispClick();
                        }}
                        className="px-2 py-0.5 rounded-[4px] text-[11.5px] font-mono disabled:opacity-40 cursor-pointer"
                        title={`Pendiente de ${slope} decibelios por octava (${slope === 24 ? 'corte más brusco' : 'corte más suave'})`}
                        style={{
                          backgroundColor: Number(p.lpfSlope) === slope ? 'var(--vf-accent-soft)' : 'transparent',
                          color: Number(p.lpfSlope) === slope ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                        }}
                      >
                        {slope === 12 ? 'Suave' : 'Fuerte'}
                      </button>
                    ))}
                  </div>
                </div>
                <PrecisionSlider
                  label="Frecuencia de corte"
                  value={Number(p.lpfFreqHz) || 16000}
                  min={2000}
                  max={20000}
                  step={50}
                  defaultValue={Number(d.lpfFreqHz)}
                  unit="Hz"
                  precision={0}
                  disabled={disabled || !Boolean(p.lpfEnabled)}
                  tooltip="Recorta todo lo que esté por encima de esta frecuencia en hercios (Hz). Bajarla hace la voz más opaca o distante."
                  onChange={(v) => setParam('lpfFreqHz', v)}
                />
                <PrecisionSlider
                  label="Resonancia (Q)"
                  value={Number(p.lpfQ) || 0.71}
                  min={0.5}
                  max={4.0}
                  step={0.05}
                  defaultValue={Number(d.lpfQ)}
                  precision={2}
                  disabled={disabled || !Boolean(p.lpfEnabled)}
                  tooltip="Factor Q: controla si la caída en los agudos es plana (0,71) o resalta ligeramente la frecuencia de corte."
                  onChange={(v) => setParam('lpfQ', v)}
                />
              </div>
            </div>
          </div>
        );

      case 'noise_gate':
        return (
          <div className="flex flex-col gap-4">
            <DynamicsCurveGraph
              mode="noise_gate"
              thresholdDb={Number(p.thresholdDb) || -45}
              rangeDb={Number(p.rangeDb) || -36}
              isPlaying={isPlaying}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
              <PrecisionSlider
                label="Umbral de silencio"
                value={Number(p.thresholdDb) || -45}
                min={-80}
                max={-10}
                step={0.5}
                defaultValue={Number(d.thresholdDb)}
                unit="dB"
                disabled={disabled}
                tooltip="Todo sonido más bajo que este nivel en decibelios (dB) se atenúa durante las pausas."
                onChange={(v) => setParam('thresholdDb', v)}
              />
              <PrecisionSlider
                label="Apertura (ataque)"
                value={Number(p.attackMs) || 5}
                min={1}
                max={50}
                step={1}
                defaultValue={Number(d.attackMs)}
                unit="ms"
                precision={0}
                disabled={disabled}
                tooltip="Rapidez en milisegundos (ms) con la que vuelve a abrirse al empezar a hablar."
                onChange={(v) => setParam('attackMs', v)}
              />
              <PrecisionSlider
                label="Tiempo de espera"
                value={Number(p.holdMs) || 60}
                min={10}
                max={300}
                step={5}
                defaultValue={Number(d.holdMs)}
                unit="ms"
                precision={0}
                disabled={disabled}
                tooltip="Mantiene la puerta abierta esos milisegundos (ms) tras una sílaba para no cortar el final de las palabras."
                onChange={(v) => setParam('holdMs', v)}
              />
              <PrecisionSlider
                label="Cierre (liberación)"
                value={Number(p.releaseMs) || 140}
                min={20}
                max={500}
                step={5}
                defaultValue={Number(d.releaseMs)}
                unit="ms"
                precision={0}
                disabled={disabled}
                tooltip="Tiempo en milisegundos (ms) que tarda en silenciar suavemente el ruido de fondo."
                onChange={(v) => setParam('releaseMs', v)}
              />
              <PrecisionSlider
                label="Profundidad de atenuación"
                value={Number(p.rangeDb) || -36}
                min={-80}
                max={0}
                step={1}
                defaultValue={Number(d.rangeDb)}
                unit="dB"
                precision={0}
                disabled={disabled}
                tooltip="Cuántos decibelios (dB) baja el ruido en las pausas (valores muy negativos silencian casi por completo)."
                onChange={(v) => setParam('rangeDb', v)}
              />
            </div>
          </div>
        );

      case 'gain':
        return (
          <div className="flex flex-col gap-4 max-w-lg">
            <PrecisionSlider
              label="Nivel de ganancia"
              value={Number(p.gainDb) || 0}
              min={-24}
              max={24}
              step={0.1}
              defaultValue={Number(d.gainDb)}
              unit="dB"
              bipolar
              disabled={disabled}
              tooltip="Sube o baja el volumen general antes del resto de efectos, en decibelios (dB)."
              onChange={(v) => setParam('gainDb', v)}
            />
            <label
              className="flex items-center gap-2 text-[13px] cursor-pointer"
              style={{ color: 'var(--vf-text-secondary)', opacity: disabled ? 0.5 : 1 }}
            >
              <input
                type="checkbox"
                disabled={disabled}
                checked={Boolean(p.invertPhase)}
                onChange={(e) => {
                  setParam('invertPhase', e.target.checked);
                  gameAudio.playCrispClick();
                }}
                style={{ accentColor: THEME.accentPrimary }}
              />
              <span>Invertir polaridad (180°)</span>
              <InfoHint
                content="Da la vuelta a la onda sonora. Útil únicamente si combinas dos grabaciones que se cancelan entre sí."
                size={13}
              />
            </label>
          </div>
        );

      case 'time_stretch': {
        const origDur = activeClip
          ? activeClip.dryPcm.length / Math.max(1, activeClip.sampleRate)
          : 0;
        const speed = clamp(Number(p.speedFactor) || 1, 0.5, 2.0);
        const estDur = origDur > 0 ? origDur / speed : 0;
        return (
          <div className="flex flex-col gap-3 max-w-xl">
            <PrecisionSlider
              label="Factor de velocidad"
              value={speed}
              min={0.5}
              max={2.0}
              step={0.01}
              defaultValue={1.0}
              precision={2}
              formatValue={(v) => `${fmt2(v)}×`}
              disabled={disabled}
              tooltip={tr(
                'Acelera o frena el ritmo al hablar sin cambiar el tono (técnicamente: algoritmo WSOLA).',
                'Speeds up or slows down speech without changing pitch (WSOLA algorithm).',
              )}
              onChange={(v) => setParam('speedFactor', v)}
            />
            {origDur > 0 && (
              <div className="text-[12px] font-mono" style={{ color: 'var(--vf-text-secondary)' }}>
                {tr('Duración original', 'Original duration')}: {fmt2(origDur)} s · {tr('Resultante', 'Result')}: {fmt2(estDur)} s
              </div>
            )}
          </div>
        );
      }

      case 'pitch_shift':
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3 max-w-2xl">
            <PrecisionSlider
              label={tr('Semitonos', 'Semitones')}
              value={Number(p.semitones) || 0}
              min={-12}
              max={12}
              step={0.5}
              defaultValue={0}
              bipolar
              formatValue={(v) => `${v > 0 ? '+' : ''}${fmt1(v)} ${t('vd.semitones')}`}
              disabled={disabled}
              tooltip={tr(
                'Cada semitono equivale a una tecla contigua de un piano: negativo hace la voz más grave, positivo más aguda, sin cambiar la velocidad (técnicamente: algoritmo WSOLA).',
                'Each semitone equals one adjacent piano key: negative lowers pitch, positive raises pitch without changing speed (WSOLA).',
              )}
              onChange={(v) => setParam('semitones', v)}
            />
            <PrecisionSlider
              label={tr('Afinación fina', 'Fine tune')}
              value={Number(p.cents) || 0}
              min={-50}
              max={50}
              step={1}
              defaultValue={0}
              bipolar
              precision={0}
              formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)} ${t('vd.cents')}`}
              disabled={disabled}
              tooltip="Ajuste muy sutil del tono: 100 centésimas equivalen a 1 semitono."
              onChange={(v) => setParam('cents', v)}
            />
          </div>
        );

      case 'vocal_presence':
        return (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-3">
            <PrecisionSlider
              label="Presencia"
              value={Number(p.amount) || 0}
              min={0}
              max={100}
              step={1}
              defaultValue={Number(d.amount)}
              unit="%"
              precision={0}
              disabled={disabled}
              tooltip="Acerca la voz al primer plano y la ayuda a destacar sobre música o efectos de sonido."
              onChange={(v) => setParam('amount', v)}
            />
            <PrecisionSlider
              label="Frecuencia de foco"
              value={Number(p.focusFreqHz) || 3200}
              min={2200}
              max={5500}
              step={25}
              defaultValue={Number(d.focusFreqHz)}
              unit="Hz"
              precision={0}
              disabled={disabled}
              tooltip="Zona media-aguda donde se enfoca la proyección de la voz (en hercios, Hz)."
              onChange={(v) => setParam('focusFreqHz', v)}
            />
            <PrecisionSlider
              label="Claridad (aire)"
              value={Number(p.airDb) || 0}
              min={0}
              max={9}
              step={0.1}
              defaultValue={Number(d.airDb)}
              unit="dB"
              disabled={disabled}
              tooltip="Realza el brillo y la nitidez en los sonidos muy agudos (en decibelios, dB)."
              onChange={(v) => setParam('airDb', v)}
            />
          </div>
        );

      case 'warmth':
        return (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-3">
            <PrecisionSlider
              label="Calidez"
              value={Number(p.amount) || 0}
              min={0}
              max={100}
              step={1}
              defaultValue={Number(d.amount)}
              unit="%"
              precision={0}
              disabled={disabled}
              tooltip="Suaviza y redondea el timbre para que la voz suene más cercana, rica y menos fría."
              onChange={(v) => setParam('amount', v)}
            />
            <PrecisionSlider
              label="Frecuencia de cuerpo"
              value={Number(p.bodyFreqHz) || 195}
              min={110}
              max={320}
              step={5}
              defaultValue={Number(d.bodyFreqHz)}
              unit="Hz"
              precision={0}
              disabled={disabled}
              tooltip="Zona grave donde se concentra la sensación de peso y cercanía (en hercios, Hz)."
              onChange={(v) => setParam('bodyFreqHz', v)}
            />
            <PrecisionSlider
              label="Armónicos cálidos"
              value={Number(p.harmonicDrive) || 0}
              min={0}
              max={100}
              step={1}
              defaultValue={Number(d.harmonicDrive)}
              unit="%"
              precision={0}
              disabled={disabled}
              tooltip="Añade una textura analógica muy sutil que redondea el timbre vocal."
              onChange={(v) => setParam('harmonicDrive', v)}
            />
          </div>
        );
    }
  };

  return (
    <div
      className="flex flex-col flex-1 min-h-0 overflow-hidden"
      style={{ backgroundColor: 'var(--vf-bg-primary)' }}
    >
      {/* ================================================================== */}
      {/* HEADER ROW (Clean, Calm, Frameless on #181A1D)                     */}
      {/* ================================================================== */}
      <div
        className="relative px-4 sm:px-6 lg:px-8 pt-4 pb-3.5 shrink-0 border-b flex flex-col gap-3"
        style={{
          backgroundColor: 'var(--vf-bg-primary)',
          borderColor: 'var(--vf-border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 min-w-0">
          {/* Left: Clear Title + Target Label */}
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1
                className="text-[20px] sm:text-[22px] font-semibold tracking-tight leading-tight whitespace-nowrap"
                style={{ color: 'var(--vf-text-primary)' }}
              >
                {t('vd.title')}
              </h1>
              <InfoHint
                content={t('vd.titleHint')}
                side="bottom"
                size={15}
              />
            </div>
            <span
              className="text-[12.5px] truncate max-w-[320px]"
              style={{ color: 'var(--vf-text-secondary)' }}
            >
              {targetDescriptor}
            </span>
          </div>

          {/* Right: Preset dropdown + Importar audio + Original/Procesada + Guardar identidad */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
            {/* Quick Profile Selector */}
            <div className="flex items-center gap-1.5 min-w-0">
              <label
                htmlFor="vf-designer-preset-select"
                className="text-[12.5px] hidden sm:inline shrink-0"
                style={{ color: 'var(--vf-text-secondary)' }}
              >
                {t('vd.preset')}
              </label>
              <StudioTooltip
                content={t('vd.presetTooltip')}
                side="bottom"
              >
                <select
                  id="vf-designer-preset-select"
                  aria-label={t('vd.preset')}
                  value={activePresetId}
                  onChange={(e) => {
                    const chosen = presets.find((pr) => pr.id === e.target.value);
                    if (chosen) onApplyPreset(chosen);
                  }}
                  className="vf-select h-9 max-w-[180px] sm:max-w-[205px] text-[13px] cursor-pointer"
                >
                  {presets.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name}
                    </option>
                  ))}
                </select>
              </StudioTooltip>
            </div>

            {/* Compact Importar audio link */}
            <StudioTooltip
              content={t('vd.importTooltip')}
              side="bottom"
            >
              <button
                type="button"
                onClick={() => {
                  gameAudio.playCrispClick();
                  onTriggerImportAudio();
                }}
                className="h-9 px-2.5 rounded-[6px] text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors hover:bg-[var(--vf-bg-elevated)] hover:text-[var(--vf-text-primary)] cursor-pointer shrink-0"
                style={{ color: 'var(--vf-text-secondary)' }}
              >
                <Upload size={15} />
                <span>{t('vd.importAudio')}</span>
              </button>
            </StudioTooltip>

            {/* Unmistakable ORIGINAL | PROCESADA comparison toggle */}
            <StudioTooltip
              content={t('vd.compareTooltip')}
              side="bottom"
            >
              <div
                role="group"
                aria-label={t('player.compareOrigProcAria')}
                className="flex items-center h-9 rounded-[6px] p-0.5 border shrink-0"
                style={{
                  backgroundColor: 'var(--vf-bg-secondary)',
                  borderColor: 'var(--vf-border-subtle)',
                }}
              >
                <button
                  type="button"
                  aria-pressed={globalBypass}
                  onClick={() => handleSwitchOriginalProcessed(true)}
                  className="h-full px-3 rounded-[4px] text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: globalBypass
                      ? 'var(--vf-warning-soft)'
                      : 'transparent',
                    color: globalBypass
                      ? 'var(--vf-warning)'
                      : 'var(--vf-text-secondary)',
                  }}
                >
                  {t('common.original')}
                </button>
                <button
                  type="button"
                  aria-pressed={!globalBypass}
                  onClick={() => handleSwitchOriginalProcessed(false)}
                  className="h-full px-3 rounded-[4px] text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: !globalBypass
                      ? 'var(--vf-accent-soft)'
                      : 'transparent',
                    color: !globalBypass
                      ? 'var(--vf-accent)'
                      : 'var(--vf-text-secondary)',
                  }}
                >
                  {t('common.processed')}
                </button>
              </div>
            </StudioTooltip>

            {/* Primary calm sage button: Guardar identidad */}
            <button
              ref={saveTriggerRef}
              type="button"
              data-save-identity-toggle="true"
              onClick={handleOpenSaveIdentity}
              aria-expanded={showSaveIdentity}
              className="vf-btn-primary h-9 px-3.5 text-[13px] whitespace-nowrap shrink-0"
            >
              <BookmarkPlus size={16} />
              <span>{t('vd.saveIdentity')}</span>
            </button>
          </div>
        </div>

        {/* Inline Save Identity Popover / Panel */}
        {showSaveIdentity && (
          <div
            ref={savePopoverRef}
            role="dialog"
            aria-label={t('vd.saveIdentityTitle')}
            className="vf-enter-popover w-full max-w-2xl ml-auto rounded-[8px] border p-4 flex flex-col gap-3 z-30"
            style={{
              backgroundColor: 'var(--vf-bg-elevated)',
              borderColor: 'var(--vf-border-subtle)',
              boxShadow: 'var(--vf-shadow-popover)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="text-[14px] font-semibold"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {t('vd.saveIdentityTitle')}
                  </span>
                  <span
                    className="text-[11px] font-medium px-2 py-0.5 rounded-[4px]"
                    style={{
                      backgroundColor: 'var(--vf-accent-soft)',
                      color: 'var(--vf-accent)',
                    }}
                  >
                    {t('vd.saveIdentityBadge')}
                  </span>
                </div>
                <p
                  className="text-[12px] leading-snug"
                  style={{ color: 'var(--vf-text-secondary)' }}
                >
                  {t('vd.saveIdentityDesc')}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setShowSaveIdentity(false)}
                className="vf-btn-icon shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form
              onSubmit={handleConfirmSaveIdentity}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <label className="flex flex-col gap-1 text-[12.5px]">
                <span style={{ color: 'var(--vf-text-secondary)' }}>{t('vd.name')}</span>
                <input
                  type="text"
                  autoFocus
                  required
                  value={identityName}
                  onChange={(e) => setIdentityName(e.target.value)}
                  placeholder={t('vd.namePlaceholder')}
                  className="vf-input h-9"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12.5px]">
                <span style={{ color: 'var(--vf-text-secondary)' }}>{t('vd.folder')}</span>
                <input
                  type="text"
                  list="vf-identity-folder-options"
                  value={identityFolder}
                  onChange={(e) => setIdentityFolder(e.target.value)}
                  placeholder={tr('Identidades DSP', 'DSP Identities', '声音配置预设', 'DSP プリセット', 'DSP 프리셋', 'Профили DSP')}
                  className="vf-input h-9"
                />
                <datalist id="vf-identity-folder-options">
                  {availableFolders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </label>

              <label className="flex flex-col gap-1 text-[12.5px]">
                <span style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vd.tags')}
                </span>
                <input
                  type="text"
                  value={identityTags}
                  onChange={(e) => setIdentityTags(e.target.value)}
                  placeholder={t('vd.tagsPlaceholder')}
                  className="vf-input h-9"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12.5px]">
                <span style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vd.description')}
                </span>
                <input
                  type="text"
                  value={identityDesc}
                  onChange={(e) => setIdentityDesc(e.target.value)}
                  placeholder={t('vd.descPlaceholder')}
                  className="vf-input h-9"
                />
              </label>

              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                <span
                  className="text-[12.5px]"
                  style={{ color: saveFeedback ? 'var(--vf-accent)' : 'var(--vf-text-secondary)' }}
                >
                  {saveFeedback ?? t('vd.saveHint')}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSaveIdentity(false)}
                    className="vf-btn-ghost h-9 px-3 text-[13px]"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    className="vf-btn-primary h-9 px-4 text-[13px]"
                  >
                    {t('common.save')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Optional compact waveform strip (hidden when parent shows Bottom Player) */}
      {waveformStrip}

      {/* Active fragment selection hint */}
      {activeClip && selectionRange && (
        <div
          className="px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-[12.5px] shrink-0 border-b"
          style={{
            backgroundColor: 'var(--vf-bg-secondary)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          <span className="font-mono" style={{ color: 'var(--vf-text-secondary)' }}>
            {t('vd.selectedFragment')}{' '}
            {formatNumber(selectionRange.startSec, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s –{' '}
            {formatNumber(selectionRange.endSec, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onPreviewFragment();
                gameAudio.playCrispClick();
              }}
              className="vf-btn-ghost h-7 px-2.5 text-[12px]"
            >
              {t('vd.listenFragment')}
            </button>
            <button
              type="button"
              onClick={() => {
                onClearSelection();
                gameAudio.playCrispClick();
              }}
              className="vf-btn-ghost h-7 px-2.5 text-[12px]"
            >
              {t('vd.clearSelection')}
            </button>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SCROLLABLE WORKSPACE BODY: ESSENTIAL (OPEN) + ADVANCED (COLLAPSED) */}
      {/* ================================================================== */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-auto">
        <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 flex flex-col gap-6">
          {/* Calm notice when Original (bypass) is active */}
          {globalBypass && (
            <div
              role="status"
              className="rounded-[6px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[13px]"
              style={{
                backgroundColor: 'var(--vf-warning-soft)',
                color: 'var(--vf-text-primary)',
              }}
            >
              <span>{t('vd.originalNotice')}</span>
              <button
                type="button"
                onClick={() => handleSwitchOriginalProcessed(false)}
                className="text-[12.5px] font-medium hover:underline cursor-pointer shrink-0"
                style={{ color: 'var(--vf-accent)' }}
              >
                {t('vd.enableProcessed')}
              </button>
            </div>
          )}

          {/* Helpful empty-audio banner directly in workspace (Importar audio stays uniquely in header) */}
          {!activeClip && (
            <div
              className="rounded-[6px] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]"
              style={{
                backgroundColor: 'var(--vf-bg-secondary)',
                color: 'var(--vf-text-secondary)',
              }}
            >
              <span>{t('vd.emptyNotice')}</span>
            </div>
          )}

          {/* ============================================================== */}
          {/* NIVEL ESENCIAL (Expanded by default, NO rotary knobs!)         */}
          {/* ============================================================== */}
          <section aria-labelledby="vf-essential-heading" className="flex flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex flex-col gap-1">
                <h2
                  id="vf-essential-heading"
                  className="text-[16px] font-semibold tracking-tight"
                  style={{ color: 'var(--vf-text-primary)' }}
                >
                  {t('vd.essentialTitle')}
                </h2>
                <p
                  className="text-[13px] leading-snug"
                  style={{ color: 'var(--vf-text-secondary)' }}
                >
                  {t('vd.essentialDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetEssential}
                className="vf-btn-ghost h-8 px-2.5 text-[12.5px] shrink-0"
                title={t('vd.resetControlsTitle')}
              >
                <RotateCcw size={14} />
                <span>{t('vd.resetControls')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-6">
              <PrecisionSlider
                variant="essential"
                label={t('vd.speed')}
                value={speedValue}
                min={0.5}
                max={2.0}
                step={0.01}
                defaultValue={1.0}
                precision={2}
                formatValue={(v) =>
                  `${formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`
                }
                tooltip={t('vd.speedTip')}
                onChange={handleEssentialSpeed}
              />

              <PrecisionSlider
                variant="essential"
                label={t('vd.pitch')}
                value={pitchValue}
                min={-12}
                max={12}
                step={0.5}
                defaultValue={0}
                bipolar
                formatValue={(v) =>
                  `${v > 0 ? '+' : ''}${formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${t('vd.semitones')}`
                }
                tooltip={t('vd.pitchTip')}
                onChange={handleEssentialPitch}
              />

              <PrecisionSlider
                variant="essential"
                label={t('vd.depth')}
                value={depthValue}
                min={0}
                max={100}
                step={1}
                defaultValue={0}
                unit="%"
                precision={0}
                tooltip={t('vd.depthTip')}
                onChange={handleEssentialDepth}
              />

              <PrecisionSlider
                variant="essential"
                label={t('vd.warmth')}
                value={warmthValue}
                min={0}
                max={100}
                step={1}
                defaultValue={0}
                unit="%"
                precision={0}
                tooltip={t('vd.warmthTip')}
                onChange={handleEssentialWarmth}
              />

              <PrecisionSlider
                variant="essential"
                label={t('vd.clarity')}
                value={clarityValue}
                min={0}
                max={9}
                step={0.1}
                defaultValue={0}
                unit="dB"
                tooltip={t('vd.clarityTip')}
                onChange={handleEssentialClarity}
              />

              <PrecisionSlider
                variant="essential"
                label={t('vd.presence')}
                value={presenceValue}
                min={0}
                max={100}
                step={1}
                defaultValue={0}
                unit="%"
                precision={0}
                tooltip={t('vd.presenceTip')}
                onChange={handleEssentialPresence}
              />

              <div className="md:col-span-2 pt-1 max-w-xl">
                <PrecisionSlider
                  variant="essential"
                  label={t('vd.intensity')}
                  value={activeScalableCount === 0 ? 0 : intensityPct}
                  min={0}
                  max={100}
                  step={1}
                  defaultValue={100}
                  unit="%"
                  precision={0}
                  disabled={activeScalableCount === 0}
                  tooltip={t('vd.intensityTip')}
                  helperText={
                    activeScalableCount === 0
                      ? t('vd.intensityEmpty')
                      : t('vd.intensityScaling', { count: activeScalableCount })
                  }
                  onChange={handleEssentialIntensity}
                />
              </div>
            </div>
          </section>

          {/* ============================================================== */}
          {/* NIVEL AVANZADO (Collapsed by default!)                         */}
          {/* ============================================================== */}
          <section
            aria-labelledby="vf-advanced-toggle"
            className="border-t pt-5 flex flex-col gap-5"
            style={{ borderColor: 'var(--vf-border-subtle)' }}
          >
            <button
              id="vf-advanced-toggle"
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => {
                setShowAdvanced((v) => !v);
                gameAudio.playCrispClick();
              }}
              className="w-full py-2 px-3 -mx-3 rounded-[6px] flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--vf-bg-secondary)] cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {showAdvanced ? (
                  <ChevronDown size={18} style={{ color: 'var(--vf-accent)' }} className="shrink-0" />
                ) : (
                  <ChevronRight size={18} style={{ color: 'var(--vf-text-secondary)' }} className="shrink-0" />
                )}
                <SlidersHorizontal size={16} style={{ color: 'var(--vf-text-secondary)' }} className="shrink-0" />
                <div className="flex flex-col min-w-0">
                  <span
                    className="text-[15px] font-semibold leading-tight"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {t('vd.advancedTitle')}
                  </span>
                  <span
                    className="text-[12.5px] truncate"
                    style={{ color: 'var(--vf-text-secondary)' }}
                  >
                    {t('vd.advancedSub')}
                  </span>
                </div>
              </div>
              <span
                className="text-[12px] font-mono shrink-0 whitespace-nowrap"
                style={{ color: 'var(--vf-text-secondary)' }}
              >
                {t('vd.advancedActiveCount', {
                  active: activeAdvancedCount,
                  total: sortedModules.length - 1,
                })}
              </span>
            </button>

            {showAdvanced && (
              <div className="vf-enter-section flex flex-col gap-6 pt-1">
                {/* Advanced Tools Bar: Version A / B Comparison + Live Monitoring Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b" style={{ borderColor: 'var(--vf-border-subtle)' }}>
                  {/* Snapshot A / B Comparison */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="text-[13px] font-medium"
                      style={{ color: 'var(--vf-text-primary)' }}
                    >
                      {t('vd.compareAb')}
                    </span>
                    <InfoHint
                      content={t('vd.compareAbHint')}
                      size={14}
                    />
                    <div
                      role="group"
                      aria-label={t('vd.compareAb')}
                      className="flex items-center rounded-[6px] p-0.5 border"
                      style={{
                        backgroundColor: 'var(--vf-bg-secondary)',
                        borderColor: 'var(--vf-border-subtle)',
                      }}
                    >
                      {(['A', 'B'] as const).map((slot) => {
                        const active = activeSlot === slot;
                        return (
                          <button
                            key={slot}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              onSelectSlot(slot);
                              gameAudio.playCrispClick();
                            }}
                            className="h-7 px-3 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                            style={{
                              backgroundColor: active ? 'var(--vf-accent-soft)' : 'transparent',
                              color: active ? 'var(--vf-accent)' : 'var(--vf-text-secondary)',
                            }}
                          >
                            {t('vd.slot', { slot })}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onCopySlot('A', 'B');
                        gameAudio.playCrispClick();
                      }}
                      className="vf-btn-ghost h-8 px-2 text-[12px]"
                      title={tr('Copia todos los ajustes actuales de la ranura A a la ranura B', 'Copy all current settings from Slot A to Slot B')}
                    >
                      <Copy size={13} />
                      <span>A → B</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCopySlot('B', 'A');
                        gameAudio.playCrispClick();
                      }}
                      className="vf-btn-ghost h-8 px-2 text-[12px]"
                      title={tr('Copia todos los ajustes actuales de la ranura B a la ranura A', 'Copy all current settings from Slot B to Slot A')}
                    >
                      <Copy size={13} />
                      <span>B → A</span>
                    </button>
                  </div>

                  {/* Real-Time Monitoring Toggle (collapsed by default) */}
                  <button
                    type="button"
                    aria-expanded={showMonitorPanel}
                    onClick={() => {
                      setShowMonitorPanel((v) => !v);
                      gameAudio.playCrispClick();
                    }}
                    className="vf-btn-secondary h-8 px-3 text-[12.5px]"
                  >
                    <Activity size={14} style={{ color: showMonitorPanel ? 'var(--vf-accent)' : undefined }} />
                    <span>
                      {showMonitorPanel ? t('vd.monitoringHide') : t('vd.monitoringShow')}
                    </span>
                  </button>
                </div>

                {/* Collapsible Real-Time Monitoring Panel */}
                {showMonitorPanel && (
                  <div className="vf-enter-section rounded-[6px] overflow-hidden border" style={{ borderColor: 'var(--vf-border-subtle)' }}>
                    <AudioMonitorPanel
                      isPlaying={isPlaying}
                      paritySummary={paritySummary}
                      compact
                      onClose={() => setShowMonitorPanel(false)}
                    />
                  </div>
                )}

                {/* Collapsible Effect Modules List (all individually collapsed by default!) */}
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                    <div className="flex items-center gap-2">
                      <h3
                        className="text-[14px] font-semibold"
                        style={{ color: 'var(--vf-text-primary)' }}
                      >
                        {t('vd.modulesTitle')}
                      </h3>
                      <InfoHint
                        content={t('vd.modulesHint')}
                        size={14}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      {onOpenPresetManager && (
                        <button
                          type="button"
                          onClick={onOpenPresetManager}
                          className="vf-btn-ghost h-8 px-2.5 text-[12px]"
                        >
                          {t('vd.managePresets')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onResetChain();
                          gameAudio.playCrispClick();
                        }}
                        className="vf-btn-ghost h-8 px-2.5 text-[12px]"
                      >
                        <RotateCcw size={13} />
                        <span>{t('vd.resetEffects')}</span>
                      </button>
                    </div>
                  </div>

                  <div
                    className="flex flex-col divide-y rounded-[8px] border overflow-hidden"
                    style={{
                      borderColor: 'var(--vf-border-subtle)',
                      backgroundColor: 'var(--vf-bg-secondary)',
                    }}
                  >
                    {sortedModules.map((mod, idx) => {
                      const isExpanded = expandedModuleIds.has(mod.id);
                      const isExtension = mod.availability === 'extension_only';
                      const rawMeta = PLAIN_MODULE_META[mod.type];
                      const meta = {
                        title: t(`vd.mod.${mod.type}.title` as TranslationKey),
                        subtitle: t(`vd.mod.${mod.type}.subtitle` as TranslationKey),
                        help: locale === 'es' ? rawMeta.help : t(`vd.mod.${mod.type}.subtitle` as TranslationKey),
                      };
                      const matchingEffectPresets = effectPresets.filter(
                        (ep) => ep.effectType === mod.type,
                      );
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
                          style={{
                            borderColor: 'var(--vf-border-subtle)',
                            opacity: dragIndex === idx ? 0.55 : 1,
                            boxShadow: isDropAbove
                              ? 'inset 0 2px 0 0 var(--vf-accent)'
                              : isDropBelow
                                ? 'inset 0 -2px 0 0 var(--vf-accent)'
                                : undefined,
                          }}
                        >
                          {/* Module Accordion Header */}
                          <div className="px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--vf-bg-elevated)] transition-colors">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span
                                aria-hidden="true"
                    title={tr('Arrastra para cambiar el orden', 'Drag to reorder', '拖动以调整顺序', 'ドラッグして並べ替え', '드래그하여 순서 변경', 'Перетащите для изменения порядка')}
                                className="cursor-grab active:cursor-grabbing shrink-0 hidden sm:inline-flex"
                                style={{ color: 'var(--vf-text-secondary)' }}
                              >
                                <GripVertical size={15} />
                              </span>

                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() => toggleModuleExpanded(mod.id)}
                                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronDown size={15} style={{ color: 'var(--vf-accent)' }} className="shrink-0" />
                                ) : (
                                  <ChevronRight size={15} style={{ color: 'var(--vf-text-secondary)' }} className="shrink-0" />
                                )}
                                <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2 min-w-0">
                                  <span
                                    className="text-[13.5px] font-medium truncate"
                                    style={{
                                      color: isExtension
                                        ? 'var(--vf-text-tertiary)'
                                        : 'var(--vf-text-primary)',
                                    }}
                                  >
                                    {meta.title}
                                  </span>
                                  <span
                                    className="text-[12px] truncate"
                                    style={{ color: 'var(--vf-text-secondary)' }}
                                  >
                                    {meta.subtitle}
                                  </span>
                                </div>
                              </button>

                              <InfoHint content={meta.help} side="top" size={14} />
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isExtension}
                                onClick={() => {
                                  if (isExtension) return;
                                  onToggleModule(mod.id, !mod.enabled);
                                  gameAudio.playCrispClick();
                                }}
                                aria-pressed={mod.enabled && !isExtension}
                                className="h-7 px-2.5 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                                style={{
                                  backgroundColor:
                                    mod.enabled && !isExtension
                                      ? globalBypass
                                        ? 'var(--vf-warning-soft)'
                                        : 'var(--vf-accent-soft)'
                                      : 'transparent',
                                  color:
                                    mod.enabled && !isExtension
                                      ? globalBypass
                                        ? 'var(--vf-warning)'
                                        : 'var(--vf-accent)'
                                      : 'var(--vf-text-secondary)',
                                }}
                              >
                                {isExtension
                                  ? t('common.unavailable')
                                  : mod.enabled
                                    ? t('common.active')
                                    : t('common.inactive')}
                              </button>

                              <StudioMoreMenu
                                ariaLabel={tr(`Opciones de ${meta.title}`, `Options for ${meta.title}`)}
                                items={[
                                  {
                                    id: 'up',
                                    label: tr('Mover antes en la cadena', 'Move earlier in chain', '在效果链中上移', 'チェーンの上へ移動', '체인 위로 이동', 'Переместить выше в цепочке'),
                                    disabled: idx === 0,
                                    onSelect: () => onReorderModule(idx, idx - 1),
                                  },
                                  {
                                    id: 'down',
                                    label: tr('Mover después en la cadena', 'Move later in chain', '在效果链中下移', 'チェーンの下へ移動', '체인 아래로 이동', 'Переместить ниже в цепочке'),
                                    disabled: idx === sortedModules.length - 1,
                                    onSelect: () => onReorderModule(idx, idx + 1),
                                  },
                                  ...matchingEffectPresets.map((ep) => ({
                                    id: `ep_${ep.id}`,
                                    label: `${tr('Aplicar ajuste', 'Apply preset')}: ${ep.name}`,
                                    onSelect: () => onApplyEffectPreset?.(ep),
                                  })),
                                  ...(!isExtension && onSaveEffectPreset
                                    ? [
                                        { id: 'sep_ep', separator: true },
                                        {
                                          id: 'save_ep',
                                          label: tr('Guardar ajuste de este módulo…', 'Save module preset…'),
                                          onSelect: () => {
                                            setExpandedModuleIds((prev) => new Set(prev).add(mod.id));
                                            setEffectPresetDraftName(`${meta.title} ${tr('personalizado', 'custom')}`);
                                            setSavingEffectModuleId(mod.id);
                                          },
                                        },
                                      ]
                                    : []),
                                  ...(!isExtension
                                    ? [
                                        { id: 'sep_reset', separator: true },
                                        {
                                          id: 'reset_mod',
                                          label: tr('Restablecer módulo', 'Reset module', '重置此模块', 'このモジュールをリセット', '이 모듈 초기화', 'Сбросить модуль'),
                                          onSelect: () => onResetModule(mod.id),
                                        },
                                      ]
                                    : []),
                                ]}
                              />
                            </div>
                          </div>

                          {/* Module Accordion Body */}
                          {isExpanded && (
                            <div
                              className="vf-enter-section px-4 sm:px-6 py-4 border-t flex flex-col gap-4"
                              style={{
                                backgroundColor: 'var(--vf-bg-primary)',
                                borderColor: 'var(--vf-border-subtle)',
                              }}
                            >
                              {savingEffectModuleId === mod.id && onSaveEffectPreset && (
                                <div className="flex flex-wrap items-center gap-2 pb-2">
                                  <input
                                    type="text"
                                    autoFocus
                                    value={effectPresetDraftName}
                                    onChange={(e) => setEffectPresetDraftName(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && effectPresetDraftName.trim()) {
                                        onSaveEffectPreset(mod.type, effectPresetDraftName.trim());
                                        setSavingEffectModuleId(null);
                                      }
                                      if (e.key === 'Escape') setSavingEffectModuleId(null);
                                    }}
                                    placeholder={tr('Nombre del ajuste…', 'Preset name…')}
                                    className="vf-input h-8 w-56 text-[12.5px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSaveEffectPreset(
                                        mod.type,
                                        effectPresetDraftName.trim() || `${meta.title} ${tr('personalizado', 'custom')}`,
                                      );
                                      setSavingEffectModuleId(null);
                                    }}
                                    className="vf-btn-primary h-8 px-3 text-[12px]"
                                  >
                                    {t('common.save')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSavingEffectModuleId(null)}
                                    className="vf-btn-ghost h-8 px-2 text-[12px]"
                                  >
                                    {t('common.cancel')}
                                  </button>
                                </div>
                              )}

                              {renderAdvancedModuleControls(mod)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
