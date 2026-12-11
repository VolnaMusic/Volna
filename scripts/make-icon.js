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

// 7x7 dot-matrix "N" — the Nothing-style mark.
const GLYPH = [
  '1000001',
  '1100001',
  '1010001',
  '1001001',
  '1000101',
  '1000011',
  '1000001'
];

const INK = [242, 242, 242];
const RED = [215, 25, 33];
const BG = [0, 0, 0];

function render(size) {
  const S = size;
  const px = Buffer.alloc(S * S * 4);
  const radius = S * 0.225;
  const inRounded = (x, y) => {
    const r = radius;
    if (x < r && y < r) return (x - r) ** 2 + (y - r) ** 2 <= r * r;
    if (x > S - r && y < r) return (x - (S - r)) ** 2 + (y - r) ** 2 <= r * r;
    if (x < r && y > S - r) return (x - r) ** 2 + (y - (S - r)) ** 2 <= r * r;
    if (x > S - r && y > S - r) return (x - (S - r)) ** 2 + (y - (S - r)) ** 2 <= r * r;
    return true;
  };

  // Grid geometry: 7x7 dots centred, generous padding.
  const grid = GLYPH.length;
  const pad = S * 0.235;
  const span = S - pad * 2;
  const step = span / (grid - 1);
  const dotR = step * 0.27;

  // Accent dot: bottom-right corner of the mark, outside the letter column.
  const redCx = S * 0.5 + span * 0.5 + step * 0.62;
  const redCy = S * 0.5 + span * 0.5 + step * 0.62;
  const redR = dotR * 1.05;

  const dots = [];
  for (let row = 0; row < grid; row += 1) {
    for (let col = 0; col < grid; col += 1) {
      if (GLYPH[row][col] !== '1') continue;
      dots.push({
        cx: pad + col * step,
        cy: pad + row * step,
        r: dotR
      });
    }
  }

  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const i = (y * S + x) * 4;
      const mask = inRounded(x, y) ? 1 : 0;
      let r = BG[0];
      let g = BG[1];
      let b = BG[2];

      // Faint dot-grid texture in the plate (Nothing OS background motif).
      const gx = ((x + step * 0.5) % step) - step * 0.5;
      const gy = ((y + step * 0.5) % step) - step * 0.5;
      const gridDist = Math.hypot(gx, gy);
      const gridAlpha = Math.max(0, 1 - gridDist / (step * 0.075)) * 0.09;
      r += 255 * gridAlpha;
      g += 255 * gridAlpha;
      b += 255 * gridAlpha;

      const paint = (cx, cy, rr, color, alphaScale = 1) => {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const a = Math.max(0, Math.min(1, (rr - d) / 1.4)) * alphaScale;
        if (a <= 0) return;
        r = r * (1 - a) + color[0] * a;
        g = g * (1 - a) + color[1] * a;
        b = b * (1 - a) + color[2] * a;
      };

      for (const dot of dots) paint(dot.cx, dot.cy, dot.r, INK);
      paint(redCx, redCy, redR, RED);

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

function svg() {
  const S = 512;
  const grid = GLYPH.length;
  const pad = S * 0.235;
  const span = S - pad * 2;
  const step = span / (grid - 1);
  const dotR = step * 0.27;
  const circles = [];
  for (let row = 0; row < grid; row += 1) {
    for (let col = 0; col < grid; col += 1) {
      if (GLYPH[row][col] !== '1') continue;
      circles.push(`<circle cx="${(pad + col * step).toFixed(1)}" cy="${(pad + row * step).toFixed(1)}" r="${dotR.toFixed(1)}"/>`);
    }
  }
  const redCx = S * 0.5 + span * 0.5 + step * 0.62;
  const redCy = S * 0.5 + span * 0.5 + step * 0.62;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" role="img" aria-label="Nothing">
  <rect width="${S}" height="${S}" rx="${(S * 0.225).toFixed(1)}" fill="#000"/>
  <g fill="#f2f2f2">${circles.join('')}</g>
  <circle cx="${redCx.toFixed(1)}" cy="${redCy.toFixed(1)}" r="${(dotR * 1.05).toFixed(1)}" fill="#d71921"/>
</svg>
`;
}

const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), render(512));
const ico = makeIco([
  { size: 256, data: render(256) },
  { size: 128, data: render(128) },
  { size: 64, data: render(64) },
  { size: 32, data: render(32) }
]);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);

const publicDir = path.join(__dirname, '..', 'public');
fs.writeFileSync(path.join(publicDir, 'favicon.svg'), svg());
const imgDir = path.join(publicDir, 'img');
fs.mkdirSync(imgDir, { recursive: true });
fs.writeFileSync(path.join(imgDir, 'nothing-mark.svg'), svg());
console.log('Иконки готовы:', path.join(outDir, 'icon.ico'));
