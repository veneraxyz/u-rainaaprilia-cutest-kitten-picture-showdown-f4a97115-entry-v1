// Cutest Kitten Picture Showdown — procedural kitten picture generator.
// 100% hand-written in-session: software canvas + hand-written bitmap font
// + minimal PNG encoder. No embedded image data, no base64, stdlib only.
// Deterministic: fixed seed, no Date / Math.random — identical PNG every run.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const SS = 2; // supersample factor for smooth edges
const SW = W * SS;
const SH = H * SS;

const buf = new Uint8ClampedArray(SW * SH * 4);

type RGB = [number, number, number];

// ---- deterministic PRNG (mulberry32) ----
let seed = 20261202;
function rnd(): number {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function rr(a: number, b: number): number {
  return a + rnd() * (b - a);
}

// ---- pixel helpers (coords in 1024-space, scaled internally) ----
function blendPx(sx: number, sy: number, c: RGB, a: number): void {
  if (sx < 0 || sy < 0 || sx >= SW || sy >= SH) return;
  const o = (sy * SW + sx) * 4;
  const inv = 1 - a;
  buf[o] = Math.round(c[0] * a + buf[o] * inv);
  buf[o + 1] = Math.round(c[1] * a + buf[o + 1] * inv);
  buf[o + 2] = Math.round(c[2] * a + buf[o + 2] * inv);
  buf[o + 3] = 255;
}

function fillCircle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  const X = Math.round(cx * SS);
  const Y = Math.round(cy * SS);
  const R = r * SS;
  const R2 = R * R;
  const x0 = Math.max(0, Math.floor(X - R));
  const x1 = Math.min(SW - 1, Math.ceil(X + R));
  const y0 = Math.max(0, Math.floor(Y - R));
  const y1 = Math.min(SH - 1, Math.ceil(Y + R));
  for (let y = y0; y <= y1; y++) {
    const dy = y - Y;
    for (let x = x0; x <= x1; x++) {
      const dx = x - X;
      if (dx * dx + dy * dy <= R2) blendPx(x, y, c, a);
    }
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  const X = Math.round(cx * SS);
  const Y = Math.round(cy * SS);
  const RX = rx * SS;
  const RY = ry * SS;
  const x0 = Math.max(0, Math.floor(X - RX));
  const x1 = Math.min(SW - 1, Math.ceil(X + RX));
  const y0 = Math.max(0, Math.floor(Y - RY));
  const y1 = Math.min(SH - 1, Math.ceil(Y + RY));
  for (let y = y0; y <= y1; y++) {
    const dy = (y - Y) / RY;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - X) / RX;
      if (dx * dx + dy * dy <= 1) blendPx(x, y, c, a);
    }
  }
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB, a = 1): void {
  const x0 = Math.max(0, Math.round(x * SS));
  const x1 = Math.min(SW, Math.round((x + w) * SS));
  const y0 = Math.max(0, Math.round(y * SS));
  const y1 = Math.min(SH, Math.round((y + h) * SS));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) blendPx(x, y, c, a);
  }
}

function fillPoly(pts: Array<[number, number]>, c: RGB, a = 1): void {
  const P = pts.map(([x, y]) => [Math.round(x * SS), Math.round(y * SS)] as [number, number]);
  let minY = SH;
  let maxY = 0;
  for (const [, y] of P) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  minY = Math.max(0, minY);
  maxY = Math.min(SH - 1, maxY);
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    for (let i = 0; i < P.length; i++) {
      const [x1, y1] = P[i];
      const [x2, y2] = P[(i + 1) % P.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(Math.round(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a0 = Math.max(0, xs[k]);
      const b0 = Math.min(SW - 1, xs[k + 1]);
      for (let x = a0; x <= b0; x++) blendPx(x, y, c, a);
    }
  }
}

function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len * SS * 1.2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(x0 + dx * t, y0 + dy * t, w / 2, c, a);
  }
}

