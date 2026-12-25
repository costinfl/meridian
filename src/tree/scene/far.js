/*
 * The rest of the forest around the tree somebody stands at (2026-12-24): the other trees drawn simply and all
 * together (one mesh of wood, one of leaves, one of shade), the meadow, and arcs of light between the places of one
 * person. Positions are the forest's; the group is moved so that the tree in full detail stays at the origin.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, Mesh, MeshLambertMaterial, ShaderMaterial } from "three";
import { add, mul, len, sub } from "../grow.js";
import { land } from "../clearing.js";
import { frames } from "./wood.js";
import { buildLeaves, buildTufts } from "./nature.js";

const HIDE = "(abs(aTree - uHere.x) < 0.5 || abs(aTree - uHere.y) < 0.5 ? 0.0 : 1.0)";   // drawn in full elsewhere
const mesh = (o, index, material) => { const g = new BufferGeometry(); for (const [k, v, n] of o) g.setAttribute(k, new BufferAttribute(new Float32Array(v), n)); g.setIndex(index); const m = new Mesh(g, material); m.frustumCulled = false; return m; };

function buildWoods(trees, { uGrow, uHere, uNear }) {
  const pos = [], nor = [], col = [], axis = [], life = [], index = [], bark = new Color("#8d7a64"), pale = new Color("#a5917a"), c = new Color();
  trees.forEach((t, k) => {
    const at = (p) => add(p, t.pos), tube = (l, sides, step) => {
      const f = frames(l.pts), n = l.pts.length - 1, rows = []; for (let i = 0; i < n; i += step) rows.push(i); rows.push(n);
      const base = pos.length / 3;
      rows.forEach((i, r) => {
        const [u, v] = f[i], b = l.birth[0] + (l.birth[1] - l.birth[0]) * (i / n); c.copy(bark).lerp(pale, Math.min(1, i / n + 0.15));
        for (let j = 0; j <= sides; j++) {
          const a = (j / sides) * Math.PI * 2, q = add(mul(u, Math.cos(a)), v, Math.sin(a)), dark = 0.8 + 0.2 * Math.sin(a * 3 + i);
          pos.push(...at(add(l.pts[i], q, l.r[i]))); nor.push(...q); axis.push(...at(l.pts[i])); life.push(b, k); col.push(c.r * dark, c.g * dark, c.b * dark);
          if (r < rows.length - 1 && j < sides) { const x = base + r * (sides + 1) + j, y = x + sides + 1; index.push(x, x + 1, y, x + 1, y + 1, y); }
        }
      });
    };
    for (const l of t.tree.limbs) if (l.kind === "trunk") tube(l, 14, 2); else if (l.kind === "branch") tube(l, l.r[0] > 0.12 ? 7 : 5, 3);
    for (const w of t.twigs) tube(w, 4, 4);
  });
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uGrow, uHere, uNear });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aAxis; attribute vec2 aLife; uniform float uGrow, uNear; uniform vec2 uHere;")
      .replace("#include <begin_vertex>", `float aTree = aLife.y; vec3 transformed = mix(aAxis, position, smoothstep(0.0, 0.2, uGrow * 1.2 - aLife.x) * ${HIDE} * (uNear > 0.0 ? smoothstep(uNear * 0.8, uNear, -(modelViewMatrix * vec4(aAxis, 1.0)).z) : 1.0));`);
  };
  return mesh([["position", pos, 3], ["normal", nor, 3], ["color", col, 3], ["aAxis", axis, 3], ["aLife", life, 2]], index, material);
}

function buildCrowns(trees, uniforms) {
  const all = [], which = [];
  trees.forEach((t, k) => {
    // fewer leaves than the tree has when somebody stands at it, so each is larger
    const grow = Math.min(3.4, Math.max(1.15, Math.sqrt(8000 / Math.max(1, t.leaves.length))));
    for (const l of t.leaves) { all.push({ ...l, pos: add(l.pos, t.pos), size: l.size * grow }); which.push(k); }
  });
  const m = buildLeaves(all, uniforms, { hide: HIDE, uHere: uniforms.uHere });
  m.geometry.setAttribute("aTree", new InstancedBufferAttribute(new Float32Array(which), 1));
  m.castShadow = m.receiveShadow = false;
  return m;
}

/** The shade under each tree, lying on the land. */
function buildShade(trees, { uGrow, uHere }) {
  const pos = [], life = [], index = [], around = 28, rings = 5;
  trees.forEach((t, k) => {
    const r = t.tree.size.side * 1.05, x0 = t.pos[0] - r * 0.12, z0 = t.pos[2] - r * 0.1;
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2, d = (i / rings) * r, x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d;
      pos.push(x, land(x, z) + 0.07, z); life.push((1 - i / rings) ** 1.3, k);
      if (i < rings && j < around) { const p = pos.length / 3 - 1, q = p + around + 1; index.push(p, p + 1, q, p + 1, q + 1, q); }
    }
  });
  const m = mesh([["position", pos, 3], ["aLife", life, 2]], index, new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: { uGrow, uHere },
    vertexShader: `attribute vec2 aLife; uniform vec2 uHere; uniform float uGrow; varying float vA; void main() { float aTree = aLife.y; vA = aLife.x * uGrow * ${HIDE}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: "varying float vA; void main() { gl_FragColor = vec4(0.13, 0.17, 0.10, 0.42 * vA); }",
    side: DoubleSide,
  }));
  m.renderOrder = 1;
  return m;
}

/** A wide meadow that ends in the haze. */
function buildMeadow(reach, haze) {
  const pos = [], col = [], index = [], R = reach + 40, around = 140, rings = Math.min(90, Math.max(28, Math.round(R / 3.2))), c = new Color(), end = new Color(haze);
  const tones = ["#74875a", "#8f9862", "#61764e", "#a39b69"].map((x) => new Color(x));
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= around; j++) {
    const t = (i / rings) ** 1.25, a = (j / around) * Math.PI * 2, x = Math.cos(a) * t * R, z = Math.sin(a) * t * R;
    pos.push(x, land(x, z), z);
    const k = 0.5 + 0.5 * Math.sin(x * 0.21 + 1.3) * Math.sin(z * 0.17 + 0.4), m = 0.5 + 0.5 * Math.sin(x * 0.07 - z * 0.09 + 2);
    c.copy(tones[0]).lerp(tones[1], k * 0.4).lerp(tones[m > 0.5 ? 2 : 3], Math.abs(m - 0.5) * 0.45).lerp(end, Math.min(1, Math.max(0, (t * R - reach - 14) / 26)));
    col.push(c.r, c.g, c.b);
    if (i < rings && j < around) { const p = pos.length / 3 - 1, q = p + around + 1; index.push(p, p + 1, q, p + 1, q + 1, q); }
  }
  const m = mesh([["position", pos, 3], ["color", col, 3]], index, new MeshLambertMaterial({ vertexColors: true, transparent: true }));
  // see-through at the very edge, so that the meadow has no rim
  m.material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vOut;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvOut = length(position.xz);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vOut;").replace("#include <opaque_fragment>", `diffuseColor.a = 1.0 - smoothstep(${(reach + 24).toFixed(1)}, ${(R - 2).toFixed(1)}, vOut);\n#include <opaque_fragment>`);
  };
  m.geometry.computeVertexNormals(); m.receiveShadow = true; m.renderOrder = -1;
  return m;
}

