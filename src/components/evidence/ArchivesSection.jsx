import React, { useCallback, useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { idxIndex, entryKey, recordUrl, ATTRIBUTION, IDX_SITE } from "../../archives/idxIndex.js";
import { saveIndexEntries, savedEntries, savedRecordOf, readEntryFile, isIndexCopy, checkSavedEntries, savedIndexFiles, indexCheckState, recordIndexCheck } from "../../conclusions/indexRecords.js";
import { recordsOfPage, unlinkIndexEntry, withdrawalOf } from "../../evidence/index.js";
import WithdrawAsk, { RestoreAsk } from "./WithdrawRecord.jsx";
import { scanOfIndexRecord } from "../../conclusions/indexScans.js";
import { displayName } from "../../models/project.js";
import { searchName, aroundEntry, aroundPerson } from "../../resolve/indexMatch.js";
import { givenNameBook } from "../../resolve/givenNames.js";
import { getOwnGivenNames } from "../../conclusions/givenNames.js";
import { today } from "../../conclusions/researchLog.js";
import { useResearchLog } from "../research/ResearchList.jsx";
import SearchForm from "../research/SearchForm.jsx";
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
// onAround(file): "Search around it" (part C): the entry's family in the same place and years
export function IndexEntryView({ library, storage, copyId, idx, onBack, onChanged = null, onOpenRecord = null, onAround = null }) {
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
        {onAround && state.file?.entry && <button style={mini} title="The same surname in the same place, from 25 years before to 60 after: brothers and sisters, the parents' deaths, marriages"
          onClick={() => onAround(state.file)}>Search around it</button>}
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

/** A search of the index as an entry of the research log, for the researcher to check and save. */
export function indexLogEntry(q, r, personId = null) {
  const [from, to] = [Number(q.yearFrom) || null, Number(q.yearTo) || null], cutoff = r.privacyCutoffYear, late = cutoff && (to == null || to > cutoff);
  return {
    where: "National Archives name indexes (IDX)", personIds: personId ? [personId] : [], yearFrom: from ?? "", yearTo: to ?? "", lookedAt: today(),
    lookedFor: [q.name, EVENTS.find(([v]) => v && v === q.event)?.[1], q.place, q.county && q.county.split("|").join(" or ")].filter(Boolean).join(", "),
    // namesakes are not a find, and registers not read are not nothing: then the researcher says it
    result: r.total || r.more ? "" : "nothing",
    note: [r.generatedAt && `Index of ${String(r.generatedAt).slice(0, 10)}.`, r.total > 0 && `${plural(r.total, "entry", "entries")} listed.`, r.more > 0 && `${plural(r.more, "register", "registers")} of this place not read.`, late && `Nothing after ${cutoff} is in the index.`].filter(Boolean).join(" "),
    origin: "archives-index",
  };
}

/**
 * @param {{ library, storage, project?, onProjectChange?, personId?: string, openCopyId?: string, idx?, onSaved?: () => void }} props
 *   personId: opened from a person (prefilled; Save and link); openCopyId: open that saved entry; idx: the index (tests)
 */
export default function ArchivesSection({ library, storage, project = null, onProjectChange = null, personId = null, around: aroundThem = false, openCopyId = null, idx: injected = null, onSaved = null, onOpenRecord = null }) {
  const idx = useMemo(() => injected ?? idxIndex(), [injected]);
  const person = personId ? (project?.people ?? []).find((p) => p.id === personId) ?? null : null;
  const [form, setForm] = useState({ name: "", place: "", county: "", event: "", yearFrom: "", yearTo: "" });
  const [counties, setCounties] = useState([]);
  const [result, setResult] = useState(null);       // { entries, total, more, generatedAt, privacyCutoffYear }
  const [saved, setSaved] = useState(new Map());    // entryKey → saved record
  const [logging, setLogging] = useState(null);     // the search shown, being logged: { q, open }
  const log = useResearchLog(project, onProjectChange);
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [viewing, setViewing] = useState(openCopyId);
  const [savedCopies, setSavedCopies] = useState([]);
  const [indexCopies, setIndexCopies] = useState(0);
  const [withdrawnCopies, setWithdrawnCopies] = useState([]);
  const [restoring, setRestoring] = useState(null);   // the copy id whose Restore… question is open
  const [around, setAround] = useState(null);
  // saved entries against the index (part C): null, { asking: registers }, { busy }, or the result of checkSavedEntries
  const [check, setCheck] = useState(null);
  const [indexDate, setIndexDate] = useState(null);   // the index's generated_at, for "updated since your last check"       // { key, lead }: searching around a saved entry (part C)
  useEffect(() => { setViewing(openCopyId); }, [openCopyId]);

  const loadSaved = useCallback(async () => {
    const copies = (await library.copies.listCurrent()).filter(isIndexCopy);
    const out = [];
    const gone = [];   // withdrawn (small fixes, 2026-12-18): listed apart, with Restore…
    for (const c of copies) {
      const s = await savedRecordOf(library, c);
      if (s?.record) { out.push({ copy: c, record: s.record, name: s.item?.personas?.[0]?.persona.nameAsWritten ?? "" }); continue; }
      const [w] = s?.pageId ? await recordsOfPage(library, s.pageId, { withdrawn: true }) : [];
      if (!w?.record) continue;
      const mark = await withdrawalOf(library, w.record.id);
      gone.push({ copy: c, record: w.record, name: w.personas?.[0]?.persona.nameAsWritten ?? "", reason: mark?.normalizedValue?.reason ?? "", at: mark?.createdAt ?? null });
    }
    setSavedCopies(out.sort((a, b) => a.name.localeCompare(b.name)));
    setWithdrawnCopies(gone.sort((a, b) => a.name.localeCompare(b.name)));
    setIndexCopies(copies.length);   // withdrawn ones too: Check against the index can restore them (PR #47 review, b)
  }, [library]);
  useEffect(() => { loadSaved().catch(() => {}); }, [loadSaved, viewing]);
  useEffect(() => { idx.manifest().then((m) => setIndexDate(m.generated_at ?? null)).catch(() => {}); }, [idx]);
  useEffect(() => { idx.catalogue().then((c) => setCounties(c.counties.map((x) => x.name).sort((a, b) => a.localeCompare(b)))).catch(() => {}); }, [idx]);

  const search = useCallback(async (q, lead = "") => {
    setBusy("Searching the Archives index…"); setMessage(""); setPicked(new Set()); setLogging(null);
    try {
      const r = await idx.search({ ...q, yearFrom: Number(q.yearFrom) || null, yearTo: Number(q.yearTo) || null });
      setResult(r); setLogging({ q, open: false });
      setSaved(await savedEntries(library, r.entries));
      setMessage(lead + (r.total ? `${plural(r.total, "entry", "entries")}${r.total > r.entries.length ? `, the first ${r.entries.length} shown` : ""}${r.more ? `; ${r.more} more registers have this place: add a name or years to narrow` : ""}.` : "No entries found."));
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
      // Search around them (PR #47 review, a): their surname, around their life
      const fam = aroundThem ? aroundPerson(person, displayName, county, givenNameBook(await getOwnGivenNames(storage))) : null;
      const q = fam ?? { name: searchName(displayName(person)), place: "", county, event: "", yearFrom: from != null ? String(from - 5) : "", yearTo: to != null ? String(to + 5) : "" };
      if (!live) return;
      setForm(q);
      search(q, fam ? `Around ${displayName(person)}: ${fam.name}${county ? ` in ${county.split("|").join(" or ")}` : ""}, ${fam.yearFrom}–${fam.yearTo}. ` : "");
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

  // the entry's family: its surname in its place, its register's county, the years around it
  const searchAround = async (file) => {
    const e = file.entry;
    const q = aroundEntry(e, file.register?.county ?? "", givenNameBook(await getOwnGivenNames(storage)));
    const { year, ...fields } = q;
    const lead = `Around ${e.name}${year ? ` (${year})` : ""}: ${q.name}${q.place ? ` in ${q.place}` : ""}${q.yearFrom ? `, ${q.yearFrom}–${q.yearTo}` : ""}. `;
    setAround({ key: entryKey(e) });
    setViewing(null);
    setForm(fields);
    search(fields, lead);
  };

  const askCheck = async () => {
    const files = await savedIndexFiles({ library, storage });   // withdrawn ones too: they can be restored
    setCheck({ asking: new Set(files.map((f) => f.entry.registerId)).size, entries: files.length });
  };
  const runCheck = async () => {
    setCheck({ busy: "Reading the index…" });
    try {
      const r = await checkSavedEntries({ library, storage, idx, onProgress: (i, n) => setCheck({ busy: `Reading register ${i} of ${n}…` }) });
      setCheck(r);
      if (project && onProjectChange) await onProjectChange((latest) => recordIndexCheck(latest, r.generatedAt));
    } catch (e) { setCheck({ error: `Not checked: ${e.message}` }); }
  };
  const saveNewRow = async (c) => {
    await save([c.now], false);
    setCheck((x) => ({ ...x, changed: x.changed.map((y) => (y === c ? { ...y, savedNew: true } : y)) }));
  };
  const markGone = (c, patch) => setCheck((x) => ({ ...x, gone: x.gone.map((y) => (y.copy.id === c.copy.id ? { ...y, ...patch } : y)) }));
  const last = indexCheckState(project);

  if (viewing) return <IndexEntryView library={library} storage={storage} copyId={viewing} idx={idx} onBack={() => setViewing(null)} onChanged={onSaved} onOpenRecord={onOpenRecord} onAround={searchAround} />;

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
      <form onSubmit={(ev) => { ev.preventDefault(); setAround(null); search(form); }} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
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
      {!busy && result && logging && project?.people && onProjectChange && (logging.open
        ? <SearchForm project={project} preset={indexLogEntry(logging.q, result, person?.id)} onCancel={() => setLogging({ ...logging, open: false })} onSave={(f) => { log.put("searches", f, "Added to the research log."); setLogging(null); }} />
        : <button style={{ ...mini, margin: "2px 0 6px" }} title="Keep in the research log that you looked here, and what came of it" onClick={() => setLogging({ ...logging, open: true })}>Log this search…</button>)}
      {log.notice}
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
                  <td style={cell}>{e.name}{around?.key === k && <div data-testid="this-entry" style={{ ...small, fontStyle: "italic" }}>this entry</div>}</td><td style={cell}>{e.place}</td><td style={cell}>{e.event}</td><td style={cell}>{shownDate(e)}</td>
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
      {withdrawnCopies.length > 0 && (
        <details data-testid="withdrawn-index-entries" style={{ ...small, marginTop: 6 }}>
          <summary style={{ cursor: "pointer" }}>Withdrawn index entries ({withdrawnCopies.length})</summary>
          {withdrawnCopies.map((w) => (
            <div key={w.copy.id} data-testid="withdrawn-index-entry" style={{ margin: "3px 0" }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ color: C.ink }}>{w.name}</span><span>{w.record.kind}{w.record.event ? ` · ${String(w.record.event.asWritten || "")}` : ""}{w.reason ? ` · withdrawn: ${w.reason}` : " · withdrawn"}{w.at ? ` (${String(w.at).slice(0, 10)})` : ""}</span>
                {restoring !== w.copy.id && <button style={mini} onClick={() => setRestoring(w.copy.id)}>Restore…</button>}
              </div>
              {restoring === w.copy.id && <RestoreAsk library={library} project={project} onProjectChange={onProjectChange} recordId={w.record.id} name={`index entry of ${w.name}`}
                onDone={async (m) => { setRestoring(null); setMessage(m); await loadSaved(); onSaved?.(); }} onCancel={() => setRestoring(null)} />}
            </div>
          ))}
        </details>
      )}
      {(indexCopies > 0 || check) && (
        <div data-testid="index-check" style={{ ...small, marginTop: 6 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <button style={mini} disabled={!!check?.busy || !!check?.asking} onClick={() => askCheck().catch((e) => setCheck({ error: e.message }))}
              title="Compare your saved entries with the index as it is now: rows corrected or taken out since you saved them">Check against the index…</button>
            <span data-testid="index-check-hint">{last ? `Last checked ${String(last.at).slice(0, 10)}${indexDate && last.generatedAt && indexDate > last.generatedAt ? `; the index was updated on ${String(indexDate).slice(0, 10)} since your last check.` : "."}` : ""}</span>
          </div>
          {check?.asking != null && (
            <div data-testid="index-check-ask" style={{ color: C.ink, marginTop: 4 }}>
              Check your {plural(check.entries, "saved entry", "saved entries")} against the index? It reads {plural(check.asking, "register file", "register files")} of the index (one per register); nothing is changed.
              <span style={{ display: "inline-flex", gap: 6, marginLeft: 6 }}><button style={{ ...mini, ...btnStyle(true) }} onClick={runCheck}>Check</button><button style={mini} onClick={() => setCheck(null)}>Cancel</button></span>
            </div>
          )}
          {(check?.busy || check?.error) && <div role="status" style={{ color: C.ink }}>{check.busy || check.error}</div>}
          {check?.checked != null && (
            <div data-testid="index-check-result" style={{ color: C.ink, marginTop: 4 }}>
              <div>Checked {plural(check.checked, "saved entry", "saved entries")}: {check.unchanged} unchanged{check.changed.length ? `, ${check.changed.length} changed` : ""}{check.gone.length ? `, ${check.gone.length} no longer in the index` : ""}{check.failed ? `, ${check.failed} could not be read` : ""}.</div>
              {check.changed.map((c) => (
                <div key={c.copy.id} data-testid="index-check-changed" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "3px 0" }}>
                  <span><b>{c.entry.name}</b> changed in the index: {c.fields.map((f) => `${f.label} ${f.was || "(none)"} → ${f.is || "(none)"}`).join("; ")}.</span>
                  <button style={mini} onClick={() => setViewing(c.copy.id)}>Open</button>
                  {c.savedNew ? <span>Saved the new row.</span> : <button style={mini} disabled={!!busy} onClick={() => saveNewRow(c)}>Save the new row</button>}
                </div>
              ))}
              {check.gone.map((c) => (
                <div key={c.copy.id} data-testid="index-check-gone" style={{ margin: "3px 0" }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <span><b>{c.entry.name}</b> ({c.entry.date || c.entry.year}, act {c.entry.act || "—"}) is no longer in the index{c.withdrawn ? "; withdrawn." : "; your saved copy stays as it was."}</span>
                    {!c.withdrawn && <button style={mini} onClick={() => setViewing(c.copy.id)}>Open</button>}
                    {/* (PR #47 review, b) withdraw it, with what that ends shown first; Restore brings it back */}
                    {c.recordId && !c.withdrawn && !c.asking && <button style={mini} onClick={() => markGone(c, { asking: "withdraw" })}>Withdraw it…</button>}
                    {c.withdrawn && !c.asking && <button style={mini} onClick={() => markGone(c, { asking: "restore" })}>Restore…</button>}
                  </div>
                  {c.asking === "withdraw" && <WithdrawAsk library={library} project={project} onProjectChange={onProjectChange} recordId={c.recordId} defaultReason="no longer in the Archives index"
                    onDone={async () => { markGone(c, { asking: null, withdrawn: true }); setMessage(`Withdrawn: ${c.entry.name}'s index entry (no longer in the Archives index). It is listed under Withdrawn index entries, with Restore….`); await loadSaved(); onSaved?.(); }} onCancel={() => markGone(c, { asking: null })} />}
                  {c.asking === "restore" && <RestoreAsk library={library} project={project} onProjectChange={onProjectChange} recordId={c.recordId} name={`index entry of ${c.entry.name}`}
                    onDone={async (m) => { markGone(c, { asking: null, withdrawn: false }); setMessage(m); await loadSaved(); onSaved?.(); }} onCancel={() => markGone(c, { asking: null })} />}
                </div>
              ))}
              {(check.changed.length > 0 || check.gone.length > 0) && <div>Your saved entries are not changed unless you choose: save a new row as a new lead; withdraw an entry no longer in the index if you no longer trust it.</div>}
            </div>
          )}
        </div>
      )}
      <Attribution generatedAt={result?.generatedAt} cutoff={result?.privacyCutoffYear} />
    </div>
  );
}
