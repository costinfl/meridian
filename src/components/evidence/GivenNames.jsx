import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { getOwnGivenNames, addOwnGivenName, removeOwnGivenName } from "../../conclusions/givenNames.js";
import { givenNameBook } from "../../resolve/givenNames.js";

// Given names (PR #46 review, a): the Archives indexes give no sex, so Matches reads it from the given names it knows.
// Here you add the names its lists lack (or set the sex of one they know), kept on this device.
const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px" };
const SEX = { M: "a man's name", F: "a woman's name", both: "a man's and a woman's name" };

export default function GivenNames({ storage }) {
  const [list, setList] = useState(null);
  const [form, setForm] = useState({ name: "", sex: "M" });
  const [msg, setMsg] = useState("");
  useEffect(() => { getOwnGivenNames(storage).then(setList); }, [storage]);
  if (list === null) return null;
  const known = form.name.trim() ? givenNameBook().known(form.name.trim()).sex : null;
  const add = async () => {
    try { setList(await addOwnGivenName(storage, form)); setMsg(`Added: ${form.name.trim()}, ${SEX[form.sex]}.`); setForm({ name: "", sex: form.sex }); }
    catch (e) { setMsg(e.message); }
  };
  const remove = async (x) => { setList(await removeOwnGivenName(storage, x.name)); setMsg(`Removed: ${x.name}.`); };
  return (
    <div data-testid="given-names" style={{ marginTop: 16 }}>
      <div style={{ font: "700 13px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Given names</div>
      <div style={small}>
        The Archives indexes do not say whether a row is a man or a woman, so Matches reads it from the given names it
        knows (common Romanian, Hungarian and German names). Add the names it lacks, or set the sex of one it reads
        wrongly. Kept on this device.
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", margin: "6px 0" }}>
        <input aria-label="Given name" placeholder="given name, e.g. Tănase" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={{ ...input, width: 160 }} />
        <select aria-label="Sex" value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })} style={input}>
          <option value="M">man</option><option value="F">woman</option>
        </select>
        <button style={mini} disabled={!form.name.trim()} onClick={add}>Add name</button>
        {known && <span style={small}>Known already as {SEX[known]}.</span>}
      </div>
      {msg && <div role="status" style={{ ...small, color: C.ink }}>{msg}</div>}
      {!list.length && <div style={small}>No names of your own yet.</div>}
      <ul style={{ listStyle: "none", margin: "4px 0 0", padding: 0, maxHeight: 200, overflowY: "auto" }}>
        {list.map((x) => (
          <li key={x.name} data-testid="given-name" style={{ ...small, color: C.ink, display: "flex", gap: 8, alignItems: "center", borderTop: `1px solid ${C.ruleFaint}`, padding: "2px 0" }}>
            <span style={{ flex: 1 }}>{x.name}</span><span style={small}>{x.sex === "M" ? "man" : "woman"}</span>
            <button style={mini} aria-label={`Remove ${x.name}`} onClick={() => remove(x)}>Remove</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
