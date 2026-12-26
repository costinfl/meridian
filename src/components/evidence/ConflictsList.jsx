import React, { useState } from "react";
import { C } from "../../theme.js";
import { claimText } from "../../conclusions/conflicts.js";
import { small, mini } from "../person/styles.js";

const PAGE = 20;   // as the records above: a long list shows its first ones

/**
 * Facts whose records disagree and family ties a record names otherwise, over the whole project (2026-12-23).
 * Nothing is decided here: each opens the comparison on the person's page.
 * @param {{ list: object[] (openConflicts), onOpen(personId, ref|null) }} props
 */
export default function ConflictsList({ list, onOpen }) {
  const [count, setCount] = useState(PAGE);
  const all = list.flatMap((p) => [
    ...p.facts.map((f) => ({ key: f.ref, personId: p.personId, person: p.person, what: f.label, ref: f.ref, mine: [f.when, f.item.place].filter(Boolean).join(", ") || "no date",
      records: f.rows.filter((r) => r.state === "open").map((r) => `${r.kind}${r.when ? ` of ${r.when}` : ""}: ${(r.conflict ? r.claims.filter((c) => c.conflict) : r.claims).map(claimText).join(", ")}${r.changed ? " (changed since you decided)" : ""}`) })),
    ...p.parents.map((t) => ({ key: `${t.ref.id}|${t.recordId}`, personId: p.personId, person: p.person, what: t.slot === "father" ? "Father" : "Mother", ref: null, records: [t.text] })),
  ]);
  if (!all.length) return null;
  return (
    <div data-testid="conflicts-list" style={{ marginTop: 16 }}>
      <h3 style={{ font: "600 14px Fraunces, Georgia, serif", color: C.ink, margin: "0 0 4px" }}>Conflicts to weigh ({all.length})</h3>
      <div style={{ ...small, marginBottom: 8 }}>Confirmed records that do not agree with your timeline. Compare them, and say for each whether it supports the fact, contradicts it, or is no conflict.</div>
      {all.slice(0, count).map((x) => (
        <div key={x.key} data-testid="conflict-item" style={{ border: `1px solid ${C.rule}`, borderRadius: 3, background: "#fff", padding: 8, marginBottom: 8 }}>
          <div style={{ font: "600 13px Archivo, sans-serif", color: C.ink }}>{x.person} · {x.what}</div>
          {x.mine && <div style={small}>On your timeline: <span style={{ color: C.ink }}>{x.mine}</span></div>}
          {x.records.map((r, i) => <div key={i} style={{ ...small, overflowWrap: "anywhere" }}><span style={{ color: C.ink }}>{r[0].toUpperCase() + r.slice(1)}</span></div>)}
          <button style={{ ...mini, marginTop: 5 }} aria-label={`Compare ${x.what} of ${x.person}`} onClick={() => onOpen(x.personId, x.ref)}>Compare on their page</button>
        </div>
      ))}
      {all.length > count && <button style={mini} onClick={() => setCount((n) => n + PAGE)}>Show more ({all.length - count})</button>}
    </div>
  );
}
