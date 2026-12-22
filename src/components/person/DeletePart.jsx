import React, { useState } from "react";
import { C } from "../../theme.js";
import { deletionSummary } from "../../conclusions/deletePerson.js";
import { small, mini } from "./styles.js";

/** What a deletion takes away, in words (only the parts there are). */
export function describeDeletion(s) {
  const n = (k, one, many = `${one}s`) => (k ? `${k} ${k === 1 ? one : many}` : null);
  const family = [n(s.parents, "parent"), n(s.spouses, "spouse"), n(s.children, "child", "children")].filter(Boolean);
  return [
    n(s.facts, "fact"),
    family.length ? `the links to ${family.join(", ")}` : null,
    s.linked + s.proposed ? `${n(s.linked + s.proposed, "record link")} (the people in the records go back to Matches)` : null,
    n(s.evidence, "evidence attachment"),
    s.undatedCouple ? `${n(s.undatedCouple, "marriage or divorce", "marriages or divorces")} without a year` : null,
  ].filter(Boolean);
}

/** Delete person…, asked first; `onDelete` may refuse (throws), and the page shows why. */
export default function DeletePart({ project, personId, onDelete, onError }) {
  const [confirming, setConfirming] = useState(false);
  const s = deletionSummary(project, personId);
  const parts = describeDeletion(s);
  return !confirming ? (
    <button style={mini} disabled={s.last} title={s.last ? "A project needs at least one person" : undefined} onClick={() => setConfirming(true)}>Delete person…</button>
  ) : (
    <div data-testid="delete-confirm" style={{ ...small, color: C.ink }}>
      <div><strong>Delete {s.name}?</strong> {parts.length ? `This removes ${parts.join("; ")}.` : "They have no facts or links."}</div>
      <div style={{ marginTop: 2 }}>The documents and what was read in them are kept. You can undo right after.</div>
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
        <button style={{ ...mini, background: C.focus, color: C.paperHi, borderColor: C.focus }} onClick={() => { onError(""); try { onDelete(personId); } catch (e) { setConfirming(false); onError(e.message); } }}>Delete</button>
        <button style={mini} onClick={() => setConfirming(false)}>Cancel</button>
      </div>
    </div>
  );
}