function quadCurve(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w: number, c: RGB, a = 1): void {
  const steps = 48;
  let px = x0;
  let py = y0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    thickLine(px, py, x, y, w, c, a);
    px = x;
    py = y;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function mix(c1: RGB, c2: RGB, t: number): RGB {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

// ---- palette ----
const CREAM_TOP: RGB = [255, 233, 201];
const PEACH_BOT: RGB = [247, 199, 143];
const SUN: RGB = [255, 244, 214];
const RUG: RGB = [229, 154, 99];
const RUG_IN: RGB = [242, 177, 131];
const BASKET: RGB = [176, 122, 69];
const BASKET_DARK: RGB = [154, 104, 54];
const BASKET_LITE: RGB = [192, 138, 82];
const FUR: RGB = [242, 166, 90];
const FUR_DARK: RGB = [214, 138, 58];
const FUR_LITE: RGB = [251, 227, 192];
const PINK: RGB = [244, 150, 160];
const PINK_DARK: RGB = [228, 120, 132];
const INK: RGB = [122, 74, 34];
const EYE_AMBER: RGB = [232, 164, 62];
const EYE_GREEN: RGB = [126, 164, 96];
const YARN: RGB = [226, 92, 102];
const YARN_DARK: RGB = [186, 62, 76];

// ---- background: warm vertical gradient ----
for (let y = 0; y < SH; y++) {
  const t = y / SH;
  const c = mix(CREAM_TOP, PEACH_BOT, Math.pow(t, 0.9));
  for (let x = 0; x < SW; x++) blendPx(x, y, c, 1);
}
// soft sun glow, top right
for (let i = 0; i < 5; i++) {
  fillCircle(830, 170, 380 - i * 55, SUN, 0.10 - i * 0.012);
}

// ---- rug ----
fillEllipse(512, 925, 440, 92, RUG);
fillEllipse(512, 925, 380, 70, RUG_IN);
// rug border dots
for (let i = 0; i < 26; i++) {
  const ang = (i / 26) * Math.PI * 2;
  fillCircle(512 + Math.cos(ang) * 410, 925 + Math.sin(ang) * 80, 6, RUG, 0.9);
}

// ---- soft shadow under basket ----
fillEllipse(512, 962, 320, 34, [120, 70, 30], 0.18);

// ---- tail: curled up on the right of the basket ----
quadCurve(640, 720, 730, 660, 742, 560, 34, FUR);
quadCurve(640, 720, 730, 660, 742, 560, 22, FUR_LITE, 0.55);
quadCurve(742, 560, 748, 520, 720, 505, 30, FUR); // curled tip
fillCircle(718, 502, 15, FUR_LITE, 0.8);
// tail stripes
fillCircle(700, 640, 15, FUR_DARK, 0.7);
fillCircle(730, 590, 14, FUR_DARK, 0.7);

// ---- basket ----
fillPoly([[212, 700], [812, 700], [742, 962], [282, 962]], BASKET);
// weave: horizontal bands
for (let y = 730; y < 955; y += 30) {
  const t = (y - 700) / 262;
  const wL = 212 + t * 70;
  const wR = 812 - t * 70;
  thickLine(wL, y, wR, y, 10, BASKET_DARK, 0.55);
}
// weave: vertical dashes, staggered
for (let row = 0; row < 8; row++) {
  const y = 722 + row * 30;
  const t = (y - 700) / 262;
  const wL = 212 + t * 70;
  const wR = 812 - t * 70;
  const off = row % 2 === 0 ? 0 : 22;
  for (let x = wL + 18 + off; x < wR - 10; x += 44) {
    thickLine(x, y + 2, x, y + 24, 7, BASKET_LITE, 0.5);
  }
}
// rim
fillEllipse(512, 702, 305, 34, BASKET_LITE);
fillEllipse(512, 700, 288, 26, BASKET);
fillEllipse(512, 696, 288, 18, BASKET_LITE, 0.7);

// ---- kitten body (sitting in the basket) ----
fillEllipse(512, 660, 152, 132, FUR);
fillEllipse(512, 690, 104, 92, FUR_LITE); // chest / belly
// body side stripes
quadCurve(392, 600, 420, 640, 400, 690, 10, FUR_DARK, 0.75);
quadCurve(632, 600, 604, 640, 624, 690, 10, FUR_DARK, 0.75);

// ---- ears ----
fillPoly([[392, 330], [478, 306], [424, 412]], FUR);
fillPoly([[632, 330], [546, 306], [600, 412]], FUR);
fillPoly([[410, 344], [462, 328], [432, 392]], PINK);
fillPoly([[614, 344], [562, 328], [592, 392]], PINK);

// ---- head ----
fillCircle(512, 430, 150, FUR);
// forehead stripes
thickLine(470, 300, 466, 338, 9, FUR_DARK, 0.8);
thickLine(512, 292, 512, 332, 9, FUR_DARK, 0.8);
thickLine(554, 300, 558, 338, 9, FUR_DARK, 0.8);
// cheek stripes
thickLine(372, 470, 398, 482, 8, FUR_DARK, 0.6);
thickLine(652, 470, 626, 482, 8, FUR_DARK, 0.6);

// ---- muzzle ----
fillCircle(478, 502, 36, FUR_LITE);
fillCircle(546, 502, 36, FUR_LITE);
fillCircle(512, 528, 30, FUR_LITE);

// ---- eyes: big, round, glossy ----
function eye(cx: number, cy: number): void {
  fillCircle(cx, cy, 37, [255, 250, 240]); // eye white rim
  fillCircle(cx, cy, 33, EYE_AMBER);
  // iris shading: green tint at the bottom
  fillCircle(cx, cy + 12, 22, EYE_GREEN, 0.35);
  fillCircle(cx, cy, 15, [58, 32, 16]); // pupil
  fillCircle(cx - 9, cy - 11, 9, [255, 255, 255]); // main highlight
  fillCircle(cx + 9, cy + 9, 4, [255, 255, 255], 0.9); // sparkle
  // upper lash arc
  quadCurve(cx - 34, cy - 14, cx, cy - 44, cx + 34, cy - 14, 7, INK, 0.85);
}
eye(455, 425);
eye(569, 425);

// ---- blush ----
fillEllipse(408, 490, 26, 15, PINK, 0.45);
fillEllipse(616, 490, 26, 15, PINK, 0.45);

// ---- nose + mouth ----
fillPoly([[498, 484], [526, 484], [512, 500]], PINK_DARK);
quadCurve(512, 500, 500, 514, 488, 510, 5, INK, 0.8);
quadCurve(512, 500, 524, 514, 536, 510, 5, INK, 0.8);

// ---- whiskers ----
const WHISK: RGB = [255, 246, 230];
thickLine(452, 496, 372, 478, 3, WHISK, 0.95);
thickLine(452, 508, 374, 508, 3, WHISK, 0.95);
thickLine(452, 520, 378, 540, 3, WHISK, 0.95);
thickLine(572, 496, 652, 478, 3, WHISK, 0.95);
thickLine(572, 508, 650, 508, 3, WHISK, 0.95);
thickLine(572, 520, 646, 540, 3, WHISK, 0.95);

// ---- fur texture: short strokes along head + body edges ----
for (let i = 0; i < 420; i++) {
  const ang = rr(0, Math.PI * 2);
  const rad = rr(0.86, 1.0);
  const cx = 512 + Math.cos(ang) * 150 * rad;
  const cy = 430 + Math.sin(ang) * 150 * rad;
  const len = rr(5, 12);
  const a2 = ang + rr(-0.5, 0.5);
  const shade = rnd() < 0.5 ? FUR_DARK : FUR_LITE;
  thickLine(cx, cy, cx + Math.cos(a2) * len, cy + Math.sin(a2) * len, 2.5, shade, 0.5);
}
for (let i = 0; i < 160; i++) {
  const ang = rr(0, Math.PI * 2);
  const rad = rr(0.8, 1.0);
  const cx = 512 + Math.cos(ang) * 152 * rad;
  const cy = 660 + Math.sin(ang) * 132 * rad;
  if (cy > 700) continue;
  const len = rr(5, 11);
  const a2 = ang + rr(-0.5, 0.5);
  thickLine(cx, cy, cx + Math.cos(a2) * len, cy + Math.sin(a2) * len, 2.5, FUR_DARK, 0.45);
}

// ---- paws resting on the rim (thin dark edge so they read against the belly) ----
fillEllipse(448, 706, 47, 28, FUR_DARK, 0.7);
fillEllipse(576, 706, 47, 28, FUR_DARK, 0.7);
fillEllipse(448, 706, 42, 24, FUR_LITE);
fillEllipse(576, 706, 42, 24, FUR_LITE);
thickLine(438, 692, 438, 716, 3, FUR_DARK, 0.6);
thickLine(458, 692, 458, 716, 3, FUR_DARK, 0.6);
thickLine(566, 692, 566, 716, 3, FUR_DARK, 0.6);
thickLine(586, 692, 586, 716, 3, FUR_DARK, 0.6);

// ---- yarn ball (left of basket) + loose strand to the paw ----
fillCircle(185, 868, 52, YARN);
quadCurve(140, 845, 185, 828, 230, 845, 7, YARN_DARK, 0.8);
quadCurve(138, 875, 185, 858, 232, 875, 7, YARN_DARK, 0.8);
quadCurve(145, 902, 185, 888, 225, 902, 7, YARN_DARK, 0.8);
fillCircle(168, 848, 8, [255, 255, 255], 0.55);
quadCurve(232, 850, 300, 800, 400, 724, 5, YARN, 0.9); // strand to paw

// ---- butterfly above the kitten ----
function wing(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  fillEllipse(cx, cy, rx, ry, c, 0.92);
}
const BUTTER: RGB = [168, 140, 220];
wing(706, 238, 26, 34, BUTTER);
wing(758, 238, 26, 34, BUTTER);
wing(712, 272, 18, 22, [196, 172, 236]);
wing(752, 272, 18, 22, [196, 172, 236]);
fillEllipse(732, 254, 7, 20, [90, 60, 110]);
thickLine(728, 236, 716, 218, 3, [90, 60, 110]);
thickLine(736, 236, 748, 218, 3, [90, 60, 110]);
fillCircle(716, 216, 3, [90, 60, 110]);
fillCircle(748, 216, 3, [90, 60, 110]);
// tiny heart near the butterfly
fillCircle(788, 300, 10, PINK);
fillCircle(806, 300, 10, PINK);
fillPoly([[780, 306], [814, 306], [797, 326]], PINK);

// ---- caption: hand-written 5x7 bitmap font ----
const FONT: Record<string, string[]> = {
  e: ["01110", "10001", "11111", "10000", "10000", "10001", "01110"],
  h: ["10000", "10000", "11110", "10001", "10001", "10001", "10001"],
  l: ["01100", "00100", "00100", "00100", "00100", "00100", "01110"],
  o: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
  t: ["00100", "11111", "00100", "00100", "00100", "00100", "01110"],
  n: ["00000", "00000", "11110", "10001", "10001", "10001", "10001"],
};
function drawText(s: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    const g = FONT[ch];
    if (g) {
      for (let r = 0; r < 7; r++) {
        for (let col = 0; col < 5; col++) {
          if (g[r][col] === "1") fillRect(cx + col * scale, y + r * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}
const CAPTION = "hello, little one";
const CAP_SCALE = 4;
const capW = CAPTION.length * 6 * CAP_SCALE - CAP_SCALE;
drawText(CAPTION, (W - capW) / 2, 52, CAP_SCALE, INK);

// ---- downsample (2x2 box) + gentle vignette -> RGB ----
const rgb = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const nx = (x / W - 0.5) * 2;
    const ny = (y / H - 0.5) * 2;
    const d = Math.sqrt(nx * nx + ny * ny);
    const vig = d > 0.85 ? 1 - (d - 0.85) * 0.22 : 1;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const o = (((y * SS + dy) * SW + (x * SS + dx)) * 4);
        r += buf[o];
        g += buf[o + 1];
        b += buf[o + 2];
      }
    }
    const o = (y * W + x) * 3;
    rgb[o] = Math.round((r / 4) * vig);
    rgb[o + 1] = Math.round((g / 4) * vig);
    rgb[o + 2] = Math.round((b / 4) * vig);
  }
}

// ---- minimal PNG encoder (color type 2, filter 0) ----
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crc);
  return out;
}
const ihdr = new Uint8Array(13);
{
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
}
const raw = new Uint8Array(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  raw.set(rgb.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
}
const idat = deflateSync(raw, { level: 9 });
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from(chunk("IHDR", ihdr)),
  Buffer.from(chunk("IDAT", idat)),
  Buffer.from(chunk("IEND", new Uint8Array(0))),
]);

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} (${png.length} bytes, ${W}x${H})`);
