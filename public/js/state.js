import { api } from './api.js';
import { esc, icon, openModal, toast, coverFallback } from './ui.js';

const THEMES = {
  nothing: { accent: '#d71921', accent2: '#ff4d55', rgb: '215,25,33' },
  crimson: { accent: '#ff2d55', accent2: '#ff7a9c', rgb: '255,45,85' },
  violet: { accent: '#a855f7', accent2: '#c084fc', rgb: '168,85,247' },
  emerald: { accent: '#10b981', accent2: '#34d399', rgb: '16,185,129' },
  amber: { accent: '#f59e0b', accent2: '#fbbf24', rgb: '245,158,11' },
  ocean: { accent: '#38bdf8', accent2: '#7dd3fc', rgb: '56,189,248' },
  mono: { accent: '#e4e4e7', accent2: '#ffffff', rgb: '228,228,231' },
  sunset: { accent: '#ff7a45', accent2: '#ffc371', rgb: '255,122,69' },
  neon: { accent: '#39ff88', accent2: '#b6ff3d', rgb: '57,255,136' },
  rose: { accent: '#ff5fa2', accent2: '#ffb3d1', rgb: '255,95,162' },
  ice: { accent: '#7dd3fc', accent2: '#e0f2fe', rgb: '125,211,252' },
  cocoa: { accent: '#c98b5e', accent2: '#f0c9a0', rgb: '201,139,94' },
  aurora: { accent: '#2dd4bf', accent2: '#60a5fa', rgb: '45,212,191' },
  cyber: { accent: '#ff2bd6', accent2: '#22d3ee', rgb: '255,43,214' },
  ultraviolet: { accent: '#8b5cf6', accent2: '#ec4899', rgb: '139,92,246' },
  konata: { accent: '#8fd8ff', accent2: '#ff9ecb', rgb: '143,216,255' },
  miyuki: { accent: '#ff9ec3', accent2: '#ff6688', rgb: '255,158,195' },
  tsukasa: { accent: '#b49cf0', accent2: '#f2dc6a', rgb: '180,156,240' },
  kagami: { accent: '#a78bfa', accent2: '#d8a077', rgb: '167,139,250' }
};

const ANIME_THEMES = ['konata', 'miyuki', 'tsukasa', 'kagami'];

const FONTS = {
  nothing: {
    font: '"Inter", "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif',
    display: '"Doto", "Inter", "Cascadia Mono", ui-monospace, monospace'
  },
  system: {
    font: '"Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif',
    display: '"Cascadia Mono", "Consolas", ui-monospace, monospace'
  },
  mono: {
    font: '"Cascadia Mono", "Consolas", ui-monospace, monospace',
    display: '"Cascadia Mono", "Consolas", ui-monospace, monospace'
  },
  grotesk: {
    font: 'Bahnschrift, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
    display: 'Bahnschrift, "Segoe UI Variable", system-ui, sans-serif'
  }
};

const DEFAULT_SETTINGS = {
  theme: 'nothing',
  font: 'nothing',
  backgroundUrl: '',
  blur: 0,
  panelOpacity: 0.72,
  playlistPosition: 'end',
  reducedMotion: false,
  bassBoost: false,
  volume: 0.8,
  ratePreset: 'normal',
  language: 'ru',
  coverBackground: false,
  proxyStreams: true,
  autoProxy: true,
  vkBridgeUrl: '',
  amoled: true,
  gradientFrom: '#d71921',
  gradientTo: '#1a1a1a',
  backgroundVideoUrl: '',
  funMode: false,
  eqPreset: 'flat',
  reverb: false,
  karaoke: false,
  bandcampUseProxy: false,
  bandcampProxyUrl: '',
  yandexUseProxy: false,
  yandexProxyUrl: '',
  autoplayRadio: false,
  mono: false,
  reverbAmount: 0.24,
  density: 'comfortable',
  fontScale: 1,
  accentColor: '',
  karaokeFontSize: 22,
  seekStep: 5,
  volumeStep: 0.05,
  crossfade: 0,
  visualizer: true,
  migratedNothing: false
};

