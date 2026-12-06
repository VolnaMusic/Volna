'use strict';

const os = require('os');

function lanAddresses() {
  const out = [];
  for (const [name, interfaces] of Object.entries(os.networkInterfaces())) {
    for (const iface of interfaces || []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      out.push({ name, address: iface.address });
    }
  }
  return out;
}

function serverInfo(config, req) {
  const configuredHost = String((config.network && config.network.host) || config.host || '127.0.0.1');
  const bound = configuredHost === '0.0.0.0' || configuredHost === '::';
  const port = Number(req && req.socket && req.socket.localPort) || Number(config.port) || 45871;
  const addresses = bound ? lanAddresses() : [];
  return {
    host: configuredHost,
    port,
    bound,
    scope: bound ? 'lan' : 'local',
    addresses,
    urls: bound
      ? addresses.map((item) => `http://${item.address}:${port}`)
      : [`http://127.0.0.1:${port}`],
    note: bound
      ? 'Сервер доступен всем устройствам вашей сети. Откройте один из адресов на другом устройстве и войдите в общий аккаунт.'
      : 'Сервер доступен только на этом компьютере. Включите общий доступ в Настройках → Сервер, чтобы другие устройства видели ленту и сообщения.'
  };
}

function listenHost(config) {
  return String((config.network && config.network.host) || config.host || '127.0.0.1');
}

module.exports = { serverInfo, listenHost, lanAddresses };
