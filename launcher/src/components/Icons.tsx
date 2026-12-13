import React from 'react'

export type IconName =
  | 'library'
  | 'grid'
  | 'warmup'
  | 'layers'
  | 'mods'
  | 'wrench'
  | 'settings'
  | 'overview'
  | 'monitor'
  | 'sliders'
  | 'setup'
  | 'shield'
  | 'runtimes'
  | 'hexagon'
  | 'logs'
  | 'list'
  | 'play'
  | 'stop'
  | 'search'
  | 'refresh'
  | 'download'
  | 'upload'
  | 'folder'
  | 'copy'
  | 'close'
  | 'check'
  | 'warn'
  | 'bolt'
  | 'sun'
  | 'chart'
  | 'gamepad'
  | 'globe'
  | 'volume'
  | 'info'
  | 'chevronDown'
  | 'revert'
  | 'menu'
  | 'spark'
  | 'changelog'
  | 'winMin'
  | 'winMax'
  | 'winRestore'
  | 'winClose'

export const NyxieEmblem: React.FC<{ size?: number; orangeAccent?: boolean }> = ({
  size = 18,
  orangeAccent = false,
}) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <path d="M11 10H22L34 29L27 33L20 22V54H11V10Z" fill="#F2F5F6" />
    <path
      d="M53 54H42L30 35L37 31L44 42V10H53V54Z"
      fill={orangeAccent ? '#E85D2A' : '#10B981'}
    />
  </svg>
)

export const NyxieWordmark: React.FC = () => (
  <svg className="brand-logo" viewBox="0 0 280 64" fill="none" role="img" aria-label="Nyxie">
    <g transform="translate(4, 4) scale(0.875)">
      <path d="M11 10H22L34 29L27 33L20 22V54H11V10Z" fill="var(--ink)" />
      <path d="M53 54H42L30 35L37 31L44 42V10H53V54Z" fill="var(--emerald-bright)" />
    </g>
    <text
      x="74"
      y="43"
      fill="var(--ink)"
      fontFamily="var(--font-sans)"
      fontSize="34"
      fontWeight="800"
      letterSpacing="-1.5"
    >
      Nyxie
    </text>
  </svg>
)

const PATHS: Record<IconName, React.ReactNode> = {
  library: (
    <>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
    </>
  ),
  warmup: <path strokeLinecap="round" strokeLinejoin="round" d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />,
  layers: <path strokeLinecap="round" strokeLinejoin="round" d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />,
  mods: <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" />,
  wrench: <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path strokeLinecap="round" d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
    </>
  ),
  overview: (
    <>
      <rect x="2" y="3" width="20" height="14" />
      <path strokeLinecap="round" d="M8 21h8M12 17v4" />
    </>
  ),
  monitor: (
    <>
      <rect x="2" y="3" width="20" height="14" />
      <path strokeLinecap="round" d="M8 21h8M12 17v4" />
    </>
  ),
  sliders: <path strokeLinecap="round" d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  setup: (
    <>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4" />
    </>
  ),
  shield: (
    <>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4" />
    </>
  ),
  runtimes: <polygon strokeLinejoin="round" points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />,
  hexagon: <polygon strokeLinejoin="round" points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />,
  logs: <path strokeLinecap="round" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  list: <path strokeLinecap="round" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  play: <polygon points="6 3 20 12 6 21 6 3" fill="currentColor" stroke="none" />,
  stop: <rect x="5" y="5" width="14" height="14" fill="currentColor" stroke="none" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path strokeLinecap="round" d="M20 20l-3.5-3.5" />
    </>
  ),
  refresh: (
    <>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 00-15.5-6.3L3 8" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v5h5M3 12a9 9 0 0015.5 6.3L21 16" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M16 16h5v5" />
    </>
  ),
  download: <path strokeLinecap="round" strokeLinejoin="round" d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  upload: <path strokeLinecap="round" strokeLinejoin="round" d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />,
  folder: <path strokeLinecap="round" strokeLinejoin="round" d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" />,
  copy: (
    <>
      <rect x="9" y="9" width="13" height="13" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
    </>
  ),
  close: <path strokeLinecap="round" d="M18 6L6 18M6 6l12 12" />,
  check: <polyline strokeLinecap="round" strokeLinejoin="round" points="20 6 9 17 4 12" />,
  warn: (
    <>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </>
  ),
  bolt: <path strokeLinecap="round" strokeLinejoin="round" d="M13 3L4 14h7l-1 7 9-11h-7l1-7z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path strokeLinecap="round" d="M12 2v3M12 19v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M2 12h3M19 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12" />
    </>
  ),
  chart: <path strokeLinecap="round" strokeLinejoin="round" d="M4 20V10M10 20V4M16 20v-7M22 20v-11" />,
  gamepad: <path strokeLinecap="round" strokeLinejoin="round" d="M6 9h4M8 7v4M15 10h.01M18 13h.01M17.3 5H6.7A4.7 4.7 0 002 9.7c0 2.4 1.8 4.4 4 4.9l1.5 2.1a1.5 1.5 0 002.2 0l.9-1.2h2.8l.9 1.2a1.5 1.5 0 002.2 0L18 14.6c2.2-.5 4-2.5 4-4.9C22 7.1 19.9 5 17.3 5z" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
    </>
  ),
  volume: (
    <>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path strokeLinecap="round" d="M15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" d="M12 16v-4M12 8h.01" />
    </>
  ),
  chevronDown: <polyline strokeLinecap="round" strokeLinejoin="round" points="6 9 12 15 18 9" />,
  revert: (
    <>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v5h5" />
    </>
  ),
  menu: <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />,
  spark: <path strokeLinecap="round" strokeLinejoin="round" d="M13 3L4 14h7l-1 7 9-11h-7l1-7z" />,
  changelog: <path strokeLinecap="round" strokeLinejoin="round" d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M8 13h8M8 17h6" />,
  winMin: <line x1="5" y1="12" x2="19" y2="12" strokeWidth="1.6" />,
  winMax: <rect x="5" y="5" width="14" height="14" strokeWidth="1.6" />,
  winRestore: (
    <>
      <rect x="4" y="8" width="12" height="12" strokeWidth="1.5" />
      <polyline points="8 8 8 4 20 4 20 16 16 16" strokeWidth="1.5" />
    </>
  ),
  winClose: <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" strokeWidth="1.7" />,
}

export const Icon: React.FC<{
  name: string
  size?: number
  strokeWidth?: number
  className?: string
}> = ({ name, size = 15, strokeWidth = 1.75, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    className={className}
    aria-hidden="true"
  >
    {PATHS[(name as IconName) in PATHS ? (name as IconName) : 'info']}
  </svg>
)

export const PlayGlyph: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <polygon points="6,4 20,12 6,20" />
  </svg>
)

export const StopGlyph: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" />
  </svg>
)

export const PadBadge: React.FC<{ kind: 'xbox' | 'ps'; text: string }> = ({ kind, text }) => (
  <span className={`kb-pad is-${kind}`}>
    {kind === 'xbox' ? 'XB' : 'PS'}: {text}
  </span>
)
