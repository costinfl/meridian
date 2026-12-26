import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../theme.js";
import { createSource, displayName } from "../models/project.js";
import { citedBy, referenceOf, removeSource } from "../models/sources.js";
import { portraitsFrom } from "../models/portrait.js";
import { createEvidenceLibrary, followJoined, sha256Hex } from "../evidence/index.js";
import { filesToCompare, filterRows, kindOf, likelyPairs, notTheSame, sourceOfWork, sourceRows } from "../conclusions/sourceList.js";
import { putWords, saveWork } from "../conclusions/sourceWords.js";
import { canUndo, joinRows, undoJoin } from "../conclusions/joinSources.js";
import { linkProjectSourceToLibrary } from "../conclusions/linkLegacySource.js";
import SourceForm from "./sources/SourceForm.jsx";
import SourceDetail from "./sources/SourceDetail.jsx";
import SamePairs from "./sources/SamePairs.jsx";
import { KIND_WORDS, plural } from "./sources/words.js";
import { input, mini, small } from "./person/styles.js";

const PAGE = 50;
const CSS = `
.sources-columns { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: 26px; align-items: start; }
.sources-detail { position: sticky; top: 0; border-left: 1px solid ${C.rule}; padding-left: 26px; min-height: 200px; }
.source-row { display: block; width: 100%; text-align: left; border: 1px solid ${C.rule}; border-radius: 3px; background: #fff; padding: 8px 10px; margin-bottom: 6px; cursor: pointer; overflow-wrap: anywhere; }
.source-row[aria-current="true"] { border-color: ${C.ink}; box-shadow: inset 3px 0 0 ${C.ink}; }
.sources-back { display: none; }
@media (max-width: 759px) { .sources-columns { grid-template-columns: minmax(0, 1fr); } .sources-detail { position: static; border: none; padding: 0; }
  .has-open .sources-list { display: none; } .sources-columns:not(.has-open) .sources-detail { display: none; } .sources-back { display: inline-block; margin-bottom: 10px; } }
`;

/**
 * The one list of sources (feature review, *Merge or drop*; 2026-12-26): the project's sources and the works of the
 * evidence library its records come from, each once.
 * @param {{ project, storage, evidence: boolean, memory?: ref, onChange(updater), onClose, onOpenPerson(id),
 *   onOpenDocuments(open) }} props   memory: { project, key, filters }: the source or work to show first, the page as it was left
 */
