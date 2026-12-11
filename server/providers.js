'use strict';

const crypto = require('crypto');
const https = require('https');
const path = require('path');
const { execFile } = require('child_process');
const { cached, fetchJson, fetchStream } = require('./util');
const { connectedInfo, ensureAccessToken, providerConfigured } = require('./integrations');
const { createProxyAgent, normalizeProxyUrl, requestText } = require('./proxy-agent');
const proxyPool = require('./proxy-pool');

const SOURCES = {
  deezer: { name: 'Deezer', short: 'DZ', color: '#a238ff' },
  itunes: { name: 'Apple Music', short: 'AM', color: '#fa2d48' },
  youtube: { name: 'YouTube Music', short: 'YT', color: '#ff0033' },
  yandex: { name: 'Яндекс Музыка', short: 'Я', color: '#ffcc00' },
  vk: { name: 'VK Музыка', short: 'VK', color: '#0077ff' },
  bandcamp: { name: 'Bandcamp', short: 'BC', color: '#1da0c3' },
  soundcloud: { name: 'SoundCloud', short: 'SC', color: '#ff5500' },
  spotify: { name: 'Spotify', short: 'SP', color: '#1ed760' },
  audiomack: { name: 'Audiomack', short: 'AU', color: '#ffb800' },
  mixcloud: { name: 'Mixcloud', short: 'MC', color: '#50b2b7' }
};

const MODES = {
  normal: { label: 'Обычная', queries: ['phonk mix', 'slowed reverb', 'indie electronic', 'russian rap'] },
  energy: { label: 'Энергия', queries: ['phonk', 'hard bass', 'trap beat', 'bass boosted'] },
  calm: { label: 'Спокойная', queries: ['lofi chill', 'ambient piano', 'chill vocal', 'acoustic'] },
  night: { label: 'Ночь', queries: ['night drive', 'dark ambient', 'slowed reverb', 'synthwave'] },
  discovery: { label: 'Открытия', queries: ['bedroom pop', 'underground hip hop', 'experimental electronic', 'indie rock'] },
  rain: { label: 'Дождь', queries: ['лоу-фай дождь', 'rainy lofi hip hop', 'дождь ambient piano', 'меланхолия lofi'] },
  road: { label: 'В дорогу', queries: ['в дорогу музыка', 'night drive', 'русский рок в дорогу', 'drift phonk'] },
  focus: { label: 'Фокус', queries: ['музыка для фокуса', 'deep focus ambient', 'lofi chill', 'concentration classical'] },
  workout: { label: 'Тренировка', queries: ['музыка для тренировки', 'workout phonk', 'hard bass', 'gym motivation'] }
};

const PROXY_HOSTS = [
  'dzcdn.net',
  'deezer.com',
  'mzstatic.com',
  'itunes.apple.com',
  'yandex.net',
  'yandex.ru',
  'storage.yandex.net',
  'bandcamp.com',
  'bcbits.com',
  'vk.com',
  'vk-cdn.net',
  'userapi.com',
  'mycdn.me',
  'googlevideo.com',
  'spotifycdn.com',
  'scdn.co',
  'sndcdn.com',
  'soundcloud.com',
  'soundcloud.cloud',
  'i.audiomack.com',
  'music.audiomack.com',
  'api.audiomack.com',
  'api.mixcloud.com',
  'thumbnailer.mixcloud.com',
  'stream.mixcloud.com'
];

// Yandex blocks Node's built-in fetch (undici) and https.request by TLS
// fingerprint and answers 403/captcha. curl.exe on Windows uses Schannel and
// passes, so Yandex requests go through it. If curl is unavailable we fall
// back to https.request (which may still work on some networks).
const CURL_BIN =
  process.platform === 'win32'
    ? process.env.SystemRoot
      ? path.join(process.env.SystemRoot, 'System32', 'curl.exe')
      : 'curl.exe'
    : 'curl';
const CURL_STATUS = '\n__NOTHING_STATUS__';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function curlRequest(url, options = {}) {
  const { headers = {}, timeout = 12000, proxy = '' } = options;
  const normalized = normalizeProxyUrl(proxy);
  const args = [
    '-sS',
    '--compressed',
    '--http1.1',
    '--max-time',
    String(Math.max(4, Math.ceil(timeout / 1000))),
    '-L',
    '--max-redirs',
    '4',
    '-A',
    DESKTOP_UA,
    '-w',
    `${CURL_STATUS}%{http_code}`
  ];
  for (const [key, value] of Object.entries(headers)) {
    if (value) args.push('-H', `${key}: ${value}`);
  }
  if (normalized) args.push('--proxy', normalized);
  args.push(url);
  const run = (binary) =>
    new Promise((resolve, reject) => {
      execFile(
        binary,
        args,
        { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: timeout + 5000 },
        (err, stdout) => {
          const raw = String(stdout || '');
          const index = raw.lastIndexOf(CURL_STATUS);
          if (index < 0) return reject(err || new Error('curl: пустой ответ'));
          const status = Number(raw.slice(index + CURL_STATUS.length).trim()) || 0;
          resolve({ status, text: raw.slice(0, index) });
        }
      );
    });
  return run(CURL_BIN).catch((err) => {
    if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) {
      return run(process.platform === 'win32' ? 'curl.exe' : 'curl');
    }
    throw err;
  });
}

function yandexHttpError(status, url) {
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return 'Яндекс';
    }
  })();
  if (status === 403) {
    return new Error(
      'Яндекс: сервис отказал в доступе (403) и с прямого адреса, и через автоматический прокси. Включите свой прокси в Настройках → Прокси или повторите позже'
    );
  }
  return new Error(`HTTP ${status} для ${host}`);
}

