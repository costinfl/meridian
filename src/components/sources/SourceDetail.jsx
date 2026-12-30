import React, { useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { displayName } from "../../models/project.js";
import { citingFacts } from "../../models/sources.js";
import { portraitsFrom } from "../../models/portrait.js";
import { WORD_FIELDS } from "../../conclusions/sourceWords.js";
import { SourceView } from "../ItemModal.jsx";
import { head, mini, quiet, small } from "../person/styles.js";
import ChooseWords, { chosenWords } from "./ChooseWords.jsx";
import { plural, sayField } from "./words.js";

const FACTS = 30;
const title = { font: "600 14px Fraunces, Georgia, serif", color: C.ink, margin: "16px 0 4px" };

/** One source: its words, this project's notes, its files, and what rests on it. */
export default function SourceDetail({ row, project, storage, evidence, busy, onEdit, onRemove, onAdd, onVerify, onSettle, onReadFile, onOpenDocument, onOpenPerson }) {
  const { source, work, words, files, records } = row, [picks, setPicks] = useState({}), [all, setAll] = useState(false);
  const byId = new Map((project.people ?? []).map((p) => [p.id, p])), facts = source ? citingFacts(project, source.id) : [], faces = source ? portraitsFrom(project, source.id) : [], people = (source?.linkedPersonIds ?? []).map((id) => byId.get(id)).filter(Boolean);
  return (
    <article aria-label={words.title} data-testid="source-detail" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
      <h2 style={{ font: "700 21px/1.2 Fraunces, Georgia, serif", color: C.ink, margin: "0 0 6px" }}>{words.title}</h2>
      {!source && <div style={{ ...small, marginBottom: 6 }}>{row.mine ? "Your records come from this work. No fact cites it itself yet." : "In your evidence library. This project does not use it yet."}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        <button style={btnStyle(false)} disabled={busy} onClick={onEdit}>Edit…</button>
        {!source && <button style={btnStyle(false)} disabled={busy} onClick={onAdd}>Add to this project</button>}
        {source && <button style={btnStyle(!!source.verified)} aria-pressed={!!source.verified} onClick={onVerify} title="Your own mark: you have checked this source. It does not decide what is exported">{source.verified ? "✓ Verified" : "Mark as verified"}</button>}
        {source && <button style={btnStyle(false)} disabled={busy} onClick={onRemove}>Remove…</button>}
      </div>
      {row.differ.length > 0 && (
        <div data-testid="source-differs" style={{ border: `1px solid ${C.rel[1]}`, borderRadius: 3, background: "#fff", padding: 10, marginBottom: 10 }}>
          <div style={{ ...small, color: C.ink, marginBottom: 6 }}><strong>Worded differently in the library.</strong> Choose the words to keep; they are then used in both places.</div>
          <ChooseWords fields={row.differ} picks={picks} onPick={setPicks} mine="this project" theirs="the library" />
          <button style={mini} disabled={busy} onClick={() => onSettle(chosenWords(words, row.differ, picks))}>Use these words</button>
        </div>)}
      {WORD_FIELDS.slice(1).map(([k, word]) => { const said = sayField(k, words[k]); return said === "—" ? null : (
        <div key={k} style={{ display: "flex", gap: 10, font: "400 13px/1.5 Archivo, sans-serif", color: C.ink, margin: "2px 0" }}><span style={{ ...head, width: 92, flexShrink: 0, lineHeight: "20px" }}>{word}</span>
          <span style={{ minWidth: 0 }}>{k === "url" && /^https?:\/\//i.test(said) ? <a href={said} target="_blank" rel="noopener noreferrer" style={{ color: C.slate }}>{said}</a> : said}</span></div>); })}
      {source && (source.description || source.text || people.length > 0 || source.linkedYearRange) && <>
        <h3 style={title}>In this project</h3>
        <div style={{ font: "400 13px/1.5 Archivo, sans-serif", color: C.ink }}>
          {source.description && <div>{source.description}</div>}
          {source.text && <div style={{ whiteSpace: "pre-wrap", margin: "4px 0" }}>{source.text}</div>}
          {people.length > 0 && <div>People: {people.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ", "}<button style={{ ...quiet, fontSize: 13, color: C.ink }} onClick={() => onOpenPerson(p.id)}>{displayName(p)}</button></React.Fragment>)}</div>}
          {source.linkedYearRange && <div>Years: {source.linkedYearRange.join("–")}</div>}
        </div></>}
      <h3 style={title}>Files</h3>
      {!files.length && <div style={small}>None.</div>}
      {source?.blobKey && files.some((f) => f.blobKey === source.blobKey) && <SourceView source={{ ...source, text: null, url: null, date: "" }} storage={storage} />}
      {files.map((f) => (
        <div key={f.copyId ?? f.blobKey ?? f.name} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", margin: "5px 0", font: "400 12.5px Archivo, sans-serif", color: C.ink }}>
          <span style={{ minWidth: 0 }}>{f.name}</span>{f.missing && <span style={{ ...small, color: C.focus }}>file missing: only the words are kept</span>}
          {f.copyId && evidence && <button style={mini} onClick={() => onOpenDocument(f.copyId)}>Open in Documents</button>}
          {!f.copyId && !f.missing && evidence && <button style={mini} disabled={busy} onClick={onReadFile}>Read it in Documents</button>}
        </div>))}
      {row.findings > 0 && <div style={small}>{plural(row.findings, "finding of a research agent", "findings of a research agent")} saved from it.</div>}
      {row.indexEntries > 0 && <div style={small}>{plural(row.indexEntries, "Archives index entry", "Archives index entries")} saved from it.</div>}
      <h3 style={title}>What rests on it</h3>
      {!facts.length && !records && !faces.length && <div style={small}>Nothing yet.</div>}
      {records > 0 && <div style={{ ...small, color: C.ink, marginBottom: 4 }}>{plural(records, "accepted record")} of this project {records === 1 ? "comes" : "come"} from it.</div>}
      {faces.length > 0 && <div style={{ ...small, color: C.ink, marginBottom: 4 }}>It is the portrait of {faces.map((x) => displayName(x) || "Unnamed").join(", ")}.</div>}
      {facts.length > 0 && <ul data-testid="source-facts" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {(all ? facts : facts.slice(0, FACTS)).map((f, i) => <li key={i} style={{ font: "400 13px/1.6 Archivo, sans-serif", color: C.ink }}><button style={{ ...quiet, fontSize: 13, color: C.ink }} onClick={() => onOpenPerson(f.personId)}>{displayName(byId.get(f.personId)) || "Unnamed"}</button>: {f.label}{f.year ? `, ${f.year}` : ""}</li>)}
      </ul>}
      {!all && facts.length > FACTS && <button style={mini} onClick={() => setAll(true)}>Show all {facts.length}</button>}
    </article>
  );
}
