import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { getGeoNamesUsername, saveGeoNamesUsername } from "../../gazetteer/geonames.js";

// GeoNames account (gazetteer): your own free user name, kept on this device only. Places → Look up uses it for
// villages Wikidata lacks; only place names and GeoNames ids are sent.
const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px" };

export default function GeoNamesSettings({ storage }) {
  const [name, setName] = useState(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { getGeoNamesUsername(storage).then(setName); }, [storage]);
  if (name === null) return null;
  const save = async () => { const v = await saveGeoNamesUsername(storage, name); setName(v); setMsg(v ? `Saved: Look up in Places also asks GeoNames as ${v}.` : "Removed: Look up asks Wikidata only."); };
  return (
    <div data-testid="geonames-settings" style={{ marginTop: 16 }}>
      <div style={{ font: "700 13px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>GeoNames account</div>
      <div style={small}>
        For villages Wikidata lacks, <strong>Look up</strong> in Places also asks GeoNames. It needs your own free
        account (<a href="https://www.geonames.org/login" target="_blank" rel="noreferrer" style={{ color: C.slate }}>sign up</a>, then
        enable "free web services" on your account page). The user name stays on this device; only place names are sent.
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", margin: "6px 0" }}>
        <input aria-label="GeoNames user name" placeholder="GeoNames user name" value={name} onChange={(e) => setName(e.target.value)} style={{ ...input, width: 200 }} />
        <button style={mini} onClick={save}>Save</button>
      </div>
      {msg && <div role="status" style={{ ...small, color: C.ink }}>{msg}</div>}
    </div>
  );
}