function httpsRequest(url, headers = {}, timeout = 9000, redirects = 0, agent = null) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent,
        ALPNProtocols: ['http/1.1'],
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; Nothing/1.1)', accept: '*/*', ...headers }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 4) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return httpsRequest(next, headers, timeout, redirects + 1, agent).then(resolve, reject);
        }
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            const err = yandexHttpError(res.statusCode, url);
            err.status = res.statusCode;
            return reject(err);
          }
          resolve(body);
        });
      }
    );
    req.setTimeout(timeout, () => req.destroy(new Error('Yandex: таймаут запроса')));
    req.on('error', reject);
  });
}

async function yandexFetchJson(urls, headers = {}, agent = null, proxy = '', ctx = null) {
  const list = Array.isArray(urls) ? urls : [urls];
  let firstError;
  let blocked = false;
  const requestHeaders = { accept: 'application/json', ...headers };

  const tryUrls = async (selectedProxy, selectedAgent) => {
    for (const url of list) {
      try {
        const response = await curlRequest(url, { headers: requestHeaders, proxy: selectedProxy });
        if (response.status === 403) {
          blocked = true;
          throw yandexHttpError(403, url);
        }
        if (response.status < 200 || response.status >= 300) {
          throw yandexHttpError(response.status, url);
        }
        return JSON.parse(response.text);
      } catch (err) {
        if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) {
          try {
            const body = await httpsRequest(url, requestHeaders, 9000, 0, selectedAgent);
            return JSON.parse(body);
          } catch (fallbackErr) {
            if (!firstError) firstError = fallbackErr;
            continue;
          }
        }
        if (!firstError) firstError = err;
      }
    }
    return null;
  };

  const result = await tryUrls(proxy, agent);
  if (result) return result;

  // Прямой запрос заблокирован (403) — пробуем публичный автоматический
  // прокси из пула. Это не требует настроек от пользователя.
  if (blocked && !proxy && autoProxyEnabled(ctx)) {
    const auto = await proxyPool.getProxy('yandex', { wait: true }).catch(() => '');
    if (auto) {
      const proxied = await tryUrls(auto, createProxyAgent(auto));
      if (proxied) {
        rememberYandexProxy(ctx, auto);
        return proxied;
      }
      blocked = false;
    }
  }
  throw firstError || new Error('Яндекс: неверный ответ сервера');
}

function str(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function trackKey(track) {
  return `${(track.title || '').toLowerCase().trim()}|${(track.artist || '').toLowerCase().trim()}`;
}

function dedupe(tracks) {
  const seen = new Set();
  const out = [];
  for (const track of tracks) {
    if (!track || !track.title) continue;
    const key = trackKey(track);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(track);
  }
  return out;
}

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function ctxFor(config, integrations = {}, settings = {}) {
  return {
    config,
    integrations: { ...config.integrations, ...integrations },
    settings: { ...config.settings, ...settings },
    proxyEnabled: config.proxy ? config.proxy.enabled !== false : true
  };
}

function configValue(ctx, key) {
  const network = (ctx.config && ctx.config.network) || {};
  return network[key] || '';
}

// У каждого сервиса может быть свой адрес; если он не задан — используется
// общий адрес из настроек Bandcamp.
let yandexAutoProxy = '';

function proxyUrlFor(ctx, service) {
  const settings = (ctx && ctx.settings) || {};
  if (service === 'yandex') {
    return (
      settings.yandexProxyUrl ||
      configValue(ctx, 'yandexProxyUrl') ||
      settings.bandcampProxyUrl ||
      configValue(ctx, 'bandcampProxyUrl') ||
      settings.__yandexAutoProxy ||
      ''
    );
  }
  return settings.bandcampProxyUrl || configValue(ctx, 'bandcampProxyUrl');
}

function autoProxyEnabled(ctx) {
  return Boolean(ctx && ctx.settings && ctx.settings.autoProxy !== false);
}

// Возвращает прокси для Яндекса в порядке приоритета: пользовательский адрес,
// уже найденный автоматический, затем фоновый поиск рабочего публичного прокси.
async function yandexProxy(ctx, { wait = false } = {}) {
  const manual = ctx && ctx.settings && ctx.settings.yandexUseProxy ? proxyUrlFor(ctx, 'yandex') : '';
  if (manual) return { proxy: manual, agent: createProxyAgent(manual), auto: false };
  const cached = (ctx && ctx.settings && ctx.settings.__yandexAutoProxy) || yandexAutoProxy;
  if (cached) return { proxy: cached, agent: createProxyAgent(cached), auto: true };
  if (!autoProxyEnabled(ctx)) return { proxy: '', agent: null, auto: false };
  const auto = await proxyPool.getProxy('yandex', { wait }).catch(() => '');
  if (auto) rememberYandexProxy(ctx, auto);
  return { proxy: auto || '', agent: auto ? createProxyAgent(auto) : null, auto: Boolean(auto) };
}

function rememberYandexProxy(ctx, proxy) {
  if (!proxy) return;
  yandexAutoProxy = proxy;
  if (ctx && ctx.settings) ctx.settings.__yandexAutoProxy = proxy;
}

function vkBridgeUrl(ctx) {
  return str(
    (ctx && ctx.settings && ctx.settings.vkBridgeUrl) ||
      configValue(ctx, 'vkBridgeUrl') ||
      str((ctx && ctx.integrations && ctx.integrations.vkBridgeUrl))
  ).replace(/\/+$/, '');
}

function vkToken(ctx) {
  return (
    (ctx && ctx.integrations && ctx.integrations.vkToken) ||
    str((ctx && ctx.config && ctx.config.integrations && ctx.config.integrations.vkToken))
  );
}

function bandcampAgent(ctx) {
  if (!ctx || !ctx.settings || !ctx.settings.bandcampUseProxy) return null;
  return createProxyAgent(proxyUrlFor(ctx, 'bandcamp'));
}

function yandexAgent(ctx) {
  if (!ctx || !ctx.settings || !ctx.settings.yandexUseProxy) return null;
  return createProxyAgent(proxyUrlFor(ctx, 'yandex'));
}

// Прямые запросы Bandcamp лучше идут через fetch: https.request попадает
// под антибот-проверку сайта. Прокси-агент подключаем только по выбору пользователя.
async function bandcampFetch(url, ctx, options = {}) {
  const agent = bandcampAgent(ctx);
  if (!agent) {
    const response = await fetchStream(url, options);
    if (!response.ok) throw new Error(`Bandcamp: ответ ${response.status}`);
    return { status: response.status, text: await response.text() };
  }
  const response = await requestText(url, { ...options, agent });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Bandcamp: ответ ${response.status}`);
  }
  return response;
}

function mapDeezer(t, ctx) {
  if (!t || !t.id) return null;
  return {
    id: `deezer:${t.id}`,
    source: 'deezer',
    sourceName: SOURCES.deezer.name,
    title: str(t.title) || str(t.title_short),
    artist: str(t.artist && t.artist.name, 'Неизвестный исполнитель'),
    album: str(t.album && t.album.title),
    cover: str(t.album && (t.album.cover_xl || t.album.cover_big || t.album.cover_medium)),
    duration: Number(t.duration) || 0,
    audio: str(t.preview),
    page: str(t.link),
    explicit: Boolean(t.explicit_lyrics),
    playable: Boolean(t.preview)
  };
}

function mapItunes(t, ctx) {
  if (!t || !t.trackId) return null;
  const art = str(t.artworkUrl100).replace('100x100bb', '600x600bb');
  return {
    id: `itunes:${t.trackId}`,
    source: 'itunes',
    sourceName: SOURCES.itunes.name,
    title: str(t.trackName),
    artist: str(t.artistName, 'Неизвестный исполнитель'),
    album: str(t.collectionName),
    cover: art,
    duration: Math.round((Number(t.trackTimeMillis) || 0) / 1000),
    audio: str(t.previewUrl),
    page: str(t.trackViewUrl),
    explicit: t.collectionExplicitness === 'explicit',
    playable: Boolean(t.previewUrl)
  };
}

function mapSpotify(t) {
  if (!t || !t.id) return null;
  return {
    id: `spotify:${t.id}`,
    source: 'spotify',
    sourceName: SOURCES.spotify.name,
    title: str(t.name),
    artist: (t.artists || []).map((a) => a.name).join(', ') || 'Spotify',
    album: str(t.album && t.album.name),
    cover: str(t.album && t.album.images && t.album.images[0] && t.album.images[0].url),
    duration: Math.round((Number(t.duration_ms) || 0) / 1000),
    audio: str(t.preview_url),
    page: str(t.external_urls && t.external_urls.spotify),
    explicit: Boolean(t.explicit),
    playable: Boolean(t.preview_url)
  };
}

function mapSoundcloud(t) {
  if (!t || !t.id) return null;
  if (t.streamable === false || t.policy === 'BLOCK') return null;
  return {
    id: `soundcloud:${t.id}`,
    source: 'soundcloud',
    sourceName: SOURCES.soundcloud.name,
    title: str(t.title),
    artist: str(t.user && (t.user.username || t.user.full_name), 'SoundCloud'),
    album: '',
    cover: str(t.artwork_url).replace(/-large\./, '-t500x500.'),
    duration: Math.round((Number(t.duration) || 0) / 1000),
    audio: `soundcloud:${t.id}`,
    page: str(t.permalink_url),
    playable: true
  };
}

function mapYandex(t) {
  if (!t || !t.id) return null;
  const artists = (t.artists || []).map((a) => a.name).filter(Boolean).join(', ');
  const cover = t.coverUri
    ? `https://${t.coverUri.replace('%%', '600x600')}`
    : '';
  const duration = t.durationMs ? Math.round(t.durationMs / 1000) : 0;
  return {
    id: `yandex:${t.id}`,
    source: 'yandex',
    sourceName: SOURCES.yandex.name,
    title: str(t.title),
    artist: artists || 'Яндекс Музыка',
    album: str(t.albums && t.albums[0] && t.albums[0].title),
    cover,
    duration,
    audio: `yandex:${t.id}`,
    page: `https://music.yandex.ru/track/${t.id}`,
    playable: Boolean(t.available !== false)
  };
}

function mapVk(t) {
  if (!t) return null;
  return {
    id: `vk:${t.owner_id}_${t.id}`,
    source: 'vk',
    sourceName: SOURCES.vk.name,
    title: str(t.title),
    artist: str(t.artist, 'VK Музыка'),
    album: '',
    cover: str(t.thumb && t.thumb.photo_600) || str(t.album && t.album.thumb && t.album.thumb.photo_600),
    duration: Number(t.duration) || 0,
    audio: null,
    page: t.url || '',
    playable: false
  };
}

function mapBandcamp(t) {
  if (!t || !t.id) return null;
  const page = str(t.item_url_path);
  if (!page) return null;
  return {
    id: `bandcamp:${t.id}`,
    source: 'bandcamp',
    sourceName: SOURCES.bandcamp.name,
    title: str(t.name),
    artist: str(t.band_name, 'Bandcamp'),
    album: str(t.album_name),
    cover: str(t.img).replace(/_(\d+)\.jpg$/, '_10.jpg'),
    duration: 0,
    audio: `bandcamp:${Buffer.from(page).toString('base64url')}`,
    page,
    playable: true
  };
}

function mapYoutube(item) {
  const s = item.snippet || {};
  const vid = item.id && (item.id.videoId || item.id);
  if (!vid) return null;
  return {
    id: `youtube:${vid}`,
    source: 'youtube',
    sourceName: SOURCES.youtube.name,
    title: str(s.title),
    artist: str(s.channelTitle, 'YouTube'),
    album: '',
    cover: str(s.thumbnails && (s.thumbnails.high || s.thumbnails.medium) && (s.thumbnails.high || s.thumbnails.medium).url),
    duration: 0,
    audio: null,
    page: `https://music.youtube.com/watch?v=${vid}`,
    playable: false
  };
}

// Публичный ключ веб-фронтенда Audiomack: он не является секретом пользователя
// и используется только для подписи запросов к публичному поиску/потокам.
const AUDIOMACK_KEY = 'audiomack-web';
const AUDIOMACK_SECRET = 'bd8a07e9f23fbe9d808646b730f89b8e';

function oauthEncode(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, (char) =>
    '%' + char.charCodeAt(0).toString(16).toUpperCase()
  );
}

function audiomackSignedUrl(endpoint, params = {}) {
  const all = {
    ...params,
    oauth_consumer_key: AUDIOMACK_KEY,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_nonce: crypto.randomBytes(16).toString('hex'),
    oauth_version: '1.0'
  };
  const base = endpoint.split('?')[0];
  const normalized = Object.keys(all)
    .sort()
    .map((key) => `${oauthEncode(key)}=${oauthEncode(all[key])}`)
    .join('&');
  const baseString = ['GET', oauthEncode(base), oauthEncode(normalized)].join('&');
  const signature = crypto
    .createHmac('sha1', `${oauthEncode(AUDIOMACK_SECRET)}&`)
    .update(baseString)
    .digest('base64');
  return `${base}?${normalized}&oauth_signature=${oauthEncode(signature)}`;
}

async function audiomackApi(endpoint, params) {
  const data = await fetchJson(audiomackSignedUrl(endpoint, params), {
    headers: { 'user-agent': DESKTOP_UA, accept: 'application/json' }
  });
  if (!data || typeof data !== 'object') throw new Error('Audiomack: неверный ответ сервера');
  return data;
}

function mapAudiomack(t) {
  if (!t || !t.id || (t.type && t.type !== 'song')) return null;
  const title = str(t.title);
  if (!title) return null;
  const uploader = t.uploader || {};
  const artist = str(t.artist) || str(uploader.name) || 'Audiomack';
  const slug = str(t.url_slug);
  const uploaderSlug = str(uploader.url_slug);
  const page = str(t.url) || (slug && uploaderSlug ? `https://audiomack.com/${uploaderSlug}/${slug}` : '');
  return {
    id: `audiomack:${t.id}`,
    source: 'audiomack',
    sourceName: SOURCES.audiomack.name,
    title,
    artist,
    album: str(t.album),
    cover: str(t.image) || str(t.image_base),
    duration: Math.round(Number(t.duration) || 0),
    audio: `audiomack:${t.id}`,
    page,
    explicit: Boolean(t.explicit),
    playable: true
  };
}

async function audiomackSearch(q, limit, ctx) {
  const data = await cached(`am:s:${q}:${limit}`, 8 * 60 * 1000, () =>
    audiomackApi('https://api.audiomack.com/v1/livesearch', {
      q,
      show: 'songs',
      sort: 'popular',
      limit,
      page: 1
    })
  );
  return (data.results || []).map(mapAudiomack).filter(Boolean).slice(0, limit);
}

async function audiomackResolve(id, ctx) {
  return cached(`am:r:${id}`, 2 * 60 * 1000, async () => {
    const data = await audiomackApi(`https://api.audiomack.com/v1/music/play/${encodeURIComponent(id)}`, {
      environment: 'desktop-web',
      hq: true
    });
    const url = str(data.signedUrl);
    if (!/^https:\/\//i.test(url)) throw new Error('Audiomack: нет ссылки на поток');
    return url;
  });
}

function mapMixcloud(t) {
  if (!t || !t.key) return null;
  const pictures = t.pictures || {};
  const key = String(t.key).replace(/^\/+|\/+$/g, '');
  return {
    id: `mixcloud:${key}`,
    source: 'mixcloud',
    sourceName: SOURCES.mixcloud.name,
    title: str(t.name, 'Mixcloud'),
    artist: str(t.user && t.user.name, 'Mixcloud'),
    album: '',
    cover: str(pictures.extra_large) || str(pictures.large) || str(pictures.medium),
    duration: Math.round(Number(t.audio_length) || 0),
    audio: null,
    page: str(t.url) || (key ? `https://www.mixcloud.com/${key}` : ''),
    playable: false
  };
}

async function mixcloudSearch(q, limit, ctx) {
  const data = await cached(`mc:s:${q}:${limit}`, 8 * 60 * 1000, () =>
    fetchJson(
      `https://api.mixcloud.com/search/?q=${encodeURIComponent(q)}&type=cloudcast&limit=${limit}`,
      { headers: { 'user-agent': DESKTOP_UA } }
    )
  );
  return ((data && data.data) || []).map(mapMixcloud).filter(Boolean).slice(0, limit);
}

async function deezerSearch(q, limit = 20) {
  const data = await cached(`dz:s:${q}:${limit}`, 10 * 60 * 1000, () =>
    fetchJson(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=${limit}`)
  );
  return (data.data || []).map((t) => mapDeezer(t)).filter(Boolean);
}

async function deezerChart(limit = 24) {
  const data = await cached(`dz:chart:${limit}`, 30 * 60 * 1000, () =>
    fetchJson(`https://api.deezer.com/chart/0/tracks?limit=${limit}`)
  );
  return (data.data || []).map((t) => mapDeezer(t)).filter(Boolean);
}

async function itunesSearch(q, limit = 20) {
  const data = await cached(`it:s:${q}:${limit}`, 10 * 60 * 1000, () =>
    fetchJson(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${limit}`
    )
  );
  return (data.results || []).map((t) => mapItunes(t)).filter(Boolean);
}

async function itunesChart(limit = 24) {
  const data = await cached(`it:chart:${limit}`, 30 * 60 * 1000, () =>
    fetchJson(`https://itunes.apple.com/us/rss/topalbums/limit=${limit}/json`).catch(() => null)
  );
  if (!data || !data.feed || !data.feed.entry) return [];
  return data.feed.entry
    .map((entry) => {
      const image = entry['im:image'] && entry['im:image'][entry['im:image'].length - 1];
      const artist = entry['im:artist'] && entry['im:artist'].label;
      const title = entry['im:name'] && entry['im:name'].label;
      const link = entry.link && (Array.isArray(entry.link) ? entry.link[0] : entry.link);
      return {
        id: `itunes:album:${encodeURIComponent(artist + title)}`,
        source: 'itunes',
        sourceName: SOURCES.itunes.name,
        title,
        artist,
        album: title,
        cover: image && image.label ? image.label.replace('170x170bb', '600x600bb') : '',
        duration: 0,
        audio: '',
        page: link && link.attributes ? link.attributes.href : '',
        playable: false
      };
    })
    .filter(Boolean);
}

let soundcloudClient = { value: '', expires: 0 };

async function soundcloudClientId() {
  if (soundcloudClient.value && soundcloudClient.expires > Date.now()) return soundcloudClient.value;
  const home = await fetchStream('https://soundcloud.com/', {
    headers: { 'user-agent': DESKTOP_UA, 'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8' }
  });
  if (!home.ok) throw new Error(`SoundCloud: ответ ${home.status}`);
  const html = await home.text();
  const scripts = [];
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+\.js[^"']*)["']/g)) {
    try {
      scripts.push(new URL(match[1], 'https://soundcloud.com/').toString());
    } catch {
      // пропускаем некорректные ссылки
    }
  }
  const unique = [...new Set(scripts)].slice(0, 24);
  const responses = await Promise.allSettled(
    unique.map((src) =>
      fetchStream(src, { headers: { 'user-agent': DESKTOP_UA, accept: '*/*' } }).then((res) =>
        res.ok ? res.text() : ''
      )
    )
  );
  for (const result of responses) {
    if (result.status !== 'fulfilled' || !result.value) continue;
    const match =
      result.value.match(/client_id\s*[:=]\s*["']([a-zA-Z0-9]{20,})["']/) ||
      result.value.match(/clientId\s*[:=]\s*["']([a-zA-Z0-9]{20,})["']/);
    if (match) {
      soundcloudClient = { value: match[1], expires: Date.now() + 6 * 60 * 60 * 1000 };
      return match[1];
    }
  }
  throw new Error('SoundCloud: не удалось получить публичный ключ');
}

async function soundcloudApi(path, retried = false) {
  const clientId = await soundcloudClientId();
  const url = `https://api-v2.soundcloud.com${path}${path.includes('?') ? '&' : '?'}client_id=${clientId}`;
  const response = await fetchStream(url, {
    headers: {
      'user-agent': DESKTOP_UA,
      accept: 'application/json',
      referer: 'https://soundcloud.com/'
    }
  });
  if (response.status === 401 && !retried) {
    soundcloudClient = { value: '', expires: 0 };
    return soundcloudApi(path, true);
  }
  if (!response.ok) throw new Error(`SoundCloud: ответ ${response.status}`);
  return response.json();
}

async function soundcloudSearch(q, limit) {
  const data = await cached(`sc:s:${q}:${limit}`, 10 * 60 * 1000, () =>
    soundcloudApi(
      `/search/tracks?q=${encodeURIComponent(q)}&limit=${limit}&offset=0&linked_partitioning=1`
    )
  );
  return (data.collection || [])
    .filter((t) => t && (t.kind === 'track' || t.id))
    .map(mapSoundcloud)
    .filter(Boolean)
    .slice(0, limit);
}

async function soundcloudManifest(id) {
  const key = `sc:m:${id}`;
  return cached(key, 8 * 60 * 1000, async () => {
    const clientId = await soundcloudClientId();
    const track = await soundcloudApi(`/tracks/${encodeURIComponent(id)}`);
    const transcodings = (track.media && track.media.transcodings) || [];
    const hls =
      transcodings.find(
        (t) => t.format && t.format.protocol === 'hls' && /aac_160k/i.test(t.preset || '')
      ) ||
      transcodings.find((t) => t.format && t.format.protocol === 'hls' && /mp4|aac/i.test(t.format.mime_type || '')) ||
      transcodings.find((t) => t.format && t.format.protocol === 'hls');
    if (!hls) throw new Error('SoundCloud: трек недоступен для прослушивания');
    const url = new URL(hls.url);
    url.searchParams.set('client_id', clientId);
    if (track.track_authorization) url.searchParams.set('track_authorization', track.track_authorization);
    const response = await fetchStream(url, {
      headers: { 'user-agent': DESKTOP_UA, accept: 'application/json', referer: 'https://soundcloud.com/' }
    });
    if (!response.ok) throw new Error(`SoundCloud: ответ ${response.status}`);
    const data = await response.json();
    if (!data.url) throw new Error('SoundCloud: не удалось получить поток');
    return data.url;
  });
}

function isSoundcloudMediaUrl(url) {
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) return false;
    return (
      parsed.hostname === 'soundcloud.cloud' ||
      parsed.hostname.endsWith('.soundcloud.cloud') ||
      parsed.hostname === 'sndcdn.com' ||
      parsed.hostname.endsWith('.sndcdn.com')
    );
  } catch {
    return false;
  }
}

let spotifyToken = { value: '', expires: 0, key: '' };

async function spotifyUserToken(ctx) {
  return ensureAccessToken(ctx, 'spotify');
}

async function spotifySearch(q, limit, ctx) {
  const userToken = await spotifyUserToken(ctx);
  let token = userToken;
  if (!token) {
    const oauth = (ctx.config && ctx.config.oauth && ctx.config.oauth.spotify) || {};
    const clientId = str(oauth.clientId) || str(ctx.integrations.spotifyClientId);
    const clientSecret = str(oauth.clientSecret) || str(ctx.integrations.spotifyClientSecret);
    if (!clientId || !clientSecret) throw new Error('Войдите в аккаунт Spotify');
    const key = clientId.slice(0, 8) + clientSecret.slice(0, 4);
    if (!spotifyToken.value || spotifyToken.expires < Date.now() || spotifyToken.key !== key) {
      const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const res = await fetchStream('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
          authorization: `Basic ${auth}`,
          'content-type': 'application/x-www-form-urlencoded'
        },
        body: 'grant_type=client_credentials'
      });
      if (!res.ok) throw new Error('Spotify: не удалось получить токен');
      const data = await res.json();
      spotifyToken = { value: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000, key };
    }
    token = spotifyToken.value;
  }
  const cacheKey = userToken ? `sp:u:${q}:${limit}:${userToken.slice(-6)}` : `sp:s:${q}:${limit}`;
  const data = await cached(cacheKey, 8 * 60 * 1000, () =>
    fetchJson(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=track&limit=${limit}`,
      { headers: { authorization: `Bearer ${token}` } }
    )
  );
  return ((data.tracks && data.tracks.items) || []).map(mapSpotify).filter(Boolean);
}

async function youtubeSearch(q, limit, ctx) {
  const key = str(ctx.integrations.youtubeApiKey);
  const token = await ensureAccessToken(ctx, 'youtube');
  if (!key && !token) throw new Error('Войдите в аккаунт YouTube');
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const authPart = key ? `&key=${encodeURIComponent(key)}` : '';
  const cacheKey = token ? `yt:u:${q}:${limit}:${token.slice(-6)}` : `yt:s:${q}:${limit}`;
  const data = await cached(cacheKey, 8 * 60 * 1000, () =>
    fetchJson(
      `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=${limit}&q=${encodeURIComponent(
        q
      )}${authPart}`,
      { headers }
    )
  );
  return (data.items || []).map(mapYoutube).filter(Boolean);
}

async function yandexSearch(q, limit, ctx) {
  // Поиск Яндекс Музыки доступен без авторизации — токен нужен только
  // для полных треков, поэтому запрос делаем без заголовка authorization,
  // если пользователь не вошёл в аккаунт.
  const token = (await ensureAccessToken(ctx, 'yandex')) || str(ctx.integrations.yandexToken);
  const headers = token ? { authorization: `OAuth ${token}` } : {};
  const path = `search?text=${encodeURIComponent(q)}&type=track&page=0&nocorrect=false`;
  const selected = await yandexProxy(ctx);
  const proxy = selected.proxy;
  const data = await cached(`ya:s:${q}:${limit}:${token ? token.slice(-6) : 'anon'}:${proxy || 'direct'}`, 8 * 60 * 1000, () =>
    yandexFetchJson(
      [
        `https://api.music.yandex.net/${path}`,
        `https://music.yandex.ru/api/v2.1/${path}`,
        `https://api.music.yandex.com/${path}`
      ],
      headers,
      selected.agent,
      proxy,
      ctx
    )
  );
  const tracks =
    (data.result && data.result.tracks && data.result.tracks.results) ||
    (data.result && data.result.results) ||
    [];
  return tracks.slice(0, limit).map(mapYandex).filter(Boolean);
}

