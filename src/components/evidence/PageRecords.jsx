import React, { useCallback, useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { recordsOfPage, noteLinks, ANNOTATION_LABEL, isAnnotationRegion } from "../../evidence/index.js";
import NoteLink from "./NoteLink.jsx";
import ManualRecordForm from "./ManualRecordForm.jsx";
import RecordsTab from "./RecordsTab.jsx";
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

/**
 * Correct a box (2026-12-17): adjusting / onAdjusting ({ id, box } while its handles are shown on the image),
 * onGhosts(boxes) for earlier versions shown dashed, onRegionsChanged(selectId) after a correction.
 */
export default function PageRecords({ library, page, regions, selectedRegionId, onSelectRegion, drawing, onDrawing, imageUrl, version = 0, extra, onNoteLinked,
  adjusting = null, onAdjusting = null, onGhosts = null, onRegionsChanged = null }) {
  const [items, setItems] = useState([]);
  const [links, setLinks] = useState({ entryOf: new Map(), notesOf: new Map(), subjectOf: new Map() });
  const [entering, setEntering] = useState(false);
  const [message, setMessage] = useState("");
  const whole = regions.find((r) => r.kind === "page") ?? null;
  const selected = regions.find((r) => r.id === selectedRegionId) ?? null;
  const target = selected ?? whole;
  const targetLabel = selected ? (selected.label || "the selected region") : "the whole page";

  const load = useCallback(async () => {
    if (!page) return;
    const [its, l] = await Promise.all([recordsOfPage(library, page.id), noteLinks(library)]);
    setItems(its); setLinks(l);
  }, [library, page]);
  useEffect(() => { load().catch((e) => setMessage(`Failed: ${e.message}`)); }, [load, version]);
  useEffect(() => { setEntering(false); }, [page]);

  // the selected box: adjust, rename, entry ↔ stamp, withdraw (each a new version of the box; the old one is kept)
  const [renaming, setRenaming] = useState(null);       // the name being typed
  const [noWithdraw, setNoWithdraw] = useState(null);   // why the selected box cannot be withdrawn (null: it can)
  // a box the AI read, corrected: offer to read the new box with AI (PR #40 review, a); the region it is for
  const [reread, setReread] = useState(null);
  useEffect(() => { setRenaming(null); setReread((x) => (x === selected?.id ? x : null)); }, [selected?.id]);
  useEffect(() => {
    setNoWithdraw(null);
    if (!selected || selected.kind === "page" || !library.pages.whyNotWithdraw) return undefined;
    let live = true;
    library.pages.whyNotWithdraw(selected.id).then((why) => live && setNoWithdraw(why)).catch(() => {});
    return () => { live = false; };
  }, [library, selected?.id, items]); // eslint-disable-line react-hooks/exhaustive-deps   (asked again when records change)
  const correct = async (changes, said) => {
    try {
      // were records of this box read by the AI? (then the new box may hold text the old one cut off)
      let byAi = false;
      // (the AI writes a record's own box inside the box it was given: those count too)
      const versions = new Set(changes.box ? (await library.pages.regionHistory(selected.id)).map((v) => v.id) : []);
      if (changes.box) for (const it of items.filter((i) => versions.has(i.regionId) || versions.has(i.region?.parentRegionId) || versions.has(i.readRegion?.parentRegionId))) {
        if ((await library.runs.getRun(it.record.runId).catch(() => null))?.processor === "llm-extraction") { byAi = true; break; }
      }
      const region = await library.pages.correctRegion(selected.id, changes);
      onAdjusting?.(null); setRenaming(null);
      await onRegionsChanged?.(region.id); await load();
      setReread(byAi ? region.id : null);   // once the new box is selected
      setMessage(said);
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
      {adjusting?.id === selected.id ? <>
        <span style={small}>Drag the handles (or the box) on the image.</span>
        <button style={{ ...mini, ...btnStyle(true) }} onClick={() => correct({ box: adjusting.box }, "Box corrected. Records read from it now show the new box; the old one is kept.")}>Save box</button>
        <button style={mini} onClick={() => onAdjusting?.(null)}>Cancel</button>
      </> : renaming != null ? <>
        <input aria-label="Box name" value={renaming} onChange={(e) => setRenaming(e.target.value)} style={{ font: "400 12px Archivo, sans-serif", padding: "2px 6px", border: `1px solid ${C.rule}`, width: 180 }} />
        <button style={{ ...mini, ...btnStyle(true) }} onClick={() => correct({ label: labelFor(stamp, renaming.trim()) }, `Renamed: ${labelFor(stamp, renaming.trim())}.`)}>Save name</button>
        <button style={mini} onClick={() => setRenaming(null)}>Cancel</button>
      </> : <>
        {onAdjusting && <button style={mini} onClick={() => { onDrawing(false); onAdjusting({ id: selected.id, box: selected.box }); }} title="Show handles on the box to move its edges">Adjust box</button>}
        <button style={mini} onClick={() => setRenaming(nameOf(selected))}>Rename…</button>
        <button style={mini} onClick={() => correct(stamp ? { kind: "block", label: labelFor(false, nameOf(selected)) } : { kind: "other", label: labelFor(true, nameOf(selected)) },
          stamp ? "Now an entry." : "Now a stamp / margin note.")}>{stamp ? "Make it an entry" : "Make it a stamp / margin note"}</button>
        <button style={mini} disabled={!!noWithdraw} title={noWithdraw ? `Cannot be withdrawn: ${noWithdraw}` : "A box drawn by mistake: it is kept in the history, no longer shown"} onClick={withdraw}>Withdraw box</button>
      </>}
    </div>
  );

  const reviewed = async (msg) => { await load(); setMessage(msg); };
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
      {reread && selected?.id === reread && extra && (
        <div data-testid="reread-offer" style={{ ...small, color: C.ink, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "0 0 6px" }}>
          <span>The AI read the old box: the new one may hold text it cut off.</span>
          {extra({ target: selected, targetLabel, reload: load, setMessage: (m) => { setReread(null); setMessage(m); }, reread: true })}
          <button style={mini} onClick={() => setReread(null)}>Not now</button>
        </div>
      )}
      <div style={{ marginTop: 8 }}>
        {items.some((i) => i.counts.proposed) && <div style={{ ...small, marginBottom: 6 }}>Check each proposed value against the image: <strong>Confirm</strong>, <strong>Reject</strong> (it will not be proposed again) or <strong>Correct</strong>.</div>}
        <RecordsTab items={items} selectedRegionId={selectedRegionId} onSelectRegion={onSelectRegion}
          onShowHistory={onGhosts ? (item) => { onSelectRegion(item.regionId); onGhosts(item.history.map((h) => ({ id: h.id, box: h.box }))); } : null}
          renderActions={(a) => <ReviewActions library={library} assertion={a} onDone={reviewed} />}
          renderRecordActions={(item) => <ConfirmAll library={library} item={item} onDone={reviewed} />}
          renderCrop={(item) => <RecordCrop imageUrl={imageUrl} item={item} page={page} />}
          renderNote={(item) => <NoteLink library={library} page={page} item={item} items={items} links={links} onSelectRegion={onSelectRegion}
            onDone={async (msg, o) => { await reviewed(msg); if (o?.linked) onNoteLinked?.(); }} />} />
      </div>
    </div>
  );
}
