'use strict';

const crypto = require('crypto');
const express = require('express');
const { escapeHtml, fetchJson, randomToken } = require('./util');

const states = new Map();
const STATE_TTL = 10 * 60 * 1000;

const LOGIN_PAGES = {
  deezer: 'https://connect.deezer.com/fr/user/login.php',
  spotify: 'https://accounts.spotify.com/login',
  yandex: 'https://passport.yandex.ru/auth?retpath=https%3A%2F%2Fmusic.yandex.ru',
  vk: 'https://vk.com/login',
  youtube: 'https://accounts.google.com/'
};

const PROVIDERS = {
  deezer: {
    label: 'Deezer',
    accent: '#a238ff',
    authorize: 'https://connect.deezer.com/oauth/auth.php',
    token: 'https://connect.deezer.com/oauth/access_token.php',
    scope: 'basic_access,email,offline_access',
    tokenAuth: 'body',
    tokenParams: { output: 'json' },
    authorizeParams: { response_type: 'code' },
    profile: async (tokens) => {
      const me = await fetchJson(
        `https://api.deezer.com/user/me?access_token=${encodeURIComponent(tokens.access_token)}`
      );
      return {
        name: me.name || 'Deezer',
        account: me.email || (me.id ? `ID ${me.id}` : '')
      };
    }
  },
  spotify: {
    label: 'Spotify',
    accent: '#1ed760',
    authorize: 'https://accounts.spotify.com/authorize',
    token: 'https://accounts.spotify.com/api/token',
    scope: 'user-read-email user-read-private playlist-read-private',
    tokenAuth: 'basic',
    profile: async (tokens) => {
      const me = await fetchJson('https://api.spotify.com/v1/me', {
        headers: { authorization: `Bearer ${tokens.access_token}` }
      });
      return {
        name: me.display_name || me.email || 'Spotify',
        account: me.email || me.id || ''
      };
    }
  },
  yandex: {
    label: 'Яндекс Музыка',
    accent: '#ffcc00',
    authorize: 'https://oauth.yandex.ru/authorize',
    token: 'https://oauth.yandex.ru/token',
    scope: '',
    tokenAuth: 'body',
    profile: async (tokens) => {
      const info = await fetchJson('https://login.yandex.ru/info?format=json', {
        headers: { authorization: `OAuth ${tokens.access_token}` }
      });
      return {
        name: info.display_name || info.real_name || info.login || 'Яндекс',
        account: info.default_email || info.login || ''
      };
    }
  },
  vk: {
    label: 'VK Музыка',
    accent: '#0077ff',
    authorize: 'https://oauth.vk.com/authorize',
    token: 'https://oauth.vk.com/access_token',
    scope: 'email',
    tokenAuth: 'query',
    authorizeParams: { response_type: 'code', v: '5.131' },
    profile: async (tokens) => {
      const data = await fetchJson(
        `https://api.vk.com/method/users.get?access_token=${encodeURIComponent(
          tokens.access_token
        )}&fields=screen_name,photo_100&v=5.131`
      );
      const user = (data.response && data.response[0]) || {};
      const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || 'VK';
      return { name, account: user.screen_name ? `@${user.screen_name}` : '' };
    }
  },
  youtube: {
    label: 'YouTube Music',
    accent: '#ff0033',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/youtube.readonly openid email profile',
    tokenAuth: 'body',
    authorizeParams: { access_type: 'offline', prompt: 'consent' },
    profile: async (tokens) => {
      const info = await fetchJson('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { authorization: `Bearer ${tokens.access_token}` }
      });
      return {
        name: info.name || info.email || 'YouTube',
        account: info.email || ''
      };
    }
  }
};

function publicBase(config) {
  if (config.publicBaseUrl) return String(config.publicBaseUrl).replace(/\/$/, '');
  return `http://127.0.0.1:${config.port || 45871}`;
}

function redirectUriFor(config, provider) {
  const oauth = (config.oauth && config.oauth[provider]) || {};
  if (oauth.redirectUri) return oauth.redirectUri;
  if (provider === 'youtube' && config.google && config.google.redirectUri) {
    return config.google.redirectUri;
  }
  return `${publicBase(config)}/api/integrations/${provider}/callback`;
}

