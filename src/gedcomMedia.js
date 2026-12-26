import { sha256Hex } from "./evidence/domain/hash.js";
import { classifyFile } from "./ingest/fileTypes.js";
import { linkProjectSourceToLibrary } from "./conclusions/linkLegacySource.js";
import { factsOf, dropMediaFiles, mediaPath, blobKeyOf } from "./gedcomImport.js";

// The images of a GEDZIP into the evidence library (PR #54 review, b, 2026-12-19). Each image becomes a document
// (a DigitalCopy stored in the browser, with its page), under the library source of the first citation that shows it
// (the project source is linked to the library for that, as when it is first used as evidence); an image no citation
// shows goes to the Documents Inbox, labelled with whose picture it is when a person or family names it. Each citation that shows an image points to its page ({ copyId, pageId }), so the
// fact's editor opens it. An image already in the library (same content) is not added again. Nothing is read, proposed
// or confirmed: the pages wait in Documents like any added file. Other files (not images Meridian reads) are counted.

const baseName = (path) => String(path).split("/").pop();

/**
 * @param {{ library, storage, parsed, sources: object[], media: { path: string, bytes: Uint8Array }[],
 *   imageSize: (bytes: Uint8Array, mimeType: string) => Promise<{ width: number, height: number }> }} args
 *   `sources`: the project's sources together with the file's new ones (after dedupeSources).
 * @returns {Promise<{ added: number, known: number, notRead: number, cited: number, sourcePatches: Map<string, object>, blobKeys: Map<string, string> }>}
 *   `sourcePatches`: project source id -> { librarySourceId } for the sources now linked to the library;
 *   `blobKeys`: path -> the key of the picture's stored file (none for one kept in a folder).
 */
export async function importGedcomMedia({ library, storage, parsed, sources, media = [], imageSize }) {
  const byPath = new Map();   // a file's path -> the citations that show it
  for (const f of factsOf(parsed)) for (const c of f.citations ?? []) for (const p of (c.mediaFiles ?? []).map(mediaPath)) {
    if (!byPath.has(p)) byPath.set(p, []);
    byPath.get(p).push(c);
  }
  // a person's or a family's own picture: its label says whose (PR #56 review, b)
  const labelOf = new Map();
  for (const m of parsed.ownMedia ?? []) if (!labelOf.has(mediaPath(m.path))) labelOf.set(mediaPath(m.path), m.label);
  const sourcePatches = new Map();
  let project = { sources };
  const librarySourceOf = async (projectSourceId) => {
    const src = project.sources.find((s) => s.id === projectSourceId);
    if (!src) return null;
    if (sourcePatches.has(src.id)) return sourcePatches.get(src.id).librarySourceId;
    const r = await linkProjectSourceToLibrary({ library, loadBlob: (k) => storage.loadBlob(k), project, sourceId: src.id });
    project = r.project;
    sourcePatches.set(src.id, r.patch);
    return r.librarySourceId;
  };

  const out = { added: 0, known: 0, notRead: 0, cited: 0, sourcePatches, blobKeys: new Map() };
  for (const { path, bytes } of media) {
    const type = classifyFile(path);
    if (!type.supported || type.kind !== "image") { out.notRead++; continue; }
    const citing = byPath.get(mediaPath(path)) ?? [];
    const sha256 = await sha256Hex(bytes);
    let copy = await library.copies.findBySha256(sha256);
    if (copy) out.known++;
    else {
      const blobKey = blobKeyOf(sha256, path);
      await storage.saveBlob(blobKey, new Blob([bytes], { type: type.mimeType }));
      const sourceId = citing.length ? await librarySourceOf(citing[0].sourceId) : null;
      const label = !citing.length ? labelOf.get(mediaPath(path)) ?? "" : "";
      copy = (await library.copies.register({ sha256, fileName: baseName(path), mimeType: type.mimeType, storage: { mode: "blob", blobKey }, sourceId, ...(label ? { label } : {}) })).copy;
      out.added++;
    }
    if (copy.storage?.mode === "blob" && copy.storage.blobKey) out.blobKeys.set(mediaPath(path), copy.storage.blobKey);
    // its page: one for a JPEG or PNG now; a TIFF's pages are made when it is read in Documents
    let pageId = (await library.pages.listPages(copy.id))[0]?.id ?? null;
    if (!pageId && type.mimeType !== "image/tiff" && imageSize) {
      const size = await imageSize(bytes, type.mimeType).catch(() => null);
      if (size?.width && size?.height) {
        pageId = (await library.pages.addPage({ copyId: copy.id, pageIndex: 0, width: size.width, height: size.height })).page.id;
        await library.copies.update(copy.id, { pageCount: 1 });
      }
    }
    for (const c of citing) { c.copyId = copy.id; if (pageId) c.pageId = pageId; out.cited++; }
  }
  dropMediaFiles(parsed);
  return out;
}

/** In the browser: an image's size, from the bytes. */
export async function browserImageSize(bytes, mimeType) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }));
  try { return { width: bitmap.width, height: bitmap.height }; } finally { bitmap.close?.(); }
}
