'use strict';

const express = require('express');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const providers = require('./providers');
const proxyPool = require('./proxy-pool');
const moderation = require('./moderation');
const genius = require('./genius');
const { cached, cacheGet, cacheSet, fetchJson, fetchStream } = require('./util');
const pkg = require('../package.json');

function createMusicRouter({ config, requireAuth, socialStore }) {
  const router = express.Router();
  const modData = () => moderation.dataOf(socialStore);

  router.get('/config', (req, res) => {
    res.json({
      app: 'Nothing',
      version: pkg.version,
      google: Boolean(config.google && config.google.clientId),
      redirectUri: config.google && config.google.redirectUri,
      github: Boolean(config.github && config.github.clientId),
      githubRedirectUri: config.github && config.github.redirectUri,
      yandex: Boolean(config.yandex && config.yandex.clientId),
      yandexRedirectUri: config.yandex && config.yandex.redirectUri,
      proxy: config.proxy ? config.proxy.enabled !== false : true,
      ...moderation.publicConfig(socialStore)
    });
  });

  router.get('/providers', requireAuth, (req, res) => {
    const ctx = providers.ctxFor(config, req.ud.integrations, req.ud.settings);
    res.json({ providers: providers.providerStatus(ctx), modes: providers.MODES });
  });

  const modsDir = path.join(__dirname, '..', 'public', 'mods');
  const modsSite = 'https://nothingii.github.io/Nothing/mods';

  // Bundled mods + the published catalog on GitHub Pages, merged by id.
  router.get('/mods/catalog', async (req, res) => {
    let bundled = [];
    let remote = [];
    try {
      bundled = JSON.parse(fs.readFileSync(path.join(modsDir, 'index.json'), 'utf8'));
    } catch {
      bundled = [];
    }
    try {
      const data = await fetchJson(`${modsSite}/index.json`, { timeout: 6000 });
      if (Array.isArray(data)) remote = data;
    } catch {
      // Офлайн — каталог всё равно отдаём из сборки.
    }
    const map = new Map();
    for (const item of Array.isArray(bundled) ? bundled : []) {
      if (item && item.id) map.set(item.id, { ...item, source: 'bundled' });
    }
    for (const item of remote) {
      if (!item || !item.id) continue;
      const previous = map.get(item.id);
      map.set(item.id, { ...item, ...(previous || {}), source: previous ? 'bundled' : 'remote' });
    }
    const list = Array.from(map.values()).map((item) => {
      const file = String(item.file || `mods/${item.id}.vmod`).replace(/^\/+/, '');
      const name = path.basename(file);
      const localPath = path.join(modsDir, name);
      const hasLocal = fs.existsSync(localPath);
      return {
        ...item,
        localUrl: hasLocal ? `/mods/${name}` : '',
        remoteUrl: `${modsSite}/${encodeURIComponent(name)}`
      };
    });
    res.json({ mods: list, remote: remote.length > 0 });
  });

  router.get('/proxies/status', requireAuth, async (req, res) => {
    try {
      res.json(await proxyPool.status());
    } catch (err) {
      res.status(502).json({ error: 'Не удалось получить статус прокси', detail: err.message });
    }
  });

  router.post('/proxies/test', requireAuth, async (req, res) => {
    const url = String((req.body && req.body.url) || '');
    const service = String((req.body && req.body.service) || 'yandex');
    if (!url) return res.status(400).json({ error: 'Укажите адрес прокси' });
    try {
      const result = await proxyPool.testProxy(url, service);
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: 'Проверка прокси не удалась', detail: err.message });
    }
  });

  router.post('/proxies/refresh', requireAuth, async (req, res) => {
    try {
      const service = String((req.body && req.body.service) || 'yandex');
      await proxyPool.invalidate(service);
      res.json(await proxyPool.status());
    } catch (err) {
      res.status(502).json({ error: 'Не удалось обновить список прокси', detail: err.message });
    }
  });

  router.get('/search', requireAuth, async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 140);
    if (!q) return res.json({ query: '', tracks: [], errors: [] });
    const allowed = new Set(Object.keys(providers.SOURCES));
    const sources = String(req.query.sources || 'deezer,itunes')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => allowed.has(s));
    const limit = Math.min(30, Math.max(5, Number(req.query.limit) || 20));
    const ctx = providers.ctxFor(config, req.ud.integrations, req.ud.settings);
    try {
      const result = await providers.searchAll(q, sources.length ? sources : ['deezer', 'itunes'], ctx, limit);
      const m = modData();
      const tracks = moderation.visibleTracks(result.tracks || [], m, req.user);
      res.json({ query: q, sources, ...result, tracks, hidden: (result.tracks || []).length - tracks.length });
    } catch (err) {
      res.status(502).json({ error: 'Поиск временно недоступен', detail: err.message });
    }
  });

  router.get('/home', requireAuth, async (req, res) => {
    const ud = req.ud;
    const ctx = providers.ctxFor(config, ud.integrations, ud.settings);
    const fingerprint = `${Object.keys(ud.likes || {}).length}:${(ud.history || [])[0]?.track?.artist || ''}`;
    try {
      const revision = modData().revision || 0;
      const data = await cached(`home:${req.user.id}:${fingerprint}:${revision}`, 8 * 60 * 1000, () =>
        providers.homeSections(ctx, ud)
      );
      const m = modData();
      res.json({ ...data, sections: moderation.visibleSections(data.sections || [], m, req.user) });
    } catch (err) {
      res.status(502).json({ error: 'Не удалось загрузить подборки', detail: err.message });
    }
  });

  router.get('/wave', requireAuth, async (req, res) => {
    const mode = String(req.query.mode || 'normal');
    if (!providers.MODES[mode]) return res.status(400).json({ error: 'Неизвестный режим' });
    const ctx = providers.ctxFor(config, req.ud.integrations, req.ud.settings);
    try {
      if (req.query.fresh) {
        const fresh = await providers.buildWave(ctx, req.ud, mode, 30);
        return res.json({ ...fresh, tracks: moderation.visibleTracks(fresh.tracks || [], modData(), req.user) });
      }
      const revision = modData().revision || 0;
      const data = await cached(`wave:${req.user.id}:${mode}:${revision}`, 3 * 60 * 1000, () =>
        providers.buildWave(ctx, req.ud, mode, 30)
      );
      res.json({ ...data, tracks: moderation.visibleTracks(data.tracks || [], modData(), req.user) });
    } catch (err) {
      res.status(502).json({ error: 'Волна не отвечает', detail: err.message });
    }
  });

  router.get('/smart', requireAuth, async (req, res) => {
    const mode = String(req.query.mode || 'normal');
    if (!providers.MODES[mode]) return res.status(400).json({ error: 'Неизвестный режим' });
    const ctx = providers.ctxFor(config, req.ud.integrations, req.ud.settings);
    const fingerprint = [
      mode,
      Object.keys(req.ud.likes || {}).length,
      (req.ud.history || []).slice(0, 3).map((item) => (item && item.track && item.track.artist) || '').join('|')
    ].join(':');
    try {
      const revision = modData().revision || 0;
      const data = req.query.fresh
        ? await providers.smartSections(ctx, req.ud, mode)
        : await cached(`smart:${req.user.id}:${fingerprint}:${revision}`, 5 * 60 * 1000, () =>
            providers.smartSections(ctx, req.ud, mode)
          );
      const m = modData();
      res.json({ ...data, sections: moderation.visibleSections(data.sections || [], m, req.user) });
    } catch (err) {
      res.status(502).json({ error: 'Не удалось собрать подборки', detail: err.message });
    }
  });

  router.get('/radio', requireAuth, async (req, res) => {
    const title = String(req.query.title || '').trim().slice(0, 180);
    const artist = String(req.query.artist || '').trim().slice(0, 160);
    if (!title) return res.status(400).json({ error: 'Укажите трек для радио' });
    const ctx = providers.ctxFor(config, req.ud.integrations, req.ud.settings);
    const query = [artist, title].filter(Boolean).join(' ');
    const key = `${artist.toLowerCase()}|${title.toLowerCase()}`;
    try {
      const revision = modData().revision || 0;
      const data = await cached(`radio:${req.user.id}:${key}:${revision}`, 10 * 60 * 1000, async () => {
        const found = await providers.searchAll(query, ['deezer', 'itunes'], ctx, 24);
        const tracks = providers
          .shuffle(providers.dedupe(found.tracks || []))
          .filter((track) => {
            const trackKey = `${(track.title || '').toLowerCase().trim()}|${(track.artist || '').toLowerCase().trim()}`;
            return trackKey !== `${title.toLowerCase().trim()}|${artist.toLowerCase().trim()}`;
          })
          .slice(0, 30);
        return { tracks, seed: { title, artist } };
      });
      res.json({ ...data, tracks: moderation.visibleTracks(data.tracks || [], modData(), req.user) });
    } catch (err) {
      res.status(502).json({ error: 'Не удалось собрать радио', detail: err.message });
    }
  });

  router.get('/lyrics', requireAuth, async (req, res) => {
    const title = String(req.query.title || '').trim().slice(0, 180);
    const artist = String(req.query.artist || '').trim().slice(0, 160);
    if (!title) return res.status(400).json({ error: 'Укажите название трека' });
    try {
      const result = await resolveLyrics(title, artist);
      res.setHeader('cache-control', 'public, max-age=1800');
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: 'Не удалось получить текст песни', detail: err.message });
    }
  });

  router.get('/hls', async (req, res) => {
    const raw = String(req.query.u || '');
    if (!raw) return res.status(400).json({ error: 'Нет источника' });
    const ctx = providers.ctxFor(config, (req.ud && req.ud.integrations) || {}, (req.ud && req.ud.settings) || {});
    let target;
    try {
      if (raw.startsWith('soundcloud:')) {
        target = await providers.soundcloudManifest(raw.slice('soundcloud:'.length), ctx);
      } else if (raw.startsWith('hls:')) {
        target = Buffer.from(raw.slice('hls:'.length), 'base64url').toString('utf8');
      } else {
        return res.status(400).json({ error: 'Неизвестный HLS-источник' });
      }
    } catch (err) {
      return res.status(502).json({ error: 'Не удалось получить HLS', detail: err.message });
    }
    if (!providers.isSoundcloudMediaUrl(target)) {
      return res.status(403).json({ error: 'Источник не разрешён' });
    }
    try {
      const headers = { 'user-agent': 'Mozilla/5.0 (Nothing/1.1)', accept: '*/*' };
      if (req.headers.range) headers.range = req.headers.range;
      const upstream = await fetchStream(target, { headers, redirect: 'follow' });
      if (!upstream.ok) {
        return res.status(upstream.status === 403 ? 403 : 502).json({ error: `Источник ответил ${upstream.status}` });
      }
      const contentType = upstream.headers.get('content-type') || '';
      const isPlaylist = /mpegurl/i.test(contentType) || /\.m3u8(\?|$)/i.test(target);
      if (isPlaylist) {
        const body = await upstream.text();
        res.setHeader('content-type', 'application/vnd.apple.mpegurl');
        res.setHeader('cache-control', 'no-store');
        return res.send(rewriteHlsPlaylist(body, target));
      }
      res.status(upstream.status === 206 ? 206 : 200);
      const length = upstream.headers.get('content-length');
      if (contentType) res.setHeader('content-type', contentType);
      if (length) res.setHeader('content-length', length);
      res.setHeader('cache-control', 'public, max-age=3600');
      await pipeline(Readable.fromWeb(upstream.body), res);
    } catch (err) {
      if (!res.headersSent) res.status(502).json({ error: 'HLS-прокси не смог отдать поток' });
      else res.end();
    }
  });

  router.get('/stream', async (req, res) => {
    const raw = String(req.query.u || '');
    if (!raw) return res.status(400).json({ error: 'Нет источника' });
    const ctx = providers.ctxFor(config, (req.ud && req.ud.integrations) || {}, (req.ud && req.ud.settings) || {});
    let url;
    try {
      url = await providers.resolveAudio(raw, ctx);
    } catch (err) {
      return res.status(502).json({ error: 'Не удалось получить поток', detail: err.message });
    }
    if (!url) return res.status(404).json({ error: 'Поток не найден' });
    if (!providers.isProxyAllowed(url)) {
      return res.status(403).json({ error: 'Источник не разрешён прокси' });
    }
    let agent = null;
    let proxy = '';
    if (raw.startsWith('bandcamp:')) agent = providers.bandcampAgent(ctx);
    else if (raw.startsWith('yandex:')) {
      const selected = providers.yandexMediaProxy(ctx);
      agent = selected.agent;
      proxy = selected.proxy;
    }
    await proxyStream(req, res, url, agent, proxy);
  });

  router.get('/image', async (req, res) => {
    const url = String(req.query.u || '');
    if (!providers.isProxyAllowed(url)) return res.status(403).end();
    const ctx = providers.ctxFor(config, (req.ud && req.ud.integrations) || {}, (req.ud && req.ud.settings) || {});
    let isYandex = false;
    try {
      const host = new URL(url).hostname;
      isYandex = ['yandex.net', 'yandex.ru', 'yandex.com'].some((domain) => host.endsWith(domain));
    } catch {
      // ignore
    }
    const agent = isYandex ? providers.yandexMediaProxy(ctx).agent : null;
    try {
      if (agent) {
        const upstream = await httpsStream(url, { 'user-agent': 'Nothing/1.1', accept: 'image/*' }, agent);
        if (upstream.status < 200 || upstream.status >= 300) return res.status(upstream.status).end();
        res.setHeader('content-type', upstream.headers['content-type'] || 'image/jpeg');
        res.setHeader('cache-control', 'public, max-age=2592000, immutable');
        res.setHeader('access-control-allow-origin', '*');
        await pipeline(upstream.body, res);
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const upstream = await fetchStream(url, {
        signal: controller.signal,
        headers: { 'user-agent': 'Nothing/1.1', accept: 'image/*' }
      });
      clearTimeout(timer);
      if (!upstream.ok) return res.status(upstream.status).end();
      res.setHeader('content-type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('cache-control', 'public, max-age=2592000, immutable');
      res.setHeader('access-control-allow-origin', '*');
      await pipeline(Readable.fromWeb(upstream.body), res);
    } catch {
      if (!res.headersSent) res.status(502).end();
    }
  });

  return router;
}


async function resolveLyrics(title, artist) {
  const lrclib = await findLrclibLyrics(title, artist);
  if (lrclib && (lrclib.plainLyrics || lrclib.syncedLyrics)) {
    return {
      syncedLyrics: lrclib.syncedLyrics || '',
      plainLyrics: lrclib.plainLyrics || '',
      source: 'lrclib',
      title: lrclib.trackName || title,
      artist: lrclib.artistName || artist
    };
  }

  const geniusMatch = await findGeniusLyrics(title, artist);
  if (geniusMatch) {
    return {
      syncedLyrics: '',
      plainLyrics: geniusMatch.plainLyrics || '',
      source: 'genius',
      title: geniusMatch.title || title,
      artist: geniusMatch.artist || artist
    };
  }

  return { syncedLyrics: '', plainLyrics: '', source: 'lrclib', title, artist };
}

async function findLrclibLyrics(title, artist) {
  const key = `lyrics:${artist.toLowerCase()}:${title.toLowerCase()}`;
  const results = await cached(key, 30 * 60 * 1000, async () => {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    try {
      const raw = await fetchJson(`https://lrclib.net/api/search?${params.toString()}`, { timeout: 8000 });
      if (!Array.isArray(raw)) return [];
      return raw.slice(0, 12).map(mapLrclibItem);
    } catch (err) {
      if (err && err.status === 404) return [];
      throw err;
    }
  });
  return pickLyricMatch(results, title, artist);
}

function mapLrclibItem(item) {
  return {
    trackName: cleanLyricsText(item && item.trackName, 180),
    artistName: cleanLyricsText(item && item.artistName, 160),
    syncedLyrics: cleanLyricsText(item && item.syncedLyrics, 24000),
    plainLyrics: cleanLyricsText(item && item.plainLyrics, 24000),
    instrumental: Boolean(item && item.instrumental)
  };
}

async function findGeniusLyrics(title, artist) {
  const cacheKey = `genius:${artist.toLowerCase()}:${title.toLowerCase()}`;
  const hit = cacheGet(cacheKey);
  if (hit !== null) return hit;
  try {
    const found = await genius.fetchGeniusLyrics(artist, title);
    if (found) cacheSet(cacheKey, found, 30 * 60 * 1000);
    return found || null;
  } catch {
    return null; // transient errors should not be cached
  }
}
function cleanLyricsText(value, max) {
  return String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, max);
}

