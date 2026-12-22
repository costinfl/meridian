import React, { useMemo, useState } from "react";
import { C, btnStyle } from "../theme.js";
import { displayName } from "../models/project.js";
import { searchPeople } from "../models/peopleSearch.js";

const SHOWN = 50;
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "4px 6px", boxSizing: "border-box" };
const lifeYears = (p) => `${p.birth?.year ?? "?"}–${p.death?.year ?? "…"}`;

/**
 * Pick a person by typing (feature review, round 1): part of a name or a year; arrows and Enter, or a click.
 * `current`: a person shown in the box while nothing is typed; `alwaysOpen`: the list stays (in a dialog of its own);
 * `floating`: the list opens over the page; `note(p)`: words beside a name; `onNew(name)`: offers a new person of the
 * name typed. The list closes with Escape before the dialog around it does.
 */
export default function PeoplePicker({ label, people, onPick, onNew = null, current = null, note = null, alwaysOpen = false, floating = false, width = 170, placeholder = "name or year", maxHeight = 220, empty = "Nobody found." }) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(false);
  const [at, setAt] = useState(0);
  const open = alwaysOpen || active;
  const found = useMemo(() => (open ? searchPeople(people, text) : []), [open, people, text]);
  const list = found.slice(0, SHOWN), name = text.trim();
  const rows = list.length + (onNew && name ? 1 : 0);
  const done = () => { setText(""); setAt(0); setActive(false); };
  const choose = (i) => { if (i < list.length) { const p = list[i]; done(); onPick(p); } else if (onNew && name) { done(); onNew(name); } };
  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setActive(true); setAt((i) => Math.max(0, Math.min(rows - 1, i + (e.key === "ArrowDown" ? 1 : -1)))); }
    else if (e.key === "Enter") { if (open && rows) { e.preventDefault(); choose(at); } }
    else if (e.key === "Escape" && ((active && !alwaysOpen) || text)) { e.preventDefault(); done(); }
  };
  const option = (i, key, children) => (
    <button key={key} type="button" role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setAt(i)} onClick={() => choose(i)}
      ref={i === at ? (el) => el?.scrollIntoView?.({ block: "nearest" }) : undefined}
      style={{ ...btnStyle(false), border: "none", background: i === at ? C.paper : "none", textAlign: "left", display: "flex", justifyContent: "space-between", gap: 10, padding: "4px 7px", width: "100%", flexShrink: 0 }}>{children}</button>
  );
  return (
    <span style={{ position: "relative", display: alwaysOpen ? "block" : "inline-block", width: alwaysOpen ? "100%" : undefined }}>
      <input role="combobox" aria-label={label} aria-expanded={open} aria-autocomplete="list" autoComplete="off" value={text}
        placeholder={current && !active ? displayName(current) : placeholder}
        onFocus={() => setActive(true)} onClick={() => setActive(true)} onBlur={() => { if (!alwaysOpen) done(); }}
        onChange={(e) => { setText(e.target.value); setAt(0); setActive(true); }} onKeyDown={onKeyDown}
        className={current ? "people-picker-current" : undefined}
        style={{ ...input, width: alwaysOpen ? "100%" : width, ...(current ? { font: "600 12px Archivo, sans-serif", background: C.paperHi, border: `1px solid ${C.ink}` } : {}) }} />
      {current && <style>{`.people-picker-current:not(:focus)::placeholder { color: ${C.ink}; opacity: 1; }`}</style>}
      {open && (
        <div role="listbox" aria-label={`${label}: people`} style={{ display: "flex", flexDirection: "column", maxHeight, overflowY: "auto", marginTop: 4, background: C.paperHi, border: `1px solid ${C.rule}`, borderRadius: 3,
          ...(floating ? { position: "absolute", top: "100%", left: 0, zIndex: 40, minWidth: 300, border: `1px solid ${C.ink}`, boxShadow: "0 6px 18px rgba(0,0,0,.18)" } : alwaysOpen ? {} : { minWidth: 300 }) }}>
          {list.map((p, i) => option(i, p.id, <>
            <span>{displayName(p) || "Unnamed"}{note?.(p) && <em style={{ font: "italic 500 10.5px Fraunces, Georgia, serif", color: C.inkSoft }}> {note(p)}</em>}</span>
            <span style={{ font: "400 11px 'IBM Plex Mono', monospace", color: C.inkSoft, whiteSpace: "nowrap" }}>{lifeYears(p)}</span></>))}
          {onNew && name && option(list.length, "new", <span>+ new person “{name}”</span>)}
          {!list.length && <div style={{ font: "500 12px Archivo, sans-serif", color: C.inkSoft, padding: "5px 7px" }}>{people.length ? empty : "Nobody to choose."}{onNew && !name ? " Type a name to add a new person." : ""}</div>}
          {found.length > SHOWN && <div style={{ font: "500 11px Archivo, sans-serif", color: C.inkSoft, padding: "5px 7px" }}>{found.length - SHOWN} more: type more of the name</div>}
        </div>
      )}
    </span>
  );
}
