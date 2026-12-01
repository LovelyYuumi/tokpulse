/**
 * Pure Node generator for TokPulse brand icons (PNG, Windows ICO, macOS ICNS).
 * Renders an obsidian rounded-squircle badge with a glowing emerald-cyan-coral
 * pulse ring and waveform spark.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "src-tauri", "icons");
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(size, rgba) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const rowOff = y * (1 + size * 4);
    raw[rowOff] = 0;
    rgba.copy(raw, rowOff + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sdRoundedRect(px, py, half, radius) {
  const qx = Math.abs(px) - half + radius;
  const qy = Math.abs(py) - half + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay;
  const bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const pulsePts = [
    [-0.42, 0.04],
    [-0.22, 0.04],
    [-0.12, -0.22],
    [0.02, 0.28],
    [0.16, -0.32],
    [0.27, 0.06],
    [0.42, 0.04],
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const aa = 2.0 / size;

      // Squircle backdrop
      const dBox = sdRoundedRect(nx, ny, 0.88, 0.34);
      const bgAlpha = 1 - smoothstep(-aa, aa, dBox);
      if (bgAlpha <= 0) continue;

      // Obsidian gradient + subtle cyan/emerald ambient glow
      const radial = Math.max(0, 1 - Math.hypot(nx, ny + 0.15) * 0.9);
      let r = 16 + radial * 14;
      let g = 20 + radial * 28;
      let b = 32 + radial * 46;

      // Crisp inner border highlight
      const borderBand = Math.exp(-Math.pow((dBox + 0.018) / 0.02, 2));
      r += borderBand * 48;
      g += borderBand * 72;
      b += borderBand * 92;

      // Outer pulse ring
      const distC = Math.hypot(nx, ny);
      const ringD = Math.abs(distC - 0.58) - 0.055;
      const ringAlpha = 1 - smoothstep(-aa, aa, ringD);
      const ringGlow = Math.exp(-Math.max(0, ringD) * 7.5) * 0.42;
      const gradT = Math.max(0, Math.min(1, (nx + 0.6) / 1.2));
      const rr = 52 * (1 - gradT) + 56 * gradT;
      const rg = 211 * (1 - gradT) + 189 * gradT;
      const rb = 153 * (1 - gradT) + 248 * gradT;

      const mixRing = Math.min(1, ringAlpha + ringGlow);
      r = r * (1 - mixRing * 0.85) + rr * (mixRing * 0.85);
      g = g * (1 - mixRing * 0.85) + rg * (mixRing * 0.85);
      b = b * (1 - mixRing * 0.85) + rb * (mixRing * 0.85);

      // Center ECG / Token pulse line
      let minSeg = 9;
      for (let i = 0; i < pulsePts.length - 1; i++) {
        minSeg = Math.min(minSeg, distToSegment(nx, ny, pulsePts[i][0], pulsePts[i][1], pulsePts[i + 1][0], pulsePts[i + 1][1]));
      }
      const lineD = minSeg - 0.048;
      const lineAlpha = 1 - smoothstep(-aa, aa, lineD);
      const lineGlow = Math.exp(-Math.max(0, lineD) * 10) * 0.5;
      const mixLine = Math.min(1, lineAlpha + lineGlow);

      r = r * (1 - mixLine) + 245 * mixLine;
      g = g * (1 - mixLine) + 252 * mixLine;
      b = b * (1 - mixLine) + 255 * mixLine;

      const idx = (y * size + x) * 4;
      buf[idx] = Math.min(255, Math.max(0, Math.round(r)));
      buf[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      buf[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      buf[idx + 3] = Math.min(255, Math.max(0, Math.round(bgAlpha * 255)));
    }
  }
  return encodePNG(size, buf);
}

function buildICO(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(pngEntries.length, 4);
  const dirs = [];
  let offset = 6 + pngEntries.length * 16;
  for (const { size, png } of pngEntries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirs.push(dir);
    offset += png.length;
  }
  return Buffer.concat([header, ...dirs, ...pngEntries.map((e) => e.png)]);
}

function buildICNS(entries) {
  // Apple ICNS container using PNG-encoded icon types (macOS 10.7+)
  const chunks = entries.map(({ type, png }) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, 4, "ascii");
    h.writeUInt32BE(8 + png.length, 4);
    return Buffer.concat([h, png]);
  });
  const total = 8 + chunks.reduce((a, b) => a + b.length, 0);
  const hdr = Buffer.alloc(8);
  hdr.write("icns", 0, 4, "ascii");
  hdr.writeUInt32BE(total, 4);
  return Buffer.concat([hdr, ...chunks]);
}

function renderTrayTemplate(size = 44) {
  // 44x44 RGBA PNG (22pt @2x for macOS menu bar template icon):
  // Pure white (255, 255, 255, alpha) crisp ECG waveform inside an open rounded badge.
  const buf = Buffer.alloc(size * size * 4);
  const aa = 2.4 / size;
  const pulsePts = [
    [-0.50, 0.04],
    [-0.25, 0.04],
    [-0.12, -0.26],
    [0.03, 0.30],
    [0.18, -0.34],
    [0.31, 0.06],
    [0.50, 0.04],
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      // Rounded squircle frame stroke, slightly opened on left/right center where pulse enters/exits
      const dBox = sdRoundedRect(nx, ny, 0.78, 0.28);
      const frameRing = Math.abs(dBox) - 0.072;
      const inGap = Math.abs(ny - 0.04) < 0.22 && Math.abs(nx) > 0.44;
      const frameAlpha = inGap ? 0 : 1 - smoothstep(-aa, aa, frameRing);

      // Crisp ECG pulse waveform
      let minSeg = 9;
      for (let i = 0; i < pulsePts.length - 1; i++) {
        minSeg = Math.min(
          minSeg,
          distToSegment(nx, ny, pulsePts[i][0], pulsePts[i][1], pulsePts[i + 1][0], pulsePts[i + 1][1]),
        );
      }
      const waveAlpha = 1 - smoothstep(-aa, aa, minSeg - 0.078);

      const alpha = Math.max(frameAlpha, waveAlpha);
      if (alpha <= 0) continue;

      const idx = (y * size + x) * 4;
      buf[idx] = 255;
      buf[idx + 1] = 255;
      buf[idx + 2] = 255;
      buf[idx + 3] = Math.min(255, Math.max(0, Math.round(alpha * 255)));
    }
  }
  return encodePNG(size, buf);
}

function renderTrayDefault(size = 44) {
  // 44x44 RGBA PNG matching drawTrayIcon("pulse", "cyan") diagonal gradient (#2DD4BF -> #38BDF8).
  const buf = Buffer.alloc(size * size * 4);
  const aa = 2.0 / size;
  const pulsePts = [
    [-0.80, 0.0],
    [-0.416, 0.0],
    [-0.224, -0.4032],
    [-0.016, 0.476],
    [0.208, -0.56],
    [0.416, 0.0],
    [0.80, 0.0],
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      let minSeg = 9;
      for (let i = 0; i < pulsePts.length - 1; i++) {
        minSeg = Math.min(
          minSeg,
          distToSegment(nx, ny, pulsePts[i][0], pulsePts[i][1], pulsePts[i + 1][0], pulsePts[i + 1][1]),
        );
      }
      const alpha = 1 - smoothstep(-aa, aa, minSeg - 0.095);
      if (alpha <= 0) continue;

      const t = Math.max(0, Math.min(1, ((x + 0.5) + (y + 0.5)) / (2 * size)));
      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(45 + (56 - 45) * t);
      buf[idx + 1] = Math.round(212 + (189 - 212) * t);
      buf[idx + 2] = Math.round(191 + (248 - 191) * t);
      buf[idx + 3] = Math.min(255, Math.max(0, Math.round(alpha * 255)));
    }
  }
  return encodePNG(size, buf);
}

const p32 = renderIcon(32);
const p64 = renderIcon(64);
const p128 = renderIcon(128);
const p256 = renderIcon(256);
const p512 = renderIcon(512);
const trayTemplate = renderTrayTemplate(44);
const trayDefault = renderTrayDefault(44);

fs.writeFileSync(path.join(outDir, "32x32.png"), p32);
fs.writeFileSync(path.join(outDir, "128x128.png"), p128);
fs.writeFileSync(path.join(outDir, "128x128@2x.png"), p256);
fs.writeFileSync(path.join(outDir, "tray-template.png"), trayTemplate);
fs.writeFileSync(path.join(outDir, "tray-default.png"), trayDefault);
fs.writeFileSync(path.join(outDir, "icon.ico"), buildICO([
  { size: 32, png: p32 },
  { size: 64, png: p64 },
  { size: 128, png: p128 },
  { size: 256, png: p256 },
]));
fs.writeFileSync(path.join(outDir, "icon.icns"), buildICNS([
  { type: "icp5", png: p64 },
  { type: "ic07", png: p128 },
  { type: "ic08", png: p256 },
  { type: "ic09", png: p512 },
]));

console.log("Generated TokPulse icons in", outDir);
