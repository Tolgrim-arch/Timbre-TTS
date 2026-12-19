import {
  ArrowLeft,
  ChevronRight,
  Info,
  Play,
  Search,
  Settings,
  Square,
  Star,
  X,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ENGINE_STATE_LABELS } from '../../engine/ttsProvider';
import { AppLocale, getTranslation, useI18n, type TranslationKey } from '../../i18n';
import { VoiceResource } from '../../library';
import { gameAudio } from '../../utils/helper';
import { StudioTooltip } from '../ui';

const UNDOCUMENTED_MARKERS = new Set([
  'desconocido',
  'desconocida',
  'unknown',
  'no documentado',
  'no documentada',
  'n/a',
]);

function cleanDocumentedText(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (UNDOCUMENTED_MARKERS.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

export function formatGenderEs(
  gender: 'female' | 'male' | 'neutral' | undefined,
  locale: AppLocale = 'en',
): string | null {
  if (gender === 'female') return getTranslation(locale, 'vp.genderFemale');
  if (gender === 'male') return getTranslation(locale, 'vp.genderMale');
  if (gender === 'neutral') return getTranslation(locale, 'vp.genderNeutral');
  return null;
}

/**
 * Returns the exact documented language label/code when genuinely documented,
 * or `null` when absent. Never fabricates a language.
 */
export function getDocumentedLanguageLabel(
  voice: VoiceResource,
): string | null {
  if (!cleanDocumentedText(voice.language)) return null;
  return (
    cleanDocumentedText(voice.languageLabel) ??
    cleanDocumentedText(voice.language)
  );
}

/**
 * Returns deduplicated documented vocal characteristic tokens (never invented).
 */
export function getDocumentedCharacteristicTokens(
  voice: VoiceResource,
  locale: AppLocale = 'en',
): string[] {
  const raw: (string | null | undefined)[] = [
    formatGenderEs(voice.vocalCharacteristics.gender, locale),
    voice.vocalCharacteristics.timbre,
    voice.vocalCharacteristics.style,
    voice.vocalCharacteristics.pitchProfile,
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = cleanDocumentedText(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function formatDocumentedCharacteristics(
  voice: VoiceResource,
  locale: AppLocale = 'en',
): string {
  return getDocumentedCharacteristicTokens(voice, locale).join(' · ');
}

export type VoiceSamplePlayability = 'stored_pcm' | 'live_os' | 'none';

export function getVoiceSamplePlayability(
  voice: VoiceResource,
): VoiceSamplePlayability {
  if (voice.sampleAudio) return 'stored_pcm';
  if (
    !voice.capabilities.outputsPcmBuffer &&
    voice.availability === 'available'
  ) {
    return 'live_os';
  }
  return 'none';
}

export function getVoiceSampleTooltip(
  voice: VoiceResource,
  isPlaying: boolean,
  locale: AppLocale = 'en',
): string {
  if (isPlaying) return getTranslation(locale, 'gen.stopSample');
  const playability = getVoiceSamplePlayability(voice);
  if (playability === 'stored_pcm') {
    return getTranslation(locale, 'vp.samplePlayStored');
  }
  if (playability === 'live_os') {
    return getTranslation(locale, 'vp.samplePlayLive');
  }
  return getTranslation(locale, 'vp.sampleNone');
}

function formatSampleRateLabel(
  sr: number | null | undefined,
  locale: AppLocale = 'en',
): string {
  if (!sr || sr <= 0) return getTranslation(locale, 'common.notDocumentedFem');
  const num1Fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const intFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  if (sr === 24000) return '24 kHz';
  if (sr === 44100) return `${num1Fmt.format(44.1)} kHz`;
  if (sr === 48000) return '48 kHz';
  return `${num1Fmt.format(sr / 1000)} kHz (${intFmt.format(sr)} Hz)`;
}

function getAvailabilityShortIndicator(
  voice: VoiceResource,
  locale: AppLocale = 'en',
): { label: string; color: string } | null {
  if (voice.availability === 'not_installed') {
    return {
      label: getTranslation(locale, 'vp.notInstalledShort'),
      color: 'var(--vf-warning)',
    };
  }
  if (voice.availability === 'disconnected') {
    return {
      label: getTranslation(locale, 'vp.unavailableShort'),
      color: 'var(--vf-text-secondary)',
    };
  }
  return null;
}

function getAvailabilityExplanation(
  voice: VoiceResource,
  locale: AppLocale = 'en',
): string | null {
  if (voice.availability === 'not_installed') {
    return getTranslation(locale, 'vp.notInstalledDesc');
  }
  if (voice.availability === 'disconnected') {
    return getTranslation(locale, 'vp.disconnectedDesc');
  }
  return null;
}

export interface VoiceSelectorPanelProps {
  open: boolean;
  /** Optional anchor element used to position cleanly near the trigger on desktop */
  anchorEl?: HTMLElement | null;
  voices: VoiceResource[];
  activeVoiceStableId: string | null;
  playingVoiceStableId: string | null;
  /** When set, opens directly with that voice's Advanced Details drawer visible */
  initialDetailsVoiceId?: string | null;
  title?: string;
  onClose: () => void;
  onSelectVoice: (voice: VoiceResource) => void;
  onPlayVoiceSample: (voice: VoiceResource) => void;
  onToggleFavorite: (voiceId: string) => void;
  onOpenLibrary: () => void;
  onOpenPreferences: () => void;
}

interface FloatingBoxStyle {
  positioned: boolean;
  top?: number;
  right?: number;
  width?: number;
  maxHeight?: number;
}

/**
 * Spacious, matte contextual Voice Selector Panel (`VoiceSelectorPanel`).
 *
 * Main rows show strictly 5 clean elements ONLY:
 * 1. Nombre (exact documented name)
 * 2. Idioma (documented only, or subtle "Idioma no especificado")
 * 3. Características vocales documentadas (only when truly documented)
 * 4. Botón de reproducción de muestra (Play / Square 16px, zero auto-download)
 * 5. Favorito (Star 16px, persisted immediately in VoiceLibraryStore)
 *
 * Plus a discreet hover/focus `Info` trigger that reveals an on-demand
 * Advanced Details drawer containing all internal IDs, model names, engines,
 * licenses, sample rates, and technical capabilities.
 */
export const VoiceSelectorPanel: React.FC<VoiceSelectorPanelProps> = ({
  open,
  anchorEl,
  voices,
  activeVoiceStableId,
  playingVoiceStableId,
  initialDetailsVoiceId = null,
  title,
  onClose,
  onSelectVoice,
  onPlayVoiceSample,
  onToggleFavorite,
  onOpenLibrary,
  onOpenPreferences,
}) => {
  const { locale, t, formatNumber } = useI18n();
  const resolvedTitle = title ?? t('vp.title');
  const [search, setSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [characteristicFilter, setCharacteristicFilter] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [detailsVoiceId, setDetailsVoiceId] = useState<string | null>(
    initialDetailsVoiceId,
  );
  const [boxStyle, setBoxStyle] = useState<FloatingBoxStyle>({
    positioned: false,
  });

  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const latestVoicesRef = useRef(voices);
  latestVoicesRef.current = voices;
  const latestActiveIdRef = useRef(activeVoiceStableId);
  latestActiveIdRef.current = activeVoiceStableId;

  // Sync initialDetailsVoiceId, autofocus search, and restore focus to trigger on close
  useEffect(() => {
    if (!open) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    setDetailsVoiceId(initialDetailsVoiceId ?? null);
    const activeId = latestActiveIdRef.current;
    const startIdx = activeId
      ? latestVoicesRef.current.findIndex((v) => v.id === activeId)
      : -1;
    setHighlightedIndex(startIdx >= 0 ? startIdx : 0);
    const raf = requestAnimationFrame(() => {
      if (startIdx >= 0) {
        rowRefs.current[startIdx]?.scrollIntoView({ block: 'nearest' });
      }
      if (!initialDetailsVoiceId) {
        searchInputRef.current?.focus();
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      const returnTarget = anchorEl && anchorEl.isConnected ? anchorEl : previousFocus;
      if (returnTarget && returnTarget.isConnected) {
        requestAnimationFrame(() => returnTarget.focus());
      }
    };
  }, [open, initialDetailsVoiceId, anchorEl]);

  // Compute truly documented language facets (ZERO invented languages!)
  const languageFacets = useMemo(() => {
    const map = new Map<string, { value: string; label: string }>();
    for (const v of voices) {
      const langKey = cleanDocumentedText(v.language);
      const langLabel = getDocumentedLanguageLabel(v);
      if (!langKey || !langLabel) continue;
      if (!map.has(langKey)) {
        map.set(langKey, { value: langKey, label: langLabel });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label, locale),
    );
  }, [voices, locale]);

  // Compute truly documented vocal characteristic facets (ZERO invented traits!)
  const characteristicFacets = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of voices) {
      for (const token of getDocumentedCharacteristicTokens(v, locale)) {
        const key = token.toLowerCase();
        if (!map.has(key)) {
          map.set(key, token);
        }
      }
    }
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, locale));
  }, [voices, locale]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    languageFilter !== '' ||
    characteristicFilter !== '' ||
    onlyFavorites;

  // Filtered voices matching search + language + characteristic + favorites
  const filteredVoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return voices.filter((v) => {
      if (onlyFavorites && !v.isFavorite) return false;
      if (languageFilter && cleanDocumentedText(v.language) !== languageFilter) {
        return false;
      }
      if (characteristicFilter) {
        const tokens = getDocumentedCharacteristicTokens(v, locale).map((tok) =>
          tok.toLowerCase(),
        );
        if (!tokens.includes(characteristicFilter)) return false;
      }
      if (q) {
        const langLabel = getDocumentedLanguageLabel(v) ?? '';
        const langCode = cleanDocumentedText(v.language) ?? '';
        const chars = getDocumentedCharacteristicTokens(v, locale).join(' ');
        const haystack = `${v.name} ${langLabel} ${langCode} ${chars}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [voices, search, languageFilter, characteristicFilter, onlyFavorites, locale]);

  // Clamp highlighted row whenever filtered list changes
  useEffect(() => {
    if (filteredVoices.length === 0) {
      setHighlightedIndex(0);
    } else if (highlightedIndex >= filteredVoices.length) {
      setHighlightedIndex(filteredVoices.length - 1);
    }
  }, [filteredVoices.length, highlightedIndex]);

  const detailsVoice = useMemo(
    () =>
      detailsVoiceId
        ? voices.find((v) => v.id === detailsVoiceId) ?? null
        : null,
    [voices, detailsVoiceId],
  );

  // Adaptive positioning: spacious anchored overlay on desktop, centered fit on mobile/short screens
  const updatePosition = useCallback(() => {
    if (!open || typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isDesktopFloating =
      Boolean(anchorEl) && vw >= 768 && vh >= 500;

    if (!isDesktopFloating || !anchorEl) {
      setBoxStyle({
        positioned: false,
        maxHeight: Math.max(280, vh - 24),
      });
      return;
    }

    const rect = anchorEl.getBoundingClientRect();
    const desiredW = detailsVoice
      ? Math.min(980, vw - 32)
      : Math.min(640, vw - 32);
    const maxH = Math.min(620, vh - 32);
    const rightGap = Math.max(16, vw - rect.right);
    const maxRight = Math.max(16, vw - desiredW - 16);
    const clampedRight = Math.min(rightGap, maxRight);

    // Prefer opening slightly below anchor if >= 380px fits; else lift smoothly to stay on screen
    let top = rect.bottom + 8;
    if (top + maxH > vh - 16) {
      top = Math.max(16, vh - maxH - 16);
    }

    setBoxStyle({
      positioned: true,
      top,
      right: clampedRight,
      width: desiredW,
      maxHeight: maxH,
    });
  }, [open, anchorEl, detailsVoice]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => updatePosition();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [open, updatePosition]);

  // Clean Escape dismissal (capture phase so App.tsx never opens Studio Menu on Escape)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
          e.stopImmediatePropagation();
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const handleClearFilters = () => {
    setSearch('');
    setLanguageFilter('');
    setCharacteristicFilter('');
    setOnlyFavorites(false);
    setHighlightedIndex(0);
    searchInputRef.current?.focus();
    gameAudio.playCrispClick();
  };

  const handleSelectAndClose = (voice: VoiceResource) => {
    onSelectVoice(voice);
    onClose();
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.tagName === 'SELECT') return;
    if (!boxStyle.positioned && detailsVoice) return;
    if (e.key === 'ArrowDown') {
      if (filteredVoices.length === 0) return;
      e.preventDefault();
      const next = Math.min(filteredVoices.length - 1, highlightedIndex + 1);
      setHighlightedIndex(next);
      rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      if (filteredVoices.length === 0) return;
      e.preventDefault();
      const prev = Math.max(0, highlightedIndex - 1);
      setHighlightedIndex(prev);
      rowRefs.current[prev]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      // Don't hijack Enter pressed explicitly on an action button
      if (target?.tagName === 'BUTTON') return;
      const chosen = filteredVoices[highlightedIndex];
      if (chosen) {
        e.preventDefault();
        handleSelectAndClose(chosen);
      }
    }
  };

  if (!open || typeof document === 'undefined') return null;

  const hasAnyVoices = voices.length > 0;
  const renderDetailsPane = (voice: VoiceResource) => {
    const langLabel = getDocumentedLanguageLabel(voice);
    const accentLabel = cleanDocumentedText(voice.accent);
    const charText = formatDocumentedCharacteristics(voice, locale);
    const licenseLabel = cleanDocumentedText(voice.license);
    const modelLabel = cleanDocumentedText(voice.modelId);
    const availNote = getAvailabilityExplanation(voice, locale);
    const playability = getVoiceSamplePlayability(voice);
    const isPlayingThis = playingVoiceStableId === voice.id;
    const isSelectedThis = activeVoiceStableId === voice.id;
    const isUnavailable =
      voice.availability === 'not_installed' ||
      voice.availability === 'disconnected';

    return (
      <aside
        aria-label={`${t('vp.detailsTitle')} · ${voice.name}`}
        className={`flex flex-col min-h-0 overflow-hidden ${
          boxStyle.positioned
            ? 'w-[340px] lg:w-[372px] shrink-0 border-l'
            : 'w-full h-full flex-1'
        }`}
        style={{
          backgroundColor: 'var(--vf-bg-primary)',
          borderColor: 'var(--vf-border-subtle)',
        }}
      >
        {/* Drawer header */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0"
          style={{ borderColor: 'var(--vf-border-subtle)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!boxStyle.positioned && (
              <button
                type="button"
                onClick={() => {
                  setDetailsVoiceId(null);
                  gameAudio.playCrispClick();
                }}
                aria-label={t('vp.backAria')}
                className="w-8 h-8 -ml-1 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="min-w-0">
              <div
                className="text-[11.5px] font-medium"
                style={{ color: 'var(--vf-text-tertiary)' }}
              >
                {t('vp.detailsTitle')}
              </div>
              <h3
                className="text-[15px] font-semibold truncate"
                style={{ color: 'var(--vf-text-primary)' }}
              >
                {voice.name}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setDetailsVoiceId(null);
              gameAudio.playCrispClick();
            }}
            aria-label={t('vp.closeDetailsAria')}
            className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable technical metadata */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col gap-4">
          {/* Availability status */}
          <div
            className="rounded-[6px] border px-3 py-2.5 flex flex-col gap-1"
            style={{
              backgroundColor: 'var(--vf-bg-secondary)',
              borderColor: 'var(--vf-border-subtle)',
              borderLeft: `2px solid ${
                isUnavailable ? 'var(--vf-warning)' : 'var(--vf-accent)'
              }`,
            }}
          >
            <div className="flex items-center gap-2 text-[13px] font-medium">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  backgroundColor: isUnavailable
                    ? 'var(--vf-warning)'
                    : 'var(--vf-accent)',
                }}
              />
              <span style={{ color: 'var(--vf-text-primary)' }}>
                {t(`engine.${voice.availability}` as TranslationKey) ||
                  ENGINE_STATE_LABELS[voice.availability]}
              </span>
            </div>
            {availNote && (
              <p
                className="text-[12px] leading-relaxed"
                style={{ color: 'var(--vf-text-secondary)' }}
              >
                {availNote}
              </p>
            )}
          </div>

          {/* Identification & documentation */}
          <div className="flex flex-col gap-2 text-[12.5px]">
            <div
              className="text-[11.5px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--vf-text-tertiary)' }}
            >
              {t('vp.techInfo')}
            </div>

            <dl className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.sourceEngine')}</dt>
                <dd
                  className="text-right font-medium break-words min-w-0"
                  style={{ color: 'var(--vf-text-primary)' }}
                >
                  {voice.sourceEngine.providerName}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3">
                <dt className="shrink-0" style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vp.stableId')}
                </dt>
                <dd
                  className="font-mono text-[11.5px] text-right break-all min-w-0"
                  style={{ color: 'var(--vf-text-primary)' }}
                >
                  {voice.id}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3">
                <dt className="shrink-0" style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vp.internalModel')}
                </dt>
                <dd
                  className={`text-right break-all min-w-0 ${
                    modelLabel ? 'font-mono text-[11.5px]' : ''
                  }`}
                  style={{
                    color: modelLabel
                      ? 'var(--vf-text-primary)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {modelLabel ?? t('common.notDocumented')}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.language')}</dt>
                <dd
                  className="text-right break-words min-w-0"
                  style={{
                    color: langLabel
                      ? 'var(--vf-text-primary)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {langLabel ?? t('common.notDocumented')}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.accent')}</dt>
                <dd
                  className="text-right break-words min-w-0"
                  style={{
                    color: accentLabel
                      ? 'var(--vf-text-primary)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {accentLabel ?? t('common.notDocumented')}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.license')}</dt>
                <dd
                  className={`text-right break-words min-w-0 ${
                    licenseLabel ? 'font-mono text-[11.5px]' : ''
                  }`}
                  style={{
                    color: licenseLabel
                      ? 'var(--vf-text-primary)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {licenseLabel ?? t('common.notDocumentedFem')}
                </dd>
              </div>
            </dl>
          </div>

          {/* Documented characteristics & tags */}
          <div
            className="pt-3 border-t flex flex-col gap-2 text-[12.5px]"
            style={{ borderColor: 'var(--vf-border-subtle)' }}
          >
            <div
              className="text-[11.5px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--vf-text-tertiary)' }}
            >
              {t('vp.characteristics')}
            </div>
            <p
              className="leading-relaxed"
              style={{
                color: charText
                  ? 'var(--vf-text-primary)'
                  : 'var(--vf-text-tertiary)',
              }}
            >
              {charText || t('common.notDocumentedPl')}
            </p>
            {voice.vocalCharacteristics.notes && (
              <p
                className="text-[12px] italic leading-relaxed"
                style={{ color: 'var(--vf-text-secondary)' }}
              >
                {voice.vocalCharacteristics.notes}
              </p>
            )}
            {voice.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {voice.tags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2 py-0.5 rounded-[4px] border text-[11px]"
                    style={{
                      backgroundColor: 'var(--vf-bg-secondary)',
                      borderColor: 'var(--vf-border-subtle)',
                      color: 'var(--vf-text-secondary)',
                    }}
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Real stored sample metadata */}
          <div
            className="pt-3 border-t flex flex-col gap-2 text-[12.5px]"
            style={{ borderColor: 'var(--vf-border-subtle)' }}
          >
            <div
              className="text-[11.5px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--vf-text-tertiary)' }}
            >
              {t('vp.sampleAudio')}
            </div>
            {voice.sampleAudio ? (
              <dl className="flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-3">
                  <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.file')}</dt>
                  <dd
                    className="font-mono text-[11.5px] text-right break-all min-w-0"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {voice.sampleAudio.fileName}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.duration')}</dt>
                  <dd
                    className="font-mono text-[11.5px]"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {formatNumber(voice.sampleAudio.durationSec, { maximumFractionDigits: 1 })} s
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.sampleRate')}</dt>
                  <dd
                    className="font-mono text-[11.5px]"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {formatSampleRateLabel(voice.sampleAudio.sampleRate, locale)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt style={{ color: 'var(--vf-text-secondary)' }}>{t('vp.origin')}</dt>
                  <dd style={{ color: 'var(--vf-text-primary)' }}>
                    {voice.sampleAudio.origin === 'generated'
                      ? t('common.generatedFem')
                      : t('common.importedFem')}
                  </dd>
                </div>
              </dl>
            ) : (
              <p
                className="text-[12px]"
                style={{ color: 'var(--vf-text-tertiary)' }}
              >
                {playability === 'live_os'
                  ? t('vp.noStoredSampleLive')
                  : t('vp.noStoredSample')}
              </p>
            )}
          </div>

          {/* Technical capabilities */}
          <div
            className="pt-3 border-t flex flex-col gap-2 text-[12.5px]"
            style={{ borderColor: 'var(--vf-border-subtle)' }}
          >
            <div
              className="text-[11.5px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--vf-text-tertiary)' }}
            >
              {t('vp.techCapabilities')}
            </div>
            <dl className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vp.wavExportable')}
                </dt>
                <dd
                  className="font-mono text-[11.5px]"
                  style={{
                    color: voice.capabilities.supportsWavExport
                      ? 'var(--vf-accent)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {voice.capabilities.supportsWavExport ? t('common.yes') : t('common.no')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vp.supportsDsp')}
                </dt>
                <dd
                  className="font-mono text-[11.5px]"
                  style={{
                    color: voice.capabilities.supportsDspProcessing
                      ? 'var(--vf-accent)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {voice.capabilities.supportsDspProcessing ? t('common.yes') : t('common.no')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vp.textToSpeech')}
                </dt>
                <dd
                  className="font-mono text-[11.5px]"
                  style={{
                    color: voice.capabilities.generatesSpeechFromText
                      ? 'var(--vf-accent)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {voice.capabilities.generatesSpeechFromText ? t('common.yes') : t('common.no')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vp.requiresDownload')}
                </dt>
                <dd
                  className="font-mono text-[11.5px]"
                  style={{
                    color: voice.capabilities.requiresModelDownload
                      ? 'var(--vf-warning)'
                      : 'var(--vf-text-secondary)',
                  }}
                >
                  {voice.capabilities.requiresModelDownload ? t('common.yes') : t('common.no')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt style={{ color: 'var(--vf-text-secondary)' }}>
                  {t('vp.samplingRate')}
                </dt>
                <dd
                  className="font-mono text-[11.5px]"
                  style={{
                    color: voice.capabilities.sampleRate
                      ? 'var(--vf-text-primary)'
                      : 'var(--vf-text-tertiary)',
                  }}
                >
                  {formatSampleRateLabel(voice.capabilities.sampleRate, locale)}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Drawer actions */}
        <div
          className="px-4 py-3 border-t flex flex-col gap-2 shrink-0"
          style={{
            backgroundColor: 'var(--vf-bg-secondary)',
            borderColor: 'var(--vf-border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => handleSelectAndClose(voice)}
            className="w-full h-9 rounded-[6px] text-[13.5px] font-semibold flex items-center justify-center gap-2 bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] active:bg-[var(--vf-accent-active)] transition-colors cursor-pointer"
            style={{ color: 'var(--vf-accent-text-on)' }}
          >
            {isSelectedThis ? t('vp.voiceSelected') : t('vp.selectVoice')}
          </button>

          <div className="flex items-center gap-2">
            <StudioTooltip
              content={getVoiceSampleTooltip(voice, isPlayingThis, locale)}
              side="top"
            >
              <span className="flex-1 min-w-0 inline-flex">
                <button
                  type="button"
                  disabled={playability === 'none'}
                  onClick={() => onPlayVoiceSample(voice)}
                  className="w-full h-9 px-3 rounded-[6px] border text-[13px] font-medium flex items-center justify-center gap-1.5 transition-colors hover:border-[var(--vf-border-strong)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  style={{
                    backgroundColor: 'var(--vf-bg-elevated)',
                    borderColor: 'var(--vf-border-subtle)',
                    color: isPlayingThis
                      ? 'var(--vf-accent)'
                      : 'var(--vf-text-primary)',
                  }}
                >
                  {isPlayingThis ? (
                    <Square size={14} fill="currentColor" />
                  ) : (
                    <Play size={14} />
                  )}
                  <span className="truncate">
                    {isPlayingThis ? t('common.stop') : t('gen.playSample')}
                  </span>
                </button>
              </span>
            </StudioTooltip>

            {isUnavailable && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPreferences();
                }}
                className="h-9 px-3 rounded-[6px] border text-[13px] font-medium flex items-center justify-center gap-1.5 shrink-0 transition-colors hover:border-[var(--vf-border-strong)] cursor-pointer"
                style={{
                  backgroundColor: 'var(--vf-bg-elevated)',
                  borderColor: 'var(--vf-border-subtle)',
                  color: 'var(--vf-warning)',
                }}
                title={t('common.openPreferences')}
              >
                <Settings size={15} />
                <span>{t('vp.preferences')}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenLibrary();
            }}
            className="w-full h-8 px-2 rounded-[6px] text-[12.5px] font-medium flex items-center justify-center gap-1 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
          >
            <span>{t('vp.manageInLibrary')}</span>
            <ChevronRight size={14} />
          </button>
        </div>
      </aside>
    );
  };

  // On narrow screens when Details is open, show only the Details drawer cleanly (with Back button)
  const showListPane = boxStyle.positioned || !detailsVoice;

  return createPortal(
    <div
      className={`fixed inset-0 z-[80] ${
        boxStyle.positioned ? '' : 'flex items-center justify-center p-2 sm:p-4'
      }`}
      role="presentation"
    >
      {/* Subtle non-blur click-away backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0"
        style={{
          backgroundColor: boxStyle.positioned
            ? 'rgba(0, 0, 0, 0.28)'
            : 'rgba(0, 0, 0, 0.58)',
        }}
      />

      {/* Contextual Voice Selector Panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={resolvedTitle}
        data-playground-modal="true"
        onKeyDown={handleListKeyDown}
        className={`vf-enter-popover relative z-10 flex flex-row rounded-[8px] border overflow-hidden ${
          boxStyle.positioned
            ? 'fixed'
            : 'w-full max-w-[680px] h-full sm:h-auto sm:min-h-[420px]'
        }`}
        style={{
          ...(boxStyle.positioned
            ? {
                top: `${boxStyle.top}px`,
                right: `${boxStyle.right}px`,
                width: `${boxStyle.width}px`,
                height: `${boxStyle.maxHeight}px`,
                maxHeight: `${boxStyle.maxHeight}px`,
              }
            : {
                maxHeight: boxStyle.maxHeight
                  ? `${boxStyle.maxHeight}px`
                  : 'calc(100dvh - 16px)',
              }),
          backgroundColor: 'var(--vf-bg-secondary)',
          borderColor: 'var(--vf-border-subtle)',
          boxShadow: 'var(--vf-shadow-popover)',
          color: 'var(--vf-text-primary)',
          fontFamily: 'var(--vf-font-sans)',
        }}
      >
        {/* MAIN LIST COLUMN */}
        {showListPane && (
          <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
            {/* Header: Title + Search + Compact Filters */}
            <div
              className="px-4 sm:px-5 pt-4 pb-3 border-b flex flex-col gap-3 shrink-0"
              style={{ borderColor: 'var(--vf-border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <h2
                    className="text-[15px] font-semibold truncate"
                    style={{ color: 'var(--vf-text-primary)' }}
                  >
                    {resolvedTitle}
                  </h2>
                  {hasAnyVoices && (
                    <span
                      className="font-mono text-[11.5px] shrink-0"
                      style={{ color: 'var(--vf-text-tertiary)' }}
                    >
                      {formatNumber(filteredVoices.length, { maximumFractionDigits: 0 })} /{' '}
                      {formatNumber(voices.length, { maximumFractionDigits: 0 })}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('vp.closeAria')}
                  className="w-8 h-8 -mr-1 rounded-[6px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Search input */}
              <div
                className="flex items-center gap-2.5 h-10 px-3 rounded-[6px] border transition-colors focus-within:border-[var(--vf-accent)]"
                style={{
                  backgroundColor: 'var(--vf-bg-primary)',
                  borderColor: 'var(--vf-border-subtle)',
                }}
              >
                <Search
                  size={16}
                  className="shrink-0"
                  style={{ color: 'var(--vf-text-secondary)' }}
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  placeholder={t('vp.searchPlaceholder')}
                  aria-label={t('vp.searchPlaceholder')}
                  className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none"
                  style={{ color: 'var(--vf-text-primary)' }}
                />
                {search && (
                  <button
                    type="button"
                    aria-label={t('common.clearSearch')}
                    onClick={() => {
                      setSearch('');
                      setHighlightedIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    className="w-6 h-6 rounded-[4px] flex items-center justify-center text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] cursor-pointer shrink-0"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Compact Filters Row (ONLY genuinely documented languages & characteristics) */}
              {hasAnyVoices && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={t('vp.filterLangAria')}
                    value={languageFilter}
                    onChange={(e) => {
                      setLanguageFilter(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    disabled={languageFacets.length === 0}
                    className="h-8 px-2.5 rounded-[6px] border text-[12.5px] max-w-[200px] disabled:opacity-50 focus:outline-none focus:border-[var(--vf-accent)] cursor-pointer"
                    style={{
                      backgroundColor: languageFilter
                        ? 'var(--vf-accent-soft)'
                        : 'var(--vf-bg-primary)',
                      borderColor: languageFilter
                        ? 'var(--vf-accent)'
                        : 'var(--vf-border-subtle)',
                      color: languageFilter
                        ? 'var(--vf-accent)'
                        : 'var(--vf-text-secondary)',
                    }}
                  >
                    <option value="">{t('vp.allLanguages')}</option>
                    {languageFacets.map((lf) => (
                      <option key={lf.value} value={lf.value}>
                        {lf.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={t('vp.filterCharAria')}
                    value={characteristicFilter}
                    onChange={(e) => {
                      setCharacteristicFilter(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    disabled={characteristicFacets.length === 0}
                    className="h-8 px-2.5 rounded-[6px] border text-[12.5px] max-w-[220px] disabled:opacity-50 focus:outline-none focus:border-[var(--vf-accent)] cursor-pointer"
                    style={{
                      backgroundColor: characteristicFilter
                        ? 'var(--vf-accent-soft)'
                        : 'var(--vf-bg-primary)',
                      borderColor: characteristicFilter
                        ? 'var(--vf-accent)'
                        : 'var(--vf-border-subtle)',
                      color: characteristicFilter
                        ? 'var(--vf-accent)'
                        : 'var(--vf-text-secondary)',
                    }}
                  >
                    <option value="">{t('vp.allCharacteristics')}</option>
                    {characteristicFacets.map((cf) => (
                      <option key={cf.value} value={cf.value}>
                        {cf.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    aria-pressed={onlyFavorites}
                    onClick={() => {
                      setOnlyFavorites((v) => !v);
                      setHighlightedIndex(0);
                      gameAudio.playCrispClick();
                    }}
                    className="h-8 px-2.5 rounded-[6px] border text-[12.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                    style={{
                      backgroundColor: onlyFavorites
                        ? 'var(--vf-accent-soft)'
                        : 'transparent',
                      borderColor: onlyFavorites
                        ? 'var(--vf-accent)'
                        : 'var(--vf-border-subtle)',
                      color: onlyFavorites
                        ? 'var(--vf-accent)'
                        : 'var(--vf-text-secondary)',
                    }}
                  >
                    <Star
                      size={14}
                      fill={onlyFavorites ? 'currentColor' : 'none'}
                    />
                    <span>{t('vp.favorites')}</span>
                  </button>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleClearFilters}
                      className="h-8 px-2 text-[12.5px] font-medium text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] underline underline-offset-2 cursor-pointer ml-auto"
                    >
                      {t('vp.clear')}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Clean scrollable list (EXACTLY 5 elements per row + discreet Info trigger) */}
            <div
              ref={listScrollRef}
              role="listbox"
              aria-label={t('vp.title')}
              className="flex-1 min-h-0 overflow-y-auto px-2 sm:px-3 py-2 flex flex-col gap-0.5"
            >
              {!hasAnyVoices ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12 gap-4">
                  <p
                    className="text-[13.5px] leading-relaxed max-w-sm"
                    style={{ color: 'var(--vf-text-secondary)' }}
                  >
                    {t('vp.emptyCatalog')}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenLibrary();
                      }}
                      className="h-9 px-3.5 rounded-[6px] border text-[13px] font-medium transition-colors hover:border-[var(--vf-border-strong)] cursor-pointer"
                      style={{
                        backgroundColor: 'var(--vf-bg-elevated)',
                        borderColor: 'var(--vf-border-subtle)',
                        color: 'var(--vf-text-primary)',
                      }}
                    >
                      {t('vp.goToLibrary')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPreferences();
                      }}
                      className="h-9 px-3.5 rounded-[6px] text-[13px] font-semibold bg-[var(--vf-accent)] hover:bg-[var(--vf-accent-hover)] transition-colors cursor-pointer"
                      style={{ color: 'var(--vf-accent-text-on)' }}
                    >
                      {t('common.openPreferences')}
                    </button>
                  </div>
                </div>
              ) : filteredVoices.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-12 gap-3">
                  <p
                    className="text-[13.5px]"
                    style={{ color: 'var(--vf-text-secondary)' }}
                  >
                    {t('vp.noMatches')}
                  </p>
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="h-9 px-3.5 rounded-[6px] border text-[13px] font-medium transition-colors hover:border-[var(--vf-border-strong)] cursor-pointer"
                    style={{
                      backgroundColor: 'var(--vf-bg-elevated)',
                      borderColor: 'var(--vf-border-subtle)',
                      color: 'var(--vf-text-primary)',
                    }}
                  >
                    {t('vp.clearFilters')}
                  </button>
                </div>
              ) : (
                filteredVoices.map((voice, idx) => {
                  const isSelected = voice.id === activeVoiceStableId;
                  const isHighlighted = idx === highlightedIndex;
                  const isPlayingThis = playingVoiceStableId === voice.id;
                  const isDetailsOpen = detailsVoiceId === voice.id;
                  const langLabel = getDocumentedLanguageLabel(voice);
                  const characteristicsText =
                    formatDocumentedCharacteristics(voice, locale);
                  const playability = getVoiceSamplePlayability(voice);
                  const availIndicator = getAvailabilityShortIndicator(voice, locale);

                  return (
                    <div
                      key={voice.id}
                      ref={(el) => {
                        rowRefs.current[idx] = el;
                      }}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => handleSelectAndClose(voice)}
                      className="group relative flex items-center gap-3 px-3 py-2.5 rounded-[6px] cursor-pointer transition-colors min-h-[54px]"
                      style={{
                        backgroundColor: isSelected
                          ? 'var(--vf-accent-soft)'
                          : isHighlighted || isDetailsOpen
                            ? 'var(--vf-bg-elevated)'
                            : 'transparent',
                      }}
                    >
                      {/* (4) Botón de reproducción de muestra (Play / Square 16px) */}
                      <StudioTooltip
                        content={getVoiceSampleTooltip(voice, isPlayingThis, locale)}
                        side="top"
                      >
                        <span
                          className="inline-flex shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={playability === 'none'}
                            aria-label={
                              isPlayingThis
                                ? `${t('gen.stopSample')} · ${voice.name}`
                                : `${t('gen.playSample')} · ${voice.name}`
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayVoiceSample(voice);
                            }}
                            className="w-8 h-8 rounded-[6px] flex items-center justify-center transition-colors hover:bg-[var(--vf-bg-primary)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            style={{
                              color: isPlayingThis
                                ? 'var(--vf-accent)'
                                : playability === 'none'
                                  ? 'var(--vf-text-secondary)'
                                  : 'var(--vf-text-primary)',
                            }}
                          >
                            {isPlayingThis ? (
                              <Square size={16} fill="currentColor" />
                            ) : (
                              <Play size={16} />
                            )}
                          </button>
                        </span>
                      </StudioTooltip>

                      {/* (1) Nombre + (2) Idioma + (3) Características vocales documentadas */}
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="text-[13.5px] font-medium truncate"
                            style={{
                              color: isSelected
                                ? 'var(--vf-accent)'
                                : availIndicator
                                  ? 'var(--vf-text-secondary)'
                                  : 'var(--vf-text-primary)',
                            }}
                          >
                            {voice.name}
                          </span>
                          {availIndicator && (
                            <span
                              className="text-[11px] font-medium shrink-0"
                              style={{ color: availIndicator.color }}
                            >
                              {availIndicator.label}
                            </span>
                          )}
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-snug"
                          style={{ color: 'var(--vf-text-secondary)' }}
                        >
                          <span
                            className="truncate"
                            style={{
                              color: 'var(--vf-text-secondary)',
                            }}
                          >
                            {langLabel ?? t('gen.langUnspecified')}
                          </span>
                          {characteristicsText && (
                            <>
                              <span
                                aria-hidden="true"
                                style={{ color: 'var(--vf-text-secondary)' }}
                              >
                                ·
                              </span>
                              <span className="truncate">
                                {characteristicsText}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Right actions: discreet Detalles icon + (5) Favorito star */}
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <StudioTooltip content={t('vp.viewDetailsTooltip')} side="top">
                          <button
                            type="button"
                            aria-label={`${t('vp.detailsTitle')} · ${voice.name}`}
                            aria-pressed={isDetailsOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailsVoiceId(isDetailsOpen ? null : voice.id);
                              gameAudio.playCrispClick();
                            }}
                            className={`w-8 h-8 rounded-[6px] flex items-center justify-center transition-opacity cursor-pointer hover:bg-[var(--vf-bg-primary)] hover:text-[var(--vf-text-primary)] ${
                              isDetailsOpen || availIndicator
                                ? 'opacity-100'
                                : 'opacity-50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                            }`}
                            style={{
                              color: isDetailsOpen
                                ? 'var(--vf-accent)'
                                : 'var(--vf-text-secondary)',
                            }}
                          >
                            <Info size={16} />
                          </button>
                        </StudioTooltip>

                        {/* (5) Favorito (Star 16px) */}
                        <StudioTooltip
                          content={
                            voice.isFavorite ? t('vp.favRemove') : t('vp.favAdd')
                          }
                          side="top"
                        >
                          <button
                            type="button"
                            aria-label={
                              voice.isFavorite
                                ? `${t('vp.favRemove')} · ${voice.name}`
                                : `${t('vp.favAdd')} · ${voice.name}`
                            }
                            aria-pressed={voice.isFavorite}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(voice.id);
                            }}
                            className="w-8 h-8 rounded-[6px] flex items-center justify-center transition-colors hover:bg-[var(--vf-bg-primary)] cursor-pointer"
                            style={{
                              color: voice.isFavorite
                                ? 'var(--vf-warning)'
                                : 'var(--vf-text-secondary)',
                            }}
                          >
                            <Star
                              size={16}
                              fill={
                                voice.isFavorite ? 'currentColor' : 'none'
                              }
                            />
                          </button>
                        </StudioTooltip>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Quiet footer: Abrir Biblioteca completa + Esc hint */}
            <div
              className="px-4 sm:px-5 py-2.5 border-t flex items-center justify-between gap-3 shrink-0"
              style={{
                backgroundColor: 'var(--vf-bg-primary)',
                borderColor: 'var(--vf-border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLibrary();
                }}
                className="h-8 px-2 -ml-2 rounded-[6px] text-[13px] font-medium flex items-center gap-1.5 text-[var(--vf-text-secondary)] hover:text-[var(--vf-text-primary)] hover:bg-[var(--vf-bg-elevated)] transition-colors cursor-pointer"
              >
                <span>{t('vp.openFullLibrary')}</span>
                <ChevronRight size={15} />
              </button>

              <span
                className="hidden sm:inline-flex items-center gap-1.5 text-[11.5px] shrink-0"
                style={{ color: 'var(--vf-text-tertiary)' }}
              >
                <kbd
                  className="font-mono px-1.5 py-0.5 rounded-[4px] border text-[11px]"
                  style={{
                    backgroundColor: 'var(--vf-bg-secondary)',
                    borderColor: 'var(--vf-border-subtle)',
                    color: 'var(--vf-text-secondary)',
                  }}
                >
                  Esc
                </kbd>
                <span>{t('vp.escClose')}</span>
              </span>
            </div>
          </div>
        )}

        {/* ON-DEMAND ADVANCED DETAILS DRAWER */}
        {detailsVoice && renderDetailsPane(detailsVoice)}
      </div>
    </div>,
    document.body,
  );
};
