import React, { useState } from "react";
import { C } from "../../theme.js";
import { displayName } from "../../models/project.js";
import { RESULT_WORDS, conclusionsOn, inOrder, isDone, removeQuestion, removeSearch, researchOf, restoreEntry, saveQuestion, saveSearch, yearsOf } from "../../conclusions/researchLog.js";
import SearchForm, { QuestionForm } from "./SearchForm.jsx";
import { small, mini, quiet } from "../person/styles.js";

/**
 * Changing the log, with Undo: `put(key, fields, said)` saves an entry (throws when it is refused), `take(key, id, said)`
 * removes one. Applied to the project as it is then, so two changes at once lose nothing. `notice`: the Undo line.
 */
export function useResearchLog(project, onChange) {
  const [undo, setUndo] = useState(null);   // { text, key, id, before }
  const change = (key, id, fn, text) => { fn(project); setUndo({ text, key, id, before: project.research }); onChange(fn); };
  const save = { questions: saveQuestion, searches: saveSearch }, remove = { questions: removeQuestion, searches: removeSearch };
  return {
    put: (key, fields, text) => { const x = { ...fields, id: fields.id ?? crypto.randomUUID() }; change(key, x.id, (p) => save[key](p, x), text); return x.id; },
    take: (key, id, text) => change(key, id, (p) => remove[key](p, id), text),
    notice: undo && (
      <div role="status" style={{ ...small, color: C.ink, margin: "4px 0 8px" }}>{undo.text}{" "}
        <button style={mini} onClick={() => { const u = undo; setUndo(null); onChange((p) => restoreEntry(p, u.key, u.id, u.before)); }}>Undo</button></div>),
  };
}

const resultColor = { todo: C.rel[1], found: C.slate, nothing: C.inkSoft, unclear: C.inkSoft };

/** One search in words. `personId`: whose page it is on; `question`: the question it is under, when not shown there. */
export function SearchLine({ project, search: s, personId = null, question = null, hideWhere = false }) {
  const nameOf = (id) => displayName(project.people.find((p) => p.id === id) ?? { name: "" }), others = s.personIds.filter((id) => id !== personId).map(nameOf);
  const source = s.sourceId ? (project.sources ?? []).find((x) => x.id === s.sourceId) : null, link = /^https?:\/\//i.test(source?.url ?? "") ? source.url : null;
  const years = yearsOf(s);
  return (
    <div style={{ font: "400 13px/1.5 Archivo, sans-serif", color: C.ink, overflowWrap: "anywhere" }}>
      <div><strong style={{ font: "600 11.5px Archivo, sans-serif", color: resultColor[s.result] }}>{RESULT_WORDS[s.result]}</strong>{s.lookedAt && <span style={small}> · {s.lookedAt}</span>}</div>
      {!(hideWhere && (s.lookedFor || years)) && <div><b style={{ fontWeight: 600 }}>{link ? <a href={link} target="_blank" rel="noreferrer noopener" style={{ color: C.rel[2] }}>{s.where}</a> : s.where}</b>{!hideWhere && years && `, ${years}`}</div>}
      {(s.lookedFor || (hideWhere && years)) && <div>{[s.lookedFor, hideWhere && years].filter(Boolean).join(", ")}</div>}
      {s.note && <div style={{ ...small, whiteSpace: "pre-wrap" }}>{s.note}</div>}
      {others.length > 0 && <div style={small}>{personId && s.personIds.includes(personId) ? "also for" : "for"} {others.length > 6 ? `${others.slice(0, 5).join(", ")} and ${others.length - 5} more` : others.join(", ")}</div>}
      {question && <div style={small}>under “{question}”</div>}
    </div>
  );
}

/** A search with its commands: say what came of it, change it, delete it (asked first when a conclusion rests on it). */
function SearchRow({ log, onlySearch = false, ...line }) {
  const { project, search: s } = line, what = s.lookedFor || s.where;
  const [editing, setEditing] = useState(null), [asking, setAsking] = useState(false);   // editing: a preset, or null
  const resting = asking ? conclusionsOn(project, s.id) : [];
  const drop = () => { if (!asking && conclusionsOn(project, s.id).length) { setAsking(true); return; } setAsking(false); log.take("searches", s.id, "Entry deleted."); };
  if (editing) return <li style={{ listStyle: "none" }}><SearchForm project={project} search={{ ...s, ...editing }} onCancel={() => setEditing(null)} onSave={(f) => { log.put("searches", f, s.result === "todo" && f.result !== "todo" ? `${RESULT_WORDS[f.result]}: saved to the log.` : "Entry changed."); setEditing(null); }} /></li>;
  return (
    <li data-testid="research-search" style={{ listStyle: "none", borderTop: `1px solid ${C.rule}`, padding: "7px 0" }}>
      <SearchLine {...line} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 3 }}>
        {!isDone(s) && <button style={mini} aria-label={`I looked: ${what}`} onClick={() => setEditing({ result: "", lookedAt: null })}>I looked…</button>}
        <button style={quiet} aria-label={`Change ${what}`} onClick={() => setEditing({})}>Change</button>
        <button style={quiet} aria-label={`Delete ${what}`} onClick={drop}>Delete</button>
      </div>
      {asking && <div role="alertdialog" aria-label="Delete this entry" style={{ ...small, color: C.ink, marginTop: 4 }}>{resting.length === 1 ? "A conclusion rests" : `${resting.length} conclusions rest`} on this search: “{resting[0].text.length > 120 ? `${resting[0].text.slice(0, 117)}…` : resting[0].text}” Delete it anyway?{" "}
        <button style={mini} onClick={drop}>Delete</button>{" "}<button style={mini} onClick={() => setAsking(false)}>Cancel</button></div>}
    </li>
  );
}

