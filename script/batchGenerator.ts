import { EMOTION_OPTIONS, VocalPreset } from '../constants';
import type { TTSProvider, TTSVoice } from '../engine/ttsProvider';
import type { TTSProviderRegistry } from '../engine/ttsRegistry';
import {
  SynthesizedClip,
  buildClipFromPcm,
} from '../voiceEngine';
import { applyPronunciationDictionary } from './pronunciationDictionary';
import {
  BatchGenerationProgress,
  BatchGenerationScope,
  PronunciationRule,
  ScriptBlock,
  getEffectiveBlockDsp,
  parseVoiceReference,
} from './scriptTypes';

export interface ResolvedBlockProvider {
  provider: TTSProvider | undefined;
  voice: TTSVoice | undefined;
}

/**
 * Engine-agnostic resolution of the provider & voice assigned to a `ScriptBlock`.
 * Works gracefully even when zero TTS engines are installed or available.
 */
export function resolveBlockProviderAndVoice(
  block: ScriptBlock | null,
  registry: TTSProviderRegistry,
): ResolvedBlockProvider {
  if (block) {
    const parsed = parseVoiceReference(block.voiceId, block.providerId);
    if (parsed.providerId && parsed.voiceId) {
      const exact = registry.findVoiceByProvider(
        parsed.providerId,
        parsed.voiceId,
      );
      if (exact) return exact;
    }
    if (parsed.voiceId) {
      const found = registry.findVoice(parsed.voiceId);
      if (found) return found;
    }
    if (parsed.providerId) {
      const prov = registry.getProvider(parsed.providerId);
      if (prov) {
        const provVoices = prov.getVoices();
        const esVoice = provVoices.find((v) => v.languageGroup === 'es');
        return { voice: esVoice ?? provVoices[0], provider: prov };
      }
    }
  }

  const active = registry.getActiveProvider();
  if (active) {
    const provVoices = active.getVoices();
    const esVoice = provVoices.find((v) => v.languageGroup === 'es');
    if (esVoice || provVoices[0]) {
      return { voice: esVoice ?? provVoices[0], provider: active };
    }
    if (active.capabilities.isTestEnvironment) {
      return { voice: undefined, provider: active };
    }
  }

  const defaultReady = registry.getDefaultReadyVoice();
  if (defaultReady) {
    return {
      voice: defaultReady,
      provider: registry.getProvider(defaultReady.providerId),
    };
  }

  return { voice: undefined, provider: active };
}

export type BlockSynthesisOutcome =
  | {
      ok: true;
      mode: 'pcm';
      clip: SynthesizedClip;
      resolvedVoiceId: string;
      resolvedProviderId: string;
      appliedPronunciationCount: number;
    }
  | {
      ok: true;
      mode: 'live-speech';
      resolvedVoiceId: string;
      resolvedProviderId: string;
      providerName: string;
      appliedPronunciationCount: number;
    }
  | {
      ok: false;
      cancelled?: boolean;
      needsExplicitInitProviderId?: string;
      errorMessage: string;
      providerName?: string;
    };

/**
 * Synthesizes a single `ScriptBlock` strictly via `TTSProviderRegistry` + `TTSProvider`,
 * applying the active Pronunciation Dictionary non-destructively prior to synthesis.
 */
