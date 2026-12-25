/*
 * How the 3D family tree grows: where everybody sits and the curves of the wood between them, from treeFamily()
 * (family.js). The ground is y = 0; the focus sits at the foot of the trunk, ancestors below, descendants above. Every
 * choice comes from the people's ids, so a family always grows the same tree. Units: a medallion is about one across.
 * Pure: no graphics here, so that the shape can be tested.
 */
export const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export const RADIUS = { focus: 0.72, person: 0.5 };
export const GAP = 1.3;          // the least distance between two medallions' centres
const TIP = 0.075, POWER = 2.25;   // a limb without further limbs; how the thickness of limbs adds up at a fork

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix = (a, b, t) => add(mul(a, 1 - t), b, t);
/** Two directions across `d`. */
export const across = (d) => { const u = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])); return [u, cross(d, u)]; };
const UP = [0, 1, 0];

/** A steady random source for a text: () => 0..1. */
export function randomOf(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h |= 0; h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A smooth curve from a to b leaving along ta and arriving along tb: n + 1 points. */
export function curve(a, ta, b, tb, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, t2 = t * t, t3 = t2 * t;
    out.push([0, 1, 2].map((k) => (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * ta[k] + (-2 * t3 + 3 * t2) * b[k] + (t3 - t2) * tb[k]));
  }
  return out;
}

/** A number for a cell of a grid (quicker than a text). */
export const cellOf = (x, y, z) => ((x + 2048) * 4096 + y + 2048) * 4096 + z + 2048;

/** Push medallions apart until no two are closer than GAP; each stays near where it was put, on its side of the ground. */
function settle(spots, trunk) {
  const home = spots.map((s) => [...s.pos]);
  for (let round = 0; round < 400; round++) {
    let moved = false;
    // neighbours through a grid, so that a few hundred people stay quick
    const cells = new Map(), key = (p) => cellOf(Math.floor(p[0] / GAP), Math.floor(p[1] / GAP), Math.floor(p[2] / GAP));
    spots.forEach((s, i) => { const k = key(s.pos); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); });
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i], c = s.pos.map((v) => Math.floor(v / GAP));
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const j of cells.get(cellOf(c[0] + x, c[1] + y, c[2] + z)) ?? []) {
        if (j <= i) continue;
        const o = spots[j];
        if (Math.abs(o.pos[0] - s.pos[0]) >= GAP || Math.abs(o.pos[1] - s.pos[1]) >= GAP || Math.abs(o.pos[2] - s.pos[2]) >= GAP) continue;
        const d = sub(o.pos, s.pos), l = len(d);
        if (l >= GAP) continue;
        moved = true;
        const way = l > 1e-6 ? mul(d, 1 / l) : [Math.cos(i), 0, Math.sin(i)], push = (GAP - l) * 0.52 + 0.004;
        const a = s.fixed ? 0 : o.fixed ? 1 : 0.5;
        s.pos = add(s.pos, way, -push * a); o.pos = add(o.pos, way, push * (o.fixed ? 0 : 1 - a));
      }
    }
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (s.fixed) continue;
      if (round < 120) s.pos = mix(s.pos, home[i], 0.02);
      if (s.side < 0) s.pos[1] = Math.min(s.pos[1], -1.15); else s.pos[1] = Math.max(s.pos[1], s.low);
      // clear of the trunk
      const r = Math.hypot(s.pos[0], s.pos[2]), need = trunk.r + 0.75;
      if (s.side > 0 && s.pos[1] < trunk.h + 0.4 && r < need) { const a = r > 1e-3 ? Math.atan2(s.pos[2], s.pos[0]) : i * GOLDEN; s.pos[0] = Math.cos(a) * need; s.pos[2] = Math.sin(a) * need; }
    }
    if (!moved && round >= 120) break;
    if (!moved && round < 120) round = Math.max(round, 119);
  }
}

/**
 * @param {ReturnType<import("./family.js").treeFamily>} family
 * @returns {{ spots: { id, pos, dir, r, kind, gen, line, birth }[], limbs: { id, kind, adoptive, pts, r, birth }[],
 *   trunk: { h, r }, ground: number, size: { top, bottom, side } }}
 *   dir: the way the wood goes on from there; r: how far the medallion stands out from the wood; limb.r: a thickness
 *   per point; birth: when it appears while the tree grows (0..1, a pair for a limb)
 */
