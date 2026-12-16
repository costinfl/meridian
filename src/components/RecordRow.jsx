import React, { useState } from "react";
import { C, btnStyle } from "../theme.js";
import { factChoicesFor, allFactsOf } from "../conclusions/personRecords.js";
import { displayName } from "../models/project.js";

const note = { font: "italic 500 11px Archivo, sans-serif" };
const small = { ...btnStyle(false), padding: "1px 6px", fontSize: 11 };

/**
 * One record in a list (the records modal of the lanes, and the Records section of the Family panel): kind, date,
 * role, names, where it counts, what it is evidence for. In research mode a record of a person not used yet offers
 * "Use for a fact…" (PR #34 review, a): the choice opens that fact's editor with the record's name to search.
 * @param {{ r, person?, year?, research?, showYear?, onOpenPage?: (open) => void, onUseFact?: (fact, query) => void }} props
 */
export default function RecordRow({ r, person = null, year = null, research = false, showYear = false, onOpenPage = null, onUseFact = null }) {
  const [choosing, setChoosing] = useState(false);
  const canUse = research && person && onUseFact && !r.waiting && r.used?.length === 0;
  return (
    <div data-testid="records-row" style={{ display: "flex", alignItems: "flex-start", gap: 10, borderBottom: `1px solid ${C.rule}`, paddingBottom: 6 }}>
      {showYear && <div style={{ width: 34, flexShrink: 0, font: "500 11px 'IBM Plex Mono', monospace", color: C.inkSoft, paddingTop: 1 }}>{r.year ?? "—"}</div>}
      <div style={{ flex: 1, font: "500 12px Archivo, sans-serif", color: C.ink }}>
        <div><b style={{ textTransform: "capitalize" }}>{r.kind}</b> · {r.when}{r.role ? ` · as ${r.role}` : ""}</div>
        {r.names?.length > 0 && <div style={{ color: C.inkSoft }}>{r.names.join(", ")}</div>}
        {r.others?.length > 0 && <div data-testid="records-others" style={{ color: C.inkSoft, fontSize: 11 }}>also in it: {r.others.join(", ")}</div>}
        {r.residents?.length > 0 && <div style={{ color: C.inkSoft }}>lived here: {r.residents.join(", ")}</div>}
        {r.confirmed === false && <div style={{ ...note, color: C.focus }}>place not yet confirmed</div>}
        {r.waiting ? <div data-testid="records-used" style={{ ...note, color: C.inkSoft }}>waiting in Matches: not accepted for this person yet</div>
          : r.used && <div data-testid="records-used" style={{ ...note, color: r.used.length ? C.slate : C.focus }}>{r.used.length ? `evidence for: ${r.used.join(", ")}` : "not used yet"}</div>}
        {canUse && (choosing ? (
          <div data-testid="fact-choices" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
            {factChoicesFor(person, r, year ?? r.year).map((f, k) => (
              <button key={k} style={{ ...small, fontWeight: f.suggested ? 700 : 500 }} title={f.suggested ? "The likely fact for this record" : undefined}
                onClick={() => onUseFact(f, r.names?.[0] ?? displayName(person))}>{f.label}</button>
            ))}
            {!allFactsOf(person).length && <span style={{ font: "500 11px Archivo, sans-serif", color: C.inkSoft }}>This person has no facts yet: add one on the lane first.</span>}
          </div>
        ) : (
          <button style={{ ...small, marginTop: 4 }} onClick={() => setChoosing(true)}
            title="Choose the fact this record is evidence for: its editor opens with the record's values to attach">Use for a fact…</button>
        ))}
      </div>
      {r.open && onOpenPage && <button style={btnStyle(false)} onClick={() => onOpenPage(r.open)}>Open the page</button>}
    </div>
  );
}
