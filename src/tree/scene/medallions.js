/* The people on the 3D family tree: medallions that always face the viewer, drawn together from one picture. */
import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, ShaderMaterial, Vector2, Vector3 } from "three";
import { medallionAtlas, CELL } from "./textures.js";

/**
 * @param {{ id, name, years, line, focus, more, mark?, big? }[]} items
 * @param {Map<string, { pos, r, birth }>} spots
 */
export function buildMedallions(items, spots, { uGrow, uNear, colours, largest, least = 11 }) {
  const atlas = medallionAtlas(items, colours, { largest }), n = items.length;
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
  const at = new Float32Array(n * 4), look = new Float32Array(n * 4);
  items.forEach((p, i) => { const s = spots.get(p.id); at.set([...s.pos, (p.big ?? p.focus) ? 1.42 : 1], i * 4); look.set([i, (p.big ?? p.focus) ? 3.2 : 2.1, s.birth, 1], i * 4); });
  const aAt = new InstancedBufferAttribute(at.slice(), 4), aLook = new InstancedBufferAttribute(look.slice(), 4), order = items.map((_, i) => i), away = new Float32Array(n);
  aAt.setUsage(DynamicDrawUsage); aLook.setUsage(DynamicDrawUsage);
  g.setAttribute("aAt", aAt); g.setAttribute("aLook", aLook);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { uMap: { value: atlas?.texture ?? null }, uSide: { value: atlas?.side ?? 1 }, uGrow, uNear, uLeast: { value: least }, uView: { value: new Vector2(1, 1) }, uNames: { value: new Vector2(16, 24) } },
    // w of aLook: 1 as usual, 2 selected (over everything, a little larger), less than 1 quiet
    vertexShader: `attribute vec4 aAt, aLook; uniform float uSide, uGrow, uNear, uLeast; uniform vec2 uView; varying vec2 vUv, vCell; varying float vDist, vState;
      void main() {
        float grown = smoothstep(0.0, 0.14, uGrow * 1.14 - aLook.z); grown *= 1.0 + 0.25 * sin(3.1416 * grown);
        vec4 mv = modelViewMatrix * vec4(aAt.xyz, 1.0); vDist = -mv.z / aAt.w; vState = aLook.w; if (uNear > 0.0 && vState < 1.5) grown *= smoothstep(uNear * 0.85, uNear, -mv.z);
        float least = uLeast * -mv.z / (uView.y * projectionMatrix[1][1] * 0.5) / (0.47 * aAt.w);   // a medallion's least radius in pixels
        float s = aAt.w * grown * clamp(least, 1.0, 2.2) * (vState > 1.5 ? 1.18 : 1.0);
        mv.xy += (position.xy * 0.5 + vec2(0.0, 0.5 - ${CELL.disc.toFixed(2)})) * ${CELL.width.toFixed(1)} * s;
        gl_Position = projectionMatrix * mv;
        vec4 near = projectionMatrix * (mv + vec4(0.0, 0.0, cameraPosition.y < 0.6 && aAt.y > 0.0 && aAt.y < 3.2 ? min(aLook.y, 0.9) : aLook.y, 0.0));   // in front of its own wood and leaves
        gl_Position.z = vState > 1.5 ? -gl_Position.w * 0.999 : near.z / near.w * gl_Position.w;
        vCell = position.xy * 0.5 + 0.5; vUv = (vec2(mod(aLook.x, uSide), uSide - 1.0 - floor(aLook.x / uSide)) + vCell) / uSide;
      }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec2 uNames; varying vec2 vUv, vCell; varying float vDist, vState;
      void main() {
        vec4 c = texture2D(uMap, vUv);
        float name = vState > 1.5 ? 1.0 : 1.0 - smoothstep(uNames.x, uNames.y, vDist);
        if (vCell.y < ${(CELL.disc - CELL.radius).toFixed(3)}) c.a *= name;
        c.rgb = mix(c.rgb, vec3(0.80, 0.83, 0.74), vState < 0.75 ? 0.45 : 0.0);
        if (c.a < 0.08) discard;
        gl_FragColor = c;
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(g, material); mesh.frustumCulled = false; mesh.renderOrder = 5;
  const v = new Vector3();
  return {
    mesh, least, texture: atlas?.texture ?? null, repaint: () => atlas?.repaint(),
    /** `selected`: this one in front; `path`: these as usual, the others quiet. */
    show(selected, path) { items.forEach((p, i) => { look[i * 4 + 3] = p.id === selected ? 2 : selected && path && !path.has(p.id) ? 0.5 : 1; }); },
    /** The furthest first, so that nearer ones cover them. */
    sort(camera) {
      items.forEach((_, i) => { away[i] = look[i * 4 + 3] > 1.5 ? -1 : v.fromArray(at, i * 4).distanceToSquared(camera.position); });
      order.sort((a, b) => away[b] - away[a]);
      order.forEach((i, k) => { aAt.array.set(at.subarray(i * 4, i * 4 + 4), k * 4); aLook.array.set(look.subarray(i * 4, i * 4 + 4), k * 4); });
      aAt.needsUpdate = aLook.needsUpdate = true;
    },
    /** Who is at this point of the view (pixels), the nearest to the viewer first; null when nobody. */
    pick(x, y, camera, w, h, slack = 0) {
      let best = null, near = Infinity;
      items.forEach((p, i) => {
        v.fromArray(at, i * 4).applyMatrix4(camera.matrixWorldInverse); const d = -v.z; if (d <= 0) return;
        const r = Math.max(material.uniforms.uLeast.value, (0.5 * at[i * 4 + 3] * h * camera.projectionMatrix.elements[5] * 0.5) / d) + slack;
        v.applyMatrix4(camera.projectionMatrix);
        const far = Math.hypot((v.x * 0.5 + 0.5) * w - x, (0.5 - v.y * 0.5) * h - y);
        if (far < r && d < near) { near = d; best = p.id; }
      });
      return best;
    },
  };
}