function credentialsFor(config, provider) {
  const oauth = (config.oauth && config.oauth[provider]) || {};
  const google = config.google || {};
  const clientId = oauth.clientId || (provider === 'youtube' ? google.clientId : '') || '';
  const clientSecret = oauth.clientSecret || (provider === 'youtube' ? google.clientSecret : '') || '';
  return { clientId, clientSecret };
}

function providerConfigured(config, provider) {
  if (!PROVIDERS[provider]) return false;
  const { clientId, clientSecret } = credentialsFor(config, provider);
  return Boolean(clientId && clientSecret);
}

function connectedInfo(integrations, provider) {
  const ints = integrations || {};
  const access = ints[`${provider}AccessToken`] || '';
  const refresh = ints[`${provider}RefreshToken`] || '';
  const legacyTokens = {
    yandex: ints.yandexToken,
    vk: ints.vkToken,
    spotify: ints.spotifyClientId && ints.spotifyClientSecret,
    youtube: ints.youtubeApiKey
  };
  const connected = Boolean(access || refresh || legacyTokens[provider]);
  return {
    connected,
    account: ints[`${provider}Account`] || '',
    name: ints[`${provider}Name`] || '',
    since: ints[`${provider}ConnectedAt`] || 0
  };
}

function cleanupStates() {
  const cutoff = Date.now() - STATE_TTL;
  for (const [key, entry] of states) {
    if (entry.createdAt < cutoff) states.delete(key);
  }
}

async function exchangeCode(config, providerKey, code, verifier) {
  const provider = PROVIDERS[providerKey];
  const { clientId, clientSecret } = credentialsFor(config, providerKey);
  const redirectUri = redirectUriFor(config, providerKey);
  const params = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret
  };
  if (verifier) params.code_verifier = verifier;
  if (provider.tokenParams) {
    for (const [name, value] of Object.entries(provider.tokenParams)) params[name] = value;
  }

  let response;
  if (provider.tokenAuth === 'query') {
    const query = new URLSearchParams(params);
    response = await fetch(`${provider.token}?${query.toString()}`, {
      headers: { accept: 'application/json' }
    });
  } else {
    const headers = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
    if (provider.tokenAuth === 'basic') {
      headers.authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
      delete params.client_id;
      delete params.client_secret;
    }
    response = await fetch(provider.token, {
      method: 'POST',
      headers,
      body: new URLSearchParams(params)
    });
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!response.ok || !data || !data.access_token) {
    const detail = (data && (data.error_description || data.error || data.raw)) || `HTTP ${response.status}`;
    throw new Error(String(detail).slice(0, 240));
  }
  data.client_id = clientId;
  return data;
}

async function refreshAccessToken(config, integrations, providerKey) {
  const provider = PROVIDERS[providerKey];
  if (!provider) return '';
  const ints = integrations || {};
  const refreshToken = ints[`${providerKey}RefreshToken`];
  if (!refreshToken) return ints[`${providerKey}AccessToken`] || '';
  const { clientId, clientSecret } = credentialsFor(config, providerKey);
  if (!clientId || !clientSecret) return ints[`${providerKey}AccessToken`] || '';

  const params = {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret
  };
  if (provider.tokenParams) {
    for (const [name, value] of Object.entries(provider.tokenParams)) params[name] = value;
  }
  try {
    const headers = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
    if (provider.tokenAuth === 'basic') {
      headers.authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
      delete params.client_id;
      delete params.client_secret;
    }
    const response = await fetch(provider.token, {
      method: 'POST',
      headers,
      body: new URLSearchParams(params)
    });
    if (!response.ok) return ints[`${providerKey}AccessToken`] || '';
    const data = await response.json();
    if (!data.access_token) return ints[`${providerKey}AccessToken`] || '';
    ints[`${providerKey}AccessToken`] = data.access_token;
    if (data.refresh_token) ints[`${providerKey}RefreshToken`] = data.refresh_token;
    const seconds = Number(data.expires_in) || 3600;
    ints[`${providerKey}ExpiresAt`] = Date.now() + seconds * 1000;
    return data.access_token;
  } catch {
    return ints[`${providerKey}AccessToken`] || '';
  }
}