async function yandexResolve(id, ctx) {
  const token = (await ensureAccessToken(ctx, 'yandex')) || str(ctx.integrations.yandexToken);
  const headers = { 'user-agent': 'Nothing/1.1' };
  if (token) headers.authorization = `OAuth ${token}`;
  const selected = await yandexProxy(ctx, { wait: true });
  const proxy = selected.proxy;
  const trackPath = `tracks/${encodeURIComponent(id)}/download-info`;
  const data = await yandexFetchJson(
    [
      `https://api.music.yandex.net/${trackPath}`,
      `https://music.yandex.ru/api/v2.1/${trackPath}`,
      `https://api.music.yandex.com/${trackPath}`
    ],
    headers,
    selected.agent,
    proxy,
    ctx
  );
  const infos = (data.result || []).filter((i) => i.codec === 'mp3' || i.codec === 'aac');
  if (!infos.length) throw new Error('Яндекс: нет доступного потока');
  const info = infos.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
  if (info.directLink) return info.directLink;
  if (!info.downloadInfoUrl) throw new Error('Яндекс: нет ссылки на поток');

  let xml = '';
  const xmlResponse = await curlRequest(info.downloadInfoUrl, { headers, proxy }).catch(() => null);
  if (xmlResponse && xmlResponse.status >= 200 && xmlResponse.status < 300) {
    xml = xmlResponse.text;
  } else {
    xml = await httpsRequest(info.downloadInfoUrl, headers, 9000, 0, selected.agent);
  }
  const pick = (name) => {
    const match = xml.match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`));
    return match ? match[1].trim() : '';
  };
  const host = pick('host');
  const filePath = pick('path');
  const ts = pick('ts');
  const s = pick('s');
  if (!host || !filePath || !ts || !s) throw new Error('Яндекс: не удалось получить адрес потока');

  // Алгоритм из официального клиента: sign = md5(salt + path[1:] + s)
  const SIGN_SALT = 'XGRlBW9FXlekgbPrRHuSiA';
  const sign = crypto
    .createHash('md5')
    .update(SIGN_SALT + filePath.slice(1) + s)
    .digest('hex');
  return `https://${host}/get-mp3/${sign}/${ts}${filePath}`;
}

// Возвращает прокси и агент для уже полученной ссылки на аудио/обложку Яндекса.
function yandexMediaProxy(ctx) {
  const manual = ctx && ctx.settings && ctx.settings.yandexUseProxy ? proxyUrlFor(ctx, 'yandex') : '';
  const proxy = manual || yandexAutoProxy;
  return { proxy, agent: proxy ? createProxyAgent(proxy) : null };
}

function mapVkBridgeTrack(t) {
  if (!t) return null;
  const owner = t.owner_id != null ? t.owner_id : t.ownerId;
  const id = t.id != null ? t.id : t.audioId;
  const artist = str(t.artist) || str(t.artist_name) || 'VK Музыка';
  const audio = str(t.url) || str(t.audio_url) || str(t.audio) || str(t.stream) || str(t.download);
  const title = str(t.title);
  if (!owner || !id || !title || !audio) return null;
  return {
    id: `vk:${owner}_${id}`,
    source: 'vk',
    sourceName: SOURCES.vk.name,
    title,
    artist,
    album: str(t.album && t.album.title) || str(t.album_title),
    cover:
      str(t.cover) ||
      str(t.cover_url) ||
      str(t.thumb && (t.thumb.photo_600 || t.thumb.photo_300)) ||
      str(t.album && t.album.thumb && t.album.thumb.photo_600),
    duration: Number(t.duration) || 0,
    audio,
    page: str(t.page) || str(t.permalink) || `https://vk.com/audio?q=${encodeURIComponent(title)}`,
    playable: /^https?:\/\//i.test(audio)
  };
}

async function vkBridgeSearch(q, limit, ctx) {
  const base = vkBridgeUrl(ctx);
  if (!base) return [];
  const url = `${base}/search?q=${encodeURIComponent(q)}&count=${limit}`;
  const data = await cached(`vk:b:${url}:${limit}`, 8 * 60 * 1000, async () => {
    const response = await fetchStream(url, {
      headers: { 'user-agent': DESKTOP_UA, accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error(`VK bridge: ответ ${response.status}`);
    return response.json();
  });
  const items = Array.isArray(data) ? data : data.items || data.tracks || data.result || data.response?.items || [];
  return items.map(mapVkBridgeTrack).filter(Boolean).slice(0, limit);
}

async function vkSearch(q, limit, ctx) {
  const token = vkToken(ctx) || (await ensureAccessToken(ctx, 'vk'));
  if (!token) {
    const bridged = await vkBridgeSearch(q, limit, ctx);
    if (bridged.length) return bridged;
    throw new Error(
      vkBridgeUrl(ctx)
        ? 'VK: мост не вернул треки. Проверьте адрес моста в настройках или подключите токен VK.'
        : 'VK: официальный поиск требует токен. Укажите токен или адрес моста в Настройках → Интеграции.'
    );
  }
  try {
    const data = await cached(`vk:s:${q}:${limit}:${token.slice(-6)}`, 8 * 60 * 1000, () =>
      fetchJson(
        `https://api.vk.com/method/audio.search?q=${encodeURIComponent(q)}&count=${limit}&access_token=${encodeURIComponent(
          token
        )}&v=5.131`
      )
    );
    if (data.error) throw new Error(data.error.error_msg || 'VK: ошибка');
    const official = ((data.response && data.response.items) || []).map(mapVk).filter(Boolean);
    if (official.length) return official;
  } catch (err) {
    const bridged = await vkBridgeSearch(q, limit, ctx);
    if (bridged.length) return bridged;
    throw err;
  }
  const bridged = await vkBridgeSearch(q, limit, ctx);
  if (bridged.length) return bridged;
  return [];
}

async function bandcampSearch(q, limit, ctx) {
  const proxied = Boolean(bandcampAgent(ctx));
  const data = await cached(`bc:s:${q}:${limit}:${proxied ? 'proxy' : 'direct'}`, 8 * 60 * 1000, async () => {
    const response = await bandcampFetch(
      'https://bandcamp.com/api/bcsearch_public_api/1/autocomplete_elastic',
      ctx,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': 'Nothing/1.1',
          origin: 'https://bandcamp.com',
          referer: 'https://bandcamp.com/'
        },
        body: new URLSearchParams({
          search_text: q,
          search_filter: 't',
          full_page: 'false',
          fan_id: '0'
        }).toString()
      }
    );
    try {
      return JSON.parse(response.text);
    } catch {
      throw new Error('Bandcamp: неверный ответ поиска');
    }
  });
  if (data && data.__api_special__) throw new Error('Bandcamp: поиск временно недоступен');
  const results = (data.auto && data.auto.results) || [];
  return results.map(mapBandcamp).filter(Boolean).slice(0, limit);
}

async function bandcampResolve(encodedPage, ctx) {
  let page;
  try {
    page = Buffer.from(encodedPage, 'base64url').toString('utf8');
  } catch {
    throw new Error('Bandcamp: неверная ссылка на трек');
  }
  if (!/^https:\/\/[a-z0-9.-]+\.bandcamp\.com\/track\//i.test(page)) {
    throw new Error('Bandcamp: неверная ссылка на трек');
  }
  const response = await bandcampFetch(page, ctx, {
    headers: { 'user-agent': 'Mozilla/5.0 (Nothing)', accept: 'text/html' }
  });
  const match = response.text.match(/data-tralbum="([^"]+)"/);
  if (!match) throw new Error('Bandcamp: не удалось получить поток');
  const data = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
  const info = (data.trackinfo || [])[0];
  const url = info && info.file && (info.file['mp3-128'] || info.file['mp3-128-vbr'] || info.file.aac);
  if (!url) throw new Error('Bandcamp: трек недоступен для прослушивания');
  return url;
}

async function searchOne(source, q, limit, ctx) {
  switch (source) {
    case 'deezer':
      return deezerSearch(q, limit);
    case 'itunes':
      return itunesSearch(q, limit);
    case 'spotify':
      return spotifySearch(q, limit, ctx);
    case 'youtube':
      return youtubeSearch(q, limit, ctx);
    case 'yandex':
      return yandexSearch(q, limit, ctx);
    case 'vk':
      return vkSearch(q, limit, ctx);
    case 'bandcamp':
      return bandcampSearch(q, limit, ctx);
    case 'soundcloud':
      return soundcloudSearch(q, limit);
    case 'audiomack':
      return audiomackSearch(q, limit, ctx);
    case 'mixcloud':
      return mixcloudSearch(q, limit, ctx);
    default:
      return [];
  }
}

async function searchAll(q, sources, ctx, limit = 20) {
  const list = sources && sources.length ? sources : ['deezer', 'itunes'];
  const settled = await Promise.allSettled(list.map((source) => searchOne(source, q, limit, ctx)));
  const tracks = [];
  const errors = [];
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      tracks.push(...result.value);
    } else {
      errors.push({ source: list[index], message: String(result.reason && result.reason.message) });
    }
  });
  if (!tracks.length) {
    const fallback = await itunesSearch(q, limit).catch(() => []);
    tracks.push(...fallback);
  }
  return { tracks: dedupe(tracks), errors };
}

