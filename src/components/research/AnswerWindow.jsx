import React, { useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { Modal } from "../Modal.jsx";
import { displayName } from "../../models/project.js";
import { ANSWER_LIMIT, askAgain, readAnswer } from "../../evidence/contract/findings.js";
import { applyAnswer, savedAgentSearch, savedBackground, savedFindings, saveFindings, undoAnswer } from "../../conclusions/findingRecords.js";
import { RESULT_WORDS, tasksOf, yearsOf } from "../../conclusions/researchLog.js";
import { small, mini, input } from "../person/styles.js";

const text = { font: "400 13px/1.5 Archivo, sans-serif", color: C.ink, overflowWrap: "anywhere" };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const when = (d) => (d ? d.asWritten || [d.day, d.month, d.year].filter(Boolean).join(".") : "");
const Link = ({ url, children }) => <a href={url} target="_blank" rel="noreferrer noopener" style={{ color: C.rel[2], overflowWrap: "anywhere" }}>{children}</a>;

/** One entry with its tick box; one saved before cannot be ticked. */
function Entry({ checked, onTick, known, label, children }) {
  return (
    <li style={{ listStyle: "none", borderTop: `1px solid ${C.rule}`, padding: "8px 0", display: "flex", gap: 8, alignItems: "flex-start", opacity: known ? 0.65 : 1 }}>
      <input type="checkbox" aria-label={label} checked={checked && !known} disabled={known} onChange={(e) => onTick(e.target.checked)} style={{ marginTop: 3 }} />
      <div style={{ ...text, flex: 1, minWidth: 0 }}>{known && <div style={small}>Saved before</div>}{children}</div>
    </li>
  );
}

function Finding({ f }) {
  const r = f.record, s = f.source;
  return (<>
    <div style={{ fontWeight: 600 }}>{[r.kind, when(r.eventDate), r.eventPlace].filter(Boolean).join(" · ")}</div>
    <div>{r.personas.map((p) => `${p.nameAsWritten} (${[p.role, p.age?.asWritten, p.occupation, p.residence].filter(Boolean).join(", ")})`).join("; ")}</div>
    <blockquote style={{ margin: "4px 0", paddingLeft: 9, borderLeft: `2px solid ${C.rule}`, whiteSpace: "pre-wrap" }}>{f.quote}{f.translation && <div style={small}>{f.translation}</div>}</blockquote>
    <div style={small}>Quoted by the agent, not checked: <Link url={s.url}>{[s.title, s.archive, s.reference, s.page && `page ${s.page}`].filter(Boolean).join(", ")}</Link></div>
    <div style={small}><b>Why:</b> {f.why}</div>
    {f.against && <div style={{ ...small, color: C.focus }}><b>Against:</b> {f.against}</div>}
    {!f.subject && <div style={small}>About their family: nobody in it is said to be the person themselves.</div>}
  </>);
}

/**
 * Reading what a research agent answered (ADR-0010): the file or the text, what is wrong with it in words, and what to
 * keep. Records are proposed, background and searches go into the project; nothing changes the person's facts (I6).
 * @param {{ project, personId, library, storage, onChange(updater), onReview?(), onClose() }} props
 */
export default function AnswerWindow({ project, personId, library = null, storage = null, onChange, onReview = null, onClose }) {
  const [pasted, setPasted] = useState(""), [read, setRead] = useState(null), [known, setKnown] = useState(() => new Map());
  const [out, setOut] = useState(() => new Set()), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(null), [copied, setCopied] = useState(false);
  const nameOf = (id) => displayName(project.people.find((p) => p.id === id) ?? { name: "" }) || "Unnamed";
  const task = read?.ok ? tasksOf(project).find((t) => t.id === read.answer.taskId) ?? null : null;
  const start = (value) => { setError(""); setDone(null); setOut(new Set()); setCopied(false); setKnown(new Map()); setRead(readAnswer(value)); };
  const open = async (file) => { if (!file) return; if (file.size > ANSWER_LIMIT * 4) { setRead({ ok: false, answer: null, errors: ["The file is too large to be an answer."] }); return; } try { start(await file.text()); } catch (e) { setError(`The file could not be read: ${e.message}`); } };
  useEffect(() => {
    if (!task || !library || done) return undefined;
    let live = true;
    savedFindings(library, read.answer.findings).then((m) => { if (live) setKnown(m); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [read, !!task, library]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = read?.answer, keep = (kind, l) => l.filter((x) => !out.has(`${kind}${x.at}`));
  const old = useMemo(() => (task ? { background: new Set(a.background.filter((b) => savedBackground(project, b))), searches: new Set(a.searches.filter((s) => savedAgentSearch(project, task.personId, s))) } : null), [a, task, project]);
  const tick = (key) => (on) => { const n = new Set(out); if (on) n.delete(key); else n.add(key); setOut(n); };
  const take = task ? { findings: library ? keep("f", a.findings).filter((f) => !known.get(f)) : [], background: keep("b", a.background).filter((b) => !old.background.has(b)), searches: keep("s", a.searches).filter((s) => !old.searches.has(s)) } : null;
  const count = take ? take.findings.length + take.background.length + take.searches.length : 0;

  const save = async () => {
    setBusy(true); setError("");
    try {
      const at = new Date().toISOString(), saved = take.findings.length ? await saveFindings({ library, storage, findings: take.findings, taskId: task.id, at }) : [];
      const change = { task, saved, background: take.background, searches: take.searches, at, ids: [...take.background, ...take.searches].map(() => crypto.randomUUID()) };
      const said = applyAnswer(project, change);
      onChange((p) => applyAnswer(p, change).project);
      setDone({ ...said, project: null, records: saved.filter((s) => !s.already).length, undone: false });
    } catch (e) { console.error("Meridian: research answer", e); setError(`Not saved: ${e.message}`); }
    setBusy(false);
  };

  return (
    <Modal title="Read the agent's answer" testId="answer-window" width={820} onClose={onClose} dirty={!!read?.ok && !!task && count > 0 && !done}>
      {!read?.ok && <>
        <p style={{ ...text, margin: "0 0 10px" }}>Choose the file the agent wrote, or paste its answer. You see everything before anything is kept.</p>
        <label style={{ ...small, display: "block", marginBottom: 8 }}>File <input type="file" accept=".json,.txt,.md,application/json" aria-label="The agent's file" onChange={(e) => { open(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <textarea aria-label="The agent's answer" value={pasted} onChange={(e) => setPasted(e.target.value)} rows={8} placeholder='{ "format": "meridian-findings-1", … }' style={{ ...input, width: "100%", boxSizing: "border-box", font: "400 11.5px/1.5 'IBM Plex Mono', monospace" }} />
        <div style={{ marginTop: 8 }}><button style={btnStyle(true)} disabled={!pasted.trim()} onClick={() => start(pasted)}>Read it</button></div></>}

      {read?.errors.length > 0 && !done && (
        <div role="alert" data-testid="answer-errors" style={{ border: `1px solid ${C.focus}`, borderRadius: 3, padding: "8px 10px", margin: "10px 0", ...text }}>
          <div style={{ fontWeight: 600 }}>{read.ok ? "Some entries do not fit the format and are set aside:" : "This cannot be read as an answer:"}</div>
          <ul style={{ margin: "4px 0 6px", paddingLeft: 18 }}>{read.errors.slice(0, 12).map((e, i) => <li key={i}>{e}</li>)}{read.errors.length > 12 && <li>and {read.errors.length - 12} more</li>}</ul>
          <button style={mini} onClick={() => navigator.clipboard.writeText(askAgain(read.errors, a?.taskId)).then(() => setCopied(true)).catch(() => setError("The browser did not allow copying."))}>{copied ? "Copied" : "Copy a message for the agent"}</button>
        </div>)}

      {read?.ok && !task && <p role="alert" data-testid="answer-stranger" style={{ ...text, color: C.focus }}>This answer is for a task that this project does not have. It may belong to another project, or its person was deleted. Nothing was kept. <button style={mini} onClick={() => setRead(null)}>Choose another</button></p>}

      {task && !done && <>
        <p style={{ ...text, margin: "0 0 10px" }}>For <b>{nameOf(task.personId)}</b>{task.personId !== personId && <span style={{ color: C.focus }}>, not {nameOf(personId)}, whose page this is</span>}, task of {String(task.createdAt).slice(0, 10)}{task.readAt ? `, read before on ${task.readAt.slice(0, 10)}` : ""}. Untick what you do not want to keep.</p>
        <section aria-label="Records found" data-testid="answer-findings"><h4 style={{ ...text, fontWeight: 700, margin: "10px 0 4px" }}>Records found ({a.findings.length})</h4>
          <div style={small}>{library ? "Each becomes a record with proposed values in To review. The person's facts do not change." : "Records need the evidence library, which is off in this project's settings, so they cannot be kept."}</div>
          <ul style={{ margin: "6px 0 0", padding: 0 }}>{a.findings.map((f) => <Entry key={f.at} label={`Keep finding ${f.at + 1}`} known={!!known.get(f)} checked={!!library && !out.has(`f${f.at}`)} onTick={tick(`f${f.at}`)}><Finding f={f} /></Entry>)}</ul></section>
        {a.background.length > 0 && <section aria-label="Background" data-testid="answer-background"><h4 style={{ ...text, fontWeight: 700, margin: "14px 0 4px" }}>Background ({a.background.length})</h4>
          <div style={small}>Each becomes a context event of yours on the timeline.</div>
          <ul style={{ margin: "6px 0 0", padding: 0 }}>{a.background.map((b) => <Entry key={b.at} label={`Keep background ${b.at + 1}`} known={old.background.has(b)} checked={!out.has(`b${b.at}`)} onTick={tick(`b${b.at}`)}>
            <div><b style={{ fontWeight: 600 }}>{b.title}</b> · {yearsOf({ yearFrom: b.yearFrom, yearTo: b.yearTo ?? b.yearFrom })}{b.place ? ` · ${b.place}` : ""}</div>{b.text && <div>{b.text}</div>}{b.quote && <div style={small}>“{b.quote}”</div>}<div style={small}><Link url={b.source.url}>{b.source.title}</Link></div></Entry>)}</ul></section>}
        {a.searches.length > 0 && <section aria-label="Searches made" data-testid="answer-searches"><h4 style={{ ...text, fontWeight: 700, margin: "14px 0 4px" }}>Searches made ({a.searches.length})</h4>
          <div style={small}>They go into the research log, marked as done by the agent. No question is answered by itself.</div>
          <ul style={{ margin: "6px 0 0", padding: 0 }}>{a.searches.map((s) => <Entry key={s.at} label={`Keep search ${s.at + 1}`} known={old.searches.has(s)} checked={!out.has(`s${s.at}`)} onTick={tick(`s${s.at}`)}>
            <div><b style={{ fontWeight: 600 }}>{RESULT_WORDS[s.result]}</b> · {[s.where, yearsOf(s)].filter(Boolean).join(", ")}</div><div>{s.lookedFor}</div>{s.note && <div style={small}>{s.note}</div>}</Entry>)}</ul></section>}
        {a.notes && <section aria-label="The agent's notes"><h4 style={{ ...text, fontWeight: 700, margin: "14px 0 4px" }}>The agent's notes</h4><div style={small}>Not kept.</div><div style={{ ...text, whiteSpace: "pre-wrap" }}>{a.notes}</div></section>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 14 }}>
          <button style={btnStyle(true)} disabled={busy || !count} onClick={save}>{busy ? "Saving…" : count ? `Keep ${plural(count, "entry", "entries")}` : "Nothing to keep"}</button>
          <button style={btnStyle(false)} disabled={busy} onClick={() => setRead(null)}>Choose another</button>
        </div></>}

      {done && <div role="status" data-testid="answer-done" style={text}>
        <p style={{ margin: "0 0 8px" }}>{done.undone ? "The background and the searches are taken out again." : `Kept: ${[plural(done.records, "record"), plural(done.events.length, "context event"), plural(done.searches.length, "search", "searches")].join(", ")}.`}{" "}
          {done.records > 0 && `The ${done.records === 1 ? "record waits" : "records wait"} in To review, and ${done.linked === 1 ? "its link" : "the links"} to ${nameOf(task?.personId)} in Matches. A record you do not want can be withdrawn there.`}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {done.records > 0 && onReview && <button style={btnStyle(true)} onClick={onReview}>Go to To review</button>}
          {!done.undone && done.events.length + done.searches.length > 0 && <button style={btnStyle(false)} onClick={() => { onChange((p) => undoAnswer(p, done)); setDone({ ...done, undone: true }); }}>Undo the background and searches</button>}
          <button style={btnStyle(false)} onClick={onClose}>Close</button>
        </div></div>}
      {error && <div role="alert" style={{ ...text, color: C.focus, marginTop: 8 }}>{error}</div>}
    </Modal>
  );
}
