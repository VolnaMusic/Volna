'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < buf.length; i += 1) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function hex(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function render(size) {
  const S = size;
  const px = Buffer.alloc(S * S * 4);
  const radius = S * 0.235;
  const accent = hex('#ff2d55');
  const accent2 = hex('#ff7a9c');
  const violet = hex('#8b5cf6');
  const deep = hex('#1a0b12');
  const dark = hex('#08080b');

  const inRounded = (x, y) => {
    const r = radius;
    if (x < r && y < r) return (x - r) ** 2 + (y - r) ** 2 <= r * r;
    if (x > S - r && y < r) return (x - (S - r)) ** 2 + (y - r) ** 2 <= r * r;
    if (x < r && y > S - r) return (x - r) ** 2 + (y - (S - r)) ** 2 <= r * r;
    if (x > S - r && y > S - r) return (x - (S - r)) ** 2 + (y - (S - r)) ** 2 <= r * r;
    return true;
  };

  const waveY = (x) =>
    S * 0.5 +
    Math.sin((x / S) * Math.PI * 2.1 + 0.7) * S * 0.115 +
    Math.sin((x / S) * Math.PI * 5.3 + 0.2) * S * 0.028;

  const lines = [
    { offset: 0, width: S * 0.045, color: accent, glow: S * 0.11 },
    { offset: -S * 0.085, width: S * 0.022, color: accent2, glow: S * 0.06 },
    { offset: S * 0.088, width: S * 0.02, color: violet, glow: S * 0.06 }
  ];

  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const i = (y * S + x) * 4;
      const mask = inRounded(x, y) ? 1 : 0;
      const t = y / S;
      // вертикальный градиент корпуса
      let r = dark[0] + (deep[0] - dark[0]) * (1 - t) * 0.55;
      let g = dark[1] + (deep[1] - dark[1]) * (1 - t) * 0.55;
      let b = dark[2] + (deep[2] - dark[2]) * (1 - t) * 0.55;
      // лёгкое свечение сверху
      const top = Math.max(0, 1 - t * 2.2) * 0.5;
      r += 40 * top;
      g += 8 * top;
      b += 20 * top;

      // волны
      for (const line of lines) {
        const d = Math.abs(y - waveY(x) - line.offset);
        const core = Math.max(0, 1 - d / line.width);
        const glow = Math.max(0, 1 - d / line.glow);
        const a = Math.min(1, core * 0.95 + glow * 0.28);
        if (a > 0) {
          r = r * (1 - a) + line.color[0] * a;
          g = g * (1 - a) + line.color[1] * a;
          b = b * (1 - a) + line.color[2] * a;
        }
      }

      // блик в левом верхнем углу
      const shine = Math.max(0, 1 - Math.hypot(x - S * 0.28, y - S * 0.2) / (S * 0.45)) ** 3;
      r += shine * 26;
      g += shine * 10;
      b += shine * 18;

      px[i] = Math.min(255, Math.round(r));
      px[i + 1] = Math.min(255, Math.round(g));
      px[i + 2] = Math.min(255, Math.round(b));
      px[i + 3] = Math.round(255 * mask);
    }
  }
  return encodePng(S, S, px);
}

function makeIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + pngs.length * 16;
  for (const { size, data } of pngs) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e[2] = 0;
    e[3] = 0;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });
const big = render(512);
fs.writeFileSync(path.join(outDir, 'icon.png'), big);
const ico = makeIco([
  { size: 256, data: render(256) },
  { size: 128, data: render(128) },
  { size: 64, data: render(64) },
  { size: 32, data: render(32) }
]);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);
console.log('Иконки готовы:', path.join(outDir, 'icon.ico'));
