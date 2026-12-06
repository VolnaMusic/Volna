'use strict';

const fs = require('fs');
const path = require('path');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function loadConfig() {
  const candidates = [];
  if (process.env.VOLNA_CONFIG) candidates.push(process.env.VOLNA_CONFIG);
  candidates.push(path.join(__dirname, '..', 'config.json'));
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'config.json'));

  let file = null;
  for (const candidate of candidates) {
    const parsed = readJson(candidate);
    if (parsed) {
      file = parsed;
      break;
    }
  }

  const base = {
    port: Number(process.env.PORT) || 45871,
    host: process.env.VOLNA_HOST || '127.0.0.1',
    google: { clientId: '', clientSecret: '', redirectUri: '' },
    github: { clientId: '', clientSecret: '', redirectUri: '' },
    yandex: { clientId: '', clientSecret: '', redirectUri: '' },
    proxy: { enabled: true },
    network: { host: '127.0.0.1', allowLan: false },
    updates: { owner: '', repo: '', url: '', autoCheck: true },
    integrations: {},
    oauth: {}
  };
  const cfg = {
    ...base,
    ...(file || {}),
    google: { ...base.google, ...((file && file.google) || {}) },
    github: { ...base.github, ...((file && file.github) || {}) },
    yandex: { ...base.yandex, ...((file && file.yandex) || {}) },
    proxy: { ...base.proxy, ...((file && file.proxy) || {}) },
    network: { ...base.network, ...((file && file.network) || {}) },
    updates: { ...base.updates, ...((file && file.updates) || {}) },
    integrations: { ...base.integrations, ...((file && file.integrations) || {}) },
    oauth: { ...((file && file.oauth) || {}) }
  };
  for (const [provider, value] of Object.entries(cfg.oauth)) {
    cfg.oauth[provider] = { clientId: '', clientSecret: '', redirectUri: '', ...(value || {}) };
  }

  if (!cfg.google.redirectUri) {
    cfg.google.redirectUri = `http://127.0.0.1:${cfg.port}/api/auth/google/callback`;
  }
  if (!cfg.github.redirectUri) {
    cfg.github.redirectUri = `http://127.0.0.1:${cfg.port}/api/auth/github/callback`;
  }
  // Вход через Яндекс ID использует отдельное приложение и не переиспользует
  // ключи из oauth.yandex, которые нужны только для Яндекс Музыки.
  if (!cfg.yandex.redirectUri) {
    cfg.yandex.redirectUri = `http://127.0.0.1:${cfg.port}/api/auth/yandex/callback`;
  }
  if (process.env.GOOGLE_CLIENT_ID) cfg.google.clientId = process.env.GOOGLE_CLIENT_ID;
  if (process.env.GOOGLE_CLIENT_SECRET) cfg.google.clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (process.env.GOOGLE_REDIRECT_URI) cfg.google.redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (process.env.GITHUB_CLIENT_ID) cfg.github.clientId = process.env.GITHUB_CLIENT_ID;
  if (process.env.GITHUB_CLIENT_SECRET) cfg.github.clientSecret = process.env.GITHUB_CLIENT_SECRET;
  if (process.env.GITHUB_REDIRECT_URI) cfg.github.redirectUri = process.env.GITHUB_REDIRECT_URI;
  if (process.env.YANDEX_ID_CLIENT_ID) cfg.yandex.clientId = process.env.YANDEX_ID_CLIENT_ID;
  if (process.env.YANDEX_ID_CLIENT_SECRET) cfg.yandex.clientSecret = process.env.YANDEX_ID_CLIENT_SECRET;
  if (process.env.YANDEX_ID_REDIRECT_URI) cfg.yandex.redirectUri = process.env.YANDEX_ID_REDIRECT_URI;
  if (process.env.VOLNA_HOST) cfg.host = process.env.VOLNA_HOST;
  if (process.env.VOLNA_NETWORK_HOST) cfg.network.host = process.env.VOLNA_NETWORK_HOST;
  if (process.env.VOLNA_ALLOW_LAN === 'true' || process.env.VOLNA_ALLOW_LAN === '1') {
    cfg.network.allowLan = true;
    cfg.network.host = '0.0.0.0';
  }
  if (process.env.VOLNA_UPDATE_URL) cfg.updates.url = process.env.VOLNA_UPDATE_URL;
  if (process.env.GITHUB_OWNER) cfg.updates.owner = process.env.GITHUB_OWNER;
  if (process.env.GITHUB_REPO) cfg.updates.repo = process.env.GITHUB_REPO;
  if (process.env.VOLNA_AUTO_UPDATE === 'false') cfg.updates.autoCheck = false;
  for (const key of Object.keys(cfg.integrations)) {
    const envKey = key.replace(/[A-Z]/g, (m) => '_' + m).toUpperCase();
    if (process.env[envKey]) cfg.integrations[key] = process.env[envKey];
  }
  for (const provider of Object.keys(cfg.oauth)) {
    const prefix = provider.toUpperCase();
    if (process.env[`${prefix}_CLIENT_ID`]) cfg.oauth[provider].clientId = process.env[`${prefix}_CLIENT_ID`];
    if (process.env[`${prefix}_CLIENT_SECRET`]) cfg.oauth[provider].clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
    if (process.env[`${prefix}_REDIRECT_URI`]) cfg.oauth[provider].redirectUri = process.env[`${prefix}_REDIRECT_URI`];
  }

  return cfg;
}

module.exports = { loadConfig };
