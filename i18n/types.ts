export type AppLocale = 'en' | 'es' | 'zh-CN' | 'ja' | 'ko' | 'ru';

export type TranslationParams = Record<string, string | number>;

export interface LocaleOption {
  id: AppLocale;
  /** Native display name (e.g., 'English', 'Español', '简体中文', '日本語', '한국어', 'Русский') */
  nativeLabel: string;
  /** Short code displayed in metadata or selectors */
  code: AppLocale;
  /** Uppercase compact badge code (e.g., 'EN', 'ES', 'ZH', 'JA', 'KO', 'RU') */
  shortLabel: string;
  /** Full option label for Preferences -> Appearance */
  prefOptionKey:
    | 'pref.appearance.langEnOption'
    | 'pref.appearance.langEsOption'
    | 'pref.appearance.langZhCnOption'
    | 'pref.appearance.langJaOption'
    | 'pref.appearance.langKoOption'
    | 'pref.appearance.langRuOption';
  /** Command palette label key */
  cmdLabelKey:
    | 'cmd.lang.en'
    | 'cmd.lang.es'
    | 'cmd.lang.zhCn'
    | 'cmd.lang.ja'
    | 'cmd.lang.ko'
    | 'cmd.lang.ru';
  /** Command palette description key */
  cmdDescKey:
    | 'cmd.lang.enDesc'
    | 'cmd.lang.esDesc'
    | 'cmd.lang.zhCnDesc'
    | 'cmd.lang.jaDesc'
    | 'cmd.lang.koDesc'
    | 'cmd.lang.ruDesc';
  /** Header View menu item key */
  menuLabelKey:
    | 'menu.view.langEn'
    | 'menu.view.langEs'
    | 'menu.view.langZhCn'
    | 'menu.view.langJa'
    | 'menu.view.langKo'
    | 'menu.view.langRu';
  /** Toast confirmation key after switching */
  switchedKey:
    | 'cmd.langSwitchedEn'
    | 'cmd.langSwitchedEs'
    | 'cmd.langSwitchedZhCn'
    | 'cmd.langSwitchedJa'
    | 'cmd.langSwitchedKo'
    | 'cmd.langSwitchedRu';
  /** Fuzzy search keywords for Command Palette */
  keywords: readonly string[];
}
