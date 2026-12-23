import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { createEvidenceLibrary } from "../../evidence/index.js";
import { factEvidence, searchConfirmedEvidence, dateOfferFor, rangeDateOffersFor, yearOnlyOffersFor } from "../../conclusions/factEvidence.js";
import { propertyLabel } from "./RecordsTab.jsx";
import { PageCrop } from "./AssertionReview.jsx";
import LatinHint from "./LatinHint.jsx";

// Evidence of a timeline fact (P6.T5), shown in the item editor when the evidence layer is on: the assertions
// attached to the fact with where they were read (and a crop of the page when its image is cached), and
// "Attach evidence…" to add a confirmed assertion found by a person's name.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mono = { font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "2px 6px", boxSizing: "border-box" };

function Crop({ library, prov }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u = null, live = true;
    (async () => {
      if (!prov.page || !prov.region || prov.region.kind === "page") return;
      for (const v of ["max2000", "max1600"]) {
        const hit = await library.pageCache.get(prov.page.id, v);
        if (hit && live) { u = URL.createObjectURL(new Blob([hit.bytes], { type: hit.mimeType })); setUrl(u); return; }
      }
    })().catch(() => {});
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [library, prov]);
  if (!url) return null;
  return <PageCrop data-testid="evidence-crop" aria-label="Where it was read" url={url} box={prov.region.box} pageWidth={prov.page.width} pageHeight={prov.page.height} width={240} rotation={prov.page.rotation ?? 0} style={{ margin: "4px 0" }} />;
}

export function describeProvenance(p) {
  const who = p.persona ? `${p.persona.nameAsWritten} (${p.persona.role})` : p.record ? `${p.record.kind} record` : "";
  const where = [p.source?.title ?? p.copy?.fileName, p.page ? `page ${p.page.pageIndex + 1}${p.page.label ? ` (${p.page.label})` : ""}` : p.assertion.citation?.pageLabel].filter(Boolean).join(", ");
  const value = p.object ? `${p.object.nameAsWritten}${p.assertion.originalValue ? ` (“${p.assertion.originalValue}”)` : ""}` : p.assertion.originalValue;
  return { who, where, value, what: propertyLabel(p.assertion.property) };
}

// onOpen(open): a box corrected since the value was read says so, with a link to it on the page (PR #40 review, b)
function Row({ library, p, action, onOpen = null }) {
  const d = describeProvenance(p);
  const corrected = p.region && p.assertion.citation?.regionId && p.region.id !== p.assertion.citation.regionId;
  return (
    <li data-testid="evidence-row" style={{ ...small, color: C.ink, padding: "4px 0", borderBottom: `1px solid ${C.ruleFaint}` }}>
      <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
        <span style={{ color: C.inkSoft }}>{d.who} · {d.what}</span>
        <strong>{d.value}</strong><LatinHint text={`${d.who} ${d.value ?? ""}`} />
        <span style={mono}>{p.assertion.status}{p.assertion.agent === "manual" ? " · you" : ` · ${p.assertion.agent}`}</span>
        {action}
      </div>
      {d.where && <div style={mono}>{d.where}</div>}
      {corrected && (
        <div data-testid="evidence-box-corrected" style={{ ...mono, display: "flex", gap: 6, alignItems: "center" }}>
          <span>box corrected since it was read: the newest box is shown</span>
          {onOpen && p.page && <button style={{ ...btnStyle(false), padding: "0 6px", fontSize: 10.5 }} onClick={() => onOpen({ copyId: p.page.copyId, pageId: p.page.id, regionId: p.region.id })}>See it on the page</button>}
        </div>
      )}
      <Crop library={library} prov={p} />
    </li>
  );
}

