import { mediaPath } from "./gedcomImport.js";
import { extensionOf } from "./ingest/fileTypes.js";
import { displayName } from "./models/project.js";

// The pictures of people that a GEDZIP brings, offered as portraits (PR #62 review, b, 2026-12-25): their own OBJE, not
// what a citation shows. Only somebody without a portrait is offered one, and nothing is set without a click (I6).

const SHOWN = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" };   // what browsers show

/**
 * @param {{ ownMedia: { path, label, personId? }[], media: { path, bytes }[], project, idHere?: (id) => string, blobKeys?: Map<string, string> }} args
 *   project: after the import; idHere: a person of the file -> their id in the project; blobKeys: the pictures stored already, by path
 * @returns {{ personId, name, pictures: { path, title, fileName, mimeType, bytes, blobKey: string|null }[] }[]}  by name
 */
export function portraitOffers({ ownMedia = [], media = [], project, idHere = (id) => id, blobKeys = new Map() }) {
  const held = new Map(media.map((m) => [mediaPath(m.path), m.bytes])), people = new Map((project?.people ?? []).map((p) => [p.id, p])), offers = new Map();
  for (const m of ownMedia) {
    const id = m.personId && idHere(m.personId), person = people.get(id), path = mediaPath(m.path), bytes = held.get(path), mimeType = SHOWN[extensionOf(path)];
    if (!person || person.portrait || !bytes || !mimeType) continue;
    const name = displayName(person) || "Unnamed", o = offers.get(id) ?? { personId: id, name, pictures: [] };
    offers.set(id, o);
    if (!o.pictures.some((x) => x.path === path)) o.pictures.push({ path, title: m.label && m.label !== person.name ? m.label : `Photo of ${name}`, fileName: path.split("/").pop(), mimeType, bytes, blobKey: blobKeys.get(path) ?? null });
  }
  return [...offers.values()].sort((a, b) => a.name.localeCompare(b.name));
}
