import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const output = new URL('../.museum-tools/textures/', import.meta.url);
await mkdir(output, { recursive: true });
const edge = 512;
const fract = (n) => n - Math.floor(n);
const noise = (x, y) => fract(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453);
const cloud = (x, y) => 5 * Math.sin(x * 6.283 + Math.cos(y * 12.566)) + 2.3 * Math.cos(y * 31.416 + x * 12.566);
const tint = (color, tone) => color.map((channel) => channel + tone);

async function texture(name, sample) {
  const data = Buffer.alloc(edge * edge * 3);
  for (let y = 0; y < edge; y++) {
    for (let x = 0; x < edge; x++) {
      const color = sample(x / edge, y / edge, noise(x, y) - 0.5);
      const index = (y * edge + x) * 3;
      color.forEach((value, i) => { data[index + i] = Math.min(255, Math.max(0, Math.round(value))); });
    }
  }
  await sharp(data, { raw: { width: edge, height: edge, channels: 3 } }).png().toFile(fileURLToPath(new URL(`${name}.png`, output)));
}

await Promise.all([
  texture('limestone', (x, y, grain) => {
    const u = x * 3 + (Math.floor(y * 6) % 2) * 0.5;
    const v = y * 6;
    const joint = Math.min(fract(u), 1 - fract(u), fract(v), 1 - fract(v));
    const vein = 2.5 * Math.sin((x + y) * 62.83 + Math.sin(x * 18.85));
    const block = noise(Math.floor(u) % 3, Math.floor(v)) - 0.5;
    const tone = cloud(x, y) * 1.05 + vein + grain * 9 + block * 10 - Math.max(0, 0.014 - joint) * 490;
    return [206 + tone + block * 8, 195 + tone, 173 + tone - block * 6];
  }),
  texture('plaster', (x, y, grain) => tint([202, 191, 173], cloud(x, y) * 0.65 + grain * 5)),
  texture('gallery-stone', (x, y, grain) => tint([205, 195, 175], cloud(x, y) + grain * 5)),
  texture('pavers', (x, y, grain) => {
    const u = x * 5 + (Math.floor(y * 8) % 2) * 0.5;
    const v = y * 8;
    const joint = Math.min(fract(u), 1 - fract(u), fract(v), 1 - fract(v));
    const tone = cloud(x, y) * 1.2 + grain * 16 + (noise(Math.floor(u) % 5, Math.floor(v)) - 0.5) * 15 - Math.max(0, 0.032 - joint) * 580;
    const warmth = (noise(Math.floor(v) + 4, Math.floor(u) % 5 + 7) - 0.5) * 9;
    return [171 + tone + warmth, 162 + tone, 146 + tone - warmth * 0.8];
  }),
  texture('processional', (x, y, grain) => {
    const joint = Math.min(fract(x * 3), 1 - fract(x * 3), fract(y * 4), 1 - fract(y * 4));
    const slab = noise(Math.floor(x * 3), Math.floor(y * 4)) - 0.5;
    return tint([190, 180, 160], cloud(x, y) * 0.54 + slab * 9 + grain * 6 - Math.max(0, 0.018 - joint) * 1060);
  }),
  texture('stone-paving', (x, y, grain) => {
    const u = x * 3 + (Math.floor(y * 4) % 2) * 0.5;
    const v = y * 4;
    const joint = Math.min(fract(u), 1 - fract(u), fract(v), 1 - fract(v));
    const block = noise(Math.floor(u) % 3, Math.floor(v)) - 0.5;
    const vein = Math.max(0, Math.sin((x + y) * 25.13 + Math.sin(y * 12.57) * 0.8)) ** 9;
    return tint([179, 173, 158], cloud(x, y) * 0.66 + grain * 3 + block * 17 + vein * 7 - Math.max(0, 0.012 - joint) * 950);
  }),
]);
