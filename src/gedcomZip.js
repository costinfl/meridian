import JSZip from "jszip";
import { exportGedcom } from "./gedcom.js";

/*
 * GEDCOM export with sources (2026-12-19): the .ged alone, or with the cited page images in a zip.
 *   · 5.5.1: <name>.zip with <name>.ged and media/…
 *   · 7.0:   <name>.gdz (GEDZIP) with gedcom.ged at the root and media/…
 * `loadImage(page)` gives a page's image ({ bytes, mimeType } or null); a page without one keeps its citation as
 * text and is counted in `missing`.
 */

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/tiff": "tif" };
const slug = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "page";

/**
 * Build the export. Returns { bytes (Uint8Array) | text (string), fileName, mimeType, images, missing }.
 * `evidence` from gedcomEvidence (conclusions); without it, as the export was before.
 */
export async function gedcomPackage({ people, sources = [], version = "5.5.1", evidence = null, withImages = false, loadImage = null, baseName = "meridian" }) {
  const v7 = version === "7.0";
  const media = new Map();
  let missing = 0;
  const files = [];
  if (withImages && evidence?.pages?.length && loadImage) {
    const used = new Set();
    for (const page of evidence.pages) {
      let img = null;
      try { img = await loadImage(page); } catch { img = null; }
      if (!img?.bytes) { missing++; continue; }
      const ext = EXT[img.mimeType] ?? "jpg";
      let path = `media/${slug(page.title)}-${String(page.pageId).slice(0, 8)}.${ext}`;
      for (let i = 2; used.has(path); i++) path = `media/${slug(page.title)}-${String(page.pageId).slice(0, 8)}-${i}.${ext}`;
      used.add(path);
      media.set(page.pageId, { path, format: ext, mime: img.mimeType || "image/jpeg", title: page.title });
      files.push([path, img.bytes]);
    }
  }
  const text = exportGedcom(people, { sources, version, evidence, media });
  if (!withImages) return { text, fileName: `${baseName}.ged`, mimeType: "text/plain", images: 0, missing };
  const zip = new JSZip();
  zip.file(v7 ? "gedcom.ged" : `${baseName}.ged`, text);
  for (const [path, bytes] of files) zip.file(path, bytes);
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return { bytes, fileName: `${baseName}.${v7 ? "gdz" : "zip"}`, mimeType: v7 ? "application/zip" : "application/zip", images: files.length, missing };
}
