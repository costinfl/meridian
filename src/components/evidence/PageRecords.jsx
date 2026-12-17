import React, { useCallback, useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { recordsOfPage, withdrawnOfPage, duplicatesOnPage, noteLinks, ANNOTATION_LABEL, isAnnotationRegion, boxContains, followBox, unionBox } from "../../evidence/index.js";
import WithdrawAsk, { RestoreAsk } from "./WithdrawRecord.jsx";
import NoteLink from "./NoteLink.jsx";
import { ScanSuggestions, InIndex } from "./ScanLink.jsx";
import { pageIndexScans } from "../../conclusions/indexScans.js";
import ManualRecordForm from "./ManualRecordForm.jsx";
import RecordsTab from "./RecordsTab.jsx";
import { nextToReview } from "./ReviewSection.jsx";
import { ReviewActions, ConfirmAll, RecordCrop } from "./AssertionReview.jsx";

// The Records tab of the page workspace: regions, manual entry and the records found on this page.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const toggle = (on) => ({ ...btnStyle(on), padding: "2px 8px", fontSize: 11 });

/**
 * @param {{ library, page, regions, selectedRegionId, onSelectRegion, drawing, onDrawing, imageUrl, extra?: (ctx) => React.ReactNode, version?: number, onNoteLinked?: () => void }} props
 */
// a stamp's label keeps the "Margin note / stamp" prefix (that is how a box is known as a stamp); its name follows it
const nameOf = (r) => (isAnnotationRegion(r) ? r.label.slice(ANNOTATION_LABEL.length).trim() : r.label ?? "");
const labelFor = (stamp, name) => (stamp ? `${ANNOTATION_LABEL}${name ? ` ${name}` : ""}` : name || "Entry");
const PRINCIPAL = ["child", "groom", "bride", "deceased", "subject", "head"];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// "Move the record boxes inside too", once chosen, is remembered for the browser session (PR #41 review, b)
const FOLLOW_KEY = "meridian.moveRecordBoxes";
const followRemembered = () => { try { return sessionStorage.getItem(FOLLOW_KEY) === "yes"; } catch { return false; } };
const rememberFollow = (on) => { try { if (on) sessionStorage.setItem(FOLLOW_KEY, "yes"); else sessionStorage.removeItem(FOLLOW_KEY); } catch { /* not kept */ } };

/**
 * Correct a box (2026-12-17): adjusting / onAdjusting ({ id, box } while its handles are shown on the image),
 * onGhosts(boxes) for earlier versions shown dashed, onRegionsChanged(selectId) after a correction.
 */
export default function PageRecords({ library, page, regions, selectedRegionId, onSelectRegion, drawing, onDrawing, imageUrl, version = 0, extra, onNoteLinked,
  adjusting = null, onAdjusting = null, onGhosts = null, onRegionsChanged = null, onOpenRecord = null,
  project = null, onProjectChange = null }) {
  const [items, setItems] = useState([]);
  const [withdrawnItems, setWithdrawnItems] = useState([]);   // withdrawn records of this page (Restore)
  const [withdrawing, setWithdrawing] = useState(null);       // the record whose Withdraw question is open
  const [withdrawPreset, setWithdrawPreset] = useState("");  // "read twice" when asked from the duplicate hint
  const [restoring, setRestoring] = useState(null);           // the withdrawn record whose Restore question is open
  const [links, setLinks] = useState({ entryOf: new Map(), notesOf: new Map(), subjectOf: new Map() });
  const [scans, setScans] = useState({ suggestions: [], linked: new Map() });   // the Archives index entries this page is the scan of
  const [entering, setEntering] = useState(false);
  const [message, setMessage] = useState("");
  const whole = regions.find((r) => r.kind === "page") ?? null;
  const selected = regions.find((r) => r.id === selectedRegionId) ?? null;
  const target = selected ?? whole;
  const targetLabel = selected ? (selected.label || "the selected region") : "the whole page";

  const load = useCallback(async () => {
    if (!page) return;
    const [its, l, gone] = await Promise.all([recordsOfPage(library, page.id), noteLinks(library), withdrawnOfPage(library, page.id)]);
    setItems(its); setLinks(l); setWithdrawnItems(gone);
    pageIndexScans(library, page, its).then(setScans).catch(() => {});   // not waited for: the records show first
    return its;
  }, [library, page]);
  useEffect(() => { load().catch((e) => setMessage(`Failed: ${e.message}`)); }, [load, version]);
  useEffect(() => { setEntering(false); }, [page]);

  // the selected box: adjust, rename, entry ↔ stamp, withdraw (each a new version of the box; the old one is kept)
  const [renaming, setRenaming] = useState(null);       // the name being typed
  const [noWithdraw, setNoWithdraw] = useState(null);   // why the selected box cannot be withdrawn (null: it can)
  // after a box was corrected (record boxes follow a corrected box, 2026-12-17), for the new version `regionId`:
  // `inner` record boxes still where they were (offer to move them along, from → to), `reread` when the AI read the
  // old box (offer to read the new box with AI, PR #40 review, a)
  const [after, setAfter] = useState(null);
  const [cut, setCut] = useState(null);           // { box, names }: the new box would cut through these record boxes
  const [outside, setOutside] = useState(null);   // { parent, box }: a record box adjusted beyond its drawn box
  useEffect(() => { setRenaming(null); setCut(null); setOutside(null); setAfter((x) => (x?.regionId === selected?.id ? x : null)); }, [selected?.id]);
  useEffect(() => { if (!adjusting) { setCut(null); setOutside(null); } }, [adjusting]);
  useEffect(() => {
    setNoWithdraw(null);
    if (!selected || selected.kind === "page" || !library.pages.whyNotWithdraw) return undefined;
    let live = true;
    library.pages.whyNotWithdraw(selected.id).then((why) => live && setNoWithdraw(why)).catch(() => {});
    return () => { live = false; };
  }, [library, selected?.id, items]); // eslint-disable-line react-hooks/exhaustive-deps   (asked again when records change)
  // "baptism record (Ion Hariton)" for the records whose box is one of `boxes` (else the boxes' labels)
  const recordNames = async (boxes) => {
    const ids = new Set(boxes.map((b) => b.id));
    const main = (i) => (i.personas.find((p) => PRINCIPAL.includes(p.persona.role)) ?? i.personas[0])?.persona.nameAsWritten;   // the person the record is about
    const names = (await recordsOfPage(library, page.id)).filter((i) => ids.has(i.regionId)).map((i) => `${i.record.kind} record${main(i) ? ` (${main(i)})` : ""}`);
    return names.length ? names : boxes.map((b) => b.label || "a box");
  };
  const correct = async (changes, said, { force = false } = {}) => {
    try {
      let byAi = false, inner = [];
      if (changes.box) {
        // a record box (drawn inside an entry or stamp box) stays inside it, or the box grows to fit if you agree
        const parent = selected.parentRegionId ? await library.pages.currentRegion(selected.parentRegionId) : null;
        const recordBox = !!parent && parent.kind !== "page";
        if (recordBox && !boxContains(parent.box, changes.box)) { setOutside({ parent, box: changes.box }); return; }
        // the record boxes inside this one: say which the new box would cut through, before saving
        inner = await library.pages.innerBoxes(selected.id);
        const cutting = inner.filter((b) => !boxContains(changes.box, b.box));
        if (cutting.length && !force && !followRemembered()) { setCut({ box: changes.box, names: await recordNames(cutting) }); return; }
        // were records of this box read by the AI? (then the new box may hold text the old one cut off). The AI writes
        // a record's own box inside the box it was given: those count too. Not offered for a record's own box.
        const versions = new Set((await library.pages.regionHistory(selected.id)).map((v) => v.id));
        if (!recordBox) for (const it of items.filter((i) => versions.has(i.regionId) || versions.has(i.region?.parentRegionId) || versions.has(i.readRegion?.parentRegionId))) {
          if ((await library.runs.getRun(it.record.runId).catch(() => null))?.processor === "llm-extraction") { byAi = true; break; }
        }
      }
      const from = selected.box;
      // moving the record boxes along was chosen before: the box and they are saved together, without asking
      const auto = !!changes.box && inner.length > 0 && followRemembered();
      const [region] = auto
        ? await library.pages.correctRegions([{ regionId: selected.id, changes }, ...inner.map((b) => ({ regionId: b.id, changes: { box: followBox(b.box, from, changes.box) } }))])
        : [await library.pages.correctRegion(selected.id, changes)];
      onAdjusting?.(null); setRenaming(null); setCut(null);
      await onRegionsChanged?.(region.id); await load();
      // once the new box is selected
      setAfter(changes.box && (inner.length || byAi) ? { regionId: region.id, from, to: region.box, inner: auto ? [] : inner, moved: auto ? inner.length : 0, reread: byAi } : null);
      setMessage(auto ? `${said} ${inner.length === 1 ? "Its record box moved with it." : `Its ${inner.length} record boxes moved with it.`}` : said);
    } catch (e) { setMessage(`Not saved: ${e.message}`); }
  };
  // move the record boxes inside along with the corrected box (each a new version; all or none)
  const moveInner = async () => {
    try {
      await library.pages.correctRegions(after.inner.map((b) => ({ regionId: b.id, changes: { box: followBox(b.box, after.from, after.to) } })));
      const n = after.inner.length;
      rememberFollow(true);
      setAfter((a) => ({ ...a, inner: [] }));
      await onRegionsChanged?.(after.regionId); await load();
      setMessage(`Moved ${plural(n, "record box", "record boxes")} with the box.`);
    } catch (e) { setMessage(`Not moved: ${e.message}`); }
  };
  // a record box adjusted beyond its drawn box: grow that box to fit, then save the record box (one transaction)
  const growAndSave = async () => {
    try {
      const { parent, box } = outside;
      const [, region] = await library.pages.correctRegions([{ regionId: parent.id, changes: { box: unionBox(parent.box, box) } }, { regionId: selected.id, changes: { box } }]);
      onAdjusting?.(null); setOutside(null);
      await onRegionsChanged?.(region.id); await load();
      setMessage(`Box corrected; ${parent.label || "the box around it"} grew to fit it (the old ones are kept).`);
    } catch (e) { setMessage(`Not saved: ${e.message}`); }
  };
  const withdraw = async () => {
    try {
      await library.pages.withdrawRegion(selected.id);
      onAdjusting?.(null);
      await onRegionsChanged?.(null); await load();
      setMessage(`Withdrawn: ${selected.label || "the box"} is no longer shown (it is kept in the history).`);
    } catch (e) { setMessage(`Not withdrawn: ${e.message}`); }
  };
  const stamp = selected ? isAnnotationRegion(selected) : false;
  const boxTools = selected && selected.kind !== "page" && (
    <div data-testid="box-tools" style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
      {adjusting?.id === selected.id && cut ? <>
        <span data-testid="cut-warning" style={{ ...small, color: C.focus }}>The new box cuts through the box of: {cut.names.join(", ")}.</span>
        <button style={mini} onClick={() => correct({ box: cut.box }, "Box corrected. Records read from it now show the new box; the old one is kept.", { force: true })}>Save box anyway</button>
        <button style={{ ...mini, ...btnStyle(true) }} onClick={() => setCut(null)}>Keep adjusting</button>
      </> : adjusting?.id === selected.id && outside ? <>
        <span data-testid="outside-warning" style={{ ...small, color: C.focus }}>The record box goes outside {outside.parent.label || "the box around it"}.</span>
        <button style={mini} onClick={growAndSave}>Grow {outside.parent.label || "that box"} to fit and save</button>
        <button style={{ ...mini, ...btnStyle(true) }} onClick={() => setOutside(null)}>Keep adjusting</button>
      </> : adjusting?.id === selected.id ? <>
        <span style={small}>Drag the handles (or the box) on the image.</span>
        <button style={{ ...mini, ...btnStyle(true) }} onClick={() => correct({ box: adjusting.box }, "Box corrected. Records read from it now show the new box; the old one is kept.")}>Save box</button>
        <button style={mini} onClick={() => onAdjusting?.(null)}>Cancel</button>
      </> : renaming != null ? <>
        <input aria-label="Box name" value={renaming} onChange={(e) => setRenaming(e.target.value)} style={{ font: "400 12px Archivo, sans-serif", padding: "2px 6px", border: `1px solid ${C.rule}`, width: 180 }} />
        <button style={{ ...mini, ...btnStyle(true) }} onClick={() => correct({ label: labelFor(stamp, renaming.trim()) }, `Renamed: ${labelFor(stamp, renaming.trim())}.`)}>Save name</button>
        <button style={mini} onClick={() => setRenaming(null)}>Cancel</button>
      </> : <>
        {onAdjusting && <button style={mini} onClick={() => {
          onDrawing(false); onAdjusting({ id: selected.id, box: selected.box });
          // its record boxes are outlined while it changes (PR #41 review, a)
          library.pages.innerBoxes?.(selected.id).then((inner) => inner.length && onAdjusting((a) => (a?.id === selected.id ? { ...a, inner: inner.map((b) => b.id) } : a))).catch(() => {});
        }} title="Show handles on the box to move its edges">Adjust box</button>}
        <button style={mini} onClick={() => setRenaming(nameOf(selected))}>Rename…</button>
        <button style={mini} onClick={() => correct(stamp ? { kind: "block", label: labelFor(false, nameOf(selected)) } : { kind: "other", label: labelFor(true, nameOf(selected)) },
          stamp ? "Now an entry." : "Now a stamp / margin note.")}>{stamp ? "Make it an entry" : "Make it a stamp / margin note"}</button>
        <button style={mini} disabled={!!noWithdraw} title={noWithdraw ? `Cannot be withdrawn: ${noWithdraw}` : "A box drawn by mistake: it is kept in the history, no longer shown"} onClick={withdraw}>Withdraw box</button>
      </>}
    </div>
  );

  // a record whose last proposed value was just decided: offer the next record to review (records to review, 2026-12-17)
  const [doneRecord, setDoneRecord] = useState(null);
  useEffect(() => { setDoneRecord(null); }, [page?.id]);
  // read twice: the same kind, date and main person on this page (withdraw a record, 2026-12-17)
  const duplicates = duplicatesOnPage(items);
  const nameOfRecord = (item) => item ? `${item.record.kind} record${item.personas[0] ? ` of ${(item.personas.find((p) => ["child", "groom", "bride", "deceased", "subject", "head"].includes(p.persona.role)) ?? item.personas[0]).persona.nameAsWritten}` : ""}` : "record";
  const withdrawn = async (msg) => { setWithdrawing(null); await load(); setMessage(msg); };
  const restored = async (msg) => { setRestoring(null); await load(); setMessage(msg); };
  const reviewed = async (msg) => {
    const before = new Map(items.map((i) => [i.record.id, i.counts.proposed]));
    const its = (await load()) ?? [];
    const done = its.find((i) => before.get(i.record.id) > 0 && i.counts.proposed === 0);
    setDoneRecord(done ? { id: done.record.id, kind: done.record.kind } : null);
    setMessage(msg);
  };
  const goNext = async () => {
    try {
      const next = await nextToReview(library);
      setDoneRecord(null);
      if (!next) { setMessage("Nothing else waits for review."); return; }
      if (next.page.id === page.id) { onSelectRegion(next.regionId); setMessage(`Next: the ${next.kind} record${next.person ? ` of ${next.person}` : ""}, on this page.`); }
      else if (onOpenRecord) onOpenRecord({ copyId: next.copy.id, pageId: next.page.id, regionId: next.regionId });
      else setMessage(`Next: the ${next.kind} record in ${next.copy.fileName}, page ${next.page.label || next.page.pageIndex + 1}.`);
    } catch (e) { setMessage(`Failed: ${e.message}`); }
  };
  const saved = async (r) => {
    setEntering(false);
    await load();
    setMessage(`Saved: ${r.record.kind} record with ${r.personas.length} people and ${r.assertions.length} confirmed values.`);
  };

  return (
    <div data-testid="page-records">
      <div style={{ ...small, marginBottom: 6 }}>
        Draw a box around one entry, or around a stamp or margin note (later events such as a marriage, adoption, death or
        divorce are often noted there), then type its record. If it is very hard to read, <strong>Extract with AI</strong> reads only that box.
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
        <button style={toggle(drawing === "entry")} aria-pressed={drawing === "entry"} onClick={() => onDrawing(drawing === "entry" ? false : "entry")}>{drawing === "entry" ? "Drawing… (drag on the image)" : "Draw entry box"}</button>
        <button style={toggle(drawing === "annotation")} aria-pressed={drawing === "annotation"} onClick={() => onDrawing(drawing === "annotation" ? false : "annotation")}>{drawing === "annotation" ? "Drawing… (drag on the image)" : "Draw stamp / margin note"}</button>
        <span style={small}>Working on: <strong style={{ color: C.ink }}>{targetLabel}</strong></span>
        {selected && <button style={mini} onClick={() => onSelectRegion(null)}>Use whole page</button>}
        {!entering && target && <button style={mini} onClick={() => { setEntering(true); setMessage(""); }}>New record…</button>}
        {extra?.({ target, targetLabel, reload: load, setMessage })}
      </div>
      {boxTools}
      {entering && target && <ManualRecordForm library={library} regionId={target.id} regionLabel={targetLabel} onSaved={saved} onCancel={() => setEntering(false)} />}
      {message && <div role="status" data-testid="records-status" style={{ ...small, color: message.startsWith("Failed") || message.startsWith("Not") ? C.focus : C.ink, margin: "6px 0" }}>{message}</div>}
      {doneRecord && (
        <div data-testid="next-review" style={{ ...small, color: C.ink, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "0 0 6px" }}>
          <span>All values of this {doneRecord.kind} record are decided.</span>
          <button style={{ ...mini, ...btnStyle(true) }} onClick={goNext}>Next record to review</button>
        </div>
      )}
      {after && selected?.id === after.regionId && (after.inner.length > 0 || after.moved > 0 || (after.reread && extra)) && (
        <div data-testid="after-correction" style={{ ...small, color: C.ink, margin: "0 0 6px", padding: "4px 8px", borderLeft: `2px solid ${C.rule}` }}>
          <div style={{ fontWeight: 600 }}>After this correction:</div>
          {after.inner.length > 0 && (
            <div data-testid="follow-offer" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 2 }}>
              <span>{after.inner.length === 1 ? "The record box inside it stays where it was." : `The ${after.inner.length} record boxes inside it stay where they were.`}</span>
              <button style={{ ...mini, ...btnStyle(true) }} onClick={moveInner}>{after.inner.length === 1 ? "Move the record box inside too" : `Move the ${after.inner.length} record boxes inside too`}</button>
              <button style={mini} onClick={() => setAfter((a) => ({ ...a, inner: [] }))}>Leave them</button>
            </div>
          )}
          {after.moved > 0 && (
            <div data-testid="follow-remembered" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 2 }}>
              <span>{after.moved === 1 ? "The record box inside moved with it" : `The ${after.moved} record boxes inside moved with it`}, as you chose earlier.</span>
              <button style={mini} onClick={() => { rememberFollow(false); setAfter((a) => ({ ...a, moved: 0 })); setMessage("Record boxes will be offered to move again, each time."); }}>Ask each time</button>
            </div>
          )}
          {after.reread && extra && (
            <div data-testid="reread-offer" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 2 }}>
              <span>The AI read the old box: the new one may hold text it cut off.</span>
              {extra({ target: selected, targetLabel, reload: load, setMessage: (m) => { setAfter((a) => (a ? { ...a, reread: false } : a)); setMessage(m); }, reread: true })}
              <button style={mini} onClick={() => setAfter((a) => ({ ...a, reread: false }))}>Not now</button>
            </div>
          )}
        </div>
      )}
      <div style={{ marginTop: 8 }}>
        <ScanSuggestions library={library} suggestions={scans.suggestions} onSelectRegion={onSelectRegion} onDone={async (msg) => { await load(); if (msg) setMessage(msg); else setScans((x) => ({ ...x })); }} />
        {items.some((i) => i.counts.proposed) && <div style={{ ...small, marginBottom: 6 }}>Check each proposed value against the image: <strong>Confirm</strong>, <strong>Reject</strong> (it will not be proposed again) or <strong>Correct</strong>.</div>}
        <RecordsTab items={items} selectedRegionId={selectedRegionId} onSelectRegion={onSelectRegion}
          onShowHistory={onGhosts ? (item) => { onSelectRegion(item.regionId); onGhosts(item.history.map((h) => ({ id: h.id, box: h.box }))); } : null}
          renderActions={(a) => <ReviewActions library={library} assertion={a} onDone={reviewed} />}
          renderRecordActions={(item) => <>
            <ConfirmAll library={library} item={item} onDone={reviewed} />
            {withdrawing !== item.record.id && <button style={mini} onClick={() => { setWithdrawPreset(""); setWithdrawing(item.record.id); }} title="A record read by mistake or read twice: kept in the history, no longer shown">Withdraw record…</button>}
          </>}
          renderBanner={(item) => <>
            {duplicates.has(item.record.id) && (() => {
              const d = duplicates.get(item.record.id), other = items.find((i) => i.record.id === d.otherId);
              return (
                <div data-testid="duplicate-hint" style={{ ...small, color: C.rel[1], display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "4px 0" }}>
                  <span>Looks like a duplicate of the {nameOfRecord(other)} read {d.newer ? "earlier" : "later"} on this page (same kind, date and person).</span>
                  {d.newer && withdrawing !== item.record.id && <button style={mini} onClick={() => { setWithdrawPreset("read twice"); setWithdrawing(item.record.id); }}>Withdraw this one…</button>}
                </div>
              );
            })()}
            <InIndex library={library} entries={scans.linked.get(item.record.id)} onDone={async (msg) => { await load(); setMessage(msg); }} />
            {withdrawing === item.record.id && <WithdrawAsk library={library} project={project} onProjectChange={onProjectChange} recordId={item.record.id} defaultReason={withdrawPreset} onDone={withdrawn} onCancel={() => setWithdrawing(null)} />}
          </>}
          renderCrop={(item) => <RecordCrop imageUrl={imageUrl} item={item} page={page} />}
          renderNote={(item) => <NoteLink library={library} page={page} item={item} items={items} links={links} onSelectRegion={onSelectRegion}
            onDone={async (msg, o) => { await reviewed(msg); if (o?.linked) onNoteLinked?.(); }} />} />
        {withdrawnItems.length > 0 && (
          <details data-testid="withdrawn-records" style={{ ...small, marginTop: 8 }}>
            <summary style={{ cursor: "pointer" }}>Withdrawn ({withdrawnItems.length})</summary>
            {withdrawnItems.map((item) => (
              <div key={item.record.id} data-testid="withdrawn-record" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "4px 0" }}>
                <span style={{ color: C.ink }}>{nameOfRecord(item)}</span>
                <span>withdrawn {new Date(item.withdrawal.createdAt).toLocaleDateString()}{item.withdrawal.normalizedValue?.reason ? ` · ${item.withdrawal.normalizedValue.reason}` : ""}</span>
                {restoring !== item.record.id && <button style={mini} onClick={() => setRestoring(item.record.id)}>Restore</button>}
                {restoring === item.record.id && <RestoreAsk library={library} project={project} onProjectChange={onProjectChange} recordId={item.record.id}
                  name={nameOfRecord(item)} onDone={restored} onCancel={() => setRestoring(null)} />}
              </div>
            ))}
          </details>
        )}
      </div>
    </div>
  );
}
