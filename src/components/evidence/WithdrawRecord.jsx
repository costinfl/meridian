import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { withdrawalEffects, withdrawRecord, restorable, restoreRecord } from "../../conclusions/recordWithdrawal.js";
import { WITHDRAWAL_REASONS } from "../../evidence/index.js";

// Withdraw a record (reviewer's choices, 2026-12-17): the question, with what withdrawing ends, before anything changes.
// Used on a record card in the page workspace and on a To review card. An optional reason (PR #43 review, b); Restore
// offers back what withdrawing ended, each to tick (a).

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The lines of what withdrawing changes, from withdrawalEffects. */
export function effectLines(fx) {
  const lines = [];
  for (const { link, personaName, personName } of fx.links) {
    lines.push(link.status === "accepted" ? `Ends the link of ${personaName} to ${personName}.` : `Drops the waiting match of ${personaName} with ${personName}.`);
  }
  for (const f of fx.facts) lines.push(`Detaches it from ${f.label} (the fact stays).`);
  for (const n of fx.notes) lines.push(n.role === "note" ? `Ends the link of the note ${n.label} to this entry.` : `Ends its link, as a note, to the entry ${n.label}.`);
  for (const x of fx.scans ?? []) lines.push(x.role === "scan" ? `Ends its link, as an Archives index entry, to its scan ${x.label}.` : `Ends the link of the Archives index entry ${x.label} to this record.`);
  const kept = [fx.confirmed && plural(fx.confirmed, "confirmed value", "confirmed values"), fx.proposed && plural(fx.proposed, "proposed value", "proposed values")].filter(Boolean);
  lines.push(kept.length ? `Its ${kept.join(" and ")} are kept in the history, not shown.` : "It is kept in the history, not shown.");
  return lines;
}

/**
 * @param {{ library, project?, onProjectChange?, recordId, onDone: (message) => void, onCancel: () => void }} props
 */
// listedUnder: where it can be restored (an Archives index entry: "Withdrawn index entries in Archives indexes")
export default function WithdrawAsk({ library, project = null, onProjectChange = null, recordId, onDone, onCancel, defaultReason = "", listedUnder = "Withdrawn on its page" }) {
  const [fx, setFx] = useState(null);
  const preset = WITHDRAWAL_REASONS.includes(defaultReason) ? defaultReason : defaultReason ? "other" : "";
  const [choice, setChoice] = useState(preset);       // "", one of WITHDRAWAL_REASONS, or "other"
  const [typed, setTyped] = useState(preset === "other" ? defaultReason : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    withdrawalEffects({ library, project, recordId }).then((x) => live && setFx(x)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [library, project, recordId]);
  const go = async () => {
    setBusy(true);
    try {
      const reason = choice === "other" ? typed.trim() : choice;
      const { project: next } = await withdrawRecord({ library, project, recordId, reason });
      if (next && next !== project) await onProjectChange?.(() => next);   // the app's updateProject takes a function
      onDone(`Withdrawn: ${fx.label}. It is listed under ${listedUnder}, where it can be restored.`);
    } catch (e) { setError(`Not withdrawn: ${e.message}`); setBusy(false); }
  };
  return (
    <div data-testid="withdraw-ask" role="alertdialog" aria-label="Withdraw this record?"
      style={{ ...small, color: C.ink, margin: "6px 0", padding: "4px 8px", borderLeft: `2px solid ${C.focus}` }}>
      {!fx ? <span>{error || "Looking at what this record is used for…"}</span> : <>
        <div>Withdraw this record ({fx.label})? It is not deleted: it is kept in the history and no longer shown in lists, search or matches.</div>
        <ul style={{ margin: "2px 0 4px", paddingLeft: 18 }}>{effectLines(fx).map((l) => <li key={l}>{l}</li>)}</ul>
        <label style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", margin: "0 0 4px" }}>
          Reason (optional)
          <select aria-label="Reason for withdrawing" value={choice} onChange={(e) => setChoice(e.target.value)} style={{ font: "inherit" }}>
            <option value="">none</option>
            {WITHDRAWAL_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            <option value="other">other…</option>
          </select>
          {choice === "other" && <input aria-label="Reason, in your words" value={typed} onChange={(e) => setTyped(e.target.value)} style={{ font: "inherit", minWidth: 160 }} />}
        </label>
        {error && <div style={{ color: C.focus }}>{error}</div>}
        <div style={{ display: "flex", gap: 6 }}>
          <button style={{ ...mini, ...btnStyle(true) }} disabled={busy} onClick={go}>Withdraw</button>
          <button style={mini} disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </>}
    </div>
  );
}

/**
 * Restore, with what withdrawing ended offered back, each ticked (untick to leave it ended). Restores at once (onDone)
 * when there is nothing to offer. (PR #43 review, a)
 * @param {{ library, project?, onProjectChange?, recordId, name: string, onDone: (message) => void, onCancel: () => void }} props
 */
export function RestoreAsk({ library, project = null, onProjectChange = null, recordId, name, onDone, onCancel }) {
  const [offer, setOffer] = useState(null);
  const [ticked, setTicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async (keys) => {
    setBusy(true);
    try {
      const { project: next, brought } = await restoreRecord({ library, project, recordId, bringBack: [...keys] });
      if (next && next !== project) await onProjectChange?.(() => next);   // the app's updateProject takes a function
      const parts = [brought.links && plural(brought.links, "link", "links"), brought.facts && plural(brought.facts, "attachment", "attachments"), brought.notes && plural(brought.notes, "note link", "note links"), brought.scans && plural(brought.scans, "scan link", "scan links")].filter(Boolean);
      onDone(parts.length ? `Restored: the ${name}, with ${parts.join(", ")} brought back.` : `Restored: the ${name}. Links and attachments it had are not restored; link or attach them again where needed.`);
    } catch (e) { setError(`Not restored: ${e.message}`); setBusy(false); }
  };
  useEffect(() => {
    let live = true;
    restorable({ library, project, recordId }).then((o) => {
      if (!live) return;
      const items = [...o.links, ...o.facts, ...o.notes, ...(o.scans ?? [])];
      if (!items.length) { go(new Set()); return; }
      setTicked(new Set(items.map((x) => x.key)));
      setOffer({ ...o, items });
    }).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [library, project, recordId]); // eslint-disable-line react-hooks/exhaustive-deps
  const flip = (key) => setTicked((t) => { const n = new Set(t); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  return (
    <div data-testid="restore-ask" role="alertdialog" aria-label="Restore this record?"
      style={{ ...small, color: C.ink, margin: "4px 0 6px", padding: "4px 8px", borderLeft: `2px solid ${C.focus}`, flexBasis: "100%" }}>
      {!offer ? <span>{error || "Restoring…"}</span> : <>
        <div>Restore the {name}? Bring back what withdrawing it ended (untick what should stay ended):</div>
        <div style={{ margin: "2px 0 4px" }}>{offer.items.map((x) => (
          <label key={x.key} style={{ display: "block" }}>
            <input type="checkbox" checked={ticked.has(x.key)} onChange={() => flip(x.key)} /> {x.line}
          </label>
        ))}</div>
        {offer.changed > 0 && <div>{plural(offer.changed, "other thing it ended has", "other things it ended have")} changed since and {offer.changed === 1 ? "is" : "are"} not offered.</div>}
        {error && <div style={{ color: C.focus }}>{error}</div>}
        <div style={{ display: "flex", gap: 6 }}>
          <button style={{ ...mini, ...btnStyle(true) }} disabled={busy} onClick={() => go(ticked)}>Restore</button>
          <button style={mini} disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </>}
    </div>
  );
}
