import React, { useState } from "react";
import { C, btnStyle } from "../theme.js";
import { Modal } from "./Modal.jsx";

// Check the tree (feature review, round 1): the dates that cannot be right, then the unlikely ones (models/treeCheck.js).
// Nothing is changed here: a finding opens its facts, or is put aside with "It is right".

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const PAGE = 50;
const TITLE = { impossible: "Impossible", unlikely: "Unlikely" };

/** @param {{ open, aside, nameOf: (id) => string, onOpenFact, onOpenFamily, onAdopted: (childId, parent) => void, onRight: (id, right) => void, onClose }} props */
export default function TreeCheck({ open, aside, nameOf, onOpenFact, onOpenFamily, onAdopted, onRight, onClose }) {
  const [count, setCount] = useState(PAGE);
  const [showAside, setShowAside] = useState(false);
  const buttons = (f) => (
    <>
      {f.facts.map((x) => <button key={`${x.personId}:${x.kind}:${x.itemId}`} style={mini} onClick={() => onOpenFact(x)} title={`${x.label} of ${nameOf(x.personId)}`}>
        Open {new Set(f.facts.map((y) => y.personId)).size > 1 ? `${nameOf(x.personId)}: ` : ""}{x.label}</button>)}
      {f.family && <button style={mini} onClick={() => onOpenFamily(f.personId)}>Open the family of {nameOf(f.personId)}</button>}
    </>
  );
  const shown = open.slice(0, count);
  return (
    <Modal title="Check the tree" onClose={onClose} width={620} testId="tree-check">
      <div style={small}>Dates that do not fit together. Nothing is changed or blocked: open a fact to correct it, or say that it is right. If one of its dates changes, it is checked again.</div>
      {!open.length && <div data-testid="tree-check-empty" style={{ ...small, color: C.ink, margin: "10px 0" }}>Every date of the tree fits{aside.length ? ", or you said it is right" : ""}.</div>}
      {["impossible", "unlikely"].map((level) => {
        const list = shown.filter((f) => f.level === level);
        return list.length > 0 && (
          <section key={level}>
            <h3 style={{ font: "600 14px Fraunces, Georgia, serif", color: level === "impossible" ? C.focus : C.ink, margin: "12px 0 4px" }}>{TITLE[level]} ({open.filter((f) => f.level === level).length})</h3>
            {list.map((f) => (
              <div key={f.id} data-testid="tree-finding" style={{ borderTop: `1px solid ${C.rule}`, padding: "7px 0" }}>
                <div style={{ font: "500 12.5px Archivo, sans-serif", color: C.ink, lineHeight: 1.45 }}>{f.text}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                  {buttons(f)}
                  {f.parent && <button style={mini} onClick={() => onAdopted(f.personId, f.parent)} title={`The ${f.parent} adopted ${nameOf(f.personId)}: noted in the family, and the age is not checked any more`}>Adopted</button>}
                  <button style={mini} onClick={() => onRight(f.id, true)} title="You looked and the dates are right: it leaves this list and the count">It is right</button>
                </div>
              </div>
            ))}
          </section>
        );
      })}
      {open.length > count && <button style={{ ...mini, marginTop: 6 }} onClick={() => setCount((n) => n + PAGE)}>Show more ({open.length - count})</button>}
      {aside.length > 0 && (
        <div data-testid="tree-aside" style={{ marginTop: 12, paddingTop: 8, borderTop: `1px solid ${C.rule}` }}>
          <button style={mini} aria-expanded={showAside} onClick={() => setShowAside((v) => !v)}>{showAside ? "Hide" : "Show"} put aside ({aside.length})</button>
          {showAside && aside.map((f) => (
            <div key={f.id} style={{ ...small, display: "flex", gap: 8, alignItems: "baseline", marginTop: 4 }}>
              <span style={{ flex: 1 }}>{f.text}</span><button style={mini} onClick={() => onRight(f.id, false)}>Look again</button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
