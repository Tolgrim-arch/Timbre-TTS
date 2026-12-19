import {
  Activity,
  Info,
  Package,
  Pause,
  Play,
  RotateCw,
  Settings,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_EXPORT_SAMPLE_RATES,
  CodecCapabilityInfo,
  CompanionExportOptions,
  ExportAudioFormat,
  ExportBitDepth,
  ExportBitrateKbps,
  ExportChannelMode,
  ExportJobProgress,
  ExportJobResult,
  ExportMetadataFields,
  ExportProcessingMode,
  ExportScopeTarget,
  ExportTimeRegionMode,
  ExportableScriptBlockInput,
  GeneratedExportFile,
  LOUDNESS_TARGET_PRESETS,
  MultitrackProject,
  PlaybackSelectionRange,
  RenpyExportOptions,
  RenpyPreviewLineInput,
  buildRenpyScriptContent,
  createDefaultCompanionOptions,
  createDefaultRenpyOptions,
  detectCodecCapabilities,
  getAudioCore,
  getExtensionForFormat,
  resolveEffectiveSampleRateForFormat,
  runSoundAssetExportJob,
  sanitizeAsciiSlug,
} from '../../audio/core';
import { THEME } from '../../constants';
import { useI18n, type TranslationKey } from '../../i18n';
import type { MasteringConfig, MasteringPreset } from '../../presets';
import { clamp, gameAudio } from '../../utils/helper';

export interface ExportWorkspaceProps {
  projectName: string;
  activeBlock: ExportableScriptBlockInput | null;
  allScriptBlocks: ExportableScriptBlockInput[];
  multitrackProject: MultitrackProject;
  activeSelection: PlaybackSelectionRange | null;
  masteringConfig: MasteringConfig;
  masteringPresets: MasteringPreset[];
  activeMasteringPresetId: string;
  onApplyMasteringPreset: (preset: MasteringPreset) => void;
  onUpdateMasteringConfig: (patch: Partial<MasteringConfig>) => void;
  onUpdateMultitrackLoudness: (patch: {
    normalizationEnabled?: boolean;
    targetLufs?: number;
    peakLimiterEnabled?: boolean;
    peakCeilingDb?: number;
    limiterReleaseMs?: number;
  }) => void;
  onStopAllAudio: () => void;
  onImportAudio?: () => void;
  onGoToScript?: () => void;
  onNotify: (text: string, tone?: 'ok' | 'warn' | 'err') => void;
}

function formatSizeLocale(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  if (bytes >= 1024 * 1024) {
    return `${nf.format(bytes / (1024 * 1024))} MB`;
  }
  return `${nf.format(bytes / 1024)} KB`;
}

