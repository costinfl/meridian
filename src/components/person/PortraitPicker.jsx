import React, { useEffect, useRef, useState } from "react";
import { C, btnStyle, SOURCE_TYPE_ACCEPT } from "../../theme.js";
import { Modal } from "../Modal.jsx";
import { createSource } from "../../models/project.js";
import { frameIn, isPicture, LEAST_R } from "../../models/portrait.js";
import { readPicture, cutPortrait } from "../../hooks/usePortraits.js";
import { small, mini } from "./styles.js";

const PAGE = 18;

function Thumb({ source, storage, onPick }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true, made = null;
    storage.loadBlob(source.blobKey).then((b) => { if (live && b) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => {});
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [source.blobKey, storage]);
  return (
    <button onClick={() => onPick(source)} aria-label={`Use ${source.title}`} style={{ border: `1px solid ${C.rule}`, borderRadius: 3, background: C.paper, padding: 4, cursor: "pointer", display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
      <span style={{ height: 84, display: "grid", placeItems: "center", overflow: "hidden", background: C.ruleFaint }}>{url && <img src={url} alt="" loading="lazy" style={{ width: "100%", height: 84, objectFit: "cover" }} />}</span>
      <span style={{ ...small, color: C.ink, lineHeight: 1.3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{source.title}</span>
    </button>
  );
}

/** A round frame over the picture: drag it (or the arrow keys), size it with the slider (or + and −). */
export function FrameEditor({ img, frame, onChange, name }) {
  const w = img.naturalWidth, h = img.naturalHeight, least = Math.min(w, h), box = useRef(null), drag = useRef(null);
  const f = frameIn(frame, w, h), put = (next) => onChange(frameIn({ ...f, ...next }, w, h));
  const at = (e) => { const b = box.current.getBoundingClientRect(); return [(e.clientX - b.left) / (b.width || 1), (e.clientY - b.top) / (b.height || 1)]; };
  const down = (e) => {
    e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); e.currentTarget.focus?.();
    const [x, y] = at(e), inside = Math.hypot((x - f.x) * w, (y - f.y) * h) <= f.r * least;
    drag.current = inside ? [x - f.x, y - f.y] : [0, 0];
    if (!inside) put({ x, y });   // a press outside brings the frame there
  };
  const move = (e) => { if (drag.current) { const [x, y] = at(e); put({ x: x - drag.current[0], y: y - drag.current[1] }); } };
  const up = () => { drag.current = null; };
  const key = (e) => {
    const step = e.shiftKey ? 0.05 : 0.01, go = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (go) put({ x: f.x + go[0], y: f.y + go[1] }); else if (e.key === "+" || e.key === "=") put({ r: f.r + step }); else if (e.key === "-") put({ r: f.r - step }); else return;
    e.preventDefault();
  };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "center", background: C.ruleFaint, borderRadius: 3 }}>
        <div ref={box} role="group" tabIndex={0} aria-label={`Frame of ${name}: drag it, or move it with the arrow keys and size it with + and −`} data-testid="portrait-frame"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
          style={{ position: "relative", lineHeight: 0, touchAction: "none", cursor: "move", userSelect: "none" }}>
          <img src={img.src} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "min(52vh, 440px)", display: "block" }} />
          <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
            <path fillRule="evenodd" fill="rgba(25,32,28,.55)" d={`M0 0H${w}V${h}H0Z M${f.x * w - f.r * least} ${f.y * h}a${f.r * least} ${f.r * least} 0 1 0 ${2 * f.r * least} 0a${f.r * least} ${f.r * least} 0 1 0 ${-2 * f.r * least} 0Z`} />
            <circle cx={f.x * w} cy={f.y * h} r={f.r * least} fill="none" stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      </div>
      <label style={{ ...small, display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>Size
        <input type="range" aria-label="Size of the frame" min={LEAST_R} max={0.5} step={0.005} value={f.r} onChange={(e) => put({ r: Number(e.target.value) })} style={{ flex: 1 }} /></label>
    </div>
  );
}

/**
 * Choose a portrait: a picture of Sources, or one from the computer (added to Sources when saved), then frame the face.
 * @param {{ person, name, sources, storage, onSave({ portrait, source? }), onRemove?, onClose() }} props
 */
