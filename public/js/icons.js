const ICONS = {
  home: '<path d="M3 10.6 12 3l9 7.6"/><path d="M5.6 9.4V21h12.8V9.4"/><path d="M9.6 21v-6.2h4.8V21"/>',
  chat: '<path d="M20.5 11.6a8.5 8.5 0 0 1-12.2 7.7L3 20.5l1.3-4.8A8.5 8.5 0 1 1 20.5 11.6Z"/><path d="M8.5 11.5h7M8.5 14.5h4.5"/>',
  wave: '<path d="M2 12c2 0 2-6 4-6s2 12 4 12 2-12 4-12 2 6 4 6 2-3 4-3" />',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  library: '<path d="M4 4v16"/><path d="M9 4v16"/><rect x="13.5" y="4" width="6.5" height="16" rx="1.7"/>',
  heart: '<path d="M12 20.4S4.2 15.6 4.2 10.3A4.4 4.4 0 0 1 12 7.5a4.4 4.4 0 0 1 7.8 2.8c0 5.3-7.8 10.1-7.8 10.1Z"/>',
  play: '<path d="M8 5.3v13.4L19.2 12 8 5.3Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.8" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.4" y="5" width="3.8" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  prev: '<path d="M18.6 5.4v13.2L9.2 12l9.4-6.6Z" fill="currentColor" stroke="none"/><rect x="5" y="5.2" width="2.6" height="13.6" rx="1.2" fill="currentColor" stroke="none"/>',
  next: '<path d="M5.4 5.4v13.2L14.8 12 5.4 5.4Z" fill="currentColor" stroke="none"/><rect x="16.4" y="5.2" width="2.6" height="13.6" rx="1.2" fill="currentColor" stroke="none"/>',
  shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/><path d="m18 2 4 4-4 4"/><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/><path d="m18 14 4 4-4 4"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  repeatOne: '<path d="m17 2 4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/><path d="M11 10.5h1.2V15"/>',
  volume: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="M15 8.6a4.8 4.8 0 0 1 0 6.8"/><path d="M18 5.8a8.7 8.7 0 0 1 0 12.4"/>',
  volumeLow: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="M15 8.6a4.8 4.8 0 0 1 0 6.8"/>',
  mute: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  queue: '<path d="M4 6h11M4 12h11M4 18h7"/><path d="M17 13.5v6M14 16.5h6"/>',
  expand: '<path d="M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5"/>',
  collapse: '<path d="M9 4v5H4M15 20v-5h5M15 4v5h5M9 20v-5H4"/>',
  settings: '<path d="M4 6h9M17 6h3M4 12h3M10 12h10M4 18h7M15 18h5"/><circle cx="15" cy="6" r="2"/><circle cx="7.5" cy="12" r="2"/><circle cx="13" cy="18" r="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21c.6-3.9 3.7-6 7.5-6s6.9 2.1 7.5 6"/>',
  camera: '<path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  upload: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 15.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3.5"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M10 11v6M14 11v6"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  chevronLeft: '<path d="m15 5-7 7 7 7"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  chevronDown: '<path d="m5 9 7 7 7-7"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-.7 4.4"/><path d="M20 5v6h-6"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.8-2.8a4.5 4.5 0 0 0-6.4-6.4L11.4 6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0L4.8 12.8a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4"/><path d="M6 12h10"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.6"/><circle cx="16.5" cy="16" r="2.6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  edit: '<path d="M4 20h4l10.5-10.5a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2 0-1.5-1.4-1.6-1.4-2.8 0-.9.7-1.6 1.7-1.6H16a5 5 0 0 0 5-5c0-3.6-4-6.6-9-6.6Z"/><circle cx="7.5" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="10" cy="6.8" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="6.8" r="1.2" fill="currentColor" stroke="none"/>',
  shield: '<path d="M12 3 5 5.7v5.5c0 4.4 3 8 7 9.8 4-1.8 7-5.4 7-9.8V5.7L12 3Z"/><path d="m9 12 2 2 4-4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
  drive: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  sparkles: '<path d="m12 3 1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',
  arrowRight: '<path d="M4 12h16"/><path d="m14 6 6 6-6 6"/>',
  arrowLeft: '<path d="M20 12H4"/><path d="m10 6-6 6 6 6"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  database: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5V18c0 1.7 3.6 3 8 3s8-1.3 8-3V5.5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l2 2M14.5 8.5l2 2"/>',
  wifi: '<path d="M4 9a13 13 0 0 1 16 0"/><path d="M7 12.5a8.5 8.5 0 0 1 10 0"/><path d="M10 16a4 4 0 0 1 4 0"/><circle cx="12" cy="19" r="1" fill="currentColor" stroke="none"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  download: '<path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/>',
  puzzle: '<path d="M19.4 13a1 1 0 0 0 0-2h-1.1a3.3 3.3 0 0 1 0-2.5l.5-1a1 1 0 0 0-.5-1.3l-1.8-.8a1 1 0 0 0-1.3.5l-.5 1a3.3 3.3 0 0 1-5.4 0l-.5-1a1 1 0 0 0-1.3-.5l-1.8.8a1 1 0 0 0-.5 1.3l.5 1A3.3 3.3 0 0 1 5.7 11H4.6a1 1 0 0 0 0 2h1.1a3.3 3.3 0 0 1 0 2.5l-.5 1a1 1 0 0 0 .5 1.3l1.8.8a1 1 0 0 0 1.3-.5l.5-1a3.3 3.3 0 0 1 5.4 0l.5 1a1 1 0 0 0 1.3.5l1.8-.8a1 1 0 0 0 .5-1.3l-.5-1a3.3 3.3 0 0 1 0-2.5h1.1Z" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  eye: '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  google: '',
  bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  verified: '<path d="M12 2.6 14.5 5l3.4-.3.9 3.3 2.9 1.8-1.5 3.2 1.5 3.2-2.9 1.8-.9 3.3-3.4-.3L12 23.4 9.5 21l-3.4.3-.9-3.3-2.9-1.8 1.5-3.2-1.5-3.2 2.9-1.8.9-3.3L9.5 5 12 2.6Z"/><path d="m8.6 12 2.3 2.3 4.6-4.8"/>',
  shieldCheck: '<path d="M12 3 5 6v5c0 4.6 3 8.2 7 10 4-1.8 7-5.4 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
  equalizer: '<path d="M6 5v14M12 5v14M18 5v14"/><rect x="4" y="10" width="4" height="3" rx="1"/><rect x="10" y="6" width="4" height="3" rx="1"/><rect x="16" y="13" width="4" height="3" rx="1"/>',
  karaoke: '<rect x="8" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 11 0"/><path d="M11 17.5V21M8 21h6"/><path d="M17 6h4M17 10h4M17 14h3"/>',
  stats: '<path d="M4 20h16"/><rect x="5" y="11" width="3" height="9" rx="1"/><rect x="10.5" y="6" width="3" height="14" rx="1"/><rect x="16" y="14" width="3" height="6" rx="1"/>',
  export: '<path d="M12 15V3"/><path d="m8 7 4-4 4 4"/><path d="M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  save: '<path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v6h8V3"/><path d="M8 21v-6h8v6"/>',
  pin: '<path d="M9.5 3.5h5l-1 6 3 3.5h-9l3-3.5-1-6Z"/><path d="M12 13v7.5"/>',
  bell: '<path d="M18 16H6l1.6-2.4V9a4.4 4.4 0 0 1 8.8 0v4.6L18 16Z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  reply: '<path d="M9 7 4 12l5 5"/><path d="M4 12h9a6 6 0 0 1 6 6v1"/>',
  smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9.2 9.6h.01M14.8 9.6h.01"/>',
  arrowUp: '<path d="M12 20V5"/><path d="m6 11 6-6 6 6"/>',
  arrowDown: '<path d="M12 4v15"/><path d="m6 13 6 6 6-6"/>',
  pip: '<rect x="3" y="4.5" width="18" height="15" rx="2.4"/><rect x="12.2" y="11.6" width="6.2" height="5.4" rx="1.3"/>',
  crossfade: '<path d="M3 7.5h3.4l5.2 9h3.6"/><path d="M3 16.5h3.4l5.2-9h3.6"/><path d="m17.4 4.5 2.8 3-2.8 3"/><path d="m17.4 13.5 2.8 3-2.8 3"/>',
  cursor: '<path d="M5 3.2 19 10.6l-6.2 1.6L10.4 19 5 3.2Z"/>',
  quote: '<path d="M9.4 7.2H6.6A2.4 2.4 0 0 0 4.2 9.6v2.2a2.4 2.4 0 0 0 2.4 2.4h1.6v1.4a2.4 2.4 0 0 1-2.4 2.4"/><path d="M19.4 7.2h-2.8a2.4 2.4 0 0 0-2.4 2.4v2.2a2.4 2.4 0 0 0 2.4 2.4h1.6v1.4a2.4 2.4 0 0 1-2.4 2.4"/>',
  dots: '<circle cx="5" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="5" cy="19" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
  comment: '<path d="M20.5 11.6a8.5 8.5 0 0 1-12.2 7.7L3 20.5l1.3-4.8A8.5 8.5 0 1 1 20.5 11.6Z"/>',
  import: '<path d="M12 3v12"/><path d="m8 11 4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'
};

