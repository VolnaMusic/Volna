'use strict';

const https = require('https');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { SocksProxyAgent } = require('socks-proxy-agent');

/**
 * Приводит адрес прокси к виду, понятному curl и http-агентам.
 * Пользователи часто вводят «127.0.0.1:7890» без схемы.
 */
function normalizeProxyUrl(url) {
  let value = String(url || '').trim();
  if (!value) return '';
  value = value.replace(/^socks:\/\//i, 'socks5://');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `http://${value}`;
  try {
    const parsed = new URL(value);
    if (!parsed.hostname) return '';
    return value;
  } catch {
    return '';
  }
}

function createProxyAgent(url) {
  const value = normalizeProxyUrl(url);
  if (!value) return null;
  try {
    const parsed = new URL(value);
    const scheme = parsed.protocol.replace(/:$/, '');
    if (/^socks[45]h?$/i.test(scheme)) return new SocksProxyAgent(value);
    // Все целевые адреса Nothing — HTTPS, поэтому даже обычный http-прокси
    // должен использовать CONNECT + TLS (иначе запрос уйдёт открытым текстом).
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return new HttpsProxyAgent(value);
  } catch {
    // некорректный адрес — работаем напрямую
  }
  return null;
}

/** Универсальный HTTPS-запрос с поддержкой внешнего прокси и редиректов. */
function requestText(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body = null,
    agent = null,
    timeout = 15000,
    redirects = 0
  } = options;
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method,
        agent,
        // Явный ALPN обходит антибот-проверку Bandcamp при прямых запросах
        ALPNProtocols: ['http/1.1'],
        headers: { 'user-agent': 'Nothing/1.1', ...headers }
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 4) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return requestText(next, { ...options, redirects: redirects + 1 }).then(resolve, reject);
        }
        let text = '';
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      }
    );
    req.setTimeout(timeout, () => req.destroy(new Error('Превышено время ожидания')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

module.exports = { createProxyAgent, normalizeProxyUrl, requestText };