/** Searches as a list; `questionOf(s)`: words of the question a search is under, when it is not shown under it. */
export function SearchRows({ project, searches, log, personId = null, questionOf = () => null, hideWhere = false }) {
  return <ul style={{ margin: 0, padding: 0 }}>{searches.map((s) => <SearchRow key={s.id} project={project} search={s} log={log} personId={personId} question={questionOf(s)} hideWhere={hideWhere} />)}</ul>;
}

/** Questions, each with the searches under it, and what can be done with them. */
export function QuestionList({ project, questions, searches, log, personId = null }) {
  const [form, setForm] = useState(null);   // { id, kind: "edit" | "answer" | "search" }
  const close = () => setForm(null);
  return questions.map((q) => {
    const under = inOrder(searches.filter((s) => s.questionId === q.id)), all = researchOf(project).searches.filter((s) => s.questionId === q.id), is = (kind) => form?.id === q.id && form.kind === kind, answered = q.status === "answered";
    const others = q.personIds.filter((id) => id !== personId).map((id) => displayName(project.people.find((p) => p.id === id) ?? { name: "" }));
    const above = all.filter((s) => !isDone(s) && !under.includes(s)).length;   // listed by place, in the project's log
    const saved = (f, text) => { log.put("questions", f, text); close(); };
    return (
      <section key={q.id} data-testid="research-question" aria-label={q.text} style={{ marginBottom: 14 }}>
        {is("edit") ? <QuestionForm project={project} question={q} onCancel={close} onSave={(f) => saved(f, "Question changed.")} /> : <>
          <div style={{ font: "600 14px/1.4 Fraunces, Georgia, serif", color: C.ink, overflowWrap: "anywhere" }}>{q.text}</div>
          {others.length > 0 && <div style={small}>{personId ? "also about" : "about"} {others.join(", ")}</div>}
          {answered && <div style={{ borderLeft: `2px solid ${C.slate}`, padding: "1px 0 1px 9px", margin: "4px 0" }}>
            <div style={{ font: "600 11.5px Archivo, sans-serif", color: C.slate }}>Answered <span style={small}>· {q.answeredAt}</span></div>
            <div style={{ font: "400 13px/1.5 Archivo, sans-serif", color: C.ink, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{q.answer}</div></div>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", margin: "4px 0 6px" }}>
            {!answered && <button style={mini} aria-label={`Add a search under ${q.text}`} onClick={() => setForm({ id: q.id, kind: "search" })}>Add a search…</button>}
            {answered ? <button style={quiet} aria-label={`Open again: ${q.text}`} onClick={() => log.put("questions", { id: q.id, status: "open" }, "Question open again.")}>Open again</button>
              : <button style={quiet} aria-label={`Answer: ${q.text}`} onClick={() => setForm({ id: q.id, kind: "answer" })}>Answer…</button>}
            <button style={quiet} aria-label={`Change the question ${q.text}`} onClick={() => setForm({ id: q.id, kind: "edit" })}>Change</button>
            <button style={quiet} aria-label={`Delete the question ${q.text}`} onClick={() => log.take("questions", q.id, all.length ? "Question deleted; its searches stay in the log." : "Question deleted.")}>Delete</button>
          </div></>}
        {is("answer") && <QuestionForm project={project} question={q} answering onCancel={close} onSave={(f) => saved(f, "Question answered.")} />}
        {is("search") && <SearchForm project={project} preset={{ questionId: q.id, personIds: q.personIds }} onCancel={close} onSave={(f) => { log.put("searches", f, "Added to the log."); close(); }} />}
        {above > 0 && <div style={{ ...small, margin: "0 0 6px 12px" }}>{above === 1 ? "1 place" : `${above} places`} still to look</div>}
        {under.length > 0 && <div style={{ paddingLeft: 12 }}><SearchRows project={project} searches={under} log={log} personId={personId} /></div>}
      </section>
    );
  });
}

/** The two ways to add: a question, or a search on its own. */
export function AddEntry({ project, log, personIds = [] }) {
  const [adding, setAdding] = useState(null), close = () => setAdding(null);
  if (adding === "question") return <QuestionForm project={project} personIds={personIds} onCancel={close} onSave={(f) => { log.put("questions", f, "Question saved."); close(); }} />;
  if (adding === "search") return <SearchForm project={project} preset={{ personIds }} onCancel={close} onSave={(f) => { log.put("searches", f, "Added to the log."); close(); }} />;
  return <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}><button style={mini} onClick={() => setAdding("question")}>Add a question…</button><button style={mini} onClick={() => setAdding("search")}>Add a search…</button></div>;
}

export const questionWords = (project) => { const of = new Map(researchOf(project).questions.map((q) => [q.id, q.text])); return (s) => of.get(s.questionId) ?? null; };
