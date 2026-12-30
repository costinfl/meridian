import { isFindingCopy } from "../../conclusions/findingRecords.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { SOURCE_KINDS } from "../../evidence/repositories/sourceStore.js";
import { createSearchClient } from "../../workers/searchClient.js";
import { PageCrop } from "./AssertionReview.jsx";
import { doubtfulCountOf } from "../../ingest/pipeline.js";
import LatinHint from "./LatinHint.jsx";
import OldLetters from "./OldLetters.jsx";
import { projectPassages } from "../../search/passages.js";
import { MEANING_MODEL_MB, MEANING_MODEL_HOST } from "../../workers/embedder.js";

export const MEANING_SETTING = "semanticSearch";   // device-local: { on } (not in the project or bundles)

// Search (P7.T4): find words and names in everything read so far (page text, modern readings, values in
// records), with Romanian folding, name variants and sound-alike names. Proposed values are found and marked;
// rejected ones never are. The index lives in this browser and is brought up to date when the section opens.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mono = { font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px", boxSizing: "border-box" };
const badge = (color) => ({ font: "600 10px Archivo, sans-serif", color, border: `1px solid ${color}`, borderRadius: 8, padding: "0 6px", whiteSpace: "nowrap" });
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "never");
const int = (v) => (String(v).trim() === "" ? undefined : Number.isInteger(Number(v)) ? Number(v) : undefined);

/** How many doubtful words the hit's page still has (words OCR was unsure of, not changed yet); nothing when none. */
export function DoubtfulBadge({ library, pageId }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    (async () => {
      const page = await library.pages.getPage(pageId);
      const d = page ? await doubtfulCountOf({ library, page }) : null;
      if (live) setCount(d?.count ?? 0);
    })().catch(() => {});
    return () => { live = false; };
  }, [library, pageId]);
  if (!count) return null;
  return <span data-testid="hit-doubtful" style={badge("#7a5410")} title="Words on this page that OCR was unsure of (under 60%) and that you have not changed yet">{count === 1 ? "1 doubtful word" : `${count} doubtful words`}</span>;
}

