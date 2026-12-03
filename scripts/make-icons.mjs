import { deflateSync } from 'node:zlib';
import fs from 'node:fs';

function crc32(buf) {
  let c, crc = ~0;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x / size, y / size, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const sdRound = (x, y, r) => {
  const qx = Math.abs(x - 0.5) - (0.5 - r), qy = Math.abs(y - 0.5) - (0.5 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

// App icon: rounded glass tile with three rising quota bars.
function appIcon(x, y, size) {
  const d = sdRound(x, y, 0.22) * size;
  if (d > 0.5) return [0, 0, 0, 0];
  const a = d > -0.5 ? Math.round(255 * (0.5 - d)) : 255;
  let c = mix([92, 124, 255], [150, 80, 255], (x + y) / 2);
  const gloss = Math.max(0, 1 - y * 1.6) * 0.35;
  c = mix(c, [255, 255, 255], gloss);
  const bars = [[0.2, 0.46], [0.42, 0.34], [0.64, 0.22]];
  for (const [bx, top] of bars) {
    if (x > bx && x < bx + 0.16 && y > top && y < 0.8) {
      const inner = sdRound((x - bx) / 0.16, (y - top) / (0.8 - top), 0.45);
      if (inner < 0) return [255, 255, 255, Math.min(a, 235)];
    }
  }
  return [c[0], c[1], c[2], a];
}

// Tray icon: white bars on transparent (works as a template-ish glyph).
function trayIcon(x, y) {
  const bars = [[0.14, 0.5], [0.4, 0.3], [0.66, 0.12]];
  for (const [bx, top] of bars) {
    if (x > bx && x < bx + 0.2 && y > top && y < 0.88) return [255, 255, 255, 255];
  }
  return [0, 0, 0, 0];
}

// PNG-compressed ICO container (supported since Windows Vista).
function ico(sizes, pixel) {
  const imgs = sizes.map((n) => png(n, pixel));
  const head = Buffer.alloc(6);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = 6 + 16 * sizes.length;
  const dir = sizes.map((n, i) => {
    const e = Buffer.alloc(16);
    e[0] = n >= 256 ? 0 : n; e[1] = n >= 256 ? 0 : n;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(imgs[i].length, 8); e.writeUInt32LE(off, 12);
    off += imgs[i].length;
    return e;
  });
  return Buffer.concat([head, ...dir, ...imgs]);
}

fs.mkdirSync('build', { recursive: true });
fs.mkdirSync('assets', { recursive: true });
fs.writeFileSync('build/icon.png', png(512, appIcon));
fs.writeFileSync('assets/icon.png', png(256, appIcon));
fs.writeFileSync('assets/tray.png', png(32, trayIcon));
fs.writeFileSync('assets/trayTemplate.png', png(32, (x, y) => { const p = trayIcon(x, y); return p[3] ? [0, 0, 0, 255] : p; }));
// Windows: coloured glyphs read on both light and dark taskbars.
fs.writeFileSync('assets/tray.ico', ico([16, 24, 32, 48, 64], appIcon));
fs.writeFileSync('build/icon.ico', ico([16, 24, 32, 48, 64, 128, 256], appIcon));
console.log('icons written');
