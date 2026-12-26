import JSZip from "jszip";
import { exportGedcom } from "./gedcom.js";
import { portraitOf } from "./models/portrait.js";

/*
 * GEDCOM export with sources (2026-12-19): the .ged alone, or with the cited records' images in a zip.
 *   · 5.5.1: <name>.zip with <name>.ged and media/…
 *   · 7.0:   <name>.gdz (GEDZIP) with gedcom.ged at the root and media/…
 * `loadImage(image)` gives a record's image, its box cut from the page ({ bytes, mimeType } or null); a citation
 * without one keeps its text (PAGE names the whole page) and is counted in `missing`.
 * Portraits (PR #65 review, b) go in the same zip: `loadPortrait({ person, source, frame })` gives the square around the
 * frame, never the rest of the picture, which may show others.
 */

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/tiff": "tif" };
const slug = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "page";

/**
 * Build the export. Returns { bytes (Uint8Array) | text (string), fileName, mimeType, images, missing, portraits, missingPortraits }.
 * `evidence` from gedcomEvidence (conclusions); without it, as the export was before.
 */
export async function gedcomPackage({ people, families = [], sources = [], version = "5.5.1", evidence = null, conclusions = null, research = null, withImages = false, loadImage = null, withPortraits = false, loadPortrait = null, baseName = "meridian" }) {
  const v7 = version === "7.0";
  const media = new Map();
  let missing = 0, portraits = 0, missingPortraits = 0;
  const files = [], used = new Set();
  if (withImages && evidence?.images?.length && loadImage) {
    for (const image of evidence.images) {
      let img = null;
      try { img = await loadImage(image); } catch { img = null; }
      if (!img?.bytes) { missing++; continue; }
      const ext = EXT[img.mimeType] ?? "jpg";
      const id = String(image.regionId ?? image.pageId).slice(0, 8);
      let path = `media/${slug(image.title)}-${id}.${ext}`;
      for (let i = 2; used.has(path); i++) path = `media/${slug(image.title)}-${id}-${i}.${ext}`;
      used.add(path);
      media.set(image.key, { path, format: ext, mime: img.mimeType || "image/jpeg", title: image.title });
      files.push([path, img.bytes]);
    }
  }
  const images = files.length;
  if (withPortraits && loadPortrait) for (const person of people) {
    const of = person.withheld ? null : portraitOf(sources, person);
    if (!of) continue;
    let img = null;
    try { img = await loadPortrait({ person, ...of }); } catch { img = null; }
    if (!img?.bytes) { missingPortraits++; continue; }
    const ext = EXT[img.mimeType] ?? "jpg", name = `media/portrait-${slug(person.name)}`;
    let path = `${name}.${ext}`;
    for (let i = 2; used.has(path); i++) path = `${name}-${i}.${ext}`;
    used.add(path);
    media.set(`portrait|${person.id}`, { path, format: ext, mime: img.mimeType || "image/jpeg" });
    files.push([path, img.bytes]);
    portraits++;
  }
  const text = exportGedcom(people, { families, sources, version, evidence, media, conclusions, research });
  if (!withImages && !portraits) return { text, fileName: `${baseName}.ged`, mimeType: "text/plain", images: 0, missing, portraits, missingPortraits };
  const zip = new JSZip();
  zip.file(v7 ? "gedcom.ged" : `${baseName}.ged`, text);
  for (const [path, bytes] of files) zip.file(path, bytes);
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return { bytes, fileName: `${baseName}.${v7 ? "gdz" : "zip"}`, mimeType: v7 ? "application/zip" : "application/zip", images, missing, portraits, missingPortraits };
}
