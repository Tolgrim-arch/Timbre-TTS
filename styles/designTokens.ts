/**
 * Programmatic Design System Tokens for Timbre TTS.
 * Exact synchronized mirror of `styles/tokens.css` so Canvas 2D renderers
 * (`WaveformEditor`, `EqResponseGraph`, `DynamicsCurveGraph`, `SaturationCurveGraph`,
 * `AudioMonitorPanel`, `CompactAudioPlayerBar`, `ChannelLevelMeter`, etc.) stay
 * locked to the exact same matte studio palette.
 */
export const DESIGN_TOKENS = {
  // Core matte dark palette
  bgPrimary: '#181A1D',
  bgSecondary: '#202226',
  bgElevated: '#282B30',
  borderSubtle: '#35383E',
  borderStrong: '#464A52',

  // Typography colors (verified >= 4.5:1 AA/AAA on matte dark surfaces)
  textPrimary: '#E8EAED',
  textSecondary: '#A4A8B0',
  textTertiary: '#818690',

  // Calm artisanal sage accent
  accent: '#A6C4AE',
  accentHover: '#B6D1BD',
  accentActive: '#95B49D',
  accentSoft: 'rgba(166, 196, 174, 0.14)',
  accentTextOn: '#151816',

  // Semantic status colors (ONLY for real warnings, errors, clipping, GR)
  warning: '#C9A66B',
  warningSoft: 'rgba(201, 166, 107, 0.12)',
  error: '#CC6E6E',
  errorSoft: 'rgba(204, 110, 110, 0.14)',

  // Desaturated matte audio / imported / canvas palette
  canvasBg: '#181A1D',
  canvasSurface: '#202226',
  canvasGrid: '#272A30',
  canvasGridZero: '#3A3F47',
  wavePeak: '#8BA893',
  waveRms: '#A6C4AE',
  waveInactive: '#4B525C',
  waveUnplayed: '#353B37',
  playhead: '#E8EAED',
  imported: '#7E9CB0',
  importedLight: '#9EB9CB',
  importedSoft: 'rgba(126, 156, 176, 0.14)',
  importedBorder: '#5C778A',

  // Font stacks
  fontSans:
    "'Inter', 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Yu Gothic', 'Meiryo', 'Noto Sans JP', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', 'Source Han Sans SC', sans-serif",
  fontMono:
    "'JetBrains Mono', 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",

  // Elevation & radii
  shadowNone: 'none',
  shadowPopover: '0 4px 16px rgba(0, 0, 0, 0.35)',
  radiusSm: 4,
  radiusMd: 6,
  radiusLg: 8,
} as const;

/**
 * Runtime CSS stylesheet mirroring `styles/tokens.css`, injected before first paint
 * in `App.tsx` so CSS custom properties, typography, focus rings, utility classes,
 * and scrollbars are guaranteed active in single-bundle runtimes.
 */
