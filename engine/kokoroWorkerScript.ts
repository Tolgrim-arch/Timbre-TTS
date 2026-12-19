import {
  KOKORO_CDN_URLS,
  KOKORO_MODEL_ID,
  KokoroRawVoiceEntry,
  KokoroVoiceMetadata,
} from './kokoroTypes';

/**
 * Splits long Spanish/multilingual dialogue cleanly at natural sentence boundaries
 * so Kokoro-82M never truncates or overflows its phoneme token window.
 */
export function splitTextIntoNaturalChunks(
  rawText: string,
  maxCharsPerChunk = 220,
): string[] {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxCharsPerChunk) {
    return [normalized];
  }

  // Split primarily on sentence-ending punctuation while keeping punctuation attached
  const sentenceParts = normalized
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  const flushBuffer = () => {
    const trimmed = buffer.trim();
    if (trimmed) chunks.push(trimmed);
    buffer = '';
  };

  for (const sentence of sentenceParts) {
    if (sentence.length <= maxCharsPerChunk) {
      if (!buffer) {
        buffer = sentence;
      } else if (buffer.length + 1 + sentence.length <= maxCharsPerChunk) {
        buffer = `${buffer} ${sentence}`;
      } else {
        flushBuffer();
        buffer = sentence;
      }
      continue;
    }

    // Sentence itself is very long: split on clause punctuation (, ; :) or words
    flushBuffer();
    const clauses = sentence
      .split(/(?<=[,;:])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);

    for (const clause of clauses) {
      if (clause.length <= maxCharsPerChunk) {
        if (!buffer) {
          buffer = clause;
        } else if (buffer.length + 1 + clause.length <= maxCharsPerChunk) {
          buffer = `${buffer} ${clause}`;
        } else {
          flushBuffer();
          buffer = clause;
        }
      } else {
        flushBuffer();
        const words = clause.split(/\s+/);
        for (const word of words) {
          if (!buffer) {
            buffer = word;
          } else if (buffer.length + 1 + word.length <= maxCharsPerChunk) {
            buffer = `${buffer} ${word}`;
          } else {
            flushBuffer();
            buffer = word;
          }
        }
        flushBuffer();
      }
    }
    flushBuffer();
  }

  flushBuffer();
  return chunks.length > 0 ? chunks : [normalized];
}

const KNOWN_LANGUAGE_LABELS: Record<string, string> = {
  es: 'Español (ES / LATAM)',
  'es-es': 'Español (ES)',
  'es-419': 'Español (LATAM)',
  'es-mx': 'Español (MX)',
  'en-us': 'Inglés (US)',
  'en-gb': 'Inglés (UK)',
  fr: 'Francés',
  'fr-fr': 'Francés',
  it: 'Italiano',
  pt: 'Portugués (BR)',
  'pt-br': 'Portugués (BR)',
  ja: 'Japonés',
  zh: 'Chino',
  hi: 'Hindi',
};

function inferLangFromVoiceId(id: string): string {
  const prefix = id.slice(0, 2).toLowerCase();
  if (prefix === 'ef' || prefix === 'em') return 'es';
  if (prefix === 'af' || prefix === 'am') return 'en-us';
  if (prefix === 'bf' || prefix === 'bm') return 'en-gb';
  if (prefix === 'ff') return 'fr-fr';
  if (prefix === 'if' || prefix === 'im') return 'it';
  if (prefix === 'pf' || prefix === 'pm') return 'pt-br';
  if (prefix === 'jf' || prefix === 'jm') return 'ja';
  if (prefix === 'zf' || prefix === 'zm') return 'zh';
  if (prefix === 'hf' || prefix === 'hm') return 'hi';
  return 'en-us';
}

function inferGenderFromVoice(
  id: string,
  rawGender?: string,
): 'female' | 'male' | 'neutral' {
  const g = (rawGender || '').toLowerCase();
  if (g.includes('female') || g === 'f' || g.includes('femen')) return 'female';
  if (g.includes('male') || g === 'm' || g.includes('mascul')) return 'male';
  const second = id.charAt(1).toLowerCase();
  if (second === 'f') return 'female';
  if (second === 'm') return 'male';
  return 'neutral';
}

