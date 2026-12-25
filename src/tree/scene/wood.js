/* The wood of the 3D family tree: every limb as a tube with bark, in one mesh; ribbons around the limbs by adoption. */
import { BufferGeometry, BufferAttribute, Color, Mesh, MeshStandardMaterial, DoubleSide } from "three";
import { add, sub, mul, dot, cross, norm, across, len, randomOf } from "../grow.js";

const WOOD = { bark: new Color("#b09c84"), root: new Color("#b89b7a"), adopted: new Color("#dcc6a0"), vine: new Color("#8c9668") };

/** Directions across a curve that turn with it, without twisting: [u, v] per point. */
export function frames(pts) {
  const n = pts.length - 1, t = pts.map((_, i) => norm(sub(pts[Math.min(n, i + 1)], pts[Math.max(0, i - 1)])));
  let [u] = across(t[0]);
  return t.map((d) => { u = norm(sub(u, mul(d, dot(u, d)))); return [u, cross(d, u), d]; });
}

/**
 * @param {{ limbs, trunk }} tree  from growTree
 * @param {{ pts, r, birth }[]} twigs  from foliage
 * @returns {{ mesh, ribbons: Mesh|null, light(ids: Set<string>): void }}  light: the limbs that glow
 */
export function buildWood(tree, twigs, { map, normalMap, uGrow, uNear, ribbon: band }) {
  const pos = [], nor = [], uv = [], col = [], axis = [], birth = [], index = [], ranges = [];
  const rib = { pos: [], nor: [], axis: [], birth: [], index: [] };
  const flares = tree.limbs.filter((l) => l.kind === "root" && len(sub(l.pts[0], [0, -0.12, 0])) < tree.trunk.r).map((l) => { const p = l.pts[Math.floor(l.pts.length / 3)]; return Math.atan2(p[2], p[0]); });
  const tube = (l, kind, sides) => {
    const f = frames(l.pts), n = l.pts.length - 1, base = pos.length / 3, rnd = randomOf(`${l.id ?? pos.length}/bark`), p1 = rnd() * 6.28, p2 = rnd() * 6.28, big = l.r[0] > 0.14;
    const round = Math.max(1, Math.round(l.r[0] * 5)), c = l.adoptive ? WOOD.adopted : kind === "root" || kind === "rootlet" ? WOOD.root : kind === "vine" ? WOOD.vine : WOOD.bark;
    let along = rnd() * 4;
    for (let i = 0; i <= n + 1; i++) {
      const cap = i > n, k = Math.min(i, n), [u, v, d] = f[k], r = cap ? 0 : l.r[k], p = cap ? add(l.pts[n], d, l.r[n] * 1.4) : l.pts[k];
      if (i && !cap) along += len(sub(l.pts[i], l.pts[i - 1])) / Math.max(0.5, l.r[0] * 2.4);
      const b = l.birth[0] + (l.birth[1] - l.birth[0]) * (k / n);
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * Math.PI * 2, q = add(mul(u, Math.cos(a)), v, Math.sin(a));
        let rr = r;
        if (big) rr *= 1 + 0.09 * Math.sin(3 * a + p1 + k * 0.12) + 0.05 * Math.sin(7 * a + p2 - k * 0.2) + 0.03 * Math.sin(k * 0.9 + p2);
        if (kind === "trunk" && p[1] > -0.2) { const w = Math.atan2(q[2], q[0]); for (const x of flares) rr += r * 0.55 * Math.exp(-Math.max(0, p[1] + 0.1) * 1.9) * Math.max(0, Math.cos(w - x)) ** 8; }
        const at = add(p, q, rr);
        pos.push(...at); nor.push(...(cap ? d : q)); uv.push((j / sides) * round, along); axis.push(...p); birth.push(b);
        const shade = 0.86 + 0.14 * Math.min(1, k / 4); col.push(c.r * shade, c.g * shade, c.b * shade);
        if (i <= n && j < sides) { const x = base + i * (sides + 1) + j, y = x + sides + 1; index.push(x, x + 1, y, x + 1, y + 1, y); }
      }
    }
    if (l.id) ranges.push({ id: l.id, from: base, to: pos.length / 3 });
    if (l.adoptive && kind !== "vine") ribbon(l, f);
  };
  const ribbon = (l, f) => {   // a band wound around the limb
    const total = l.pts.slice(1).reduce((s, p, i) => s + len(sub(p, l.pts[i])), 0), turns = Math.max(3, Math.round(total * 1.7)), steps = turns * 16, n = l.pts.length - 1, base = rib.pos.length / 3;
    for (let s = 0; s <= steps; s++) {
      const t = 0.08 + 0.8 * (s / steps), x = t * n, i = Math.min(n - 1, Math.floor(x)), k = x - i, a = (s / 16) * Math.PI * 2;
      const c = add(mul(l.pts[i], 1 - k), l.pts[i + 1], k), [u, v, d] = f[i], q = add(mul(u, Math.cos(a)), v, Math.sin(a)), r = (l.r[i] * (1 - k) + l.r[i + 1] * k) * 1.1 + 0.012;
      for (const side of [-1, 1]) { rib.pos.push(...add(add(c, q, r), d, side * 0.045)); rib.nor.push(...q); rib.axis.push(...c); rib.birth.push(l.birth[0] + (l.birth[1] - l.birth[0]) * t); }
      if (s < steps) { const y = base + s * 2; rib.index.push(y, y + 1, y + 2, y + 1, y + 3, y + 2); }
    }
  };
  for (const l of tree.limbs) tube(l, l.kind, l.kind === "trunk" ? 44 : l.r[0] > 0.2 ? 18 : l.r[0] > 0.09 ? 12 : 8);
  for (const t of twigs) tube(t, "twig", t.r[0] > 0.08 ? 8 : 4);

  const geometry = (o) => { const g = new BufferGeometry(); for (const [k, v, n] of o) g.setAttribute(k, new BufferAttribute(new Float32Array(v), n)); return g; };
  const g = geometry([["position", pos, 3], ["normal", nor, 3], ["uv", uv, 2], ["color", col, 3], ["aAxis", axis, 3], ["aBirth", birth, 1], ["aGlow", new Float32Array(birth.length).fill(-1), 1]]);   // -1: a twig, which steps aside with its leaves
  g.setIndex(index);
  const material = new MeshStandardMaterial({ map, normalMap, vertexColors: true, roughness: 0.92, metalness: 0 });
  material.normalScale.set(1.1, 1.1);
  material.onBeforeCompile = (s) => {
    s.uniforms.uGrow = uGrow; s.uniforms.uNear = uNear;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aAxis; attribute float aBirth, aGlow; uniform float uGrow, uNear; varying float vGlow;")
      .replace("#include <begin_vertex>", "float grown = smoothstep(0.0, 0.2, uGrow * 1.2 - aBirth); if (aGlow < 0.0 && uNear > 0.0) grown *= smoothstep(uNear * 0.8, uNear, -(modelViewMatrix * vec4(aAxis, 1.0)).z); vec3 transformed = mix(aAxis, position, grown); vGlow = max(0.0, aGlow);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat lum = dot(diffuseColor.rgb, vec3(0.33)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.58, 0.10) * (0.25 + lum * 1.6), vGlow * 0.9); totalEmissiveRadiance += vec3(0.8, 0.36, 0.02) * (0.08 + lum * 0.9) * vGlow;");
  };
  const mesh = new Mesh(g, material);
  mesh.castShadow = mesh.receiveShadow = true;

  let ribbons = null;
  if (rib.index.length) {
    const rg = geometry([["position", rib.pos, 3], ["normal", rib.nor, 3], ["aAxis", rib.axis, 3], ["aBirth", rib.birth, 1]]);
    rg.setIndex(rib.index);
    const m = new MeshStandardMaterial({ color: band, roughness: 0.55, side: DoubleSide });
    m.onBeforeCompile = (s) => { s.uniforms.uGrow = uGrow; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aAxis; attribute float aBirth; uniform float uGrow;").replace("#include <begin_vertex>", "vec3 transformed = mix(aAxis, position, smoothstep(0.0, 0.2, uGrow * 1.2 - aBirth - 0.04));"); };
    ribbons = new Mesh(rg, m); ribbons.receiveShadow = true;
  }
  const light = (ids) => { const a = g.attributes.aGlow; for (const r of ranges) a.array.fill(ids.has(r.id) ? 1 : 0, r.from, r.to); a.needsUpdate = true; };
  light(new Set());
  return { mesh, ribbons, light };
}
