import React from "react";
import { C } from "../../theme.js";
import { small } from "../person/styles.js";
import { sayField } from "./words.js";

/** Where two wordings differ, which to keep. `fields`: differing(…); `picks`: { field: "mine" | "theirs" }. */
export default function ChooseWords({ fields, picks, onPick, mine, theirs }) {
  return fields.map((d) => (
    <fieldset key={d.field} style={{ border: "none", padding: 0, margin: "0 0 8px", minWidth: 0 }}>
      <legend style={{ ...small, fontWeight: 700, padding: 0 }}>{d.label}</legend>
      {[["mine", mine], ["theirs", theirs]].map(([k, where]) => (
        <label key={k} style={{ ...small, color: C.ink, display: "block", overflowWrap: "anywhere" }}>
          <input type="radio" name={`words-${d.field}`} checked={(picks[d.field] ?? "mine") === k} onChange={() => onPick({ ...picks, [d.field]: k })} /> {sayField(d.field, d[k])} <span style={{ color: C.inkSoft }}>({where})</span>
        </label>))}
    </fieldset>));
}
/** The words after the choice: `base` with the picked fields of the other side. */
export const chosenWords = (base, fields, picks) => ({ ...base, ...Object.fromEntries(fields.filter((d) => picks[d.field] === "theirs").map((d) => [d.field, d.theirs])) });
