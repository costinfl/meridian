import React from "react";
import { C } from "../../theme.js";
import { hasOldScript, toLatin } from "../../evidence/domain/transliterate.js";

// The modern Latin reading of a text written in Romanian Cyrillic or the transitional alphabet, in grey beside it.
// Only a display: what is stored is the text as written.
export default function LatinHint({ text, block = false }) {
  if (!text || !hasOldScript(text)) return null;
  const style = { font: "italic 400 11.5px Archivo, sans-serif", color: C.inkSoft, fontWeight: 400 };
  return block
    ? <div data-testid="latin-hint" title="modern Latin reading (Meridian's transliteration; the text as written is kept)" style={style}>{toLatin(text)}</div>
    : <span data-testid="latin-hint" title="modern Latin reading (Meridian's transliteration; the text as written is kept)" style={style}> ({toLatin(text)})</span>;
}
