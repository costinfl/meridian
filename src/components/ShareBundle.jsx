import React from "react";
import { C, btnStyle } from "../theme.js";
import { displayName } from "../models/project.js";
import { Modal } from "./Modal.jsx";

const text = { font: "400 13px/1.55 Archivo, sans-serif", color: C.ink, margin: "0 0 10px" };
const listed = (people) => { const n = people.map((p) => displayName(p) || "Unnamed"); return n.length > 6 ? `${n.slice(0, 5).join(", ")} and ${n.length - 5} more` : n.join(", "); };

/**
 * Exporting a bundle when living people have portraits: include them, or leave them out (reviewer's choice, 2026-12-22).
 * @param {{ plan: ReturnType<import("../models/portrait.js").withoutLivingPortraits>, onInclude(), onLeaveOut(), onClose() }} props
 */
export default function ShareBundle({ plan, onInclude, onLeaveOut, onClose }) {
  const n = plan.people.length, one = n === 1;
  return (
    <Modal title="Portraits of living people" onClose={onClose} width={440} testId="share-bundle">
      <p style={text}>{one ? "1 living person has a portrait" : `${n} living people have portraits`}: {listed(plan.people)}. Include {one ? "it" : "them"} in this file, or leave {one ? "it" : "them"} out?</p>
      {plan.kept.map(({ source, why }) => <p key={source.id} data-testid="share-kept" style={{ ...text, color: C.focus }}>The picture “{source.title}” is in the file either way: {why}.</p>)}
      <p style={{ ...text, color: C.inkSoft }}>Everything else about living people is in the file in both cases. Your own project does not change. A file without the portraits does not count as a backup.</p>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
        <button style={btnStyle(false)} onClick={onClose}>Cancel</button>
        <button style={btnStyle(false)} onClick={onInclude}>Include {one ? "it" : "them"}</button>
        <button style={btnStyle(true)} onClick={onLeaveOut}>Leave {one ? "it" : "them"} out</button>
      </div>
    </Modal>
  );
}
