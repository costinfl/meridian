import React, { useState } from "react";
import { C, btnStyle } from "../theme.js";
import { Modal } from "./Modal.jsx";
import RecordRow from "./RecordRow.jsx";
import { countLabel } from "../context/recordMarks.js";

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };

/**
 * Every record of a place (reviewer's choices, 2026-12-16): the records linked to the place of a Local chip (proposed
 * links marked), or where someone in them lived, by date, undated last, with a filter by kind; then the records read
 * there but not linked yet, with Review in Places. Read-only (I7).
 * @param {{ label, data: { list, kinds, undated, unlinkedList }, onOpenPage, onReviewPlaces?, onClose }} props
 */
export default function PlaceRecords({ label, data, onOpenPage, onReviewPlaces = null, onClose, personOf = null, onOpenPerson = null }) {
  const [kind, setKind] = useState(null);
  const { list, kinds, undated, unlinkedList } = data;
  const shown = kind ? list.filter((r) => r.kind === kind) : list;
  return (
    <Modal title={`Records at ${label}`} onClose={onClose} width={500}>
      <div data-testid="place-records">
        <div data-testid="place-records-count" style={{ ...small, color: C.ink }}>
          {list.length ? `${list.length} record${list.length === 1 ? "" : "s"} · ${countLabel(list)}${undated ? ` · ${undated} undated` : ""}` : "No records linked to this place yet."}
        </div>
        {kinds.length > 1 && (
          <div role="group" aria-label="Kind" style={{ display: "flex", flexWrap: "wrap", gap: 4, margin: "6px 0" }}>
            <button style={{ ...mini, fontWeight: kind ? 500 : 700 }} aria-pressed={!kind} onClick={() => setKind(null)}>all</button>
            {kinds.map((k) => (
              <button key={k.kind} style={{ ...mini, fontWeight: kind === k.kind ? 700 : 500 }} aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>{k.label} ({k.n})</button>
            ))}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 360, overflowY: "auto", marginTop: 6 }}>
          {shown.map((r) => <RecordRow key={r.recordId} r={r} showYear onOpenPage={onOpenPage} personOf={personOf} onOpenPerson={onOpenPerson} />)}
        </div>
        {unlinkedList.length > 0 && (
          <div data-testid="place-records-unlinked" style={{ marginTop: 10, paddingTop: 8, borderTop: `1px solid ${C.rule}` }}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", marginBottom: 4 }}>
              <span style={{ ...small, color: C.ink }}>Read here, not linked yet ({unlinkedList.length}): they don't show on the lane until their place is linked</span>
              {onReviewPlaces && <button style={mini} onClick={onReviewPlaces} title="Open Evidence → Places on these texts: you link them there, source by source">Review in Places</button>}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" }}>
              {unlinkedList.map((r) => <RecordRow key={r.recordId} r={r} showYear onOpenPage={onOpenPage} personOf={personOf} onOpenPerson={onOpenPerson} />)}
            </div>
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
          <button style={btnStyle(false)} onClick={onClose}>Close</button>
        </div>
      </div>
    </Modal>
  );
}
