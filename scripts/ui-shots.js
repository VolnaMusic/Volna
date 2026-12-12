'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const BASE = process.env.NOTHING_SMOKE_URL || process.env.VOLNA_SMOKE_URL || 'http://127.0.0.1:45871';
const OUT = path.join(__dirname, '..', 'tmp', 'shots');
const errors = [];
const results = {};

app.disableHardwareAcceleration();

function log(...args) {
  console.log('[shots]', ...args);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function coverData(label, from, to, ink = '#ffffff') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>
  </linearGradient></defs>
  <rect width="600" height="600" fill="url(#g)"/>
  <g fill="${ink}" opacity="0.9">
    ${Array.from({ length: 11 }, (_, y) => Array.from({ length: 11 }, (_, x) => {
      const on = (x * 7 + y * 5 + label.length) % 5 > 1;
      return on ? `<circle cx="${90 + x * 42}" cy="${120 + y * 38}" r="${3 + ((x + y) % 3)}"/>` : '';
    }).join('')).join('')}
  </g>
  <text x="60" y="545" font-family="Arial, sans-serif" font-size="46" font-weight="700" fill="${ink}" opacity="0.92">${label}</text>
</svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

function statsSeed() {
  const tracks = [
    ['Midnight Glyph', 'Nothing', '#101014', '#3a3a42', '#d71921'],
    ['Redline', 'Doto', '#16090b', '#450b10', '#ff5a61'],
    ['Monochrome', 'CMF', '#0c0d10', '#24262c', '#f2f2f4'],
    ['Dot Matrix', 'Glyph', '#101014', '#353535', '#ffffff'],
    ['Silent Mode', 'Teenage Engineering', '#0b1210', '#1e3a31', '#9df5c9'],
    ['Black Glass', 'Ночной Режим', '#0a0f1a', '#1d2c48', '#9cc4ff'],
    ['Transparent', 'Kirin', '#12100b', '#3d3016', '#f0c674'],
    ['Static Bloom', 'Тишина', '#130b14', '#3c1d44', '#e6a7ff']
  ].map(([title, artist, a, b, ink]) => ({ title, artist, cover: coverData(title, a, b, ink) }));

  const days = {};
  const now = new Date();
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const bucket = { seconds: 0, plays: 0, tracks: {} };
    const count = 3 + ((i * 2) % 4);
    for (let j = 0; j < count; j += 1) {
      const source = tracks[(i * 3 + j * 2) % tracks.length];
      const seconds = 240 + ((i + 1) * (j + 2) * 137) % 1900;
      const plays = 1 + (j % 3);
      bucket.seconds += seconds;
      bucket.plays += plays;
      const id = `${source.title}-${i}-${j}`;
      bucket.tracks[id] = {
        id,
        title: source.title,
        artist: source.artist,
        cover: source.cover,
        source: 'demo',
        plays,
        seconds
      };
    }
    if (i === 4) bucket.seconds += 3600;
    if (i === 6) bucket.seconds += 1800;
    if (bucket.seconds) days[key] = bucket;
  }
  return { version: 1, days };
}

async function settle(win, ms = 700) {
  try {
    await win.webContents.executeJavaScript(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'
    );
  } catch {
    // страница ещё навигации
  }
  await wait(ms);
  try {
    win.webContents.invalidate();
  } catch {
    // старые сборки Electron
  }
  await wait(150);
}

async function capture(win, name) {
  await settle(win);
  const image = await win.capturePage();
  const file = path.join(OUT, name);
  fs.writeFileSync(file, image.toPNG());
  const size = image.getSize();
  log('shot', name, `${size.width}x${size.height}`);
  return { name, width: size.width, height: size.height };
}

async function waitFor(win, expression, timeout = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      if (await win.webContents.executeJavaScript(expression)) return true;
    } catch {
      // страница ещё перерисовывается
    }
    await wait(250);
  }
  return false;
}