export default function SourcesPage({ project, storage, evidence = false, memory = null, onChange, onClose, onOpenPerson, onOpenDocuments = null }) {
  const library = useMemo(() => (evidence && storage?.dbGet ? createEvidenceLibrary(storage) : null), [evidence, storage]);
  const left = memory?.current && memory.current.project === project.id ? memory.current : {};
  const [read, setRead] = useState(library ? null : { snapshot: null, names: new Map() }), [tick, setTick] = useState(0);
  const [f, setF] = useState(() => left.filters ?? { text: "", kind: "", show: "", all: false }), [shown, setShown] = useState(PAGE);
  const [openKey, setOpenKey] = useState(left.key ?? null), [form, setForm] = useState(null);   // form: { row } (null: a new source)
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [joined, setJoined] = useState(null), [same, setSame] = useState(() => new Set());
  const latest = useRef(project); latest.current = project;
  useEffect(() => { if (memory) memory.current = { project: project.id, key: openKey, filters: f }; }, [memory, project.id, openKey, f]);
  useEffect(() => {
    if (!library) { setRead({ snapshot: null, names: new Map() }); return undefined; }
    let live = true;
    Promise.all([library.searchIndex.snapshot(), library.repositories.list()]).then(([snapshot, repos]) => { if (live) setRead({ snapshot, names: new Map(repos.map((r) => [r.id, r.name])) }); })
      .catch((e) => { if (live) { setRead({ snapshot: null, names: new Map() }); setError(`The evidence library could not be read, so only this project's sources are shown: ${e.message}`); } });
    return () => { live = false; };
  }, [library, tick]);

  const { sources, people, families, personaLinks, conclusionEvidence } = project;
  const rows = useMemo(() => (read ? sourceRows(project, read.snapshot, read.names) : []), [read, sources, people, families, personaLinks, conclusionEvidence]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => filterRows(rows, f), [rows, f]);
  const open = rows.find((r) => r.key === openKey || r.work?.id === openKey) ?? null;
  const pairs = useMemo(() => likelyPairs(rows, project, { all: f.all, sameFile: (a, b) => same.has([a.key, b.key].sort().join("|")) }), [rows, project.notSameSources, f.all, same]); // eslint-disable-line react-hooks/exhaustive-deps
  // files of one name kept twice: read and compared, a few at a time, once
  const compared = useRef(new Set());
  useEffect(() => {
    let live = true;
    (async () => {
      for (const [a, b, ka, kb] of filesToCompare(rows)) {
        const pair = [a.key, b.key].sort().join("|"), once = `${ka}|${kb}`;
        if (compared.current.has(once)) continue;
        const [x, y] = await Promise.all([storage.loadBlob(ka), storage.loadBlob(kb)]);
        if (!live) return;
        compared.current.add(once);
        if (x && y && x.size === y.size && (await sha256Hex(x)) === (await sha256Hex(y)) && live) setSame((s) => new Set(s).add(pair));
      }
    })().catch(() => {});
    return () => { live = false; };
  }, [rows, storage]);

  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); } catch (e) { console.error("Meridian: sources", e); setError(e.message); } finally { setBusy(false); } };
  const setSource = (id, fn) => onChange((p) => ({ ...p, sources: p.sources.map((s) => (s.id === id ? fn(s) : s)) }));
  // the words, on both sides
  const write = async (row, words) => {
    const work = row?.work && library ? await saveWork(library, row.work, words) : null;
    if (work) setTick((t) => t + 1);
    // without the library the project alone changes: the difference is shown once the library is there again
    return (s) => { const next = putWords(s, words); return work ? { ...next, workAt: work.updatedAt } : next !== s && s.librarySourceId ? { ...next, workAt: null } : next; };
  };
  const save = async ({ words, own, file }) => {
    const row = form.row, put = await write(row, words);
    let stored = {};
    if (file) {   // a replaced file stays stored: the evidence library or another project may use it (I1)
      const blobKey = `blob_${Date.now()}_${file.file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      await storage.saveBlob(blobKey, file.file);
      stored = { blobKey, fileName: file.file.name, mimeType: file.file.type, fileMissing: false, type: file.type };
    }
    if (row && !row.source) return;
    if (row) { setSource(row.source.id, (s) => { const next = { ...put(s), ...own, ...stored }; return next.blobKey ? next : { ...next, type: next.url ? "url" : ["url", "text"].includes(next.type) ? "text" : next.type }; }); return; }
    const fresh = put(createSource({ type: words.url ? "url" : "text", ...own, ...stored }));
    onChange((p) => ({ ...p, sources: [...(p.sources ?? []), fresh] })); setOpenKey(fresh.id);
  };
  const remove = (row) => {
    const n = citedBy(project, row.source.id), faces = portraitsFrom(project, row.source.id).map((p) => displayName(p) || "Unnamed");
    const says = [n && `${n === 1 ? "1 fact cites it; its citation goes" : `${n} facts cite it; their citations of it go`} too.`, faces.length && `It is the portrait of ${faces.join(", ")}; initials will be shown instead.`, row.work && "The work and its records stay in your evidence library."].filter(Boolean).join(" ");
    if (says && !window.confirm(`Remove “${row.words.title}” from this project? ${says}`)) return;
    onChange((p) => removeSource(p, row.source.id)); setOpenKey(null);
  };
  const add = (row) => { const s = sourceOfWork(row, createSource); onChange((p) => (p.sources.some((x) => x.id === s.id) ? p : { ...p, sources: [...p.sources, s] })); setOpenKey(s.id); };
  const join = (a, b, words) => run(async () => {
    const out = await joinRows({ library, loadBlob: (k) => storage.loadBlob(k), project, a, b, words });
    if (latest.current !== project) throw new Error("The project changed meanwhile. Look at the pair again.");
    onChange(() => out.project); setJoined({ ...out.done, title: words.title }); setTick((t) => t + 1); setOpenKey((a.source ?? b.source)?.id ?? a.key);
  });
  const undo = () => run(async () => { const back = await undoJoin({ library, project, done: joined }); onChange(() => back); setJoined(null); setTick((t) => t + 1); });
  const readFile = (row) => run(async () => {
    const r = await linkProjectSourceToLibrary({ library, loadBlob: (k) => storage.loadBlob(k), project, sourceId: row.source.id });
    if (!r.copyId) throw new Error(r.warnings.join("; ") || "The file could not be read.");
    setSource(row.source.id, (s) => ({ ...s, ...r.patch })); onOpenDocuments?.({ section: "documents" });
  });
  const sharedWith = async (workId) => {
    const out = [], works = new Map((read.snapshot?.sources ?? []).map((s) => [s.id, s]));   // a project not opened since a join names the old one
    for (const { id, name } of await storage.listProjects()) if (id !== project.id && ((await storage.loadProject(id))?.sources ?? []).some((s) => s.librarySourceId && followJoined(works, s.librarySourceId)?.id === workId)) out.push(name);
    return out;
  };

  const kinds = [...new Set(rows.filter((r) => f.all || r.mine).map(kindOf))].sort(), mine = rows.filter((r) => r.mine).length;
  const change = (patch) => { setF({ ...f, ...patch }); setShown(PAGE); };
  return (
    <div data-testid="sources-page" role="main" aria-label="Sources" style={{ flex: 1, minHeight: 0, overflowY: "auto", background: C.paperHi }}>
      <style>{CSS}</style>
      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "14px 18px 60px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
          <button style={btnStyle(false)} onClick={onClose}>‹ Back to the timeline</button><span style={{ flex: 1 }} />
          <button style={btnStyle(true)} onClick={() => setForm({ row: null })}>Add a source…</button>
        </div>
        <h1 style={{ font: "700 27px/1.15 Fraunces, Georgia, serif", color: C.ink, margin: "0 0 10px" }}>Sources</h1>
        {error && <div role="alert" style={{ ...small, color: C.focus, border: `1px solid ${C.focus}`, borderRadius: 3, padding: "6px 10px", marginBottom: 10 }}>{error}</div>}
        {joined && canUndo(project, joined) && <div role="status" style={{ ...small, color: C.ink, marginBottom: 10 }}>Joined as “{joined.title}”. <button style={mini} disabled={busy} onClick={undo}>Undo</button></div>}
        {!read ? <div style={small}>Reading your sources…</div> : <>
          <SamePairs pairs={pairs} library={library} busy={busy} onJoin={join} onApart={(a, b) => onChange((p) => notTheSame(p, a, b))} />
          <div className={`sources-columns${open ? " has-open" : ""}`}>
            <div className="sources-list" style={{ minWidth: 0 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                <input type="search" aria-label="Search sources" placeholder="Title, archive, reference, file…" value={f.text} onChange={(e) => change({ text: e.target.value })} style={{ ...input, flex: "1 1 170px", minWidth: 0 }} />
                <select aria-label="Kind of source" value={f.kind} onChange={(e) => change({ kind: e.target.value })} style={input}><option value="">every kind</option>{kinds.map((k) => <option key={k} value={k}>{KIND_WORDS[k] ?? k}</option>)}</select>
                <select aria-label="Which sources" value={f.show} onChange={(e) => change({ show: e.target.value })} style={input}><option value="">all</option><option value="verified">verified</option><option value="uncited">nothing rests on it</option><option value="files">with files</option></select>
              </div>
              {library && <label style={{ ...small, display: "block", marginBottom: 8 }}><input type="checkbox" checked={f.all} onChange={(e) => change({ all: e.target.checked })} /> All my works, also those this project does not use{rows.length > mine ? ` (${rows.length - mine})` : ""}</label>}
              {!list.length && <div style={{ ...small, padding: "10px 0" }}>{!mine && !f.all ? "No sources yet. Add a register, a letter, a photo or a web page your facts rest on." : "No source like that."}</div>}
              <div role="list" aria-label="Sources">
                {list.slice(0, shown).map((r) => (
                  <div role="listitem" key={r.key}><button className="source-row" aria-current={open === r} onClick={() => setOpenKey(r.key)}>
                    <span style={{ display: "block", font: "600 13.5px Fraunces, Georgia, serif", color: C.ink }}>{r.words.title}</span>
                    <span style={{ ...small, display: "block" }}>{[KIND_WORDS[kindOf(r)] ?? kindOf(r), r.words.date, r.words.repository, referenceOf(r.words.callNumber)].filter(Boolean).join(" · ")}</span>
                    <span style={{ ...small, display: "block" }}>{[r.cited && `cited by ${plural(r.cited, "fact")}`, r.records && plural(r.records, "accepted record"), r.files.length && plural(r.files.length, "file"), r.source?.verified && "✓ verified", !r.mine && "not used here"].filter(Boolean).join(" · ") || "nothing rests on it yet"}{r.differ.length > 0 && <span style={{ color: C.rel[1] }}> · worded differently in the library</span>}</span>
                  </button></div>))}
              </div>
              {list.length > shown && <button style={mini} onClick={() => setShown((n) => n + PAGE)}>Show more ({list.length - shown})</button>}
            </div>
            <div className="sources-detail">
              {open ? <><button className="sources-back" style={btnStyle(false)} onClick={() => setOpenKey(null)}>‹ All sources</button>
                <SourceDetail key={open.key} row={open} project={project} storage={storage} evidence={!!library && !!onOpenDocuments} busy={busy} onEdit={() => setForm({ row: open })} onRemove={() => remove(open)} onAdd={() => add(open)}
                  onVerify={() => setSource(open.source.id, (s) => ({ ...s, verified: !s.verified }))} onSettle={(words) => run(async () => { const put = await write(open, words); setSource(open.source.id, put); })}
                  onReadFile={() => readFile(open)} onOpenDocument={(copyId) => onOpenDocuments({ copyId })} onOpenPerson={onOpenPerson} /></>
                : <div style={small}>Choose a source to see its files and what rests on it.</div>}
            </div>
          </div></>}
      </div>
      {form && <SourceForm row={form.row} people={people ?? []} archives={[...new Set(rows.map((r) => r.words.repository).filter(Boolean))].sort()} sharedWith={form.row?.work ? () => sharedWith(form.row.work.id) : null} onSave={save} onClose={() => setForm(null)} />}
    </div>
  );
}
