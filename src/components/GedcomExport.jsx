import React, { useEffect, useState } from "react";
import { C, btnStyle } from "../theme.js";
import { gedcomPackage } from "../gedcomZip.js";

// Export GEDCOM with sources (2026-12-19): the version (5.5.1 or 7.0), the page images in a zip, and what goes out.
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

// the stored image turned as the page is shown (90, 180, 270 degrees), as a JPEG
async function turned(img, rotation) {
  try {
    const bmp = await createImageBitmap(new Blob([img.bytes], { type: img.mimeType }));
    const side = rotation % 180 !== 0;
    const canvas = document.createElement("canvas");
    canvas.width = side ? bmp.height : bmp.width; canvas.height = side ? bmp.width : bmp.height;
    const g = canvas.getContext("2d");
    g.translate(canvas.width / 2, canvas.height / 2); g.rotate((rotation * Math.PI) / 180); g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: "image/jpeg" } : img;
  } catch { return img; }
}

/**
 * The dialog. `loadEvidence()` gives the evidence of the export (gedcomEvidence) or null without the evidence layer;
 * `loadImage(page)` a page's image; `onDownload(blob, fileName)` saves the file.
 */
export default function GedcomExport({ people, sources, baseName, loadEvidence, loadImage, onDownload, onDone, onClose }) {
  const [evidence, setEvidence] = useState(undefined);   // undefined: reading; null: no evidence layer
  const [version, setVersion] = useState("5.5.1");
  const [withImages, setWithImages] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    (loadEvidence ? loadEvidence() : Promise.resolve(null)).then((e) => { if (live) setEvidence(e); }).catch((e) => { if (live) { setEvidence(null); setError(`The records could not be read: ${e.message}`); } });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const facts = Object.keys(evidence?.factCitations ?? {}).length;
  const records = Object.values(evidence?.linkedRecords ?? {}).reduce((n, l) => n + l.length, 0);
  const pages = evidence?.pages?.length ?? 0;
  const images = withImages && pages > 0;
  const go = async () => {
    setBusy(true); setError("");
    try {
      const out = await gedcomPackage({ people, sources, version, evidence, withImages: images, loadImage, baseName });
      onDownload(out.bytes ? new Blob([out.bytes], { type: out.mimeType }) : new Blob([out.text], { type: out.mimeType }), out.fileName);
      onDone?.(`Exported GEDCOM ${version}${facts + records ? ` with ${plural(facts, "fact")} cited and ${plural(records, "linked record")}` : ""}${images ? `, ${plural(out.images, "page image")}` : ""}${out.missing ? ` (${plural(out.missing, "page")} without an image)` : ""}`);
    } catch (e) { setError(`Export failed: ${e.message}`); setBusy(false); }
  };

  return (
    <div role="dialog" aria-label="Export GEDCOM" data-testid="gedcom-export" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.25)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: C.paperHi, border: `1px solid ${C.ink}`, borderRadius: 4, padding: 16, width: "min(440px, calc(100vw - 32px))" }}>
        <div style={{ font: "700 14px Archivo, sans-serif", color: C.ink, marginBottom: 6 }}>Export GEDCOM</div>
        <div style={small}>Verified facts of your tree, for other genealogy programs. With the evidence layer, each fact cites the records it was read from, and the records you accepted in Matches are cited too (confirmed values and accepted links only).</div>
        <fieldset style={{ border: "none", padding: 0, margin: "10px 0" }}>
          <legend style={{ ...small, color: C.ink, fontWeight: 700 }}>Version</legend>
          <label style={{ ...small, display: "block" }}><input type="radio" name="gedver" checked={version === "5.5.1"} onChange={() => setVersion("5.5.1")} /> 5.5.1 — read by most programs</label>
          <label style={{ ...small, display: "block" }}><input type="radio" name="gedver" checked={version === "7.0"} onChange={() => setVersion("7.0")} /> 7.0 — the newer standard (a GEDZIP with images)</label>
        </fieldset>
        <label style={{ ...small, display: "block", opacity: pages ? 1 : 0.6 }}>
          <input type="checkbox" checked={images} disabled={!pages} onChange={(e) => setWithImages(e.target.checked)} /> Include page images ({version === "7.0" ? ".gdz" : ".zip"})
        </label>
        <div data-testid="gedcom-counts" style={{ ...small, color: C.ink, margin: "8px 0" }}>
          {evidence === undefined ? "Reading the records…" : `${plural(people.length, "person", "people")} · ${plural(facts, "fact")} with sources · ${plural(records, "linked record")} · ${plural(pages, "page image")}`}
        </div>
        {error && <div role="alert" style={{ ...small, color: C.accent ?? C.ink }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 8 }}>
          <button style={btnStyle(false)} onClick={onClose}>Cancel</button>
          <button style={btnStyle(true)} disabled={busy || evidence === undefined} onClick={go}>{busy ? "Exporting…" : "Export"}</button>
        </div>
      </div>
    </div>
  );
}
