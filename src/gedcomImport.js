import JSZip from "jszip";
import { parseGedcom } from "./gedcom.js";

// Importing a GEDCOM file (GEDCOM 7.0 import, 2026-12-19): a .ged (5.5.1 or 7.0; UTF-8, or UTF-16 with its
// byte-order mark) or a GEDZIP (.gdz: gedcom.ged and its media). Media files are not imported: they are counted.

/** The text of a .ged file's bytes: UTF-16 when it starts with that byte-order mark, else UTF-8. */
export function gedcomText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  return new TextDecoder("utf-8").decode(b);
}

const isGedName = (name) => /\.(ged|gedcom)$/i.test(name);

/**
 * Read and parse a GEDCOM file. `file` is a File or Blob with a name. Returns parseGedcom's result
 * ({ version, people, sources, families, skipped }), with skipped.media set for a GEDZIP.
 */
export async function readGedcomFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.gdz$/i.test(file.name ?? "")) {
    const zip = await JSZip.loadAsync(bytes);
    const ged = zip.file("gedcom.ged") ?? Object.values(zip.files).find((f) => !f.dir && isGedName(f.name) && !f.name.includes("/"));
    if (!ged) throw new GedcomImportError("This GEDZIP has no gedcom.ged.");
    const parsed = parseGedcom(gedcomText(await ged.async("uint8array")));
    parsed.skipped.media = Object.values(zip.files).filter((f) => !f.dir && f !== ged).length;
    return parsed;
  }
  return parseGedcom(gedcomText(bytes));
}

/** A .zip that is not a Meridian bundle but holds a .ged: it has to be unzipped (Meridian's own 5.5.1 export). */
export async function isGedcomZip(file) {
  try {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    return !zip.file("project.json") && Object.values(zip.files).some((f) => !f.dir && isGedName(f.name));
  } catch { return false; }
}

export class GedcomImportError extends Error {}

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const keyOf = (s) => `${norm(s.title)}|${norm(s.repository)}`;

/**
 * The file's sources against the project's: one with the same title and repository as a project source (or as an
 * earlier one in the file) is that source. Returns { parsed (facts pointing to the kept ids), newSources }.
 */
export function dedupeSources(parsed, existing = []) {
  const known = new Map(existing.map((s) => [keyOf(s), s.id]));
  const remap = new Map(), newSources = [];
  for (const s of parsed.sources) {
    const k = keyOf(s);
    if (known.has(k)) remap.set(s.id, known.get(k));
    else { known.set(k, s.id); newSources.push(s); }
  }
  const fix = (f) => (f?.sourceId && remap.has(f.sourceId) ? { ...f, sourceId: remap.get(f.sourceId) } : f);
  const people = parsed.people.map((p) => ({ ...p, birth: fix(p.birth), death: fix(p.death), events: p.events.map(fix), periods: p.periods.map(fix), groups: p.groups.map(fix) }));
  return { parsed: { ...parsed, people, sources: newSources }, newSources };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What was left out, in one sentence (or ""): "Left out: 12 tags not read (_UID ×8, CHAN ×4), 3 OBJE records…". */
export function leftOutLine(skipped) {
  if (!skipped) return "";
  const parts = [];
  const tags = Object.entries(skipped.tags ?? {}).sort((a, b) => b[1] - a[1]);
  const nTags = tags.reduce((m, [, n]) => m + n, 0);
  if (nTags) parts.push(`${plural(nTags, "tag")} not read (${tags.slice(0, 5).map(([t, n]) => (n > 1 ? `${t} ×${n}` : t)).join(", ")}${tags.length > 5 ? "…" : ""})`);
  for (const [t, n] of Object.entries(skipped.records ?? {}).sort((a, b) => b[1] - a[1])) parts.push(`${plural(n, `${t} record`)}`);
  if (skipped.citations) parts.push(`${plural(skipped.citations, "second citation")} on a fact`);
  if (skipped.undated) parts.push(`${plural(skipped.undated, "event")} without a date`);
  if (skipped.media) parts.push(`${plural(skipped.media, "media file")} (not imported)`);
  return parts.length ? `Left out: ${parts.join(", ")}.` : "";
}