async function goto(win, hash, ready = 'document.querySelector("#page > *")') {
  await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`);
  const ok = await waitFor(win, `location.hash === ${JSON.stringify(hash)} && !document.getElementById('auth').hidden && Boolean(${ready})`);
  await wait(1200);
  return ok;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await app.whenReady();

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    backgroundColor: '#000000',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });
  win.setContentSize(1440, 900);

  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    if (level >= 2) errors.push({ level, message: String(message).slice(0, 300), source: sourceId, line });
  });

  await win.loadURL(BASE);
  await wait(800);
  await win.webContents.executeJavaScript('localStorage.clear(); true');
  await win.webContents.reload();
  const authReady = await waitFor(
    win,
    `!document.getElementById('auth')?.hidden && Boolean(document.querySelector('#auth .auth-card'))`,
    20000
  );
  log('auth-ready', authReady);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  results.auth = await capture(win, '00-auth.png');

  const reg = await win.webContents.executeJavaScript(`(async () => {
    const login = 'shots' + Date.now();
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login, password: 'secret123', name: 'Nothing QA' })
    });
    const data = await res.json();
    if (!data.token) return { ok: false, data };
    localStorage.setItem('nothing.token', data.token);
    localStorage.setItem('nothing.listenStats', JSON.stringify(${JSON.stringify(statsSeed())}));
    localStorage.setItem('nothing.settings', JSON.stringify({ theme: 'nothing', amoled: true, migratedNothing: true, visualizer: true, crossfade: 6, font: 'nothing' }));
    localStorage.removeItem('nothing.mods');
    localStorage.removeItem('nothing.queue');
    localStorage.removeItem('nothing.positions');
    return { ok: true, login };
  })()`);
  log('register', JSON.stringify(reg));
  if (!reg.ok) throw new Error('register failed');

  await win.webContents.reload();
  const booted = await waitFor(win, `Boolean(document.querySelector('.greeting__hello, .home-page, #page > *'))`, 25000);
  log('booted', booted);
  await wait(2200);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  // Чистый плеер для скриншотов: очередь из прошлых запусков не должна влиять.
  await win.webContents.executeJavaScript(`(async () => {
    const { player } = await import('/js/player.js');
    player.queue = [];
    player.index = -1;
    player.order = [];
    player.orderPos = -1;
    player.context = { title: 'Сейчас играет' };
    localStorage.removeItem('nothing.queue');
    player.dispatchEvent(new CustomEvent('state'));
    player.dispatchEvent(new CustomEvent('track'));
    player.dispatchEvent(new CustomEvent('queue'));
    return true;
  })()`);
  await settle(win, 700);

  results.home = await capture(win, '01-home.png');

  // Настройки: оформление и моды
  await goto(win, '#/settings?tab=appearance', 'document.querySelector("[data-settings-panel=appearance]:not([hidden])")');
  await wait(900);
  results.appearance = await capture(win, '02-settings-appearance.png');
  await goto(win, '#/settings?tab=audio', 'document.querySelector("[data-settings-panel=audio]:not([hidden])")');
  await wait(700);
  results.audio = await capture(win, '02b-settings-audio.png');
  await win.webContents.executeJavaScript(`document.querySelector('[data-crossfade-card]')?.scrollIntoView({ block: 'center' }); true`);
  await settle(win, 600);
  results.audioFx = await capture(win, '02c-settings-crossfade.png');

  const catalogReady = await waitFor(win, 'document.querySelectorAll("[data-catalog-card]").length >= 13', 15000);
  await goto(win, '#/settings?tab=mods', 'document.querySelector("[data-settings-panel=mods]:not([hidden])")');
  await settle(win, 500);
  const scrollInfo = await win.webContents.executeJavaScript(`(() => {
    const main = document.querySelector('.main');
    const section = document.getElementById('modsSection');
    if (!main || !section) return { found: Boolean(section), main: Boolean(main) };
    const top = section.getBoundingClientRect().top + main.scrollTop - main.getBoundingClientRect().top;
    main.scrollTop = Math.max(0, top - 18);
    return { found: true, before: top, scrollTop: main.scrollTop, max: main.scrollHeight - main.clientHeight };
  })()`);
  await settle(win, 900);
  log('mods-scroll', JSON.stringify(scrollInfo));
  results.catalogCount = await win.webContents.executeJavaScript('document.querySelectorAll("[data-catalog-card]").length');
  results.catalogKinds = await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.mod-card__meta')).slice(0, 13).map((el) => el.textContent.trim())`);
  log('catalog', results.catalogCount, catalogReady);
  results.mods = await capture(win, '03-settings-mods.png');

  // Итоги со статистикой
  await goto(win, '#/stats', 'document.querySelector(".stats-page")');
  await wait(800);
  results.statsHero = await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.stat-hero__card')).map((el) => el.textContent.replace(/\\s+/g, ' ').trim())`);
  results.statsArtists = await win.webContents.executeJavaScript('document.querySelectorAll(".stat-artist").length');
  results.statsTracks = await win.webContents.executeJavaScript('document.querySelectorAll(".stat-track").length');
  results.statsChartDots = await win.webContents.executeJavaScript('document.querySelectorAll(".stat-chart .stat-dot.is-on").length');
  log('stats', JSON.stringify(results.statsHero), 'artists', results.statsArtists, 'tracks', results.statsTracks);
  results.stats = await capture(win, '04-stats.png');
  await win.webContents.executeJavaScript(`(() => { const m = document.querySelector('.main'); if (m) m.scrollTop = m.scrollHeight; return true; })()`);
  await settle(win, 800);
  results.statsBottom = await capture(win, '04b-stats-bottom.png');

  // Плеер: «Сейчас играет» с демо-треком
  const np = await win.webContents.executeJavaScript(`(async () => {
    const mod = await import('/js/player.js');
    const ui = await import('/js/player-ui.js');
    const track = {
      id: 'demo-nothing',
      title: 'Midnight Glyph',
      artist: 'Nothing',
      album: 'Nothing OS',
      duration: 245,
      source: 'demo',
      audio: '/api/health',
      cover: ${JSON.stringify(coverData('Nothing', '#0b0b0e', '#26262d', '#ffffff'))}
    };
    mod.player.queue = [track];
    mod.player.index = 0;
    mod.player.order = [0];
    mod.player.orderPos = 0;
    mod.player.context = { title: 'Сейчас играет' };
    mod.player.duration = 245;
    mod.player.dispatchEvent(new CustomEvent('track'));
    mod.player.dispatchEvent(new CustomEvent('state'));
    mod.player.dispatchEvent(new CustomEvent('time'));
    ui.openNowPlaying();
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { open: Boolean(document.querySelector('#nowPlaying:not([hidden])')), title: document.querySelector('#nowPlaying .now-playing__title')?.textContent || '' };
  })()`);
  log('now-playing', JSON.stringify(np));
  await settle(win, 1300);
  results.nowPlaying = await capture(win, '05-now-playing.png');
  await win.webContents.executeJavaScript(`(async () => { const ui = await import('/js/player-ui.js'); ui.closeNowPlaying(); return true; })()`);
  await settle(win, 500);

  // Мини-плеер 460×148
  await goto(win, '#/home');
  win.setContentSize(460, 148);
  await win.webContents.executeJavaScript(`(async () => { const ui = await import('/js/player-ui.js'); ui.setCompactMode(true); return true; })()`);
  await settle(win, 1100);
  results.compact = {
    bodyClass: await win.webContents.executeJavaScript('document.body.className'),
    shellDisplay: await win.webContents.executeJavaScript('getComputedStyle(document.querySelector(".shell")).display'),
    playerHeight: await win.webContents.executeJavaScript('document.querySelector(".player").getBoundingClientRect().height')
  };
  log('compact', JSON.stringify(results.compact));
  results.compactShot = await capture(win, '06-compact.png');

  // Возврат к обычному окну
  win.setContentSize(1440, 900);
  await win.webContents.executeJavaScript(`(async () => { const ui = await import('/js/player-ui.js'); ui.setCompactMode(false); return true; })()`);
  await settle(win, 900);

  // Установка мода из каталога
  await goto(win, '#/settings');
  const install = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const section = document.getElementById('modsSection');
    if (section) section.scrollIntoView({ block: 'start' });
    for (let i = 0; i < 40 && document.querySelectorAll('[data-catalog-card]').length < 13; i += 1) await sleep(250);
    const card = document.querySelector('[data-catalog-card="nothing-mono"]');
    if (!card) return { ok: false, cards: document.querySelectorAll('[data-catalog-card]').length };
    const button = card.querySelector('[data-catalog-install]');
    if (!button) return { ok: false, reason: 'no button' };
    button.click();
    for (let i = 0; i < 40; i += 1) {
      await sleep(250);
      if (document.querySelector('[data-mod-row="nothing-mono"]')) break;
    }
    const upload = document.querySelector('.upload-btn');
    let uploadBg = '';
    if (upload) {
      // Скрытое окно не тикает CSS-переходы — фиксируем целевое значение.
      const prev = upload.style.transition;
      upload.style.transition = 'none';
      uploadBg = getComputedStyle(upload).backgroundColor;
      upload.style.transition = prev;
    }
    return {
      ok: Boolean(document.querySelector('[data-mod-row="nothing-mono"]')),
      stored: JSON.parse(localStorage.getItem('nothing.mods') || '[]').map((m) => m.id),
      bodyClass: document.body.className,
      themeCss: (document.getElementById('nothing-mod-styles')?.textContent || '').includes('mod-theme-nothing-mono'),
      red: getComputedStyle(document.body).getPropertyValue('--nothing-red').trim(),
      uploadBg
    };
  })()`);
  log('install', JSON.stringify(install));
  results.install = install;
  await settle(win, 700);
  await win.webContents.executeJavaScript(`(() => {
    const row = document.querySelector('[data-mod-row="nothing-mono"]');
    if (!row) return false;
    const main = document.querySelector('.main');
    const top = row.getBoundingClientRect().top + main.scrollTop - main.getBoundingClientRect().top;
    main.scrollTop = Math.max(0, top - 90);
    return true;
  })()`);
  await settle(win, 900);
  results.installedShot = await capture(win, '07-mod-installed.png');

  // Удаление мода
  const removed = await win.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const row = document.querySelector('[data-mod-row="nothing-mono"]');
    const button = row && row.querySelector('[data-mod-remove]');
    if (button) button.click();
    await sleep(400);
    const yes = document.querySelector('.modal-backdrop [data-yes]');
    if (yes) yes.click();
    await sleep(1200);
    return {
      gone: !document.querySelector('[data-mod-row="nothing-mono"]'),
      stored: JSON.parse(localStorage.getItem('nothing.mods') || '[]').map((m) => m.id)
    };
  })()`);
  log('remove', JSON.stringify(removed));
  results.remove = removed;

  // Ставим все 13 модов из каталога и проверяем, что каждый файл читается.
  const modMatrix = await win.webContents.executeJavaScript(`(async () => {
    const { fetchModCatalog, installCatalogMod, mods } = await import('/js/mods.js');
    const items = await fetchModCatalog();
    const failed = [];
    for (const item of items) {
      try {
        await installCatalogMod(item);
      } catch (err) {
        failed.push({ id: item.id, error: String(err && err.message || err) });
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    const stored = JSON.parse(localStorage.getItem('nothing.mods') || '[]').map((m) => m.id);
    const themeClasses = Array.from(document.body.classList).filter((cls) => cls.startsWith('mod-theme-'));
    const cursorCss = (document.getElementById('nothing-mod-styles')?.textContent || '').includes('--nothing-mod-cursor');
    for (const item of items) mods.remove(item.id);
    return {
      total: items.length,
      installed: stored.length,
      ids: stored,
      failed,
      themeClasses,
      cursorCss,
      afterRemove: JSON.parse(localStorage.getItem('nothing.mods') || '[]').length
    };
  })()`);
  log('mod-matrix', JSON.stringify(modMatrix));
  results.modMatrix = modMatrix;

  results.errors = errors;
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2), 'utf8');
  log('RESULT', JSON.stringify({ shots: Object.keys(results).filter((k) => String(k).match(/shot|home|auth|stats|mods|appearance|nowPlaying|compact$/)).length, errors: errors.length, catalog: results.catalogCount, install: install.ok, remove: removed.gone }));
  if (errors.length) log('ERRORS', JSON.stringify(errors.slice(0, 12), null, 2));

  win.destroy();
  app.quit();
}

app.on('window-all-closed', () => app.quit());
main().catch((err) => {
  console.error('[shots] FATAL', err && err.stack || err);
  try {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'fatal.json'), JSON.stringify({ message: String(err && err.message || err), errors }, null, 2));
  } catch {}
  app.exit(1);
});