export async function synthesizeBlockViaProvider(params: {
  block: ScriptBlock;
  registry: TTSProviderRegistry;
  presets: VocalPreset[];
  pronunciationRules: PronunciationRule[];
  providerOptions: Record<string, Record<string, string | number>>;
  applySafetyLimiter: boolean;
  allowExplicitInitPrompt?: boolean;
  signal?: AbortSignal;
}): Promise<BlockSynthesisOutcome> {
  const {
    block,
    registry,
    presets,
    pronunciationRules,
    providerOptions,
    applySafetyLimiter,
    allowExplicitInitPrompt = false,
    signal,
  } = params;

  if (signal?.aborted) {
    return {
      ok: false,
      cancelled: true,
      errorMessage: 'Síntesis cancelada.',
    };
  }

  const { voice, provider } = resolveBlockProviderAndVoice(block, registry);
  if (!provider) {
    return {
      ok: false,
      errorMessage:
        'No hay ningún motor de voz listo para generar texto. Puedes importar un archivo de audio local o configurar un motor en Preferencias.',
    };
  }

  const engineState = provider.getEngineState();
  if (engineState === 'disconnected') {
    return {
      ok: false,
      providerName: provider.name,
      errorMessage: `No se pudo conectar con «${provider.name}». Comprueba que esté encendido en tu equipo o revisa su configuración en Preferencias.`,
    };
  }

  if (
    engineState === 'not_installed' &&
    provider.capabilities.requiresModelDownload
  ) {
    return {
      ok: false,
      providerName: provider.name,
      needsExplicitInitProviderId: allowExplicitInitPrompt
        ? provider.id
        : undefined,
      errorMessage: `El motor «${provider.name}» aún no está instalado. Puedes descargarlo desde Preferencias o importar un audio local.`,
    };
  }

  const isTestEnv = Boolean(provider.capabilities.isTestEnvironment);
  const rawText = block.text.trim();
  if (!isTestEnv && !rawText) {
    return {
      ok: false,
      providerName: provider.name,
      errorMessage: 'Escribe o pega un texto en el guion antes de generar la voz.',
    };
  }

  if (!voice && !isTestEnv) {
    return {
      ok: false,
      providerName: provider.name,
      errorMessage: `No hay ninguna voz seleccionada para ${provider.name}.`,
    };
  }

  // Apply pronunciation dictionary non-destructively ONLY to the TTS payload
  const pronResult = applyPronunciationDictionary(rawText, pronunciationRules);
  const ttsText = pronResult.resolvedText;

  if (!provider.capabilities.outputsPcmBuffer) {
    return {
      ok: true,
      mode: 'live-speech',
      resolvedVoiceId: voice?.id ?? '',
      resolvedProviderId: provider.id,
      providerName: provider.name,
      appliedPronunciationCount: pronResult.appliedCount,
    };
  }

  const effDsp = getEffectiveBlockDsp(block, presets);
  const emotionMeta =
    EMOTION_OPTIONS.find((e) => e.id === block.emotion) ?? EMOTION_OPTIONS[0];
  const targetSpeed = Math.max(
    0.55,
    Math.min(1.85, effDsp.rate * emotionMeta.rateBias),
  );
  const preset = presets.find((p) => p.id === block.presetId);

  try {
    const result = await provider.synthesize({
      text: ttsText,
      voiceId: voice?.id ?? '',
      preferredGender: preset?.preferredGender,
      speed: targetSpeed,
      pitchSemitones: effDsp.pitchSemitones,
      segmentId: block.id,
      params: providerOptions[provider.id],
    });

    if (signal?.aborted) {
      return {
        ok: false,
        cancelled: true,
        providerName: provider.name,
        errorMessage: 'Síntesis cancelada.',
      };
    }

    if (result.mode === 'live-speech') {
      return {
        ok: true,
        mode: 'live-speech',
        resolvedVoiceId: result.voiceId,
        resolvedProviderId: provider.id,
        providerName: provider.name,
        appliedPronunciationCount: pronResult.appliedCount,
      };
    }

    const isImportedResult =
      result.audioState === 'imported' || result.origin === 'imported';

    const clip = await buildClipFromPcm({
      segmentId: block.id,
      source: isImportedResult ? 'imported_audio' : 'tts_provider',
      audioState: result.audioState,
      origin: result.origin,
      isNeuralTts: result.isNeuralTts,
      providerId: provider.id,
      providerName: provider.name,
      modelId: result.metadata.modelId,
      dryPcm: result.pcm,
      sampleRate: result.sampleRate,
      voiceId: result.voiceId,
      voiceName: result.voiceName,
      backendLabel: result.metadata.backendLabel,
      dsp: effDsp,
      applySafetyLimiter,
      elapsedMs: result.metadata.elapsedMs,
      chunkCount: result.metadata.chunkCount,
      importedFilename: result.sourceFileName,
      sourceFileName: result.sourceFileName,
      formatLabel: result.metadata.formatLabel,
      originalChannels: result.metadata.originalChannels,
      fileSizeBytes: result.metadata.fileSizeBytes,
    });

    return {
      ok: true,
      mode: 'pcm',
      clip,
      resolvedVoiceId: result.voiceId,
      resolvedProviderId: provider.id,
      appliedPronunciationCount: pronResult.appliedCount,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const cancelled =
      Boolean(signal?.aborted) || msg.toLowerCase().includes('cancelad');
    return {
      ok: false,
      cancelled,
      providerName: provider.name,
      errorMessage: cancelled
        ? 'Síntesis cancelada.'
        : msg || 'Error de síntesis inesperado.',
    };
  }
}

export function selectBlocksForBatchScope(
  blocks: ScriptBlock[],
  scope: BatchGenerationScope,
  selectedIds: Set<string>,
): ScriptBlock[] {
  if (scope === 'selected') {
    return blocks.filter((b) => selectedIds.has(b.id));
  }
  if (scope === 'missing_audio') {
    return blocks.filter(
      (b) => !b.audioAssetId && b.realDurationSec === null,
    );
  }
  return [...blocks];
}

/**
 * Runs sequential batch generation strictly via `TTSProvider`, isolating per-block errors
 * so one failed block never aborts or corrupts already-generated blocks, and honoring
 * `AbortController` + `provider.cancel()`.
 */
export async function runBatchGeneration(params: {
  blocks: ScriptBlock[];
  scope: BatchGenerationScope;
  selectedIds: Set<string>;
  registry: TTSProviderRegistry;
  presets: VocalPreset[];
  pronunciationRules: PronunciationRule[];
  providerOptions: Record<string, Record<string, string | number>>;
  applySafetyLimiter: boolean;
  abortController: AbortController;
  onProgress: (progress: BatchGenerationProgress) => void;
  onBlockStart: (blockId: string) => void;
  onBlockResult: (block: ScriptBlock, outcome: BlockSynthesisOutcome) => void;
}): Promise<{
  total: number;
  generatedCount: number;
  errorCount: number;
  skippedCount: number;
  cancelled: boolean;
}> {
  const {
    blocks,
    scope,
    selectedIds,
    registry,
    presets,
    pronunciationRules,
    providerOptions,
    applySafetyLimiter,
    abortController,
    onProgress,
    onBlockStart,
    onBlockResult,
  } = params;

  const targets = selectBlocksForBatchScope(blocks, scope, selectedIds);
  let generatedCount = 0;
  let errorCount = 0;
  let skippedCount = 0;
  let cancelled = false;

  for (let i = 0; i < targets.length; i++) {
    if (abortController.signal.aborted) {
      cancelled = true;
      break;
    }

    const block = targets[i];
    onProgress({
      running: true,
      scope,
      currentIndex: i + 1,
      total: targets.length,
      currentBlockId: block.id,
      currentBlockTitle: block.title,
      generatedCount,
      errorCount,
      skippedCount,
    });

    onBlockStart(block.id);

    const outcome = await synthesizeBlockViaProvider({
      block,
      registry,
      presets,
      pronunciationRules,
      providerOptions,
      applySafetyLimiter,
      allowExplicitInitPrompt: false,
      signal: abortController.signal,
    });

    if (!outcome.ok && outcome.cancelled) {
      cancelled = true;
      onBlockResult(block, outcome);
      break;
    }

    if (outcome.ok) {
      if (outcome.mode === 'pcm') {
        generatedCount++;
      } else {
        skippedCount++;
      }
    } else {
      errorCount++;
    }

    onBlockResult(block, outcome);
  }

  onProgress({
    running: false,
    scope,
    currentIndex: targets.length,
    total: targets.length,
    currentBlockId: null,
    currentBlockTitle: '',
    generatedCount,
    errorCount,
    skippedCount,
  });

  return {
    total: targets.length,
    generatedCount,
    errorCount,
    skippedCount,
    cancelled,
  };
}