export const state = {
  user: null,
  settings: { ...DEFAULT_SETTINGS, ...safeParse(localStorage.getItem('nothing.settings')) },
  library: { likes: [], playlists: [], uploads: [], history: [], stats: {} },
  liked: new Set(),
  providers: {},
  modes: {},
  config: null,
  home: null,
  coverUrl: '',
  ready: false
};

export const bus = new EventTarget();

export function emit(name, detail) {
  bus.dispatchEvent(new CustomEvent(name, { detail }));
}

export function on(name, handler) {
  const wrapped = (event) => handler(event.detail);
  bus.addEventListener(name, wrapped);
  return () => bus.removeEventListener(name, wrapped);
}

function safeParse(value) {
  try {
    return JSON.parse(value) || {};
  } catch {
    return {};
  }
}

function readableInk(hex) {
  const match = /^#?([\da-f]{6})$/i.exec(String(hex || '').trim());
  if (!match) return '#1b0a10';
  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(match[1].slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  return luminance > 0.17 ? '#1b0a10' : '#ffffff';
}

function hexToRgb(value) {
  const match = /^#?([\da-f]{6})$/i.exec(String(value || '').trim());
  if (!match) return '255,45,85';
  return [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16)).join(',');
}

function lighten(hex, amount = 0.3) {
  const match = /^#?([\da-f]{6})$/i.exec(String(hex || '').trim());
  if (!match) return hex;
  const channels = [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16));
  return `#${channels
    .map((channel) => Math.round(channel + (255 - channel) * amount).toString(16).padStart(2, '0'))
    .join('')}`;
}

