import React, { useCallback, useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { idxIndex, entryKey, recordUrl, ATTRIBUTION, IDX_SITE } from "../../archives/idxIndex.js";
import { saveIndexEntries, savedEntries, savedRecordOf, readEntryFile, isIndexCopy } from "../../conclusions/indexRecords.js";
import { recordsOfPage, unlinkIndexEntry } from "../../evidence/index.js";
import { scanOfIndexRecord } from "../../conclusions/indexScans.js";
import { displayName } from "../../models/project.js";
import { searchName } from "../../resolve/indexMatch.js";
import RecordsTab from "./RecordsTab.jsx";
import { ScanAgreement } from "./ScanLink.jsx";
import { ReviewActions, ConfirmAll } from "./AssertionReview.jsx";

// Archives indexes (reviewer's choices, 2026-12-17): search the Arhivele Naționale name indexes through Stare Civilă
// IDX Finder, and save the entries you pick as records (their values proposed). Opened from the Evidence sidebar, from
// a person ("Find in Archives indexes": prefilled, Save and link) and for a saved entry (its values to review).

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const field = { font: "400 12px Archivo, sans-serif", padding: "3px 6px", border: `1px solid ${C.rule}`, borderRadius: 3, background: "#fff", color: C.ink };
const cell = { padding: "3px 6px", borderBottom: `1px solid ${C.rule}`, verticalAlign: "top", textAlign: "left" };
const EVENTS = [["", "any event"], ["b", "birth / baptism"], ["m", "marriage"], ["d", "death / burial"], ["o", "other"]];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const shownDate = (e) => (e.date && !String(e.date).startsWith("#") ? e.date : e.year || e.date || "");
const open = (url) => { if (url) window.open(url, "_blank", "noopener"); };

export function Attribution({ generatedAt = null, cutoff = null }) {
  return (
    <div data-testid="idx-attribution" style={{ ...small, marginTop: 10, paddingTop: 6, borderTop: `1px solid ${C.rule}` }}>
      {ATTRIBUTION} · the index via <a href={IDX_SITE} target="_blank" rel="noopener noreferrer">Stare Civilă IDX Finder</a>
      {generatedAt ? ` (index of ${String(generatedAt).slice(0, 10)})` : ""}. Values are shown exactly as printed in the Archives' IDX files; data for non-commercial use.
      {cutoff ? ` Entries after ${cutoff} (the last 100 years) are not published there.` : ""}
    </div>
  );
}

/** A saved index entry: the entry as printed, and its record's values to confirm, reject or correct. */
export function IndexEntryView({ library, storage, copyId, idx, onBack, onChanged = null, onOpenRecord = null }) {
  const [state, setState] = useState(null);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const copy = await library.copies.get(copyId);
    const [file, saved] = await Promise.all([readEntryFile({ storage, copy }), savedRecordOf(library, copy)]);
    const items = saved ? await recordsOfPage(library, saved.pageId) : [];
    const scan = saved?.record ? await scanOfIndexRecord(library, saved.record.id).catch(() => null) : null;
    setState({ copy, file, items, scan, recordId: saved?.record?.id ?? null });
  }, [library, storage, copyId]);
  useEffect(() => { load().catch((e) => setMessage(`Could not open it: ${e.message}`)); }, [load]);
  const done = async (msg) => { await load(); setMessage(msg); onChanged?.(); };
  if (!state) return <div style={small}>{message || "Opening…"}</div>;
  const e = state.file?.entry ?? {}, reg = state.file?.register;
  const rows = [["Name", e.name], ["Place", e.place], ["Event", e.event], ["Date", e.date || e.year], ["Act", e.act], ["Register page", e.page], ["Image", e.image],
    ["Register", reg ? `${reg.title} · ${reg.call} · ${reg.county} · ${reg.years}` : e.registerId]];
  return (
    <div data-testid="idx-entry">
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", marginBottom: 6 }}>
        <button style={mini} onClick={onBack}>← Archives indexes</button>
        <span style={{ font: "600 14px Archivo, sans-serif", color: C.ink }}>Index entry: {e.name}</span>
      </div>
      <table style={{ borderCollapse: "collapse", font: "400 12px Archivo, sans-serif", color: C.ink, marginBottom: 6 }}>
        <tbody>{rows.filter(([, v]) => v !== "" && v != null).map(([k, v]) => <tr key={k}><th style={{ ...cell, color: C.inkSoft, fontWeight: 500 }}>{k}</th><td style={cell}>{v}</td></tr>)}</tbody>
      </table>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        <button style={mini} onClick={() => open(state.file?.recordUrl ?? recordUrl(e.registerId))}>Open on the Archives site</button>
        <button style={mini} onClick={async () => { const u = await idx.imageLink(e).catch(() => null); if (u) open(u); else setMessage("Where this image is in the Archives' scans is not known; open it on the Archives site instead."); }}>Open the image</button>
      </div>
      {state.scan ? (
        <div data-testid="idx-scan" style={{ ...small, color: C.ink, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
          <span>Scan: the {state.scan.label}, read from the register page.</span>
          {onOpenRecord && state.scan.copyId && <button style={mini} onClick={() => onOpenRecord({ copyId: state.scan.copyId, pageId: state.scan.pageId, regionId: state.scan.regionId })}>Show page</button>}
          <button style={mini} onClick={async () => { try { await unlinkIndexEntry({ library, indexRecordId: state.recordId }); await done("Unlinked from its scan (the earlier link is kept in its history)."); } catch (err) { setMessage(`Not unlinked: ${err.message}`); } }}>Unlink</button>
        </div>
      ) : null}
      {state.scan ? (
        <ScanAgreement library={library} indexRecordId={state.recordId} onDone={done} version={state} />
      ) : <div style={small}>Its values are read from the index, not from the register: confirm them against the image when you can. When you add the scan of its register page, the page offers to link the two.</div>}
      {message && <div data-testid="idx-entry-status" style={{ ...small, color: C.ink }}>{message}</div>}
      <RecordsTab items={state.items} onSelectRegion={() => {}}
        renderActions={(a) => <ReviewActions library={library} assertion={a} onDone={done} />}
        renderRecordActions={(item) => <ConfirmAll library={library} item={item} onDone={done} />} />
      <Attribution />
    </div>
  );
}

/**
 * @param {{ library, storage, project?, onProjectChange?, personId?: string, openCopyId?: string, idx?, onSaved?: () => void }} props
 *   personId: opened from a person (prefilled; Save and link); openCopyId: open that saved entry; idx: the index (tests)
 */
export default function ArchivesSection({ library, storage, project = null, onProjectChange = null, personId = null, openCopyId = null, idx: injected = null, onSaved = null, onOpenRecord = null }) {
  const idx = useMemo(() => injected ?? idxIndex(), [injected]);
  const person = personId ? (project?.people ?? []).find((p) => p.id === personId) ?? null : null;
  const [form, setForm] = useState({ name: "", place: "", county: "", event: "", yearFrom: "", yearTo: "" });
  const [counties, setCounties] = useState([]);
  const [result, setResult] = useState(null);       // { entries, total, more, generatedAt, privacyCutoffYear }
  const [saved, setSaved] = useState(new Map());    // entryKey → saved record
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [viewing, setViewing] = useState(openCopyId);
  const [savedCopies, setSavedCopies] = useState([]);
  useEffect(() => { setViewing(openCopyId); }, [openCopyId]);

  const loadSaved = useCallback(async () => {
    const copies = (await library.copies.listCurrent()).filter(isIndexCopy);
    const out = [];
    for (const c of copies) { const s = await savedRecordOf(library, c); if (s?.record) out.push({ copy: c, record: s.record, name: s.item?.personas?.[0]?.persona.nameAsWritten ?? "" }); }
    setSavedCopies(out.sort((a, b) => a.name.localeCompare(b.name)));
  }, [library]);
  useEffect(() => { loadSaved().catch(() => {}); }, [loadSaved, viewing]);
  useEffect(() => { idx.catalogue().then((c) => setCounties(c.counties.map((x) => x.name).sort((a, b) => a.localeCompare(b)))).catch(() => {}); }, [idx]);

  const search = useCallback(async (q) => {
    setBusy("Searching the Archives index…"); setMessage(""); setPicked(new Set());
    try {
      const r = await idx.search({ ...q, yearFrom: Number(q.yearFrom) || null, yearTo: Number(q.yearTo) || null });
      setResult(r);
      setSaved(await savedEntries(library, r.entries));
      setMessage(r.total ? `${plural(r.total, "entry", "entries")}${r.total > r.entries.length ? `, the first ${r.entries.length} shown` : ""}${r.more ? `; ${r.more} more registers have this place: add a name or years to narrow` : ""}.` : "No entries found.");
    } catch (e) { setResult(null); setMessage(e.message); }
    setBusy("");
  }, [idx, library]);

  // opened from a person: the name, years around birth and death, the county of their place
  useEffect(() => {
    if (!person) return;
    let live = true;
    (async () => {
      const b = person.birth?.year ?? null, d = person.death?.year ?? null;
      // the counties of their places: one, or both when born in one county and died in another (PR #44 review, b)
      const places = [person.birth?.place, person.death?.place].filter(Boolean);
      const found = new Set((await Promise.all(places.map((pl) => idx.countyOfPlace(pl).catch(() => "")))).filter(Boolean));
      const county = [...found].sort((a, b) => a.localeCompare(b)).join("|");
      const from = b ?? (d != null ? d - 80 : null), to = d ?? (b != null ? b + 80 : null);   // ±5 years around the life
      const q = { name: searchName(displayName(person)), place: "", county, event: "", yearFrom: from != null ? String(from - 5) : "", yearTo: to != null ? String(to + 5) : "" };
      if (!live) return;
      setForm(q);
      search(q);
    })();
    return () => { live = false; };
  }, [personId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (entries, link) => {
    setBusy("Saving…");
    try {
      const r = await saveIndexEntries({ library, storage, project, entries, linkTo: link ? personId : null, generatedAt: result?.generatedAt ?? null });
      if (r.project && r.project !== project) await onProjectChange?.(() => r.project);
      setSaved(await savedEntries(library, result?.entries ?? entries));
      setPicked(new Set());
      await loadSaved();
      const fresh = r.saved.filter((s) => !s.already).length, already = r.saved.length - fresh;
      setMessage([
        fresh ? `Saved ${plural(fresh, "index entry", "index entries")}; ${fresh === 1 ? "its" : "their"} values are proposed: review ${fresh === 1 ? "it" : "them"} in To review.` : "",
        already ? `${plural(already, "entry was", "entries were")} saved before.` : "",
        r.linked ? `Proposed for ${displayName(person)} in Matches (${plural(r.linked, "candidate", "candidates")}); accept ${r.linked === 1 ? "it" : "them"} there.` : "",
      ].filter(Boolean).join(" "));
      onSaved?.();
    } catch (e) { setMessage(`Not saved: ${e.message}`); }
    setBusy("");
  };

  if (viewing) return <IndexEntryView library={library} storage={storage} copyId={viewing} idx={idx} onBack={() => setViewing(null)} onChanged={onSaved} onOpenRecord={onOpenRecord} />;

  const set = (k) => (ev) => setForm((f) => ({ ...f, [k]: ev.target.value }));
  const entries = result?.entries ?? [];
  const pickedEntries = entries.filter((e) => picked.has(entryKey(e)) && !saved.has(entryKey(e)));
  const flip = (k) => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div data-testid="archives-section">
      <div style={{ font: "600 16px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Archives indexes</div>
      <div style={{ ...small, marginBottom: 8 }}>
        The name indexes (IDX) the National Archives of Romania publish for civil and parish registers, searched through Stare Civilă IDX Finder. Save an entry as a lead: its values are proposed until you confirm them, and it can be matched to people in your tree.
        {person && <> Searching for <b style={{ color: C.ink }}>{displayName(person)}</b>: <b>Save and link</b> also proposes the entry for them in Matches.</>}
      </div>
      <form onSubmit={(ev) => { ev.preventDefault(); search(form); }} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
        <input aria-label="Name" placeholder="Name" value={form.name} onChange={set("name")} style={{ ...field, minWidth: 180 }} />
        <input aria-label="Place" placeholder="Place" value={form.place} onChange={set("place")} style={{ ...field, width: 130 }} />
        <select aria-label="County" value={form.county} onChange={set("county")} style={field}>
          <option value="">all counties</option>
          {form.county.includes("|") && <option value={form.county}>{form.county.split("|").join(" or ")}</option>}
          {counties.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Event" value={form.event} onChange={set("event")} style={field}>{EVENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <input aria-label="From year" placeholder="from" value={form.yearFrom} onChange={set("yearFrom")} style={{ ...field, width: 56 }} />
        <input aria-label="To year" placeholder="to" value={form.yearTo} onChange={set("yearTo")} style={{ ...field, width: 56 }} />
        <button type="submit" style={btnStyle(true)} disabled={!!busy}>Search</button>
      </form>
      <div data-testid="archives-status" role="status" style={{ ...small, color: C.ink, minHeight: 16 }}>{busy || message}</div>
      {!busy && result?.placeNames?.length > 1 && <div data-testid="place-names" style={small}>Also searched as: {result.placeNames.slice(1, 6).join(", ")}{result.placeNames.length > 6 ? ` and ${result.placeNames.length - 6} more` : ""} (the settlement's other names, in its county).</div>}
      {entries.length > 0 && <>
        <div style={{ display: "flex", gap: 6, margin: "4px 0" }}>
          <button style={mini} disabled={!pickedEntries.length || !!busy} onClick={() => save(pickedEntries, false)}>Save selected ({pickedEntries.length})</button>
          {person && <button style={mini} disabled={!pickedEntries.length || !!busy} onClick={() => save(pickedEntries, true)}>Save and link selected</button>}
        </div>
        <div style={{ overflowX: "auto" }}>
          <table data-testid="archives-results" style={{ borderCollapse: "collapse", font: "400 12px Archivo, sans-serif", color: C.ink, width: "100%" }}>
            <thead><tr>{["", "Name", "Place", "Event", "Date", "Act", "Page", "Image", "Register", ""].map((h, i) => <th key={i} style={{ ...cell, color: C.inkSoft, fontWeight: 500 }}>{h}</th>)}</tr></thead>
            <tbody>{entries.map((e) => {
              const k = entryKey(e), s = saved.get(k);
              return (
                <tr key={k} data-testid="archives-entry">
                  <td style={cell}>{!s && <input type="checkbox" aria-label={`Select ${e.name} ${shownDate(e)}`} checked={picked.has(k)} onChange={() => flip(k)} />}</td>
                  <td style={cell}>{e.name}</td><td style={cell}>{e.place}</td><td style={cell}>{e.event}</td><td style={cell}>{shownDate(e)}</td>
                  <td style={cell}>{e.act}</td><td style={cell}>{e.page}</td>
                  <td style={cell}><button style={{ ...mini, border: "none", textDecoration: "underline", padding: 0 }} title="Open the image in the Archives' viewer" onClick={async () => { const u = await idx.imageLink(e).catch(() => null); if (u) open(u); else setMessage("Where this image is in the Archives' scans is not known; open the register instead."); }}>{e.image}</button></td>
                  <td style={cell}><a href={recordUrl(e.registerId)} target="_blank" rel="noopener noreferrer" title={e.register?.title ?? ""}>{e.register ? `${e.register.call}` : e.registerId}</a><div style={small}>{e.register ? `${e.register.county} · ${e.register.years}` : ""}</div></td>
                  <td style={{ ...cell, whiteSpace: "nowrap" }}>
                    {s ? <><span style={small}>Saved </span><button style={mini} onClick={() => setViewing(s.copy.id)}>Open</button></>
                      : <><button style={mini} disabled={!!busy} onClick={() => save([e], false)}>Save</button>{person && <> <button style={mini} disabled={!!busy} onClick={() => save([e], true)}>Save and link</button></>}</>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </>}
      {savedCopies.length > 0 && (
        <details data-testid="saved-index-entries" style={{ ...small, marginTop: 10 }}>
          <summary style={{ cursor: "pointer" }}>Saved index entries ({savedCopies.length})</summary>
          {savedCopies.map((s) => (
            <div key={s.copy.id} style={{ display: "flex", gap: 6, alignItems: "center", margin: "3px 0" }}>
              <span style={{ color: C.ink }}>{s.name}</span><span>{s.record.kind}{s.record.event ? ` · ${String(s.record.event.asWritten || "")}` : ""}</span>
              <button style={mini} onClick={() => setViewing(s.copy.id)}>Open</button>
            </div>
          ))}
        </details>
      )}
      <Attribution generatedAt={result?.generatedAt} cutoff={result?.privacyCutoffYear} />
    </div>
  );
}
