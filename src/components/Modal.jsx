import React, { useEffect, useRef } from "react";
import { C } from "../theme.js";

// What Escape closes: the dialogs and panels open now, the last one opened first (feature review, round 1).
const open = [];

/** Escape closes this one while it is on top. A field that uses Escape itself (preventDefault) keeps it. */
export function useEscape(onClose, active = true) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    if (!active) return undefined;
    const me = {};
    open.push(me);
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || open[open.length - 1] !== me) return;
      e.preventDefault();   // one Escape, one dialog
      latest.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); open.splice(open.indexOf(me), 1); };
  }, [active]);
}

/** `dirty`: something typed is not saved, so Escape, × and a click outside ask first (Cancel does not). */
export function Modal({ title, children, onClose, width = 380, dirty = false, zIndex = 100, testId = undefined }) {
  const close = () => { if (!dirty || window.confirm("Close without saving your changes?")) onClose?.(); };
  useEscape(close);
  return (
    <div
      onMouseDown={close}
      style={{
        position: "fixed", inset: 0, background: "rgba(25,32,28,.45)",
        zIndex, display: "flex", alignItems: "center", justifyContent: "center",
      }}
    >
      <div
        role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} data-testid={testId}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          background: C.paperHi, border: `1px solid ${C.ink}`, borderRadius: 4, boxSizing: "border-box",
          padding: 18, width, maxWidth: "92vw",
          boxShadow: "0 12px 40px rgba(20,28,24,.35)",
          maxHeight: "85vh", display: "flex", flexDirection: "column",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 12, flexShrink: 0 }}>
          <div style={{ flex: 1, minWidth: 0, font: "700 15px Fraunces, Georgia, serif", color: C.ink }}>{title}</div>
          <button onClick={close} aria-label="Close this window" title="Close (Esc)"
            style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft, font: "400 20px Archivo, sans-serif", lineHeight: "20px", padding: "0 4px", flexShrink: 0 }}>×</button>
        </div>
        <div style={{ overflowY: "auto", flex: 1 }}>{children}</div>
      </div>
    </div>
  );
}
