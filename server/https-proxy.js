'use strict';

const fs = require('fs');
const http = require('http');
const https = require('https');

/**
 * Локальный HTTPS-прокси для OAuth-провайдеров, которые требуют https
 * (например VK). Принимает https://localhost:<port> и передаёт запросы
 * на основной HTTP-сервер Nothing.
 */
function startHttpsProxy({ port = 45872, targetPort = 45871, pfxPath, passphrase = 'volna' } = {}) {
  if (!pfxPath || !fs.existsSync(pfxPath)) {
    throw new Error('Не найден сертификат для HTTPS-прокси');
  }
  const pfx = fs.readFileSync(pfxPath);
  const server = https.createServer({ pfx, passphrase }, (req, res) => {
    const upstream = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: `127.0.0.1:${targetPort}` }
      },
      (response) => {
        res.writeHead(response.statusCode || 502, response.headers);
        response.pipe(res);
      }
    );
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Nothing HTTPS proxy: основной сервер недоступен');
    });
    req.pipe(upstream);
  });
  server.listen(port, '127.0.0.1');
  return server;
}

module.exports = { startHttpsProxy };
