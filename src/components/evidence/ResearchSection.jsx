import React, { useMemo, useState } from "react";
import { C } from "../../theme.js";
import { displayName } from "../../models/project.js";
import { plain } from "../../models/peopleSearch.js";
import { RESULTS, RESULT_WORDS, inOrder, isDone, researchOf, toLookByPlace, today } from "../../conclusions/researchLog.js";
import { researchSheet } from "../../conclusions/researchSheet.js";
import { AddEntry, QuestionList, SearchRows, questionWords, useResearchLog } from "../research/ResearchList.jsx";
import PeoplePicker from "../PeoplePicker.jsx";
import { small, mini, input } from "../person/styles.js";

const title = { font: "700 15px Fraunces, Georgia, serif", color: C.ink, margin: "20px 0 6px" };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Print one page of HTML from a hidden frame: the app's own page stays as it is. */
function printPage(html) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  frame.onload = () => { frame.contentWindow.onafterprint = () => frame.remove(); frame.contentWindow.focus(); frame.contentWindow.print(); };
  frame.srcdoc = html;
  document.body.append(frame);
}

/** The research log of the whole project: open questions, places still to look, what was searched (2026-12-26). */
export default function ResearchSection({ project, onProjectChange, onDownload, print = printPage }) {
  const log = useResearchLog(project, onProjectChange);
  const [personId, setPersonId] = useState(null), [result, setResult] = useState(""), [text, setText] = useState(""), [asking, setAsking] = useState(false);
  const all = researchOf(project), person = project.people.find((p) => p.id === personId) ?? null;
  const names = useMemo(() => new Map(project.people.map((p) => [p.id, displayName(p) || "Unnamed"])), [project.people]);
  const wanted = plain(text).split(/\s+/).filter(Boolean);
  const has = (x, ...more) => { if (!wanted.length) return true; const said = plain([x.text, x.answer, x.where, x.lookedFor, x.note, ...x.personIds.map((id) => names.get(id)), ...more].filter(Boolean).join(" ")); return wanted.every((w) => said.includes(w)); };
  const theirs = (x) => !person || x.personIds.includes(person.id);
  const questionOf = questionWords(project), searches = all.searches.filter((s) => theirs(s) && (!result || s.result === result) && has(s, questionOf(s)));
  // a question stays while it, or a search under it, is what was asked for
  const under = new Set(searches.map((s) => s.questionId)), questions = all.questions.filter((q) => (!result && theirs(q) && has(q)) || under.has(q.id));
  const open = questions.filter((q) => q.status === "open"), answered = questions.filter((q) => q.status === "answered");
  const places = toLookByPlace(searches), alone = inOrder(searches.filter((s) => isDone(s) && !questions.some((q) => q.id === s.questionId))), any = all.questions.length + all.searches.length > 0;
  const sheet = () => researchSheet(project, { day: today(), nameOf: (id) => names.get(id) ?? "", personId: person?.id ?? null });
  const fileName = `research-list${person ? `-${plain(names.get(person.id)).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}` : ""}.html`;
  return (
    <div data-testid="research-section" style={{ maxWidth: 780 }}>
      <div style={{ font: "600 16px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Research log</div>
      <div style={{ ...small, marginBottom: 10 }}>What you want to find out, where you looked, and where you still mean to look. A search that found nothing counts too: it need not be repeated, and a conclusion can rest on it.</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 8 }}>
        <AddEntry project={project} log={log} personIds={person ? [person.id] : []} />
        {any && <button style={mini} aria-expanded={asking} onClick={() => setAsking((x) => !x)}>Save or print the list…</button>}
      </div>
      {asking && (() => { const s = sheet(); return (
        <div data-testid="research-sheet" style={{ ...small, color: C.ink, border: `1px solid ${C.rule}`, borderRadius: 3, background: C.paper, padding: "8px 12px", marginBottom: 10 }}>
          <div>{person ? `For ${names.get(person.id)}: ` : ""}{plural(s.questions, "open question")} and {plural(s.places, "place")} still to look, with room to write. It is for your own use: living people are in it by name.</div>
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <button style={mini} onClick={() => { onDownload(new Blob([s.html], { type: "text/html" }), fileName); setAsking(false); }}>Save as a web page</button>
            <button style={mini} onClick={() => print(s.html)}>Print</button>
            <button style={mini} onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>); })()}
      {log.notice}
      {any && <div role="search" aria-label="Filter the research log" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", margin: "6px 0" }}>
        <input aria-label="Words in the log" placeholder="words" value={text} onChange={(e) => setText(e.target.value)} style={{ ...input, width: 150 }} />
        <PeoplePicker label="Only for a person" people={project.people} current={person} onPick={(p) => setPersonId(p.id)} placeholder="anybody" floating />
        <select aria-label="Result" value={result} onChange={(e) => setResult(e.target.value)} style={input}><option value="">any result</option>{RESULTS.map((r) => <option key={r} value={r}>{RESULT_WORDS[r].toLowerCase()}</option>)}</select>
        {(person || result || text) && <button style={mini} onClick={() => { setPersonId(null); setResult(""); setText(""); }}>Show all</button>}
      </div>}
      {any && !questions.length && !searches.length && <div style={small}>Nothing in the log matches.</div>}

      {places.length > 0 && <section aria-label="Still to look"><h3 style={title}>Still to look</h3>
        {places.map((g) => <div key={g.where} data-testid="research-place" style={{ marginBottom: 12 }}>
          <div style={{ font: "600 13px Archivo, sans-serif", color: C.ink, overflowWrap: "anywhere" }}>{g.where}</div>
          <SearchRows project={project} searches={g.searches} log={log} questionOf={questionOf} hideWhere /></div>)}</section>}
      {open.length > 0 && <section aria-label="Open questions"><h3 style={title}>Open questions</h3><QuestionList project={project} questions={open} searches={searches.filter(isDone)} log={log} /></section>}
      {alone.length > 0 && <section aria-label="Searches done"><h3 style={title}>Other searches done</h3>
        <SearchRows project={project} searches={alone} log={log} /></section>}
      {answered.length > 0 && <section aria-label="Answered questions"><h3 style={title}>Answered questions</h3><QuestionList project={project} questions={answered} searches={searches.filter(isDone)} log={log} /></section>}
    </div>
  );
}
