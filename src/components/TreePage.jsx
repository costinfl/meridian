import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle, hexA } from "../theme.js";
import { displayName } from "../models/project.js";
import { formatFactDate } from "../models/factDate.js";
import { kinshipLabel, parentLinks } from "../graph/kinship.js";
import { treeFamily, pathToFocus } from "../tree/family.js";
import { growTree } from "../tree/grow.js";
import PeoplePicker from "./PeoplePicker.jsx";
import Portrait from "./person/Portrait.jsx";
import { usePortraits } from "../hooks/usePortraits.js";

const years = (p) => [p.birth?.year ?? "?", p.death?.year ?? (p.death?.place || p.living === "no" ? "?" : "")].join("–");
const media = (q) => typeof window !== "undefined" && !!window.matchMedia?.(q)?.matches;
const text = { font: "500 12px Archivo, sans-serif", color: C.ink };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The fonts written on the medallions; their style sheet can come after the page, so ask for a while. */
async function loadFonts() {
  if (!document.fonts?.load) return false;
  for (let i = 0; i < 40; i++) { try { if ((await Promise.all(["600 40px Fraunces", "600 20px Archivo", "500 20px 'IBM Plex Mono'"].map((f) => document.fonts.load(f, "Aă1")))).every((x) => x.length)) return true; } catch { return false; } await wait(250); }
  return false;
}
const generation = (gen) => (gen === 0 ? "Same generation" : gen < 0 ? ["Parents", "Grandparents", "Great-grandparents"][-gen - 1] ?? `Ancestors, ${-gen} generations up` : ["Children", "Grandchildren", "Great-grandchildren"][gen - 1] ?? `Descendants, ${gen} generations down`);

/**
 * The family as a 3D tree (feature review, round 2, 2026-12-22): ancestors as roots, descendants as branches, around
 * the timeline's focus person or whoever the tree was grown from. It only reads the project. Without 3D, or when asked,
 * the same people as a list.
 * @param {{ people, focusId, onOpenPerson(id), onFocus(id), onClose(), busy: boolean, sources?, storage?, memory?, loadScene? }} props
 *   memory: { current } keeps the tree while another page is shown; { find: id } in it shows that person;
 *   sources and storage: for the portraits; onFocus: make them the timeline's focus and go there; busy: a dialog is open over the page; loadScene: for tests
 */
