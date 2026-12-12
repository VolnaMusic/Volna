import { api } from './api.js';
import { icon, toast, avatarMarkup, openModal, verifiedMarkup } from './ui.js';
import {
  applySettings,
  loadProviders,
  on,
  refreshLibrary,
  state,
  themeList,
  openAddToPlaylist
} from './state.js';
import { player } from './player.js';
import { closeNowPlaying, closeOverlays, initPlayerUI, openNowPlaying, setCompactMode, toggleQueue } from './player-ui.js';
import { renderHome, renderWave } from './views-home.js';
import { renderSmart } from './views-smart.js';
import { renderRecent, renderTop } from './views-discover.js';
import { renderSearch } from './views-search.js';
import { renderLibrary, renderPlaylist, renderLiked, renderUploads, createPlaylistModal } from './views-library.js';
import { renderSettings } from './views-settings.js';
import { renderStats } from './views-stats.js';
import { renderProfile } from './views-profile.js';
import { renderModeration } from './views-moderation.js';
import { renderChat } from './views-chat.js';
import { renderFeed } from './views-feed.js';
import { renderAuth } from './views-auth.js';
import { openFilePicker, uploadFiles } from './upload.js';
import { initCommandPalette, openCommandPalette, toggleCommandPalette } from './command-palette.js';
import { openShortcutHelp } from './shortcuts.js';
import { initNotifications } from './notifications.js';
import { initMods } from './mods.js';

let initialized = false;
let routeToken = 0;
let authVisible = false;
let unauthorizedHandled = false;
let unreadTimer = 0;
let lastChatUnread = null;
let announcementDismissed = '';

/* ----------------------------- Titlebar ----------------------------- */

function initTitlebar() {
  document.body.classList.toggle('is-electron', Boolean(window.desktop && window.desktop.isElectron));
  if (!window.desktop) return;
  document.querySelectorAll('[data-win]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.win;
      if (action === 'min') window.desktop.minimize();
      if (action === 'max') window.desktop.toggleMaximize();
      if (action === 'close') window.desktop.close();
    });
  });
}

/* ----------------------------- Announcement ----------------------------- */

function renderAnnouncement() {
  const host = document.getElementById('announcement');
  if (!host) return;
  const text = String((state.config && state.config.announcement) || '');
  if (!text || announcementDismissed === text) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  host.hidden = false;
  host.innerHTML = `<span class="announcement__mark">${icon('info')}</span>
    <span class="announcement__text">${escapeHtml(text)}</span>
    <button class="announcement__close" title="Скрыть" aria-label="Скрыть объявление">×</button>`;
  host.querySelector('.announcement__close').addEventListener('click', () => {
    announcementDismissed = text;
    host.hidden = true;
  });
}

/* ----------------------------- Boot ----------------------------- */

async function bootstrap() {
  applySettings(state.settings);
  initTitlebar();
  const page = document.getElementById('page');
  page.innerHTML = `<div style="height:70vh;display:grid;place-items:center"><div class="row" style="gap:10px;color:var(--dim)"><span class="spinner"></span> Запускаю Nothing…</div></div>`;

  try {
    state.config = await api.config();
  } catch {
    page.innerHTML = `<div class="empty" style="margin-top:60px">${icon('wifi')}<h3>Локальный сервер не отвечает</h3><p>Перезапустите приложение.</p><button class="btn" data-reload-app>Перезапустить</button></div>`;
    return;
  }

  if (api.token) {
    try {
      const me = await api.me();
      await enterApp(me);
      return;
    } catch (err) {
      if (err.status === 401) api.setToken('');
      else {
        console.error('[nothing] не удалось открыть приложение:', err);
        toast(err.message || 'Не удалось загрузить профиль', 'error');
      }
    }
  }
  showAuth();
}

