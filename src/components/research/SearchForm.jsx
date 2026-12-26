import React, { useId, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { displayName } from "../../models/project.js";
import { RESULTS, RESULT_WORDS, earlierLike, researchOf, today } from "../../conclusions/researchLog.js";
import PeoplePicker from "../PeoplePicker.jsx";
import SearchLine from "./SearchLine.jsx";
import { small, mini, input } from "../person/styles.js";

const box = { border: `1px solid ${C.rule}`, borderRadius: 3, background: C.paper, padding: "10px 12px", margin: "6px 0 10px" };
const label = { ...small, color: C.ink, display: "block", marginBottom: 7 };
const wide = { ...input, display: "block", width: "100%", boxSizing: "border-box", marginTop: 2 };

/** The people an entry is for: each can be taken off; others are added by typing. */
function People({ project, value, onChange }) {
  const byId = new Map(project.people.map((p) => [p.id, p])), chosen = value.filter((id) => byId.has(id));
  return (
    <div style={{ ...label, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      <span>For</span>
      {chosen.map((id) => (
        <span key={id} style={{ border: `1px solid ${C.rule}`, borderRadius: 12, background: "#fff", padding: "1px 4px 1px 9px" }}>{displayName(byId.get(id))}
          <button type="button" aria-label={`Take off ${displayName(byId.get(id))}`} onClick={() => onChange(chosen.filter((x) => x !== id))} style={{ border: "none", background: "none", cursor: "pointer", color: C.inkSoft, padding: "0 4px" }}>×</button></span>))}
      <PeoplePicker label="Add a person" people={project.people.filter((p) => !chosen.includes(p.id))} onPick={(p) => onChange([...chosen, p.id])} placeholder={chosen.length ? "+ somebody else" : "name or year"} width={140} floating />
    </div>
  );
}

function Frame({ title, error, onSubmit, onCancel, saveWords, children }) {
  return (
    <form aria-label={title} style={box} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {children}
      {error && <div role="alert" style={{ ...small, color: C.focus, marginBottom: 6 }}>{error}</div>}
      <div style={{ display: "flex", gap: 6 }}>
        <button type="submit" style={{ ...btnStyle(true), padding: "2px 10px", fontSize: 11 }}>{saveWords}</button>
        <button type="button" style={mini} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
const tried = (fn, setError) => { try { fn(); } catch (e) { setError(e.message); } };

/** A question: new, or `question` changed; answered with `answering`. `onSave(fields)` may refuse (throws). */
export function QuestionForm({ project, question = null, personIds = [], answering = false, onSave, onCancel }) {
  const [f, setF] = useState(() => ({ text: "", personIds, answer: "", ...question, status: answering ? "answered" : question?.status ?? "open" }));
  const [error, setError] = useState("");
  const answered = f.status === "answered";
  return (
    <Frame title={answering ? "Answer the question" : question ? "Change the question" : "New question"} error={error} onCancel={onCancel} saveWords={answering ? "Save the answer" : "Save question"} onSubmit={() => tried(() => onSave(f), setError)}>
      {answering ? <div style={{ ...label, fontWeight: 600 }}>{f.text}</div>
        : <label style={label}>Question<input autoFocus value={f.text} placeholder="Who were Ion's parents?" onChange={(e) => setF({ ...f, text: e.target.value })} style={wide} /></label>}
      {!answering && <People project={project} value={f.personIds} onChange={(p) => setF({ ...f, personIds: p })} />}
      {answered && <label style={label}>Answer<textarea autoFocus={answering} rows={3} value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} style={{ ...wide, resize: "vertical" }} /></label>}
    </Frame>
  );
}

/**
 * Where you looked, or mean to look: new (`preset`: what is known), or `search` changed. `onSave(fields)` may refuse.
 * The result has no default for a new entry when `preset.result` is "": you say it.
 */
export default function SearchForm({ project, search = null, preset = {}, onSave, onCancel }) {
  const [f, setF] = useState(() => {
    const x = { where: "", sourceId: null, lookedFor: "", yearFrom: "", yearTo: "", result: "todo", lookedAt: null, note: "", personIds: [], questionId: null, ...preset, ...search };
    return { ...x, yearFrom: x.yearFrom ?? "", yearTo: x.yearTo ?? "", lookedAt: x.lookedAt ?? today() };
  });
  const [error, setError] = useState("");
  const list = useId(), { questions, searches } = researchOf(project), sources = project.sources ?? [];
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // a source's own title links the entry to it; any other words are a place of their own
  const where = (e) => { const said = e.target.value, s = sources.find((x) => x.title?.trim() && x.title.trim() === said.trim()); setF({ ...f, where: said, sourceId: s?.id ?? null }); };
  const places = [...new Set([...sources.map((s) => s.title?.trim()), ...searches.map((s) => s.where)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const earlier = search ? [] : earlierLike(project, f);   // a new entry only: pointed out, never refused
  const asked = questions.filter((q) => q.status === "open" || q.id === f.questionId);
  return (
    <Frame title={search ? "Change the entry" : "New entry in the research log"} error={error} onCancel={onCancel} saveWords={f.result === "todo" ? "Save" : "Save to the log"} onSubmit={() => tried(() => onSave(f), setError)}>
      <label style={label}>Where<input autoFocus={!preset.where} list={list} value={f.where} placeholder="Baptisms, Săhăteni parish" onChange={where} style={wide} /></label>
      <datalist id={list}>{places.map((p) => <option key={p} value={p} />)}</datalist>
      {f.sourceId && <div style={{ ...small, margin: "-4px 0 7px" }}>One of your sources</div>}
      <label style={label}>What for<input value={f.lookedFor} placeholder="Ion's baptism" onChange={set("lookedFor")} style={wide} /></label>
      <div style={{ ...label, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <span>Years covered</span>
        <input aria-label="First year" inputMode="numeric" placeholder="from" value={f.yearFrom} onChange={set("yearFrom")} style={{ ...input, width: 56 }} />
        <input aria-label="Last year" inputMode="numeric" placeholder="to" value={f.yearTo} onChange={set("yearTo")} style={{ ...input, width: 56 }} />
      </div>
      <People project={project} value={f.personIds} onChange={(p) => setF({ ...f, personIds: p })} />
      <div role="status">{earlier.length > 0 && (
        <div data-testid="earlier-searches" style={{ borderLeft: `2px solid ${C.rel[1]}`, padding: "1px 0 1px 9px", margin: "0 0 9px" }}>
          <div style={{ ...small, color: C.ink, fontWeight: 600 }}>Already in the log for this place{f.yearFrom || f.yearTo ? " and these years" : ""}:</div>
          {earlier.slice(0, 3).map((s) => <div key={s.id} style={{ padding: "3px 0" }}><SearchLine project={project} search={s} /></div>)}
          {earlier.length > 3 && <div style={small}>and {earlier.length - 3} more</div>}
        </div>)}</div>
      {asked.length > 0 && <label style={label}>Under the question
        <select value={f.questionId ?? ""} onChange={(e) => setF({ ...f, questionId: e.target.value || null })} style={wide}>
          <option value="">none</option>{asked.map((q) => <option key={q.id} value={q.id}>{q.text}</option>)}
        </select></label>}
      <fieldset style={{ border: "none", margin: "0 0 7px", padding: 0, display: "flex", flexWrap: "wrap", gap: "4px 14px" }}>
        <legend style={{ ...small, color: C.ink, padding: 0 }}>Result</legend>
        {RESULTS.map((r) => <label key={r} style={{ ...small, color: C.ink }}><input type="radio" name={`${list}-result`} checked={f.result === r} onChange={() => setF({ ...f, result: r })} /> {RESULT_WORDS[r]}</label>)}
      </fieldset>
      {f.result && f.result !== "todo" && <label style={label}>Day you looked <input type="date" value={f.lookedAt ?? ""} onChange={set("lookedAt")} style={input} /></label>}
      <label style={label}>Note<textarea rows={2} value={f.note} placeholder="1848 is missing; pages 12 to 15 unreadable" onChange={set("note")} style={{ ...wide, resize: "vertical" }} /></label>
    </Frame>
  );
}
