import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { withdrawalEffects, withdrawRecord } from "../../conclusions/recordWithdrawal.js";

// Withdraw a record (reviewer's choices, 2026-12-17): the question, with what withdrawing ends, before anything changes.
// Used on a record card in the page workspace and on a To review card.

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
  const kept = [fx.confirmed && plural(fx.confirmed, "confirmed value", "confirmed values"), fx.proposed && plural(fx.proposed, "proposed value", "proposed values")].filter(Boolean);
  lines.push(kept.length ? `Its ${kept.join(" and ")} are kept in the history, not shown.` : "It is kept in the history, not shown.");
  return lines;
}

/**
 * @param {{ library, project?, onProjectChange?, recordId, onDone: (message) => void, onCancel: () => void }} props
 */
export default function WithdrawAsk({ library, project = null, onProjectChange = null, recordId, onDone, onCancel }) {
  const [fx, setFx] = useState(null);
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
      const { project: next } = await withdrawRecord({ library, project, recordId });
      if (next && next !== project) await onProjectChange?.(next);
      onDone(`Withdrawn: ${fx.label}. It is listed under Withdrawn on its page, where it can be restored.`);
    } catch (e) { setError(`Not withdrawn: ${e.message}`); setBusy(false); }
  };
  return (
    <div data-testid="withdraw-ask" role="alertdialog" aria-label="Withdraw this record?"
      style={{ ...small, color: C.ink, margin: "6px 0", padding: "4px 8px", borderLeft: `2px solid ${C.focus}` }}>
      {!fx ? <span>{error || "Looking at what this record is used for…"}</span> : <>
        <div>Withdraw this record ({fx.label})? It is not deleted: it is kept in the history and no longer shown in lists, search or matches.</div>
        <ul style={{ margin: "2px 0 4px", paddingLeft: 18 }}>{effectLines(fx).map((l) => <li key={l}>{l}</li>)}</ul>
        {error && <div style={{ color: C.focus }}>{error}</div>}
        <div style={{ display: "flex", gap: 6 }}>
          <button style={{ ...mini, ...btnStyle(true) }} disabled={busy} onClick={go}>Withdraw</button>
          <button style={mini} disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </>}
    </div>
  );
}
