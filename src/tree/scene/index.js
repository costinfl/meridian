/*
 * The 3D family tree on a canvas: light, camera, moving around, and drawing only when something changes. Loaded only
 * with the Tree page. Nothing here knows the project: it gets the grown tree and what to write on the medallions.
 */
import { WebGLRenderer, Scene, PerspectiveCamera, DirectionalLight, HemisphereLight, Fog, Color, Vector2, Vector3, PCFShadowMap, NeutralToneMapping } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { barkTextures } from "./textures.js";
import { buildWood } from "./wood.js";
import { buildLeaves, buildGround } from "./nature.js";
import { buildMedallions } from "./medallions.js";
import { foliage } from "../foliage.js";
import { land } from "../clearing.js";
import { buildForestScene } from "./far.js";

const SUN = new Vector3(0.62, 0.95, 0.5).normalize(), ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ onSelect(id|null), onHover(id|null), onFrame(), onLost(), colours: object, still: boolean, small: boolean }} opts
 *   onTree(id): another tree of the forest was chosen; onArrive(id): somebody moved over to it; onHover's last word: the tree under the pointer
 *   colours: the app's (theme.js C);   still: nothing moves by itself; small: a phone, so fewer leaves and simpler shadows
 */
export function createTreeScene(canvas, { onSelect, onHover, onFrame, onLost, onTree, onArrive, colours, still = false, small = false } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = NeutralToneMapping; renderer.toneMappingExposure = 1.08;
  const scene = new Scene(), camera = new PerspectiveCamera(32, 1, 0.3, 400);
  scene.fog = new Fog(new Color("#e9e6d8"), 30, 90);
  const sun = new DirectionalLight("#ffe9c4", 3.3), sky = new HemisphereLight("#eef3ec", "#b49c7c", 1.7), rim = new DirectionalLight("#cfdcf0", 0.7);
  rim.position.set(-0.8, 0.25, -0.7); sun.castShadow = true; sun.shadow.mapSize.setScalar(small ? 1024 : 2048); sun.shadow.bias = -0.002; sun.shadow.normalBias = 0.05; sun.shadow.radius = 3;
  scene.add(sun, sun.target, sky, rim);
  const uniforms = { uGrow: { value: still ? 1 : 0 }, uTime: { value: 0 }, uSun: { value: SUN }, uWind: { value: still ? 0 : 1 }, uNear: { value: 0 }, uHere: { value: new Vector2(-1, -1) }, uClear: { value: 0 } };   // uNear: nothing stands closer than this before the person chosen
  const bark = barkTextures(small ? 256 : 512);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !still; controls.dampingFactor = 0.08; controls.minPolarAngle = 0.12; controls.maxPolarAngle = Math.PI - 0.45; controls.rotateSpeed = 0.75; controls.zoomSpeed = 0.9;

  let parts = [], shown = [], tree = null, people = null, wood = null, leaves = null, spots = new Map(), size = { w: 1, h: 1 }, ratio = 1, gone = false, chosen = null;
  let growing = null, flight = null, dirty = true, frame = 0, last = 0, slow = 0, frames = 0, plain = still;

  // the forest: `woods` is everything but the tree somebody is at, which stays at the origin (`here`: its place in the forest)
  let woods = null, forest = null, here = null, leaving = [], arcsFor = null;
  const free = (list) => { for (const p of list) { scene.remove(p); p.geometry.dispose(); p.material.uniforms?.uMap?.value?.dispose(); p.material.dispose(); p.dispose?.(); } };
  const left = () => { if (leaving.length) { free(leaving); leaving = []; uniforms.uHere.value.y = -1; dirty = true; } };
  const clear = () => { for (const p of parts) { scene.remove(p); p.geometry.dispose(); p.material.dispose(); p.dispose?.(); } people?.texture?.dispose(); parts = []; people = null; };
  const touch = () => { dirty = true; };
  controls.addEventListener("change", touch);
  controls.addEventListener("start", () => { flight = null; left(); });

  /** Where to stand to see the whole tree. */
  const whole = () => {
    const s = tree.size, tan = Math.tan((camera.fov * Math.PI) / 360), h = (s.top - s.bottom) / 2, aspect = size.w / size.h;
    return { target: new Vector3(0, (s.top + s.bottom) / 2 - h * 0.05, 0), dist: Math.max(h / tan, s.side / (tan * aspect)) * 1.07 + s.side * 0.4, polar: 1.44 };
  };
  /** The side to look from where the fewest trees stand in between, near `angle`. */
  const clearSide = (target, dist, angle) => {
    let best = angle, least = Infinity;
    for (let i = 0; i < 24; i++) {
      const a = angle + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12), dx = Math.sin(a), dz = Math.cos(a);
      const cost = Math.ceil(i / 2) * 0.12 + forest.trees.reduce((s, t) => { if (t.id === here.id) return s; const x = t.pos[0] - here[0] - target.x, z = t.pos[2] - here[2] - target.z, along = x * dx + z * dz, off = Math.abs(x * dz - z * dx), r = t.tree.size.side; return along > 0 && along < dist + r && off < r + dist * 0.12 ? s + 1 - (off / (r + dist * 0.12)) * 0.6 : s; }, 0);
      if (cost < least - 1e-6) { least = cost; best = a; }
    }
    return best;
  };
  /** As near as the foot and the crown of every tree still fit, seen from `angle`; it turns around a point near the ground. */
  const wholeForest = (angle = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z)) => {
    const polar = 1.12, tan = Math.tan((camera.fov * Math.PI) / 360) * 0.88, wide = tan * (size.w / size.h), s = Math.sin(polar), c = Math.cos(polar), sin = Math.sin(angle), cos = Math.cos(angle);
    const away = new Vector3(s * sin, c, s * cos), right = new Vector3(cos, 0, -sin), up = new Vector3(-c * sin, s, -c * cos), p = new Vector3();
    let l = -Infinity, r = -Infinity, over = -Infinity, under = -Infinity;
    for (const t of forest.trees) for (const y of [0, t.tree.size.top]) {
      p.set(t.pos[0] - here[0], t.pos[1] - here[1] + y, t.pos[2] - here[2]);
      const d = p.dot(away), x = p.dot(right), h = p.dot(up), side = t.tree.size.side;
      r = Math.max(r, x + side + wide * d); l = Math.max(l, side - x + wide * d); over = Math.max(over, h + tan * d); under = Math.max(under, tan * d - h);
    }
    const dist = Math.max((r + l) / 2 / wide, (over + under) / 2 / tan), target = right.multiplyScalar((r - l) / 2).addScaledVector(up, (over - under) / 2), k = (4 - target.y) / c;
    return { target: target.addScaledVector(away, k), dist: Math.max(20, dist - k), polar, angle };
  };
  const fly = (to, time = 1.1) => {
    const o = camera.position.clone().sub(controls.target), from = { target: controls.target.clone(), dist: o.length(), polar: Math.acos(o.y / o.length()), angle: Math.atan2(o.x, o.z) };
    let turn = (to.angle ?? from.angle) - from.angle; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    flight = { from, to, turn, t: still ? 1 : 0, time, hop: to.hop ?? 0 }; dirty = true;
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
      flight.t = Math.min(1, flight.t + step / flight.time); const k = ease(flight.t), { from, to } = flight, arch = Math.sin(Math.PI * k);
      if (flight.t >= 0.55 && flight.hop) left();
      stand(from.target.clone().lerp(to.target, k), from.dist + (to.dist - from.dist) * k + arch * flight.hop, from.polar + ((to.polar ?? from.polar) - from.polar) * k - arch * (flight.hop ? 0.25 : 0), from.angle + flight.turn * k);
      if (flight.t >= 1) { flight = null; left(); } else dirty = true;
    }
    controls.update();
    if (forest) {
      const low = 0.4 - controls.target.y; if (low > 0) { controls.target.y += low; camera.position.y += low; }
      const d = camera.position.distanceTo(controls.target), full = whole().dist * 1.35;
      uniforms.uClear.value = flight?.hop || d > full ? 0 : Math.max(0, d - tree.size.side * 1.2, chosen ? d * 0.8 : 0);
      people.mesh.material.uniforms.uLeast.value = d > full ? Math.max(3, people.least * (full / d) ** 2) : people.least;
      scene.fog.near = d + 28; scene.fog.far = d + 28 + Math.max(110, forest.reach * 2.2);
    }
    uniforms.uNear.value = chosen && !flight?.hop ? camera.position.distanceTo(controls.target) * 0.8 : 0;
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
    else if (level === 2 && leaves) { leaves.count = Math.floor(leaves.instanceMatrix.count * 0.5); woods?.trim(); renderer.shadowMap.needsUpdate = true; }
    else if (level === 3) { plain = true; uniforms.uWind.value = 0; }
    dirty = true;
  };

  /* pointing and choosing: a press that did not move is a choice */
  let press = null;
  const where = (e) => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const pick = (e) => (people ? people.pick(...where(e), camera, size.w, size.h, e.pointerType === "touch" ? 10 : 2) : null);
  /** The far tree under a point of the view, unless the tree somebody is at stands before it. */
  const pickTree = (e) => {
    if (!forest) return null;
    const [x, y] = where(e), v = new Vector3(), k = size.h * camera.projectionMatrix.elements[5] * 0.5;
    let best = null, near = Infinity;
    for (const t of forest.trees) {
      const s = t.id === here.id ? tree.size : t.tree.size; v.set(t.pos[0] - here[0], t.pos[1] - here[1] + s.top / 2, t.pos[2] - here[2]).applyMatrix4(camera.matrixWorldInverse);
      const d = -v.z; if (d < 1 || d >= near) continue;
      v.applyMatrix4(camera.projectionMatrix);
      if ((((v.x * 0.5 + 0.5) * size.w - x) / Math.max(12, (s.side * 0.85 * k) / d)) ** 2 + (((0.5 - v.y * 0.5) * size.h - y) / Math.max(12, (s.top * 0.52 * k) / d)) ** 2 < 1) { near = d; best = t.id; }
    }
    return best === here.id ? null : best;
  };
  /** Moved over to another tree by hand: that one becomes the tree somebody is at. */
  const arrived = () => {
    if (!forest || flight) return;
    const x = controls.target.x + here[0], z = controls.target.z + here[2], d = camera.position.distanceTo(controls.target);
    const t = forest.trees.find((o) => Math.hypot(o.pos[0] - x, o.pos[2] - z) < o.tree.size.side + 1);
    if (t && t.id !== here.id && d < t.tree.size.side * 5 + 12) onArrive?.(t.id);
  };
  controls.addEventListener("end", arrived);
  const down = (e) => { press = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null; };
  const move = (e) => { if (press && Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 6) press = null; if (e.pointerType !== "touch" && !e.buttons) { const id = pick(e), t = id ? null : pickTree(e); canvas.style.cursor = id || t ? "pointer" : "grab"; onHover?.(id, ...where(e), t); } else onHover?.(null); };
  const up = (e) => { if (press) { const id = pick(e), t = id ? null : pickTree(e); if (t) onTree?.(t); else onSelect?.(id); } press = null; };
  const leave = () => onHover?.(null);
  const lost = (e) => { e.preventDefault(); gone = true; onLost?.(); };
  canvas.addEventListener("pointerdown", down); canvas.addEventListener("pointermove", move); canvas.addEventListener("pointerup", up); canvas.addEventListener("pointerleave", leave); canvas.addEventListener("webglcontextlost", lost);
  frame = requestAnimationFrame(draw);

  return {
    /** The forest to stand in, from plantForest, or null for a single tree. Then setTree, with `at`. */
    setForest(next) {
      left(); if (woods) { scene.remove(woods.group); woods.dispose(); } woods = null; forest = next; here = null; arcsFor = null; uniforms.uHere.value.set(-1, -1);
      if (forest) { woods = buildForestScene(forest, uniforms, { haze: "#e9e6d8", tufts: small ? 3000 : 9000 }); if (level >= 2) woods.trim(); scene.add(woods.group); }
      controls.maxPolarAngle = forest ? 1.5 : Math.PI - 0.45;
      if (!forest) scene.fog.color.set("#e9e6d8");
    },
    /** Show a tree; `keep`: from the same place, without growing again. In a forest `at` is its id: the world moves so that it is at the origin. */
    setTree(next, items, { keep = false, at = null } = {}) {
      const place = forest?.trees.find((t) => t.id === at), moved = place && here && here.id !== at;
      if (moved) {   // the tree left behind stays as it is until the view is well away
        left(); leaving = parts; parts = []; people = null;
        const by = new Vector3(here[0] - place.pos[0], here[1] - place.pos[1], here[2] - place.pos[2]);
        for (const p of leaving) p.position.add(by);
        controls.target.add(by); camera.position.add(by); uniforms.uHere.value.y = woods.indexOf(here.id);
        if (still) left();
      }
      const first = place && !here;
      if (place) { here = Object.assign([...place.pos], { id: at }); woods.group.position.set(-here[0], -here[1], -here[2]); uniforms.uHere.value.x = woods.indexOf(at); }
      clear(); tree = next; shown = items; spots = new Map(tree.spots.map((s) => [s.id, s]));
      const f = foliage(tree, small ? 6000 : 17000);
      wood = buildWood(tree, f.twigs, { ...bark, uGrow: uniforms.uGrow, uNear: uniforms.uNear, ribbon: colours.focus });
      leaves = buildLeaves(f.leaves, uniforms);
      if (level >= 2) leaves.count = Math.floor(f.leaves.length * 0.5);
      people = buildMedallions(items, spots, { uGrow: uniforms.uGrow, uNear: uniforms.uNear, colours, least: items.length > 60 ? 11 : items.length > 24 ? 14 : small ? 19 : 24, largest: Math.min(small ? 2048 : 4096, renderer.capabilities.maxTextureSize) });
      parts = [wood.mesh, wood.ribbons, leaves, ...buildGround(tree.ground, tree.spots[0].id, uniforms, small ? 1500 : 5000, place ? (x, z) => land(x + here[0], z + here[2]) - here[1] : null), people.mesh].filter(Boolean);
      scene.add(...parts);
      const s = tree.size, reach = Math.max(s.side, (s.top - s.bottom) / 2) + 1.5, mid = (s.top + s.bottom) / 2, cam = sun.shadow.camera;
      sun.target.position.set(0, mid, 0); sun.position.copy(sun.target.position).addScaledVector(SUN, reach * 2.2);
      Object.assign(cam, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: reach * 4.4 }); cam.updateProjectionMatrix(); sun.shadow.needsUpdate = true; renderer.shadowMap.needsUpdate = true;
      const w = whole(); controls.minDistance = 2.5; controls.maxDistance = w.dist * 1.8; camera.far = w.dist * 4; camera.updateProjectionMatrix();
      scene.fog.near = w.dist * 0.95; scene.fog.far = w.dist * 2.3;
      const f0 = place ? wholeForest(0.1) : null; if (place) { controls.maxDistance = f0.dist * 1.25; camera.far = f0.dist * 2 + forest.reach * 3 + 100; camera.updateProjectionMatrix(); }
      people.mesh.material.uniforms.uView.value.set(size.w, size.h);
      people.mesh.material.uniforms.uNames.value.set(...(items.length > 24 ? [16, 19] : [w.dist * 1.25, w.dist * 1.4]));
      if (place) {
        if (first && !keep) { stand(f0.target, f0.dist, f0.polar, 0.1); uniforms.uGrow.value = still ? 1 : 0; if (!still) growing = { t: 0, time: 2.2 }; fly({ ...w, polar: 1.36, angle: clearSide(w.target, w.dist, 0.5) }, 3.4); } else if (!growing) uniforms.uGrow.value = 1;
      } else if (!keep) { stand(w.target, w.dist, w.polar, 0.5); flight = null; if (!still) { uniforms.uGrow.value = 0; growing = { t: 0, time: 2.6 }; stand(w.target, w.dist * 1.12, w.polar, 0.05); fly({ ...w, angle: 0.5 }, 2.8); } }
      dirty = true;
    },
    /** Portraits for the medallions, Map(id → a square picture); the others show initials. */
    setPictures(map) { for (const p of shown) p.picture = map.get(p.id) ?? null; people?.repaint(); dirty = true; },
    /** Write the medallions again, once the fonts have come. */
    repaint() { people?.repaint(); dirty = true; },
    resize(w, h, dpr = 1) { size = { w, h }; ratio = level ? 1 : Math.min(dpr, small ? 1.75 : 2); renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); people?.mesh.material.uniforms.uView.value.set(w, h); dirty = true; },
    select(id, path) { chosen = id && spots.has(id) ? id : null; wood?.light(new Set((path ?? []).filter((x) => x === id || spots.get(x)?.kind !== "focus" || spots.get(id)?.gen > 0))); people?.show(id, path ? new Set(path) : null); dirty = true; },
    /** From wherever the view is, up and over to somebody on the tree somebody is now at, or to all of it. */
    jump(id = null) {
      const w = whole(), s = id && spots.get(id), to = s ? { target: new Vector3(...s.pos), dist: 11, polar: 1.38, angle: Math.hypot(s.pos[0], s.pos[2]) > 0.8 ? Math.atan2(s.pos[0], s.pos[2]) : undefined } : { ...w, polar: 1.36 };
      to.angle = clearSide(to.target, to.dist, to.angle ?? Math.atan2(camera.position.x, camera.position.z));
      if (s && size.w < 640) to.target.y -= to.dist * 0.12;
      const span = controls.target.distanceTo(to.target); fly({ ...to, hop: Math.min(120, 6 + span * 0.55) }, Math.min(3.6, 1.7 + span * 0.018));
    },
    wholeForest() { fly(wholeForest(), 1.8); },
    /** Light arcs from somebody here to where else they stand: [{ tree, id }]. */
    arcs(id, places) {
      const key = id ? JSON.stringify([here?.id, id, places]) : null; if (!woods || key === arcsFor) return; arcsFor = key;
      const s = id && spots.get(id), up = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
      woods.setArcs(s ? places.map((p) => { const t = forest.trees.find((o) => o.id === p.tree), o = t?.tree.spots.find((x) => x.id === p.id); return t && [up(s.pos, here), up(o?.pos ?? [0, t.tree.trunk.h, 0], t.pos)]; }).filter(Boolean) : []); dirty = true;
    },
    /** Where the foot of each tree is in the view, for its sign: [{ id, x, y, d, wide }], the nearest first. */
    feet() {
      if (!forest) return []; const v = new Vector3(), k = size.h * camera.projectionMatrix.elements[5] * 0.5;
      return forest.trees.map((t) => { v.set(t.pos[0] - here[0], t.pos[1] - here[1], t.pos[2] - here[2]); const d = v.distanceTo(camera.position); v.project(camera); return { id: t.id, x: (v.x * 0.5 + 0.5) * size.w, y: (0.5 - v.y * 0.5) * size.h, d, wide: (t.tree.size.side * k) / d, seen: v.z < 1 }; }).filter((f) => f.seen && f.x > 0 && f.x < size.w && f.y > 0 && f.y < size.h).sort((a, b) => a.d - b.d);
    },
    flyTo(id) { const s = spots.get(id); if (!s) return; const p = new Vector3(...s.pos), out = Math.hypot(p.x, p.z) > 0.8 ? Math.atan2(p.x, p.z) : undefined, now = camera.position.distanceTo(controls.target); const dist = Math.min(now, 9.5); if (size.w < 640) p.y -= dist * 0.12;   /* above the chip at the bottom of a phone */ fly({ target: p, dist, polar: s.pos[1] < 0 ? 1.5 : 1.36, angle: out }); },
    whole() { const w = whole(); fly(forest ? { ...w, polar: 1.36, angle: clearSide(w.target, w.dist, Math.atan2(camera.position.x, camera.position.z)) } : w); },
    turn(dx, dy) { const o = camera.position.clone().sub(controls.target), l = o.length(); flight = null; stand(controls.target.clone(), l, Math.min(controls.maxPolarAngle, Math.max(controls.minPolarAngle, Math.acos(o.y / l) + dy)), Math.atan2(o.x, o.z) + dx); dirty = true; },
    zoom(k) { const o = camera.position.clone().sub(controls.target); flight = null; camera.position.copy(controls.target).addScaledVector(o.normalize(), Math.min(controls.maxDistance, Math.max(controls.minDistance, camera.position.distanceTo(controls.target) * k))); dirty = true; },
    pan(x, y) { const d = camera.position.distanceTo(controls.target) * 0.06, v = new Vector3(x, y, 0).multiplyScalar(d).applyQuaternion(camera.quaternion); flight = null; controls.target.add(v); camera.position.add(v); dirty = true; arrived(); },
    /** Where somebody is in the view, in pixels; `r`: the medallion's radius there. */
    placeOf(id) { const s = spots.get(id); if (!s) return null; const v = new Vector3(...s.pos), d = v.distanceTo(camera.position); v.project(camera); return { x: (v.x * 0.5 + 0.5) * size.w, y: (0.5 - v.y * 0.5) * size.h, r: (0.6 * size.h * camera.projectionMatrix.elements[5] * 0.5) / d, seen: v.z < 1 }; },
    info: () => ({ ...renderer.info.render, ...renderer.info.memory, leaves: leaves?.count ?? 0, level }),
    finish() { growing = null; uniforms.uGrow.value = 1; if (flight) flight.t = 1; dirty = true; },
    dispose() {
      cancelAnimationFrame(frame); gone = true; clear(); left(); woods?.dispose(); bark.map.dispose(); bark.normalMap.dispose(); sun.shadow.map?.dispose(); controls.dispose();
      canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move); canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointerleave", leave); canvas.removeEventListener("webglcontextlost", lost);
      renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