export default function PortraitPicker({ person, name, sources, storage, onSave, onRemove = null, onClose }) {
  const own = sources.find((s) => s.id === person.portrait?.sourceId);
  const [picked, setPicked] = useState(null);   // { source? | file?, img }
  const [frame, setFrame] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [touched, setTouched] = useState(false);
  const fileRef = useRef(null), live = useRef(true), url = useRef(null);
  useEffect(() => { live.current = true; return () => { live.current = false; if (url.current) URL.revokeObjectURL(url.current); }; }, []);

  const load = async (what, blob, start) => {
    setError(""); setBusy(true);
    try {
      if (!blob) throw new Error("The file of this picture is not stored here.");
      const img = await readPicture(blob);
      if (!live.current) return;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      // the picture shown in the editor keeps its own address for as long as the window is open
      setPicked({ ...what, img: { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, src: url.current, el: img } });
      setFrame(frameIn(start ?? { x: 0.5, y: 0.5, r: 0.5 }, img.naturalWidth, img.naturalHeight)); setTouched(!start);
    } catch (e) { if (live.current) setError(e.message); }
    if (live.current) setBusy(false);
  };
  const pickSource = async (source, start) => load({ source }, await storage.loadBlob(source.blobKey).catch(() => null), start);
  const pickFile = (file) => { if (!file) return; if (!/^image\//.test(file.type)) { setError("Choose a picture (JPEG, PNG or another image)."); return; } load({ file }, file); };
  useEffect(() => { if (isPicture(own)) pickSource(own, person.portrait); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true); setError("");
    try {
      let source = null, sourceId = picked.source?.id;
      if (picked.file) {
        const blobKey = `blob_${Date.now()}_${picked.file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        await storage.saveBlob(blobKey, picked.file);
        source = createSource({ title: `Photo of ${name}`, type: "image", blobKey, fileName: picked.file.name, mimeType: picked.file.type, linkedPersonIds: [person.id] });
        sourceId = source.id;
      }
      onSave({ portrait: { sourceId, ...frame }, source });
    } catch (e) { console.error("Meridian: could not save a portrait", e); if (live.current) { setError(`Not saved: ${e.message}`); setBusy(false); } }
  };
  const mine = (s) => (s.linkedPersonIds ?? []).includes(person.id);
  const pictures = sources.filter(isPicture).sort((a, b) => mine(b) - mine(a));
  let preview = null;
  if (picked && frame) try { preview = cutPortrait(picked.img.el, frame, 160).url; } catch { /* shown without a preview */ }

  return (
    <Modal title={`Portrait of ${name}`} onClose={onClose} width={560} dirty={!!picked && touched} testId="portrait-picker">
      <input ref={fileRef} type="file" aria-label="Picture file" accept={SOURCE_TYPE_ACCEPT.image} style={{ display: "none" }} onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
      {error && <div role="alert" style={{ ...small, color: C.focus, marginBottom: 6 }}>{error}</div>}
      {!picked ? (<>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
          <button style={btnStyle(true)} disabled={busy} onClick={() => fileRef.current?.click()}>Upload a picture…</button>
          <span style={small}>It is kept in Sources, in this browser.{pictures.length ? " Or pick one already there; a group photo works too." : ""}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(118px, 1fr))", gap: 8 }}>
          {pictures.slice(0, shown).map((s) => <Thumb key={s.id} source={s} storage={storage} onPick={(x) => pickSource(x)} />)}
        </div>
        {pictures.length > shown && <button style={{ ...mini, marginTop: 8 }} onClick={() => setShown((n) => n + PAGE)}>Show more pictures ({pictures.length - shown})</button>}
      </>) : (<>
        <div style={{ ...small, marginBottom: 6 }}>Put the round frame over the face. The picture itself is not changed.</div>
        <FrameEditor img={picked.img} frame={frame} name={name} onChange={(f) => { setFrame(f); setTouched(true); }} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 10 }}>
          {preview && <img src={preview} alt="How it will look" style={{ width: 64, height: 64, borderRadius: "50%", border: `2px solid ${C.rel[2]}`, objectFit: "cover" }} />}
          <button style={mini} disabled={busy} onClick={() => { setPicked(null); setTouched(false); }}>Another picture…</button>
          {onRemove && <button style={mini} disabled={busy} title="Their initials are shown again; the picture stays in Sources" onClick={onRemove}>Remove the portrait</button>}
          <span style={{ flex: 1 }} />
          <button style={btnStyle(false)} onClick={onClose}>Cancel</button>
          <button style={btnStyle(true)} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </>)}
    </Modal>
  );
}
