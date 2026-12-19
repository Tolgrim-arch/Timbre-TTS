import React from 'react';

export interface StudioIconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  className,
});

export const IconScript: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M4 6h16M4 11h16M4 16h10M16 17l3 3 3-3" />
  </svg>
);

export const IconLibrary: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="9" y="2" width="6" height="11" rx="3" />
    <path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8" />
  </svg>
);

export const IconPresets: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M4 6h16M4 12h10M4 18h14" />
    <circle cx="18" cy="12" r="2.2" />
  </svg>
);

export const IconDesigner: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <line x1="4" y1="6" x2="20" y2="6" />
    <rect x="7" y="4" width="4" height="4" fill="currentColor" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <rect x="13" y="10" width="4" height="4" fill="currentColor" />
    <line x1="4" y1="18" x2="20" y2="18" />
    <rect x="9" y="16" width="4" height="4" fill="currentColor" />
  </svg>
);

export const IconWaveform: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M2 12h2l2-5 3 10 3-14 3 14 2-6 2 3 3-2" />
  </svg>
);

export const IconMultitrack: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="4" width="11" height="4" rx="0.6" />
    <rect x="8" y="10" width="13" height="4" rx="0.6" />
    <rect x="4" y="16" width="9" height="4" rx="0.6" />
    <line x1="17" y1="3" x2="17" y2="21" strokeDasharray="2 2" />
  </svg>
);

export const IconMixer: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <line x1="5" y1="4" x2="5" y2="20" />
    <rect x="3" y="8" width="4" height="3" fill="currentColor" />
    <line x1="12" y1="4" x2="12" y2="20" />
    <rect x="10" y="13" width="4" height="3" fill="currentColor" />
    <line x1="19" y1="4" x2="19" y2="20" />
    <rect x="17" y="6" width="4" height="3" fill="currentColor" />
  </svg>
);

export const IconExport: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3" />
  </svg>
);

export const IconImport: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 15V3m0 0-4 4m4-4 4 4M4 17v3h16v-3" />
  </svg>
);

export const IconInspector: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 12l4-4" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" />
  </svg>
);

export const IconMonitor: React.FC<StudioIconProps> = ({ size = 14, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 19V5M3 19h18" />
    <path d="M6 15l3-4 3 2 4-6 3 4" />
  </svg>
);

export const IconChevronDown: React.FC<StudioIconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export const IconChevronLeft: React.FC<StudioIconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M15 6l-6 6 6 6" />
  </svg>
);

export const IconChevronRight: React.FC<StudioIconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M9 6l6 6-6 6" />
  </svg>
);

export const IconChevronUp: React.FC<StudioIconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M6 15l6-6 6 6" />
  </svg>
);

export const IconDockLeft: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="4" width="18" height="16" rx="1" />
    <line x1="9" y1="4" x2="9" y2="20" />
    <rect x="4" y="5" width="4" height="14" fill="currentColor" opacity="0.35" stroke="none" />
  </svg>
);

export const IconDockRight: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="4" width="18" height="16" rx="1" />
    <line x1="15" y1="4" x2="15" y2="20" />
    <rect x="16" y="5" width="4" height="14" fill="currentColor" opacity="0.35" stroke="none" />
  </svg>
);

export const IconDockBottom: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="4" width="18" height="16" rx="1" />
    <line x1="3" y1="14" x2="21" y2="14" />
    <rect x="4" y="15" width="16" height="4" fill="currentColor" opacity="0.35" stroke="none" />
  </svg>
);

export const IconStop: React.FC<StudioIconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
    <rect x="3" y="3" width="10" height="10" rx="1" />
  </svg>
);

export const IconUndo: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M9 14L4 9l5-5" />
    <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
  </svg>
);

export const IconRedo: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M15 14l5-5-5-5" />
    <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
  </svg>
);

export const IconMoreDots: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <circle cx="5" cy="12" r="1.8" />
    <circle cx="12" cy="12" r="1.8" />
    <circle cx="19" cy="12" r="1.8" />
  </svg>
);

export const IconCheck: React.FC<StudioIconProps> = ({ size = 12, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M5 12l5 5L20 7" />
  </svg>
);

export const IconReset: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);

export const IconSave: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <path d="M17 21v-8H7v8M7 3v5h8" />
  </svg>
);

export const IconFolder: React.FC<StudioIconProps> = ({ size = 13, className }) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 6h6l2 2h10v11H3z" />
  </svg>
);

export const IconGitHub: React.FC<StudioIconProps> = ({ size = 16, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
  </svg>
);