export default function TreePage({ people, focusId, onOpenPerson, onFocus, onClose, busy = false, sources = [], storage = null, memory = null, loadScene = () => import("../tree/scene/index.js") }) {
  const byId = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p])), [people]);
  const [roots, setRoots] = useState(() => memory?.current?.roots ?? []);   // whom the tree was grown from, the latest last; empty: the focus
  const [open, setOpen] = useState(() => memory?.current?.open ?? new Set());   // people whose further relatives were asked for
  const [picked, setPicked] = useState(() => memory?.current?.picked ?? null);
  const [offer, setOffer] = useState(null);            // somebody found who is not on this tree
  const [state, setState] = useState("loading");       // "loading" | "3d" | "none"
  const [asList, setAsList] = useState(() => memory?.current?.asList ?? false);
  const [hover, setHover] = useState(null);
  const rootId = [...roots].reverse().find((id) => byId[id]) ?? (byId[focusId] ? focusId : people[0]?.id);
  const root = byId[rootId];
  const family = useMemo(() => treeFamily(people, rootId, { open }), [people, rootId, open]);
  const tree = useMemo(() => growTree(family), [family]);
  const chosen = picked && family.nodes.has(picked) ? picked : null;
  const list = asList || state === "none";
  const wanted = useRef(memory?.current?.find ?? null);
  useEffect(() => { if (memory && !wanted.current) memory.current = { roots, open, picked, asList }; }, [memory, roots, open, picked, asList]);
  const portraits = usePortraits({ people: useMemo(() => [...family.nodes.keys()].map((id) => byId[id]), [family, byId]), sources, storage });

  const box = useRef(null), scene = useRef(null), chip = useRef(null), drawn = useRef(null), now = useRef({});
  now.current = { chosen, tree, family, byId, rootId };

  /** The chip stays beside the person while the tree turns; on a narrow screen it sits at the bottom. */
  const placeChip = () => {
    const el = chip.current, b = box.current, at = now.current.chosen && scene.current?.placeOf(now.current.chosen);
    if (!el || !b || !at) return;
    if (b.clientWidth < 640) { el.style.transform = ""; return; }
    const w = el.offsetWidth, h = el.offsetHeight, right = at.x + at.r * 1.7 + 24, x = right + w < b.clientWidth - 8 ? right : at.x - at.r * 1.7 - 24 - w;
    el.style.transform = `translate(${Math.round(Math.max(8, Math.min(b.clientWidth - w - 8, x)))}px, ${Math.round(Math.max(8, Math.min(b.clientHeight - h - 44, at.y - h * 0.4)))}px)`;
  };

  useEffect(() => {
    let gone = false, made = null, watch = null, el = null;
    (async () => {
      try {
        const { createTreeScene } = await loadScene();
        await Promise.race([loadFonts(), wait(1200)]);
        if (gone || !box.current) return;
        el = document.createElement("canvas");
        Object.assign(el.style, { position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none", outline: "none", cursor: "grab" });
        el.setAttribute("aria-hidden", "true");
        box.current.prepend(el);
        made = createTreeScene(el, {
          colours: C,
          still: media("(prefers-reduced-motion: reduce)"), small: media("(pointer: coarse)") && Math.min(window.innerWidth, window.innerHeight) < 820,
          onSelect: (id) => { setPicked(id); setOffer(null); }, onFrame: placeChip, onLost: () => setState("none"),
          onHover: (id, x, y) => setHover((h) => (id ? { id, x, y } : h && null)),
        });
        const fit = () => { const b = box.current; if (b?.clientWidth) made.resize(b.clientWidth, b.clientHeight, window.devicePixelRatio || 1); };
        fit();
        if (typeof ResizeObserver !== "undefined") { watch = new ResizeObserver(fit); watch.observe(box.current); }
        scene.current = made;
        setState("3d");
        loadFonts().then((late) => { if (late && !gone) made.repaint(); });
      } catch (e) { if (!gone) { console.warn("3D is not available here:", e?.message); el?.remove(); setState("none"); } }
    })();
    return () => { gone = true; watch?.disconnect(); made?.dispose(); el?.remove(); scene.current = null; drawn.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // a new tree grows; a change to the same one (a name changed on their page) shows at once
  useEffect(() => {
    if (state !== "3d") return;
    const items = [...family.nodes.values()].map((n) => ({ id: n.id, name: displayName(byId[n.id]) || "Unnamed", years: years(byId[n.id]), line: n.line, focus: n.id === rootId, more: family.more.get(n.id) ?? 0 }));
    const shape = JSON.stringify([items, [...family.nodes.values()], family.extra]);
    if (drawn.current?.shape === shape) return;
    scene.current?.setTree(tree, items, { keep: drawn.current?.rootId === rootId });
    drawn.current = { shape, rootId };
    if (now.current.chosen) scene.current?.select(now.current.chosen, pathToFocus(family, now.current.chosen));
    painted.current = null;
  }, [state, tree, family, byId, rootId]);
  const painted = useRef(null);
  useEffect(() => {
    if (state !== "3d" || painted.current === portraits || (!painted.current && !portraits.size)) return;
    painted.current = portraits; scene.current?.setPictures?.(new Map([...portraits].map(([id, p]) => [id, p.canvas])));
  }, [state, portraits, tree, family, byId, rootId]);
  useEffect(() => {
    if (state !== "3d") return;
    scene.current?.select(chosen, chosen ? pathToFocus(now.current.family, chosen) : null);
    if (chosen && !list) scene.current?.flyTo(chosen);
    placeChip();
  }, [state, chosen, rootId, list]);

  const growFrom = (id) => { setRoots((r) => (id === focusId ? [] : [...r.filter((x) => x !== id), id])); setOpen(new Set()); setPicked(null); setOffer(null); };
  const back = () => { setRoots((r) => r.slice(0, -1)); setOpen(new Set()); setPicked(null); setOffer(null); };
  const before = roots.length ? byId[roots[roots.length - 2]] ?? byId[focusId] : null;
  const find = (p) => { if (family.nodes.has(p.id)) { setPicked(p.id); setOffer(null); } else { setPicked(null); setOffer(p.id); } };

  useEffect(() => { const id = wanted.current; wanted.current = null; if (id && byId[id]) { if (family.nodes.has(id)) setPicked(id); else growFrom(id); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (busy || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName ?? "")) return;
      if (e.key === "Escape") { setPicked(null); setOffer(null); return; }
      const s = scene.current; if (!s || list) return;
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (arrow) { if (e.shiftKey) s.pan(...arrow); else s.turn(arrow[0] * 0.14, -arrow[1] * 0.1); }
      else if (e.key === "+" || e.key === "=") s.zoom(0.86); else if (e.key === "-" || e.key === "_") s.zoom(1.16); else if (e.key === "Home") { setPicked(null); s.whole(); } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, list]);

  if (!root) return <div style={{ ...text, flex: 1, padding: 24 }}>Nobody is in this project yet: add somebody on the timeline and their tree grows here. <button style={btnStyle(false)} onClick={onClose}>Back to the timeline</button></div>;

  const relation = (p) => (p.id === rootId ? "" : kinshipLabel(byId, root, p) || "");
  const summary = (id) => {
    const p = byId[id], kids = people.filter((c) => parentLinks(c).some((x) => x.id === id)).length, facts = (p.events?.length ?? 0) + (p.periods?.length ?? 0), rel = relation(p), more = family.more.get(id) ?? 0;
    const said = (word, f) => { const d = f ? formatFactDate(f, { both: false }) : ""; return d || f?.place ? <div key={word}>{word} {[d, f.place].filter(Boolean).join(", ")}</div> : null; };
    return (<>
      {portraits.has(id) && <div style={{ float: "left", margin: "0 10px 4px 0" }}><Portrait name={displayName(p)} picture={portraits.get(id)} size={62} /></div>}
      <div style={{ font: "700 16px Fraunces, Georgia, serif", paddingRight: 22 }}>{displayName(p) || "Unnamed"}</div>
      <div style={{ font: "italic 500 12.5px Fraunces, Georgia, serif", color: C.inkSoft, marginBottom: 6 }}>{id === rootId ? "The tree grows from them" : rel ? `${rel} of ${displayName(root)}` : `related to ${displayName(root)}`}</div>
      {said("Born", p.birth)}{said("Died", p.death)}
      <div style={{ color: C.inkSoft, marginTop: 4 }}>{kids ? count(kids, "child", "children") : "no children entered"} · {facts ? `${count(facts, "fact", "facts")} on the timeline` : "nothing on the timeline yet"}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10, clear: "both" }}>
        <button style={btnStyle(true)} onClick={() => onOpenPerson(id)}>Open their page</button>
        {id !== rootId && <button style={btnStyle(false)} onClick={() => growFrom(id)}>Grow the tree from here</button>}
        {more > 0 && <button style={btnStyle(false)} onClick={() => setOpen((o) => new Set([...o, id]))}>Show {count(more, "more relative", "more relatives")}</button>}
        <button style={btnStyle(false)} onClick={() => onFocus(id)}>{id === focusId ? "Go to the timeline" : "Focus on the timeline"}</button>
      </div>
    </>);
  };
  const narrow = { position: "absolute", left: 0, top: 0, width: 292, maxWidth: "calc(100% - 16px)", boxSizing: "border-box", background: hexA(C.paperHi, 0.97), border: `1px solid ${C.ink}`, borderRadius: 5, boxShadow: "0 8px 26px rgba(35,49,43,.24)", padding: "12px 14px", lineHeight: 1.45, zIndex: 3, ...text };
  const close = <button aria-label="Close" onClick={() => { setPicked(null); setOffer(null); }} style={{ position: "absolute", right: 6, top: 6, border: "none", background: "none", font: "500 16px Archivo, sans-serif", color: C.ink, cursor: "pointer", padding: "2px 8px" }}>×</button>;
  const groups = list ? [...new Set([...family.nodes.values()].map((n) => n.gen))].sort((a, b) => a - b) : [];
  const hidden = [...family.more.values()].reduce((s, n) => s + n, 0);

  return (
    <div data-testid="tree-page" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <style>{`@media (max-width: 639px) { .tree-chip { top: auto !important; bottom: 8px; left: 8px !important; width: calc(100% - 16px) !important; } .tree-help { display: none; } }`}</style>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "8px 14px", borderBottom: `1px solid ${C.rule}` }}>
        <h2 style={{ font: "700 16px Fraunces, Georgia, serif", margin: 0 }}>Tree of {displayName(root) || "Unnamed"}</h2>
        <span style={{ ...text, color: C.inkSoft }}>{count(family.nodes.size, "person", "people")}{hidden > 0 ? `, ${hidden} more not shown` : ""}</span>
        {before && before.id !== rootId && <button style={btnStyle(false)} onClick={back}>Back to {displayName(before)}</button>}
        <span style={{ flex: 1 }} />
        <PeoplePicker label="Find on the tree" people={people} onPick={find} floating placeholder="Find: name or year" maxHeight={320} note={(p) => (family.nodes.has(p.id) ? relation(p) : "not on this tree")} />
        {state === "3d" && !asList && <button style={btnStyle(false)} onClick={() => { setPicked(null); scene.current?.whole(); }}>Whole tree</button>}
        {state === "3d" && <button style={btnStyle(asList)} aria-pressed={asList} onClick={() => setAsList((v) => !v)}>As a list</button>}
        <button style={btnStyle(false)} onClick={onClose}>Back to the timeline</button>
      </div>
      {state === "none" && <div role="status" style={{ ...text, padding: "10px 14px", background: C.paperHi, borderBottom: `1px solid ${C.rule}` }}>This browser cannot draw in 3D here (an older browser, or graphics acceleration is switched off), so the tree is shown as a list.</div>}
      <div ref={box} style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden", background: "radial-gradient(circle at 50% 42%, #f7f5ea, #e2e2d3 82%)" }}>
        {state === "loading" && <div role="status" style={{ ...text, position: "absolute", inset: 0, display: "grid", placeItems: "center", color: C.inkSoft }}>The tree is growing…</div>}
        {list && (
          <div style={{ position: "absolute", inset: 0, overflowY: "auto", background: C.paper, padding: "6px 14px 40px", zIndex: 2 }}>
            {groups.map((g) => (
              <section key={g} aria-label={generation(g)}>
                <h3 style={{ font: "700 13px Archivo, sans-serif", margin: "14px 0 4px" }}>{generation(g)}</h3>
                {[...family.nodes.values()].filter((n) => n.gen === g).map((n) => (
                  <div key={n.id} style={{ borderBottom: `1px solid ${C.ruleFaint}`, padding: "2px 0" }}>
                    <button aria-expanded={chosen === n.id} onClick={() => setPicked(chosen === n.id ? null : n.id)} style={{ border: "none", background: "none", padding: "4px 0", cursor: "pointer", ...text, fontWeight: 600 }}>
                      {displayName(byId[n.id]) || "Unnamed"} <span style={{ font: "400 11px 'IBM Plex Mono', monospace", color: C.inkSoft }}>{years(byId[n.id])}</span> <em style={{ font: "italic 500 12px Fraunces, Georgia, serif", color: C.inkSoft }}>{relation(byId[n.id])}</em>
                    </button>
                    {chosen === n.id && <div role="group" aria-label={`About ${displayName(byId[n.id])}`} style={{ ...text, padding: "4px 0 10px 14px" }}>{summary(n.id)}</div>}
                  </div>))}
              </section>))}
          </div>)}
        {!list && chosen && <div ref={chip} className="tree-chip" role="dialog" aria-label={`About ${displayName(byId[chosen])}`} style={narrow}>{close}{summary(chosen)}</div>}
        {offer && byId[offer] && (
          <div role="dialog" aria-label={`${displayName(byId[offer])} is not on this tree`} className="tree-chip" style={{ ...narrow, left: 14, top: 14 }}>{close}
            <div style={{ font: "700 16px Fraunces, Georgia, serif", paddingRight: 22 }}>{displayName(byId[offer])}</div>
            <div style={{ margin: "4px 0 10px" }}>Not on the tree of {displayName(root)}.</div>
            <button style={btnStyle(true)} onClick={() => growFrom(offer)}>Grow the tree from here</button>
          </div>)}
        {!list && hover && hover.id !== chosen && byId[hover.id] && (
          <div aria-hidden="true" style={{ position: "absolute", left: hover.x + 14, top: hover.y + 14, pointerEvents: "none", background: C.ink, color: C.paperHi, borderRadius: 3, padding: "3px 7px", font: "500 11.5px Archivo, sans-serif", whiteSpace: "nowrap", zIndex: 2 }}>{displayName(byId[hover.id])} {years(byId[hover.id])}</div>)}
        {state === "3d" && !list && <div className="tree-help" style={{ position: "absolute", left: 10, bottom: 8, font: "500 11px Archivo, sans-serif", color: C.inkSoft, background: hexA(C.paperHi, 0.85), borderRadius: 3, padding: "3px 7px", pointerEvents: "none" }}>drag to turn · scroll to zoom · right-drag to move · click somebody · arrows, + and − work too</div>}
      </div>
    </div>
  );
}
