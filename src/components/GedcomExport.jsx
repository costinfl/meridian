import React, { useEffect, useMemo, useState } from "react";
import { checkedWeakUnverified } from "../conclusions/weakCitations.js";
import { C, btnStyle } from "../theme.js";
import { Modal } from "./Modal.jsx";
import { gedcomPackage } from "../gedcomZip.js";
import { withholdLiving } from "../gedcomLiving.js";
import { livingPeople } from "../models/living.js";
import { displayName } from "../models/project.js";
import { researchNotes } from "../conclusions/researchLog.js";
import { portraitOf } from "../models/portrait.js";

// Export GEDCOM with sources (2026-12-19): the version (5.5.1 or 7.0), the records' images in a zip, and what goes out.
// An image is the record's box cut from its page; the citation's PAGE names the whole page (PR #52 review, b).
// With the evidence layer on, each fact cites the confirmed values it was read from and each record accepted in
// Matches is cited (on the fact it agrees with, or as its own event); only confirmed values and accepted links.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The image of a page for the export: the page cache, else rendered from the stored copy; turned like the page. */
export async function exportPageImage({ library, storage, pageId }) {
  const page = await library.pages.getPage(pageId);
  if (!page) return null;
  let img = null;
  for (const v of ["max2000", "max1600"]) { img = await library.pageCache.get(page.id, v); if (img) break; }
  if (!img) {
    const [{ getPageImage, loadCopyBytes, openDocument }, { getLinkedFolder, folderPermission }, { browserEngines }] = await Promise.all([
      import("../ingest/documents.js"), import("../ingest/index.js"), import("../ingest/engines.browser.js")]);
    const copy = await library.copies.get(page.copyId);
    if (!copy) return null;
    let folderHandle = null;
    if (copy.storage?.mode === "folder") {
      const f = await getLinkedFolder(storage).catch(() => null);
      folderHandle = f?.handle && (await folderPermission(f.handle, { request: true }).catch(() => "denied")) === "granted" ? f.handle : null;
      if (!folderHandle) return null;
    }
    const doc = await openDocument({ fileName: copy.fileName, bytes: await loadCopyBytes({ storage, copy, folderHandle }), engines: browserEngines() });
    try { img = await getPageImage({ library, page, doc, maxSide: 2000 }); } finally { await doc.close().catch(() => {}); }
  }
  if (!img?.bytes) return null;
  return page.rotation ? turned(img, page.rotation) : img;
}

/** A record's image for the export: its box (a little margin around it) cut from the page, turned like the page. */
export async function exportRecordImage({ library, storage, image }) {
  const page = await library.pages.getPage(image.pageId);
  if (!page) return null;
  let img = null;
  for (const v of ["max2000", "max1600"]) { img = await library.pageCache.get(page.id, v); if (img) break; }
  if (!img) {
    // rendered now from the stored copy, which also caches it: cut from the cached (unturned) image
    if (!(await exportPageImage({ library, storage, pageId: page.id }))) return null;
    img = await library.pageCache.get(page.id, "max2000");
    if (!img) return null;
  }
  return cut(img, image.box, page.rotation ?? 0);
}

const MARGIN = 0.01;   // of the page, around the box
async function cut(img, box, rotation) {
  const whole = !box || (box.x0 <= 0 && box.y0 <= 0 && box.x1 >= 1 && box.y1 >= 1);
  if (whole) return rotation ? turned(img, rotation) : img;
  try {
    const bmp = await createImageBitmap(new Blob([img.bytes], { type: img.mimeType }));
    const x0 = Math.max(0, box.x0 - MARGIN), y0 = Math.max(0, box.y0 - MARGIN), x1 = Math.min(1, box.x1 + MARGIN), y1 = Math.min(1, box.y1 + MARGIN);
    const sx = Math.round(x0 * bmp.width), sy = Math.round(y0 * bmp.height), sw = Math.max(1, Math.round((x1 - x0) * bmp.width)), sh = Math.max(1, Math.round((y1 - y0) * bmp.height));
    return await draw(bmp, rotation, { sx, sy, sw, sh }) ?? img;
  } catch { return img; }
}

// draw (a part of) an image turned by 0, 90, 180 or 270 degrees, as a JPEG
async function draw(bmp, rotation, { sx = 0, sy = 0, sw = bmp.width, sh = bmp.height } = {}) {
  const side = rotation % 180 !== 0;
  const canvas = document.createElement("canvas");
  canvas.width = side ? sh : sw; canvas.height = side ? sw : sh;
  const g = canvas.getContext("2d");
  g.translate(canvas.width / 2, canvas.height / 2); g.rotate((rotation * Math.PI) / 180); g.drawImage(bmp, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
  const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.9));
  return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: "image/jpeg" } : null;
}