function loginInfo(ctx, id) {
  const info = connectedInfo(ctx.integrations, id);
  return {
    ...info,
    configured: Boolean(ctx.config && providerConfigured(ctx.config, id))
  };
}

function providerStatus(ctx) {
  const i = ctx.integrations;
  const oauthNote = (id, connected, fallback) => {
    if (connected) return 'Аккаунт подключён';
    return fallback;
  };
  const legacySpotify = Boolean(i.spotifyClientId && i.spotifyClientSecret);
  const legacyYoutube = Boolean(i.youtubeApiKey);
  const legacyYandex = Boolean(i.yandexToken);
  const legacyVk = Boolean(i.vkToken) || Boolean(vkBridgeUrl(ctx));
  const dz = connectedInfo(i, 'deezer').connected;
  const sp = connectedInfo(i, 'spotify').connected || legacySpotify;
  const yt = connectedInfo(i, 'youtube').connected || legacyYoutube;
  const ya = connectedInfo(i, 'yandex').connected || legacyYandex;
  const vk = connectedInfo(i, 'vk').connected || legacyVk;
  return {
    deezer: {
      ...SOURCES.deezer,
      ready: true,
      playable: true,
      note: dz ? 'Аккаунт подключён · поиск доступен и без входа' : 'Работает без входа (вход — по желанию)',
      login: loginInfo(ctx, 'deezer')
    },
    itunes: { ...SOURCES.itunes, ready: true, playable: true, note: 'Работает без входа' },
    spotify: {
      ...SOURCES.spotify,
      ready: sp,
      playable: false,
      note: oauthNote('spotify', sp, 'Войдите в Spotify для поиска'),
      login: loginInfo(ctx, 'spotify')
    },
    youtube: {
      ...SOURCES.youtube,
      ready: yt,
      playable: false,
      note: oauthNote('youtube', yt, 'Войдите в YouTube Music'),
      login: loginInfo(ctx, 'youtube')
    },
    yandex: {
      ...SOURCES.yandex,
      ready: true,
      playable: true,
      note: ya
        ? 'Аккаунт подключён · полные треки'
        : 'Поиск без входа · 30 секунд · авто-прокси при 403',
      login: loginInfo(ctx, 'yandex')
    },
    bandcamp: {
      ...SOURCES.bandcamp,
      ready: true,
      playable: true,
      note: 'Работает без входа и регистрации'
    },
    soundcloud: {
      ...SOURCES.soundcloud,
      ready: true,
      playable: true,
      note: 'Работает без входа · публичный каталог'
    },
    audiomack: {
      ...SOURCES.audiomack,
      ready: true,
      playable: true,
      note: 'Работает без входа и регистрации · поиск и потоки'
    },
    mixcloud: {
      ...SOURCES.mixcloud,
      ready: true,
      playable: false,
      note: 'Поиск работает без входа · воспроизведение может быть недоступно в вашем регионе'
    },
    vk: {
      ...SOURCES.vk,
      ready: vk,
      playable: true,
      note: vk
        ? 'Поиск через токен или мост · полные треки'
        : 'Официальный API требует токен; без входа нужен мост',
      login: loginInfo(ctx, 'vk')
    }
  };
}

