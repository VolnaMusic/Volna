'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const express = require('express');
const { Store } = require('./store');
const { loadConfig } = require('./config');
const { ensureDataKey } = require('./crypto-store');
const { ensureOwner } = require('./owner');
const { attachUser, createAuthRouter } = require('./auth');
const { createLibraryRouter } = require('./library');
const { createMusicRouter } = require('./music');
const { createIntegrationsRouter } = require('./integrations');
const { createSocialRouter, createSocialStore } = require('./social');
const { createModerationRouter, publicConfig: moderationConfig } = require('./moderation');
const { serverInfo } = require('./network');
const { readNotes } = require('./releases');

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' https: data: blob:",
      "media-src 'self' https: blob:",
      "connect-src 'self'",
      "worker-src 'self' blob:",
      "font-src 'self' data:",
      "frame-src 'none'",
      "object-src 'none'",
      "base-uri 'self'"
    ].join('; ')
  );
  next();
}

function rateLimit() {
  const buckets = new Map();
  const limit = 900;
  return (req, res, next) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    let bucket = buckets.get(ip);
    if (!bucket || bucket.reset < now) {
      bucket = { count: 0, reset: now + 60 * 1000 };
      buckets.set(ip, bucket);
    }
    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - bucket.count)));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.reset / 1000)));
    if (bucket.count > limit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.reset - now) / 1000))));
      return res.status(429).json({ error: 'Слишком много запросов' });
    }
    if (buckets.size > 2000) buckets.clear();
    next();
  };
}

// Сжимает JSON-ответы API без внешних зависимостей.
function gzipJson(req, res, next) {
  if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    let data;
    try {
      data = Buffer.from(JSON.stringify(body));
    } catch {
      return json(body);
    }
    if (data.length < 1024) return json(body);
    zlib.gzip(data, (err, zipped) => {
      if (err) return json(body);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(zipped.length));
      res.end(zipped);
    });
    return res;
  };
  next();
}

function createApp({ dataDir, config } = {}) {
  if (!dataDir) throw new Error('dataDir is required');
  const cfg = config || loadConfig();
  fs.mkdirSync(dataDir, { recursive: true });
  const dataKey = ensureDataKey(dataDir);
  const storeFile = path.join(dataDir, 'nothing.json');
  const legacyStoreFile = path.join(dataDir, 'volna.json');
  if (!fs.existsSync(storeFile) && fs.existsSync(legacyStoreFile)) {
    try {
      fs.renameSync(legacyStoreFile, storeFile);
    } catch {
      try {
        fs.copyFileSync(legacyStoreFile, storeFile);
      } catch (err) {
        console.warn('[store] Не удалось перенести базу Volna:', err.message);
      }
    }
  }
  const store = new Store(storeFile, dataKey);
  ensureOwner(store);
  store.flush();
  const publicDir = path.join(__dirname, '..', 'public');
  const uploadsDir = path.join(dataDir, 'uploads');
  const appearanceDir = path.join(dataDir, 'appearance');
  const avatarsDir = path.join(dataDir, 'avatars');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(appearanceDir, { recursive: true });
  fs.mkdirSync(avatarsDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use('/api/tracks/upload', express.raw({ type: '*/*', limit: '1gb' }));
  app.use('/api/appearance/background', express.raw({ type: '*/*', limit: '80mb' }));
  app.use('/api/account/avatar', express.raw({ type: '*/*', limit: '12mb' }));
  app.use(express.json({ limit: '3mb' }));
  app.use(attachUser(store));
  app.use('/api', rateLimit());
  app.use('/api', gzipJson);

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      app: 'Nothing',
      version: require('../package.json').version,
      uptime: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      users: store.data.users.length,
      time: Date.now()
    });
  });

  app.get('/api/network', (req, res) => {
    res.json(serverInfo(cfg, req));
  });

  app.get('/api/updates', (req, res) => {
    res.json({ notes: readNotes() });
  });

  app.post('/api/appearance/background', requireAuthFn, (req, res) => {
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    if (!body || !body.length) return res.status(400).json({ error: 'Пустой файл' });
    const type = String(req.headers['x-file-type'] || '').toLowerCase();
    const ext = type === 'video/mp4' ? 'mp4'
      : type === 'video/webm' ? 'webm'
      : type === 'image/png' ? 'png'
      : type === 'image/gif' ? 'gif'
      : type === 'image/webp' ? 'webp'
      : 'jpg';
    const name = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(appearanceDir, name), body);
    res.status(201).json({ url: `/appearance/${name}` });
  });

  app.use(
    '/appearance',
    express.static(appearanceDir, {
      maxAge: '30d',
      acceptRanges: true,
      setHeaders(res) {
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
    })
  );

  app.post('/api/account/avatar', requireAuthFn, (req, res) => {
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    if (!body || !body.length) return res.status(400).json({ error: 'Пустой файл' });
    if (body.length > 12 * 1024 * 1024) return res.status(413).json({ error: 'Фото профиля больше 12 МБ' });
    const type = String(req.headers['x-file-type'] || '').toLowerCase();
    const ext = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type];
    if (!ext) return res.status(400).json({ error: 'Нужен JPEG, PNG, WebP или GIF' });
    const name = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(avatarsDir, name), body);
    req.user.avatar = `/avatars/${name}`;
    store.save();
    res.status(201).json({ url: req.user.avatar });
  });

  app.use(
    '/avatars',
    express.static(avatarsDir, {
      maxAge: '30d',
      acceptRanges: true,
      setHeaders(res) {
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
    })
  );

  const socialStore = createSocialStore(dataDir, dataKey);
  socialStore.flush();
  const musicRouter = createMusicRouter({ config: cfg, requireAuth: requireAuthFn, socialStore });
  function requireAuthFn(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Требуется вход' });
    next();
  }

  app.use('/api', musicRouter);
  app.use('/api/auth', createAuthRouter({ store, config: cfg }));
  app.use('/api/integrations', createIntegrationsRouter({ store, config: cfg }));
  app.use('/api/social', requireAuthFn, createSocialRouter({ store, socialStore, dataDir }));
  app.use('/api/moderation', requireAuthFn, createModerationRouter({ store, socialStore, dataDir }));
  app.use('/api', requireAuthFn, createLibraryRouter({ store, dataDir }));

  app.use(
    '/uploads',
    express.static(uploadsDir, {
      maxAge: '7d',
      acceptRanges: true,
      setHeaders(res) {
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
    })
  );

  app.use(
    express.static(publicDir, {
      etag: true,
      maxAge: '1h',
      setHeaders(res, filePath) {
        if (/\.(html|js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
      }
    })
  );

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'Не найдено' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('[server]', err.message);
    if (res.headersSent) return res.end();
    const status = err.type === 'entity.too.large' ? 413 : 500;
    res.status(status).json({ error: status === 413 ? 'Файл слишком большой' : 'Внутренняя ошибка сервера' });
  });

  app.locals.store = store;
  app.locals.socialStore = socialStore;
  app.locals.config = cfg;
  return app;
}

module.exports = { createApp };