function formatSrLabelLocale(sr: number, locale: string): string {
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  if (sr === 22050) return `${nf.format(22.05)} kHz`;
  if (sr === 44100) return `${nf.format(44.1)} kHz`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(sr / 1000)} kHz`;
}

const SCOPE_OPTIONS: Array<{
  id: ExportScopeTarget;
  label: string;
  shortDesc: string;
}> = [
  {
    id: 'original_audio',
    label: 'Audio original',
    shortDesc: 'Audio sin comprimir y sin efectos',
  },
  {
    id: 'processed_audio',
    label: 'Audio procesado',
    shortDesc: 'Clip activo con efectos de voz, recortes y volumen general',
  },
  {
    id: 'individual_clips',
    label: 'Clips por separado',
    shortDesc: 'Cada bloque del guion en su propio archivo',
  },
  {
    id: 'independent_tracks',
    label: 'Pistas por separado',
    shortDesc: 'Cada pista multipista en su propio archivo',
  },
  {
    id: 'full_mix',
    label: 'Mezcla completa',
    shortDesc: 'Mezcla final con efectos y volumen equilibrado',
  },
  {
    id: 'dialogue_package',
    label: 'Paquete de diálogos',
    shortDesc: 'Audios + TXT + SRT + WebVTT + JSON + Ren\'Py',
  },
  {
    id: 'zip_package',
    label: 'Paquete ZIP',
    shortDesc: 'Empaqueta y verifica todos los archivos en .zip',
  },
];

export const ExportWorkspace: React.FC<ExportWorkspaceProps> = ({
  projectName,
  activeBlock,
  allScriptBlocks,
  multitrackProject,
  activeSelection,
  masteringConfig,
  masteringPresets,
  activeMasteringPresetId,
  onApplyMasteringPreset,
  onUpdateMasteringConfig,
  onUpdateMultitrackLoudness,
  onStopAllAudio,
  onImportAudio,
  onGoToScript,
  onNotify,
}) => {
  const { locale, t, tr, formatNumber } = useI18n();
  const formatSize = useCallback(
    (bytes: number) => formatSizeLocale(bytes, locale),
    [locale],
  );
  const formatSrLabel = useCallback(
    (sr: number) => formatSrLabelLocale(sr, locale),
    [locale],
  );
  const audioCore = getAudioCore();

  // Real runtime codec capability matrix
  const [codecs, setCodecs] = useState<CodecCapabilityInfo[]>([]);
  const [isProbingCodecs, setIsProbingCodecs] = useState(true);

  // Core export parameters
  const [scope, setScope] = useState<ExportScopeTarget>('processed_audio');
  const [processingMode, setProcessingMode] =
    useState<ExportProcessingMode>('processed');
  const [format, setFormat] = useState<ExportAudioFormat>('wav');
  const [sampleRate, setSampleRate] = useState<
    16000 | 22050 | 24000 | 44100 | 48000
  >(masteringConfig.sampleRate);
  const [bitDepth, setBitDepth] = useState<ExportBitDepth>(
    masteringConfig.bitDepth === 32 ? 32 : 16,
  );
  const [bitrateKbps, setBitrateKbps] = useState<ExportBitrateKbps>(192);
  const [channels, setChannels] = useState<ExportChannelMode>(
    masteringConfig.channels,
  );
  const [outputBaseName, setOutputBaseName] = useState<string>(() =>
    sanitizeAsciiSlug(projectName, 'timbre_tts_project'),
  );
  const [namingPattern, setNamingPattern] = useState<string>(
    '{indice}_{personaje}_{bloque}',
  );

  // Time region
  const [timeRegionMode, setTimeRegionMode] =
    useState<ExportTimeRegionMode>('all');
  const [customStartSec, setCustomStartSec] = useState<number>(0);
  const [customEndSec, setCustomEndSec] = useState<number>(5);

  // Embedded metadata
  const [metadata, setMetadata] = useState<ExportMetadataFields>(() => ({
    title: activeBlock?.title || projectName,
    artist: activeBlock?.speakerName || 'Timbre TTS',
    project: projectName,
    language:
      locale === 'es'
        ? 'es'
        : locale === 'zh-CN'
          ? 'zh-CN'
          : locale === 'ja'
            ? 'ja'
            : locale === 'ko'
              ? 'ko'
              : locale === 'ru'
                ? 'ru'
                : 'en',
    comment:
      locale === 'es'
        ? 'Exportado con Timbre TTS'
        : locale === 'zh-CN'
          ? '使用 Timbre TTS 导出'
          : locale === 'ja'
            ? 'Timbre TTS でエクスポート'
            : locale === 'ko'
              ? 'Timbre TTS로 내보냄'
              : locale === 'ru'
                ? 'Экспортировано из Timbre TTS'
                : 'Exported with Timbre TTS',
    encoder: 'Timbre TTS',
  }));

  // Companion files & Ren'Py Profile
  const [companions, setCompanions] = useState<CompanionExportOptions>(() =>
    createDefaultCompanionOptions(),
  );
  const [renpy, setRenpy] = useState<RenpyExportOptions>(() =>
    createDefaultRenpyOptions(),
  );
  const [showRenpyPreview, setShowRenpyPreview] = useState(false);

  // Multi-file selection subsets
  const [selectedBlockIds, setSelectedBlockIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [applyVadDuckingOnStems, setApplyVadDuckingOnStems] = useState(true);
  const [zipBundleSource, setZipBundleSource] = useState<
    'dialogue_package' | 'individual_clips' | 'independent_tracks' | 'full_mix'
  >('dialogue_package');

  // Job execution, progress, verification & playback state
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportJobProgress | null>(null);
  const [lastResult, setLastResult] = useState<ExportJobResult | null>(null);
  const [playingFileId, setPlayingFileId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const probeCodecs = useCallback(async (force = false) => {
    setIsProbingCodecs(true);
    try {
      const list = await detectCodecCapabilities(force);
      setCodecs(list);
    } finally {
      setIsProbingCodecs(false);
    }
  }, []);

  useEffect(() => {
    void probeCodecs(false);
  }, [probeCodecs]);

  // Keep sampleRate & channels loosely synced when user switches Mastering Preset
  useEffect(() => {
    setSampleRate(masteringConfig.sampleRate);
    setChannels(masteringConfig.channels);
    if (format === 'wav') {
      setBitDepth(masteringConfig.bitDepth === 32 ? 32 : 16);
    }
  }, [
    masteringConfig.sampleRate,
    masteringConfig.channels,
    masteringConfig.bitDepth,
    format,
  ]);

  const activeCodecInfo = useMemo(
    () => codecs.find((c) => c.format === format) ?? codecs[0] ?? null,
    [codecs, format],
  );

  const effectiveSampleRate = useMemo(
    () => resolveEffectiveSampleRateForFormat(format, sampleRate),
    [format, sampleRate],
  );

  const masterLoudness = multitrackProject.master.loudness;

  const blocksWithPcmCount = useMemo(
    () =>
      allScriptBlocks.filter((b) => {
        const a = b.assetId ? audioCore.buffers.getAsset(b.assetId) : undefined;
        return Boolean(a && !a.isDisposed() && a.length > 0);
      }).length,
    [allScriptBlocks, audioCore],
  );

  const tracksWithClips = useMemo(
    () =>
      multitrackProject.tracks.filter((t) =>
        multitrackProject.clips.some((c) => c.trackId === t.id),
      ),
    [multitrackProject],
  );

  // Live Ren'Py .rpy preview built strictly from real PCM blocks
  const renpyPreviewCode = useMemo(() => {
    const ext = getExtensionForFormat(format);
    const chosenBlocks =
      selectedBlockIds.size > 0
        ? allScriptBlocks.filter((b) => selectedBlockIds.has(b.id))
        : allScriptBlocks;
    const lines: RenpyPreviewLineInput[] = [];
    let cursor = 0;

    for (const block of chosenBlocks) {
      const asset = block.assetId
        ? audioCore.buffers.getAsset(block.assetId)
        : undefined;
      if (!asset || asset.isDisposed() || asset.length === 0) continue;

      const dur =
        block.editDocument && block.editDocument.regions.length > 0
          ? block.editDocument.regions.reduce(
              (s, r) =>
                s + Math.max(0, r.sourceEndSample - r.sourceStartSample) / asset.sampleRate,
              0,
            )
          : asset.durationSec;
      cursor += Math.max(0, block.pauseBeforeMs / 1000);
      const startSec = cursor;
      const endSec = startSec + dur;
      cursor = endSec + Math.max(0, block.pauseAfterMs / 1000);

      const idxStr = String(lines.length + 1).padStart(2, '0');
      const spkSlug = sanitizeAsciiSlug(block.speakerName || 'voz', 'voz');
      const prefSlug = sanitizeAsciiSlug(renpy.filePrefix || 'dlg', 'dlg');
      lines.push({
        index: lines.length,
        blockId: block.id,
        title: block.title,
        speakerName: block.speakerName,
        text: block.text,
        audioFilename: `${prefSlug}_${idxStr}_${spkSlug}.${ext}`,
        realDurationSec: dur,
        startSec,
        endSec,
        pauseAfterMs: block.pauseAfterMs,
      });
    }

    return buildRenpyScriptContent(lines, renpy, projectName);
  }, [
    allScriptBlocks,
    selectedBlockIds,
    audioCore,
    format,
    renpy,
    projectName,
  ]);

  const handleActivateRenpyPreset = useCallback(() => {
    setScope('dialogue_package');
    setProcessingMode('processed');
    setRenpy((prev) => ({ ...prev, enabled: true }));
    setCompanions({
      includeTxt: true,
      includeSrt: true,
      includeVtt: true,
      includeJsonManifest: true,
      includeRenpy: true,
      packageAsZip: true,
    });
    setShowRenpyPreview(true);
    // Prefer OGG Opus if genuinely supported by WebCodecs, otherwise FLAC or WAV
    const opusCap = codecs.find((c) => c.format === 'ogg_opus');
    if (opusCap?.available) {
      setFormat('ogg_opus');
      setSampleRate(48000);
    }
    gameAudio.playConfirmSelect();
    onNotify(
      "Perfil Ren'Py activado: script .rpy, renpy_voice_map.json, subtítulos y paquete ZIP game/audio/voice/.",
      'ok',
    );
  }, [codecs, onNotify]);

  const handleSelectFormat = useCallback(
    (cap: CodecCapabilityInfo) => {
      if (!cap.available) {
        gameAudio.playErrorBuzz();
        onNotify(
          'Este navegador no incluye soporte para exportar en este formato. Elige WAV o FLAC para obtener un archivo compatible.',
          'warn',
        );
        return;
      }
      setFormat(cap.format);
      if (cap.forcedSampleRate) {
        setSampleRate(cap.forcedSampleRate);
      } else if (!cap.supportedSampleRates.includes(sampleRate)) {
        setSampleRate(cap.supportedSampleRates[cap.supportedSampleRates.length - 1]);
      }
      if (cap.supportedBitDepths.length > 0 && !cap.supportedBitDepths.includes(bitDepth)) {
        setBitDepth(cap.supportedBitDepths[0]);
      }
      if (
        cap.supportedBitratesKbps.length > 0 &&
        !cap.supportedBitratesKbps.includes(bitrateKbps)
      ) {
        setBitrateKbps(192);
      }
      gameAudio.playCrispClick();
    },
    [sampleRate, bitDepth, bitrateKbps, onNotify],
  );

  const handleRunExport = useCallback(
    async (autoDownload: boolean) => {
      if (isExporting) return;
      if (activeCodecInfo && !activeCodecInfo.available) {
        gameAudio.playErrorBuzz();
        onNotify(
          'Este navegador no incluye soporte para exportar en este formato. Elige WAV o FLAC para obtener un archivo compatible.',
          'err',
        );
        return;
      }

      onStopAllAudio();
      setPlayingFileId(null);
      const controller = new AbortController();
      abortRef.current = controller;
      setIsExporting(true);
      setProgress({
        stage: 'Generando archivo de audio…',
        current: 0,
        total: 100,
        percent: 5,
      });

      try {
        const result = await runSoundAssetExportJob({
          audioCore,
          projectName,
          scope,
          processingMode,
          encoding: {
            format,
            sampleRate: effectiveSampleRate,
            bitDepth,
            bitrateKbps,
            channels,
            metadata,
          },
          outputBaseName,
          namingPattern,
          timeRegion: {
            mode: timeRegionMode,
            selection: activeSelection,
            customStartSec,
            customEndSec,
          },
          loudness: {
            loudnessConfig: {
              normalizationEnabled: masterLoudness.normalizationEnabled,
              targetLufs: masterLoudness.targetLufs,
              peakLimiterEnabled: masterLoudness.peakLimiterEnabled,
              peakCeilingDb: masterLoudness.peakCeilingDb,
              limiterReleaseMs: masterLoudness.limiterReleaseMs,
            },
            subSonicHighPassHz: masteringConfig.subSonicHighPassHz,
            outputGainDb: masteringConfig.outputGainDb,
          },
          companions,
          renpy,
          activeBlock,
          allScriptBlocks,
          selectedBlockIds,
          multitrackProject,
          selectedTrackIds,
          applyVadDuckingOnStems,
          zipBundleSource,
          onProgress: (p) => setProgress(p),
          signal: controller.signal,
        });

        setLastResult(result);

        if (autoDownload) {
          if (result.zipFile) {
            audioCore.exporter.triggerDownload(
              result.zipFile.blob,
              result.zipFile.filename,
            );
          } else {
            for (const f of result.files) {
              audioCore.exporter.triggerDownload(f.blob, f.filename);
            }
          }
        }

        if (result.allVerified) {
          gameAudio.playConfirmSelect();
          const summaryMsg = result.zipFile
            ? tr(
                `Paquete ZIP verificado (${result.files.length} archivos · ${formatSize(result.zipFile.bytes)}) listo en ${result.elapsedMs} ms.`,
                `Verified ZIP bundle (${result.files.length} files · ${formatSize(result.zipFile.bytes)}) ready in ${result.elapsedMs} ms.`,
                `已校验 ZIP 压缩包（${result.files.length} 个文件 · ${formatSize(result.zipFile.bytes)}），耗时 ${result.elapsedMs} ms。`,
                `検証済み ZIP パッケージ（${result.files.length} 件 · ${formatSize(result.zipFile.bytes)}）を作成しました（${result.elapsedMs} ms）。`,
                `검증된 ZIP 패키지(${result.files.length}개 파일 · ${formatSize(result.zipFile.bytes)})가 ${result.elapsedMs} ms 만에 준비되었습니다.`,
                `Проверенный ZIP-архив (${result.files.length} файл. · ${formatSize(result.zipFile.bytes)}) готов за ${result.elapsedMs} мс.`,
              )
            : tr(
                `${result.files.length} archivo(s) verificados y exportados en ${result.elapsedMs} ms.`,
                `${result.files.length} file(s) verified and exported in ${result.elapsedMs} ms.`,
                `已校验并导出 ${result.files.length} 个文件，耗时 ${result.elapsedMs} ms。`,
                `${result.files.length} 件のファイルを検証して書き出しました（${result.elapsedMs} ms）。`,
                `파일 ${result.files.length}개를 검증하여 ${result.elapsedMs} ms 만에 내보냈습니다.`,
                `Проверено и экспортировано файлов: ${result.files.length} за ${result.elapsedMs} мс.`,
              );
          onNotify(summaryMsg, 'ok');
        } else {
          gameAudio.playErrorBuzz();
          onNotify(
            tr(
              'Exportación completada con advertencias/errores en la tabla de verificación.',
              'Export finished with warnings or errors in the verification table.',
              '导出完成，但校验表中存在警告或错误。',
              '書き出しは完了しましたが、検証テーブルに警告またはエラーがあります。',
              '내보내기가 완료되었지만 검증 테이블에 경고 또는 오류가 있습니다.',
              'Экспорт завершён с предупреждениями или ошибками в таблице проверки.',
            ),
            'warn',
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          onNotify(
            tr('Exportación cancelada.', 'Export cancelled.', '已取消导出。', '書き出しをキャンセルしました。', '내보내기가 취소되었습니다.', 'Экспорт отменён.'),
            'warn',
          );
        } else {
          gameAudio.playErrorBuzz();
          onNotify(
            err instanceof Error
              ? err.message
              : tr('Error durante la exportación.', 'Export failed.', '导出失败。', '書き出しに失敗しました。', '내보내기 중 오류가 발생했습니다.', 'Ошибка при экспорте.'),
            'err',
          );
        }
      } finally {
        abortRef.current = null;
        setIsExporting(false);
        setProgress(null);
      }
    },
    [
      isExporting,
      activeCodecInfo,
      onStopAllAudio,
      audioCore,
      projectName,
      scope,
      processingMode,
      format,
      effectiveSampleRate,
      bitDepth,
      bitrateKbps,
      channels,
      metadata,
      outputBaseName,
      namingPattern,
      timeRegionMode,
      activeSelection,
      customStartSec,
      customEndSec,
      masterLoudness,
      masteringConfig,
      companions,
      renpy,
      activeBlock,
      allScriptBlocks,
      selectedBlockIds,
      multitrackProject,
      selectedTrackIds,
      applyVadDuckingOnStems,
      zipBundleSource,
      onNotify,
    ],
  );

  const handlePlayVerifiedAudioFile = useCallback(
    async (file: GeneratedExportFile) => {
      if (file.kind !== 'audio') return;

      if (playingFileId === file.id && audioCore.transport.isPlaying()) {
        onStopAllAudio();
        setPlayingFileId(null);
        return;
      }

      onStopAllAudio();
      try {
        const arrBuf = await file.blob.arrayBuffer();
        const decoded = await audioCore.buffers.decodeArrayBuffer(arrBuf, {
          register: false,
        });
        setPlayingFileId(file.id);
        const started = await audioCore.transport.playBuffer(
          decoded.audioBuffer,
          {
            offsetSec: 0,
            loop: false,
            bypassDsp: true,
            onEnded: () => setPlayingFileId(null),
          },
        );
        if (!started) {
          setPlayingFileId(null);
        }
      } catch (err) {
        setPlayingFileId(null);
        gameAudio.playErrorBuzz();
        onNotify(
          `No se pudo reproducir ${file.filename}: ${err instanceof Error ? err.message : String(err)}`,
          'err',
        );
      }
    },
    [playingFileId, audioCore, onStopAllAudio, onNotify],
  );

  const handleCopyRenpyPreview = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(renpyPreviewCode).then(() => {
        gameAudio.playConfirmSelect();
        onNotify(
          tr(
            "Script Ren'Py (.rpy) copiado al portapapeles.",
            "Ren'Py script (.rpy) copied to clipboard.",
            "已将 Ren'Py 脚本 (.rpy) 复制到剪贴板。",
            "Ren'Py スクリプト (.rpy) をクリップボードにコピーしました。",
            "Ren'Py 스크립트(.rpy)가 클립보드에 복사되었습니다.",
            "Скрипт Ren'Py (.rpy) скопирован в буфер обмена.",
          ),
          'ok',
        );
      });
    }
  }, [renpyPreviewCode, onNotify, tr]);

  const showBlockSelector =
    scope === 'individual_clips' ||
    scope === 'dialogue_package' ||
    (scope === 'zip_package' &&
      (zipBundleSource === 'dialogue_package' ||
        zipBundleSource === 'individual_clips'));

  const showTrackSelector =
    scope === 'independent_tracks' ||
    (scope === 'zip_package' && zipBundleSource === 'independent_tracks');

  const showTimeRegionControls =
    scope === 'original_audio' ||
    scope === 'processed_audio' ||
    scope === 'full_mix' ||
    scope === 'independent_tracks';

  const metadataFormatHint =
    format === 'wav'
      ? 'RIFF LIST/INFO (INAM, IART, IPRD, ICMT, ISFT, ICRD)'
      : format === 'flac'
        ? 'VORBIS_COMMENT (TITLE, ARTIST, ALBUM, COMMENT, LANGUAGE, ENCODER)'
        : format === 'ogg_opus'
          ? 'OpusTags (TITLE, ARTIST, ALBUM, COMMENT, LANGUAGE, ENCODER)'
          : format === 'aac_m4a'
            ? 'ISO BMFF udta/meta/ilst (©nam, ©ART, ©alb, ©cmt, ©too)'
            : 'ID3v2.4 (TIT2, TPE1, TALB, TSSE)';

  const allReportFiles = useMemo(() => {
    if (!lastResult) return [];
    return lastResult.zipFile
      ? [lastResult.zipFile, ...lastResult.files]
      : lastResult.files;
  }, [lastResult]);

  return (
    <div
      className="flex flex-col flex-1 min-h-0 h-full overflow-hidden"
      style={{ backgroundColor: THEME.bgDeep, color: THEME.textPrimary }}
    >
      {/* TOP TOOLBAR */}
      <div
        className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0"
        style={{ backgroundColor: '#15181C' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: '#E6EAEF' }}>
            {t('exp.title')}
          </h2>
          <span className="text-[12.5px] hidden sm:inline" style={{ color: '#7D8694' }}>
            {t('exp.subtitle')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleActivateRenpyPreset}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium flex items-center gap-1.5 hover:bg-[#1E2228] cursor-pointer"
            style={{
              backgroundColor: renpy.enabled ? '#212A24' : 'transparent',
              color: renpy.enabled ? THEME.accentLight : '#A7B0BA',
            }}
          >
            <Sparkles size={13} />
            <span>{t('exp.renpyProfile')}</span>
          </button>

          {isExporting && (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#C46666] hover:bg-[#241B1B] cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          )}

          <button
            type="button"
            disabled={isExporting || Boolean(activeCodecInfo && !activeCodecInfo.available)}
            onClick={() => void handleRunExport(false)}
            className="px-2.5 py-1.5 rounded-[4px] text-[12.5px] font-medium text-[#C6CDD5] hover:text-[#ECEFF3] hover:bg-[#1E2228] disabled:opacity-40 cursor-pointer"
          >
            {t('exp.verify')}
          </button>

          <button
            type="button"
            disabled={isExporting || Boolean(activeCodecInfo && !activeCodecInfo.available)}
            onClick={() => void handleRunExport(true)}
            className="px-4 py-1.5 rounded-[4px] text-[13px] font-semibold disabled:opacity-40 hover:opacity-95 cursor-pointer"
            style={{
              backgroundColor: THEME.accentPrimary,
              color: '#0F1410',
            }}
          >
            {isExporting ? t('exp.exporting') : t('exp.export')}
          </button>
        </div>
      </div>

      {/* PROGRESS BAR */}
      {isExporting && progress && (
        <div
          className="px-3 py-1.5 border-b flex flex-col gap-1 shrink-0"
          style={{
            backgroundColor: THEME.bgSurface,
            borderColor: THEME.borderSubtle,
          }}
        >
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span style={{ color: THEME.accentLight }}>{progress.stage}</span>
            <span style={{ color: THEME.textSecondary }}>{progress.percent}%</span>
          </div>
          <div
            className="w-full h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: THEME.bgDeep }}
          >
            <div
              className="h-full transition-all duration-150"
              style={{
                width: `${progress.percent}%`,
                backgroundColor: THEME.accentPrimary,
              }}
            />
          </div>
        </div>
      )}

      {/* MAIN SCROLLABLE STUDIO BODY (open calm vertical rhythm, zero box-inside-box) */}
      <div className="flex-1 min-h-0 overflow-y-auto touch-auto px-5 py-5 flex flex-col gap-7">
        {/* Actionable Empty State when no exportable PCM exists yet */}
        {blocksWithPcmCount === 0 && multitrackProject.clips.length === 0 && (
          <div
            className="border border-dashed px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px] rounded-[6px]"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: THEME.warningAmber,
              color: THEME.textPrimary,
            }}
          >
            <div className="flex flex-col gap-0.5 min-w-0">
              <strong style={{ color: THEME.warningAmber }}>
                {t('exp.emptyTitle')}
              </strong>
              <span className="text-[12.5px]" style={{ color: THEME.textSecondary }}>
                {t('exp.emptyDesc')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onImportAudio && (
                <button
                  type="button"
                  onClick={onImportAudio}
                  className="h-9 px-3.5 rounded-[6px] text-[12.5px] font-semibold cursor-pointer"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    color: THEME.accentTextOn,
                  }}
                >
                  {t('common.importAudioLocal')}
                </button>
              )}
              {onGoToScript && (
                <button
                  type="button"
                  onClick={onGoToScript}
                  className="h-9 px-3.5 rounded-[6px] border text-[12.5px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: THEME.bgSurface,
                    borderColor: THEME.borderStrong,
                    color: THEME.textPrimary,
                  }}
                >
                  {t('exp.goToGenerate')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* 1. ALL 7 EXPORT SCOPES (flat surface selection) */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold" style={{ color: '#E6EAEF' }}>
              {t('exp.scope')}
            </h3>
            <span className="text-[12px] font-mono" style={{ color: '#7D8694' }}>
              {tr('Bloques PCM', 'PCM blocks')} {blocksWithPcmCount}/{allScriptBlocks.length} · {tr('Pistas', 'Tracks')}{' '}
              {tracksWithClips.length}/{multitrackProject.tracks.length}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7 gap-2">
            {SCOPE_OPTIONS.map((opt) => {
              const active = scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.shortDesc}
                  onClick={() => {
                    setScope(opt.id);
                    if (opt.id === 'original_audio') {
                      setProcessingMode('original');
                    } else if (opt.id === 'processed_audio') {
                      setProcessingMode('processed');
                    }
                    if (opt.id === 'zip_package') {
                      setCompanions((prev) => ({ ...prev, packageAsZip: true }));
                    }
                    gameAudio.playCrispClick();
                  }}
                  className="rounded-[5px] px-3 py-2.5 text-left flex flex-col gap-0.5 transition-colors hover:bg-[#1E2228] cursor-pointer"
                  style={{
                    backgroundColor: active ? '#212A24' : '#16191E',
                    borderLeft: active
                      ? `2px solid ${THEME.accentPrimary}`
                      : '2px solid transparent',
                  }}
                >
                  <span
                    className="text-[13px] font-medium leading-tight"
                    style={{
                      color: active ? THEME.accentLight : '#DCE1E8',
                    }}
                  >
                    {t(`exp.scope.${opt.id}` as TranslationKey)}
                  </span>
                </button>
              );
            })}
          </div>

          {scope === 'zip_package' && (
            <div
              className="rounded-md border px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{
                backgroundColor: THEME.bgDeep,
                borderColor: THEME.borderSubtle,
              }}
            >
              <span style={{ color: THEME.textSecondary }}>
                Contenido del paquete ZIP:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {
                      id: 'dialogue_package',
                      label: "Paquete de diálogos / Ren'Py",
                    },
                    { id: 'individual_clips', label: 'Clips individuales' },
                    {
                      id: 'independent_tracks',
                      label: 'Pistas por separado (stems)',
                    },
                    { id: 'full_mix', label: 'Mezcla completa + complementos' },
                  ] as const
                ).map((sub) => {
                  const active = zipBundleSource === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        setZipBundleSource(sub.id);
                        gameAudio.playCrispClick();
                      }}
                      className="px-2 py-1 rounded border text-[11px] font-semibold"
                      style={{
                        backgroundColor: active
                          ? THEME.accentTint
                          : THEME.bgSurface,
                        borderColor: active
                          ? THEME.accentPrimary
                          : THEME.borderSubtle,
                        color: active ? THEME.accentLight : THEME.textSecondary,
                      }}
                    >
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* 2. TWO-COLUMN PROFESSIONAL CONFIG GRID */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
          {/* LEFT COLUMN (7 cols): REAL CODEC MATRIX + AUDIO PARAMS + LOUDNESS + METADATA */}
          <div className="xl:col-span-7 flex flex-col gap-3">
            {/* CODEC CAPABILITY MATRIX (flat matte cards) */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold" style={{ color: '#E6EAEF' }}>
                  {t('exp.formatCodec')}
                </h3>
                <button
                  type="button"
                  onClick={() => void probeCodecs(true)}
                  className="px-2 py-1 rounded-[4px] text-[12px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCw size={12} />
                  <span>{isProbingCodecs ? t('exp.probing') : t('exp.reverify')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {codecs.map((cap) => {
                  const selected = format === cap.format && cap.available;
                  return (
                    <button
                      key={cap.format}
                      type="button"
                      disabled={!cap.available}
                      title={cap.reason}
                      onClick={() => handleSelectFormat(cap)}
                      className="rounded-[5px] px-3 py-2.5 text-left flex flex-col gap-1 transition-colors hover:bg-[#1E2228] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      style={{
                        backgroundColor: selected ? '#212A24' : '#16191E',
                        borderLeft: selected
                          ? `2px solid ${THEME.accentPrimary}`
                          : '2px solid transparent',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="text-[13.5px] font-medium"
                          style={{
                            color: selected
                              ? THEME.accentLight
                              : cap.available
                                ? '#E6EAEF'
                                : '#7D8694',
                          }}
                        >
                          {cap.label}
                        </span>
                        <span
                          className="text-[11px] font-mono shrink-0"
                          style={{
                            color: cap.available
                              ? '#8A93A0'
                              : THEME.warningAmber,
                          }}
                        >
                          {cap.available
                            ? cap.lossless
                              ? t('exp.lossless')
                              : t('exp.compatible')
                            : t('exp.unsupported')}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* TECHNICAL AUDIO PARAMETERS & TIME REGION */}
            <section className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold" style={{ color: '#E6EAEF' }}>
                  {t('exp.parameters')}
                </h3>

                {/* Processing Mode Toggle */}
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'original', label: t('exp.procOriginal') },
                      { id: 'processed', label: t('exp.procProcessed') },
                    ] as const
                  ).map((m) => {
                    const lockedOriginal = scope === 'original_audio';
                    const lockedProcessed = scope === 'processed_audio';
                    const disabled =
                      (lockedOriginal && m.id !== 'original') ||
                      (lockedProcessed && m.id !== 'processed');
                    const active = processingMode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setProcessingMode(m.id);
                          gameAudio.playCrispClick();
                        }}
                        className="px-2.5 py-1 rounded-[5px] border text-[12px] font-medium disabled:opacity-40 cursor-pointer"
                        style={{
                          backgroundColor: active
                            ? THEME.accentTint
                            : THEME.bgDeep,
                          borderColor: active
                            ? THEME.accentPrimary
                            : THEME.borderSubtle,
                          color: active ? THEME.accentLight : THEME.textSecondary,
                        }}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sample Rate + Bit Depth / Bitrate + Channels */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {/* Sample Rate */}
                <div className="flex flex-col gap-1">
                  <span className="text-[11px]" style={{ color: THEME.textSecondary }}>
                    {t('exp.sampleRate')}
                  </span>
                  <select
                    aria-label="Frecuencia de muestreo de exportación"
                    value={effectiveSampleRate}
                    disabled={Boolean(activeCodecInfo?.forcedSampleRate)}
                    onChange={(e) => {
                      const sr = Number(e.target.value) as
                        | 16000
                        | 22050
                        | 24000
                        | 44100
                        | 48000;
                      setSampleRate(sr);
                      if (sr === 24000 || sr === 44100 || sr === 48000) {
                        onUpdateMasteringConfig({ sampleRate: sr });
                      }
                    }}
                    className="rounded border px-2 py-1.5 text-xs font-mono disabled:opacity-70"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  >
                    {ALL_EXPORT_SAMPLE_RATES.map((sr) => {
                      const supported =
                        !activeCodecInfo ||
                        activeCodecInfo.supportedSampleRates.includes(sr);
                      return (
                        <option key={sr} value={sr} disabled={!supported}>
                          {formatSrLabel(sr)} ({sr} Hz)
                          {!supported ? ' — no soportado' : ''}
                        </option>
                      );
                    })}
                  </select>
                  {activeCodecInfo?.forcedSampleRate && (
                    <span
                      className="text-[10px]"
                      style={{ color: THEME.warningAmber }}
                    >
                      RFC 7845 fija OGG Opus en 48 kHz (remuestreo offline automático).
                    </span>
                  )}
                </div>

                {/* Bit Depth (WAV/FLAC) OR Bitrate (Opus/AAC/MP3) */}
                {activeCodecInfo && activeCodecInfo.supportedBitDepths.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px]" style={{ color: THEME.textSecondary }}>
                      {t('exp.bitDepth')}
                    </span>
                    <div
                      className="grid gap-1"
                      style={{
                        gridTemplateColumns: `repeat(${activeCodecInfo.supportedBitDepths.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {activeCodecInfo.supportedBitDepths.map((bd) => {
                        const active = bitDepth === bd;
                        return (
                          <button
                            key={bd}
                            type="button"
                            onClick={() => {
                              setBitDepth(bd);
                              if (bd === 16 || bd === 32) {
                                onUpdateMasteringConfig({ bitDepth: bd });
                              }
                              gameAudio.playCrispClick();
                            }}
                            className="py-1.5 rounded border font-mono text-[11px] font-semibold"
                            style={{
                              backgroundColor: active
                                ? THEME.accentTint
                                : THEME.bgDeep,
                              borderColor: active
                                ? THEME.accentPrimary
                                : THEME.borderSubtle,
                              color: active
                                ? THEME.accentLight
                                : THEME.textSecondary,
                            }}
                          >
                            {bd === 32 ? '32-bit f' : `${bd}-bit`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px]" style={{ color: THEME.textSecondary }}>
                      {t('exp.bitrate')}
                    </span>
                    <select
                      aria-label="Bitrate de exportación"
                      value={bitrateKbps}
                      onChange={(e) =>
                        setBitrateKbps(Number(e.target.value) as ExportBitrateKbps)
                      }
                      className="rounded border px-2 py-1.5 text-xs font-mono"
                      style={{
                        backgroundColor: THEME.bgDeep,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textPrimary,
                      }}
                    >
                      {(activeCodecInfo?.supportedBitratesKbps ?? [128, 192, 256]).map(
                        (br) => (
                          <option key={br} value={br}>
                            {br} kbps
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                )}

                {/* Channels */}
                <div className="flex flex-col gap-1">
                  <span className="text-[11px]" style={{ color: THEME.textSecondary }}>
                    {t('exp.channels')}
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { id: 'mono', label: `${t('common.mono')} (1 ch)` },
                        { id: 'stereo', label: `${t('common.stereo')} (2 ch)` },
                      ] as const
                    ).map((ch) => {
                      const active = channels === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setChannels(ch.id);
                            onUpdateMasteringConfig({ channels: ch.id });
                            gameAudio.playCrispClick();
                          }}
                          className="py-1.5 rounded border text-[11px] font-semibold"
                          style={{
                            backgroundColor: active
                              ? THEME.accentTint
                              : THEME.bgDeep,
                            borderColor: active
                              ? THEME.accentPrimary
                              : THEME.borderSubtle,
                            color: active
                              ? THEME.accentLight
                              : THEME.textSecondary,
                          }}
                        >
                          {ch.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Naming & Pattern */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <label className="flex flex-col gap-1 text-[11px]">
                  <span style={{ color: THEME.textSecondary }}>
                    {t('exp.baseFilename')}
                  </span>
                  <input
                    type="text"
                    value={outputBaseName}
                    onChange={(e) => setOutputBaseName(e.target.value)}
                    placeholder="timbre_tts_project"
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>

                <label className="flex flex-col gap-1 text-[11px]">
                  <span style={{ color: THEME.textSecondary }}>
                    {t('exp.batchPattern')}
                  </span>
                  <input
                    type="text"
                    value={namingPattern}
                    onChange={(e) => setNamingPattern(e.target.value)}
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
              </div>

              {/* Time Region Selector */}
              {showTimeRegionControls && (
                <div
                  className="rounded-md border p-2.5 flex flex-col gap-2"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: THEME.borderSubtle,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold" style={{ color: THEME.textSecondary }}>
                      {t('exp.timeRegion')}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {(
                        [
                          { id: 'all', label: t('exp.regionAll') },
                          {
                            id: 'selection',
                            label: activeSelection
                              ? `${t('edit.transport.selection')} (${activeSelection.startSec.toFixed(2)}s–${activeSelection.endSec.toFixed(2)}s)`
                              : t('exp.regionSelectionEmpty'),
                            disabled: !activeSelection,
                          },
                          { id: 'custom', label: t('exp.regionCustom') },
                        ] as const
                      ).map((r) => {
                        const active = timeRegionMode === r.id;
                        const isDisabled = 'disabled' in r && r.disabled;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => {
                              setTimeRegionMode(r.id);
                              gameAudio.playCrispClick();
                            }}
                            className="px-2.5 py-1 rounded-[5px] border text-[11.5px] font-medium disabled:opacity-40 cursor-pointer"
                            style={{
                              backgroundColor: active
                                ? THEME.accentTint
                                : THEME.bgPanel,
                              borderColor: active
                                ? THEME.accentPrimary
                                : THEME.borderSubtle,
                              color: active
                                ? THEME.accentLight
                                : THEME.textSecondary,
                            }}
                          >
                            {r.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {timeRegionMode === 'custom' && (
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                      <label className="flex flex-col gap-0.5">
                        <span style={{ color: THEME.textMuted }}>{t('exp.startSec')}</span>
                        <input
                          type="number"
                          min={0}
                          step={0.05}
                          value={customStartSec}
                          onChange={(e) =>
                            setCustomStartSec(Math.max(0, Number(e.target.value) || 0))
                          }
                          className="rounded border px-2 py-1 bg-[#17191D]"
                          style={{
                            borderColor: THEME.borderSubtle,
                            color: THEME.textPrimary,
                          }}
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span style={{ color: THEME.textMuted }}>{t('exp.endSec')}</span>
                        <input
                          type="number"
                          min={0.05}
                          step={0.05}
                          value={customEndSec}
                          onChange={(e) =>
                            setCustomEndSec(
                              Math.max(customStartSec + 0.05, Number(e.target.value) || 0.5),
                            )
                          }
                          className="rounded border px-2 py-1 bg-[#17191D]"
                          style={{
                            borderColor: THEME.borderSubtle,
                            color: THEME.textPrimary,
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              {/* Loudness BS.1770 & True Peak Limiter (Synced with Mixer & Mastering) */}
              {processingMode === 'processed' && (
                <div
                  className="rounded-md border p-2.5 flex flex-col gap-2"
                  style={{
                    backgroundColor: THEME.bgDeep,
                    borderColor: 'rgba(126, 154, 132, 0.35)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-semibold flex items-center gap-1.5"
                      style={{ color: THEME.accentLight }}
                    >
                      <Activity size={12} />
                      <span>
                        Normalización ITU-R BS.1770 (LUFS) y Limitador True Peak
                      </span>
                    </span>
                    <select
                      aria-label="Preajuste de Masterización"
                      value={activeMasteringPresetId}
                      onChange={(e) => {
                        const mp = masteringPresets.find(
                          (p) => p.id === e.target.value,
                        );
                        if (mp) onApplyMasteringPreset(mp);
                      }}
                      className="rounded border px-2 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: THEME.bgPanel,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textPrimary,
                      }}
                    >
                      {masteringPresets.map((mp) => (
                        <option key={mp.id} value={mp.id}>
                          Master: {mp.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <label className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 cursor-pointer" style={{ borderColor: THEME.borderSubtle, backgroundColor: THEME.bgPanel }}>
                      <span style={{ color: THEME.textSecondary }}>
                        Normalizar sonoridad LUFS
                      </span>
                      <input
                        type="checkbox"
                        checked={masterLoudness.normalizationEnabled}
                        onChange={(e) => {
                          onUpdateMultitrackLoudness({
                            normalizationEnabled: e.target.checked,
                          });
                          onUpdateMasteringConfig({
                            enableNormalization: e.target.checked,
                          });
                        }}
                        className="w-4 h-4"
                        style={{ accentColor: THEME.accentPrimary }}
                      />
                    </label>

                    <label className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 cursor-pointer" style={{ borderColor: THEME.borderSubtle, backgroundColor: THEME.bgPanel }}>
                      <span style={{ color: THEME.textSecondary }}>
                        Limitador Brickwall (dBTP)
                      </span>
                      <input
                        type="checkbox"
                        checked={masterLoudness.peakLimiterEnabled}
                        onChange={(e) => {
                          onUpdateMultitrackLoudness({
                            peakLimiterEnabled: e.target.checked,
                          });
                          onUpdateMasteringConfig({
                            limiterEnabled: e.target.checked,
                          });
                        }}
                        className="w-4 h-4"
                        style={{ accentColor: THEME.accentPrimary }}
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {LOUDNESS_TARGET_PRESETS.map((lp) => {
                      const active =
                        Math.abs(masterLoudness.targetLufs - lp.targetLufs) < 0.2;
                      return (
                        <button
                          key={lp.id}
                          type="button"
                          onClick={() => {
                            onUpdateMultitrackLoudness({
                              normalizationEnabled: true,
                              targetLufs: lp.targetLufs,
                              peakCeilingDb: lp.recommendedCeilingDb,
                            });
                            onUpdateMasteringConfig({
                              enableNormalization: true,
                              targetLoudnessLufs: lp.targetLufs,
                              limiterCeilingDb: lp.recommendedCeilingDb,
                              targetPeakDbfs: lp.recommendedCeilingDb,
                            });
                            gameAudio.playCrispClick();
                          }}
                          className="px-2.5 py-1 rounded-[5px] border text-[11.5px] font-mono cursor-pointer"
                          style={{
                            backgroundColor: active
                              ? THEME.accentTint
                              : THEME.bgPanel,
                            borderColor: active
                              ? THEME.accentPrimary
                              : THEME.borderSubtle,
                            color: active
                              ? THEME.accentLight
                              : THEME.textSecondary,
                          }}
                        >
                          {lp.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                    <label className="flex flex-col gap-0.5">
                      <span style={{ color: THEME.textMuted }}>
                        Objetivo (LUFS)
                      </span>
                      <input
                        type="number"
                        min={-30}
                        max={-6}
                        step={0.5}
                        value={masterLoudness.targetLufs}
                        onChange={(e) => {
                          const v = clamp(Number(e.target.value) || -16, -30, -6);
                          onUpdateMultitrackLoudness({ targetLufs: v });
                          onUpdateMasteringConfig({ targetLoudnessLufs: v });
                        }}
                        className="rounded border px-2 py-1 bg-[#17191D]"
                        style={{
                          borderColor: THEME.borderSubtle,
                          color: THEME.textPrimary,
                        }}
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span style={{ color: THEME.textMuted }}>
                        Techo True Peak (dBTP)
                      </span>
                      <input
                        type="number"
                        min={-6}
                        max={-0.1}
                        step={0.1}
                        value={masterLoudness.peakCeilingDb}
                        onChange={(e) => {
                          const v = clamp(Number(e.target.value) || -1, -6, -0.1);
                          onUpdateMultitrackLoudness({ peakCeilingDb: v });
                          onUpdateMasteringConfig({
                            limiterCeilingDb: v,
                            targetPeakDbfs: v,
                          });
                        }}
                        className="rounded border px-2 py-1 bg-[#17191D]"
                        style={{
                          borderColor: THEME.borderSubtle,
                          color: THEME.textPrimary,
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </section>

            {/* EMBEDDED METADATA */}
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold" style={{ color: '#E6EAEF' }}>
                  {t('exp.metadata')}
                </h3>
                <span
                  className="text-[11.5px] font-mono"
                  style={{ color: '#7D8694' }}
                >
                  {metadataFormatHint}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    {t('exp.metaTitle')}
                  </span>
                  <input
                    type="text"
                    value={metadata.title}
                    onChange={(e) =>
                      setMetadata((m) => ({ ...m, title: e.target.value }))
                    }
                    className="rounded border px-2 py-1.5 text-xs"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    {t('exp.metaArtist')}
                  </span>
                  <input
                    type="text"
                    value={metadata.artist}
                    onChange={(e) =>
                      setMetadata((m) => ({ ...m, artist: e.target.value }))
                    }
                    className="rounded border px-2 py-1.5 text-xs"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    {t('exp.metaProject')}
                  </span>
                  <input
                    type="text"
                    value={metadata.project}
                    onChange={(e) =>
                      setMetadata((m) => ({ ...m, project: e.target.value }))
                    }
                    className="rounded border px-2 py-1.5 text-xs"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    {t('exp.metaLanguage')}
                  </span>
                  <input
                    type="text"
                    value={metadata.language}
                    onChange={(e) =>
                      setMetadata((m) => ({ ...m, language: e.target.value }))
                    }
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
                <label className="sm:col-span-2 flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    {t('exp.metaComment')}
                  </span>
                  <input
                    type="text"
                    value={metadata.comment}
                    onChange={(e) =>
                      setMetadata((m) => ({ ...m, comment: e.target.value }))
                    }
                    className="rounded border px-2 py-1 text-xs"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN (5 cols): COMPANIONS + REN'PY PROFILE + ORIGIN SUBSET */}
          <div className="xl:col-span-5 flex flex-col gap-3">
            {/* COMPANION EXPORTS & ZIP */}
            <section className="flex flex-col gap-3">
              <h3 className="text-[14px] font-semibold" style={{ color: '#E6EAEF' }}>
                {t('exp.companions')}
              </h3>

              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {(
                  [
                    { key: 'includeTxt', label: 'Guion (.txt)' },
                    { key: 'includeSrt', label: 'Subtítulos SRT (.srt)' },
                    { key: 'includeVtt', label: 'WebVTT (.vtt)' },
                    { key: 'includeJsonManifest', label: 'Tiempos JSON (.json)' },
                    { key: 'includeRenpy', label: "Script Ren'Py (.rpy)" },
                    { key: 'packageAsZip', label: 'Empaquetar en .zip' },
                  ] as const
                ).map((item) => {
                  const checked =
                    item.key === 'packageAsZip' && scope === 'zip_package'
                      ? true
                      : companions[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 cursor-pointer"
                      style={{
                        backgroundColor: checked ? THEME.bgSurface : THEME.bgDeep,
                        borderColor: checked
                          ? THEME.accentMuted
                          : THEME.borderSubtle,
                      }}
                    >
                      <span
                        className="text-[11px]"
                        style={{
                          color: checked ? THEME.textPrimary : THEME.textSecondary,
                        }}
                      >
                        {item.label}
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={
                          item.key === 'packageAsZip' && scope === 'zip_package'
                        }
                        onChange={(e) => {
                          const v = e.target.checked;
                          setCompanions((c) => ({ ...c, [item.key]: v }));
                          if (item.key === 'includeRenpy') {
                            setRenpy((r) => ({ ...r, enabled: v }));
                            if (v) setShowRenpyPreview(true);
                          }
                        }}
                        className="w-4 h-4"
                        style={{ accentColor: THEME.accentPrimary }}
                      />
                    </label>
                  );
                })}
              </div>

              <div
                className="rounded border px-2 py-1.5 text-[10.5px] flex items-start gap-1.5"
                style={{
                  backgroundColor: THEME.bgDeep,
                  borderColor: THEME.borderSubtle,
                  color: THEME.textSecondary,
                }}
              >
                <Info
                  size={13}
                  className="shrink-0 mt-0.5"
                  style={{ color: THEME.accentLight }}
                />
                <span>
                  Todos los tiempos en SRT, WebVTT, TXT, JSON y Ren&apos;Py se calculan
                  estrictamente desde la duración PCM real de cada clip (nunca se inventan
                  tiempos para bloques sin audio).
                </span>
              </div>
            </section>

            {/* DEDICATED REN'PY DIALOGUE EXPORT PROFILE */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold" style={{ color: renpy.enabled || companions.includeRenpy ? THEME.accentLight : '#E6EAEF' }}>
                  {t('exp.renpyProfile')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowRenpyPreview((v) => !v)}
                  className="px-2 py-1 rounded-[4px] text-[12px] text-[#A7B0BA] hover:text-[#ECEFF3] hover:bg-[#1E2228] cursor-pointer"
                >
                  {showRenpyPreview ? t('exp.hideRpy') : t('exp.showRpy')}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    Etiqueta (label)
                  </span>
                  <input
                    type="text"
                    value={renpy.sceneLabel}
                    onChange={(e) =>
                      setRenpy((r) => ({ ...r, sceneLabel: e.target.value }))
                    }
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    Carpeta de voces
                  </span>
                  <input
                    type="text"
                    value={renpy.voiceFolder}
                    onChange={(e) =>
                      setRenpy((r) => ({ ...r, voiceFolder: e.target.value }))
                    }
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <span className="text-[11.5px]" style={{ color: THEME.textSecondary }}>
                    Prefijo de audio
                  </span>
                  <input
                    type="text"
                    value={renpy.filePrefix}
                    onChange={(e) =>
                      setRenpy((r) => ({ ...r, filePrefix: e.target.value }))
                    }
                    className="rounded border px-2 py-1.5 text-xs font-mono"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textPrimary,
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {(
                  [
                    {
                      key: 'includeDefineCharacter',
                      label: 'define Character(...)',
                    },
                    { key: 'includePauses', label: 'Incluir pause X.XX' },
                    {
                      key: 'generateVoiceMap',
                      label: 'renpy_voice_map.json',
                    },
                    {
                      key: 'useGameFolderHierarchy',
                      label: 'ZIP game/audio/voice/',
                    },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-center justify-between gap-1.5 rounded border px-2 py-1 cursor-pointer"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.textSecondary,
                    }}
                  >
                    <span className="truncate">{opt.label}</span>
                    <input
                      type="checkbox"
                      checked={renpy[opt.key]}
                      onChange={(e) =>
                        setRenpy((r) => ({ ...r, [opt.key]: e.target.checked }))
                      }
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ accentColor: THEME.accentPrimary }}
                    />
                  </label>
                ))}
              </div>

              {showRenpyPreview && (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span style={{ color: THEME.accentLight }}>
                      Vista previa en vivo ({renpy.sceneLabel}.rpy)
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyRenpyPreview}
                      className="px-2 py-0.5 rounded border hover:opacity-90"
                      style={{
                        backgroundColor: THEME.bgSurface,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textPrimary,
                      }}
                    >
                      {t('exp.copyRpy')}
                    </button>
                  </div>
                  <pre
                    className="rounded border p-2 text-[10.5px] font-mono overflow-x-auto max-h-48 overflow-y-auto select-text leading-relaxed"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: '#C7D3C9',
                    }}
                  >
                    {renpyPreviewCode}
                  </pre>
                </div>
              )}
            </section>

            {/* SELECTABLE SOURCE BLOCKS OR MULTITRACK STEMS */}
            {showBlockSelector && (
              <section
                className="rounded-lg border p-3 flex flex-col gap-2"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: THEME.textSecondary }}
                  >
                    Selección de Bloques ({selectedBlockIds.size === 0 ? 'Todos' : selectedBlockIds.size})
                  </span>
                  <div className="flex items-center gap-1 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setSelectedBlockIds(new Set())}
                      className="px-1.5 py-0.5 rounded border"
                      style={{
                        backgroundColor: THEME.bgSurface,
                        borderColor: THEME.borderSubtle,
                        color: THEME.textSecondary,
                      }}
                    >
                      Todos
                    </button>
                  </div>
                </div>

                <div className="max-h-44 overflow-y-auto flex flex-col gap-1">
                  {allScriptBlocks.map((b, i) => {
                    const asset = b.assetId
                      ? audioCore.buffers.getAsset(b.assetId)
                      : undefined;
                    const hasPcm = Boolean(
                      asset && !asset.isDisposed() && asset.length > 0,
                    );
                    const checked =
                      selectedBlockIds.size === 0 || selectedBlockIds.has(b.id);
                    return (
                      <label
                        key={b.id}
                        className="flex items-center justify-between gap-2 rounded border px-2 py-1 text-[11px] cursor-pointer"
                        style={{
                          backgroundColor: THEME.bgDeep,
                          borderColor: THEME.borderSubtle,
                          opacity: hasPcm ? 1 : 0.6,
                        }}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setSelectedBlockIds((prev: Set<string>): Set<string> => {
                                const next =
                                  prev.size === 0
                                    ? new Set<string>(allScriptBlocks.map((x) => x.id))
                                    : new Set<string>(prev);
                                if (next.has(b.id)) next.delete(b.id);
                                else next.add(b.id);
                                return next;
                              });
                            }}
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ accentColor: THEME.accentPrimary }}
                          />
                          <span className="font-mono text-[10px]" style={{ color: THEME.textMuted }}>
                            {String(i + 1).padStart(2, '0')}
                          </span>
                          <span className="truncate font-medium">
                            {b.title}
                          </span>
                        </div>
                        <span
                          className="text-[9.5px] font-mono px-1.5 py-0.5 rounded shrink-0"
                          style={{
                            backgroundColor: hasPcm
                              ? b.audioOrigin === 'imported'
                                ? THEME.importedTint
                                : THEME.accentTint
                              : 'rgba(201, 162, 91, 0.14)',
                            color: hasPcm
                              ? b.audioOrigin === 'imported'
                                ? THEME.importedLight
                                : THEME.accentLight
                              : THEME.warningAmber,
                          }}
                        >
                          {hasPcm
                            ? `${asset!.durationSec.toFixed(2)}s`
                            : 'Sin audio'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </section>
            )}

            {showTrackSelector && (
              <section
                className="rounded-lg border p-3 flex flex-col gap-2"
                style={{
                  backgroundColor: THEME.bgPanel,
                  borderColor: THEME.borderSubtle,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: THEME.textSecondary }}
                  >
                    Pistas Independientes (Stems)
                  </span>
                  <label className="flex items-center gap-1.5 text-[10px] cursor-pointer" style={{ color: THEME.textSecondary }}>
                    <input
                      type="checkbox"
                      checked={applyVadDuckingOnStems}
                      onChange={(e) => setApplyVadDuckingOnStems(e.target.checked)}
                      className="w-3.5 h-3.5"
                      style={{ accentColor: THEME.accentPrimary }}
                    />
                    <span>Reducir música al hablar</span>
                  </label>
                </div>

                {tracksWithClips.length === 0 ? (
                  <div
                    className="rounded border p-2 text-[11px]"
                    style={{
                      backgroundColor: THEME.bgDeep,
                      borderColor: THEME.borderSubtle,
                      color: THEME.warningAmber,
                    }}
                  >
                    Aún no hay clips en la línea de tiempo. Añade o importa
                    audios en Editar audio → Multipista para exportar pistas por separado.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {tracksWithClips.map((t) => {
                      const clipCount = multitrackProject.clips.filter(
                        (c) => c.trackId === t.id,
                      ).length;
                      const checked =
                        selectedTrackIds.size === 0
                          ? !t.muted
                          : selectedTrackIds.has(t.id);
                      return (
                        <label
                          key={t.id}
                          className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 text-xs cursor-pointer"
                          style={{
                            backgroundColor: THEME.bgDeep,
                            borderColor: THEME.borderSubtle,
                          }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedTrackIds((prev: Set<string>): Set<string> => {
                                  const next =
                                    prev.size === 0
                                      ? new Set<string>(
                                          tracksWithClips
                                            .filter((x) => !x.muted)
                                            .map((x) => x.id),
                                        )
                                      : new Set<string>(prev);
                                  if (next.has(t.id)) next.delete(t.id);
                                  else next.add(t.id);
                                  return next;
                                });
                              }}
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ accentColor: THEME.accentPrimary }}
                            />
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: t.color }}
                            />
                            <span className="truncate font-medium">
                              {t.name}
                            </span>
                          </div>
                          <span
                            className="text-[10px] font-mono shrink-0"
                            style={{ color: THEME.textMuted }}
                          >
                            {clipCount} clip(s)
                            {t.muted ? ' · Silenciada' : ''}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>

        {/* 3. VERIFICATION & PLAYBACK REPORT TABLE */}
        {lastResult && (
          <section
            className="border p-2.5 flex flex-col gap-2"
            style={{
              backgroundColor: THEME.bgPanel,
              borderColor: lastResult.allVerified
                ? THEME.accentPrimary
                : THEME.warningAmber,
              borderRadius: '3px',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield
                  size={15}
                  style={{
                    color: lastResult.allVerified
                      ? THEME.accentLight
                      : THEME.warningAmber,
                  }}
                />
                <span className="text-xs font-bold uppercase tracking-wider">
                  {t('exp.tableTitle')}
                </span>
                <span
                  className="text-[10px] font-mono px-2 py-0.5 rounded border"
                  style={{
                    backgroundColor: lastResult.allVerified
                      ? THEME.accentTint
                      : 'rgba(201, 162, 91, 0.16)',
                    borderColor: lastResult.allVerified
                      ? THEME.accentPrimary
                      : THEME.warningAmber,
                    color: lastResult.allVerified
                      ? THEME.accentLight
                      : THEME.warningAmber,
                  }}
                >
                  {lastResult.allVerified
                    ? `Todo verificado (${allReportFiles.length} archivos · ${lastResult.elapsedMs} ms)`
                    : 'Revisar incidencias'}
                </span>
              </div>

              {lastResult.zipFile && (
                <button
                  type="button"
                  onClick={() =>
                    audioCore.exporter.triggerDownload(
                      lastResult.zipFile!.blob,
                      lastResult.zipFile!.filename,
                    )
                  }
                  className="px-3 py-1 rounded text-xs font-bold"
                  style={{
                    backgroundColor: THEME.accentPrimary,
                    color: THEME.bgDeep,
                  }}
                >
                  {t('exp.downloadZip', { size: formatSize(lastResult.zipFile.bytes) })}
                </button>
              )}
            </div>

            {lastResult.skippedBlocks.length > 0 && (
              <div
                className="rounded border px-2.5 py-1.5 text-[11px]"
                style={{
                  backgroundColor: 'rgba(201, 162, 91, 0.1)',
                  borderColor: 'rgba(201, 162, 91, 0.4)',
                  color: THEME.warningAmber,
                }}
              >
                <strong>
                  {lastResult.skippedBlocks.length} bloque(s) omitido(s) por falta de audio PCM real:
                </strong>{' '}
                {lastResult.skippedBlocks.map((s) => s.title).join(', ')}.
              </div>
            )}

            <div className="w-full overflow-x-auto touch-auto">
              <table className="w-full text-left border-collapse text-[11px] min-w-[720px]">
                <thead>
                  <tr
                    className="border-b font-mono text-[10px] uppercase"
                    style={{
                      borderColor: THEME.borderStrong,
                      color: THEME.textMuted,
                    }}
                  >
                    <th className="py-1.5 pr-2">{t('exp.colStatus')}</th>
                    <th className="py-1.5 pr-2">{t('exp.colFile')}</th>
                    <th className="py-1.5 pr-2">{t('exp.colCodec')}</th>
                    <th className="py-1.5 pr-2">{t('exp.colSize')}</th>
                    <th className="py-1.5 pr-2">{t('exp.colDuration')}</th>
                    <th className="py-1.5 text-right">{t('exp.colActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {allReportFiles.map((file) => {
                    const v = file.verification;
                    const isPlayingThis = playingFileId === file.id;
                    return (
                      <tr
                        key={file.id}
                        className="border-b align-top"
                        style={{ borderColor: THEME.borderSubtle }}
                      >
                        <td className="py-2 pr-2 whitespace-nowrap">
                          <span
                            className="px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold"
                            style={{
                              backgroundColor: v.valid
                                ? THEME.accentTint
                                : 'rgba(196, 102, 102, 0.18)',
                              borderColor: v.valid
                                ? THEME.accentPrimary
                                : THEME.dangerRed,
                              color: v.valid
                                ? THEME.accentLight
                                : THEME.dangerRed,
                            }}
                          >
                            {v.valid ? 'OK' : 'ERROR'}
                          </span>
                        </td>
                        <td className="py-2 pr-2">
                          <div className="font-mono font-semibold text-xs">
                            {file.filename}
                          </div>
                          <div
                            className="font-mono text-[10px]"
                            style={{ color: THEME.textMuted }}
                          >
                            {file.archivePath} · {file.mimeType}
                          </div>
                          {v.errors.length > 0 && (
                            <div
                              className="text-[10px] mt-0.5"
                              style={{ color: THEME.dangerRed }}
                            >
                              {v.errors.join(' ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          <div className="font-semibold">
                            {v.detectedContainer} · {v.detectedCodec}
                          </div>
                          <div
                            className="font-mono text-[10px]"
                            style={{ color: THEME.textSecondary }}
                          >
                            {v.headerSignature}
                          </div>
                          {v.metadataTagsDetected.length > 0 && (
                            <div
                              className="font-mono text-[9.5px] mt-0.5"
                              style={{ color: THEME.accentLight }}
                            >
                              Tags: {v.metadataTagsDetected.join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2 pr-2 font-mono whitespace-nowrap">
                          {formatSize(file.bytes)}
                        </td>
                        <td className="py-2 pr-2 font-mono text-[10.5px]">
                          {file.kind === 'audio' ? (
                            <div className="flex flex-col gap-0.5">
                              <span>
                                {v.decodedDurationSec !== undefined
                                  ? `${formatNumber(v.decodedDurationSec, { maximumFractionDigits: 2 })} s`
                                  : '—'}{' '}
                                ·{' '}
                                {v.decodedSampleRate
                                  ? formatSrLabel(v.decodedSampleRate)
                                  : '—'}{' '}
                                · {v.decodedChannels ?? file.channels ?? 1} ch
                              </span>
                              <span style={{ color: THEME.textSecondary }}>
                                Pico{' '}
                                {v.peakDb !== undefined
                                  ? `${v.peakDb.toFixed(1)} dBFS`
                                  : '—'}{' '}
                                · RMS{' '}
                                {v.rmsDb !== undefined
                                  ? `${v.rmsDb.toFixed(1)} dBFS`
                                  : '—'}
                              </span>
                              {v.loudness && (
                                <span style={{ color: THEME.accentLight }}>
                                  LUFS:{' '}
                                  {v.loudness.integratedLufs !== null
                                    ? v.loudness.integratedLufs.toFixed(1)
                                    : '-∞'}{' '}
                                  · TP:{' '}
                                  {Number.isFinite(v.loudness.truePeakDbtp)
                                    ? `${v.loudness.truePeakDbtp.toFixed(1)} dBTP`
                                    : '-∞'}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: THEME.textMuted }}>
                              {file.sourceLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {file.kind === 'audio' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handlePlayVerifiedAudioFile(file)
                                }
                                className="px-2 py-1 rounded border text-[10.5px] font-semibold inline-flex items-center gap-1"
                                style={{
                                  backgroundColor: isPlayingThis
                                    ? THEME.accentTint
                                    : THEME.bgSurface,
                                  borderColor: isPlayingThis
                                    ? THEME.accentPrimary
                                    : THEME.borderStrong,
                                  color: isPlayingThis
                                    ? THEME.accentLight
                                    : THEME.textPrimary,
                                }}
                              >
                                {isPlayingThis ? (
                                  <>
                                    <Pause size={11} />
                                    <span>{t('common.stop')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Play size={11} />
                                    <span>{t('exp.listen')}</span>
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                audioCore.exporter.triggerDownload(
                                  file.blob,
                                  file.filename,
                                )
                              }
                              className="px-2 py-1 rounded border text-[10.5px] font-semibold"
                              style={{
                                backgroundColor: THEME.bgSurface,
                                borderColor: THEME.accentMuted,
                                color: THEME.accentLight,
                              }}
                            >
                              {t('exp.download')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