async function ensureAccessToken(ctx, providerKey) {
  const ints = (ctx && ctx.integrations) || {};
  const token = ints[`${providerKey}AccessToken`] || '';
  const expiresAt = Number(ints[`${providerKey}ExpiresAt`]) || 0;
  if (token && (!expiresAt || expiresAt > Date.now() + 60 * 1000)) return token;
  if (ints[`${providerKey}RefreshToken`] && ctx && ctx.config) {
    const refreshed = await refreshAccessToken(ctx.config, ints, providerKey);
    if (refreshed) return refreshed;
  }
  return token;
}

function integrationStore(integrations, providerKey, tokens, profile) {
  const prefix = providerKey;
  integrations[`${prefix}AccessToken`] = tokens.access_token;
  if (tokens.refresh_token) integrations[`${prefix}RefreshToken`] = tokens.refresh_token;
  const seconds = Number(tokens.expires_in) || 0;
  if (seconds) integrations[`${prefix}ExpiresAt`] = Date.now() + seconds * 1000;
  integrations[`${prefix}Name`] = profile.name || '';
  integrations[`${prefix}Account`] = profile.account || '';
  integrations[`${prefix}ConnectedAt`] = Date.now();
}

function callbackPage(title, message, ok = true) {
  const accent = ok ? '#39d98a' : '#ff5d73';
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(
    title
  )}</title><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#f4f4f5;font-family:"Segoe UI",system-ui,sans-serif;padding:24px}
    .card{max-width:460px;width:100%;background:rgba(24,24,27,.72);border:1px solid rgba(255,255,255,.08);border-radius:22px;padding:40px;text-align:center;box-shadow:0 30px 80px rgba(0,0,0,.5)}
    .dot{width:54px;height:54px;border-radius:16px;margin:0 auto 22px;background:linear-gradient(135deg,${accent},#7c3aed);display:grid;place-items:center;font-size:26px;color:#0b0b0e;font-weight:700}
    h1{font-size:22px;margin:0 0 12px;letter-spacing:-.02em}p{color:#a1a1aa;line-height:1.6;margin:0;font-size:14px}
    .hint{margin-top:24px;font-size:12px;color:#71717a}
  </style></head><body><div class="card"><div class="dot">${ok ? '✓' : '!'}</div><h1>${escapeHtml(
    title
  )}</h1><p>${escapeHtml(message)}</p>
  <p class="hint">Можно закрыть окно и вернуться в Nothing.</p></div></body></html>`;
}

function createIntegrationsRouter({ store, config }) {
  const router = express.Router();

  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Требуется вход' });
    next();
  }

  router.get('/status', requireUser, (req, res) => {
    const ud = store.userData(req.user.id);
    const out = {};
    for (const key of Object.keys(PROVIDERS)) {
      const info = connectedInfo(ud.integrations, key);
      out[key] = {
        ...info,
        configured: providerConfigured(config, key),
        label: PROVIDERS[key].label,
        accent: PROVIDERS[key].accent
      };
    }
    res.json({ providers: out });
  });

  router.post('/:provider/start', requireUser, (req, res) => {
    const key = String(req.params.provider || '');
    const provider = PROVIDERS[key];
    if (!provider) return res.status(404).json({ error: 'Неизвестный сервис' });
    if (!providerConfigured(config, key)) {
      return res.json({
        url: LOGIN_PAGES[key],
        state: '',
        provider: key,
        mode: 'external',
        configured: false
      });
    }
    cleanupStates();

    const state = randomToken(24);
    const entry = { provider: key, userId: req.user.id, createdAt: Date.now(), status: 'pending' };
    if (provider.pkce) {
      entry.verifier = randomToken(48);
      entry.challenge = crypto.createHash('sha256').update(entry.verifier).digest('base64url');
    }
    states.set(state, entry);

    const { clientId } = credentialsFor(config, key);
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUriFor(config, key),
      response_type: 'code',
      state
    });
    if (provider.scope) params.set('scope', provider.scope);
    if (entry.challenge) {
      params.set('code_challenge', entry.challenge);
      params.set('code_challenge_method', 'S256');
    }
    for (const [name, value] of Object.entries(provider.authorizeParams || {})) {
      params.set(name, value);
    }
    res.json({
      url: `${provider.authorize}?${params.toString()}`,
      state,
      provider: key
    });
  });

  router.get('/:provider/status', requireUser, (req, res) => {
    const state = String(req.query.state || '');
    const entry = states.get(state);
    if (!entry) return res.status(404).json({ error: 'Состояние не найдено' });
    if (entry.userId !== req.user.id) return res.status(403).json({ error: 'Чужой запрос' });
    if (entry.status === 'done') {
      return res.json({ status: 'done', provider: entry.provider });
    }
    if (entry.status === 'error') {
      return res.json({ status: 'error', error: entry.error });
    }
    res.json({ status: 'pending' });
  });

  router.post('/:provider/disconnect', requireUser, (req, res) => {
    const key = String(req.params.provider || '');
    if (!PROVIDERS[key]) return res.status(404).json({ error: 'Неизвестный сервис' });
    const ud = store.userData(req.user.id);
    for (const field of [
      'AccessToken',
      'RefreshToken',
      'ExpiresAt',
      'Name',
      'Account',
      'ConnectedAt'
    ]) {
      delete ud.integrations[`${key}${field}`];
    }
    if (key === 'yandex') delete ud.integrations.yandexToken;
    if (key === 'vk') delete ud.integrations.vkToken;
    store.save();
    res.json({ ok: true });
  });

  router.get('/:provider/callback', async (req, res) => {
    await completeIntegrationCallback({ store, config, req, res });
  });

  return router;
}

function pendingIntegrationState(state) {
  const entry = states.get(String(state || ''));
  if (!entry) return null;
  return entry;
}

async function completeIntegrationCallback({ store, config, req, res }) {
  const state = String(req.query.state || '');
  const entry = pendingIntegrationState(state);
  if (!entry) {
    return res.status(400).send(callbackPage('Не удалось войти', 'Сессия входа истекла. Попробуйте снова.', false));
  }
  const key = entry.provider;
  const provider = PROVIDERS[key];

  const fail = (message) => {
    entry.status = 'error';
    entry.error = message;
    res.status(400).send(callbackPage('Не удалось войти', message, false));
  };

  if (!provider) return fail('Неизвестный сервис.');
  if (req.query.error) {
    return fail(String(req.query.error_description || req.query.error).slice(0, 200));
  }
  const code = String(req.query.code || '');
  if (!code) return fail('Сервис не вернул код авторизации.');

  const user = store.findUserById(entry.userId);
  if (!user) return fail('Пользователь не найден.');

  try {
    const tokens = await exchangeCode(config, key, code, entry.verifier);
    let profile = { name: provider.label, account: '' };
    try {
      profile = await provider.profile(tokens);
    } catch {
      // profile is optional, tokens were obtained
    }
    const ud = store.userData(user.id);
    integrationStore(ud.integrations, key, tokens, profile);
    store.save();
    entry.status = 'done';
    entry.profile = profile;
    res.send(
      callbackPage(
        'Аккаунт подключён',
        `${provider.label}: ${profile.name || 'вход выполнен'}. Возвращайтесь в Nothing — сервис уже доступен.`
      )
    );
  } catch (err) {
    console.error('[integration]', key, err.message);
    fail(`Ошибка входа: ${err.message}`);
  }
}

module.exports = {
  PROVIDERS,
  completeIntegrationCallback,
  connectedInfo,
  createIntegrationsRouter,
  credentialsFor,
  ensureAccessToken,
  pendingIntegrationState,
  providerConfigured,
  redirectUriFor,
  refreshAccessToken
};
