import React, { useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { LETTERS } from "../../evidence/domain/transliterate.js";

// A palette of the letters of Romanian Cyrillic and the transitional alphabet. A click types the letter into the
// text box you were in (at the cursor), Shift+click its capital; the box keeps the focus. Each letter shows how it
// reads in Latin, so the old letters can be typed without knowing them.

let lastField = null;   // the text box last focused on the page (the palette's buttons never take the focus)
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && /^(text|search|)$/.test(t.type))) lastField = t;
  });
}

/** Type text into an input or textarea at its cursor, as if typed (React's onChange runs). */
export function insertAtCursor(el, text) {
  if (!el || !el.isConnected) return false;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const s = el.selectionStart ?? el.value.length, e = el.selectionEnd ?? s;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, el.value.slice(0, s) + text + el.value.slice(e));
  el.setSelectionRange?.(s + text.length, s + text.length);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  return true;
}

const PANEL = 420;   // the palette's width in pixels
const keep = (e) => e.preventDefault();   // a mousedown that keeps the focus in the text box

export default function OldLetters({ label = "Old Romanian letters" }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [alignRight, setAlignRight] = useState(false);
  const anchor = useRef(null);
  const toggle = () => {   // open towards the side with room, so the palette never runs off the window
    const r = anchor.current?.getBoundingClientRect();
    if (r && typeof window !== "undefined") setAlignRight(r.left + PANEL > window.innerWidth - 8);
    setOpen(!open);
  };
  const type = (l, upper) => { if (!insertAtCursor(lastField, upper ? l.up : l.ch)) setMsg("Click in a text box first."); else setMsg(""); };
  const group = (title, list) => (
    <div>
      <div style={{ font: "600 9.5px Archivo, sans-serif", color: C.inkSoft, marginBottom: 2 }}>{title}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
      {list.map((l) => (
        <button key={l.ch} type="button" onMouseDown={keep} onClick={(e) => type(l, e.shiftKey)} aria-label={`${l.ch}, reads ${l.latin}`}
          title={`${l.ch} ${l.up} — reads “${l.latin}”${l.note ? ` (${l.note})` : ""}. Shift+click: capital.`}
          style={{ ...btnStyle(false), padding: "0 3px", minWidth: 24, display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1.1 }}>
          <span style={{ font: "500 15px Georgia, serif" }}>{l.ch}</span>
          <span style={{ font: "500 8.5px Archivo, sans-serif", color: C.inkSoft }}>{l.latin}</span>
        </button>
      ))}
      </div>
    </div>
  );
  return (
    <span ref={anchor} data-testid="old-letters" style={{ position: "relative", display: "inline-block" }}>
      <button type="button" onMouseDown={keep} onClick={toggle} aria-expanded={open} aria-label={label} title={`${label}: type Cyrillic and transitional-alphabet letters`}
        style={{ ...btnStyle(open), padding: "0 6px", font: "500 13px Georgia, serif" }}>ꙟ</button>
      {open && (
        <div role="group" aria-label={label} style={{ position: "absolute", zIndex: 30, top: "100%", ...(alignRight ? { right: 0 } : { left: 0 }), marginTop: 2, width: PANEL, maxWidth: "calc(100vw - 16px)", boxSizing: "border-box", padding: 6, background: C.paperHi, border: `1px solid ${C.rule}`, borderRadius: 4, boxShadow: "0 4px 14px rgba(0,0,0,.12)", display: "grid", gap: 4 }}>
          {group("Old letters", LETTERS.filter((l) => l.archaic || ["ъ", "ь", "ы"].includes(l.ch)))}
          {group("Cyrillic", LETTERS.filter((l) => !l.archaic && !["ъ", "ь", "ы"].includes(l.ch)))}
          <span style={{ font: "400 10px Archivo, sans-serif", color: C.inkSoft }}>Click a letter to type it where your cursor is; Shift+click for the capital. The small caption is how it reads.</span>
          {msg && <span role="status" style={{ font: "400 10.5px Archivo, sans-serif", color: C.focus }}>{msg}</span>}
        </div>
      )}
    </span>
  );
}
