/* Pictures the 3D family tree is painted with, all made here: bark (colour and relief) and the people's medallions. */
import { CanvasTexture, DataTexture, RepeatWrapping, SRGBColorSpace, LinearFilter, LinearMipmapLinearFilter, RGBAFormat } from "three";
import { initialsOf } from "../names.js";
import { randomOf } from "../grow.js";

/** Smooth noise that repeats every px by py cells. */
function noise(seed) {
  const rnd = randomOf(seed), T = Float32Array.from({ length: 4096 }, rnd);
  const at = (x, y) => T[(x * 73 + y * 179 + ((x * y) % 13) * 31) & 4095];
  return (x, y, px, py) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const w = (a, n) => ((a % n) + n) % n, x0 = w(xi, px), x1 = w(xi + 1, px), y0 = w(yi, py), y1 = w(yi + 1, py);
    return (at(x0, y0) * (1 - u) + at(x1, y0) * u) * (1 - v) + (at(x0, y1) * (1 - u) + at(x1, y1) * u) * v;
  };
}

/** Bark: long furrows that part and meet again. Returns { map, normalMap }, both repeating. */
export function barkTextures(size = 512) {
  const n = noise("bark"), h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const warp = (n(u * 4, v * 4, 4, 4) - 0.5) * 1.5 + (n(u * 9, v * 12, 9, 12) - 0.5) * 0.6;
    const a = Math.abs(n(u * 9 + warp, v * 3, 9, 3) * 2 - 1), b = Math.abs(n(u * 18 + warp * 2, v * 7, 18, 7) * 2 - 1);
    const plates = Math.abs(n(u * 7 + warp, v * 11, 7, 11) * 2 - 1);
    const fine = n(u * 60, v * 34, 60, 34);
    h[y * size + x] = Math.min(1, Math.pow(a, 0.55) * 0.62 + Math.pow(b, 0.7) * 0.22 + Math.pow(plates, 0.5) * 0.1 + fine * 0.12);
  }
  const color = new Uint8Array(size * size * 4), normal = new Uint8Array(size * size * 4), g = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, k = g(x, y), moss = Math.max(0, n(x / size * 5, y / size * 5, 5, 5) - 0.55) * 1.2;
    const l = 0.36 + 0.74 * k;
    color[i] = 255 * Math.min(1, l * (1 - moss * 0.18)); color[i + 1] = 255 * Math.min(1, l * (0.97 + moss * 0.08)); color[i + 2] = 255 * Math.min(1, l * (0.92 - moss * 0.25)); color[i + 3] = 255;
    const dx = (g(x - 1, y) - g(x + 1, y)) * 5, dy = (g(x, y - 1) - g(x, y + 1)) * 5, l2 = Math.hypot(dx, dy, 1);
    normal[i] = (dx / l2 * 0.5 + 0.5) * 255; normal[i + 1] = (dy / l2 * 0.5 + 0.5) * 255; normal[i + 2] = (1 / l2 * 0.5 + 0.5) * 255; normal[i + 3] = 255;
  }
  const texture = (data, srgb) => { const t = new DataTexture(data, size, size, RGBAFormat); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; if (srgb) t.colorSpace = SRGBColorSpace; t.needsUpdate = true; return t; };
  return { map: texture(color, true), normalMap: texture(normal, false) };
}

const lineColour = (C, line) => (line ? C.rel[(line - 1 + (line > 2 ? 1 : 0)) % C.rel.length] : C.rel[2]);

/** How much of the scene one cell shows, and where the disc's middle is in it (0 = bottom). */
export const CELL = { width: 2, disc: 0.7, radius: 0.25 };