/** @param {{ storage, fact, defaultQuery?: string, onAttach: (assertionId) => Promise<void> }} props */
// onUseDate(date): a birth, death or event takes a record's day and month; onUseRangeDate(which, date): a role or group
// takes it for its start or its end (PR #29 review, b)
// autoSearch: search at once for defaultQuery (opened from a record on the person's lane: its name as written)
// contradicting: the ids attached as contradicting the fact, onStance(id, "supports" | "contradicts") changes it
// (conflicts, 2026-12-23); they offer no date
// onDetach (edit mode): detach evidence attached with Attach (`detachable`: those ids, from the project); `detached`:
// the conclusionEvidence entries detached earlier, with Attach again (PR #36: detach evidence)
export default function FactEvidence({ storage, fact, defaultQuery = "", onAttach, onUseDate = null, onUseRangeDate = null, autoSearch = false,
  onDetach = null, onStance = null, contradicting = [], detachable = [], detached = [], onOpenRecord = null }) {
  const [library] = useState(() => createEvidenceLibrary(storage));
  const [ids, setIds] = useState(() => fact?.assertionIds ?? []);
  const [items, setItems] = useState(null);
  const [query, setQuery] = useState(defaultQuery);
  const [found, setFound] = useState(null);
  const [message, setMessage] = useState("");
  const [undo, setUndo] = useState(null);           // ids just detached: Undo re-attaches them
  const [showDetached, setShowDetached] = useState(false);
  const [detachedItems, setDetachedItems] = useState([]);
  // a fact added from a record (Add Birth from this record, or a stamp's event): where it came from (PR #38 review, a)
  const [origin, setOrigin] = useState(null);   // { text, open }
  useEffect(() => {
    let live = true;
    if (!fact?.fromRecordId) { setOrigin(null); return undefined; }
    (async () => {
      const rec = await library.records.getRecord(fact.fromRecordId);
      if (!rec || !live) return;
      const region = rec.regionIds?.[0] ? await library.pages.currentRegion(rec.regionIds[0]) : null;   // a corrected box: its newest version
      const year = rec.event?.earliest ? String(rec.event.earliest).slice(0, 4) : "";
      if (live) setOrigin({ text: `Added from the ${rec.kind}${year ? ` of ${Number(year)}` : ""}${rec.event?.asWritten ? ` (${rec.event.asWritten})` : ""}.`, open: region ? { copyId: (await library.pages.getPage(region.pageId))?.copyId, pageId: region.pageId, regionId: region.id } : null });
    })().catch(() => {});
    return () => { live = false; };
  }, [library, fact?.fromRecordId]);
  const detachedKey = detached.map((e) => e.assertionId).join(",");
  useEffect(() => {
    if (!detachedKey) { setDetachedItems([]); return; }
    factEvidence(library, { assertionIds: detachedKey.split(",") }).then(setDetachedItems).catch(() => setDetachedItems([]));
  }, [library, detachedKey]);

  useEffect(() => { factEvidence(library, { assertionIds: ids }).then(setItems).catch((e) => setMessage(`Failed: ${e.message}`)); }, [library, ids]);

  const search = async () => {
    setMessage("");
    try { setFound(await searchConfirmedEvidence(library, query)); } catch (e) { setMessage(`Failed: ${e.message}`); }
  };
  useEffect(() => { if (autoSearch && defaultQuery.trim() && onAttach) search(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const attach = async (assertionId, stance) => {
    try { await (stance ? onAttach(assertionId, stance) : onAttach(assertionId)); setIds((x) => (x.includes(assertionId) ? x : [...x, assertionId])); setUndo(null); setMessage(`Attached${stance === "contradicts" ? " as contradicting" : ""}. The fact's own values are unchanged.`); }
    catch (e) { setMessage(`Not attached: ${e.message}`); }
  };
  const detach = async (assertionIds) => {
    try { await onDetach(assertionIds); setIds((x) => x.filter((id) => !assertionIds.includes(id))); setUndo(assertionIds); setMessage("Detached. The fact's own values are unchanged."); }
    catch (e) { setUndo(null); setMessage(`Not detached: ${e.message}`); }
  };
  const undoDetach = async () => {
    const back = undo; setUndo(null);
    try { for (const id of back) await onAttach(id); setIds((x) => [...x, ...back.filter((id) => !x.includes(id))]); setMessage("Attached again. The fact's own values are unchanged."); }
    catch (e) { setMessage(`Not attached: ${e.message}`); }
  };
  const turn = async (id, stance) => {
    try { await onStance(id, stance); setUndo(null); setMessage(stance === "contradicts" ? "Marked as contradicting. The fact's own values are unchanged." : "Marked as supporting. The fact's own values are unchanged."); }
    catch (e) { setMessage(`Not changed: ${e.message}`); }
  };
  const against = (id) => contradicting.includes(id), supporting = items?.filter((p) => !against(p.assertion.id));
  const canDetach = (id) => onDetach && detachable.includes(id);
  const detachedAt = (id) => detached.find((e) => e.assertionId === id)?.detachedAt?.slice(0, 10) ?? "";

  // a record attached to a year-only fact may give its day and month: offered, applied only on a click
  const offer = onUseDate && items ? dateOfferFor({ fact, assertions: supporting.map((p) => p.assertion) }) : null;
  // for a range: one line per date the records give, with a button for each end it fits
  const rangeOffers = onUseRangeDate && items ? rangeDateOffersFor({ item: fact, assertions: supporting.map((p) => p.assertion) }) : [];
  const byText = [...new Set(rangeOffers.map((o) => o.text))].map((text) => rangeOffers.filter((o) => o.text === text));
  // a day or month taken from a record now detached: back to the year only, on a click (PR #36 review, a)
  const yearOnly = (onUseDate || onUseRangeDate) && items ? yearOnlyOffersFor({ item: fact, range: !onUseDate,
    detached: detachedItems.map((p) => p.assertion), attached: items.filter((p) => ids.includes(p.assertion.id)).map((p) => p.assertion) }) : [];

  return (
    <div data-testid="fact-evidence" style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.rule}` }}>
      <div style={{ font: "700 12px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Evidence</div>
      {origin && (
        <div data-testid="fact-origin" style={{ ...small, color: C.ink, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
          <span>{origin.text}</span>
          {origin.open && onOpenRecord && <button style={mini} onClick={() => onOpenRecord(origin.open)}>Open the record</button>}
        </div>
      )}
      {items == null ? <div style={small}>Loading…</div> : items.length === 0 ? <div style={small}>No evidence attached to this fact yet.</div> : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{items.map((p) => <Row key={p.assertion.id} library={library} p={p} onOpen={onOpenRecord} action={canDetach(p.assertion.id)
          ? <><span data-testid="evidence-stance" style={{ ...small, color: against(p.assertion.id) ? C.focus : C.inkSoft, fontWeight: 600 }}>{against(p.assertion.id) ? "contradicts" : "supports"}</span>
            {onStance && <button style={mini} aria-label={`Mark ${describeProvenance(p).what} ${describeProvenance(p).value} as ${against(p.assertion.id) ? "supporting" : "contradicting"}`} onClick={() => turn(p.assertion.id, against(p.assertion.id) ? "supports" : "contradicts")}>{against(p.assertion.id) ? "It supports" : "It contradicts"}</button>}
            <button style={mini} aria-label={`Detach ${describeProvenance(p).what} ${describeProvenance(p).value}`} title="Detach it from this fact: the fact's own values stay; it is kept under Detached earlier" onClick={() => detach([p.assertion.id])}>Detach</button></>
          : null} />)}</ul>
      )}
      {offer && (
        <div data-testid="date-offer" style={{ ...small, color: C.ink, marginTop: 6, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {offer.makesExact
            ? <span>The record gives the date <strong>{offer.text}</strong>, within <strong>{offer.factText}</strong>.</span>
            : <span>The record gives the date <strong>{offer.text}</strong>.</span>}
          <button style={mini} onClick={() => onUseDate({ year: offer.year, month: offer.month, day: offer.day, calendar: offer.calendar })}>
            {offer.makesExact ? "Use it: make the date exact" : "Use the record's date"}</button>
        </div>
      )}
      {byText.map((group) => (
        <div key={group[0].text} data-testid="date-offer" style={{ ...small, color: C.ink, marginTop: 6, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <span>The record gives the date <strong>{group[0].text}</strong>.</span>
          {group.map((o) => (
            <button key={o.which} style={mini} onClick={() => onUseRangeDate(o.which, { year: o.year, month: o.month, day: o.day, calendar: o.calendar })}>
              {o.which === "start" ? "Use it for the start" : "Use it for the end"}
            </button>
          ))}
        </div>
      ))}
      {yearOnly.map((o) => (
        <div key={o.which ?? "fact"} data-testid="year-only-offer" style={{ ...small, color: C.ink, marginTop: 6, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <span>{o.which ? `The ${o.which}, ` : "The date "}<strong>{o.text}</strong> came from a record you detached.</span>
          <button style={mini} onClick={() => (o.which ? onUseRangeDate(o.which, { year: o.year, month: null, day: null, calendar: null }) : onUseDate({ year: o.year, month: null, day: null, calendar: null }))}>
            {o.which ? `Go back to the year only (${o.which})` : "Go back to the year only"}</button>
        </div>
      ))}
      {onAttach && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input aria-label="Search confirmed evidence by name" placeholder="name as written, e.g. Loti" value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && search()} style={{ ...input, width: 200 }} />
            <button style={mini} disabled={!query.trim()} onClick={search}>Attach evidence…</button>
          </div>
          {found && (found.length === 0 ? <div style={small}>No confirmed evidence for that name. Confirm values in the Evidence panel first.</div> : (
            <ul data-testid="evidence-results" style={{ listStyle: "none", margin: "4px 0 0", padding: 0, maxHeight: 220, overflowY: "auto" }}>
              {found.map((p) => (
                <Row key={p.assertion.id} library={library} p={p} onOpen={onOpenRecord} action={ids.includes(p.assertion.id)
                  ? <span style={mono}>attached</span>
                  : <><button style={mini} aria-label={`Attach ${describeProvenance(p).what} ${describeProvenance(p).value}`} onClick={() => attach(p.assertion.id)}>Attach</button>
                    {onStance && <button style={mini} aria-label={`Attach as contradicting ${describeProvenance(p).what} ${describeProvenance(p).value}`} onClick={() => attach(p.assertion.id, "contradicts")}>Attach as contradicting</button>}</>} />
              ))}
            </ul>
          ))}
        </div>
      )}
      {onDetach && detachedItems.length > 0 && (
        <div data-testid="evidence-detached" style={{ marginTop: 8 }}>
          <button style={{ ...mini, border: "none", background: "none", padding: 0, textDecoration: "underline", color: C.inkSoft }} aria-expanded={showDetached}
            onClick={() => setShowDetached((x) => !x)}>Detached earlier ({detachedItems.length})</button>
          {showDetached && (
            <ul style={{ listStyle: "none", margin: "4px 0 0", padding: 0, opacity: 0.85 }}>
              {detachedItems.map((p) => (
                <Row key={p.assertion.id} library={library} p={p} onOpen={onOpenRecord} action={<>
                  <span style={mono}>detached {detachedAt(p.assertion.id)}</span>
                  {onAttach && <button style={mini} aria-label={`Attach again ${describeProvenance(p).what} ${describeProvenance(p).value}`} onClick={() => attach(p.assertion.id)}>Attach again</button>}
                </>} />
              ))}
            </ul>
          )}
        </div>
      )}
      {message && (
        <div role="status" data-testid="fact-evidence-status" style={{ ...small, color: message.startsWith("Not") || message.startsWith("Failed") ? C.focus : C.ink, marginTop: 4, display: "flex", gap: 6, alignItems: "center" }}>
          <span>{message}</span>
          {undo && onAttach && <button style={mini} onClick={undoDetach}>Undo</button>}
        </div>
      )}
    </div>
  );
}