function seedsFromUser(ud) {
  const artists = new Map();
  const push = (track) => {
    if (!track || !track.artist) return;
    const name = track.artist.split(',')[0].trim();
    if (!name) return;
    artists.set(name, (artists.get(name) || 0) + 1);
  };
  Object.values(ud.likes || {}).forEach(push);
  (ud.history || []).slice(0, 80).forEach((item) => push(item.track));
  return [...artists.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name]) => name);
}

async function homeSections(ctx, ud) {
  const featuredQueries = ['phonk', 'slowed reverb', 'indie', 'electronic'];
  const seeds = seedsFromUser(ud);
  const [chart, forYouRaw, discovery, fresh, releases, ...featuredParts] = await Promise.all([
    deezerChart(20).catch(() => itunesChart(20).catch(() => [])),
    seeds.length
      ? Promise.all(seeds.slice(0, 3).map((s) => deezerSearch(s, 8).catch(() => [])))
      : deezerSearch('phonk mix', 16).catch(() => []),
    deezerSearch('underground indie', 16).catch(() => []),
    deezerSearch('new music 2026', 16).catch(() => []),
    deezerSearch('album release', 16).catch(() => []),
    ...featuredQueries.map((q) => deezerSearch(q, 6).catch(() => []))
  ]);

  const forYou = Array.isArray(forYouRaw[0]) ? forYouRaw.flat() : forYouRaw;
  const featured = dedupe(Array.isArray(featuredParts) ? featuredParts.flat() : []).slice(0, 4);

  return {
    featured,
    sections: [
      { id: 'for-you', title: 'Для вас', subtitle: 'Собрано под ваш вкус', tracks: shuffle(dedupe(forYou)).slice(0, 16) },
      { id: 'chart', title: 'Популярное сейчас', subtitle: 'Deezer · глобальный чарт', tracks: chart.slice(0, 16) },
      { id: 'discovery', title: 'Открытия', subtitle: 'Незнакомые имена', tracks: discovery.slice(0, 16) },
      { id: 'fresh', title: 'Новое', subtitle: 'Свежие находки', tracks: fresh.slice(0, 16) },
      { id: 'releases', title: 'Релизы', subtitle: 'Только что вышло', tracks: releases.slice(0, 16) }
    ].filter((s) => s.tracks.length)
  };
}