function formatVoiceDisplayName(id: string, rawName?: string): string {
  if (rawName && rawName.trim().length > 0) {
    return rawName.trim();
  }
  const parts = id.split('_');
  const tail = parts.length > 1 ? parts.slice(1).join(' ') : id;
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

/**
 * Converts `tts.voices` returned at runtime by `kokoro-js` into a cleanly typed,
 * Spanish-and-Latin-American-prioritized voice list.
 */
export function parseAndPrioritizeKokoroVoices(
  rawVoices: Record<string, KokoroRawVoiceEntry> | undefined | null,
  verifiedInModel = true,
): KokoroVoiceMetadata[] {
  if (!rawVoices || typeof rawVoices !== 'object') return [];

  const entries = Object.entries(rawVoices);
  const mapped: KokoroVoiceMetadata[] = entries.map(([id, meta]) => {
    const rawLang = (meta?.language || inferLangFromVoiceId(id)).toLowerCase();
    const isSpanish =
      rawLang.startsWith('es') ||
      rawLang.includes('spanish') ||
      rawLang.includes('español') ||
      id.startsWith('ef_') ||
      id.startsWith('em_');
    const isEnglish = !isSpanish && rawLang.startsWith('en');

    const languageGroup: 'es' | 'en' | 'other' = isSpanish
      ? 'es'
      : isEnglish
        ? 'en'
        : 'other';

    const gender = inferGenderFromVoice(id, meta?.gender);
    const genderLabel =
      gender === 'female'
        ? 'Femenina'
        : gender === 'male'
          ? 'Masculina'
          : 'Neutral';

    const languageLabel =
      KNOWN_LANGUAGE_LABELS[rawLang] ||
      (isSpanish ? 'Español (ES / LATAM)' : rawLang.toUpperCase());

    return {
      id,
      name: formatVoiceDisplayName(id, meta?.name),
      language: isSpanish && rawLang === 'es' ? 'es-ES / es-419' : rawLang,
      languageLabel,
      languageGroup,
      gender,
      genderLabel,
      traits: meta?.traits,
      overallGrade: meta?.overallGrade,
      verifiedInModel,
    };
  });

  const groupRank: Record<'es' | 'en' | 'other', number> = {
    es: 0,
    en: 1,
    other: 2,
  };

  mapped.sort((a, b) => {
    if (groupRank[a.languageGroup] !== groupRank[b.languageGroup]) {
      return groupRank[a.languageGroup] - groupRank[b.languageGroup];
    }
    // Prefer ef_dora, em_alex, em_santa order within Spanish
    if (a.languageGroup === 'es') {
      const esOrder = ['ef_dora', 'em_alex', 'em_santa'];
      const ia = esOrder.indexOf(a.id);
      const ib = esOrder.indexOf(b.id);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      }
    }
    return a.name.localeCompare(b.name, 'es');
  });

  return mapped;
}

/**
 * Self-contained ES Module Web Worker script executed off the main thread.
 * Loads real `kokoro-js` from official ESM CDNs, runs
 * `KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", ...)`
 * and `tts.generate(text, { voice, speed })`, and transfers the resulting
 * Float32Array PCM buffer zero-copy via `postMessage(msg, [pcm.buffer])`.
 */
