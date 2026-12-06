'use strict';

const { app, BrowserWindow } = require('electron');

const BASE = process.env.VOLNA_SMOKE_URL || 'http://127.0.0.1:45871';
const errors = [];
let stage = 'boot';

app.disableHardwareAcceleration();

function log(...args) {
  console.log('[smoke]', ...args);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    const isError = level >= 2;
    if (isError || /error|failed|not found|is not defined|cannot/i.test(message)) {
      errors.push({ stage, level, message, source: String(sourceId || '').split('/').pop(), line });
      log('console', level, message);
    }
  });
  win.webContents.on('did-fail-load', (event, code, desc, url) => {
    errors.push({ stage, message: `did-fail-load ${code} ${desc} ${url}` });
    log('did-fail-load', code, desc, url);
  });
  win.webContents.on('render-process-gone', (event, details) => {
    errors.push({ stage, message: `render-process-gone ${JSON.stringify(details)}` });
    log('render-process-gone', details);
  });

  await win.loadURL(BASE);
  return win;
}

async function run() {
  await app.whenReady();
  try {
    await require('electron').session.defaultSession.clearCache();
  } catch {
    // кэш мог не успеть создаться
  }
  const win = await createWindow();
  await wait(2500);
  stage = 'auth';
  const auth = await win.webContents.executeJavaScript(`(() => ({
    visible: !document.getElementById('auth').hidden,
    title: (document.querySelector('.auth-card__title') || {}).textContent || '',
    hasGoogle: Boolean(document.getElementById('googleBtn')),
    modules: document.querySelectorAll('script[type=module]').length,
    bodyClass: document.body.className
  }))()`);
  log('auth', JSON.stringify(auth));

  // Регистрируем тестового пользователя прямо через API и перезагружаем страницу
  stage = 'register';
  const reg = await win.webContents.executeJavaScript(`(async () => {
    const login = 'ui' + Date.now();
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login, password: 'secret123', name: 'UI Smoke' })
    });
    const data = await res.json();
    if (!data.token) return { ok: false, data };
    localStorage.setItem('volna.token', data.token);
    return { ok: true, login };
  })()`);
  log('register', JSON.stringify(reg));
  if (!reg.ok) throw new Error('register failed');

  stage = 'reload';
  await win.webContents.reload();
  const states = [];
  for (let i = 0; i < 20; i += 1) {
    await wait(500);
    const snap = await win.webContents.executeJavaScript(`(() => ({
      authHidden: document.getElementById('auth').hidden,
      nav: document.querySelectorAll('.nav-item').length,
      greeting: Boolean(document.querySelector('.greeting__hello')),
      pageLen: document.getElementById('page').innerHTML.length
    }))()`).catch(() => null);
    if (snap) states.push({ t: (i + 1) * 500, ...snap });
    if (snap && snap.authHidden && snap.greeting) break;
  }
  log('boot-timeline', JSON.stringify(states));
  stage = 'home';
  const home = await win.webContents.executeJavaScript(`(() => ({
    authHidden: document.getElementById('auth').hidden,
    sidebarItems: document.querySelectorAll('.nav-item').length,
    greeting: Boolean(document.querySelector('.greeting__hello')),
    shelfTracks: document.querySelectorAll('#homeShelves .card').length,
    player: Boolean(document.getElementById('plTrack')),
    playerTitle: (document.querySelector('.player__title') || {}).textContent || ''
  }))()`);
  log('home', JSON.stringify(home));

  const routes = ['#/wave', '#/smart', '#/recent', '#/top', '#/search', '#/feed', '#/chat', '#/library', '#/library?tab=tracks', '#/library?tab=uploads', '#/liked', '#/settings?tab=general', '#/settings?tab=updates', '#/settings?tab=appearance', '#/settings?tab=audio', '#/settings?tab=integrations', '#/settings?tab=proxy', '#/settings?tab=server', '#/settings?tab=account', '#/home'];
  for (const route of routes) {
    stage = route;
    await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(route)}`);
    await wait(route.includes('/wave') || route.includes('/smart') ? 3500 : 1200);
    const info = await win.webContents.executeJavaScript(`(() => ({
      hash: location.hash,
      title: (document.querySelector('.page-title, .settings-title'))?.textContent || '',
      hasEmptyError: Boolean(document.querySelector('.empty h3')),
      rows: document.querySelectorAll('.track').length,
      cards: document.querySelectorAll('.card, .playlist-card').length,
      pageLen: document.getElementById('page').innerHTML.length
    }))()`);
    log(route, JSON.stringify(info));
  }

  // Умные подборки: заголовок, секции и карточки recommendations
  stage = 'smart-page';
  await win.webContents.executeJavaScript(`location.hash = '#/smart'`);
  await wait(3500);
  const smart = await win.webContents.executeJavaScript(`(() => ({
    title: (document.querySelector('.page-title') || {}).textContent || '',
    shelves: document.querySelectorAll('#smartBody .shelf').length,
    cards: document.querySelectorAll('#smartBody .card').length,
    chips: document.querySelectorAll('[data-smart-mode]').length,
    hasEmptyError: Boolean(document.querySelector('#smartBody .empty h3')),
    note: ((document.querySelector('#smartBody .note') || {}).textContent || '').slice(0, 120)
  }))()`);
  log('smart-page', JSON.stringify(smart));

  // Новые страницы: недавно прослушанное, топ и расширенный импорт/экспорт
  stage = 'discover-pages';
  const discover = await win.webContents.executeJavaScript(`(async () => {
    const out = {};
    for (const route of ['#/recent', '#/top', '#/library']) {
      location.hash = route;
      await new Promise((r) => setTimeout(r, 900));
      out[route] = {
        title: (document.querySelector('.page-title') || {}).textContent || '',
        rows: document.querySelectorAll('#page .track').length,
        groups: document.querySelectorAll('.recent-group').length,
        artistTags: document.querySelectorAll('.artist-tag').length,
        exportM3u: Boolean(document.querySelector('[data-export-m3u]')),
        importAccept: (document.getElementById('playlistImportInput') || {}).accept || ''
      };
    }
    return out;
  })()`);
  log('discover-pages', JSON.stringify(discover));

  // Импорт M3U8 через диалог выбора файла (прямая ссылка — без обращения к поиску)
  stage = 'm3u-import';
  const m3uImport = await win.webContents.executeJavaScript(`(async () => {
    const content = '#EXTM3U\\n#EXTINF:200,Test Artist - Test Song\\nhttps://example.com/test.mp3\\n';
    const file = new File([content], 'smoke-mix.m3u8', { type: 'audio/x-mpegurl' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = document.getElementById('playlistImportInput');
    if (!input) return { ok: false, reason: 'no input' };
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 1800));
    const names = [...document.querySelectorAll('.playlist-card__title')].map((el) => el.textContent.trim());
    return { ok: names.some((name) => name.includes('smoke-mix')), names: names.slice(0, 8) };
  })()`);
  log('m3u-import', JSON.stringify(m3uImport));

  // Проверяем вкладки мессенджера и поиск по нику
  stage = 'chat-tabs';
  await win.webContents.executeJavaScript(`location.hash = '#/chat'`);
  await wait(1000);
  const chat = await win.webContents.executeJavaScript(`(async () => {
    const tabs = document.querySelectorAll('[data-chat-tab]').length;
    document.querySelector('[data-chat-tab="search"]').click();
    await new Promise((r) => setTimeout(r, 300));
    const input = document.querySelector('[data-chat-search]');
    if (input) {
      input.value = 'ui';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await new Promise((r) => setTimeout(r, 1200));
    const searchRan = Boolean(document.querySelector('[data-chat-search-results]'));
    document.querySelector('[data-chat-tab="requests"]').click();
    await new Promise((r) => setTimeout(r, 400));
    const requestsRan = Boolean(document.querySelector('[data-chat-people]'));
    document.querySelector('[data-chat-tab="friends"]').click();
    return { tabs, searchRan, requestsRan, hasPeopleList: Boolean(document.querySelector('[data-chat-people]')) };
  })()`);
  log('chat-tabs', JSON.stringify(chat));

  // Проверяем поиск с вводом
  stage = 'search-flow';
  await win.webContents.executeJavaScript(`location.hash = '#/search'`);
  await wait(1000);
  await win.webContents.executeJavaScript(`(() => {
    const input = document.getElementById('searchInput');
    input.value = 'phonk';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  await wait(9000);
  const searchInfo = await win.webContents.executeJavaScript(`(() => ({
    rows: document.querySelectorAll('#searchBody .track').length,
    best: (document.querySelector('.result-best__title') || {}).textContent || '',
    status: (document.querySelector('.search-status') || {}).textContent || '',
    bodyText: (document.getElementById('searchBody') || {}).innerText ? document.getElementById('searchBody').innerText.slice(0, 220) : '',
    chips: document.querySelectorAll('#sourceChips .chip').length,
    inputValue: (document.getElementById('searchInput') || {}).value || '',
    history: JSON.parse(localStorage.getItem('volna.searchHistory') || '[]').slice(0, 5)
  }))()`);
  log('search-flow', JSON.stringify(searchInfo));

  // Проигрывание первого трека и открытие now playing
  stage = 'playback';
  const played = await win.webContents.executeJavaScript(`(async () => {
    const row = document.querySelector('#searchBody .track[data-row]');
    if (!row) return { ok: false, reason: 'no rows' };
    row.click();
    await new Promise((r) => setTimeout(r, 3500));
    const p = document.querySelector('.player__title');
    return { ok: true, title: p ? p.textContent : '', hasExpand: Boolean(document.querySelector('[data-p=expand]')) };
  })()`);
  log('playback', JSON.stringify(played));

  stage = 'overlays';
  const overlays = await win.webContents.executeJavaScript(`(async () => {
    document.querySelector('[data-p="queue"]').click();
    await new Promise((r) => setTimeout(r, 400));
    const queueVisible = !document.getElementById('queuePanel').hidden;
    const queuePanel = document.getElementById('queuePanel');
    const saveQueue = queuePanel.querySelector('[data-q-save]');
    if (saveQueue) {
      saveQueue.click();
      await new Promise((r) => setTimeout(r, 350));
      const modal = document.querySelector('.modal-backdrop .modal');
      if (modal) modal.querySelector('[data-close]').click();
      await new Promise((r) => setTimeout(r, 150));
    }
    const queueSave = Boolean(saveQueue);
    document.querySelector('[data-p="queue"]').click();
    if (document.querySelector('[data-p="expand"]')) document.querySelector('[data-p="expand"]').click();
    await new Promise((r) => setTimeout(r, 500));
    const npVisible = !document.getElementById('nowPlaying').hidden;
    let npSettings = null;
    if (npVisible) {
      document.querySelector('[data-np-settings]').click();
      await new Promise((r) => setTimeout(r, 300));
      const panel = document.getElementById('npSettings');
      npSettings = {
        toggle: Boolean(document.querySelector('[data-np-settings]')),
        panel: Boolean(panel),
        panelVisible: Boolean(panel && !panel.hidden),
        presets: document.querySelectorAll('#npSettings [data-np-preset]').length,
        eq: document.querySelectorAll('#npSettings [data-np-eq]').length,
        rateRange: Boolean(document.getElementById('npRateRange')),
        switches: document.querySelectorAll('#npSettings .switch').length,
        sleepPresets: document.querySelectorAll('#npSettings [data-np-sleep-min]').length,
        sleepTrack: Boolean(document.querySelector('#npSettings [data-np-sleep="track"]')),
        radioButton: Boolean(document.querySelector('[data-np-radio]')),
        lyricsColumn: Boolean(document.querySelector('.now-playing__lyrics'))
      };
      if (panel && !panel.hidden) {
        const preset = document.querySelector('#npSettings [data-np-preset="slowed"]');
        if (preset) preset.click();
        document.querySelector('#npSettings [data-np-settings-close]').click();
      }
      document.querySelector('[data-np-close]').click();
    }
    const sleepButton = document.querySelector('[data-p="sleep"]');
    let sleepTimer = null;
    if (sleepButton) {
      sleepButton.click();
      await new Promise((r) => setTimeout(r, 250));
      const menu = document.getElementById('contextMenu');
      const hasPresets = Boolean(menu && menu.querySelector('[data-key="min-15"]'));
      const minButton = menu && menu.querySelector('[data-key="min-15"]');
      if (minButton) minButton.click();
      const active = sleepButton.classList.contains('is-on');
      sleepButton.click();
      await new Promise((r) => setTimeout(r, 200));
      const menuAfter = document.getElementById('contextMenu');
      const offButton = menuAfter && menuAfter.querySelector('[data-key="off"]');
      if (offButton) offButton.click();
      sleepTimer = { button: true, hasPresets, active, offWorked: !sleepButton.classList.contains('is-on') };
    }
    document.querySelector('#plSpeedBtn').click();
    await new Promise((r) => setTimeout(r, 300));
    const speedOpen = Boolean(document.querySelector('.speed-pop'));
    if (speedOpen) document.querySelector('.speed-pop [data-preset="slowed"]').click();
    const rate = window.__rate || null;
    document.querySelector('#plSpeedBtn').click();
    return { queueVisible, queueSave, npVisible, npSettings, sleepTimer, speedOpen, rate };
  })()`);
  log('overlays', JSON.stringify(overlays));

  stage = 'command-palette';
  const palette = await win.webContents.executeJavaScript(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    document.querySelector('[data-command-open]').click();
    await wait(300);
    const host = document.getElementById('commandPalette');
    const input = document.getElementById('paletteInput');
    const initial = {
      open: Boolean(host && !host.hidden),
      focused: document.activeElement === input,
      items: host ? host.querySelectorAll('.palette__item').length : 0,
      label: input ? input.getAttribute('aria-label') : ''
    };
    input.value = 'nirvana';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(4000);
    const groups = [...host.querySelectorAll('.palette__label')].map((el) => el.textContent.trim());
    const remoteRows = host.querySelectorAll('.palette__group:last-child .palette__item').length;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(200);
    const closed = host.hidden;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
    await wait(300);
    const shortcuts = Boolean(document.querySelector('.shortcuts-modal'));
    const shortcutRows = document.querySelectorAll('.shortcut-row').length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(200);
    return { ...initial, groups, remoteRows, closed, shortcuts, shortcutRows, shortcutsClosed: !document.querySelector('.shortcuts-modal') };
  })()`);
  log('command-palette', JSON.stringify(palette));

  stage = 'search-history';
  const searchHistory = await win.webContents.executeJavaScript(`(async () => {
    location.hash = '#/search';
    await new Promise((r) => setTimeout(r, 900));
    const input = document.getElementById('searchInput');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    return {
      panel: Boolean(document.querySelector('.search-history')),
      chips: [...document.querySelectorAll('[data-history]')].map((el) => el.textContent.trim()).slice(0, 5),
      hasClear: Boolean(document.querySelector('[data-history-clear]'))
    };
  })()`);
  log('search-history', JSON.stringify(searchHistory));

  // После проигрывания страницы истории и топа должны быть заполнены
  stage = 'recent-top-filled';
  const filled = await win.webContents.executeJavaScript(`(async () => {
    const out = {};
    for (const route of ['#/recent', '#/top']) {
      location.hash = route;
      await new Promise((r) => setTimeout(r, 700));
      out[route] = {
        title: (document.querySelector('.page-title') || {}).textContent || '',
        rows: document.querySelectorAll('#page .track').length,
        groups: document.querySelectorAll('.recent-group').length,
        artistTags: document.querySelectorAll('.artist-tag').length,
        activityCols: document.querySelectorAll('.activity__col').length,
        activityBars: [...document.querySelectorAll('.activity__col')].filter((col) => col.querySelector('.activity__fill').style.height !== '0%').length
      };
    }
    return out;
  })()`);
  log('recent-top-filled', JSON.stringify(filled));

  await wait(500);
  const serious = errors.filter((e) => !/favicon|Autofill|devtools/i.test(e.message));
  log('errors', JSON.stringify(serious, null, 2));
  log('RESULT', serious.length === 0 ? 'PASS' : 'FAIL');

  win.destroy();
  app.exit(serious.length === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error('[smoke] fatal', err);
  app.exit(2);
});
