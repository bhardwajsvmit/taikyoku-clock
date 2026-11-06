// Generates the Android adaptive icon layers, the splash image and the alert tones. No dependencies.
// Run with: npm run assets
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const S = 1024;

function png(path, shade) {
  const raw = Buffer.alloc((S * 4 + 1) * S);
  let o = 0;
  for (let y = 0; y < S; y++) {
    raw[o++] = 0; // no row filter
    for (let x = 0; x < S; x++) {
      const [r, g, b, a] = shade(x + 0.5, y + 0.5);
      raw[o++] = r; raw[o++] = g; raw[o++] = b; raw[o++] = a;
    }
  }
  const chunk = (type, data) => {
    const t = Buffer.from(type);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(S, 0); head.writeUInt32BE(S, 4); head[8] = 8; head[9] = 6; // 8-bit RGBA
  writeFileSync(path, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]));
}

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Paints `top` over `under` (both [r, g, b, a] with a in 0..1).
function over(top, under) {
  const a = top[3] + under[3] * (1 - top[3]);
  if (a <= 0) return [0, 0, 0, 0];
  return [0, 1, 2].map(i => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a);
}
const out = c => [Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), Math.round(c[3] * 255)];

// The same stones as the app icon, placed inside Android's safe zone (a circle of radius 338 out of 1024).
const R = 125, GAP = 175, CX = S / 2;
function stone(x, y, cy, inner, outer) {
  const shadow = clamp(1 - (Math.hypot(x - CX, y - cy - 12) - R) / 24) * 0.3;
  let c = [40, 25, 10, shadow];
  const d = Math.hypot(x - CX, y - cy);
  const edge = clamp(R - d + 0.5);
  if (edge > 0) {
    const t = clamp(Math.hypot(x - (CX - R * 0.35), y - (cy - R * 0.4)) / (R * 1.35));
    c = over([...mix(hex(inner), hex(outer), t), edge], c);
  }
  return c;
}
const stones = (x, y) => over(stone(x, y, CX - GAP, "#5a5550", "#141210"), stone(x, y, CX + GAP, "#ffffff", "#d9d3c7"));

function board(x, y) {
  let c = hex(y < S / 2 ? "#f1c26a" : "#e2d1af");
  const grid = [256, 512, 768].some(g => Math.abs(x - g) < 4) || [256, 768].some(g => Math.abs(y - g) < 4);
  if (grid) c = mix(c, [60, 40, 15], 0.18);
  if (Math.abs(y - S / 2) < 34) c = hex("#2b231b");
  return [...c, 255];
}

// Themed icon: one flat colour with alpha only. The black stone is solid and the white stone a ring.
function mono(x, y) {
  const solid = clamp(R - Math.hypot(x - CX, y - (CX - GAP)) + 0.5);
  const d = Math.hypot(x - CX, y - (CX + GAP));
  const ring = Math.min(clamp(R - d + 0.5), clamp(d - (R - 26) + 0.5));
  return [255, 255, 255, Math.round(Math.max(solid, ring) * 255)];
}

mkdirSync(join(root, "assets/sounds"), { recursive: true });
copyFileSync(join(root, "../assets/icon-1024.png"), join(root, "assets/icon.png"));
png(join(root, "assets/android-icon-background.png"), board);
png(join(root, "assets/android-icon-foreground.png"), (x, y) => out(stones(x, y)));
png(join(root, "assets/android-icon-monochrome.png"), mono);
png(join(root, "assets/splash-icon.png"), (x, y) => out(stones(x, y)));

// Tones: a 10 ms rise then an exponential fall, the same envelope as the web version's Web Audio tones.
function wav(path, freq, dur) {
  const rate = 44100, n = Math.floor(rate * (dur + 0.02));
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const gain = t < 0.01 ? 0.0001 * (0.35 / 0.0001) ** (t / 0.01) : 0.35 * (0.0001 / 0.35) ** clamp((t - 0.01) / (dur - 0.01));
    buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * t) * gain * 32767), 44 + i * 2);
  }
  writeFileSync(path, buf);
}
for (const [freq, dur] of [[440, 0.9], [660, 0.25], [880, 0.09], [1046, 0.09]]) {
  wav(join(root, `assets/sounds/tone-${freq}.wav`), freq, dur);
}
console.log("assets written");