async function smartSections(ctx, ud, mode = 'normal') {
  const seeds = seedsFromUser(ud);
  const modeInfo = MODES[mode] || MODES.normal;
  const recent = (ud.history || [])
    .slice(0, 60)
    .map((item) => item && item.track)
    .filter((track) => track && track.title);
  const recentArtists = [];
  for (const track of recent) {
    const name = String(track.artist || '').split(',')[0].trim();
    if (name && !recentArtists.includes(name)) recentArtists.push(name);
    if (recentArtists.length >= 5) break;
  }

  const fetchMany = async (queries, limit) => {
    const parts = await Promise.all(queries.map((query) => deezerSearch(query, limit).catch(() => [])));
    return parts.flat();
  };

  const [tasteRaw, recentRaw, moodRaw, discoveryRaw] = await Promise.all([
    fetchMany(seeds.length ? seeds.slice(0, 4) : ['phonk mix', 'indie electronic'], 8),
    fetchMany(recentArtists.length ? recentArtists.slice(0, 3) : ['popular indie'], 8),
    fetchMany(modeInfo.queries.slice(0, 3), 8),
    fetchMany(['new music 2026', 'underground indie', 'bedroom pop'], 10)
  ]);

  const used = new Set();
  const take = (list, limit) => {
    const out = [];
    for (const track of dedupe(list)) {
      const key = trackKey(track);
      if (used.has(key)) continue;
      used.add(key);
      out.push(track);
      if (out.length >= limit) break;
    }
    return out;
  };

  const sections = [
    {
      id: 'taste',
      title: 'По вашему вкусу',
      subtitle: seeds.length
        ? `На основе лайков и истории: ${seeds.slice(0, 3).join(', ')}`
        : 'Ставьте лайки — подборка станет точнее',
      tracks: take(tasteRaw, 16)
    },
    {
      id: 'continue',
      title: 'Продолжить прослушивание',
      subtitle: recentArtists.length
        ? `Похоже на то, что вы слушали: ${recentArtists.slice(0, 3).join(', ')}`
        : 'Подборка по вашей недавней истории',
      tracks: take(recentRaw, 16)
    },
    {
      id: 'mood',
      title: `Под настроение: ${modeInfo.label}`,
      subtitle: `Режим «Моей волны»: ${modeInfo.label}`,
      tracks: take(moodRaw, 16)
    },
    {
      id: 'discover',
      title: 'Новое для вас',
      subtitle: 'Свежие и незнакомые имена',
      tracks: take(discoveryRaw, 16)
    },
    {
      id: 'history',
      title: 'Из вашей истории',
      subtitle: 'Треки, к которым можно вернуться',
      tracks: take(recent, 12)
    }
  ].filter((section) => section.tracks.length);

  return { mode, seeds: seeds.slice(0, 5), sections };
}