/** An arc of light from one place to another; a brighter spot travels along it. */
function buildArc(a, b, { uTime }) {
  const d = sub(b, a), l = len(d), up = Math.min(26, 3 + l * 0.32), n = 56, pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return add(add(a, d, t), [0, 1, 0], Math.sin(Math.PI * t) * up); });
  const f = frames(pts), pos = [], along = [], index = [], sides = 6, r = Math.min(0.09, 0.03 + l * 0.0006);
  pts.forEach((p, i) => { const [u, v] = f[i]; for (let j = 0; j <= sides; j++) { const w = (j / sides) * Math.PI * 2; pos.push(...add(p, add(mul(u, Math.cos(w)), v, Math.sin(w)), r)); along.push(i / n); if (i < n && j < sides) { const x = i * (sides + 1) + j, y = x + sides + 1; index.push(x, x + 1, y, x + 1, y + 1, y); } } });
  const m = mesh([["position", pos, 3], ["aAlong", along, 1]], index, new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide, uniforms: { uTime },
    vertexShader: "attribute float aAlong; varying float vT; void main() { vT = aAlong; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uTime; varying float vT; void main() { float s = abs(vT - fract(uTime * 0.22)); float g = exp(-s * s * 260.0); gl_FragColor = vec4(mix(vec3(0.98, 0.74, 0.30), vec3(1.0, 0.97, 0.80), g), (0.62 + 0.38 * g) * smoothstep(0.0, 0.05, vT) * smoothstep(1.0, 0.95, vT)); }",
  }));
  m.renderOrder = 4;
  return m;
}

/**
 * @param {{ trees: { id, pos, tree, leaves, twigs }[], reach: number }} forest  from plantForest
 * @returns {{ group: Group, indexOf(id): number, setArcs(pairs: [number[], number[]][]): void, dispose(): void, trim(): void }}
 */
export function buildForestScene(forest, own, { haze, tufts = 9000 }) {
  const uniforms = { ...own, uNear: own.uClear };   // what stands before the tree somebody is at steps aside
  const group = new Group(), index = new Map(forest.trees.map((t, i) => [t.id, i])), arcs = [];
  const crowns = buildCrowns(forest.trees, uniforms), parts = [buildMeadow(forest.reach, haze), buildTufts(forest.reach, forest.trees[0].id, { ...own, uNear: { value: 0 } }, tufts, land, forest.trees.map((t) => t.pos)), buildShade(forest.trees, uniforms), buildWoods(forest.trees, uniforms), crowns];
  group.add(...parts);
  const free = (m) => { group.remove(m); m.geometry.dispose(); m.material.dispose(); m.dispose?.(); };
  return {
    group, indexOf: (id) => index.get(id) ?? -1,
    setArcs(pairs) { arcs.splice(0).forEach(free); for (const [a, b] of pairs) { const m = buildArc(a, b, uniforms); arcs.push(m); group.add(m); } },
    trim() { crowns.count = Math.floor(crowns.instanceMatrix.count * 0.6); },
    dispose() { [...parts, ...arcs.splice(0)].forEach(free); },
  };
}
