'use strict';

const path = require('path');
const { createApp } = require('./app');
const { loadConfig } = require('./config');
const { startHttpsProxy } = require('./https-proxy');
const { listenHost } = require('./network');

const config = loadConfig();
const app = createApp({ dataDir: path.join(__dirname, '..', 'data'), config });
const port = Number(process.env.PORT) || config.port || 45871;

const server = app.listen(port, listenHost(config), () => {
  console.log('');
  console.log('  Nothing запущена:  http://127.0.0.1:' + port);
  console.log('  Данные:          ' + path.join(__dirname, '..', 'data'));
  if (config.httpsProxy !== false) {
    try {
      startHttpsProxy({
        port: Number(config.httpsProxyPort) || 45872,
        targetPort: port,
        pfxPath: path.join(__dirname, '..', 'certs', 'localhost.pfx')
      });
      console.log('  HTTPS callback:  https://localhost:' + (Number(config.httpsProxyPort) || 45872));
    } catch (err) {
      console.log('  HTTPS callback:  не запущен (' + err.message + ')');
    }
  }
  console.log('');
});

// Аккуратно сохраняем зашифрованные базы перед выходом.
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  try {
    if (app.locals.store) app.locals.store.flush();
    if (app.locals.socialStore) app.locals.socialStore.flush();
  } catch (err) {
    console.error('[shutdown]', err.message);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
