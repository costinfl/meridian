import { C, btnStyle } from "../../theme.js";

// What the parts of the person page share.
export const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
export const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
export const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px" };
export const head = { font: "700 11px Archivo, sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: C.inkSoft, width: 70 };
/** A command that should not stand out: a word to click. */
export const quiet = { border: "none", background: "none", padding: 0, font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, textDecoration: "underline", textUnderlineOffset: 2, cursor: "pointer" };
