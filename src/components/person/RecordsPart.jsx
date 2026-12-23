import React, { useEffect, useRef, useState } from "react";
import { C } from "../../theme.js";
import RecordRow from "../RecordRow.jsx";
import { small, mini } from "./styles.js";

// records = usePersonRecords(…)[personId] with the evidence layer on (null: no Records section); research: waiting
// records and "Use for a fact…" (records on the person page, reviewer's choices 2026-12-16)
/** Every record linked to the person, by date (undated last); research mode adds those waiting in Matches. */
export default function RecordsPart({ records, person, research, onOpenPage, onUseFact, onDetach, onUndoDetach, onAddFact, onAddRelative, onLinkSame, focus = false }) {
  // opened from a lane's "Show all records…" (PR #35 review, a): bring the section into view
  const ref = useRef(null);
  useEffect(() => { if (focus) ref.current?.scrollIntoView?.({ block: "start" }); }, [focus]);
  const [onlyUnused, setOnlyUnused] = useState(false);
  const list = records?.list ?? [];
  const unused = list.filter((r) => !r.used.length);
  const waiting = research ? records?.waitingList ?? [] : [];
  const shown = onlyUnused ? unused : list;
  const row = (r) => <RecordRow key={r.recordId} r={r} person={person} research={research} showYear onOpenPage={onOpenPage} onUseFact={onUseFact} onDetach={onDetach} onUndoDetach={onUndoDetach} onAddFact={onAddFact} onAddRelative={onAddRelative} onLinkSame={onLinkSame} />;
  return (
    <div ref={ref} data-testid="panel-records">
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", marginBottom: 6 }}>
        <span data-testid="panel-records-count" style={small}>
          {records === null ? "Reading…" : list.length ? `${list.length} record${list.length === 1 ? "" : "s"}${unused.length ? ` · ${unused.length} not used yet` : ""}${records.undated ? ` · ${records.undated} undated` : ""}` : "No records linked yet: accept them in Evidence → Matches."}
        </span>
        {onOpenPage && <button style={mini} onClick={() => onOpenPage({ section: "archives", archives: { personId: person.id } })}
          title="Search the National Archives' name indexes (through Stare Civilă IDX Finder) for this person">Find in Archives indexes</button>}
        {onOpenPage && <button style={mini} onClick={() => onOpenPage({ section: "archives", archives: { personId: person.id, around: true } })}
          title="Their surname in the Archives indexes, in the counties of their places, from 30 years before their birth to 10 after their death: parents, brothers and sisters, children">Search around them</button>}
        {list.length > 0 && (
          <span role="group" aria-label="Show" style={{ display: "inline-flex", gap: 4 }}>
            <button style={{ ...mini, fontWeight: onlyUnused ? 500 : 700 }} aria-pressed={!onlyUnused} onClick={() => setOnlyUnused(false)}>all</button>
            <button style={{ ...mini, fontWeight: onlyUnused ? 700 : 500 }} aria-pressed={onlyUnused} onClick={() => setOnlyUnused(true)}>not used yet</button>
          </span>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {shown.map(row)}
        {onlyUnused && !unused.length && list.length > 0 && <div style={small}>Every record is evidence for a fact.</div>}
      </div>
      {waiting.length > 0 && (
        <div data-testid="panel-records-waiting" style={{ marginTop: 8 }}>
          <div style={{ ...small, color: C.ink, marginBottom: 4 }}>Waiting in Matches ({waiting.length}): suggested for this person, not accepted yet</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{waiting.map(row)}</div>
        </div>
      )}
    </div>
  );
}