function hexToRgba(value, alpha = 0.5) {
  const match = /^#?([\da-f]{6})$/i.exec(String(value || '').trim());
  if (!match) return `rgba(255,45,85,${alpha})`;
  const hex = match[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function themeList() {
  return THEMES;
}

export function fontList() {
  return FONTS;
}

export function applySettings(settings = state.settings) {
  state.settings = { ...DEFAULT_SETTINGS, ...settings };
  // One-time move from the old default theme to the Nothing OS skin.
  if (!state.settings.migratedNothing) {
    state.settings.migratedNothing = true;
    if (!state.settings.theme || state.settings.theme === 'konata') {
      state.settings.theme = 'nothing';
      state.settings.font = 'nothing';
      state.settings.amoled = true;
      state.settings.coverBackground = false;
      state.settings.blur = 0;
    }
  }
  const root = document.documentElement;
  const theme = THEMES[state.settings.theme] || THEMES.konata;
  const custom = /^#?[\da-f]{6}$/i.test(String(state.settings.accentColor || '').trim())
    ? String(state.settings.accentColor).trim().replace(/^#?/, '#')
    : '';
  const accent = custom || theme.accent;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-2', custom ? lighten(custom, 0.28) : theme.accent2);
  root.style.setProperty('--accent-rgb', custom ? hexToRgb(accent) : theme.rgb);
  root.style.setProperty('--accent-ink', readableInk(accent));
  root.style.setProperty('--font-scale', String(Math.min(1.25, Math.max(0.85, Number(state.settings.fontScale) || 1))));
  root.style.setProperty('--karaoke-font', `${Math.min(40, Math.max(16, Number(state.settings.karaokeFontSize) || 22))}px`);
  document.body.classList.toggle('compact', state.settings.density === 'compact');
  const font = FONTS[state.settings.font] || FONTS.system;
  root.style.setProperty('--font', font.font);
  root.style.setProperty('--display', font.display);
  root.style.setProperty('--blur', `${Number(state.settings.blur) || 0}px`);
  root.style.setProperty('--panel-alpha', String(Math.min(0.95, Math.max(0.2, Number(state.settings.panelOpacity) || 0.56))));
  root.style.setProperty('--gradient-from', hexToRgba(state.settings.gradientFrom, 0.5));
  root.style.setProperty('--gradient-to', hexToRgba(state.settings.gradientTo, 0.5));
  document.body.classList.toggle('reduced-motion', Boolean(state.settings.reducedMotion));
  document.body.classList.toggle('amoled', Boolean(state.settings.amoled));
  document.body.classList.toggle('disco-mode', Boolean(state.settings.funMode));
  document.body.classList.toggle('anime-theme', ANIME_THEMES.includes(state.settings.theme));
  document.body.classList.toggle('theme-nothing', state.settings.theme === 'nothing');
  for (const id of ANIME_THEMES) {
    document.body.classList.toggle(`theme-${id}`, state.settings.theme === id);
  }
  localStorage.setItem('nothing.settings', JSON.stringify(state.settings));
  api.useProxy = state.settings.proxyStreams !== false;
  updateBackdrop();
}

export function updateBackdrop() {
  const layer = document.getElementById('backdropImage');
  const video = document.getElementById('backdropVideo');
  const backdrop = document.querySelector('.backdrop');
  if (!layer) return;
  const cover = state.coverUrl;
  const custom = sanitizeUrl(state.settings.backgroundUrl, true);
  const customVideo = sanitizeUrl(state.settings.backgroundVideoUrl, true);
  if (cover && state.settings.coverBackground !== false) {
    layer.style.backgroundImage = `linear-gradient(180deg, rgba(7,7,10,.52), rgba(7,7,10,.78)), url("${cover.replace(/"/g, '%22')}")`;
    backdrop.classList.add('has-art');
    backdrop.classList.toggle('has-custom', Boolean(custom));
  } else if (custom) {
    layer.style.backgroundImage = `linear-gradient(180deg, rgba(7,7,10,.5), rgba(7,7,10,.8)), url("${custom.replace(/"/g, '%22')}")`;
    backdrop.classList.remove('has-art');
    backdrop.classList.add('has-custom');
  } else {
    layer.style.backgroundImage = '';
    backdrop.classList.remove('has-art');
    backdrop.classList.remove('has-custom');
  }
  backdrop.classList.toggle('has-gradient', Boolean(state.settings.gradientFrom || state.settings.gradientTo));
  if (video) {
    const source = customVideo || '';
    if (video.getAttribute('src') !== source) {
      if (source) {
        video.src = source;
        video.load();
        video.play().catch(() => {});
      } else {
        video.removeAttribute('src');
        video.load();
      }
    }
    backdrop.classList.toggle('has-video', Boolean(source) && !state.settings.reducedMotion);
  }
}

function sanitizeUrl(value, allowLocal = false) {
  const url = String(value || '').trim();
  if (/^https?:\/\//i.test(url)) return url;
  if (/^data:image\//i.test(url)) return url;
  if (allowLocal && /^\/appearance\/[a-zA-Z0-9._-]+$/.test(url)) return url;
  return '';
}

export function isLiked(track) {
  return Boolean(track && state.liked.has(track.id));
}

export async function refreshLibrary(silent = false) {
  try {
    const lib = await api.library();
    applyLibrary(lib);
    return lib;
  } catch (err) {
    if (!silent) toast(err.message || 'Не удалось загрузить библиотеку', 'error');
    return null;
  }
}

export function applyLibrary(lib) {
  state.library = {
    likes: lib.likes || [],
    playlists: lib.playlists || [],
    uploads: lib.uploads || [],
    history: lib.history || [],
    stats: lib.stats || {}
  };
  state.liked = new Set(state.library.likes.map((t) => t.id));
  emit('library', state.library);
  emit('likes');
}

export function findPlaylist(id) {
  return state.library.playlists.find((p) => p.id === id) || null;
}

export async function toggleLike(track) {
  if (!track || !track.id) return false;
  try {
    const result = await api.toggleLike(track);
    if (result.liked) state.liked.add(track.id);
    else state.liked.delete(track.id);
    syncLikeIcons(track.id);
    emit('likes', { track, liked: result.liked });
    if (!result.liked) {
      state.library.likes = state.library.likes.filter((t) => t.id !== track.id);
    } else if (!state.library.likes.some((t) => t.id === track.id)) {
      state.library.likes = [track, ...state.library.likes];
    }
    return result.liked;
  } catch (err) {
    toast(err.message || 'Не удалось изменить лайк', 'error');
    return isLiked(track);
  }
}

export function syncLikeIcons(trackId) {
  const liked = state.liked.has(trackId);
  document.querySelectorAll(`[data-like="${cssEscape(trackId)}"]`).forEach((el) => {
    el.classList.toggle('is-liked', liked);
    el.classList.toggle('liked', liked);
    el.classList.toggle('is-active', liked);
    el.setAttribute('aria-pressed', liked ? 'true' : 'false');
    const label = el.getAttribute('data-like-label');
    if (label) el.title = liked ? 'Убрать из любимых' : 'В любимые';
  });
}

function cssEscape(value) {
  if (window.CSS && CSS.escape) return CSS.escape(value);
  return String(value).replace(/["\\]/g, '\\$&');
}

export async function loadProviders(force = false) {
  if (state.providers && Object.keys(state.providers).length && !force) return state.providers;
  try {
    const data = await api.providers();
    state.providers = data.providers || {};
    state.modes = data.modes || {};
    emit('providers', state.providers);
    return state.providers;
  } catch {
    return state.providers;
  }
}

export function sourceShort(track) {
  const provider = state.providers[track.source];
  if (provider && provider.short) return provider.short;
  const map = { deezer: 'DZ', itunes: 'AM', youtube: 'YT', yandex: 'Я', vk: 'VK', bandcamp: 'BC', soundcloud: 'SC', spotify: 'SP', local: 'ФАЙЛ', shared: 'NTH' };
  return map[track.source] || '•';
}

export function sourceName(track) {
  const provider = state.providers[track.source];
  if (provider && provider.name) return provider.name;
  const map = {
    deezer: 'Deezer',
    itunes: 'Apple Music',
    youtube: 'YouTube Music',
    yandex: 'Яндекс Музыка',
    vk: 'VK Музыка',
    bandcamp: 'Bandcamp',
    soundcloud: 'SoundCloud',
    spotify: 'Spotify',
    local: 'Загрузки',
    shared: 'Площадка Nothing'
  };
  return map[track.source] || track.sourceName || 'Nothing';
}

export async function openAddToPlaylist(track) {
  if (!track) return;
  const playlists = state.library.playlists;
  const listHtml = playlists.length
    ? playlists
        .map(
          (p) => `<button class="picker-item" data-playlist="${esc(p.id)}">
            <span class="picker-item__art">${
              p.cover ? `<img src="${esc(api.cover({ cover: p.cover }, 250))}" alt="">` : icon('music')
            }</span>
            <span><span class="picker-item__name">${esc(p.name)}</span><span class="picker-item__sub">${p.tracks.length} треков</span></span>
          </button>`
        )
        .join('')
    : '<p class="note" style="padding:10px 4px">Пока нет плейлистов — создайте первый.</p>';

  const { el, close } = openModal({
    title: 'Добавить в плейлист',
    sub: esc(`${track.artist} — ${track.title}`),
    body: `<div class="picker-list">${listHtml}</div>
      <div class="modal__actions" style="justify-content:space-between">
        <button class="btn btn--sm" data-new>${icon('plus')} Новый плейлист</button>
        <button class="btn btn--ghost btn--sm" data-close>Закрыть</button>
      </div>`,
    onMount(root) {
      root.querySelectorAll('[data-playlist]').forEach((button) => {
        button.onclick = async () => {
          try {
            await api.addTrackToPlaylist(button.dataset.playlist, track);
            await refreshLibrary(true);
            toast('Добавлено в плейлист', 'success');
            close();
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      });
      const newButton = root.querySelector('[data-new]');
      if (newButton) {
        newButton.onclick = async () => {
          const name = prompt('Название плейлиста');
          if (!name || !name.trim()) return;
          try {
            const created = await api.createPlaylist(name.trim());
            await api.addTrackToPlaylist(created.playlist.id, track);
            await refreshLibrary(true);
            toast('Плейлист создан', 'success');
            close();
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      }
    }
  });
  void el;
  void coverFallback;
}
