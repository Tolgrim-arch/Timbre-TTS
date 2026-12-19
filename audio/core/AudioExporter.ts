import { AudioBufferManager } from './AudioBufferManager';
import {
  AudioAssetOrigin,
  AudioDspParams,
  WavBitDepth,
  WavVerificationResult,
  clampNum,
  dbToLinear,
  linearToDb,
} from './types';

export interface EncodedWavResult {
  buffer: ArrayBuffer;
  blob: Blob;
  bitDepth: WavBitDepth;
  sampleRate: number;
  channels: number;
  sampleCount: number;
  durationSec: number;
  peakDb: number;
  rmsDb: number;
}

function extractChannelsForEncoding(
  input: AudioBuffer | Float32Array,
  sampleRateOverride?: number,
): { channels: Float32Array[]; sampleRate: number; length: number } {
  if (input instanceof Float32Array) {
    return {
      channels: [input],
      sampleRate: Math.max(8000, Math.round(sampleRateOverride ?? 44100)),
      length: input.length,
    };
  }
  const numCh = Math.max(1, input.numberOfChannels);
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numCh; ch++) {
    channels.push(input.getChannelData(ch));
  }
  return {
    channels,
    sampleRate: Math.max(8000, Math.round(input.sampleRate || sampleRateOverride || 44100)),
    length: input.length,
  };
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function readAscii(view: DataView, offset: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

/**
 * Dedicated audio format encoder & binary/playability verifier.
 *
 * Operates strictly on rendered `AudioBuffer` or `Float32Array` PCM from `AudioRenderer`.
 * Uses `AudioBufferManager` (single shared `AudioContext`) for playability decode checks.
 */
export class AudioExporter {
  private readonly bufferManager: AudioBufferManager;

  constructor(bufferManager: AudioBufferManager) {
    this.bufferManager = bufferManager;
  }

  /**
   * Encodes PCM into a standards-compliant 16-bit signed PCM RIFF/WAVE binary
   * with optional peak normalization and TPDF micro-dither.
   */
  encodeWav16Bit(
    input: AudioBuffer | Float32Array,
    sampleRateOverride?: number,
    options: { normalizeTargetDb?: number; dither?: boolean } = {},
  ): EncodedWavResult {
    const { channels, sampleRate, length } = extractChannelsForEncoding(
      input,
      sampleRateOverride,
    );
    const numChannels = channels.length;

    let rawPeak = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const data = channels[ch];
      for (let i = 0; i < length; i++) {
        const s = Number.isFinite(data[i]) ? Math.abs(data[i]) : 0;
        if (s > rawPeak) rawPeak = s;
      }
    }

    let scale = 1;
    if (typeof options.normalizeTargetDb === 'number' && rawPeak > 1e-5) {
      scale = dbToLinear(options.normalizeTargetDb) / rawPeak;
    }

    const bitsPerSample = 16;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const byteRate = sampleRate * blockAlign;
    const dataSize = length * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM integer
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    const useDither = options.dither !== false;
    const lsbStep = 1 / 32768;
    let finalPeak = 0;
    let sumSq = 0;
    let offset = 44;

    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const raw = Number.isFinite(channels[ch][i]) ? channels[ch][i] : 0;
        const ditherNoise = useDither
          ? (Math.random() - Math.random()) * lsbStep * 0.5
          : 0;
        const sample = clampNum(raw * scale + ditherNoise, -1, 1);
        const absS = Math.abs(sample);
        if (absS > finalPeak) finalPeak = absS;
        sumSq += sample * sample;
        const int16 =
          sample < 0
            ? Math.max(-32768, Math.round(sample * 32768))
            : Math.min(32767, Math.round(sample * 32767));
        view.setInt16(offset, int16, true);
        offset += 2;
      }
    }

    const totalSamples = Math.max(1, length * numChannels);
    const rms = Math.sqrt(sumSq / totalSamples);

    return {
      buffer,
      blob: new Blob([buffer], { type: 'audio/wav' }),
      bitDepth: 16,
      sampleRate,
      channels: numChannels,
      sampleCount: length * numChannels,
      durationSec: length / sampleRate,
      peakDb: linearToDb(finalPeak),
      rmsDb: linearToDb(rms),
    };
  }

  /**
   * Encodes PCM into an IEEE 32-bit float RIFF/WAVE binary (format tag 3).
   */
  encodeWav32BitFloat(
    input: AudioBuffer | Float32Array,
    sampleRateOverride?: number,
    options: { normalizeTargetDb?: number } = {},
  ): EncodedWavResult {
    const { channels, sampleRate, length } = extractChannelsForEncoding(
      input,
      sampleRateOverride,
    );
    const numChannels = channels.length;

    let rawPeak = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const data = channels[ch];
      for (let i = 0; i < length; i++) {
        const s = Number.isFinite(data[i]) ? Math.abs(data[i]) : 0;
        if (s > rawPeak) rawPeak = s;
      }
    }

    let scale = 1;
    if (typeof options.normalizeTargetDb === 'number' && rawPeak > 1e-5) {
      scale = dbToLinear(options.normalizeTargetDb) / rawPeak;
    }

    const bitsPerSample = 32;
    const blockAlign = (numChannels * bitsPerSample) / 8;
    const byteRate = sampleRate * blockAlign;
    const dataSize = length * blockAlign;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 3, true); // IEEE Float
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    let finalPeak = 0;
    let sumSq = 0;
    let offset = 44;

    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const raw = Number.isFinite(channels[ch][i]) ? channels[ch][i] : 0;
        const sample = clampNum(raw * scale, -1, 1);
        const absS = Math.abs(sample);
        if (absS > finalPeak) finalPeak = absS;
        sumSq += sample * sample;
        view.setFloat32(offset, sample, true);
        offset += 4;
      }
    }

    const totalSamples = Math.max(1, length * numChannels);
    const rms = Math.sqrt(sumSq / totalSamples);

    return {
      buffer,
      blob: new Blob([buffer], { type: 'audio/wav' }),
      bitDepth: 32,
      sampleRate,
      channels: numChannels,
      sampleCount: length * numChannels,
      durationSec: length / sampleRate,
      peakDb: linearToDb(finalPeak),
      rmsDb: linearToDb(rms),
    };
  }

  /**
   * Synchronous binary RIFF/WAVE/fmt/data & non-silent RMS verifier.
   */
  verifyWavArrayBuffer(buffer: ArrayBuffer): WavVerificationResult {
    const errors: string[] = [];
    if (buffer.byteLength < 44) {
      return {
        valid: false,
        errors: ['El archivo WAV es demasiado pequeño (< 44 bytes).'],
        codec: 'Inválido',
        riffHeaderValid: false,
        waveHeaderValid: false,
        fmtChunkValid: false,
        dataChunkValid: false,
        channels: 0,
        bitsPerSample: 0,
        sampleRate: 0,
        sampleCount: 0,
        durationSec: 0,
        byteLength: buffer.byteLength,
        peakDb: -96,
        rmsDb: -96,
        hasNonFiniteSamples: false,
        isNonSilent: false,
      };
    }

    const view = new DataView(buffer);
    const riff = readAscii(view, 0, 4);
    const riffSize = view.getUint32(4, true);
    const wave = readAscii(view, 8, 4);
    const fmt = readAscii(view, 12, 4);
    const fmtSize = view.getUint32(16, true);
    const audioFormat = view.getUint16(20, true);
    const channels = view.getUint16(22, true);
    const sampleRate = view.getUint32(24, true);
    const bitsPerSample = view.getUint16(34, true);
    const dataTag = readAscii(view, 36, 4);
    const dataSize = view.getUint32(40, true);

    const riffHeaderValid =
      riff === 'RIFF' && riffSize === buffer.byteLength - 8;
    const waveHeaderValid = wave === 'WAVE';
    const isValidPcm16 = audioFormat === 1 && bitsPerSample === 16;
    const isValidFloat32 = audioFormat === 3 && bitsPerSample === 32;
    const fmtChunkValid =
      fmt === 'fmt ' &&
      fmtSize === 16 &&
      (isValidPcm16 || isValidFloat32) &&
      channels >= 1 &&
      sampleRate >= 8000;
    const dataChunkValid =
      dataTag === 'data' &&
      dataSize > 0 &&
      44 + dataSize <= buffer.byteLength;

    if (!riffHeaderValid) {
      errors.push('Cabecera RIFF inválida o tamaño inconsistente.');
    }
    if (!waveHeaderValid) errors.push('Cabecera WAVE ausente.');
    if (!fmtChunkValid) {
      errors.push('Bloque fmt PCM 16-bit / Float 32-bit inválido.');
    }
    if (!dataChunkValid) {
      errors.push('Bloque de datos PCM vacío o truncado.');
    }

    const bytesPerSample = Math.max(1, bitsPerSample / 8);
    const sampleCount = dataChunkValid
      ? Math.floor(dataSize / bytesPerSample)
      : 0;
    const durationSec =
      sampleRate > 0 && channels > 0
        ? sampleCount / (sampleRate * channels)
        : 0;

    let peak = 0;
    let sumSq = 0;
    let hasNonFiniteSamples = false;

    if (dataChunkValid && isValidPcm16) {
      for (let i = 0; i < sampleCount; i++) {
        const int16 = view.getInt16(44 + i * 2, true);
        const norm = int16 / 32768;
        if (!Number.isFinite(norm)) {
          hasNonFiniteSamples = true;
          continue;
        }
        const abs = Math.abs(norm);
        if (abs > peak) peak = abs;
        sumSq += norm * norm;
      }
    } else if (dataChunkValid && isValidFloat32) {
      for (let i = 0; i < sampleCount; i++) {
        const f = view.getFloat32(44 + i * 4, true);
        if (!Number.isFinite(f)) {
          hasNonFiniteSamples = true;
          continue;
        }
        const abs = Math.abs(f);
        if (abs > peak) peak = abs;
        sumSq += f * f;
      }
    }

    const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
    const peakDb = linearToDb(peak);
    const rmsDb = linearToDb(rms);
    const isNonSilent = peakDb > -80 && rmsDb > -80;

    if (sampleCount <= 0 || durationSec <= 0) {
      errors.push('El archivo WAV no contiene muestras válidas.');
    }
    if (hasNonFiniteSamples) {
      errors.push('Se detectaron muestras NaN o infinitas.');
    }
    if (!isNonSilent) {
      errors.push(
        `Audio silencioso detectado (pico ${peakDb.toFixed(1)} dBFS / RMS ${rmsDb.toFixed(1)} dBFS).`,
      );
    }

    const codec = isValidPcm16
      ? 'PCM 16-bit RIFF/WAVE'
      : isValidFloat32
        ? 'IEEE Float 32-bit RIFF/WAVE'
        : `Formato ${audioFormat}`;

    return {
      valid: errors.length === 0,
      errors,
      codec,
      riffHeaderValid,
      waveHeaderValid,
      fmtChunkValid,
      dataChunkValid,
      channels,
      bitsPerSample,
      sampleRate,
      sampleCount,
      durationSec,
      byteLength: buffer.byteLength,
      peakDb,
      rmsDb,
      hasNonFiniteSamples,
      isNonSilent,
    };
  }

  /**
   * Full programmatic WAV verification:
   * 1. Binary RIFF/WAVE/fmt/data integrity check
   * 2. Non-zero, non-silent RMS check
   * 3. Genuine playability decode check via `AudioBufferManager` (reusing the single shared `AudioContext`).
   */
  async verifyWavBlob(blob: Blob): Promise<WavVerificationResult> {
    const arrayBuffer = await blob.arrayBuffer();
    const binaryReport = this.verifyWavArrayBuffer(arrayBuffer);
    if (!binaryReport.valid) {
      return { ...binaryReport, decodeVerified: false };
    }

    try {
      const decoded = await this.bufferManager.decodeArrayBuffer(arrayBuffer, {
        register: false,
      });
      return {
        ...binaryReport,
        decodeVerified: true,
        decodedDurationSec: decoded.durationSec,
        decodedSampleRate: decoded.sampleRate,
      };
    } catch (err) {
      return {
        ...binaryReport,
        valid: false,
        decodeVerified: false,
        errors: [
          ...binaryReport.errors,
          `Error de decodificación Web Audio: ${
            err instanceof Error ? err.message : String(err)
          }`,
        ],
      };
    }
  }

  /**
   * Generates a clean structured JSON manifest for an exported audio asset.
   */
  buildAssetManifestJson(params: {
    wavFilename: string;
    origin: AudioAssetOrigin;
    sampleRate: number;
    bitDepth: WavBitDepth;
    channels: number;
    durationSec: number;
    peakDb: number;
    rmsDb: number;
    normalized: boolean;
    dsp: AudioDspParams;
    verification: WavVerificationResult;
    extra?: Record<string, unknown>;
  }): { json: string; blob: Blob } {
    const payload = {
      studio: 'VoiceForge Studio',
      formatVersion: '6.0',
      origin: params.origin,
      exportedAt: new Date().toISOString(),
      wavFile: params.wavFilename,
      sampleRate: params.sampleRate,
      bitDepth: params.bitDepth,
      channels: params.channels,
      normalized: params.normalized,
      durationSec: Number(params.durationSec.toFixed(3)),
      peakDb: Number(params.peakDb.toFixed(2)),
      rmsDb: Number(params.rmsDb.toFixed(2)),
      dsp: params.dsp,
      verification: {
        codec: params.verification.codec,
        valid: params.verification.valid,
        sampleCount: params.verification.sampleCount,
        decodeVerified: params.verification.decodeVerified,
      },
      ...(params.extra ?? {}),
    };
    const json = JSON.stringify(payload, null, 2);
    return {
      json,
      blob: new Blob([json], { type: 'application/json' }),
    };
  }

  triggerDownload(blob: Blob, filename: string): void {
    if (typeof document === 'undefined') return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 250);
  }
}
