/*
 * The 3D family tree on a canvas: light, camera, moving around, and drawing only when something changes. Loaded only
 * with the Tree page. Nothing here knows the project: it gets the grown tree and what to write on the medallions.
 */
import { WebGLRenderer, Scene, PerspectiveCamera, DirectionalLight, HemisphereLight, Fog, Color, Vector3, PCFShadowMap, NeutralToneMapping } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { barkTextures } from "./textures.js";
import { buildWood } from "./wood.js";
import { buildLeaves, buildGround } from "./nature.js";
import { buildMedallions } from "./medallions.js";
import { foliage } from "../foliage.js";

const SUN = new Vector3(0.62, 0.95, 0.5).normalize(), ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ onSelect(id|null), onHover(id|null), onFrame(), onLost(), colours: object, still: boolean, small: boolean }} opts
 *   colours: the app's (theme.js C);   still: nothing moves by itself; small: a phone, so fewer leaves and simpler shadows
 */
export function createTreeScene(canvas, { onSelect, onHover, onFrame, onLost, colours, still = false, small = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = NeutralToneMapping; renderer.toneMappingExposure = 1.08;
  const scene = new Scene(), camera = new PerspectiveCamera(32, 1, 0.3, 400);
  scene.fog = new Fog(new Color("#e9e6d8"), 30, 90);
  const sun = new DirectionalLight("#ffe9c4", 3.3), sky = new HemisphereLight("#eef3ec", "#b49c7c", 1.7), rim = new DirectionalLight("#cfdcf0", 0.7);
  rim.position.set(-0.8, 0.25, -0.7); sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 1024 : 2048); sun.shadow.bias = -0.002; sun.shadow.normalBias = 0.05; sun.shadow.radius = 3;
  scene.add(sun, sun.target, sky, rim);
  const uniforms = { uGrow: { value: still ? 1 : 0 }, uTime: { value: 0 }, uSun: { value: SUN }, uWind: { value: still ? 0 : 1 }, uNear: { value: 0 } };   // uNear: nothing stands closer than this before the person chosen
  const bark = barkTextures(small ? 256 : 512);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !still; controls.dampingFactor = 0.08; controls.minPolarAngle = 0.12; controls.maxPolarAngle = Math.PI - 0.45; controls.rotateSpeed = 0.75; controls.zoomSpeed = 0.9;

  let parts = [], shown = [], tree = null, people = null, wood = null, leaves = null, spots = new Map(), size = { w: 1, h: 1 }, ratio = 1, gone = false, chosen = null;
  let growing = null, flight = null, dirty = true, frame = 0, last = 0, slow = 0, frames = 0, plain = still;

  const clear = () => { for (const p of parts) { scene.remove(p); p.geometry.dispose(); p.material.dispose(); p.dispose?.(); } people?.texture?.dispose(); parts = []; people = null; };
  const touch = () => { dirty = true; };
  controls.addEventListener("change", touch);
  controls.addEventListener("start", () => { flight = null; });

  /** Where to stand to see the whole tree. */
  const whole = () => {
    const s = tree.size, tan = Math.tan((camera.fov * Math.PI) / 360), h = (s.top - s.bottom) / 2, aspect = size.w / size.h;
    return { target: new Vector3(0, (s.top + s.bottom) / 2 - h * 0.05, 0), dist: Math.max(h / tan, s.side / (tan * aspect)) * 1.07 + s.side * 0.4, polar: 1.44 };
  };
  const fly = (to, time = 1.1) => {
    const o = camera.position.clone().sub(controls.target), from = { target: controls.target.clone(), dist: o.length(), polar: Math.acos(o.y / o.length()), angle: Math.atan2(o.x, o.z) };
    let turn = (to.angle ?? from.angle) - from.angle; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    flight = { from, to, turn, t: still ? 1 : 0, time }; dirty = true;
  };
  const stand = (target, dist, polar, angle) => { controls.target.copy(target); camera.position.set(target.x + dist * Math.sin(polar) * Math.sin(angle), target.y + dist * Math.cos(polar), target.z + dist * Math.sin(polar) * Math.cos(angle)); };

  const draw = (now) => {
    frame = requestAnimationFrame(draw);
    if (document.hidden || gone || !tree) { last = now; return; }
    const step = Math.min(0.1, (now - last) / 1000 || 0);
    const busy = dirty || growing || flight;
    if (!busy && (plain || now - last < 40)) { if (plain) last = now; return; }   // leaves alone stir at 25 pictures a second
    last = now; dirty = false;
    if (growing) { growing.t = Math.min(1, growing.t + step / growing.time); uniforms.uGrow.value = 1 - (1 - growing.t) ** 1.6; if (growing.t >= 1) growing = null; }
    if (flight) {
      flight.t = Math.min(1, flight.t + step / flight.time); const k = ease(flight.t), { from, to } = flight;
      stand(from.target.clone().lerp(to.target, k), from.dist + (to.dist - from.dist) * k, from.polar + ((to.polar ?? from.polar) - from.polar) * k, from.angle + flight.turn * k);
      if (flight.t >= 1) flight = null; else dirty = true;
    }
    controls.update();
    uniforms.uNear.value = chosen ? camera.position.distanceTo(controls.target) * 0.8 : 0;
    uniforms.uTime.value += step;
    if (busy) people.sort(camera);
    renderer.render(scene, camera);
    onFrame?.();
    // a slow machine: first fewer pixels, then fewer leaves, then nothing stirs
    if (busy && step > 0 && step < 0.1) { frames++; if (step > 0.045) slow++; } else if (busy && step >= 0.1) { frames++; slow++; }
    if (frames >= 40) { if (slow > 28) calm(); frames = slow = 0; }
  };
  let level = 0;
  const calm = () => {
    level++;
    if (level === 1) { ratio = Math.min(ratio, 1); renderer.setPixelRatio(ratio); renderer.setSize(size.w, size.h, false); people?.mesh.material.uniforms.uView.value.set(size.w, size.h); }
    else if (level === 2 && leaves) { leaves.count = Math.floor(leaves.instanceMatrix.count * 0.5); renderer.shadowMap.needsUpdate = true; }
    else if (level === 3) { plain = true; uniforms.uWind.value = 0; }
    dirty = true;
  };

  /* pointing and choosing: a press that did not move is a choice */
  let press = null;
  const where = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const pick = (e) => (people ? people.pick(...where(e), camera, size.w, size.h, e.pointerType === "touch" ? 10 : 2) : null);
  const down = (e) => { press = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null; };
  const move = (e) => { if (press && Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 6) press = null; if (e.pointerType !== "touch" && !e.buttons) { const id = pick(e); canvas.style.cursor = id ? "pointer" : "grab"; onHover?.(id, ...where(e)); } else onHover?.(null); };
  const up = (e) => { if (press) onSelect?.(pick(e)); press = null; };
  const leave = () => onHover?.(null);
  const lost = (e) => { e.preventDefault(); gone = true; onLost?.(); };
  canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up); canvas.addEventListener("pointerleave", leave); canvas.addEventListener("webglcontextlost", lost);
  frame = requestAnimationFrame(draw);

  return {
    /** Show a tree; `keep`: from the same place, without growing again. */
    setTree(next, items, { keep = false } = {}) {
      clear(); tree = next; shown = items; spots = new Map(tree.spots.map((s) => [s.id, s]));
      const f = foliage(tree, small ? 6000 : 17000);
      wood = buildWood(tree, f.twigs, { ...bark, uGrow: uniforms.uGrow, uNear: uniforms.uNear, ribbon: colours.focus });
      leaves = buildLeaves(f.leaves, uniforms);
      if (level >= 2) leaves.count = Math.floor(f.leaves.length * 0.5);
      people = buildMedallions(items, spots, { uGrow: uniforms.uGrow, uNear: uniforms.uNear, colours, least: items.length > 60 ? 11 : items.length > 24 ? 14 : small ? 19 : 24, largest: Math.min(small ? 2048 : 4096, renderer.capabilities.maxTextureSize) });
      parts = [wood.mesh, wood.ribbons, leaves, ...buildGround(tree.ground, tree.spots[0].id, uniforms, small ? 1500 : 5000), people.mesh].filter(Boolean);
      scene.add(...parts);
      const s = tree.size, reach = Math.max(s.side, (s.top - s.bottom) / 2) + 1.5, mid = (s.top + s.bottom) / 2, cam = sun.shadow.camera;
      sun.target.position.set(0, mid, 0); sun.position.copy(sun.target.position).addScaledVector(SUN, reach * 2.2);
      Object.assign(cam, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: reach * 4.4 }); cam.updateProjectionMatrix(); sun.shadow.needsUpdate = true; renderer.shadowMap.needsUpdate = true;
      const w = whole(); controls.minDistance = 2.5; controls.maxDistance = w.dist * 1.8; camera.far = w.dist * 4; camera.updateProjectionMatrix();
      scene.fog.near = w.dist * 0.95; scene.fog.far = w.dist * 2.3;
      people.mesh.material.uniforms.uView.value.set(size.w, size.h);
      people.mesh.material.uniforms.uNames.value.set(...(items.length > 24 ? [16, 19] : [w.dist * 1.25, w.dist * 1.4]));
      if (!keep) { stand(w.target, w.dist, w.polar, 0.5); flight = null; if (!still) { uniforms.uGrow.value = 0; growing = { t: 0, time: 2.6 }; stand(w.target, w.dist * 1.12, w.polar, 0.05); fly({ ...w, angle: 0.5 }, 2.8); } }
      dirty = true;
    },
    /** Portraits for the medallions, Map(id → a square picture); the others show initials. */
    setPictures(map) { for (const p of shown) p.picture = map.get(p.id) ?? null; people?.repaint(); dirty = true; },
    /** Write the medallions again, once the fonts have come. */
    repaint() { people?.repaint(); dirty = true; },
    resize(w, h, dpr = 1) { size = { w, h }; ratio = level ? 1 : Math.min(dpr, small ? 1.75 : 2); renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); people?.mesh.material.uniforms.uView.value.set(w, h); dirty = true; },
    select(id, path) { chosen = id && spots.has(id) ? id : null; wood?.light(new Set((path ?? []).filter((x) => x === id || spots.get(x)?.kind !== "focus" || spots.get(id)?.gen > 0))); people?.show(id, path ? new Set(path) : null); dirty = true; },
    flyTo(id) { const s = spots.get(id); if (!s) return; const p = new Vector3(...s.pos), out = Math.hypot(p.x, p.z) > 0.8 ? Math.atan2(p.x, p.z) : undefined, now = camera.position.distanceTo(controls.target); const dist = Math.min(now, 9.5); if (size.w < 640) p.y -= dist * 0.12;   /* above the chip at the bottom of a phone */ fly({ target: p, dist, polar: s.pos[1] < 0 ? 1.5 : 1.36, angle: out }); },
    whole() { fly(whole()); },
    turn(dx, dy) { const o = camera.position.clone().sub(controls.target), l = o.length(); flight = null; stand(controls.target.clone(), l, Math.min(controls.maxPolarAngle, Math.max(controls.minPolarAngle, Math.acos(o.y / l) + dy)), Math.atan2(o.x, o.z) + dx); dirty = true; },
    zoom(k) { const o = camera.position.clone().sub(controls.target); flight = null; camera.position.copy(controls.target).addScaledVector(o.normalize(), Math.min(controls.maxDistance, Math.max(controls.minDistance, camera.position.distanceTo(controls.target) * k))); dirty = true; },
    pan(x, y) { const d = camera.position.distanceTo(controls.target) * 0.06, v = new Vector3(x, y, 0).multiplyScalar(d).applyQuaternion(camera.quaternion); flight = null; controls.target.add(v); camera.position.add(v); dirty = true; },
    /** Where somebody is in the view, in pixels; `r`: the medallion's radius there. */
    placeOf(id) { const s = spots.get(id); if (!s) return null; const v = new Vector3(...s.pos), d = v.distanceTo(camera.position); v.project(camera); return { x: (v.x * 0.5 + 0.5) * size.w, y: (0.5 - v.y * 0.5) * size.h, r: (0.6 * size.h * camera.projectionMatrix.elements[5] * 0.5) / d, seen: v.z < 1 }; },
    info: () => ({ ...renderer.info.render, ...renderer.info.memory, leaves: leaves?.count ?? 0, level }),
    finish() { growing = null; uniforms.uGrow.value = 1; if (flight) flight.t = 1; dirty = true; },
    dispose() {
      cancelAnimationFrame(frame); gone = true; clear(); bark.map.dispose(); bark.normalMap.dispose(); sun.shadow.map?.dispose(); controls.dispose();
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointerleave", leave); canvas.removeEventListener("webglcontextlost", lost);
      renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