export const VOICEFORGE_TOKENS_CSS = `
:root {
  color-scheme: dark;
  --vf-ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --vf-dur-fast: 110ms;
  --vf-dur-base: 160ms;
  --vf-dur-panel: 200ms;

  --vf-bg-primary: #181A1D;
  --vf-bg-secondary: #202226;
  --vf-bg-elevated: #282B30;
  --vf-border-subtle: #35383E;
  --vf-border-strong: #464A52;

  --vf-text-primary: #E8EAED;
  --vf-text-secondary: #A4A8B0;
  --vf-text-tertiary: #818690;

  --vf-accent: #A6C4AE;
  --vf-accent-hover: #B6D1BD;
  --vf-accent-active: #95B49D;
  --vf-accent-soft: rgba(166, 196, 174, 0.14);
  --vf-accent-text-on: #151816;

  --vf-warning: #C9A66B;
  --vf-warning-soft: rgba(201, 166, 107, 0.12);
  --vf-error: #CC6E6E;
  --vf-error-soft: rgba(204, 110, 110, 0.14);

  --vf-canvas-bg: #181A1D;
  --vf-canvas-grid: #272A30;
  --vf-canvas-grid-zero: #3A3F47;
  --vf-wave-peak: #8BA893;
  --vf-wave-rms: #A6C4AE;
  --vf-wave-inactive: #4B525C;
  --vf-playhead: #E8EAED;
  --vf-imported: #7E9CB0;
  --vf-imported-light: #9EB9CB;
  --vf-imported-soft: rgba(126, 156, 176, 0.14);
  --vf-imported-border: #5C778A;

  --vf-font-sans: 'Inter', 'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic UI', 'Yu Gothic', 'Meiryo', 'Noto Sans JP', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', 'Source Han Sans SC', sans-serif;
  --vf-font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  --vf-text-meta: 11.5px;
  --vf-text-ui: 13.5px;
  --vf-text-panel: 15px;
  --vf-text-editor: 15.5px;
  --vf-text-title: 22px;

  --vf-leading-tight: 1.25;
  --vf-leading-ui: 1.45;
  --vf-leading-editor: 1.65;

  --vf-space-1: 4px;
  --vf-space-2: 8px;
  --vf-space-3: 12px;
  --vf-space-4: 16px;
  --vf-space-5: 24px;
  --vf-space-6: 32px;

  --vf-control-sm: 28px;
  --vf-control-md: 36px;
  --vf-control-lg: 44px;

  --vf-radius-sm: 4px;
  --vf-radius-md: 6px;
  --vf-radius-lg: 8px;

  --vf-shadow-none: none;
  --vf-shadow-popover: 0 4px 16px rgba(0, 0, 0, 0.35);
}

html,
body {
  background-color: var(--vf-bg-primary);
  color: var(--vf-text-primary);
  font-family: var(--vf-font-sans);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

.font-mono,
.vf-tech-value {
  font-family: var(--vf-font-mono);
  font-variant-numeric: tabular-nums;
}

button:focus-visible,
input:focus-visible,
select:focus-visible,
textarea:focus-visible,
[role="separator"]:focus-visible,
[role="tab"]:focus-visible,
[role="slider"]:focus-visible,
[role="button"]:focus-visible {
  outline: 2px solid var(--vf-accent);
  outline-offset: 2px;
}

.vf-btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--vf-space-2);
  height: var(--vf-control-md);
  padding: 0 var(--vf-space-4);
  border-radius: var(--vf-radius-md);
  background-color: var(--vf-accent);
  color: var(--vf-accent-text-on);
  font-family: var(--vf-font-sans);
  font-size: var(--vf-text-ui);
  font-weight: 600;
  line-height: var(--vf-leading-tight);
  border: 0;
  box-shadow: var(--vf-shadow-none);
  transition: background-color var(--vf-dur-fast) var(--vf-ease-out), opacity var(--vf-dur-fast) var(--vf-ease-out), transform var(--vf-dur-fast) var(--vf-ease-out);
  cursor: pointer;
}
.vf-btn-primary:hover:not(:disabled) {
  background-color: var(--vf-accent-hover);
}
.vf-btn-primary:active:not(:disabled) {
  background-color: var(--vf-accent-active);
  transform: scale(0.98);
}
.vf-btn-primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.vf-btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--vf-space-2);
  height: var(--vf-control-md);
  padding: 0 var(--vf-space-3);
  border-radius: var(--vf-radius-md);
  background-color: var(--vf-bg-elevated);
  color: var(--vf-text-primary);
  font-family: var(--vf-font-sans);
  font-size: var(--vf-text-ui);
  font-weight: 500;
  line-height: var(--vf-leading-tight);
  border: 1px solid var(--vf-border-subtle);
  box-shadow: var(--vf-shadow-none);
  transition: background-color var(--vf-dur-fast) var(--vf-ease-out), border-color var(--vf-dur-fast) var(--vf-ease-out), transform var(--vf-dur-fast) var(--vf-ease-out);
  cursor: pointer;
}
.vf-btn-secondary:hover:not(:disabled) {
  border-color: var(--vf-border-strong);
}
.vf-btn-secondary:active:not(:disabled) {
  transform: scale(0.98);
}
.vf-btn-secondary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.vf-btn-ghost,
.vf-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--vf-space-2);
  min-height: var(--vf-control-sm);
  padding: 0 var(--vf-space-2);
  border-radius: var(--vf-radius-md);
  background-color: transparent;
  color: var(--vf-text-secondary);
  font-family: var(--vf-font-sans);
  font-size: var(--vf-text-ui);
  font-weight: 500;
  border: 0;
  transition: background-color var(--vf-dur-fast) var(--vf-ease-out), color var(--vf-dur-fast) var(--vf-ease-out);
  cursor: pointer;
}
.vf-btn-ghost:hover:not(:disabled),
.vf-ghost:hover:not(:disabled) {
  color: var(--vf-text-primary);
  background-color: var(--vf-bg-elevated);
}
.vf-btn-ghost:disabled,
.vf-ghost:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.vf-btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--vf-control-sm);
  height: var(--vf-control-sm);
  border-radius: var(--vf-radius-md);
  background-color: transparent;
  color: var(--vf-text-secondary);
  border: 0;
  transition: background-color var(--vf-dur-fast) var(--vf-ease-out), color var(--vf-dur-fast) var(--vf-ease-out);
  cursor: pointer;
}
.vf-btn-icon:hover:not(:disabled) {
  color: var(--vf-text-primary);
  background-color: var(--vf-bg-elevated);
}
.vf-btn-icon:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.vf-input,
.vf-select {
  height: var(--vf-control-md);
  padding: 0 var(--vf-space-3);
  border-radius: var(--vf-radius-md);
  background-color: var(--vf-bg-primary);
  color: var(--vf-text-primary);
  border: 1px solid var(--vf-border-subtle);
  font-family: var(--vf-font-sans);
  font-size: var(--vf-text-ui);
  line-height: var(--vf-leading-ui);
  transition: border-color var(--vf-dur-fast) var(--vf-ease-out);
}
.vf-input:hover:not(:disabled),
.vf-select:hover:not(:disabled) {
  border-color: var(--vf-border-strong);
}
.vf-input:focus-visible,
.vf-select:focus-visible {
  border-color: var(--vf-accent);
  outline: 2px solid var(--vf-accent);
  outline-offset: 1px;
}

.vf-slider {
  accent-color: var(--vf-accent);
  background-color: var(--vf-bg-elevated);
  border-radius: var(--vf-radius-sm);
  cursor: pointer;
}

.vf-page-title {
  font-family: var(--vf-font-sans);
  font-size: var(--vf-text-title);
  font-weight: 600;
  line-height: var(--vf-leading-tight);
  color: var(--vf-text-primary);
  letter-spacing: -0.015em;
}

.vf-panel-title {
  font-family: var(--vf-font-sans);
  font-size: var(--vf-text-panel);
  font-weight: 600;
  line-height: var(--vf-leading-tight);
  color: var(--vf-text-primary);
  letter-spacing: -0.01em;
}

.vf-meta {
  font-family: var(--vf-font-sans);
  font-size: var(--vf-text-meta);
  line-height: var(--vf-leading-ui);
  color: var(--vf-text-tertiary);
}

button,
label,
[role="status"] {
  overflow-wrap: break-word;
}

html:lang(ko) button,
html:lang(ko) label,
html:lang(ko) p,
html:lang(ko) span,
html:lang(ko) h1,
html:lang(ko) h2,
html:lang(ko) h3,
html:lang(ko) [role="status"] {
  word-break: keep-all;
  overflow-wrap: break-word;
}

@supports not selector(::-webkit-scrollbar) {
  *,
  html,
  body,
  textarea,
  select,
  div,
  section,
  aside,
  main,
  dialog {
    scrollbar-width: thin;
    scrollbar-color: var(--vf-border-subtle) var(--vf-bg-primary);
  }

  *:hover,
  textarea:hover,
  select:hover {
    scrollbar-color: var(--vf-accent) var(--vf-bg-primary);
  }
}

*::-webkit-scrollbar,
html::-webkit-scrollbar,
body::-webkit-scrollbar,
textarea::-webkit-scrollbar,
select::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

*::-webkit-scrollbar-track,
html::-webkit-scrollbar-track,
body::-webkit-scrollbar-track,
textarea::-webkit-scrollbar-track,
select::-webkit-scrollbar-track {
  background: var(--vf-bg-primary);
}

*::-webkit-scrollbar-thumb,
html::-webkit-scrollbar-thumb,
body::-webkit-scrollbar-thumb,
textarea::-webkit-scrollbar-thumb,
select::-webkit-scrollbar-thumb {
  background-color: var(--vf-border-subtle);
  border-radius: var(--vf-radius-sm);
  border: 1px solid var(--vf-bg-secondary);
  background-clip: padding-box;
}

*::-webkit-scrollbar-thumb:hover,
html::-webkit-scrollbar-thumb:hover,
body::-webkit-scrollbar-thumb:hover,
textarea::-webkit-scrollbar-thumb:hover,
select::-webkit-scrollbar-thumb:hover {
  background-color: var(--vf-accent);
  border-color: var(--vf-bg-secondary);
}

*::-webkit-scrollbar-thumb:active,
html::-webkit-scrollbar-thumb:active,
body::-webkit-scrollbar-thumb:active,
textarea::-webkit-scrollbar-thumb:active,
select::-webkit-scrollbar-thumb:active {
  background-color: var(--vf-accent-active);
  border-color: var(--vf-bg-secondary);
}

*::-webkit-scrollbar-corner,
html::-webkit-scrollbar-corner,
body::-webkit-scrollbar-corner,
textarea::-webkit-scrollbar-corner {
  background: var(--vf-bg-primary);
}

*::-webkit-scrollbar-button,
html::-webkit-scrollbar-button,
body::-webkit-scrollbar-button,
textarea::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}

@keyframes vf-fade-lift {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes vf-pop-in {
  from {
    opacity: 0;
    transform: translateY(-3px) scale(0.99);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes vf-pop-in-up {
  from {
    opacity: 0;
    transform: translateY(4px) scale(0.99);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes vf-toast-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.vf-enter-workspace {
  animation: vf-fade-lift var(--vf-dur-base) var(--vf-ease-out) both;
}

.vf-enter-section {
  animation: vf-fade-lift var(--vf-dur-base) var(--vf-ease-out) both;
}

.vf-enter-popover {
  animation: vf-pop-in var(--vf-dur-base) var(--vf-ease-out) both;
}

.vf-enter-popover-up {
  animation: vf-pop-in-up var(--vf-dur-base) var(--vf-ease-out) both;
}

.vf-enter-toast {
  animation: vf-toast-in var(--vf-dur-panel) var(--vf-ease-out) both;
}

.vf-pressable {
  transition: background-color var(--vf-dur-fast) var(--vf-ease-out),
    color var(--vf-dur-fast) var(--vf-ease-out),
    border-color var(--vf-dur-fast) var(--vf-ease-out),
    transform var(--vf-dur-fast) var(--vf-ease-out);
}

.vf-pressable:active:not(:disabled) {
  transform: scale(0.98);
}

.vf-slider-thumb {
  transition: transform var(--vf-dur-fast) var(--vf-ease-out),
    background-color var(--vf-dur-fast) var(--vf-ease-out),
    border-color var(--vf-dur-fast) var(--vf-ease-out);
}

[data-dragging="true"] .vf-slider-thumb {
  transform: translateX(-50%) scale(1.18);
  background-color: var(--vf-accent-hover) !important;
  border-color: var(--vf-text-primary) !important;
}

[data-dragging="true"] .vf-slider-value {
  color: var(--vf-accent) !important;
}

html[data-reduce-motion="true"],
html[data-reduce-motion="true"] *,
html[data-reduce-motion="true"] *::before,
html[data-reduce-motion="true"] *::after,
[data-reduce-motion="true"],
[data-reduce-motion="true"] *,
[data-reduce-motion="true"] *::before,
[data-reduce-motion="true"] *::after {
  animation-duration: 0.01ms !important;
  animation-iteration-count: 1 !important;
  transition-duration: 0.01ms !important;
  scroll-behavior: auto !important;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
`;