/** A crop of the hit's region from the cached page image (nothing if the page was never drawn). */
export function HitCrop({ library, hit }) {
  const [img, setImg] = useState(null), [found, setFound] = useState(false);   // found: words of a research agent, no picture
  useEffect(() => {
    let url = null, live = true;
    (async () => {
      const page = await library.pages.getPage(hit.pageId).catch(() => null), rotation = page?.rotation ?? 0;   // the crop is turned like the page
      for (const v of ["max2000", "max1600"]) {
        const c = await library.pageCache.get(hit.pageId, v);
        if (c && live) { url = URL.createObjectURL(new Blob([c.bytes], { type: c.mimeType })); setImg({ url, width: c.width, height: c.height, rotation }); return; }
      }
      if (page && isFindingCopy(await library.copies.get(page.copyId)) && live) setFound(true);
    })().catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [library, hit.pageId]);
  if (found) return <div data-testid="finding-crop" style={{ width: 150, boxSizing: "border-box", flexShrink: 0, padding: 6, border: `1px solid ${C.rule}`, borderRadius: 2, font: "400 11px Archivo, sans-serif", color: C.inkSoft }}>Words of a research agent, not checked.</div>;
  if (!img || !hit.box) return <div style={{ width: 150, height: 60, flexShrink: 0, background: C.paper, border: `1px solid ${C.rule}`, borderRadius: 2 }} />;
  return <PageCrop data-testid="hit-crop" aria-label="Where it was found" url={img.url} box={hit.box} pageWidth={img.width} pageHeight={img.height} width={150} rotation={img.rotation} />;
}

const NOTE_KIND_WORDS = { event: "event note", period: "role note", group: "group note", birth: "birth note", death: "death note", annotation: "note", era: "era note", proof: "proof note", source: "project source" };
const mb = (n) => `${Math.round(n / 1e6)} MB`;

/** What search by meaning is doing, in words. */
function meaningLine(m) {
  if (m.progress?.stage === "model") return m.progress.total ? `Downloading the model… ${mb(m.progress.loaded)} of ${mb(m.progress.total)}` : "Loading the model…";
  if (m.progress?.stage === "passages") return m.progress.total ? `Reading by meaning: ${m.progress.done.toLocaleString()} of ${m.progress.total.toLocaleString()} passages` : "Reading by meaning…";
  return "Loading the model…";
}

/** One "similar in meaning" result (a region of a page, a library source, or a note of the project). */
function MeaningHit({ library, h, onOpen, onOpenSource, onOpenNote }) {
  const region = h.passageKind === "text" || h.passageKind === "record";
  const open = () => (region ? onOpen?.(h) : h.passageKind === "source" ? onOpenSource?.(h.sourceId) : h.open && onOpenNote?.(h.open));
  const title = region ? (h.sourceTitle || h.fileName) : h.passageKind === "source" ? h.sourceTitle : h.label;
  return (
    <li data-testid="meaning-hit" style={{ display: "flex", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.ruleFaint}`, cursor: "pointer" }}
      onClick={open} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && open()} aria-label={`Open ${title}`}>
      {region ? <HitCrop library={library} hit={h} /> : null}
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ font: "600 12px Archivo, sans-serif", color: C.ink }}>
          {title}{region ? <span style={mono}> · page {h.pageIndex + 1}{h.pageLabel ? ` (${h.pageLabel})` : ""}{h.passageKind === "record" ? " · record" : ""}</span>
            : <span style={mono}> · {h.passageKind === "source" ? "library source" : NOTE_KIND_WORDS[h.noteKind] ?? "note"}{h.year != null ? ` · ${h.year}` : ""}</span>}
        </div>
        <div data-testid="hit-snippet" style={{ font: "400 13px/1.5 Fraunces, Georgia, serif", color: C.ink, margin: "2px 0" }}>{h.snippet.map((x) => x.text).join("")}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 2 }}>
          <span style={badge(C.slate)}>similar in meaning</span>
          <span data-testid="closeness" title={`Closeness ${h.score.toFixed(2)}`} style={{ display: "inline-block", width: 44, height: 5, background: C.ruleFaint, borderRadius: 3 }}>
            <span style={{ display: "block", width: `${Math.round(8 + 92 * h.closeness)}%`, height: "100%", background: C.slate, borderRadius: 3 }} />
          </span>
          {h.undated && <span style={badge(C.inkSoft)}>undated</span>}
        </div>
      </div>
    </li>
  );
}

/**
 * @param {{ library, project, storage?, onOpen: (hit) => void, onOpenSource?: (librarySourceId) => void,
 *   onOpenNote?: (open) => void, client?: { call(op, args, opts) } }} props
 */
export default function SearchSection({ library, project, storage, onOpen, onOpenSource, onOpenNote, client: injected }) {
  const clientRef = useRef(null);
  const [status, setStatus] = useState(null);       // { docCount, builtAt, ... } | { error }
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  const [f, setF] = useState({ fromYear: "", toYear: "", place: "", kind: "", projectOnly: false, confirmedOnly: false, onlyDated: false });
  const [result, setResult] = useState(null);        // { hits, ms, placeNotFound } | { error }
  const projectSourceIds = useMemo(() => (project?.sources ?? []).map((s) => s.librarySourceId).filter(Boolean), [project]);
  // search by meaning: off until the researcher asks; then { on, ready, progress, error, asking, byMeaning }
  const [m, setM] = useState({ on: false, ready: false, asking: false, byMeaning: true });
  const notes = () => projectPassages(project);

  const client = () => (clientRef.current ??= injected ?? createSearchClient({ library }));
  // close the worker on unmount, and forget it, so a remount (React StrictMode in development) starts a new one
  useEffect(() => () => { if (!injected) { clientRef.current?.close(); clientRef.current = null; } }, [injected]);
  const call = async (label, op, args) => {
    setBusy(label);
    try { return await client().call(op, args); }
    finally { setBusy(""); }
  };
  const refresh = async (op = "update") => {
    try { setStatus(await call(op === "rebuild" ? "Rebuilding the index…" : "Updating the index…", op)); }
    catch (e) { setStatus({ error: e.message }); }
  };
  const prepare = async () => {
    setM((x) => ({ ...x, on: true, asking: false, error: null, progress: null, preparing: true }));
    try {
      const r = await client().call("meaningPrepare", { notes: notes() }, { onProgress: (progress) => setM((x) => ({ ...x, progress })) });
      setM((x) => ({ ...x, ready: true, preparing: false, progress: null, status: r }));
    } catch (e) { setM((x) => ({ ...x, preparing: false, progress: null, error: e.message })); }
  };
  const turnOn = async () => { await storage?.putSetting(MEANING_SETTING, { on: true }).catch(() => {}); prepare(); };
  const turnOff = async () => { await storage?.putSetting(MEANING_SETTING, { on: false }).catch(() => {}); setM((x) => ({ ...x, on: false })); };
  const forget = async () => {
    try { await client().call("meaningForget"); } catch { /* nothing stored */ }
    await storage?.putSetting(MEANING_SETTING, { on: false }).catch(() => {});
    setM({ on: false, ready: false, asking: false, byMeaning: true });
  };
  // opening (PR #53 review, a): the stored index at once, then the changes made since, while you can already search
  const [catchingUp, setCatchingUp] = useState(false);
  const open = async () => {
    try { setStatus(await call("Opening the index…", "ensure")); }
    catch (e) { setStatus({ error: e.message }); return; }
    setCatchingUp(true);
    try { setStatus(await client().call("update")); }
    catch (e) { setStatus({ error: e.message }); }
    finally { setCatchingUp(false); }
  };
  useEffect(() => {
    (async () => {
      await open();
      const setting = await storage?.getSetting(MEANING_SETTING).catch(() => null);
      if (setting?.on) prepare();
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const search = async (e) => {
    e?.preventDefault?.();
    if (!q.trim()) return;
    try {
      const r = await call("Searching…", "query", {
        q, fromYear: int(f.fromYear), toYear: int(f.toYear), place: f.place, sourceKinds: f.kind ? [f.kind] : [],
        sourceIds: f.projectOnly ? projectSourceIds : null, confirmedOnly: f.confirmedOnly, onlyDated: f.onlyDated, limit: 100,
        ...(m.on && m.ready && m.byMeaning ? { meaning: { notes: notes() } } : {}),
      });
      setResult(r);
    } catch (err) { setResult({ error: err.message }); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  return (
    <div data-testid="search-section">
      <div style={{ font: "700 13px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Search</div>
      <div style={small}>
        Finds words and names in everything read so far: page text, your modern readings and the values in records.
        Spelling with or without diacritics, name variants you paired, and names that sound alike (Daitch–Mokotoff) all match.
        Values not yet confirmed are found and marked <em>proposed</em>; rejected values never are.
      </div>

      <form onSubmit={search} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", margin: "10px 0 6px" }}>
        <input aria-label="Search for" placeholder="a name, a place, a word… e.g. Loti, Stefan Hariton" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...input, flex: "1 1 260px", fontSize: 13 }} autoFocus />
        <OldLetters />
        {m.on && m.ready && <label style={small} title="Also show passages close in meaning (after the word matches)"><input type="checkbox" checked={m.byMeaning} onChange={(e) => setM((x) => ({ ...x, byMeaning: e.target.checked }))} /> by meaning</label>}
        <button type="submit" style={{ ...btnStyle(true), padding: "3px 12px" }} disabled={!!busy || !q.trim()}>Search</button>
      </form>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", ...small }}>
        <label>Years <input aria-label="From year" placeholder="from" value={f.fromYear} onChange={set("fromYear")} style={{ ...input, width: 58 }} /> – <input aria-label="To year" placeholder="to" value={f.toYear} onChange={set("toYear")} style={{ ...input, width: 58 }} /></label>
        <label>Place <input aria-label="Place" placeholder="e.g. Prahova" value={f.place} onChange={set("place")} style={{ ...input, width: 120 }} /></label>
        <label>Source <select aria-label="Source kind" value={f.kind} onChange={set("kind")} style={input}><option value="">any kind</option>{SOURCE_KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
        <label title={projectSourceIds.length ? "" : "This project has no sources linked to the library yet"}><input type="checkbox" checked={f.projectOnly} onChange={set("projectOnly")} disabled={!projectSourceIds.length} /> only this project's sources</label>
        <label><input type="checkbox" checked={f.confirmedOnly} onChange={set("confirmedOnly")} /> confirmed only</label>
        <label title="With a year range, text with no known date is kept and marked undated; tick to leave it out"><input type="checkbox" checked={f.onlyDated} onChange={set("onlyDated")} /> only dated</label>
      </div>

      <div data-testid="index-status" style={{ ...mono, display: "flex", gap: 8, alignItems: "center", margin: "8px 0" }}>
        {busy ? <span>{busy}</span> : status?.error ? <span style={{ color: C.focus }}>Index error: {status.error}</span>
          : status ? <span>{status.docCount} {status.docCount === 1 ? "region" : "regions"} indexed · updated {when(status.builtAt)}{catchingUp && <span data-testid="index-catching-up"> · adding the latest changes…</span>}</span> : <span>Preparing the index…</span>}
        <button style={mini} disabled={!!busy || catchingUp} onClick={() => refresh("rebuild")} title="Build the index again from all documents (it is also kept up to date automatically)">Rebuild index</button>
      </div>

      <div data-testid="meaning-controls" style={{ ...small, margin: "0 0 8px" }}>
        {!m.on && !m.asking && <>
          <button style={mini} onClick={() => setM((x) => ({ ...x, asking: true }))}>Search by meaning…</button>{" "}
          also finds passages close in meaning, in other words or another language (<em>died of cholera</em> finds <em>a murit de holeră</em>).
        </>}
        {!m.on && m.asking && (
          <div role="dialog" aria-label="Search by meaning" style={{ border: `1px solid ${C.rule}`, borderRadius: 3, padding: "6px 8px", background: C.paper }}>
            Search by meaning needs a language model in this browser. It is downloaded once, <strong>about {MEANING_MODEL_MB} MB</strong> from {MEANING_MODEL_HOST}, and kept in this browser;
            then everything read so far is read by meaning, here, which can take a while the first time. Your documents and searches never leave this browser.
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <button style={{ ...btnStyle(true), padding: "2px 10px", fontSize: 11 }} onClick={turnOn}>Download and turn on</button>
              <button style={mini} onClick={() => setM((x) => ({ ...x, asking: false }))}>Cancel</button>
            </div>
          </div>
        )}
        {m.on && <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span data-testid="meaning-status">{m.error ? <span style={{ color: C.focus }}>Search by meaning failed: {m.error}</span>
            : m.preparing ? meaningLine(m) : m.ready ? `Search by meaning on · ${(m.status?.embedded ?? 0).toLocaleString()} passages` : "Search by meaning…"}</span>
          {m.error && <button style={mini} onClick={prepare}>Try again</button>}
          <button style={mini} onClick={turnOff} title="Stop searching by meaning in this browser (the model stays downloaded)">Turn off</button>
          <button style={mini} onClick={forget} title="Turn off and delete the downloaded model and the passages read by meaning">Forget the model</button>
        </span>}
      </div>

      {result?.error && <div role="alert" style={{ ...small, color: C.focus }}>Search failed: {result.error}</div>}
      {result?.placeNotFound && <div role="status" style={small}>No place with that name in the library.</div>}
      {result?.hits && (
        <div data-testid="search-results">
          <div role="status" style={{ ...small, marginBottom: 6 }}>{result.hits.length === 0 ? (result.meaningHits?.length ? "No word matches." : "Nothing found.") : `${result.hits.length} result${result.hits.length === 1 ? "" : "s"}${result.hits.length >= 100 ? " (first 100)" : ""}${result.hits.some((h) => h.undated) ? ` (${result.hits.filter((h) => h.undated).length} undated, kept because no date is known)` : ""}`}</div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {result.hits.map((h) => (
              <li key={h.id} data-testid="search-hit" style={{ display: "flex", gap: 10, padding: "8px 0", borderTop: `1px solid ${C.ruleFaint}`, cursor: "pointer" }}
                onClick={() => onOpen?.(h)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen?.(h)}
                aria-label={`Open ${h.sourceTitle || h.fileName}, page ${h.pageIndex + 1}`}>
                <HitCrop library={library} hit={h} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ font: "600 12px Archivo, sans-serif", color: C.ink }}>
                    {h.sourceTitle || h.fileName} <span style={mono}>· page {h.pageIndex + 1}{h.pageLabel ? ` (${h.pageLabel})` : ""}{h.regionKind !== "page" ? ` · ${h.regionLabel || "box"}` : ""}</span>
                  </div>
                  <div data-testid="hit-snippet" style={{ font: "400 13px/1.5 Fraunces, Georgia, serif", color: C.ink, margin: "2px 0" }}>
                    {h.snippet.map((s, i) => (s.hit ? <mark key={i} style={{ background: "rgba(138,106,47,.25)", color: C.ink, padding: 0 }}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
                  </div>
                  <LatinHint block text={h.snippet.map((s) => s.text).join("")} />
                  {h.shownNames?.length > 0 && <div style={small}>People: {h.shownNames.join(", ")}<LatinHint text={h.shownNames.join(", ")} /></div>}
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 2 }}>
                    {h.reasons.map((r) => <span key={r} style={badge(C.slate)}>{r}</span>)}
                    {h.hasProposed && <span style={badge(C.rel[1])}>proposed values</span>}
                    {h.hasConfirmed && <span style={badge(C.rel[2])}>confirmed values</span>}
                    <DoubtfulBadge library={library} pageId={h.pageId} />
                    {h.undated && <span data-testid="hit-undated" style={badge(C.inkSoft)} title="No date is known for this text; it is kept under the year filter">undated</span>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {result.meaningHits?.length > 0 && <div data-testid="meaning-results" style={{ marginTop: 10 }}>
            <div style={{ font: "700 12px Archivo, sans-serif", color: C.ink }}>Similar in meaning ({result.meaningHits.length})</div>
            <div style={small}>Passages close in meaning to your search, best first. A hint where to look, not a reading: check the page.</div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {result.meaningHits.map((h) => <MeaningHit key={h.id} library={library} h={h} onOpen={onOpen} onOpenSource={onOpenSource} onOpenNote={onOpenNote} />)}
            </ul>
          </div>}
        </div>
      )}
    </div>
  );
}
