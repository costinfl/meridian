import React, { useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { conclusionOf, writeConclusion, removeConclusion, restoreConclusion } from "../../conclusions/proofNotes.js";
import { countWords, researchOf, searchesFor } from "../../conclusions/researchLog.js";
import { SearchLine } from "../research/ResearchList.jsx";
import { small, mini, quiet } from "./styles.js";

const day = (iso) => String(iso ?? "").slice(0, 10);

/**
 * Why the researcher decided as they did, on a fact or a family tie (feature review, round 2, 2026-12-23).
 * @param {{ project, subject: { kind, id }, about: string, onChange(updater), prompt?: boolean }} props
 *   about: what it is on, for screen readers; prompt: shown as a suggestion, once a conflict is settled
 */
export default function Conclusion({ project, subject, about, onChange, prompt = false }) {
  const { current, earlier } = conclusionOf(project, subject);
  const [ticked, setTicked] = useState([]), [open, setOpen] = useState(false);   // the searches it rests on, while writing; shown
  const [draft, setDraft] = useState(null), [history, setHistory] = useState(false), [undo, setUndo] = useState(null);   // undo: { text, notes }
  const change = (fn, text) => { setUndo({ text, notes: project.proofNotes }); onChange(fn); };
  const inLog = new Map(researchOf(project).searches.map((s) => [s.id, s])), restsOn = (n) => (n?.searchIds ?? []).map((id) => inLog.get(id)).filter(Boolean), rests = restsOn(current);
  // those it rests on already stay in the list, whoever they are for
  const offered = draft == null ? [] : [...new Set([...searchesFor(project, subject), ...rests])];
  const start = (text) => { setTicked(rests.map((s) => s.id)); setDraft(text); };
  const save = () => { const said = draft, searchIds = ticked; setDraft(null); if (said.trim() !== current?.text || searchIds.length !== rests.length || searchIds.some((id) => !rests.some((s) => s.id === id))) change((p) => writeConclusion(p, subject, said, { searchIds }), current ? "Conclusion reworded." : "Conclusion saved."); };
  return (
    <div data-testid="conclusion" style={{ marginTop: 4 }}>
      {current && draft == null && (
        <div style={{ borderLeft: `2px solid ${C.slate}`, padding: "1px 0 1px 9px", margin: "5px 0" }}>
          <div style={{ font: "600 11.5px Archivo, sans-serif", color: C.slate }}>Conclusion{current.origin === "gedcom" && <span style={small}> · from a GEDCOM file, {day(current.createdAt)}</span>}</div>
          <div data-testid="conclusion-text" style={{ font: "400 13px/1.5 Fraunces, Georgia, serif", color: C.ink, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{current.text}</div>
          {rests.length > 0 && <div><button style={quiet} aria-expanded={open} onClick={() => setOpen((x) => !x)}>Rests on {countWords(rests)}</button></div>}
          {open && rests.length > 0 && <ul data-testid="conclusion-searches" style={{ listStyle: "none", margin: "4px 0", padding: 0 }}>{rests.map((s) => <li key={s.id} style={{ padding: "4px 0" }}><SearchLine project={project} search={s} /></li>)}</ul>}
          <button style={quiet} aria-label={`Reword the conclusion on ${about}`} onClick={() => start(current.text)}>Reword</button>{" · "}
          <button style={quiet} aria-label={`Remove the conclusion on ${about}`} onClick={() => change((p) => removeConclusion(p, subject), "Conclusion removed. It stays among the earlier wordings.")}>Remove</button>
        </div>
      )}
      {!current && draft == null && (
        <button style={prompt ? mini : quiet} aria-label={`Write a conclusion on ${about}`} onClick={() => start("")}>Write a conclusion…</button>
      )}
      {draft != null && (
        <div style={{ margin: "5px 0" }}>
          <label style={{ ...small, color: C.ink, display: "block" }}>Why did you decide this way?
            <textarea autoFocus aria-label={`Conclusion on ${about}`} rows={4} value={draft} onChange={(e) => setDraft(e.target.value)}
              placeholder="Which record you trust more, and why"
              style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 3, padding: "6px 8px", font: "400 13px/1.5 Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, resize: "vertical" }} />
          </label>
          {offered.length > 0 && (
            <fieldset data-testid="conclusion-offers" style={{ border: `1px solid ${C.rule}`, borderRadius: 3, margin: "6px 0", padding: "4px 10px", maxHeight: 220, overflowY: "auto" }}>
              <legend style={{ ...small, color: C.ink }}>Searches it rests on</legend>
              {offered.map((s) => <label key={s.id} style={{ display: "flex", gap: 7, alignItems: "flex-start", padding: "4px 0" }}>
                <input type="checkbox" checked={ticked.includes(s.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, s.id] : ticked.filter((x) => x !== s.id))} /><SearchLine project={project} search={s} /></label>)}
            </fieldset>)}
          <div style={{ display: "flex", gap: 6, marginTop: 5 }}>
            <button style={{ ...btnStyle(true), padding: "2px 10px", fontSize: 11 }} disabled={!draft.trim()} onClick={save}>Save conclusion</button>
            <button style={mini} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}
      {earlier.length > 0 && draft == null && <>{" "}<button style={quiet} aria-expanded={history} onClick={() => setHistory((x) => !x)}>Earlier wordings ({earlier.length})</button></>}
      {history && draft == null && (
        <ul data-testid="conclusion-earlier" style={{ listStyle: "none", margin: "4px 0 0", padding: 0 }}>
          {earlier.map((n) => <li key={n.id} style={{ ...small, whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: "3px 0" }}>{day(n.createdAt)}{n.removedAt ? `, removed ${day(n.removedAt)}` : ""}: {n.text}{restsOn(n).length > 0 && ` (rested on ${countWords(restsOn(n))})`}</li>)}
        </ul>
      )}
      {undo && draft == null && (
        <div role="status" style={{ ...small, color: C.ink, marginTop: 3 }}>{undo.text}{" "}
          <button style={mini} onClick={() => { const { notes } = undo; setUndo(null); onChange((p) => restoreConclusion(p, subject, notes)); }}>Undo</button></div>
      )}
    </div>
  );
}
