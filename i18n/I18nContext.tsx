import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { TranslationKey, getTranslation } from './translations';
import { AppLocale, LocaleOption, TranslationParams } from './types';

export const LOCALE_STORAGE_KEY = 'voiceforge_locale_v1';

export const SUPPORTED_LOCALES: readonly LocaleOption[] = [
  {
    id: 'en',
    nativeLabel: 'English',
    code: 'en',
    shortLabel: 'EN',
    prefOptionKey: 'pref.appearance.langEnOption',
    cmdLabelKey: 'cmd.lang.en',
    cmdDescKey: 'cmd.lang.enDesc',
    menuLabelKey: 'menu.view.langEn',
    switchedKey: 'cmd.langSwitchedEn',
    keywords: ['language', 'idioma', '语言', '言語', '언어', 'язык', 'english', 'ingles', 'en'],
  },
  {
    id: 'es',
    nativeLabel: 'Español',
    code: 'es',
    shortLabel: 'ES',
    prefOptionKey: 'pref.appearance.langEsOption',
    cmdLabelKey: 'cmd.lang.es',
    cmdDescKey: 'cmd.lang.esDesc',
    menuLabelKey: 'menu.view.langEs',
    switchedKey: 'cmd.langSwitchedEs',
    keywords: ['language', 'idioma', '语言', '言語', '언어', 'язык', 'spanish', 'espanol', 'es'],
  },
  {
    id: 'zh-CN',
    nativeLabel: '简体中文',
    code: 'zh-CN',
    shortLabel: 'ZH',
    prefOptionKey: 'pref.appearance.langZhCnOption',
    cmdLabelKey: 'cmd.lang.zhCn',
    cmdDescKey: 'cmd.lang.zhCnDesc',
    menuLabelKey: 'menu.view.langZhCn',
    switchedKey: 'cmd.langSwitchedZhCn',
    keywords: [
      'language',
      'idioma',
      '语言',
      '言語',
      '언어',
      'язык',
      'chinese',
      'simplified chinese',
      'chino',
      '中文',
      '简体中文',
      'zh',
      'zh-cn',
      'zh-hans',
    ],
  },
  {
    id: 'ja',
    nativeLabel: '日本語',
    code: 'ja',
    shortLabel: 'JA',
    prefOptionKey: 'pref.appearance.langJaOption',
    cmdLabelKey: 'cmd.lang.ja',
    cmdDescKey: 'cmd.lang.jaDesc',
    menuLabelKey: 'menu.view.langJa',
    switchedKey: 'cmd.langSwitchedJa',
    keywords: [
      'language',
      'idioma',
      '语言',
      '言語',
      '언어',
      'язык',
      'japanese',
      'japones',
      '日语',
      '日本語',
      'ja',
      'jp',
      'ja-jp',
    ],
  },
  {
    id: 'ko',
    nativeLabel: '한국어',
    code: 'ko',
    shortLabel: 'KO',
    prefOptionKey: 'pref.appearance.langKoOption',
    cmdLabelKey: 'cmd.lang.ko',
    cmdDescKey: 'cmd.lang.koDesc',
    menuLabelKey: 'menu.view.langKo',
    switchedKey: 'cmd.langSwitchedKo',
    keywords: [
      'language',
      'idioma',
      '语言',
      '言語',
      '언어',
      'язык',
      'korean',
      'coreano',
      '韩语',
      '韓国語',
      '한국어',
      '한글',
      'ko',
      'kr',
      'ko-kr',
    ],
  },
  {
    id: 'ru',
    nativeLabel: 'Русский',
    code: 'ru',
    shortLabel: 'RU',
    prefOptionKey: 'pref.appearance.langRuOption',
    cmdLabelKey: 'cmd.lang.ru',
    cmdDescKey: 'cmd.lang.ruDesc',
    menuLabelKey: 'menu.view.langRu',
    switchedKey: 'cmd.langSwitchedRu',
    keywords: [
      'language',
      'idioma',
      '语言',
      '言語',
      '언어',
      'язык',
      'russian',
      'ruso',
      '俄语',
      'ロシア語',
      '러시아어',
      'русский',
      'ru',
      'ru-ru',
    ],
  },
] as const;

export function normalizeLocale(raw: unknown): AppLocale | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === 'en') return 'en';
  if (trimmed === 'es') return 'es';
  const lower = trimmed.toLowerCase();
  if (lower === 'zh-cn' || lower === 'zh' || lower === 'zh-hans') {
    return 'zh-CN';
  }
  if (lower === 'ja' || lower === 'jp' || lower === 'ja-jp' || lower === 'ja_jp') {
    return 'ja';
  }
  if (lower === 'ko' || lower === 'kr' || lower === 'ko-kr' || lower === 'ko_kr') {
    return 'ko';
  }
  if (lower === 'ru' || lower === 'ru-ru' || lower === 'ru_ru') {
    return 'ru';
  }
  return null;
}