function normalizeLyricName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\da-zа-яё]+/gi, ' ')
    .trim();
}

function pickLyricMatch(items, title, artist) {
  const wantedTitle = normalizeLyricName(title);
  const wantedArtist = normalizeLyricName(artist);
  let best = null;
  let bestScore = -Infinity;
  (items || []).forEach((item, index) => {
    const itemTitle = normalizeLyricName(item.trackName);
    const itemArtist = normalizeLyricName(item.artistName);
    let score = item.syncedLyrics ? 3 : item.plainLyrics ? 1.5 : 0;
    if (itemTitle === wantedTitle) score += 5;
    else if (itemTitle && wantedTitle && (itemTitle.includes(wantedTitle) || wantedTitle.includes(itemTitle))) score += 2;
    if (itemArtist === wantedArtist) score += 4;
    else if (itemArtist && wantedArtist && (itemArtist.includes(wantedArtist) || wantedArtist.includes(itemArtist))) score += 1.5;
    if (item.instrumental && !item.syncedLyrics && !item.plainLyrics) score -= 3;
    score -= Math.min(index, 6) * 0.1;
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  });
  return bestScore > 0 ? best : null;
}

function rewriteHlsPlaylist(text, baseUrl) {
  const proxied = (uri) => {
    const absolute = new URL(uri, baseUrl).toString();
    return `/api/hls?u=hls:${Buffer.from(absolute).toString('base64url')}`;
  };
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('#')) {
        return trimmed.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${proxied(uri)}"`);
      }
      return proxied(trimmed);
    })
    .join('\n');
}