function showAuth() {
  if (authVisible) return;
  authVisible = true;
  closeOverlays();
  const host = document.getElementById('auth');
  renderAuth(host, {
    config: state.config,
    onSuccess: async () => {
      authVisible = false;
      host.hidden = true;
      host.innerHTML = '';
      try {
        const me = await api.me();
        await enterApp(me);
      } catch (err) {
        toast(err.message || 'Не удалось войти', 'error');
        api.setToken('');
        showAuth();
      }
    }
  });
}

async function enterApp(me) {
  authVisible = false;
  const authHost = document.getElementById('auth');
  authHost.hidden = true;
  authHost.innerHTML = '';
  state.user = me.user;
  state.library.stats = me.stats || {};
  const merged = { ...state.settings, ...(me.settings || {}) };
  applySettings(merged);
  player.setBassBoost(Boolean(merged.bassBoost));
  if (merged.ratePreset && merged.ratePreset !== player.preset) player.setPreset(merged.ratePreset);
  renderAnnouncement();

  if (!initialized) {
    initialized = true;
    initPlayerUI();
    player.restoreSession();
    initCommandPalette();
    renderSidebar();
    initGlobalEvents();
    if (window.desktop && typeof window.desktop.isCompact === 'function') {
      window.desktop.isCompact().then((value) => setCompactMode(Boolean(value))).catch(() => {});
    }
    if (window.desktop && typeof window.desktop.onCompact === 'function') {
      window.desktop.onCompact((value) => setCompactMode(Boolean(value)));
    }
    window.addEventListener('hashchange', () => renderRoute());
    on('library', () => {
      renderSidebar();
      updateNav();
    });
    on('likes', () => updateNav());
    window.addEventListener('nothing:profile', () => renderSidebar());
    window.addEventListener('nothing:announcement', () => renderAnnouncement());
    window.addEventListener('nothing:chat-unread', (event) => applyChatUnread(event.detail || {}));
    startChatUnreadPolling();
  } else {
    renderSidebar();
    startChatUnreadPolling();
  }

  await refreshLibrary(true);
  await loadProviders();
  renderSidebar();
  initNotifications();
  await renderRoute();
  if (!location.hash) history.replaceState(null, '', '#/home');
}

/* ----------------------------- Sidebar ----------------------------- */

