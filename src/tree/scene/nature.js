/* The leaves of the 3D family tree, and the mossy ground around its foot with grass on it. */
import { BufferGeometry, BufferAttribute, Color, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, DoubleSide } from "three";
import { cross, norm, randomOf, across, add, mul } from "../grow.js";

const LEAF = ["#64804c", "#7f9656", "#53704a", "#94a062", "#6f8b62", "#b89a52"].map((c) => new Color(c));

/** One leaf (or blade), one long, folded along its middle. */
function leafShape(width, fold, droop) {
  const row = (y, w) => [[-w, y, fold * w * 2 - droop * y * y], [0, y, -droop * y * y], [w, y, fold * w * 2 - droop * y * y]];
  const p = [[0, 0, 0], ...row(0.16, width * 0.62), ...row(0.4, width), ...row(0.64, width * 0.84), ...row(0.85, width * 0.42), [0, 1, -droop]], n = p.length - 1, index = [0, 2, 1, 0, 3, 2];
  for (let i = 1; i + 3 < n; i += 3) index.push(i, i + 4, i + 3, i, i + 1, i + 4, i + 1, i + 5, i + 4, i + 1, i + 2, i + 5);
  index.push(n - 3, n - 2, n, n - 2, n - 1, n);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(p.flat()), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Lambert, with the light through the leaf, the stirring, and the soft shading of the whole crown. */
function leafMaterial({ uGrow, uTime, uSun, uWind, uNear }, stir) {
  const m = new MeshLambertMaterial({ side: DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uGrow, uTime, uSun, uWind, uNear });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aOut; attribute vec2 aLife; uniform float uGrow, uTime, uWind, uNear; varying float vTip;")
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\ntransformedNormal = normalize(mix(normalize(transformedNormal), normalize(normalMatrix * aOut), 0.62));")
      .replace("#include <begin_vertex>", `float grown = smoothstep(0.0, 0.18, uGrow * 1.18 - aLife.x) * (uNear > 0.0 ? smoothstep(uNear * 0.8, uNear, -(viewMatrix * instanceMatrix[3]).z) : 1.0); vec3 transformed = position * grown; vTip = position.y;
        float w = uTime * 1.5 + aLife.y * 6.28 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5;
        transformed.z += (sin(w) + 0.5 * sin(w * 2.3)) * ${stir.toFixed(3)} * position.y * uWind; transformed.x += sin(w * 0.8 + 1.0) * ${(stir * 0.6).toFixed(3)} * position.y * uWind;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uSun; varying float vTip;")
      .replace("#include <normal_fragment_begin>", "float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;")
      .replace("#include <opaque_fragment>", `vec3 sunV = normalize((viewMatrix * vec4(uSun, 0.0)).xyz); float through = pow(max(0.0, dot(normalize(vViewPosition), -sunV)), 2.0);
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.95, 0.45) * (0.10 + 0.85 * through); outgoingLight *= 0.86 + 0.2 * vTip;
        #include <opaque_fragment>`);
  };
  return m;
}

function instances(shape, material, list) {
  const mesh = new InstancedMesh(shape, material, Math.max(1, list.length)), m = new Matrix4(), out = new Float32Array(list.length * 3), life = new Float32Array(list.length * 2), c = new Color();
  list.forEach((l, i) => {
    const [u] = across(l.dir), a = l.turn, v = cross(l.dir, u), x = norm(add(mul(u, Math.cos(a)), v, Math.sin(a))), z = cross(x, l.dir), s = l.size, w = s * (l.wide ?? 1);
    m.set(x[0] * w, l.dir[0] * s, z[0] * w, l.pos[0], x[1] * w, l.dir[1] * s, z[1] * w, l.pos[1], x[2] * w, l.dir[2] * s, z[2] * w, l.pos[2], 0, 0, 0, 1);
    mesh.setMatrixAt(i, m); mesh.setColorAt(i, c.copy(l.colour));
    out.set(l.out, i * 3); life[i * 2] = l.birth; life[i * 2 + 1] = l.turn / 6.28;
  });
  mesh.count = list.length;
  shape.setAttribute("aOut", new InstancedBufferAttribute(out, 3)); shape.setAttribute("aLife", new InstancedBufferAttribute(life, 2));
  mesh.frustumCulled = false;
  return mesh;
}