function httpsStream(url, headers, agent, redirects = 0, capture = null) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, { headers, agent, ALPNProtocols: ['http/1.1'] }, (upstream) => {
      if ([301, 302, 303, 307, 308].includes(upstream.statusCode) && upstream.headers.location && redirects < 4) {
        upstream.resume();
        const next = new URL(upstream.headers.location, url).toString();
        return httpsStream(next, headers, agent, redirects + 1, capture).then(resolve, reject);
      }
      resolve({ status: upstream.statusCode, headers: upstream.headers, body: upstream });
    });
    if (capture) capture.request = request;
    request.on('error', reject);
    request.end();
  });
}

async function proxyStream(req, res, url, agent = null) {
  const controller = new AbortController();
  const holder = { request: null };
  const onClose = () => {
    controller.abort();
    if (holder.request) holder.request.destroy();
  };
  res.on('close', onClose);
  try {
    const headers = {
      'user-agent': 'Nothing/1.1 (music app)',
      accept: '*/*'
    };
    if (req.headers.range) headers.range = req.headers.range;

    let status;
    let responseHeaders;
    let body;
    if (agent) {
      const upstream = await httpsStream(url, headers, agent, 0, holder);
      status = upstream.status;
      responseHeaders = { get: (name) => upstream.headers[name] };
      body = upstream.body;
    } else {
      const upstream = await fetchStream(url, { headers, redirect: 'follow', signal: controller.signal });
      status = upstream.status;
      responseHeaders = upstream.headers;
      body = Readable.fromWeb(upstream.body);
    }

    if (status < 200 || (status !== 206 && status >= 300)) {
      return res.status(status === 403 ? 403 : 502).json({ error: `Источник ответил ${status}` });
    }
    res.status(status === 206 ? 206 : 200);
    const copy = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag'];
    for (const header of copy) {
      const value = responseHeaders.get(header);
      if (value) res.setHeader(header, value);
    }
    if (!responseHeaders.get('content-type')) res.setHeader('content-type', 'audio/mpeg');
    if (!responseHeaders.get('accept-ranges')) res.setHeader('accept-ranges', 'bytes');
    res.setHeader('cache-control', 'public, max-age=3600');
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-expose-headers', 'content-length, content-range, accept-ranges');
    await pipeline(body, res);
  } catch (err) {
    if (err.name === 'AbortError') return;
    if (!res.headersSent) res.status(502).json({ error: 'Прокси не смог отдать поток' });
    else res.end();
  } finally {
    res.off('close', onClose);
  }
}

module.exports = { createMusicRouter };