async function buildWave(ctx, ud, mode = 'normal', limit = 30) {
  const modeInfo = MODES[mode] || MODES.normal;
  const seeds = seedsFromUser(ud);
  const jobs = modeInfo.queries.map((q) => deezerSearch(q, 8).catch(() => []));
  if (seeds.length) {
    seeds.slice(0, 3).forEach((seed) => jobs.push(deezerSearch(seed, 8).catch(() => [])));
  }
  const parts = await Promise.all(jobs);
  let tracks = shuffle(dedupe(parts.flat())).slice(0, limit);
  if (tracks.length < limit) {
    const extra = await deezerChart(limit).catch(() => []);
    tracks = dedupe([...tracks, ...extra]).slice(0, limit);
  }
  if (!tracks.length) {
    tracks = await itunesSearch(modeInfo.queries[0], limit).catch(() => []);
  }
  return { tracks: tracks.slice(0, limit), seeds: seeds.slice(0, 5), mode };
}

function isProxyAllowed(url) {
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) return false;
    return PROXY_HOSTS.some((host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

async function resolveAudio(query, ctx) {
  const raw = String(query || '');
  if (raw.startsWith('yandex:')) {
    return yandexResolve(raw.slice('yandex:'.length), ctx);
  }
  if (raw.startsWith('bandcamp:')) {
    return bandcampResolve(raw.slice('bandcamp:'.length), ctx);
  }
  if (raw.startsWith('soundcloud:')) {
    return soundcloudManifest(raw.slice('soundcloud:'.length), ctx);
  }
  if (raw.startsWith('audiomack:')) {
    return audiomackResolve(raw.slice('audiomack:'.length), ctx);
  }
  return raw;
}

module.exports = {
  MODES,
  SOURCES,
  bandcampAgent,
  buildWave,
  yandexAgent,
  yandexMediaProxy,
  yandexProxy,
  proxyPool,
  ctxFor,
  dedupe,
  homeSections,
  isProxyAllowed,
  isSoundcloudMediaUrl,
  providerStatus,
  resolveAudio,
  searchAll,
  shuffle,
  smartSections,
  seedsFromUser,
  soundcloudManifest
};