const GOOGLE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.23c0-.68-.06-1.33-.17-1.96H12v3.7h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.26Z"/><path fill="#34A853" d="M12 22c2.7 0 4.96-.89 6.62-2.42l-3.24-2.5c-.9.6-2.04.95-3.38.95-2.6 0-4.8-1.75-5.58-4.1H3.06v2.57A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.42 13.93a6 6 0 0 1 0-3.86V7.5H3.06a10 10 0 0 0 0 9l3.36-2.57Z"/><path fill="#EA4335" d="M12 5.96c1.47 0 2.78.5 3.82 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.5l3.36 2.57C7.2 7.7 9.4 5.96 12 5.96Z"/></svg>`;

const GITHUB_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56 0-.28-.01-1.02-.02-2.01-3.2.69-3.88-1.54-3.88-1.54-.52-1.34-1.28-1.7-1.28-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.81 1.18 1.84 1.18 3.1 0 4.43-2.69 5.4-5.25 5.69.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.8.56A10.51 10.51 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5Z"/></svg>`;

export function icon(name, className = '') {
  const body = ICONS[name] || ICONS.music;
  return `<svg class="${className}" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function googleIcon() {
  return GOOGLE_SVG;
}

export function githubIcon() {
  return GITHUB_SVG;
}

export function yandexIcon() {
  return '<img class="oauth-icon-img" src="/assets/yandex-id.webp" alt="" aria-hidden="true">';
}

export { GOOGLE_SVG, GITHUB_SVG };
