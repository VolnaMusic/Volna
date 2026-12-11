'use strict';

const { app, BrowserWindow } = require('electron');

const BASE = process.env.NOTHING_SMOKE_URL || process.env.VOLNA_SMOKE_URL || 'http://127.0.0.1:45871';
const errors = [];
let stage = 'boot';

app.disableHardwareAcceleration();
app.on('render-process-gone', (event, contents, details) => console.error('[smoke] renderer-gone', JSON.stringify(details)));
app.on('child-process-gone', (event, details) => console.error('[smoke] child-gone', JSON.stringify(details)));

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
  await win.webContents.executeJavaScript(`localStorage.clear(); location.reload();`).catch(() => {});
  await wait(2000);
  const auth = await win.webContents.executeJavaScript(`(() => ({
    visible: !document.getElementById('auth').hidden,
    title: (document.querySelector('.auth-card__title') || {}).textContent || '',
    hasGoogle: Boolean(document.getElementById('googleBtn')),
    modules: document.querySelectorAll('script[type=module]').length,
    passwordToggle: Boolean(document.querySelector('[data-password-toggle]')),
    passwordMeter: Boolean(document.querySelector('[data-password-meter]')),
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
    localStorage.setItem('nothing.token', data.token);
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

  stage = 'library-tools';
  const libraryTools = await win.webContents.executeJavaScript(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    location.hash = '#/library?tab=playlists';
    await wait(800);
    const out = {
      filter: Boolean(document.querySelector('[data-playlist-filter]')),
      sort: Boolean(document.querySelector('[data-playlist-sort]')),
      merge: Boolean(document.querySelector('[data-merge-playlists]')),
      csv: Boolean(document.querySelector('[data-export-csv]'))
    };
    const newCard = document.querySelector('[data-new-playlist]');
    if (newCard) {
      newCard.click();
      await wait(400);
      const name = document.querySelector('.modal-backdrop [data-name]');
      if (name) name.value = 'Smoke Merge';
      const create = document.querySelector('.modal-backdrop [data-create]');
      if (create) create.click();
      await wait(1000);
    }
    location.hash = '#/library?tab=playlists';
    await wait(800);
    const merge = document.querySelector('[data-merge-playlists]');
    if (merge) {
      merge.click();
      await wait(350);
      out.mergeModal = Boolean(document.querySelector('.modal-backdrop'));
      out.mergeItems = document.querySelectorAll('.merge-item').length;
      const close = document.querySelector('.modal-backdrop [data-close]');
      if (close) close.click();
      await wait(200);
    }
    return out;
  })()`);
  log('library-tools', JSON.stringify(libraryTools));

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

  stage = 'chat-actions';
  const chatActions = await win.webContents.executeJavaScript(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const token1 = localStorage.getItem('nothing.token');
    const headers = (token) => ({ 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) });
    const json = (url, options = {}) => fetch(url, options).then((r) => r.json());
    const post = (url, token, body) => json(url, { method: 'POST', headers: headers(token), body: JSON.stringify(body || {}) });
    const peerLogin = 'peer' + Date.now();
    const reg = await post('/api/auth/register', '', { login: peerLogin, password: 'secret123', name: 'Peer Smoke' });
    if (!reg.token) return { ok: false, reason: 'peer register failed', reg };
    const peerId = reg.user.id;
    await post('/api/social/friends/request', token1, { to: peerId });
    const requests = await json('/api/social/friends/requests', { headers: headers(reg.token) });
    const request = (requests.incoming || [])[0];
    if (!request) return { ok: false, reason: 'no incoming request' };
    await post('/api/social/friends/respond', reg.token, { id: request.id, accept: true });
    await post('/api/social/messages', token1, { to: peerId, text: 'Smoke hello' });
    location.hash = '#/chat?with=' + peerId;
    await wait(1800);
    const out = { ok: true, peerId };
    out.pin = Boolean(document.querySelector('[data-chat-pin]'));
    out.mute = Boolean(document.querySelector('[data-chat-mute]'));
    out.emojis = document.querySelectorAll('[data-emoji]').length;
    out.counter = Boolean(document.querySelector('[data-chat-counter]'));
    out.bubbles = document.querySelectorAll('.chat-bubble-row').length;
    out.actions = Boolean(document.querySelector('[data-reply]')) && Boolean(document.querySelector('[data-copy-message]'));
    out.editButtons = document.querySelectorAll('[data-edit-message]').length;
    const reply = document.querySelector('[data-reply]');
    if (reply) { reply.click(); await wait(250); }
    out.replyBar = Boolean(document.querySelector('[data-reply-bar]') && !document.querySelector('[data-reply-bar]').hidden);
    const input = document.querySelector('[data-chat-input]');
    if (input) { input.value = 'Reply text'; document.querySelector('[data-chat-form]').requestSubmit(); await wait(1500); }
    out.replyQuote = document.querySelectorAll('.chat-bubble__reply').length;
    const lastModal = () => [...document.querySelectorAll('.modal-backdrop')].pop();
    const closeAll = () => document.querySelectorAll('.modal-backdrop').forEach((back) => back.remove());
    const edit = [...document.querySelectorAll('[data-edit-message]')].pop();
    if (edit) {
      edit.click();
      await wait(400);
      const modal = lastModal();
      const field = modal && modal.querySelector('[data-input]');
      if (field) field.value = 'Edited smoke';
      const save = modal && modal.querySelector('[data-yes]');
      if (save) save.click();
      await wait(1500);
      out.editModalsLeft = document.querySelectorAll('.modal-backdrop').length;
      closeAll();
    }
    out.edited = [...document.querySelectorAll('.chat-bubble__text')].some((el) => el.textContent.includes('Edited smoke'));
    out.editedMark = Boolean([...document.querySelectorAll('.chat-bubble__time')].find((el) => el.textContent.includes('изменено')));
    const del = [...document.querySelectorAll('[data-delete-message]')].pop();
    if (del) {
      del.click();
      await wait(400);
      const modal = lastModal();
      const yes = modal && modal.querySelector('[data-yes]');
      if (yes) yes.click();
      await wait(1500);
      out.deleteModalsLeft = document.querySelectorAll('.modal-backdrop').length;
      closeAll();
    }
    out.deleted = ![...document.querySelectorAll('.chat-bubble__text')].some((el) => el.textContent.includes('Edited smoke'));
    const searchToggle = document.querySelector('[data-chat-search-toggle]');
    if (searchToggle) { searchToggle.click(); await wait(250); }
    const searchField = document.querySelector('[data-chat-msg-search]');
    if (searchField) {
      searchField.value = 'Reply';
      searchField.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(250);
    }
    out.searchFiltered = [...document.querySelectorAll('.chat-bubble-row')].some((row) => row.hidden);
    const pin = document.querySelector('[data-chat-pin]');
    if (pin) { pin.click(); await wait(400); }
    out.pinned = pin ? pin.getAttribute('aria-pressed') === 'true' : false;
    const mute = document.querySelector('[data-chat-mute]');
    if (mute) { mute.click(); await wait(400); }
    out.muted = mute ? mute.getAttribute('aria-pressed') === 'true' : false;
    return out;
  })()`);
  log('chat-actions', JSON.stringify(chatActions));

  // Проверяем поиск с вводом
  stage = 'search-flow';
  log('search: navigate');
  await win.webContents.executeJavaScript(`location.hash = '#/search'`);
  await wait(1000);
  log('search: input');
  await win.webContents.executeJavaScript(`(() => {
    const input = document.getElementById('searchInput');
    input.value = 'phonk';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  log('search: waiting for results');
  await wait(9000);
  log('search: collect');
  const searchInfo = await win.webContents.executeJavaScript(`(() => ({
    rows: document.querySelectorAll('#searchBody .track').length,
    best: (document.querySelector('.result-best__title') || {}).textContent || '',
    status: (document.querySelector('.search-status') || {}).textContent || '',
    bodyText: (document.getElementById('searchBody') || {}).innerText ? document.getElementById('searchBody').innerText.slice(0, 220) : '',
    chips: document.querySelectorAll('#sourceChips .chip').length,
    inputValue: (document.getElementById('searchInput') || {}).value || '',
    history: JSON.parse(localStorage.getItem('nothing.searchHistory') || '[]').slice(0, 5),
    filters: document.querySelectorAll('[data-result-source]').length,
    sort: Boolean(document.querySelector('[data-result-sort]')),
    explicit: Boolean(document.querySelector('[data-result-explicit]'))
  }))()`);
  log('search-flow', JSON.stringify(searchInfo));

  // Проигрывание первого трека и открытие now playing
  stage = 'playback';
  const played = await win.webContents.executeJavaScript(`(async () => {
    const row = document.querySelector('#searchBody .track[data-row]');
    if (!row) return { ok: false, reason: 'no rows' };
    row.click();
    await new Promise((r) => setTimeout(r, 3500));
    const like = document.querySelector('[data-pl-like]');
    if (like) {
      like.click();
      await new Promise((r) => setTimeout(r, 700));
    }
    const p = document.querySelector('.player__title');
    const saved = JSON.parse(localStorage.getItem('nothing.queue') || 'null');
    return { ok: true, title: p ? p.textContent : '', hasExpand: Boolean(document.querySelector('[data-p=expand]')), queueSaved: Boolean(saved && saved.tracks && saved.tracks.length), liked: Boolean(document.querySelector('[data-pl-like].liked')) };
  })()`);
  log('playback', JSON.stringify(played));

  stage = 'overlays';
  const overlays = await win.webContents.executeJavaScript(`(async () => {
    const steps = [];
    const step = (name) => steps.push(name);
    try {
      step('queue-open');
      document.querySelector('[data-p="queue"]').click();
      await new Promise((r) => setTimeout(r, 400));
      const queueVisible = !document.getElementById('queuePanel').hidden;
      const queuePanel = document.getElementById('queuePanel');
      const saveQueue = queuePanel.querySelector('[data-q-save]');
      if (saveQueue) {
        step('queue-save');
        saveQueue.click();
        await new Promise((r) => setTimeout(r, 350));
        const modal = [...document.querySelectorAll('.modal-backdrop .modal')].pop();
        const closeButton = modal && modal.querySelector('[data-close]');
        if (closeButton) closeButton.click();
        await new Promise((r) => setTimeout(r, 150));
      }
      const queueSave = Boolean(saveQueue);
      const queueTools = {
        filter: Boolean(queuePanel.querySelector('[data-q-filter]')),
        sort: Boolean(queuePanel.querySelector('[data-q-sort]')),
        dedupe: Boolean(queuePanel.querySelector('[data-q-dedupe]')),
        played: Boolean(queuePanel.querySelector('[data-q-played]')),
        remove: Boolean(queuePanel.querySelector('[data-q-remove]'))
      };
      step('queue-close');
      document.querySelector('[data-p="queue"]').click();
      step('expand');
      document.querySelector('[data-p="expand"]').click();
      await new Promise((r) => setTimeout(r, 500));
      const npVisible = !document.getElementById('nowPlaying').hidden;
      let npSettings = null;
      if (npVisible) {
        step('np-settings-open');
        const settingsButton = document.querySelector('[data-np-settings]');
        if (settingsButton) settingsButton.click();
        await new Promise((r) => setTimeout(r, 300));
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
        await new Promise((r) => setTimeout(r, 1200));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: ']', bubbles: true }));
        await new Promise((r) => setTimeout(r, 250));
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
          sleepTracks: Boolean(document.querySelector('#npSettings [data-np-sleep="tracks"]')),
          loopA: Boolean(document.querySelector('#npSettings [data-np-loop="a"].is-active')),
          loopB: Boolean(document.querySelector('#npSettings [data-np-loop="b"].is-active')),
          radioButton: Boolean(document.querySelector('[data-np-radio]')),
          lyricsColumn: Boolean(document.querySelector('.now-playing__lyrics'))
        };
        const loopClear = document.querySelector('#npSettings [data-np-loop="clear"]');
        if (loopClear) loopClear.click();
        if (panel && !panel.hidden) {
          step('np-preset');
          const preset = document.querySelector('#npSettings [data-np-preset="slowed"]');
          if (preset) preset.click();
          step('np-settings-close');
          const closeSettings = document.querySelector('#npSettings [data-np-settings-close]');
          if (closeSettings) closeSettings.click();
        }
        step('np-close');
        const npClose = document.querySelector('[data-np-close]');
        if (npClose) npClose.click();
      }
      step('sleep-menu');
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
      step('speed-pop');
      const speedToggle = document.querySelector('#plSpeedBtn');
      if (speedToggle) speedToggle.click();
      await new Promise((r) => setTimeout(r, 300));
      const speedOpen = Boolean(document.querySelector('.speed-pop'));
      const speedPreset = document.querySelector('.speed-pop [data-preset="slowed"]');
      if (speedPreset) speedPreset.click();
      const rate = window.__rate || null;
      const speedButton = document.querySelector('#plSpeedBtn');
      if (speedButton) speedButton.click();
      return { queueVisible, queueSave, queueTools, npVisible, npSettings, sleepTimer, speedOpen, rate };
    } catch (err) {
      const modal = document.querySelector('.modal-backdrop .modal');
      return {
        error: String((err && err.message) || err),
        steps,
        modalHtml: modal ? modal.innerHTML.slice(0, 220) : '',
        modals: document.querySelectorAll('.modal-backdrop').length,
        modalTitles: [...document.querySelectorAll('.modal-backdrop .modal__title')].map((el) => el.textContent.trim())
      };
    }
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
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }));
    await wait(300);
    const shortcuts = Boolean(document.querySelector('.shortcuts-modal'));
    const shortcutRows = document.querySelectorAll('.shortcut-row').length;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(200);
    return { ...initial, groups, remoteRows, closed, shortcuts, shortcutRows, shortcutsClosed: !document.querySelector('.shortcuts-modal') };
  })()`);
  log('command-palette', JSON.stringify(palette));

  stage = 'notifications';
  const notifications = await win.webContents.executeJavaScript(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const button = document.querySelector('[data-notifications]');
    if (!button) return { ok: false, reason: 'no bell' };
    button.click();
    await wait(500);
    const pop = document.getElementById('notifPop');
    const info = {
      ok: Boolean(pop && !pop.hidden),
      rows: pop ? pop.querySelectorAll('.notif-row').length : 0,
      hasClose: Boolean(pop && pop.querySelector('[data-notif-close]'))
    };
    if (pop && pop.querySelector('[data-notif-close]')) pop.querySelector('[data-notif-close]').click();
    await wait(250);
    info.closed = pop.hidden;
    return info;
  })()`);
  log('notifications', JSON.stringify(notifications));

  stage = 'search-history';
  const searchHistory = await win.webContents.executeJavaScript(`(async () => {
    location.hash = '#/search';
    await new Promise((r) => setTimeout(r, 900));
    const input = document.getElementById('searchInput');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    const result = {
      panel: Boolean(document.querySelector('.search-history')),
      chips: [...document.querySelectorAll('[data-history]')].map((el) => el.textContent.trim()).slice(0, 5),
      hasClear: Boolean(document.querySelector('[data-history-clear]'))
    };
    location.hash = '#/liked';
    await new Promise((r) => setTimeout(r, 700));
    result.likesTools = Boolean(document.querySelector('[data-likes-filter]')) && Boolean(document.querySelector('[data-likes-sort]'));
    result.likedRows = document.querySelectorAll('#page .track').length;
    return result;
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
  console.error('[smoke] fatal', (err && err.stack) || err);
  app.exit(2);
});
