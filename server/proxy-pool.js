'use strict';

const https = require('https');
const { createProxyAgent, normalizeProxyUrl, requestText } = require('./proxy-agent');

// Публичные списки прокси обновляются волонтёрами. Nothing берёт отсюда только
// адрес host:port, проверяет его на конкретном сервисе и кэширует рабочий
// вариант. Никакие пользовательские данные через такие прокси не идут —
// только публичные запросы к музыкальным API.
const LIST_URLS = [
  'https://raw.githubusercontent.com/proxifly/free-proxy-list/main/proxies/all/data.txt',
  'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt',
  'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt'
];

const SERVICE_TARGETS = {
  yandex: 'https://api.music.yandex.net/search?text=test&type=track&page=0',
  bandcamp: 'https://bandcamp.com/api/bcsearch_public_api/1/autocomplete_elastic',
  vk: 'https://api.vk.com/method/utils.getServerTime?v=5.131',
  soundcloud: 'https://api-v2.soundcloud.com/',
  deezer: 'https://api.deezer.com/search?q=test&limit=1',
  itunes: 'https://itunes.apple.com/search?term=test&media=music&limit=1',
  spotify: 'https://api.spotify.com/v1/search?q=test&type=track&limit=1',
  youtube: 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=test'
};

const LIST_TTL = 60 * 60 * 1000;
const PROXY_TTL = 8 * 60 * 1000;
const FAIL_TTL = 60 * 1000;

let listCache = { urls: [], fetchedAt: 0 };
let working = new Map();
let refreshing = new Map();

function parseList(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const normalized = normalizeProxyUrl(line);
    if (!normalized) continue;
    try {
      const parsed = new URL(normalized);
      if (!/^(https?|socks[45]h?):$/i.test(parsed.protocol)) continue;
      if (!/^[\d.]+$/.test(parsed.hostname) && !/^[a-z0-9.-]+$/i.test(parsed.hostname)) continue;
      out.push(normalized);
    } catch {
      // некорректная строка списка — пропускаем
    }
  }
  return [...new Set(out)];
}

async function refreshList(force = false) {
  if (!force && listCache.urls.length && Date.now() - listCache.fetchedAt < LIST_TTL) return listCache.urls;
  const results = await Promise.allSettled(
    LIST_URLS.map((url) =>
      fetch(url, { signal: AbortSignal.timeout(9000) }).then((res) => (res.ok ? res.text() : ''))
    )
  );
  const urls = [];
  for (const result of results) {
    if (result.status === 'fulfilled') urls.push(...parseList(result.value));
  }
  if (urls.length) listCache = { urls: [...new Set(urls)], fetchedAt: Date.now() };
  return listCache.urls;
}

function checkProxy(url, target, timeout = 4500) {
  return new Promise((resolve) => {
    const agent = createProxyAgent(url);
    if (!agent) return resolve(false);
    const request = https.get(
      target,
      {
        agent,
        ALPNProtocols: ['http/1.1'],
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; Nothing/1.1)', accept: '*/*' },
        timeout
      },
      (res) => {
        res.resume();
        // 403/429 означает, что этот прокси тоже заблокирован сервисом.
        resolve(res.statusCode >= 200 && res.statusCode < 400);
      }
    );
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

async function probe(service, limit = 12) {
  const target = SERVICE_TARGETS[service] || SERVICE_TARGETS.yandex;
  const urls = await refreshList();
  if (!urls.length) return '';
  // Берём случайную выборку: публичные списки содержат много мёртвых адресов.
  const sample = urls
    .map((url) => ({ url, sort: Math.random() }))
    .sort((a, b) => a.sort - b.sort)
    .slice(0, limit)
    .map((item) => item.url);
  for (let index = 0; index < sample.length; index += 4) {
    const batch = sample.slice(index, index + 4);
    const results = await Promise.all(batch.map((url) => checkProxy(url, target).then((ok) => ({ url, ok }))));
    const hit = results.find((item) => item.ok);
    if (hit) return hit.url;
  }
  return '';
}

async function refreshService(service, force = false) {
  if (refreshing.has(service)) return refreshing.get(service);
  const cached = working.get(service);
  if (!force && cached && cached.url && Date.now() - cached.checkedAt < PROXY_TTL) {
    return cached.url;
  }
  if (!force && cached && !cached.url && Date.now() - cached.checkedAt < FAIL_TTL) {
    return '';
  }
  const job = probe(service)
    .then((url) => {
      working.set(service, { url, checkedAt: Date.now() });
      return url;
    })
    .catch(() => {
      working.set(service, { url: '', checkedAt: Date.now() });
      return '';
    })
    .finally(() => refreshing.delete(service));
  refreshing.set(service, job);
  return job;
}

async function getProxy(service, { wait = false } = {}) {
  const cached = working.get(service);
  if (cached && Date.now() - cached.checkedAt < PROXY_TTL) return cached.url;
  const job = refreshService(service);
  if (wait) return job;
  // Не блокируем поиск ожиданием проверки — вернём адрес на следующем запросе.
  return cached && cached.url ? cached.url : '';
}

async function testProxy(url, service = 'yandex') {
  const normalized = normalizeProxyUrl(url);
  if (!normalized) return { ok: false, error: 'Некорректный адрес прокси' };
  const target = SERVICE_TARGETS[service] || SERVICE_TARGETS.yandex;
  const ok = await checkProxy(normalized, target, 8000);
  return { ok, proxy: normalized, service };
}

async function status() {
  const services = Object.keys(SERVICE_TARGETS);
  const urls = await refreshList().catch(() => []);
  return {
    available: urls.length,
    sources: LIST_URLS,
    services: Object.fromEntries(
      services.map((service) => {
        const cached = working.get(service);
        return [service, { proxy: cached && cached.url ? cached.url : '', checkedAt: cached ? cached.checkedAt : 0 }];
      })
    )
  };
}

async function checkWithProxy(url, proxy) {
  const agent = createProxyAgent(proxy);
  if (!agent) throw new Error('Некорректный прокси');
  const response = await requestText(url, { agent, timeout: 12000 });
  if (response.status < 200 || response.status >= 300) {
    const error = new Error(`HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.text;
}

async function invalidate(service) {
  working.set(service, { url: '', checkedAt: 0 });
  if (service) await refreshService(service, true);
  else for (const key of SERVICE_TARGETS) await refreshService(key, true);
}

module.exports = {
  getProxy,
  probe,
  refreshList,
  status,
  testProxy,
  checkWithProxy,
  invalidate,
  SERVICE_TARGETS
};