export function growTree(family) {
  const { nodes, focusId, extra } = family;
  if (!focusId) return { spots: [], limbs: [], trunk: { h: 0, r: 0 }, ground: 0, size: { top: 1, bottom: 1, side: 1 } };
  const kidsOf = new Map();
  for (const n of nodes.values()) if (n.from) { const k = `${n.from}|${n.kind}`; if (!kidsOf.has(k)) kidsOf.set(k, []); kidsOf.get(k).push(n); }
  const next = (id, kind) => kidsOf.get(`${id}|${kind}`) ?? [];
  // how many ends a limb carries, and from that its thickness
  const ends = new Map();
  const order = [...nodes.values()].sort((a, b) => Math.abs(b.gen) - Math.abs(a.gen));
  const endsOf = (id, kind) => ends.get(`${id}|${kind}`) ?? 1;
  for (const kind of ["root", "branch"]) for (const n of order) if (n.kind === kind || n.kind === "focus") ends.set(`${n.id}|${kind}`, Math.max(1, next(n.id, kind).reduce((s, c) => s + endsOf(c.id, kind), 0)));
  const thick = (n) => TIP * n ** (1 / POWER) * (n > 1 ? 1.25 : 1);
  const people = nodes.size, up = endsOf(focusId, "branch"), below = endsOf(focusId, "root");
  const trunk = { h: 3.6 + 0.55 * Math.log2(1 + up), r: Math.max(0.36 + 0.035 * Math.min(8, people), thick(up) * 1.15, thick(below)) };
  const deepest = Math.max(1, ...[...nodes.values()].map((n) => Math.abs(n.gen)));
  const birthAt = (gen) => 0.25 + 0.6 * (Math.abs(gen) / deepest);

  const spots = [], at = new Map();
  const spot = (n, pos, dir, more = {}) => { const s = { id: n.id, kind: n.kind, gen: n.gen, line: n.line, pos, dir, r: 0.12, side: 1, low: 1.5, fixed: false, birth: birthAt(n.gen), ...more }; spots.push(s); at.set(n.id, s); return s; };
  const foot = 1.25;
  spot(nodes.get(focusId), [0, foot, 0], UP, { fixed: true, r: trunk.r * 1.15 + 0.12, birth: 0.12 });
  const turn = randomOf(focusId)() * Math.PI * 2;

  // descendants: each family spreads in a cone around its limb
  const branch = (id, from, dir, gen) => {
    const list = next(id, "branch"), k = list.length;
    if (!k) return;
    const rnd = randomOf(`${id}/up`), start = rnd() * Math.PI * 2, [u, v] = across(dir);
    const cone = k === 1 ? 0.62 : Math.min(1.4, 0.68 + 0.2 * k ** 0.75);
    list.forEach((n, i) => {
      const c = k === 1 ? Math.cos(cone) : 1 - ((i + 0.65) / k) * (1 - Math.cos(cone)), s = Math.sqrt(Math.max(0, 1 - c * c)), a = start + i * (k <= 4 ? (Math.PI * 2) / k : GOLDEN);
      let d = add(add(mul(dir, c), u, s * Math.cos(a)), v, s * Math.sin(a));
      d = norm(add(d, UP, 0.12));
      const size = Math.max(1.9, 3.3 * 0.86 ** (gen - 1)) * (1 + 0.16 * Math.log2(endsOf(n.id, "branch"))) * (0.92 + 0.16 * rnd());
      const pos = add(from, d, size);
      spot(n, pos, d);
      branch(n.id, pos, d, gen + 1);
    });
  };
  branch(focusId, [0, trunk.h, 0], UP, 1);

  // ancestors: the circle around the trunk is shared out by the number of lines, each generation further out and down
  const root = (id, a0, a1, gen) => {
    const list = next(id, "root"), sum = list.reduce((s, n) => s + endsOf(n.id, "root") ** 0.8, 0), rnd = randomOf(`${id}/down`);
    let a = a0;
    list.forEach((n, i) => {
      const w = ((a1 - a0) * endsOf(n.id, "root") ** 0.8) / sum, mid = a + w / 2;
      const far = 3.4 * gen ** 0.96 * (0.94 + 0.12 * rnd()), deep = 0.95 + 1.45 * gen + (i % 2 ? 0.45 : -0.15) + 0.3 * rnd();
      const pos = [Math.cos(mid) * far, -deep, Math.sin(mid) * far];
      spot(n, pos, norm([Math.cos(mid), -0.6, Math.sin(mid)]), { side: -1 });
      root(n.id, a, a + w, gen + 1);
      a += w;
    });
  };
  root(focusId, turn, turn + Math.PI * 2, 1);

  // brothers and sisters: a ring of stems around the trunk, on the side of the parent they grow from
  const stems = [...nodes.values()].filter((n) => n.kind === "stem"), ring = 3.3 + Math.max(0, stems.length - 8) * 0.18;
  const byParent = new Map();
  for (const n of stems) { if (!byParent.has(n.from)) byParent.set(n.from, []); byParent.get(n.from).push(n); }
  for (const [parent, list] of byParent) {
    const p = at.get(parent).pos, a0 = Math.atan2(p[2], p[0]), step = Math.min(0.62, (Math.PI * 1.7) / list.length);
    list.forEach((n, i) => {
      const rnd = randomOf(n.id), a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * step, r = ring + (i % 2 ? 0.35 : 0) + 0.3 * rnd();
      spot(n, [Math.cos(a) * r, 2.0 + 0.8 * rnd(), Math.sin(a) * r], UP, { birth: 0.55 });
    });
  }

  // spouses: beside their partner, across the wood
  const count = new Map();
  for (const n of nodes.values()) {
    if (n.kind !== "spouse") continue;
    const p = at.get(n.from), i = count.get(n.from) ?? 0, rnd = randomOf(n.id);
    count.set(n.from, i + 1);
    const [u, v] = across(p.dir), a = i * 2.2 + (p.kind === "focus" ? turn + 1 : rnd() * 6.28), off = p.kind === "focus" ? trunk.r + 1.75 : GAP * 1.2;
    const flat = p.kind === "focus" ? [Math.cos(a), 0.05, Math.sin(a)] : norm(add(mul(u, Math.cos(a)), v, Math.sin(a)));
    spot(n, add(p.pos, flat, off), norm(add(flat, UP, p.side < 0 ? -0.4 : 0.5)), { side: p.side, low: 1.1, birth: p.birth + 0.05, fixed: false });
  }
  settle(spots, trunk);

  // the wood between them
  const limbs = [];
  const taper = (r0, r1, n, flare = 1.25) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return (r0 + (r1 - r0) * t) * (1 + (flare - 1) * (1 - t) ** 6); });
  const wobble = (pts, id, k) => {
    const rnd = randomOf(`${id}/wave`), n = pts.length - 1, [u, v] = across(norm(sub(pts[n], pts[0]))), p1 = rnd() * 6.28, p2 = rnd() * 6.28, w = 1.5 + rnd() * 1.5;
    return pts.map((p, i) => { const t = i / n, e = Math.sin(Math.PI * t) * k; return add(add(p, u, Math.sin(p1 + t * w * Math.PI) * e), v, Math.sin(p2 + t * w * 2.3) * e * 0.8); });
  };
  const sway = randomOf(`${focusId}/trunk`), lean = [(sway() - 0.5) * 0.9, 0, (sway() - 0.5) * 0.9];
  const trunkPts = Array.from({ length: 25 }, (_, i) => { const t = i / 24, e = Math.sin(Math.PI * t); return [lean[0] * e, -0.5 + (trunk.h + 0.5) * t, lean[2] * e]; });
  limbs.push({ id: focusId, kind: "trunk", adoptive: false, pts: trunkPts, birth: [0, 0.25],
    r: trunkPts.map((p, i) => { const t = i / 24; return (trunk.r + (Math.max(thick(up), trunk.r * 0.6) - trunk.r) * t ** 0.8) * (1 + 0.95 * Math.exp(-Math.max(0, p[1] + 0.25) * 2.6)) * Math.min(1, 0.3 + 0.7 * ((p[1] + 0.5) / 0.45)); }) });
  for (const s of spots) {
    const n = nodes.get(s.id);
    if (n.kind === "focus") continue;
    const p = at.get(n.from), rise = Math.min(p.birth, s.birth);
    let a = p.pos, ta, r0, r1, steps = 14;
    if (n.kind === "branch") {
      const first = p.kind === "focus";
      r1 = thick(endsOf(n.id, "branch")); r0 = first ? Math.max(r1 * 1.25, trunk.r * 0.42) : r1 * 1.12;
      if (first) a = [0, trunk.h - 0.25, 0];
      const l = len(sub(s.pos, a));
      ta = mul(first ? UP : p.dir, l * 0.75);
      s.dir = norm(add(add(sub(s.pos, a), p.dir, l * 0.1), UP, l * 0.25));
      a = first ? a : add(a, p.dir, -0.12);
      steps = Math.max(12, Math.round(l * 6));
      limbs.push({ id: n.id, kind: "branch", adoptive: n.adoptive, pts: wobble(curve(a, ta, s.pos, mul(s.dir, l * 0.55), steps), n.id, l * 0.035), r: taper(r0, r1, steps), birth: [first ? 0.22 : rise, s.birth] });
    } else if (n.kind === "root") {
      const first = p.kind === "focus";
      r1 = thick(endsOf(n.id, "root")); r0 = first ? Math.max(r1 * 1.4, trunk.r * 0.72) : r1 * 1.12;
      const out = norm([s.pos[0], 0, s.pos[2]]);
      if (first) a = add([0, -0.12, 0], out, trunk.r * 0.5);
      const l = len(sub(s.pos, a));
      ta = first ? mul(norm(add(out, UP, -0.12)), l * 1.05) : mul(p.dir, l * 0.8);
      s.dir = norm(add(norm(sub(s.pos, a)), out, 0.35));
      steps = Math.max(14, Math.round(l * 6));
      limbs.push({ id: n.id, kind: "root", adoptive: n.adoptive, pts: wobble(curve(a, ta, s.pos, mul(s.dir, l * 0.5), steps), n.id, l * 0.05), r: taper(r0, r1, steps, 1.35), birth: [first ? 0.05 : rise, s.birth] });
    } else if (n.kind === "stem") {
      const l = len(sub(s.pos, a));
      limbs.push({ id: n.id, kind: "stem", adoptive: n.adoptive, pts: wobble(curve(a, mul(norm([s.pos[0] - a[0], 0.6, s.pos[2] - a[2]]), l * 0.7), s.pos, [0, l * 1.1, 0], 26), n.id, 0.12), r: taper(TIP * 1.5, TIP, 26), birth: [0.3, s.birth] });
    } else {
      const focus = p.kind === "focus", from = focus ? [0, p.pos[1] - 0.45, 0] : p.pos, l = len(sub(s.pos, from));
      limbs.push({ id: n.id, kind: p.side < 0 ? "rootlet" : "graft", adoptive: false, pts: curve(from, add(mul(norm(sub(s.pos, from)), l * 0.5), UP, -0.35 * l), s.pos, mul(s.dir, l * 0.7), 10), r: taper(TIP * 0.95, TIP * 0.7, 10), birth: [rise, s.birth] });
    }
  }
  // second lines to somebody already on the tree: a vine hanging between them
  for (const x of extra) {
    const a = at.get(x.from), b = at.get(x.to), l = len(sub(b.pos, a.pos));
    if (!a || !b || x.kind === "couple" && l < GAP * 1.6) continue;
    const sag = mul(a.side < 0 ? [0, -1, 0] : UP, l * 0.35);
    limbs.push({ id: `${x.from}+${x.to}`, kind: "vine", adoptive: x.adoptive, pts: wobble(curve(a.pos, add(mul(sub(b.pos, a.pos), 0.6), sag, 1), b.pos, add(mul(sub(b.pos, a.pos), 0.6), sag, -1), 24), `${x.from}+${x.to}`, 0.1), r: Array(25).fill(TIP * 0.55), birth: [Math.max(a.birth, b.birth), Math.min(1, Math.max(a.birth, b.birth) + 0.1)] });
  }
  const size = { top: Math.max(trunk.h + 3.6, ...spots.map((s) => s.pos[1] + 1.4)), bottom: Math.min(-2, ...spots.map((s) => s.pos[1] - 2)), side: Math.max(4, ...spots.map((s) => Math.hypot(s.pos[0], s.pos[2]) + 1)) };
  return { spots, limbs, trunk, ground: Math.max(stems.length ? ring + 1.5 : 3.6, trunk.r * 4.2), size };
}
