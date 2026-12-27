// Merging two gazetteer places that are the same (G4). USER ACTION. Nothing is deleted: the merged place keeps its
// row with `mergedInto`, and the lists leave it out. What pointed at it moves to the place kept:
//   - record and persona places: a new assertion superseding each link (history kept, I1);
//   - tree links (project.settings.placeLinks);
//   - its names (those the kept place lacks), its Wikidata/GeoNames ids when the kept place has none, its children.
import { linkRecordPlace } from "./linking.js";
import { linkedPlaceId } from "../evidence/domain/placeLink.js";

/** The place a place was merged into, followed to the end (or the place itself). */
export async function livePlace(library, placeId) {
  let place = await library.places.getPlace(placeId);
  const seen = new Set();
  while (place?.mergedInto && !seen.has(place.id)) { seen.add(place.id); place = await library.places.getPlace(place.mergedInto); }
  return place;
}

/** @returns {Promise<{ project, moved: { records, tree, names, children } }>} */
export async function mergePlaces({ library, project, fromId, intoId, decidedBy = "user" }) {
  if (fromId === intoId) throw new Error("choose two different places");
  const from = await library.places.getPlace(fromId), into = await library.places.getPlace(intoId);
  if (!from || !into) throw new Error("place not found");
  if (into.mergedInto) throw new Error("that place was itself merged; choose the place it was merged into");
  const moved = { records: 0, tree: 0, names: 0, children: 0 };
  // record and persona places
  const snap = await library.searchIndex.snapshot({ includeWithdrawn: true });   // a withdrawn record moves too (it may be restored)
  const superseded = new Set(snap.assertions.map((a) => a.supersedesId).filter(Boolean));
  for (const a of snap.assertions) if (!superseded.has(a.id) && linkedPlaceId(a) === fromId) { await linkRecordPlace({ library, assertionId: a.id, placeId: intoId, decidedBy }); moved.records++; }
  // tree links
  let next = project;
  if (project?.settings?.placeLinks) {
    const links = { ...project.settings.placeLinks };
    for (const [k, v] of Object.entries(links)) if (v === fromId) { links[k] = intoId; moved.tree++; }
    next = { ...project, settings: { ...project.settings, placeLinks: links } };
  }
  // names the kept place lacks (same text, language and dates)
  const sig = (n) => `${n.nameKey}|${n.language}|${n.validFrom ?? ""}|${n.validTo ?? ""}`;
  const have = new Set((await library.places.namesOf(intoId)).map(sig));
  for (const n of await library.places.namesOf(fromId)) if (!have.has(sig(n))) {
    const copy = await library.places.addName({ placeId: intoId, name: n.name, language: n.language, validFrom: n.validFrom, validTo: n.validTo, source: n.source, alt: n.alt, seen: n.seen });
    if (n.kept) await library.places.updateName(copy.id, { kept: true });
    moved.names++;
  }
  // children move under the kept place (an edge that would make a cycle stays where it was)
  for (const p of await library.places.listPlaces()) {
    if (p.id === intoId) continue;
    for (const e of await library.places.parentEdgesOf(p.id)) if (e.parentId === fromId) {
      try { await library.places.updateParent(e.id, { parentId: intoId }); moved.children++; } catch { /* cycle */ }
    }
  }
  // the merged place's own parents: the kept place takes those it lacks (dates that overlap its own are left out)
  for (const e of await library.places.parentEdgesOf(fromId)) {
    if (e.parentId === intoId) continue;
    try { const copy = await library.places.addParent({ childId: intoId, parentId: e.parentId, hierarchy: e.hierarchy, validFrom: e.validFrom, validTo: e.validTo, source: e.source }); if (e.kept) await library.places.updateParent(copy.id, { kept: true }); } catch { /* overlap */ }
  }
  await library.places.updatePlace(fromId, { mergedInto: intoId, wikidataId: null, geonamesId: null, ...(from.hotarId ? { hotarId: null } : {}) });
  await library.places.updatePlace(intoId, { wikidataId: into.wikidataId ?? from.wikidataId ?? null, geonamesId: into.geonamesId ?? from.geonamesId ?? null, coordinates: into.coordinates ?? from.coordinates ?? null, ...(into.hotarId || from.hotarId ? { hotarId: into.hotarId ?? from.hotarId } : {}) });
  return { project: next, moved };
}