/** One picture with everybody's medallion: disc with the portrait or initials, and a small plate with name and years. */
export function medallionAtlas(items, C, { largest = 4096 } = {}) {
  const side = Math.max(1, Math.ceil(Math.sqrt(items.length))), cell = Math.min(512, Math.floor(largest / side));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side * cell;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const px = cell / CELL.width;   // pixels in one unit of the scene
  const paint = () => items.forEach((p, i) => {
    g.clearRect((i % side) * cell, Math.floor(i / side) * cell, cell, cell);
    g.save(); g.translate((i % side) * cell, Math.floor(i / side) * cell);
    g.beginPath(); g.rect(0, 0, cell, cell); g.clip();
    const cx = cell / 2, cy = cell * (1 - CELL.disc), r = CELL.radius * cell * 0.94, colour = p.focus ? C.focus : lineColour(C, p.line);
    const disc = (rad, fill) => { g.beginPath(); g.arc(cx, cy, rad, 0, 7); g.fillStyle = fill; g.fill(); };
    disc(r, colour); disc(r * 0.88, C.paperHi); disc(r * 0.845, colour); disc(r * 0.815, p.focus ? C.focus : C.paperHi);
    g.fillStyle = p.focus ? C.paperHi : C.ink; g.textAlign = "center"; g.textBaseline = "middle";
    if (p.picture) { const q = r * 0.815; g.save(); g.beginPath(); g.arc(cx, cy, q, 0, 7); g.clip(); g.imageSmoothingQuality = "high"; g.drawImage(p.picture, cx - q, cy - q, q * 2, q * 2); g.restore(); }
    else { g.font = `600 ${r * 0.72}px Fraunces, Georgia, serif`; g.fillText(initialsOf(p.name), cx, cy + r * 0.05); }
    if (p.more) { const s = r * 0.34; g.beginPath(); g.arc(cx + r * 0.74, cy - r * 0.7, s, 0, 7); g.fillStyle = C.ink; g.fill(); g.fillStyle = C.paperHi; g.font = `600 ${s * (p.more > 99 ? 0.72 : 0.95)}px Archivo, sans-serif`; g.fillText(`+${p.more}`, cx + r * 0.74, cy - r * 0.68); }
    if (p.mark) {   // a leaf: their own family has another tree
      const s = r * 0.36, x = cx - r * 0.74, y = cy - r * 0.7;
      g.beginPath(); g.arc(x, y, s, 0, 7); g.fillStyle = C.paperHi; g.fill(); g.lineWidth = Math.max(1, s * 0.1); g.strokeStyle = "#4d6b3c"; g.stroke();
      g.save(); g.translate(x, y); g.rotate(-0.7); g.beginPath(); g.moveTo(-s * 0.66, 0); g.quadraticCurveTo(0, -s * 0.72, s * 0.66, 0); g.quadraticCurveTo(0, s * 0.72, -s * 0.66, 0); g.fillStyle = "#5d7f48"; g.fill();
      g.beginPath(); g.moveTo(-s * 0.8, 0); g.lineTo(s * 0.4, 0); g.strokeStyle = C.paperHi; g.stroke(); g.restore();
    }
    // the plate: the name on one or two lines, then the years
    const size = px * 0.19, wide = cell * 0.94; g.font = `600 ${size}px Fraunces, Georgia, serif`;
    const words = p.name.split(" "), lines = [""];
    for (const w of words) { const t = `${lines[lines.length - 1]} ${w}`.trim(); if (lines[lines.length - 1] && g.measureText(t).width > wide * 0.82) lines.push(w); else lines[lines.length - 1] = t; }
    const shown = lines.length > 2 ? [lines[0], `${lines[1]}…`] : lines;
    const w = Math.min(wide, Math.max(...shown.map((l) => g.measureText(l).width), px * 0.55) + px * 0.16), top = cy + r + px * 0.045, h = shown.length * size * 1.12 + px * 0.24;
    g.beginPath(); g.roundRect?.(cx - w / 2, top, w, h, px * 0.05); if (!g.roundRect) g.rect(cx - w / 2, top, w, h);
    g.fillStyle = C.paperHi; g.fill(); g.lineWidth = Math.max(1, px * 0.008); g.strokeStyle = colour; g.stroke();
    g.fillStyle = C.ink; shown.forEach((l, k) => g.fillText(l, cx, top + size * 0.72 + k * size * 1.12, wide * 0.96));
    g.fillStyle = C.inkSoft; g.font = `500 ${px * 0.135}px 'IBM Plex Mono', monospace`; g.fillText(p.years, cx, top + h - px * 0.1, wide * 0.96);
    g.restore();
  });
  paint();
  const t = new CanvasTexture(canvas); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter;
  return { texture: t, side, repaint() { paint(); t.needsUpdate = true; } };
}