export function buildLeaves(leaves, uniforms) {
  const rnd = randomOf("leaves");
  const list = leaves.map((l) => { const c = LEAF[Math.min(LEAF.length - 1, Math.floor(l.tint ** 1.25 * LEAF.length))].clone(); c.lerp(LEAF[3], 0.3 * l.shade).multiplyScalar(0.38 + 0.8 * l.shade); return { ...l, colour: c, turn: rnd() * 6.28 }; });
  const mesh = instances(leafShape(0.27, 0.32, 0.22), leafMaterial(uniforms, 0.14), list);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A thin round piece of meadow: moss above, earth below, an uneven edge. */
export function buildGround(radius, seed, uniforms, blades) {
  const rnd = randomOf(`${seed}/ground`), phases = Array.from({ length: 6 }, () => rnd() * 6.28), around = 96, rings = 14, pos = [], col = [], index = [];
  const edge = (a) => radius * (1 + phases.reduce((s, p, i) => s + Math.sin(a * (i + 2) + p) * 0.05 / (1 + i * 0.35), 0));
  const bump = (x, z) => 0.05 * Math.sin(x * 1.9 + phases[0]) * Math.cos(z * 1.7 + phases[1]) + 0.03 * Math.sin(x * 4.1 + z * 3.3 + phases[2]);
  const top = (x, z, t) => 0.02 + bump(x, z) + 0.2 * Math.exp(-0.5 * (t * radius) ** 2) - 0.22 * t ** 7;
  const moss = [new Color("#6c7f50"), new Color("#868f59"), new Color("#586c46")], earth = [new Color("#a88a69"), new Color("#8a6e54")], c = new Color();
  for (const side of [1, -1]) for (let i = 0; i <= rings; i++) for (let j = 0; j <= around; j++) {
    const t = i / rings, a = (j / around) * Math.PI * 2, r = edge(a) * t, x = Math.cos(a) * r, z = Math.sin(a) * r, y0 = top(x, z, t);
    const y = side > 0 ? y0 : y0 - 0.02 - (0.34 + 0.22 * Math.abs(Math.sin(a * 5 + phases[3]) * Math.sin(r * 3 + phases[4])) + 0.12 * Math.sin(a * 11 + r * 5)) * (1 - t ** 4);
    pos.push(x, y, z);
    const k = 0.5 + 0.5 * Math.sin(x * 2.3 + phases[1]) * Math.sin(z * 2.7 + phases[5]);
    if (side > 0) c.copy(moss[0]).lerp(k > 0.5 ? moss[1] : moss[2], Math.abs(k - 0.5) * 1.6).lerp(earth[0], 0.75 * t ** 12); else c.copy(earth[0]).lerp(earth[1], k);
    col.push(c.r, c.g, c.b);
    if (i < rings && j < around) { const o = side > 0 ? 0 : (rings + 1) * (around + 1), p = o + i * (around + 1) + j, q = p + around + 1; if (side > 0) index.push(p, p + 1, q, p + 1, q + 1, q); else index.push(p, q, p + 1, p + 1, q, q + 1); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3)); g.setIndex(index); g.computeVertexNormals();
  const disc = new Mesh(g, new MeshLambertMaterial({ vertexColors: true })); disc.receiveShadow = true;
  const list = Array.from({ length: blades }, () => {
    const a = rnd() * 6.28, t = Math.sqrt(rnd()) * 0.985, r = edge(a) * t, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const colour = moss[Math.floor(rnd() * 3)].clone().lerp(LEAF[3], rnd() * 0.4).multiplyScalar(0.7 + 0.4 * rnd());
    return { pos: [x, top(x, z, t) - 0.02, z], dir: norm([(rnd() - 0.5) * 0.9 + (x / radius) * 0.5 * t, 1, (rnd() - 0.5) * 0.9 + (z / radius) * 0.5 * t]), out: [0, 1, 0], size: 0.12 + 0.2 * rnd() * rnd() + 0.06 * rnd(), wide: 0.5, birth: 0.02 + 0.1 * t, colour, turn: rnd() * 6.28 };
  });
  const grass = instances(leafShape(0.13, 0.2, 0.35), leafMaterial(uniforms, 0.16), list);
  grass.receiveShadow = true;
  return [disc, grass];
}