export function buildKokoroWorkerSource(): string {
  const cdnListJson = JSON.stringify(KOKORO_CDN_URLS);
  const defaultModelIdJson = JSON.stringify(KOKORO_MODEL_ID);

  return `
const CDN_URLS = ${cdnListJson};
const DEFAULT_MODEL_ID = ${defaultModelIdJson};

let kokoroModule = null;
let loadedCdnUrl = null;
let ttsInstance = null;
let activeDevice = null;
let activeDtype = null;
let cancelledRequestIds = new Set();

async function ensureKokoroModule() {
  if (kokoroModule) return kokoroModule;
  const errors = [];
  for (const url of CDN_URLS) {
    try {
      const mod = await import(url);
      if (mod && mod.KokoroTTS && typeof mod.KokoroTTS.from_pretrained === 'function') {
        kokoroModule = mod;
        loadedCdnUrl = url;
        return mod;
      }
      errors.push(url + ': módulo sin KokoroTTS.from_pretrained');
    } catch (err) {
      errors.push(url + ': ' + (err && err.message ? err.message : String(err)));
    }
  }
  throw new Error('No se pudo cargar kokoro-js desde los CDN ESM: ' + errors.join(' | '));
}

function serializeError(err) {
  if (!err) return { message: 'Error desconocido en el worker de Kokoro' };
  if (typeof err === 'string') return { message: err };
  return {
    name: err.name || 'Error',
    message: err.message || String(err),
    stack: err.stack || undefined,
  };
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'cancel') {
    if (typeof msg.requestId === 'number') {
      cancelledRequestIds.add(msg.requestId);
    }
    return;
  }

  if (msg.type === 'unload') {
    ttsInstance = null;
    activeDevice = null;
    activeDtype = null;
    self.postMessage({ type: 'unloaded', opId: msg.opId });
    return;
  }

  if (msg.type === 'init') {
    const { opId, modelId, device, dtype } = msg;
    try {
      const mod = await ensureKokoroModule();
      const targetModel = modelId || DEFAULT_MODEL_ID;
      ttsInstance = null;

      const instance = await mod.KokoroTTS.from_pretrained(targetModel, {
        dtype,
        device,
        progress_callback: (info) => {
          self.postMessage({
            type: 'progress',
            opId,
            info: info || {},
          });
        },
      });

      ttsInstance = instance;
      activeDevice = device;
      activeDtype = dtype;

      const rawVoices = instance && instance.voices ? instance.voices : {};
      self.postMessage({
        type: 'init_ok',
        opId,
        device,
        dtype,
        loadedCdnUrl,
        voices: rawVoices,
      });
    } catch (err) {
      self.postMessage({
        type: 'init_error',
        opId,
        device,
        dtype,
        error: serializeError(err),
      });
    }
    return;
  }

  if (msg.type === 'generate') {
    const { opId, requestId, chunks, voice, speed } = msg;
    try {
      if (!ttsInstance) {
        throw new Error('El modelo Kokoro-82M no está inicializado en el worker.');
      }

      const availableVoices = ttsInstance.voices || {};
      const availableIds = Object.keys(availableVoices);
      if (availableIds.length > 0 && !availableVoices[voice]) {
        throw new Error('Voz no encontrada en el registro de Kokoro: ' + voice);
      }

      const safeSpeed = Math.max(0.5, Math.min(2.0, Number(speed) || 1.0));
      const generatedChunks = [];
      let sampleRate = 24000;
      let totalSamples = 0;
      const list = Array.isArray(chunks) ? chunks : [];

      for (let i = 0; i < list.length; i++) {
        if (cancelledRequestIds.has(requestId)) {
          cancelledRequestIds.delete(requestId);
          self.postMessage({ type: 'generate_cancelled', opId, requestId });
          return;
        }

        self.postMessage({
          type: 'generate_progress',
          opId,
          requestId,
          chunkIndex: i + 1,
          totalChunks: list.length,
        });

        const rawAudio = await ttsInstance.generate(list[i], {
          voice,
          speed: safeSpeed,
        });

        if (cancelledRequestIds.has(requestId)) {
          cancelledRequestIds.delete(requestId);
          self.postMessage({ type: 'generate_cancelled', opId, requestId });
          return;
        }

        if (!rawAudio || !rawAudio.audio || rawAudio.audio.length === 0) {
          throw new Error('kokoro-js devolvió un búfer de audio vacío.');
        }

        sampleRate = Number(rawAudio.sampling_rate) || 24000;
        const floatChunk = rawAudio.audio instanceof Float32Array
          ? rawAudio.audio
          : new Float32Array(rawAudio.audio);

        generatedChunks.push(floatChunk);
        totalSamples += floatChunk.length;
      }

      const pauseSamples = Math.floor(sampleRate * 0.14);
      const totalWithPauses =
        totalSamples + Math.max(0, generatedChunks.length - 1) * pauseSamples;
      const merged = new Float32Array(Math.max(1, totalWithPauses));
      let offset = 0;
      for (let i = 0; i < generatedChunks.length; i++) {
        merged.set(generatedChunks[i], offset);
        offset += generatedChunks[i].length;
        if (i < generatedChunks.length - 1) {
          offset += pauseSamples;
        }
      }

      self.postMessage(
        {
          type: 'generate_ok',
          opId,
          requestId,
          pcm: merged,
          sampleRate,
          voice,
          device: activeDevice,
          dtype: activeDtype,
          chunkCount: generatedChunks.length,
        },
        [merged.buffer],
      );
    } catch (err) {
      self.postMessage({
        type: 'generate_error',
        opId,
        requestId,
        error: serializeError(err),
      });
    }
  }
};
`;
}