function renderSidebar() {
  const host = document.getElementById('sidebar');
  if (!host) return;
  const playlists = state.library.playlists;
  const user = state.user || {};
  const ownerNav = user.role === 'owner'
    ? `<a class="nav-item" href="#/moderation" data-nav="moderation">${icon('shieldCheck')}<span>Панель владельца</span><span class="nav-spark">PRO</span></a>`
    : '';
  host.innerHTML = `
    <div class="sidebar__top">
      <a class="sidebar__brand" href="#/home" style="text-decoration:none">
        <img class="brand-mark" src="/img/nothing-mark.svg" alt="" width="26" height="26">
        <span>nothing<span class="brand-dot">.</span></span>
      </a>
      <button class="sidebar__bell" data-notifications title="Уведомления" aria-label="Уведомления" aria-expanded="false">
        ${icon('bell')}<span class="notif-dot" data-notif-dot hidden></span>
      </button>
    </div>
    <button class="sidebar__search" data-command-open title="Поиск и команды (Ctrl+K)">
      ${icon('search')}<span>Поиск и команды</span><kbd>Ctrl K</kbd>
    </button>
    <nav class="nav">
      <a class="nav-item" href="#/home" data-nav="home">${icon('home')}<span>Главная</span></a>
      <a class="nav-item" href="#/profile" data-nav="profile">${icon('user')}<span>Профиль</span></a>
      <a class="nav-item" href="#/wave" data-nav="wave">${icon('wave')}<span>Моя волна</span><span class="nav-spark">${icon('sparkles')}</span></a>
      <a class="nav-item" href="#/smart" data-nav="smart">${icon('sparkles')}<span>Умные подборки</span></a>
      <a class="nav-item" href="#/search" data-nav="search">${icon('search')}<span>Поиск</span></a>
      <a class="nav-item" href="#/feed" data-nav="feed">${icon('globe')}<span>Площадка</span></a>
      <a class="nav-item" href="#/chat" data-nav="chat">${icon('chat')}<span>Сообщения</span><span class="nav-badge" data-chat-badge hidden>0</span></a>
      <a class="nav-item" href="#/library" data-nav="library">${icon('library')}<span>Библиотека</span></a>
      ${ownerNav}
      <a class="nav-item" href="#/settings" data-nav="settings">${icon('settings')}<span>Настройки</span></a>
    </nav>
    <div class="sidebar__scroll">
      <div class="sidebar__label"><span>Моя музыка</span><button data-new-playlist title="Новый плейлист">${icon('plus')}</button></div>
      <a class="side-link" href="#/liked" data-nav="liked">${icon('heart')}<span class="truncate">Любимые треки</span></a>
      <a class="side-link" href="#/recent" data-nav="recent">${icon('clock')}<span class="truncate">Недавно прослушанное</span></a>
      <a class="side-link" href="#/top" data-nav="top">${icon('stats')}<span class="truncate">Топ прослушиваний</span></a>
      <a class="side-link" href="#/stats" data-nav="stats">${icon('dots')}<span class="truncate">Итоги и статистика</span></a>
      <a class="side-link" href="#/uploads" data-nav="uploads">${icon('upload')}<span class="truncate">Загрузки</span></a>
      ${playlists
        .map(
          (playlist) => `<a class="side-link" href="#/playlist/${escAttr(playlist.id)}" data-nav="playlist-${escAttr(playlist.id)}">
            ${playlist.cover ? `<img class="side-link__cover" src="${api.cover({ cover: playlist.cover }, 250)}" alt="">` : `<span class="side-link__cover" style="display:grid;place-items:center">${icon('music')}</span>`}
            <span class="truncate">${escapeHtml(playlist.name)}</span>
          </a>`
        )
        .join('')}
      ${!playlists.length ? '<p class="note" style="padding:8px 10px">Плейлисты появятся здесь</p>' : ''}
    </div>
    <div class="sidebar__bottom">
      <button class="upload-btn" data-side-upload>${icon('upload')}<span>Загрузить трек</span></button>
      <div class="user-card" data-user-card title="Настройки">
        <span class="avatar">${avatarMarkup(user)}</span>
        <div class="user-card__meta">
          <div class="user-card__name">${escapeHtml(user.name || user.login || 'Гость')} ${verifiedMarkup(user, user.role === 'owner' ? 'Владелец Nothing' : 'Верифицированный аккаунт')}</div>
          <div class="user-card__sub">@${escapeHtml(user.login || 'nothing')}</div>
        </div>
        ${icon('settings')}
      </div>
    </div>`;

  host.querySelector('[data-new-playlist]').addEventListener('click', () =>
    createPlaylistModal((playlist) => { location.hash = `#/playlist/${playlist.id}`; })
  );
  host.querySelector('[data-side-upload]').addEventListener('click', () =>
    openFilePicker(async () => {
      const hash = location.hash || '#/home';
      if (hash.startsWith('#/uploads') || hash.startsWith('#/library')) await renderRoute();
    })
  );
  host.querySelector('[data-user-card]').addEventListener('click', () => {
    location.hash = '#/profile';
  });
  host.querySelectorAll('[data-nav^="playlist-"]').forEach((link) => {
    link.addEventListener('dragover', (event) => {
      const types = event.dataTransfer ? [...event.dataTransfer.types] : [];
      if (!types.includes('application/x-nothing-track')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      link.classList.add('is-drop');
    });
    link.addEventListener('dragleave', () => link.classList.remove('is-drop'));
    link.addEventListener('drop', async (event) => {
      const raw = event.dataTransfer && event.dataTransfer.getData('application/x-nothing-track');
      if (!raw) return;
      event.preventDefault();
      link.classList.remove('is-drop');
      try {
        const track = JSON.parse(raw);
        const id = link.dataset.nav.replace('playlist-', '');
        await api.addTrackToPlaylist(id, track);
        await refreshLibrary(true);
        toast(`«${track.title}» добавлен в плейлист`, 'success');
      } catch (err) {
        toast(err.message || 'Не удалось добавить трек в плейлист', 'error');
      }
    });
  });
  updateNav();
}

function updateNav() {
  const hash = location.hash || '#/home';
  const navKey = hash.replace(/^#\/?/, '').split(/[?/]/)[0] || 'home';
  let active = navKey;
  if (navKey === 'playlist') {
    const id = hash.split('/')[2] || '';
    active = `playlist-${id}`;
  }
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.nav === active);
  });
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escAttr(value) {
  return escapeHtml(value);
}

