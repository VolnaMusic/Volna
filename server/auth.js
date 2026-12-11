'use strict';

const crypto = require('crypto');
const express = require('express');
const { hashPassword, randomToken, verifyPassword } = require('./util');

const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const oauthStates = new Map();

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    login: user.login,
    nickname: user.login,
    name: user.name || user.login,
    email: user.email || '',
    avatar: user.avatar || '',
    status: user.status || '',
    provider: user.provider || 'local',
    google: Boolean(user.googleId),
    github: Boolean(user.githubId),
    yandex: Boolean(user.yandexId),
    role: user.role || 'user',
    owner: user.role === 'owner',
    // `verified` сохраняем для совместимости: это историческая галочка владельца.
    verified: Boolean(user.verified || user.role === 'owner'),
    username: user.username || user.login,
    bio: user.bio || '',
    birthDate: user.birthDate || '',
    gender: user.gender || '',
    moderationVerified: Boolean(user.moderationVerified),
    ownerVerified: Boolean(user.ownerVerified || user.verified || user.role === 'owner'),
    verificationStatus: user.verificationStatus || (user.moderationVerified ? 'approved' : (user.verified ? 'owner' : 'none')),
    verificationRequestType: user.verificationRequestType || '',
    verificationRequestedAt: user.verificationRequestedAt || 0,
    verificationReviewedAt: user.verificationReviewedAt || 0,
    verificationNote: user.verificationNote || '',
    moderationNote: user.moderationNote || '',
    createdAt: user.createdAt
  };
}

function createSession(store, userId) {
  const token = randomToken(36);
  store.data.sessions[token] = { userId, exp: Date.now() + SESSION_TTL };
  store.save();
  return token;
}

function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\s*)volna_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function attachUser(store) {
  return (req, res, next) => {
    const token = readToken(req);
    req.token = token;
    if (token) {
      const session = store.data.sessions[token];
      if (session && session.exp > Date.now()) {
        const user = store.findUserById(session.userId);
        if (user && !user.banned) {
          req.user = user;
          req.ud = store.userData(user.id);
        }
      } else if (session) {
        delete store.data.sessions[token];
        store.save();
      }
    }
    next();
  };
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Требуется вход' });
  next();
}

function setCookie(res, token) {
  const maxAge = Math.floor(SESSION_TTL / 1000);
  res.setHeader(
    'Set-Cookie',
    `volna_session=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`
  );
}

