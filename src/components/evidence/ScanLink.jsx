import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { linkIndexEntry, unlinkIndexEntry } from "../../evidence/index.js";
import { scanAgreement, confirmFromScan, correctFromScan } from "../../conclusions/indexScans.js";

// An Archives index entry and its scan (Archives indexes, part B): on a page that is the scan an index record cites,
// "Index entry: …: link it to a record on this page?"; once linked, the record says it is in the Archives index.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const field = { font: "400 12px Archivo, sans-serif", padding: "2px 6px", border: `1px solid ${C.rule}`, borderRadius: 3, background: "#fff", color: C.ink };

// "Not now" hides a suggestion for the session
const notNow = new Set();
export function resetScanNotNow() { notNow.clear(); }

export const entryLine = (e) => `${e.label}${e.act ? `, act ${e.act}` : ""}${e.image ? `, image ${e.image}` : ""}`;
const recordName = (item) => {
  const main = item.personas.find((p) => ["child", "groom", "bride", "deceased", "subject", "head"].includes(p.persona.role)) ?? item.personas[0];
  return `${item.record.kind} record${main ? ` of ${main.persona.nameAsWritten}` : ""}`;
};

function Suggestion({ library, s, onDone, onSelectRegion }) {
  const [picked, setPick] = useState("");
  // the first candidate unless you chose another (records entered after the suggestion appeared count too)
  const pick = s.candidates.some((x) => x.item.record.id === picked) ? picked : s.candidates[0]?.item.record.id ?? "";
  const [busy, setBusy] = useState(false);
  const link = async () => {
    const c = s.candidates.find((x) => x.item.record.id === pick);
    if (!c) return;
    setBusy(true);
    try { await linkIndexEntry({ library, indexRecordId: s.entry.recordId, recordId: pick }); await onDone(`Linked: the ${recordName(c.item)} is the Archives index entry ${s.entry.name}${s.entry.act ? ` (act ${s.entry.act})` : ""}. Matches reads the two together.`); }
    catch (e) { await onDone(`Not linked: ${e.message}`); }
    setBusy(false);
  };
  return (
    <div data-testid="scan-suggestion" style={{ ...small, color: C.ink, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", padding: "3px 0" }}>
      <span>Index entry: <strong>{entryLine(s.entry)}</strong> ({s.why}){s.candidates.length ? ": link it to a record on this page?" : "."}</span>
      {s.candidates.length ? <>
        <select aria-label={`Record for the index entry ${s.entry.name}`} value={pick} style={field}
          onChange={(e) => { setPick(e.target.value); const c = s.candidates.find((x) => x.item.record.id === e.target.value); if (c) onSelectRegion?.(c.item.regionId); }}>
          {s.candidates.map((c) => <option key={c.item.record.id} value={c.item.record.id}>{recordName(c.item)} ({c.why})</option>)}
        </select>
        <button style={{ ...mini, ...btnStyle(true) }} disabled={busy || !pick} onClick={link}>Link</button>
      </> : <span>Draw its box and enter its record, then link them here.</span>}
      <button style={mini} onClick={() => { notNow.add(s.entry.recordId); onDone(""); }}>Not now</button>
    </div>
  );
}

/** The index entries this page is the scan of (not linked yet). */
export function ScanSuggestions({ library, suggestions, onDone, onSelectRegion }) {
  const shown = suggestions.filter((s) => !notNow.has(s.entry.recordId));
  if (!shown.length) return null;
  return (
    <div data-testid="scan-suggestions" style={{ margin: "0 0 8px", padding: "4px 8px", borderLeft: `2px solid ${C.slate}`, background: C.paperHi }}>
      <div style={{ ...small, fontWeight: 600, color: C.ink }}>From the Archives index</div>
      {shown.map((s) => <Suggestion key={s.entry.recordId} library={library} s={s} onDone={onDone} onSelectRegion={onSelectRegion} />)}
    </div>
  );
}

const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * Values from the scan (polish, 2026-12-18): the index entry's proposed values the scan's record also says, to confirm
 * in one step; those it says otherwise, to decide on the entry. Shows nothing when there is nothing to decide.
 */
export function ScanAgreement({ library, indexRecordId, onDone, version = 0 }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    scanAgreement(library, indexRecordId).then((x) => on && setState(x)).catch(() => on && setState(null));
    return () => { on = false; };
  }, [library, indexRecordId, version]);
  if (!state || (!state.agree.length && !state.differ.length)) return null;
  const confirm = async () => {
    setBusy(true);
    try {
      const n = await confirmFromScan({ library, indexRecordId, assertionIds: state.agree.map((x) => x.assertion.id) });
      setState(await scanAgreement(library, indexRecordId));
      await onDone(`Confirmed ${n === 1 ? "1 value" : `${n} values`} of the index entry: the scan agrees.`);
    } catch (e) { await onDone(`Not confirmed: ${e.message}`); }
    setBusy(false);
  };
  const correct = async (x) => {
    setBusy(true);
    try {
      await correctFromScan({ library, indexRecordId, assertionId: x.assertion.id });
      setState(await scanAgreement(library, indexRecordId));
      await onDone(`The index entry's ${x.label} is now the scan's: ${x.scanValue} (the index's value is kept, superseded).`);
    } catch (e) { await onDone(`Not changed: ${e.message}`); }
    setBusy(false);
  };
  return (
    <div data-testid="scan-agreement" style={{ ...small, color: C.ink, margin: "2px 0 4px" }}>
      {state.agree.length > 0 && (
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <span>The scan agrees on the entry's {andList(state.agree.map((x) => x.label))}.</span>
          <button style={{ ...mini, ...btnStyle(true) }} disabled={busy} onClick={confirm}>Confirm {state.agree.length === 1 ? "1 value" : `${state.agree.length} values`}</button>
        </div>
      )}
      {state.differ.map((x) => (
        <div key={x.assertion.id} data-testid="scan-differs" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <span>The scan says {x.label} <strong>{x.scanValue}</strong>; the index, <strong>{x.assertion.originalValue}</strong>.</span>
          <button style={mini} disabled={busy} aria-label={`Use the scan's ${x.label}`} onClick={() => correct(x)}>Use the scan's {x.label}</button>
        </div>
      ))}
    </div>
  );
}

/** On a record of the page: the index entries it is linked to, with Unlink. */
export function InIndex({ library, entries, onDone }) {
  if (!entries?.length) return null;
  return entries.map((e) => (
    <div key={e.recordId} data-testid="in-index" style={{ ...small, color: C.ink, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "4px 0" }}>
      <span>In the Archives index: {entryLine(e)}.</span>
      <button style={mini} onClick={async () => {
        try { await unlinkIndexEntry({ library, indexRecordId: e.recordId }); await onDone("Unlinked from the Archives index entry (the earlier link is kept in its history)."); }
        catch (err) { await onDone(`Not unlinked: ${err.message}`); }
      }}>Unlink</button>
      <div style={{ flexBasis: "100%" }}><ScanAgreement library={library} indexRecordId={e.recordId} onDone={onDone} /></div>
    </div>
  ));
}
