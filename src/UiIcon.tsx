export type UiIconName =
  | 'logo'
  | 'rocket'
  | 'cube'
  | 'terminal'
  | 'message'
  | 'settings'
  | 'sliders'
  | 'network'
  | 'palette'
  | 'engine'
  | 'folder'
  | 'folder-plus'
  | 'refresh'
  | 'transfer'
  | 'wrench'
  | 'tune'
  | 'file'
  | 'moon'
  | 'sun'
  | 'star'
  | 'star-filled'
  | 'info'
  | 'play'
  | 'stop'
  | 'close'
  | 'copy'
  | 'save'
  | 'external'
  | 'chevron'
  | 'plus'
  | 'check'
  | 'alert'
  | 'sparkles'
  | 'cpu'
  | 'send'
  | 'trash'
  | 'search'
  | 'eye'
  | 'eye-off'
  | 'activity'
  | 'shield'
  | 'thermometer'
  | 'hard-drive'
  | 'zap'
  | 'gauge'
  | 'panel-left'
  | 'download';

export default function UiIcon({
  name,
  size = 16,
  className,
}: {
  name: UiIconName;
  size?: number;
  className?: string;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
    focusable: false,
  };

  switch (name) {
    case 'logo':
      return (
        <svg {...common} strokeWidth={2}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <path d="M8.5 8v8h4.5" />
          <path d="M14.5 11.5 17 8" />
          <circle cx="16.5" cy="15.5" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'rocket':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M12 15 9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2Z"
          />
          <path
            fill="currentColor"
            stroke="none"
            opacity="0.75"
            d="M8.7 11.7 4 12s.55-3.03 2-4c1.3-.87 3.7-.24 4.62.08l-1.92 3.62ZM12.3 15.3 12 20s3.03-.55 4-2c.87-1.3.24-3.7-.08-4.62l-3.62 1.92Z"
          />
          <path
            fill="currentColor"
            stroke="none"
            d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09Z"
          />
        </svg>
      );
    case 'cube':
      return (
        <svg {...common}>
          <path fill="currentColor" stroke="none" d="M12 2.4 3.5 7.1 12 11.7l8.5-4.6L12 2.4Z" />
          <path fill="currentColor" stroke="none" opacity="0.82" d="M3 8.3v8.2c0 .65.35 1.24.92 1.55l7.33 3.95v-9.1L3 8.3Z" />
          <path fill="currentColor" stroke="none" opacity="0.62" d="M21 8.3l-8.25 4.6V22l7.33-3.95c.57-.31.92-.9.92-1.55V8.3Z" />
        </svg>
      );
    case 'terminal':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4Zm1.7 4.7 4.1 3.3-4.1 3.3 1.1 1.4L14 12 8.3 7.3 7.2 8.7Zm5.3 5.5h4.8V16h-4.8v-1.8Z"
          />
        </svg>
      );
    case 'message':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M12 3c5.25 0 9.5 3.76 9.5 8.4 0 4.64-4.25 8.4-9.5 8.4-1.35 0-2.64-.25-3.82-.7L3.3 21l1.55-4.18A7.75 7.75 0 0 1 2.5 11.4C2.5 6.76 6.75 3 12 3Z"
          />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1ZM12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z"
          />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      );
    case 'plus':
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      );
    case 'chevron':
      return (
        <svg {...common}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      );
    case 'copy':
      return (
        <svg {...common}>
          <rect x="8.5" y="8.5" width="12.5" height="12.5" rx="2.25" fill="currentColor" stroke="none" />
          <path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5" />
        </svg>
      );
    case 'save':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M5 3h11.17a2 2 0 0 1 1.42.59l2.82 2.82A2 2 0 0 1 21 7.83V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 2v4h8V5H7Zm0 8v6h10v-6H7Z"
          />
        </svg>
      );
    case 'external':
      return (
        <svg {...common}>
          <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        </svg>
      );
    case 'star':
    case 'star-filled':
      return (
        <svg {...common} fill={name === 'star-filled' ? 'currentColor' : 'none'}>
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      );
    case 'info':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm0 4.5a1.15 1.15 0 1 0 0 2.3A1.15 1.15 0 0 0 12 7Zm-1 4h2v6h-2v-6Z"
          />
        </svg>
      );
    case 'alert':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M10.27 4a2 2 0 0 1 3.46 0l8 14A2 2 0 0 1 20 21H4a2 2 0 0 1-1.73-3l8-14Zm.83 5h1.8v5.2h-1.8V9Zm.9 6.8a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z"
          />
        </svg>
      );
    case 'play':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M6.5 4.8c0-1.15 1.25-1.86 2.24-1.28l11.2 6.6c.97.57.97 1.99 0 2.56l-11.2 6.6c-.99.58-2.24-.13-2.24-1.28V4.8Z"
          />
        </svg>
      );
    case 'stop':
      return (
        <svg {...common}>
          <rect x="5.5" y="5.5" width="13" height="13" rx="2.75" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'sliders':
      return (
        <svg {...common}>
          <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4" />
        </svg>
      );
    case 'tune':
      return (
        <svg {...common}>
          <path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3" />
          <circle cx="12" cy="4" r="2" />
          <circle cx="10" cy="12" r="2" />
          <circle cx="14" cy="20" r="2" />
        </svg>
      );
    case 'network':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.5" />
          <path d="M2.5 12h19M12 2.5a15.3 15.3 0 0 1 4 9.5 15.3 15.3 0 0 1-4 9.5 15.3 15.3 0 0 1-4-9.5 15.3 15.3 0 0 1 4-9.5Z" />
        </svg>
      );
    case 'palette':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c3.31 0 6-2.69 6-6 0-4.96-4.49-9-10-9Zm1.5 3.3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm4 4a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm-9-3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm-2 5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z"
          />
        </svg>
      );
    case 'engine':
    case 'cpu':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M7.5 5h9A2.5 2.5 0 0 1 19 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 16.5v-9A2.5 2.5 0 0 1 7.5 5ZM9.5 9a.5.5 0 0 0-.5.5v5a.5.5 0 0 0 .5.5h5a.5.5 0 0 0 .5-.5v-5a.5.5 0 0 0-.5-.5h-5Z"
          />
          <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
        </svg>
      );
    case 'folder':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M3 6.75A2.25 2.25 0 0 1 5.25 4.5h3.88a2.25 2.25 0 0 1 1.76.84l1.12 1.41c.14.18.36.28.59.28h6.15A2.25 2.25 0 0 1 21 9.28v8.47A2.25 2.25 0 0 1 18.75 20H5.25A2.25 2.25 0 0 1 3 17.75V6.75Z"
          />
        </svg>
      );
    case 'folder-plus':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M3 6.75A2.25 2.25 0 0 1 5.25 4.5h3.88a2.25 2.25 0 0 1 1.76.84l1.12 1.41c.14.18.36.28.59.28h6.15A2.25 2.25 0 0 1 21 9.28v8.47A2.25 2.25 0 0 1 18.75 20H5.25A2.25 2.25 0 0 1 3 17.75V6.75Zm8.2 3.75h1.6v2.7h2.7v1.6h-2.7v2.7h-1.6v-2.7H8.5v-1.6h2.7v-2.7Z"
          />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
          <path d="M16 16h5v5" />
        </svg>
      );
    case 'transfer':
      return (
        <svg {...common}>
          <path d="m17 2 4 4-4 4" />
          <path d="M3 6h18" />
          <path d="m7 22-4-4 4-4" />
          <path d="M21 18H3" />
        </svg>
      );
    case 'wrench':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"
          />
        </svg>
      );
    case 'moon':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M12.3 2.5a.75.75 0 0 1 .48 1.14A6.5 6.5 0 0 0 20.36 11.2a.75.75 0 0 1 1.14.48A9.5 9.5 0 1 1 12.3 2.5Z"
          />
        </svg>
      );
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      );
    case 'sparkles':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="m12 2.2 2.15 6.5a1.8 1.8 0 0 0 1.15 1.15L21.8 12l-6.5 2.15a1.8 1.8 0 0 0-1.15 1.15L12 21.8l-2.15-6.5a1.8 1.8 0 0 0-1.15-1.15L2.2 12l6.5-2.15a1.8 1.8 0 0 0 1.15-1.15L12 2.2Z"
          />
        </svg>
      );
    case 'send':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M3.4 20.4 20.85 12.92a1 1 0 0 0 0-1.84L3.4 3.6a.993.993 0 0 0-1.39.91L2 9.12c0 .5.37.93.87.99L15.5 12 2.87 13.88c-.5.07-.87.5-.87 1l.01 4.61c0 .71.73 1.2 1.39.91Z"
          />
        </svg>
      );
    case 'trash':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            d="M9 3.5A1.5 1.5 0 0 1 10.5 2h3A1.5 1.5 0 0 1 15 3.5V5h4.25a.75.75 0 0 1 0 1.5H4.75a.75.75 0 0 1 0-1.5H9V3.5Z"
          />
          <path
            fill="currentColor"
            stroke="none"
            d="M6 8h12l-.85 11.4A2.25 2.25 0 0 1 14.9 21.5H9.1a2.25 2.25 0 0 1-2.25-2.1L6 8Z"
          />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7.5" />
          <path d="m20 20-3.8-3.8" />
        </svg>
      );
    case 'eye':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 5C5.5 5 2 12 2 12s3.5 7 10 7 10-7 10-7-3.5-7-10-7Zm0 10.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"
          />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'eye-off':
      return (
        <svg {...common}>
          <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
          <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
          <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
          <path d="m2 2 20 20" />
        </svg>
      );
    case 'activity':
      return (
        <svg {...common}>
          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path fill="currentColor" stroke="none" d="M12 2.2 4 5.2v6.6c0 5.5 3.6 9.3 8 10.7 4.4-1.4 8-5.2 8-10.7V5.2l-8-3Z" />
        </svg>
      );
    case 'thermometer':
      return (
        <svg {...common}>
          <path fill="currentColor" stroke="none" d="M14 4.5a2 2 0 1 0-4 0v9.7a4.25 4.25 0 1 0 4 0V4.5Z" />
        </svg>
      );
    case 'hard-drive':
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            opacity="0.65"
            d="M5.45 5.11 2.4 11.2h19.2l-3.05-6.09A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"
          />
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M2 12.7h20v5.3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5.3Zm4 2.6a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z"
          />
        </svg>
      );
    case 'zap':
      return (
        <svg {...common}>
          <path fill="currentColor" stroke="none" d="M13.5 2 3.5 13.5h7.2L9.5 22l11-11.5h-7.2L13.5 2Z" />
        </svg>
      );
    case 'gauge':
      return (
        <svg {...common}>
          <path d="m12 14 4-4" />
          <path d="M3.34 19a10 10 0 1 1 17.32 0" />
        </svg>
      );
    case 'panel-left':
      return (
        <svg {...common}>
          <rect width="18" height="18" x="3" y="3" rx="2.5" />
          <path fill="currentColor" stroke="none" d="M5.5 3h4v18h-4A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3Z" />
        </svg>
      );
    case 'download':
      return (
        <svg {...common}>
          <path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5" />
          <path d="M4 17.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path
            fill="currentColor"
            stroke="none"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.8V9h5.2L13 3.8ZM8 12.5h8v1.6H8v-1.6Zm0 3.8h6v1.6H8v-1.6Z"
          />
        </svg>
      );
  }
}