export function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return 'en';
  }
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    const normalized = normalizeLocale(stored);
    if (normalized) {
      return normalized;
    }
  } catch {
    // Ignore storage access errors
  }
  // Strictly default to English ('en') on first load when no valid saved locale exists
  return 'en';
}

function formatDurationForLocale(seconds: number, locale: AppLocale): string {
  const safe = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  if (locale === 'zh-CN' || locale === 'ja') {
    if (safe < 60) return `${nf.format(safe)} 秒`;
    const mins = Math.floor(safe / 60);
    const rem = safe % 60;
    return `${nf.format(mins)} 分 ${String(rem).padStart(2, '0')} 秒`;
  }
  if (locale === 'ko') {
    if (safe < 60) return `${nf.format(safe)}초`;
    const mins = Math.floor(safe / 60);
    const rem = safe % 60;
    return `${nf.format(mins)}분 ${String(rem).padStart(2, '0')}초`;
  }
  if (locale === 'ru') {
    if (safe < 60) return `${nf.format(safe)} с`;
    const mins = Math.floor(safe / 60);
    const rem = safe % 60;
    return `${nf.format(mins)} мин ${String(rem).padStart(2, '0')} с`;
  }
  if (safe < 60) return `${nf.format(safe)} s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${nf.format(mins)} min ${String(rem).padStart(2, '0')} s`;
}

export interface I18nContextValue {
  locale: AppLocale;
  isEn: boolean;
  isEs: boolean;
  isZhCn: boolean;
  isJa: boolean;
  isKo: boolean;
  isRu: boolean;
  setLocale: (next: AppLocale) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  tr: (
    es: string,
    en: string,
    zhCn?: string,
    ja?: string,
    ko?: string,
    ru?: string,
  ) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDateTime: (
    value: number | Date,
    options?: Intl.DateTimeFormatOptions,
  ) => string;
  formatDuration: (seconds: number) => string;
}

const defaultValue: I18nContextValue = {
  locale: 'en',
  isEn: true,
  isEs: false,
  isZhCn: false,
  isJa: false,
  isKo: false,
  isRu: false,
  setLocale: () => {},
  t: (key, params) => getTranslation('en', key, params),
  tr: (_es, en) => en,
  formatNumber: (value, options) =>
    new Intl.NumberFormat('en', options).format(value),
  formatDateTime: (value, options) =>
    new Intl.DateTimeFormat('en', options).format(value),
  formatDuration: (seconds) => formatDurationForLocale(seconds, 'en'),
};

const I18nContext = createContext<I18nContextValue>(defaultValue);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [locale, setLocaleState] = useState<AppLocale>(() =>
    readInitialLocale(),
  );

  // Sync <html lang="..."> and <title> dynamically whenever locale changes
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      if (!document.title || document.title === 'VoiceForge Studio') {
        document.title = 'Timbre TTS — Your text. Your voice.';
      }
    }
  }, [locale]);

  const setLocale = useCallback((next: AppLocale) => {
    const safe: AppLocale = normalizeLocale(next) ?? 'en';
    setLocaleState(safe);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, safe);
    } catch {
      // Ignore storage errors
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = safe;
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) =>
      getTranslation(locale, key, params),
    [locale],
  );

  const tr = useCallback(
    (
      es: string,
      en: string,
      zhCn?: string,
      ja?: string,
      ko?: string,
      ru?: string,
    ) => {
      if (locale === 'es') return es;
      if (locale === 'zh-CN') return zhCn ?? en;
      if (locale === 'ja') return ja ?? en;
      if (locale === 'ko') return ko ?? en;
      if (locale === 'ru') return ru ?? en;
      return en;
    },
    [locale],
  );

  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(locale, options).format(value),
    [locale],
  );

  const formatDateTime = useCallback(
    (value: number | Date, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, options).format(value),
    [locale],
  );

  const formatDuration = useCallback(
    (seconds: number) => formatDurationForLocale(seconds, locale),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isEn: locale === 'en',
      isEs: locale === 'es',
      isZhCn: locale === 'zh-CN',
      isJa: locale === 'ja',
      isKo: locale === 'ko',
      isRu: locale === 'ru',
      setLocale,
      t,
      tr,
      formatNumber,
      formatDateTime,
      formatDuration,
    }),
    [locale, setLocale, t, tr, formatNumber, formatDateTime, formatDuration],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
