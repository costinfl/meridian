import React, { useEffect, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { displayName } from "../../models/project.js";
import { SOURCE_KINDS } from "../../evidence/index.js";
import { Modal } from "../Modal.jsx";
import PeoplePicker from "../PeoplePicker.jsx";
import { input, small } from "../person/styles.js";
import { KIND_WORDS } from "./words.js";

const EMPTY = { title: "", kind: "", date: "", repository: "", callNumber: { fond: "", inventory: "", file: "" }, citation: "", url: "" };
const CSS = `
.source-form { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 9px 12px; }
.source-form .wide { grid-column: 1 / -1; } .source-form h3 { grid-column: 1 / -1; font: 600 14px Fraunces, Georgia, serif; margin: 8px 0 0; }
@media (max-width: 559px) { .source-form { grid-template-columns: minmax(0, 1fr); } }
`;
const typeOfFile = (f) => (/^(image|audio|video)\//.exec(f.type)?.[1] ?? "document");

/**
 * One form for a source (2026-12-26): the work, and what is kept with this project. A row that is only a work of the
 * library has only the first part.
 * @param {{ row: object|null, people, sharedWith?: () => Promise<string[]>, archives?: string[], onSave: async ({ words, own, file }) => void, onClose }} props
 */
export default function SourceForm({ row = null, people, sharedWith = null, archives = [], onSave, onClose }) {
  const source = row?.source ?? null, workOnly = !!row && !source;
  const [w, setW] = useState(() => ({ ...EMPTY, ...row?.words }));
  const [own, setOwn] = useState(() => ({ description: source?.description ?? "", text: source?.text ?? "", verified: !!source?.verified, linkedPersonIds: source?.linkedPersonIds ?? [], from: String(source?.linkedYearRange?.[0] ?? ""), to: String(source?.linkedYearRange?.[1] ?? "") }));
  const [file, setFile] = useState(null), [saving, setSaving] = useState(false), [error, setError] = useState(""), [others, setOthers] = useState([]);
  const now = JSON.stringify([w, own]), first = useRef(now), pick = useRef(null);
  useEffect(() => { let live = true; if (row?.work && sharedWith) sharedWith().then((l) => { if (live) setOthers(l); }).catch(() => {}); return () => { live = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const field = { ...input, display: "block", width: "100%", boxSizing: "border-box", marginTop: 2 }, label = { ...small, color: C.ink, display: "block", minWidth: 0 };
  const text = (k, said, more = {}) => <label style={label} className={more.wide ? "wide" : undefined}>{said}<input value={w[k]} list={more.list} placeholder={more.placeholder} onChange={(e) => setW({ ...w, [k]: e.target.value })} style={field} /></label>;
  const call = (k, said) => <label style={label}>{said}<input value={w.callNumber[k]} onChange={(e) => setW({ ...w, callNumber: { ...w.callNumber, [k]: e.target.value } })} style={field} /></label>;
  const save = async () => {
    setSaving(true); setError("");
    try {
      const ys = parseInt(own.from, 10), ye = parseInt(own.to, 10), trim = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "string" ? v.trim() : trim(v)]));
      await onSave({ words: trim(w), file: file && { file, type: typeOfFile(file) },
        own: workOnly ? null : { description: own.description.trim(), text: own.text.trim() || null, verified: own.verified, linkedPersonIds: own.linkedPersonIds, linkedYearRange: Number.isFinite(ys) && Number.isFinite(ye) ? [Math.min(ys, ye), Math.max(ys, ye)] : null } });
      onClose();
    } catch (e) { console.error("Meridian: source not saved", e); setError(`Not saved: ${e.message}`); setSaving(false); }
  };
  return (
    <Modal title={row ? "Edit source" : "Add a source"} onClose={onClose} width={620} zIndex={200} dirty={now !== first.current || !!file}>
      <style>{CSS}</style>
      <div className="source-form">
        {text("title", "Title", { wide: true, placeholder: "Baptisms, Săhăteni parish, 1840–1855" })}
        <label style={label}>Kind<select value={w.kind} onChange={(e) => setW({ ...w, kind: e.target.value })} style={field}><option value="">not said</option>{SOURCE_KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}</select></label>
        {text("date", "Date", { placeholder: "1843, about 1900…" })}
        {text("repository", "Archive, or who keeps it", { list: "source-archives" })}
        <datalist id="source-archives">{archives.map((a) => <option key={a} value={a} />)}</datalist>
        {call("fond", "Fond")}{call("inventory", "Inventory")}{call("file", "File number")}
        {text("url", "Web address", { wide: true, placeholder: "https://…" })}
        {text("citation", "Citation", { wide: true, placeholder: "Author, A. A. (Year). Title. Publisher." })}
        {row?.work && <div className="wide" data-testid="source-shared" style={small}>These words belong to the work in your evidence library, so a change shows in every project that uses it{others.length ? `: ${others.join(", ")}` : ""}.</div>}
        {!workOnly && <>
          <h3>In this project</h3>
          <label style={label} className="wide">Description<input value={own.description} onChange={(e) => setOwn({ ...own, description: e.target.value })} style={field} /></label>
          <label style={label} className="wide">Note or transcription<textarea rows={3} value={own.text} onChange={(e) => setOwn({ ...own, text: e.target.value })} style={{ ...field, resize: "vertical" }} /></label>
          <div className="wide" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <button style={btnStyle(false)} onClick={() => pick.current?.click()}>{file ? "Another file…" : source?.blobKey ? "Replace the file…" : "Attach a file…"}</button>
            <span style={{ ...small, overflowWrap: "anywhere" }}>{file?.name ?? (source?.fileName ? `${source.fileName}${source.fileMissing ? " (missing)" : ""}` : "No file")}</span>
            <input ref={pick} type="file" aria-label="File of the source" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={{ display: "none" }} />
          </div>
          {people.length > 0 && <div className="wide" style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}><span style={{ ...small, color: C.ink }}>People</span>
            {people.filter((p) => own.linkedPersonIds.includes(p.id)).map((p) => <button key={p.id} style={{ ...btnStyle(true), padding: "3px 9px", fontSize: 11 }} aria-label={`Unlink ${displayName(p)}`} onClick={() => setOwn({ ...own, linkedPersonIds: own.linkedPersonIds.filter((x) => x !== p.id) })}>{displayName(p)} ×</button>)}
            <PeoplePicker label="Link a person" people={people.filter((p) => !own.linkedPersonIds.includes(p.id))} onPick={(p) => setOwn({ ...own, linkedPersonIds: [...own.linkedPersonIds, p.id] })} /></div>}
          <label style={label}>First year<input value={own.from} onChange={(e) => setOwn({ ...own, from: e.target.value })} style={field} /></label>
          <label style={label}>Last year<input value={own.to} onChange={(e) => setOwn({ ...own, to: e.target.value })} style={field} /></label>
          <label style={{ ...label, alignSelf: "end", paddingBottom: 5 }} title="Your own mark. It does not decide what is exported"><input type="checkbox" checked={own.verified} onChange={(e) => setOwn({ ...own, verified: e.target.checked })} /> I have checked it (Verified)</label>
        </>}
      </div>
      {error && <div role="alert" style={{ ...small, color: C.focus, marginTop: 8 }}>{error}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
        <button style={btnStyle(false)} onClick={onClose}>Cancel</button>
        <button style={btnStyle(true)} disabled={!w.title.trim() || saving} onClick={save}>{saving ? "Saving…" : "Save source"}</button>
      </div>
    </Modal>
  );
}