/* ----------------------------- Router ----------------------------- */

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '') || 'home';
  const [path, queryString] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(queryString || ''));
  return { name: parts[0] || 'home', parts, params };
}

const scrollMemory = new Map();
let lastRouteKey = '';

async function renderRoute() {
  if (!initialized) return;
  const route = parseHash();
  document.body.classList.toggle('route-settings', route.name === 'settings');
  const routeKey = location.hash || '#/home';
  const token = ++routeToken;
  updateNav();
  closeOverlays();
  const page = document.getElementById('page');
  const main = document.getElementById('main');
  if (main && lastRouteKey && lastRouteKey !== routeKey) {
    scrollMemory.set(lastRouteKey, main.scrollTop);
    if (scrollMemory.size > 120) scrollMemory.delete(scrollMemory.keys().next().value);
  }
  lastRouteKey = routeKey;

  try {
    if (route.name === 'profile') await renderProfile(page);
    else if (route.name === 'home') await renderHome(page);
    else if (route.name === 'wave') await renderWave(page, route.params);
    else if (route.name === 'smart') await renderSmart(page);
    else if (route.name === 'recent') renderRecent(page);
    else if (route.name === 'top') renderTop(page);
    else if (route.name === 'stats') await renderStats(page);
    else if (route.name === 'search') await renderSearch(page, route.params);
    else if (route.name === 'feed') await renderFeed(page);
    else if (route.name === 'chat') await renderChat(page, route.params);
    else if (route.name === 'library') await renderLibrary(page, route.params);
    else if (route.name === 'playlist') await renderPlaylist(page, { id: route.parts[1] });
    else if (route.name === 'liked') renderLiked(page);
    else if (route.name === 'uploads') renderUploads(page);
    else if (route.name === 'settings') await renderSettings(page, route.params);
    else if (route.name === 'moderation') await renderModeration(page);
    else {
      history.replaceState(null, '', '#/home');
      await renderHome(page);
    }
    if (main) main.scrollTop = scrollMemory.get(routeKey) || 0;
  } catch (err) {
    if (routeToken !== token) return;
    page.innerHTML = `<div class="empty" style="margin-top:50px">${icon('info')}<h3>Что-то пошло не так</h3><p>${escapeHtml(err.message || '')}</p><button class="btn" data-reload>Обновить</button></div>`;
    page.querySelector('[data-reload]').addEventListener('click', () => renderRoute());
  }
}

/* ----------------------------- Chat unread ----------------------------- */

