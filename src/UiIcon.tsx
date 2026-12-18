export type UiIconName = 'sliders' | 'network' | 'palette' | 'engine' | 'folder' | 'folder-plus' | 'refresh' | 'transfer' | 'wrench' | 'terminal' | 'tune' | 'file' | 'moon' | 'sun' | 'star' | 'star-filled' | 'info' | 'play' | 'close' | 'copy' | 'save' | 'external' | 'chevron' | 'plus';

export default function UiIcon({ name, size = 17 }: { name: UiIconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, focusable: false };
  if (name === 'close') return <svg {...common}><path d="m6 6 12 12M18 6 6 18" /></svg>;
  if (name === 'plus') return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
  if (name === 'chevron') return <svg {...common}><path d="m6 9 6 6 6-6" /></svg>;
  if (name === 'copy') return <svg {...common}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M15 8V4H4v11h4" /></svg>;
  if (name === 'save') return <svg {...common}><path d="M4 3.5h13l3 3v14H4V3.5Z" /><path d="M8 3.5v6h8v-6M8 20.5v-7h8v7" /></svg>;
  if (name === 'external') return <svg {...common}><path d="M14 4h6v6M20 4l-9 9M10 4H4v16h16v-6" /></svg>;
  if (name === 'star' || name === 'star-filled') return <svg {...common} fill={name === 'star-filled' ? 'currentColor' : 'none'}><path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.2-5.7-3-5.7 3 1.1-6.2-4.5-4.4 6.3-.9L12 3Z" /></svg>;
  if (name === 'info') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5h.01" /></svg>;
  if (name === 'play') return <svg {...common}><path d="m7 4 13 8-13 8V4Z" /></svg>;
  if (name === 'sliders') return <svg {...common}><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="9" cy="6" r="2" /><circle cx="15" cy="12" r="2" /><circle cx="10" cy="18" r="2" /></svg>;
  if (name === 'network') return <svg {...common}><circle cx="12" cy="5" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="m10.5 7-3 8.5M13.5 7l3 8.5M8.5 18h7" /></svg>;
  if (name === 'palette') return <svg {...common}><path d="M12 3a9 9 0 0 0 0 18h1.2a1.8 1.8 0 0 0 1.2-3.1 1.8 1.8 0 0 1 1.2-3.1H18a3 3 0 0 0 3-3C21 6.9 17 3 12 3Z" /><circle cx="7.5" cy="10" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="14" cy="7" r="1" /></svg>;
  if (name === 'engine') return <svg {...common}><path d="M8 7V4h8v3M6 7h12l2 3v7H4v-7l2-3Z" /><path d="M8 17h8M8 12h.01M12 12h.01M16 12h.01" /></svg>;
  if (name === 'folder') return <svg {...common}><path d="M3.5 7.5h6l1.8 2h9.2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z" /><path d="M3.5 7.5v-1a2 2 0 0 1 2-2h3l2 2h6" /></svg>;
  if (name === 'folder-plus') return <svg {...common}><path d="M3.5 8h6l1.8 2h9.2v8.2a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V8Z" /><path d="M3.5 8v-1.5a2 2 0 0 1 2-2h3l2 2h5" /><path d="M15 13v5M12.5 15.5h5" /></svg>;
  if (name === 'refresh') return <svg {...common}><path d="M20 11a8 8 0 0 0-14.8-3L3 10" /><path d="M3 5v5h5M4 13a8 8 0 0 0 14.8 3L21 14" /><path d="M21 19v-5h-5" /></svg>;
  if (name === 'transfer') return <svg {...common}><path d="M5 7h13M15 4l3 3-3 3M19 17H6M9 14l-3 3 3 3" /></svg>;
  if (name === 'wrench') return <svg {...common}><path d="M14.5 6.5a4 4 0 0 0-5.2 5.2L4.5 16.5a2.1 2.1 0 1 0 3 3l4.8-4.8a4 4 0 0 0 5.2-5.2l-2.4 2.4-2.5-.5-.5-2.5 2.4-2.4Z" /></svg>;
  if (name === 'terminal') return <svg {...common}><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="m7 9 2.5 2L7 13m5 0h4" /></svg>;
  if (name === 'tune') return <svg {...common}><path d="M4 6h7M16 6h4M4 12h3M12 12h8M4 18h9M18 18h2" /><circle cx="14" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="16" cy="18" r="2" /></svg>;
  if (name === 'moon') return <svg {...common}><path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" /></svg>;
  if (name === 'sun') return <svg {...common}><circle cx="12" cy="12" r="3.5" /><path d="M12 2.5v2M12 19.5v2M4.8 4.8l1.4 1.4M17.8 17.8l1.4 1.4M2.5 12h2M19.5 12h2M4.8 19.2l1.4-1.4M17.8 6.2l1.4-1.4" /></svg>;
  return <svg {...common}><path d="M6 3.5h9l3 3v14H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" /><path d="M14 3.5v4h4M8 12h8M8 16h6" /></svg>;
}
