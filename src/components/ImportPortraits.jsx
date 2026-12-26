import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../theme.js";
import { sha256Hex } from "../evidence/domain/hash.js";
import { blobKeyOf } from "../gedcomImport.js";
import { usePicture as withPicture, undoPicture } from "../models/portrait.js";
import { Modal } from "./Modal.jsx";
import { small, mini } from "./person/styles.js";

const PAGE = 20;

/** One picture as it would look, in its round. */
function Round({ picture, onBad }) {
  const [url, setUrl] = useState(null);
  useEffect(() => { const u = URL.createObjectURL(new Blob([picture.bytes], { type: picture.mimeType })); setUrl(u); return () => URL.revokeObjectURL(u); }, [picture]);
  return <span style={{ width: 64, height: 64, borderRadius: "50%", overflow: "hidden", flexShrink: 0, background: C.ruleFaint, border: `2px solid ${C.rule}` }}>{url && <img src={url} alt="" onError={onBad} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}</span>;
}

/**
 * After a GEDCOM import: the pictures of people in the file, each offered as a portrait with one click (PR #62 review, b).
 * @param {{ offers: ReturnType<import("../gedcomPortraits.js").portraitOffers>, project, storage, onChange(updater), onClose() }} props
 */
export default function ImportPortraits({ offers, project, storage, onChange, onClose }) {
  const [made, setMade] = useState({});   // personId → { path, sourceId }
  const [bad, setBad] = useState(new Set()), [busy, setBusy] = useState(null), [error, setError] = useState(""), [shown, setShown] = useState(PAGE);
  const has = (id) => !!project.people.find((p) => p.id === id)?.portrait;
  const use = async (personId, x) => {
    setBusy(personId); setError("");
    try {
      const blobKey = x.blobKey ?? blobKeyOf(await sha256Hex(x.bytes), x.path), sourceId = crypto.randomUUID(), before = made[personId];
      if (!x.blobKey) await storage.saveBlob(blobKey, new Blob([x.bytes], { type: x.mimeType }));
      onChange((p) => withPicture(before ? undoPicture(p, personId, before.sourceId) : p, personId, { sourceId, title: x.title, blobKey, fileName: x.fileName, mimeType: x.mimeType }));
      setMade((m) => ({ ...m, [personId]: { path: x.path, sourceId } }));
    } catch (e) { console.error("Meridian: could not save a portrait", e); setError(`Not saved: ${e.message}`); }
    setBusy(null);
  };
  const undo = (personId) => { const { sourceId } = made[personId]; onChange((p) => undoPicture(p, personId, sourceId)); setMade(({ [personId]: _, ...m }) => m); };   // eslint-disable-line no-unused-vars
  const n = offers.length, set = Object.keys(made).filter(has).length;
  return (
    <Modal title="Pictures of people" onClose={onClose} width={520} testId="import-portraits">
      <p style={{ font: "400 13px/1.5 Archivo, sans-serif", color: C.ink, margin: "0 0 10px" }}>The file has pictures of {n === 1 ? "1 person" : `${n} people`} without a portrait. Use a picture with one click; the round can be moved later on their page.</p>
      {error && <div role="alert" style={{ ...small, color: C.focus, marginBottom: 6 }}>{error}</div>}
      <ul style={{ listStyle: "none", margin: 0, padding: 0, overflowY: "auto", minHeight: 0 }}>
        {offers.slice(0, shown).map((o) => (
          <li key={o.personId} aria-label={o.name} style={{ borderTop: `1px solid ${C.ruleFaint}`, padding: "8px 0" }}>
            <div style={{ font: "600 13px Archivo, sans-serif", color: C.ink, marginBottom: 5 }}>{o.name}</div>
            {o.pictures.map((x) => {
              const used = made[o.personId]?.path === x.path && has(o.personId), key = `${o.personId}|${x.path}`;
              return (
                <div key={x.path} style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 6 }}>
                  <Round picture={x} onBad={() => setBad((b) => new Set([...b, key]))} />
                  <span style={{ ...small, flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{x.title}{x.title.includes(x.fileName) ? "" : ` · ${x.fileName}`}</span>
                  {bad.has(key) ? <span style={small}>This browser cannot show it.</span>
                    : used ? <span role="status" style={{ ...small, color: C.ink, whiteSpace: "nowrap" }}>Portrait set <button style={mini} aria-label={`Undo the portrait of ${o.name}`} onClick={() => undo(o.personId)}>Undo</button></span>
                      : <button style={mini} disabled={!!busy} aria-label={`Use ${x.fileName} as the portrait of ${o.name}`} onClick={() => use(o.personId, x)}>Use as portrait</button>}
                </div>);
            })}
          </li>))}
      </ul>
      {n > shown && <button style={{ ...mini, alignSelf: "flex-start", marginTop: 6 }} onClick={() => setShown((k) => k + PAGE)}>Show more people ({n - shown})</button>}
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10, marginTop: 12 }}>
        <span style={{ ...small, flex: 1 }}>Import the file again to see those you leave now.</span>
        <button style={btnStyle(true)} onClick={onClose}>{set ? "Done" : "Not now"}</button>
      </div>
    </Modal>
  );
}