function applyChatUnread(detail) {
  const total = Number(detail.totalUnread) || 0;
  document.querySelectorAll('[data-chat-badge]').forEach((badge) => {
    badge.textContent = total > 99 ? '99+' : String(total);
    badge.hidden = total < 1;
  });
  const current = (location.hash || '').replace(/^#\/?/, '').split(/[?/]/)[0];
  if (lastChatUnread !== null && total > lastChatUnread && current !== 'chat') {
    const latest = (detail.users || []).find((user) => Number(user.unread) > 0);
    let muted = new Set();
    try {
      muted = new Set(JSON.parse(localStorage.getItem('nothing.chatMuted') || '[]').map(String));
    } catch {
      muted = new Set();
    }
    if (!latest || !muted.has(String(latest.id))) {
      const name = latest ? latest.name || latest.login : 'кто-то из пользователей';
      toast(`Новое сообщение от ${name}`, 'info');
    }
  }
  lastChatUnread = total;
}

async function pollChatUnread() {
  try {
    applyChatUnread(await api.socialConversations());
  } catch {
    // сервер может быть временно недоступен — следующая попытка через 12 сек
  }
}

function startChatUnreadPolling() {
  clearInterval(unreadTimer);
  pollChatUnread();
  unreadTimer = setInterval(pollChatUnread, 12000);
}

/* ----------------------------- Global events ----------------------------- */

function initGlobalEvents() {
  document.addEventListener('keydown', handleKeys);
  window.addEventListener('nothing:unauthorized', () => {
    if (unauthorizedHandled) return;
    unauthorizedHandled = true;
    setTimeout(() => {
      if (state.user) {
        api.setToken('');
        location.reload();
      }
    }, 200);
  });
  window.addEventListener('nothing:logout', () => {
    api.setToken('');
    location.reload();
  });
  document.addEventListener('dragover', (event) => {
    if (!event.dataTransfer || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    showDropOverlay(true);
  });
  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget) return;
    showDropOverlay(false);
  });
  document.addEventListener('drop', async (event) => {
    if (!event.dataTransfer || !event.dataTransfer.files || !event.dataTransfer.files.length) return;
    if (event.defaultPrevented) {
      showDropOverlay(false);
      return;
    }
    event.preventDefault();
    showDropOverlay(false);
    const files = event.dataTransfer.files;
    await uploadFiles(files, {
      onUploaded: async () => {
        const hash = location.hash || '';
        if (hash.startsWith('#/uploads') || hash.startsWith('#/library') || hash.startsWith('#/home')) await renderRoute();
      }
    });
  });
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-skip-content]')) {
      event.preventDefault();
      const page = document.getElementById('page');
      if (page) {
        page.setAttribute('tabindex', '-1');
        page.focus({ preventScroll: true });
        page.scrollIntoView({ block: 'start' });
      }
      return;
    }
    if (event.target.closest('[data-command-open]')) {
      event.preventDefault();
      openCommandPalette();
      return;
    }
    const link = event.target.closest('a[href^="#/"]');
    if (link) closeOverlays();
    const go = event.target.closest('[data-go]');
    if (go) location.hash = go.dataset.go;
    if (event.target.closest('[data-reload-app]')) location.reload();
  });
  initConnectivity();
}

