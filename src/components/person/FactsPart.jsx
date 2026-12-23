import React, { useEffect, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { citationsOf } from "../../models/project.js";
import { factsInOrder } from "../../models/personFacts.js";
import { ringOf, ringLine } from "../../conclusions/weakCitations.js";
import { Citations } from "../ItemModal.jsx";
import Weigh, { weighLine } from "./Weigh.jsx";
import Conclusion from "./Conclusion.jsx";
import { factRefOf, contradictingIds } from "../../conclusions/attachedEvidence.js";
import { small, mini } from "./styles.js";

const EMPTY = { birth: "birth", death: "death" };

/**
 * Everything known of a person in date order, each fact with what it rests on (feature review, round 2, 2026-12-22).
 * @param {{ project, personId, records?, onEdit({kind, item}), onAdd(), onOpenPage?(open) }} props
 *   records: usePersonRecords(…)[personId], to name the records a fact rests on
 *   weighed: weighPerson(…), the facts with what the records say; onChange(updater); openAt: the fact whose comparison is open
 */
export default function FactsPart({ project, personId, records = null, onEdit, onAdd, onOpenPage = null, weighed = [], onChange = null, openAt = null }) {
  const [comparing, setComparing] = useState(openAt);
  const opened = useRef(null);
  useEffect(() => { if (openAt) { setComparing(openAt); opened.current?.scrollIntoView?.({ block: "center" }); } }, [openAt]);
  const facts = factsInOrder(project, personId);
  const missing = Object.keys(EMPTY).filter((k) => !facts.some((f) => f.kind === k));
  return (
    <section aria-label="Facts" data-testid="person-facts">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <h3 style={{ font: "700 16px Fraunces, Georgia, serif", margin: 0, flex: 1 }}>Facts</h3>
        {missing.map((k) => <button key={k} style={mini} onClick={() => onEdit({ kind: k, item: { ...((project.people ?? []).find((p) => p.id === personId)?.[k] ?? {}) } })}>Add their {EMPTY[k]}</button>)}
        <button style={{ ...btnStyle(true), padding: "2px 10px", fontSize: 11 }} onClick={onAdd}>Add a fact</button>
      </div>
      {!facts.length && <div style={{ ...small, padding: "8px 0" }}>Nothing is known yet. Add a fact, or use one of their records.</div>}
      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {facts.map((f) => {
          const ring = ringOf(f.item), against = contradictingIds(project, personId, f.kind, f.item.id);
          const attached = (f.item.assertionIds ?? []).some((id) => !against.includes(id));   // a record that contradicts it is nothing to rest on
          const from = (records?.list ?? []).filter((r) => r.usedIn?.includes(f.kind === "birth" || f.kind === "death" ? f.kind : f.item.id));
          const ref = factRefOf(personId, f.kind, f.item.id), w = weighed.find((x) => x.ref === ref) ?? null, line = w ? weighLine(w.rows) : "";
          return (
            <li key={f.key} ref={openAt === ref ? opened : undefined} data-testid="person-fact" className="person-fact" style={{ borderTop: `1px solid ${C.rule}`, padding: "9px 0" }}>
              <div style={{ font: "500 11.5px 'IBM Plex Mono', monospace", color: C.inkSoft, lineHeight: 1.45 }}>{f.when || "no date"}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                  <strong style={{ font: "600 13.5px Archivo, sans-serif", color: C.ink, flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{f.label}</strong>
                  <button style={mini} aria-label={`Edit ${f.label}`} onClick={() => onEdit({ kind: f.kind, item: f.item })}>Edit</button>
                </div>
                {f.item.place && <div style={{ font: "400 12.5px Archivo, sans-serif", color: C.ink }}>{f.item.place}</div>}
                {f.item.note && <div style={{ ...small, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{f.item.note}</div>}
                <Citations item={{ citations: citationsOf(f.item) }} sources={project.sources ?? []} onOpenPage={onOpenPage} />
                {from.map((r) => (
                  <div key={r.recordId} data-testid="fact-record" style={{ ...small, marginTop: 4 }}>
                    Record: {r.kind}, {r.when}{r.role ? `, as ${r.role}` : ""}{r.contradicts?.includes(f.label) && <strong style={{ color: C.focus, fontWeight: 600 }}> contradicts this</strong>}
                    {r.open && onOpenPage && <button style={{ ...mini, marginLeft: 8, padding: "1px 6px", fontSize: 10 }} onClick={() => onOpenPage(r.open)}>Open the page</button>}
                  </div>
                ))}
                <div style={{ ...small, marginTop: 3 }}>
                  <span style={{ color: f.item.verified ? "#34635C" : C.inkSoft, fontWeight: f.item.verified ? 600 : 400 }}>{f.item.verified ? "Verified" : "Not verified"}</span>
                  {ring && <span data-testid="fact-ring" style={{ color: ring === "weak" ? C.focus : C.inkSoft }}> · {ring === "none" && attached ? "No source cited; it rests on the evidence attached" : ringLine(f.item)}</span>}
                </div>
                {line && onChange && (
                  <div data-testid="weigh-line" style={{ ...small, marginTop: 3, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                    <span style={{ color: w.open ? C.focus : C.inkSoft, fontWeight: w.open ? 600 : 400 }}>{line}</span>
                    <button style={mini} aria-expanded={comparing === ref} aria-label={`${comparing === ref ? "Close the comparison of" : "Compare"} ${f.label}`} onClick={() => setComparing(comparing === ref ? null : ref)}>{comparing === ref ? "Close" : "Compare"}</button>
                  </div>
                )}
                {onChange && !(comparing === ref && w) && <Conclusion project={project} subject={{ kind: "fact", id: ref }} about={f.label} onChange={onChange} prompt={!!line && !w.open} />}
              </div>
              {onChange && comparing === ref && w && (
                <div style={{ gridColumn: "1 / -1", minWidth: 0 }}>
                  <Weigh fact={w} onChange={onChange} onOpenPage={onOpenPage} scroll={openAt === ref} />
                  <Conclusion project={project} subject={{ kind: "fact", id: ref }} about={f.label} onChange={onChange} prompt={!w.open} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
