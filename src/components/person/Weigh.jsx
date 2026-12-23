import React, { useEffect, useRef, useState } from "react";
import { C } from "../../theme.js";
import { markRecord, undoMark } from "../../conclusions/conflicts.js";
import { small, mini, quiet } from "./styles.js";

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** The line under a fact: how many records disagree, or how it was settled; "" when there is nothing to weigh. */
export function weighLine(rows) {
  const open = rows.filter((r) => r.state === "open").length;
  if (open) return `${plural(open, "record", "records")} to weigh`;
  const n = (k) => rows.filter((r) => r.state === "settled" && (r.decision ?? r.stance) === k).length;
  return [n("contradicts") && plural(n("contradicts"), "record contradicts it", "records contradict it"), n("supports") && `${n("supports")} said to support it`, n("none") && `${n("none")} said to be no conflict`].filter(Boolean).join(" · ");
}
const STAND = { supports: "Supports", contradicts: "Contradicts" };
const standing = (r) => (r.state === "open" ? (r.changed ? "Changed since you decided" : "Not decided") : r.state === "settled" && r.decision === "none" ? "Not a conflict" : STAND[r.stance] ?? "Agrees");
const said = { supports: "Marked as supporting.", contradicts: "Marked as contradicting.", none: "Marked as not a conflict." };
/** A claim in words: "12 March 1851", "aged 27, so born 1849–1850". */
export const claimText = (c) => (c.kind === "age" ? `aged ${c.text}, so born ${c.born}` : c.text || "not written");

/**
 * A fact and what each record says about it, side by side (feature review, round 2, 2026-12-23).
 * @param {{ fact (weighPerson's), onChange(updater), onOpenPage?(open), scroll?: boolean }} props
 */
export default function Weigh({ fact, onChange, onOpenPage = null, scroll = false }) {
  const [undo, setUndo] = useState(null);   // { text, done }
  const ref = useRef(null);
  useEffect(() => { if (scroll) ref.current?.scrollIntoView?.({ block: "center" }); }, [scroll]);
  const mark = (r, decision) => { let done = null; onChange((p) => { const out = markRecord(p, fact, r, decision); done = out.done; return out.project; }); setUndo({ text: said[decision], get: () => done }); };
  const cell = (r, kinds) => {
    const list = r.claims.filter((c) => kinds.includes(c.kind));
    return list.length ? list.map((c) => <div key={c.id} style={{ overflowWrap: "anywhere", color: C.ink, fontWeight: c.conflict ? 700 : 400 }}>{claimText(c)}{c.conflict && <span style={{ color: C.focus, fontWeight: 600 }}> differs</span>}</div>) : <span style={small}>says nothing</span>;
  };
  return (
    <div ref={ref} data-testid="weigh" className="weigh" role="table" aria-label={`${fact.label}: the fact and its records`}
      style={{ gridColumn: "1 / -1", background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, margin: "4px 0 6px", font: "400 12.5px/1.45 Archivo, sans-serif" }}>
      <div role="row" className="weigh-row weigh-head"><span role="columnheader" /><span role="columnheader">Date</span><span role="columnheader">Place</span></div>
      <div role="row" className="weigh-row" style={{ background: C.paperHi }}>
        <strong role="rowheader">On your timeline</strong>
        <div role="cell" data-label="Date">{fact.when || "no date"}</div>
        <div role="cell" data-label="Place">{fact.item.place || <span style={small}>no place</span>}</div>
      </div>
      {fact.rows.map((r) => (
        <div role="row" key={r.recordId} data-testid="weigh-record" className="weigh-row" style={{ borderTop: `1px solid ${C.rule}` }}>
          <div role="rowheader" style={{ minWidth: 0 }}>
            <strong style={{ textTransform: "capitalize" }}>{r.kind}</strong>{r.when ? `, ${r.when}` : ""}
            <div style={small}>{[r.names[0], r.role && `as ${r.role}`].filter(Boolean).join(", ")}</div>
            <div style={small}>{[r.source, r.page && `page ${r.page}`].filter(Boolean).join(", ")}{" "}
              {r.open && onOpenPage && <button style={quiet} onClick={() => onOpenPage(r.open)}>Open the page</button>}</div>
          </div>
          <div role="cell" data-label="Date">{cell(r, ["date", "age"])}</div>
          <div role="cell" data-label="Place">{cell(r, ["place"])}</div>
          <div role="cell" className="weigh-say">
            <span data-testid="weigh-standing" style={{ fontWeight: 600, fontSize: 12, color: r.state === "open" || r.stance === "contradicts" ? C.focus : C.ink, marginRight: 4 }}>{standing(r)}</span>
            {[["supports", "Supports"], ["contradicts", "Contradicts"], ["none", "Not a conflict"]].map(([k, word]) => {
              const on = r.state === "settled" && (r.decision ?? r.stance) === k;
              return on ? null : <button key={k} style={mini} aria-label={`${word}: ${r.kind} ${r.when}`} onClick={() => mark(r, k)}>{word}</button>;
            })}
          </div>
        </div>
      ))}
      {undo && (
        <div role="status" style={{ ...small, color: C.ink, borderTop: `1px solid ${C.rule}`, padding: "6px 10px" }}>{undo.text} The fact itself is unchanged.{" "}
          <button style={mini} onClick={() => { const done = undo.get(); setUndo(null); if (done) onChange((p) => undoMark(p, done)); }}>Undo</button></div>
      )}
    </div>
  );
}

export const WEIGH_CSS = `
.weigh-row { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, 1fr); gap: 4px 12px; padding: 7px 10px; }
.weigh-head { padding-bottom: 2px; font: 600 11.5px Archivo, sans-serif; color: ${C.inkSoft}; }
.weigh-say { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
@media (max-width: 559px) {
  .weigh-row { grid-template-columns: minmax(0, 1fr); } .weigh-head { display: none; }
  .weigh-row > [data-label]::before { content: attr(data-label) ": "; color: ${C.inkSoft}; }
  .weigh-row > [data-label] > * { display: inline; }
}
`;