function initConnectivity() {
  let banner = document.getElementById('offlineBanner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'offlineBanner';
    banner.className = 'offline-banner';
    banner.innerHTML = `${icon('wifi')}<span>Нет интернета — поиск и стриминг могут не работать</span>`;
    document.body.append(banner);
  }
  const update = () => {
    banner.hidden = navigator.onLine;
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

function showDropOverlay(show) {
  let overlay = document.getElementById('dropOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'dropOverlay';
    overlay.className = 'drop-overlay';
    overlay.innerHTML = `<div class="drop-overlay__card">${icon('upload')}<div><b>Отпустите файлы</b><span>Они добавятся в загрузки и сразу появятся в плеере</span></div></div>`;
    document.body.append(overlay);
  }
  overlay.classList.toggle('is-visible', Boolean(show));
}

function handleKeys(event) {
  const active = document.activeElement;
  const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
  const commandModifier = event.ctrlKey || event.metaKey;
  if (commandModifier && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    toggleCommandPalette();
    return;
  }
  if (document.body.classList.contains('palette-open')) return;
  if (typing) {
    if (event.key === 'Escape' && active && active.id === 'searchInput') active.blur();
    return;
  }
  if (event.key === 'Escape') {
    closeOverlays();
    return;
  }
  if (document.querySelector('.modal-backdrop')) return;
  if (document.getElementById('auth') && !document.getElementById('auth').hidden) return;
  if (event.altKey && event.key === 'ArrowLeft') {
    event.preventDefault();
    history.back();
    return;
  }
  if (event.altKey && event.key === 'ArrowRight') {
    event.preventDefault();
    history.forward();
    return;
  }
  if (event.altKey && /^[1-9]$/.test(event.key)) {
    const routes = ['#/home', '#/wave', '#/smart', '#/search', '#/feed', '#/chat', '#/library', '#/liked', '#/settings'];
    const route = routes[Number(event.key) - 1];
    if (route) {
      event.preventDefault();
      location.hash = route;
      return;
    }
  }
  if (event.key === 'F1') {
    event.preventDefault();
    openShortcutHelp();
    return;
  }
  if (commandModifier && event.key === ',') {
    event.preventDefault();
    location.hash = '#/settings';
    return;
  }
  if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
    event.preventDefault();
    openShortcutHelp();
    return;
  }
  if (event.key === '/') {
    event.preventDefault();
    openCommandPalette();
    return;
  }
  if (commandModifier && event.key === 'ArrowRight') {
    event.preventDefault();
    player.next();
    return;
  }
  if (commandModifier && event.key === 'ArrowLeft') {
    event.preventDefault();
    player.prev();
    return;
  }
  if (event.key === '[') {
    event.preventDefault();
    player.setLoopPoint('a');
    return;
  }
  if (event.key === ']') {
    event.preventDefault();
    player.setLoopPoint('b');
    return;
  }
  if (event.key === '\\') {
    event.preventDefault();
    player.clearLoop();
    return;
  }
  if (/^[0-9]$/.test(event.key) && player.current) {
    event.preventDefault();
    player.seekRatio(Number(event.key) / 10);
    return;
  }
  const key = event.key.toLowerCase();
  if (event.code === 'Space') {
    event.preventDefault();
    player.toggle();
    return;
  }
  const seekStep = Number(state.settings.seekStep) || 5;
  const volumeStep = Number(state.settings.volumeStep) || 0.05;
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    player.seekBy(event.shiftKey ? seekStep * 6 : seekStep);
    return;
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    player.seekBy(event.shiftKey ? -seekStep * 6 : -seekStep);
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    player.setVolume(player.audio.volume + volumeStep);
    return;
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    player.setVolume(player.audio.volume - volumeStep);
    return;
  }
  if (key === 'l' && player.current) {
    import('./state.js').then(({ toggleLike }) => toggleLike(player.current));
  }
  if (key === 'm') player.toggleMute();
  if (key === 'h') player.toggleShuffle();
  if (key === 'r') {
    player.cycleRepeat();
    const labels = { off: 'выключен', all: 'очередь', one: 'трек' };
    toast(`Повтор: ${labels[player.repeat] || player.repeat}`, 'info', 1400);
  }
  if (key === 'q') toggleQueue();
  if (key === 't' && !commandModifier) {
    const ids = Object.keys(themeList());
    const step = event.shiftKey ? -1 : 1;
    const next = ids[(ids.indexOf(state.settings.theme) + step + ids.length) % ids.length];
    applySettings({ ...state.settings, theme: next });
    if (state.user) api.updateSettings({ theme: next }).catch(() => {});
    toast(`Тема: ${next}`, 'info', 1200);
    return;
  }
  if ((key === 'n' || key === 'f') && player.current) openNowPlaying();
  if (key === 's') {
    const order = ['slowed', 'normal', 'sped'];
    const index = order.indexOf(player.preset);
    player.setPreset(order[(index + 1) % order.length]);
    const labels = { slowed: 'замедленно', normal: 'обычно', sped: 'быстро', custom: 'своя' };
    toast(`Скорость: ${labels[player.preset] || player.preset}`, 'info', 1400);
  }
}

/* ----------------------------- Start ----------------------------- */

initTitlebar();
applySettings(state.settings);
initMods();
bootstrap();
