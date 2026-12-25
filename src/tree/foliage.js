/*
 * What grows on the family tree besides people: leafy boughs and twigs on the crown, hair roots below, and the leaves.
 * Pure, and steady for a family like grow.js. Leaves keep away from the medallions, so that names stay readable.
 */
import { add, sub, mul, dot, len, norm, across, curve, randomOf, cellOf, GOLDEN } from "./grow.js";

const UP = [0, 1, 0];
const dirOf = (rnd) => { const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; };

/**
 * @param {ReturnType<import("./grow.js").growTree>} tree
 * @param {number} most  the most leaves
 * @returns {{ twigs: { pts, r, birth }[], leaves: { pos, dir, out, size, tint, shade, birth }[] }}
 *   out: away from the middle of the crown; tint and shade: 0..1
 */
export function foliage(tree, most = 15000) {
  const twigs = [], leaves = [];
  if (!tree.spots.length) return { twigs, leaves };
  const rnd = randomOf(`${tree.spots[0].id}/leaves`);
  const cells = new Map(), key = (p) => cellOf(Math.round(p[0]), Math.round(p[1]), Math.round(p[2]));   // who is near a leaf, quickly
  for (const s of tree.spots) for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) { const k = key(add(s.pos, [x, y, z])); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s.pos); }
  const clear = (p) => (cells.get(key(p)) ?? []).every((q) => len(sub(p, q)) > 0.5);
  const crowd = tree.spots.length, bushy = crowd > 90 ? 0 : 2;   // a large family's branches make the crown themselves
  const tips = [];   // where leaves grow: { a: point, d: direction, birth, n }
  const twig = (from, dir, l, r, birth, { droop = 0.12, leafy = 1, forks = 2 } = {}) => {
    const d = norm(dir), end = add(add(from, d, l), UP, -droop * l + 0.1 * l), n = Math.max(4, Math.round(l * 5));
    const pts = curve(from, mul(d, l * 1.1), end, mul(norm(add(d, dirOf(rnd), 0.35)), l * 0.8), n);
    twigs.push({ pts, r: pts.map((_, i) => r * (1 - 0.8 * (i / n))), birth: [birth, Math.min(1, birth + 0.12)] });
    if (leafy) for (let i = Math.floor(n * 0.3); i <= n; i++) tips.push({ a: pts[i], d: norm(sub(pts[Math.min(n, i + 1)], pts[Math.max(0, i - 1)])), birth: birth + 0.1, n: i === n ? 5 : 2.4 });
    for (let k = 0; k < forks; k++) {
      const i = Math.floor(n * (0.35 + 0.5 * rnd())), t = norm(sub(pts[Math.min(n, i + 1)], pts[i ? i - 1 : 0])), [u, v] = across(t), a = rnd() * 6.28;
      twig(pts[i], add(add(mul(t, 0.8), u, Math.cos(a)), v, Math.sin(a)), l * (0.4 + 0.25 * rnd()), r * 0.6, birth + 0.05, { droop, leafy, forks: forks - 2 });
    }
  };

  const crown = tree.trunk.h;
  // boughs of the tree's own, where no child's branch grows, so that a small family still has a full crown
  const taken = tree.limbs.filter((l) => l.kind === "branch" && len(sub(l.pts[0], [0, crown - 0.25, 0])) < 0.2).map((l) => norm(sub(l.pts[l.pts.length - 1], l.pts[0])));
  const own = crowd > 60 ? 0 : Math.max(0, 9 - taken.length * 1.5);
  for (let k = 0; k < own; k++) {
    let best = null, far = -Infinity;
    for (let t = 0; t < 24; t++) { const y = 0.12 + 0.88 * rnd(), a = rnd() * 6.28, q = Math.sqrt(1 - y * y), d = [q * Math.cos(a), y, q * Math.sin(a)], gap = Math.min(2, ...taken.map((o) => 1 - dot(o, d))); if (gap > far) { far = gap; best = d; } }
    taken.push(best);
    const l = 2.5 + 1.2 * rnd(), from = [0, crown - 0.3 - 0.9 * rnd() * (1 - best[1]), 0], r = tree.trunk.r * 0.34, n = 16;
    const pts = curve(from, mul(norm(add(best, UP, 0.8)), l * 0.9), add(from, best, l), mul(norm(add(best, UP, 0.35)), l * 0.7), n);
    twigs.push({ pts, r: pts.map((_, i) => r * (1 - 0.78 * (i / n))), birth: [0.22, 0.5] });
    for (let i = 5; i <= n; i++) {
      const t = norm(sub(pts[Math.min(n, i + 1)], pts[i - 1])), [u, v] = across(t), a = i * GOLDEN + k;
      twig(pts[i], i === n ? t : add(add(mul(t, 0.7), u, Math.cos(a)), v, Math.sin(a)), 0.8 + 0.6 * rnd(), r * 0.26, 0.4 + 0.02 * i, { forks: 2 });
    }
  }
  for (const l of tree.limbs) {
    const n = l.pts.length - 1, b = (t) => l.birth[0] + (l.birth[1] - l.birth[0]) * t;
    if (l.kind === "branch" || l.kind === "stem" || l.kind === "graft") {
      if (l.pts[n][1] < 1.6) continue;
      const first = l.kind === "branch" ? 0.34 : l.kind === "stem" ? 0.7 : 0.6;
      for (let i = Math.ceil(n * first); i <= n; i++) {
        const t = norm(sub(l.pts[Math.min(n, i + 1)], l.pts[i - 1])), [u, v] = across(t), a = i * GOLDEN;
        const size = (l.kind === "branch" ? 0.75 : 0.42) * (0.75 + 0.5 * rnd());
        twig(l.pts[i], add(add(mul(t, 0.75), u, Math.cos(a)), v, Math.sin(a)), size, Math.min(0.035, l.r[i] * 0.4), b(i / n), { forks: l.kind === "branch" ? bushy : 0 });
      }
      if (l.kind === "branch") for (let k = 0; k < 6; k++) { const [u, v] = across(norm(sub(l.pts[n], l.pts[n - 1]))), a = k * 1.05 + rnd(); twig(l.pts[n], add(add(mul(norm(sub(l.pts[n], l.pts[n - 1])), 0.35), u, Math.cos(a)), v, Math.sin(a)), 0.95 + 0.4 * rnd(), 0.03, l.birth[1], { forks: bushy }); }
    } else if (l.kind === "root") {
      for (let i = Math.ceil(n * 0.3); i <= n; i += 2) {
        const t = norm(sub(l.pts[Math.min(n, i + 1)], l.pts[i - 1])), [u, v] = across(t), a = i * GOLDEN;
        twig(l.pts[i], add(add(add(mul(t, 0.7), u, Math.cos(a)), v, Math.sin(a)), UP, -0.35), 0.55 + 0.7 * rnd(), Math.min(0.04, l.r[i] * 0.4), b(i / n), { droop: 0.35, leafy: 0, forks: bushy });
      }
    }
  }

  const want = tips.reduce((s, t) => s + t.n, 0), k = Math.min(3, most / Math.max(1, want));
  const mid = [0, crown + 1.2, 0], reach = Math.max(3, ...tips.map((t) => len(sub(t.a, mid))));
  for (const t of tips) {
    const count = Math.floor(t.n * k + rnd());
    for (let i = 0; i < count; i++) {
      const pos = add(t.a, dirOf(rnd), 0.05 + 0.2 * rnd());
      if (!clear(pos)) continue;
      const o = sub(pos, mid), deep = len(o) / reach;
      leaves.push({ pos, dir: norm(add(add(t.d, dirOf(rnd), 0.9), UP, -0.25)), out: norm(add(o, UP, 0.8)), size: (0.2 + 0.13 * rnd()) * (1 + Math.min(0.5, crowd / 400)), tint: rnd(), shade: Math.min(1, 0.35 + 0.65 * deep + 0.12 * (rnd() - 0.5)), birth: Math.min(0.97, t.birth) });
    }
  }
  for (let i = leaves.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [leaves[i], leaves[j]] = [leaves[j], leaves[i]]; }   // mixed, so that drawing fewer thins evenly
  return { twigs, leaves: leaves.slice(0, most) };
}
