// Erzeugt die App-Symbole (PNG) ohne externe Abhängigkeiten: dunkler Hintergrund, Heatmap-Kacheln und Preiskurve.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) { c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) { const p = pixel(x, y); raw.set(p, y * (size * 4 + 1) + 1 + x * 4); }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const COLORS: [number, number, number][] = [[21, 128, 61], [134, 239, 172], [253, 224, 71], [251, 146, 60], [220, 38, 38]];
function icon(size: number, maskable: boolean, rounded: boolean): Buffer {
  const pad = maskable ? 0.2 : 0.14;
  return png(size, (x, y) => {
    const u = x / size; const v = y / size;
    // Hintergrund mit abgerundeten Ecken
    const r = rounded ? 0.22 : 0;
    const dx = Math.max(r - u, 0, u - (1 - r)); const dy = Math.max(r - v, 0, v - (1 - r));
    if (rounded && dx * dx + dy * dy > r * r) return [0, 0, 0, 0];
    let col: [number, number, number] = [17, 24, 39];
    // 5 Heatmap-Kacheln
    const top = 0.55; const h = 0.16; const left = pad; const w = (1 - 2 * pad) / 5;
    if (v >= top && v <= top + h && u >= left && u <= 1 - pad) {
      const i = Math.min(4, Math.floor((u - left) / w));
      const inner = (u - left) - i * w;
      if (inner > w * 0.08 && inner < w * 0.92) col = COLORS[4 - i];
    }
    // Preiskurve (fallend)
    const cx = (u - pad) / (1 - 2 * pad);
    if (cx >= 0 && cx <= 1) {
      const cy = 0.24 + 0.22 * cx + 0.05 * Math.sin(cx * 9);
      if (Math.abs(v - cy) < 0.028 && v < top - 0.04) col = [255, 255, 255];
    }
    return [col[0], col[1], col[2], 255];
  });
}
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', icon(192, false, true));
writeFileSync('public/icons/icon-512.png', icon(512, false, true));
writeFileSync('public/icons/icon-maskable-512.png', icon(512, true, false));
writeFileSync('public/icons/apple-touch-icon.png', icon(180, false, false));
console.log('Symbole erzeugt');
