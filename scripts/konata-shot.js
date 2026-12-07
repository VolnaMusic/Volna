'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const BASE = process.env.VOLNA_SMOKE_URL || 'http://127.0.0.1:45871';
const OUT = process.env.KONATA_SHOT_DIR || path.join(__dirname, '..', 'tmp-shots');

app.disableHardwareAcceleration();

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  await app.whenReady();
  fs.mkdirSync(OUT, { recursive: true });

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  const errors = [];
  win.webContents.on('console-message', (event, level, message) => {
    if (level >= 2) errors.push(message);
  });

  await win.loadURL(BASE);
  await wait(2000);

  const reg = await win.webContents.executeJavaScript(`(async () => {
    const login = 'konata' + Date.now();
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login, password: 'secret123', name: 'Konata' })
    });
    const data = await res.json();
    if (!data.token) return { ok: false, data };
    localStorage.setItem('volna.token', data.token);
    const current = JSON.parse(localStorage.getItem('volna.settings') || '{}');
    localStorage.setItem('volna.settings', JSON.stringify({ ...current, theme: 'konata', coverBackground: false }));
    return { ok: true, login };
  })()`);
  console.log('register', JSON.stringify(reg));
  if (!reg.ok) throw new Error('register failed');

  await win.webContents.reload();
  await wait(4000);
  win.showInactive();
  await wait(800);

  const home = await win.webContents.executeJavaScript(`(() => ({
    hash: location.hash,
    body: document.body.className,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    greeting: Boolean(document.querySelector('.greeting__hello')),
    mascot: getComputedStyle(document.querySelector('.greeting'), '::after').backgroundImage,
    themeCards: document.querySelectorAll('.theme-card').length,
    konataCard: Boolean(document.querySelector('[data-theme="konata"]')),
    activeTheme: (document.querySelector('.theme-card.active') || {}).textContent || ''
  }))()`);
  console.log('home', JSON.stringify(home, null, 2));
  fs.writeFileSync(path.join(OUT, 'konata-home.png'), (await win.webContents.capturePage()).toPNG());

  await win.webContents.executeJavaScript(`location.hash = '#/settings?tab=appearance'`);
  await wait(2200);
  if (typeof win.webContents.invalidate === 'function') win.webContents.invalidate();
  await wait(500);
  const settings = await win.webContents.executeJavaScript(`(() => ({
    hash: location.hash,
    title: (document.querySelector('.settings-title') || {}).textContent || '',
    cards: document.querySelectorAll('.theme-card').length,
    active: (document.querySelector('.theme-card.active') || {}).textContent || '',
    starDot: getComputedStyle(document.querySelector('[data-theme="konata"] .theme-dot')).clipPath
  }))()`);
  console.log('settings', JSON.stringify(settings, null, 2));
  fs.writeFileSync(path.join(OUT, 'konata-settings.png'), (await win.webContents.capturePage()).toPNG());

  await win.webContents.executeJavaScript(`location.hash = '#/wave'`);
  await wait(2600);
  fs.writeFileSync(path.join(OUT, 'konata-wave.png'), (await win.webContents.capturePage()).toPNG());

  console.log('errors', JSON.stringify(errors));
  app.quit();
}

run().catch((err) => {
  console.error(err);
  app.quit();
});