// the stored image turned as the page is shown (90, 180, 270 degrees), as a JPEG
async function turned(img, rotation) {
  try { return (await draw(await createImageBitmap(new Blob([img.bytes], { type: img.mimeType })), rotation)) ?? img; } catch { return img; }
}
/**
 * The dialog. `loadEvidence()` gives the evidence of the export (gedcomEvidence) or null without the evidence layer;
 * `loadImage(page)` a page's image; `loadPortrait({ source, frame })` a portrait cut from its picture; `onDownload(blob, fileName)` saves the file.
 */
export default function GedcomExport({ people: allPeople, families: allFamilies = [], toJoin = 0, onNotLiving = null, conclusions = null, project = null, sources, baseName, loadEvidence, loadImage, loadPortrait = null, onDownload, onDone, onClose }) {
  const [allEvidence, setEvidence] = useState(undefined);   // undefined: reading; null: no evidence layer
  const [version, setVersion] = useState("5.5.1");
  const [withImages, setWithImages] = useState(true);
  const [withPortraits, setWithPortraits] = useState(true);
  const [withLog, setWithLog] = useState(false);   // the research log: only when asked for (2026-12-26)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    (loadEvidence ? loadEvidence() : Promise.resolve(null)).then((e) => { if (live) setEvidence(e); }).catch((e) => { if (live) { setEvidence(null); setError(`The records could not be read: ${e.message}`); } });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // who may be alive, and what the file says about them
  const [mode, setMode] = useState("living");
  const living = useMemo(() => livingPeople(allPeople), [allPeople]);
  const { people, families, evidence } = useMemo(() => withholdLiving({ people: allPeople, families: allFamilies, evidence: allEvidence }, living.map((p) => p.id), mode), [allPeople, allFamilies, allEvidence, living, mode]);
  const withheld = living.length && mode !== "full" ? `${plural(living.length, "living person", "living people")} ${mode === "omit" ? "left out" : "as “Living”"}` : "";

  const facts = Object.values(evidence?.factCitations ?? {}).filter((l) => l.some((c) => !c.contradicts)).length;
  const records = Object.values(evidence?.linkedRecords ?? {}).reduce((n, l) => n + l.length, 0);
  const pages = evidence?.images?.length ?? 0;
  const checkedWeak = checkedWeakUnverified(people);   // written though not verified (PR #56 review, a)
  const checkedLine = checkedWeak ? `${plural(checkedWeak, "fact")} on weak citations, checked, included (not verified)` : "";
  const images = withImages && pages > 0;
  // of the people written out: a living one's only in full (PR #65 review, b)
  const faces = useMemo(() => (loadPortrait ? people.filter((p) => !p.withheld && portraitOf(sources, p)).length : 0), [people, sources, loadPortrait]);
  const all = useMemo(() => researchNotes(project), [project]), log = useMemo(() => researchNotes(project, mode === "full" ? [] : living.map((p) => p.id)), [project, living, mode]);
  const logged = withLog && log.written > 0;
  const go = async () => {
    setBusy(true); setError("");
    try {
      const out = await gedcomPackage({ people, families, sources, version, evidence, conclusions, research: logged ? log.notes : null, withImages: images, loadImage, withPortraits: withPortraits && faces > 0, loadPortrait, baseName });
      onDownload(out.bytes ? new Blob([out.bytes], { type: out.mimeType }) : new Blob([out.text], { type: out.mimeType }), out.fileName);
      onDone?.(`Exported GEDCOM ${version}${facts + records ? ` with ${plural(facts, "fact")} cited and ${plural(records, "linked record")}` : ""}${images ? `, ${plural(out.images, "record image")}` : ""}${out.missing ? ` (${plural(out.missing, "record")} without an image)` : ""}${out.portraits ? `, ${plural(out.portraits, "portrait")}` : ""}${out.missingPortraits ? ` (${plural(out.missingPortraits, "portrait")} could not be read)` : ""}${logged ? `, ${plural(log.written, "entry", "entries")} of the research log` : ""}${checkedLine ? `; ${checkedLine}` : ""}${withheld ? `; ${withheld}` : ""}`);
    } catch (e) { setError(`Export failed: ${e.message}`); setBusy(false); }
  };

  return (
    <Modal title="Export GEDCOM" testId="gedcom-export" width={480} onClose={() => { if (!busy) onClose?.(); }}>
      <div>
        <div style={small}>Verified facts of your tree, facts with confirmed records behind them, and facts on weak citations you checked (no better source), for other genealogy programs. With the evidence layer, each fact cites the records it was read from, and the records you accepted in Matches are cited too (confirmed values and accepted links only).</div>
        <fieldset style={{ border: "none", padding: 0, margin: "10px 0" }}>
          <legend style={{ ...small, color: C.ink, fontWeight: 700 }}>Version</legend>
          <label style={{ ...small, display: "block" }}><input type="radio" name="gedver" checked={version === "5.5.1"} onChange={() => setVersion("5.5.1")} /> 5.5.1 — read by most programs</label>
          <label style={{ ...small, display: "block" }}><input type="radio" name="gedver" checked={version === "7.0"} onChange={() => setVersion("7.0")} /> 7.0 — the newer standard (a GEDZIP with images)</label>
        </fieldset>
        <label style={{ ...small, display: "block", opacity: pages ? 1 : 0.6 }}>
          <input type="checkbox" checked={images} disabled={!pages} onChange={(e) => setWithImages(e.target.checked)} /> Include the records' images ({version === "7.0" ? ".gdz" : ".zip"}; each record cut from its page)
        </label>
        {faces > 0 && <label style={{ ...small, display: "block" }}>
          <input type="checkbox" checked={withPortraits} onChange={(e) => setWithPortraits(e.target.checked)} /> Include the portraits ({version === "7.0" ? ".gdz" : ".zip"}; only what is inside the frame, not the whole picture)
        </label>}
        {all.written > 0 && <label style={{ ...small, display: "block", opacity: log.written ? 1 : 0.6 }}>
          <input type="checkbox" checked={logged} disabled={!log.written} onChange={(e) => setWithLog(e.target.checked)} /> Include the research log, as notes on each person ({plural(log.written, "entry", "entries")}{log.left ? `; ${log.left} about living people left out` : ""}; not what is still to look)
        </label>}
        <div data-testid="gedcom-counts" style={{ ...small, color: C.ink, margin: "8px 0" }}>
          {evidence === undefined ? "Reading the records…" : `${plural(people.length, "person", "people")} · ${plural(facts, "fact")} with sources · ${plural(records, "linked record")} · ${plural(pages, "record image")}${faces ? ` · ${plural(faces, "portrait")}` : ""}${checkedLine ? ` · ${checkedLine}` : ""}`}
        </div>
        {living.length > 0 && (
          <fieldset data-testid="gedcom-living" style={{ border: `1px solid ${C.rule}`, borderRadius: 3, padding: "6px 10px", margin: "8px 0" }}>
            <legend style={{ ...small, color: C.ink, fontWeight: 700 }}>{plural(living.length, "living person", "living people")}</legend>
            {[["living", "As “Living”: only their place in the family"], ["omit", "Leave out"], ["full", "In full"]].map(([m, words]) => (
              <label key={m} style={{ ...small, display: "block" }}><input type="radio" name="gedliving" checked={mode === m} onChange={() => setMode(m)} /> {words}</label>
            ))}
            <div style={{ maxHeight: 110, overflowY: "auto", margin: "4px 0" }}>
              {living.map((p) => <div key={p.id} style={{ ...small, color: C.ink }}>{displayName(p)}{p.birth?.year ? ` (b. ${p.birth.year})` : ""}{" "}
                {onNotLiving && <button style={{ ...small, background: "none", border: "none", padding: 0, textDecoration: "underline", cursor: "pointer" }} aria-label={`${displayName(p)} is not living`} onClick={() => onNotLiving(p.id)}>not living</button>}</div>)}
            </div>
            <div style={small}>{mode === "full" ? "Everything about them is written." : "Their marriages are left out too, and the words and images of records they are in. Names typed in other people's notes, labels, sources, citations or research log are not searched: check those yourself."}</div>
          </fieldset>
        )}
        {toJoin > 0 && <div data-testid="gedcom-to-join" style={small}>{plural(toJoin, "couple has", "couples have")} a marriage or divorce as separate events; those are written as events, not as MARR or DIV. Join them on their page (click a person's name).</div>}
        {error && <div role="alert" style={{ ...small, color: C.accent ?? C.ink }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
          <button style={btnStyle(false)} onClick={onClose}>Cancel</button>
          <button style={btnStyle(true)} disabled={busy || evidence === undefined} onClick={go}>{busy ? "Exporting…" : "Export"}</button>
        </div>
      </div>
    </Modal>
  );
}