function clearCookie(res) {
  res.setHeader('Set-Cookie', 'volna_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
}

function safeMessage(value, max = 200) {
  return String(value == null ? '' : value).replace(/[<>&]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function page(title, message, accent = '#d71921') {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${title}</title>
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#f4f4f5;font-family:"Segoe UI",system-ui,sans-serif;padding:24px}
    .card{max-width:460px;width:100%;background:rgba(24,24,27,.7);border:1px solid rgba(255,255,255,.08);border-radius:22px;padding:40px;text-align:center;box-shadow:0 30px 80px rgba(0,0,0,.5)}
    .dot{width:56px;height:56px;border-radius:16px;margin:0 auto 22px;border:1px solid rgba(255,255,255,.16);background-color:${accent};background-image:radial-gradient(circle at 50% 50%,rgba(0,0,0,.55) 1.7px,transparent 2px);background-size:8px 8px;box-shadow:0 12px 40px rgba(0,0,0,.45)}
    h1{font-size:22px;margin:0 0 12px;letter-spacing:-.02em}p{color:#a1a1aa;line-height:1.6;margin:0;font-size:14px}
    .hint{margin-top:24px;font-size:12px;color:#71717a}
  </style></head><body><div class="card"><div class="dot"></div><h1>${title}</h1><p>${message}</p>
  <p class="hint">Окно можно закрыть и вернуться в Nothing.</p></div></body></html>`;
}

function createAuthRouter({ store, config }) {
  const router = express.Router();

  router.post('/register', (req, res) => {
    const login = String((req.body && req.body.login) || '').trim();
    const password = String((req.body && req.body.password) || '');
    const name = String((req.body && req.body.name) || '').trim();
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();

    if (!/^[a-zA-Zа-яА-Я0-9_.@-]{3,32}$/.test(login)) {
      return res.status(400).json({ error: 'Логин: 3–32 символа, буквы, цифры, _ . -' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return res.status(400).json({ error: 'Некорректный e-mail' });
    }
    if (store.findUserByLogin(login)) return res.status(409).json({ error: 'Такой логин уже занят' });
    if (email && store.data.users.some((u) => u.email === email)) {
      return res.status(409).json({ error: 'Этот e-mail уже используется' });
    }

    const user = {
      id: crypto.randomUUID(),
      login,
      name: name || login,
      email,
      provider: 'local',
      pass: hashPassword(password),
      createdAt: Date.now()
    };
    store.data.users.push(user);
    store.userData(user.id);
    const token = createSession(store, user.id);
    setCookie(res, token);
    res.json({ token, user: publicUser(user) });
  });

  router.post('/login', (req, res) => {
    const login = String((req.body && req.body.login) || '').trim();
    const password = String((req.body && req.body.password) || '');
    const user = store.findUserByLogin(login);
    if (!user || !verifyPassword(password, user.pass)) {
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }
    if (user.banned) return res.status(403).json({ error: 'Этот аккаунт заблокирован на сервере' });
    const token = createSession(store, user.id);
    setCookie(res, token);
    res.json({ token, user: publicUser(user) });
  });

  router.post('/logout', (req, res) => {
    if (req.token) {
      delete store.data.sessions[req.token];
      store.save();
    }
    clearCookie(res);
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Не авторизован' });
    const ud = store.userData(req.user.id);
    res.json({
      user: publicUser(req.user),
      settings: ud.settings,
      integrations: maskIntegrations(ud.integrations),
      stats: publicStats(ud)
    });
  });

  function createOAuthState() {
    const state = randomToken(24);
    oauthStates.set(state, { createdAt: Date.now(), status: 'pending' });
    setTimeout(() => oauthStates.delete(state), 10 * 60 * 1000);
    return state;
  }

  function oauthStatus(req, res) {
    const state = String(req.query.state || '');
    const entry = oauthStates.get(state);
    if (!entry) return res.status(404).json({ error: 'Состояние не найдено' });
    if (entry.status === 'done') {
      oauthStates.delete(state);
      return res.json({ status: 'done', token: entry.token, user: entry.user });
    }
    if (entry.status === 'error') {
      oauthStates.delete(state);
      return res.json({ status: 'error', error: entry.error });
    }
    res.json({ status: 'pending' });
  }

  router.get('/google/start', (req, res) => {
    const { clientId } = config.google;
    if (!clientId) return res.status(400).json({ error: 'Google OAuth не настроен в config.json' });
    const state = createOAuthState();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: config.google.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      access_type: 'offline',
      prompt: 'select_account'
    });
    res.json({
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      state
    });
  });

  router.get('/google/status', oauthStatus);

  router.get('/google/callback', async (req, res) => {
    const { completeIntegrationCallback, pendingIntegrationState } = require('./integrations');
    if (pendingIntegrationState(req.query.state)) {
      return completeIntegrationCallback({ store, config, req, res });
    }
    const state = String(req.query.state || '');
    const code = String(req.query.code || '');
    const entry = oauthStates.get(state);
    const fail = (message) => {
      if (entry) {
        entry.status = 'error';
        entry.error = message;
      }
      res.status(400).send(page('Не удалось войти', message));
    };

    if (!entry) return fail('Сессия авторизации истекла. Попробуйте снова.');
    if (!code) return fail('Google не вернул код авторизации.');

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: config.google.clientId,
          client_secret: config.google.clientSecret,
          redirect_uri: config.google.redirectUri,
          grant_type: 'authorization_code'
        })
      });
      if (!tokenRes.ok) {
        const detail = await tokenRes.text();
        throw new Error(`Google token: ${detail.slice(0, 200)}`);
      }
      const tokens = await tokenRes.json();
      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { authorization: `Bearer ${tokens.access_token}` }
      });
      if (!infoRes.ok) throw new Error('Не удалось получить профиль Google');
      const info = await infoRes.json();

      let user = store.data.users.find(
        (u) => u.googleId === info.sub || (info.email && u.email === info.email)
      );
      if (!user) {
        const baseLogin = (info.email ? info.email.split('@')[0] : 'google_user').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 20) || 'google_user';
        let login = baseLogin;
        let counter = 1;
        while (store.findUserByLogin(login)) {
          login = `${baseLogin}${counter += 1}`;
        }
        user = {
          id: crypto.randomUUID(),
          login,
          name: info.name || login,
          email: info.email || '',
          avatar: info.picture || '',
          googleId: info.sub,
          provider: 'google',
          createdAt: Date.now()
        };
        store.data.users.push(user);
        store.userData(user.id);
      } else {
        user.googleId = user.googleId || info.sub;
        user.avatar = info.picture || user.avatar;
        user.provider = 'google';
        if (!user.name && info.name) user.name = info.name;
      }
      if (user.banned) return fail('Этот аккаунт заблокирован на сервере');
      store.save();

      const token = createSession(store, user.id);
      entry.status = 'done';
      entry.token = token;
      entry.user = publicUser(user);
      setCookie(res, token);
      res.send(
        page(
          'Вход выполнен',
          'Nothing распознала ваш аккаунт Google. Возвращайтесь в приложение — всё готово.'
        )
      );
    } catch (err) {
      console.error('[oauth]', err.message);
      fail('Ошибка авторизации Google. Проверьте настройки OAuth.');
    }
  });

  router.get('/github/start', (req, res) => {
    const { clientId, redirectUri } = config.github;
    if (!clientId) return res.status(400).json({ error: 'GitHub OAuth не настроен в config.json' });
    const state = createOAuthState();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'read:user user:email',
      state,
      allow_signup: 'true'
    });
    res.json({
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
      state
    });
  });

  router.get('/github/status', oauthStatus);

  router.get('/github/callback', async (req, res) => {
    const state = String(req.query.state || '');
    const code = String(req.query.code || '');
    const entry = oauthStates.get(state);
    const fail = (message) => {
      if (entry) {
        entry.status = 'error';
        entry.error = message;
      }
      res.status(400).send(page('Не удалось войти', message));
    };

    if (!entry) return fail('Сессия авторизации истекла. Попробуйте снова.');
    if (!code) return fail('GitHub не вернул код авторизации.');

    try {
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': 'Nothing'
        },
        body: new URLSearchParams({
          client_id: config.github.clientId,
          client_secret: config.github.clientSecret,
          redirect_uri: config.github.redirectUri,
          code,
          grant_type: 'authorization_code'
        })
      });
      if (!tokenRes.ok) {
        const detail = await tokenRes.text();
        throw new Error(`GitHub token: ${detail.slice(0, 200)}`);
      }
      const tokens = await tokenRes.json();
      if (!tokens.access_token) throw new Error('GitHub не вернул токен доступа.');

      const headers = {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${tokens.access_token}`,
        'user-agent': 'Nothing'
      };
      const infoRes = await fetch('https://api.github.com/user', { headers });
      if (!infoRes.ok) throw new Error('Не удалось получить профиль GitHub');
      const info = await infoRes.json();

      let email = String(info.email || '').toLowerCase();
      if (!email) {
        try {
          const emailsRes = await fetch('https://api.github.com/user/emails', { headers });
          if (emailsRes.ok) {
            const emails = await emailsRes.json();
            const primary = emails.find((item) => item.primary && item.verified)
              || emails.find((item) => item.verified)
              || emails[0];
            if (primary && primary.email) email = String(primary.email).toLowerCase();
          }
        } catch {
          // e-mail в GitHub необязателен — продолжаем без него
        }
      }

      const githubId = String(info.id);
      let user = store.data.users.find(
        (u) => u.githubId === githubId || (email && u.email === email)
      );
      if (!user) {
        const clean = String(info.login || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 28);
        const baseLogin = clean.length >= 3 ? clean : `${clean || 'github'}_user`.slice(0, 32);
        let login = baseLogin;
        let counter = 1;
        while (store.findUserByLogin(login)) {
          login = `${baseLogin}${counter += 1}`;
        }
        user = {
          id: crypto.randomUUID(),
          login,
          name: info.name || info.login || login,
          email,
          avatar: info.avatar_url || '',
          githubId,
          provider: 'github',
          createdAt: Date.now()
        };
        store.data.users.push(user);
        store.userData(user.id);
      } else {
        user.githubId = user.githubId || githubId;
        user.avatar = info.avatar_url || user.avatar;
        if (user.provider === 'local') user.provider = 'github';
        if (!user.name && (info.name || info.login)) user.name = info.name || info.login;
        if (!user.email && email) user.email = email;
      }
      if (user.banned) return fail('Этот аккаунт заблокирован на сервере');
      store.save();

      const token = createSession(store, user.id);
      entry.status = 'done';
      entry.token = token;
      entry.user = publicUser(user);
      setCookie(res, token);
      res.send(
        page(
          'Вход выполнен',
          'Nothing распознала ваш аккаунт GitHub. Возвращайтесь в приложение — всё готово.'
        )
      );
    } catch (err) {
      console.error('[oauth github]', err.message);
      fail('Ошибка авторизации GitHub. Проверьте настройки OAuth.');
    }
  });

  router.get('/yandex/start', (req, res) => {
    const { clientId, redirectUri } = config.yandex || {};
    if (!clientId) return res.status(400).json({ error: 'Яндекс ID не настроен в config.json' });
    const state = createOAuthState();
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      state
    });
    if (redirectUri) params.set('redirect_uri', redirectUri);
    res.json({
      url: `https://oauth.yandex.ru/authorize?${params.toString()}`,
      state
    });
  });

  router.get('/yandex/status', oauthStatus);

  router.get('/yandex/callback', async (req, res) => {
    const state = String(req.query.state || '');
    const code = String(req.query.code || '');
    const entry = oauthStates.get(state);
    const fail = (message) => {
      if (entry) {
        entry.status = 'error';
        entry.error = message;
      }
      res.status(400).send(page('Не удалось войти', safeMessage(message)));
    };

    if (!entry) return fail('Сессия авторизации истекла. Попробуйте снова.');
    if (req.query.error) {
      return fail(safeMessage(req.query.error_description || `Яндекс отклонил вход (${req.query.error})`));
    }
    if (!code) return fail('Яндекс не вернул код авторизации.');

    try {
      const yandexConfig = config.yandex || {};
      const tokenRes = await fetch('https://oauth.yandex.ru/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: yandexConfig.clientId,
          client_secret: yandexConfig.clientSecret,
          ...(yandexConfig.redirectUri ? { redirect_uri: yandexConfig.redirectUri } : {})
        })
      });
      if (!tokenRes.ok) {
        const detail = await tokenRes.text();
        throw new Error(`Yandex token: ${detail.slice(0, 200)}`);
      }
      const tokens = await tokenRes.json();
      if (!tokens.access_token) throw new Error('Яндекс не вернул токен доступа.');

      const infoRes = await fetch('https://login.yandex.ru/info?format=json', {
        headers: { authorization: `OAuth ${tokens.access_token}` }
      });
      if (!infoRes.ok) throw new Error('Не удалось получить профиль Яндекс ID');
      const info = await infoRes.json();

      const yandexId = String(info.id || '');
      if (!yandexId) throw new Error('Яндекс не вернул идентификатор пользователя');

      const email = String(info.default_email || '').toLowerCase();
      const loginSource = String(info.login || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 28);
      const baseLogin = (loginSource.length >= 3 ? loginSource : `yandex_${loginSource || 'user'}`).slice(0, 26);
      const name = String(
        info.real_name || info.display_name || [info.first_name, info.last_name].filter(Boolean).join(' ') || info.login || baseLogin
      );
      const avatar = info.default_avatar_id && info.is_avatar_empty === false
        ? `https://avatars.yandex.net/get-yapic/${encodeURIComponent(info.default_avatar_id)}/islands-200`
        : '';

      let user = store.data.users.find(
        (u) => u.yandexId === yandexId || (email && u.email === email)
      );
      if (!user) {
        let login = baseLogin;
        let counter = 1;
        while (store.findUserByLogin(login)) {
          login = `${baseLogin}${counter += 1}`.slice(0, 32);
        }
        user = {
          id: crypto.randomUUID(),
          login,
          name,
          email,
          avatar,
          yandexId,
          provider: 'yandex',
          createdAt: Date.now()
        };
        store.data.users.push(user);
        store.userData(user.id);
      } else {
        user.yandexId = user.yandexId || yandexId;
        if (avatar) user.avatar = avatar;
        if (user.provider === 'local') user.provider = 'yandex';
        if (!user.name) user.name = name;
        if (!user.email && email) user.email = email;
      }
      if (user.banned) return fail('Этот аккаунт заблокирован на сервере');
      store.save();

      const token = createSession(store, user.id);
      entry.status = 'done';
      entry.token = token;
      entry.user = publicUser(user);
      setCookie(res, token);
      res.send(
        page(
          'Вход выполнен',
          'Nothing распознала ваш аккаунт Яндекс ID. Возвращайтесь в приложение — всё готово.',
          '#ffcc00'
        )
      );
    } catch (err) {
      console.error('[oauth yandex]', err.message);
      fail('Ошибка авторизации Яндекс ID. Проверьте настройки OAuth.');
    }
  });

  return router;
}

function maskIntegrations(integrations = {}) {
  const out = {};
  for (const [key, value] of Object.entries(integrations)) {
    out[key] = value ? `${String(value).slice(0, 4)}••••${String(value).slice(-2)}` : '';
  }
  return out;
}

function publicStats(ud) {
  const counts = new Map();
  for (const item of ud.history || []) {
    const artist = item.track && item.track.artist;
    if (!artist) continue;
    counts.set(artist, (counts.get(artist) || 0) + 1);
  }
  const topArtists = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, plays]) => ({ name, plays }));
  return {
    plays: (ud.stats && ud.stats.plays) || 0,
    seconds: (ud.stats && ud.stats.seconds) || 0,
    liked: Object.keys(ud.likes || {}).length,
    playlists: (ud.playlists || []).length,
    uploads: (ud.uploads || []).length,
    topArtists
  };
}

module.exports = {
  attachUser,
  createAuthRouter,
  publicStats,
  publicUser,
  requireAuth
};
