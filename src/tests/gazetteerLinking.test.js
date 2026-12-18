import { describe, it, expect } from "vitest";
import { searchLibrary } from "./searchHelpers.js";
import { createSearchService } from "../search/index.js";
import { collectPlaceTexts, suggestPlaces, linkPlaceGroup, linkRecordPlace, linkTreePlace, skipPlaceText, cleanPlaceText, linkedPlacesBySource, placeAncestorMap } from "../gazetteer/linking.js";
import { linkedPlaceId } from "../evidence/index.js";
import { comparePlaces } from "../resolve/compare.js";
import { placesCompatible } from "../resolve/blocking.js";
import { mergePlaces, livePlace } from "../gazetteer/merge.js";
import { resolvedFromLinks } from "../gazetteer/contextLinks.js";
import { getGeoNamesUsername, saveGeoNamesUsername } from "../gazetteer/geonames.js";
import { freshStorage } from "./evidenceHelpers.js";

async function setup() {
  const ctx = await searchLibrary();
  const { library } = ctx;
  const P = library.places;
  const dolj = await P.createPlace({ kind: "county" }); await P.addName({ placeId: dolj.id, name: "Județul Dolj", language: "ro" });
  const craiova = await P.createPlace({ kind: "settlement" }); await P.addName({ placeId: craiova.id, name: "Craiova", language: "ro" });
  await P.addParent({ childId: craiova.id, parentId: dolj.id });
  // a place that was called "Craiova" only long before (a name over time), and one never so called
  const old = await P.createPlace({ kind: "settlement" }); await P.addName({ placeId: old.id, name: "Craiova", language: "ro", validTo: "1700-01-01" });
  const other = await P.createPlace({ kind: "settlement" }); await P.addName({ placeId: other.id, name: "Ploiești", language: "ro" });
  return { ...ctx, dolj, craiova, old, other };
}

describe("Gazetteer linking (G2)", () => {
  it("collects place texts from records (live, grouped by folded text) and from the tree", async () => {
    const { library } = await setup();
    const project = { people: [{ id: "p1", birth: { year: 1840, place: "Craiova, Dolj" }, events: [{ id: "e1", year: 1866, place: "Săhăteni" }] }], settings: {} };
    const groups = collectPlaceTexts(await library.searchIndex.snapshot(), project);
    const craiova = groups.find((g) => g.key === "craiova");
    // the event place and three residences of the 1866 death record, and the tree birth place
    expect(craiova.occurrences.filter((o) => o.kind === "record").map((o) => o.property).sort()).toEqual(["event.place", "residence", "residence", "residence"]);
    expect(craiova.occurrences.filter((o) => o.kind === "tree")).toHaveLength(1);
    expect(craiova.occurrences.find((o) => o.property === "event.place").when).toBe("1866-03-26");
    expect(craiova).toMatchObject({ linked: 0, unlinked: 5, skipped: false });
    expect(groups.find((g) => g.key === "sahateni").occurrences).toHaveLength(1);
    expect(cleanPlaceText("com. Săhăteni")).toBe("sahateni");
    expect(collectPlaceTexts({ assertions: [], decisions: [], records: [], personas: [], regions: [], pages: [], copies: [] }, { people: [{ id: "u", birth: { place: "unknown" } }] })).toEqual([]);
    expect(cleanPlaceText("orașul Ploiești, jud. Prahova")).toBe("ploiesti");
  });

  it("suggests the place named so at the time first, and the area of places already linked from the same source", async () => {
    const { library, craiova, old, other } = await setup();
    const groups = collectPlaceTexts(await library.searchIndex.snapshot(), null);
    const g = groups.find((x) => x.key === "craiova");
    const s = await suggestPlaces(library, g);
    expect(s.map((x) => x.placeId)).toEqual([craiova.id, old.id]);               // never Ploiești
    expect(s[0].why[0]).toBe("named so in 1866");
    expect(s.find((x) => x.placeId === other.id)).toBeUndefined();
    // a place already linked from the same source raises the places around it
    const near = await suggestPlaces(library, g, { linkedBySource: new Map([[g.occurrences[0].sourceId, [craiova.id]]]) });
    expect(near[0]).toMatchObject({ placeId: craiova.id });
    expect(near[0].why).toContain("same area as other places of this source");
  });

  it("linking supersedes the place assertion with the same text and the place id; Link all is limited to one source", async () => {
    const { library, craiova, sources, dolj } = await setup();
    let groups = collectPlaceTexts(await library.searchIndex.snapshot(), null);
    const g = groups.find((x) => x.key === "craiova");
    // another source: nothing of it is linked
    const { project, linked } = await linkPlaceGroup({ library, project: null, group: g, placeId: craiova.id, sourceId: sources.reg.id });
    expect(linked).toBe(0);
    expect(project).toBe(null);
    const done = await linkPlaceGroup({ library, project: null, group: g, placeId: craiova.id, sourceId: sources.civ.id });
    expect(done.linked).toBe(4);
    const snap = await library.searchIndex.snapshot();
    const ev = g.occurrences.find((o) => o.property === "event.place");
    const next = snap.assertions.find((a) => a.supersedesId === ev.assertionId);
    expect(next).toMatchObject({ originalValue: ev.text, normalizedValue: { placeId: craiova.id }, subjectId: ev.subjectId, status: "confirmed" });
    expect(linkedPlaceId(next)).toBe(craiova.id);
    groups = collectPlaceTexts(snap, null);
    expect(groups.find((x) => x.key === "craiova")).toMatchObject({ linked: 4, unlinked: 0 });
    // linking again to the same place adds nothing; a linked record shows its place in linkedPlacesBySource
    expect((await linkRecordPlace({ library, assertionId: next.id, placeId: craiova.id })).id).toBe(next.id);
    expect(linkedPlacesBySource(groups).get(sources.civ.id)).toEqual([craiova.id]);
    // search: the county finds the record through the linked town
    const svc = createSearchService(library);
    await svc.ensure();
    const hits = (await svc.query({ q: "Loti", place: "Județul Dolj" })).hits;
    expect(hits.length).toBeGreaterThan(0);
    expect((await svc.query({ q: "Loti", place: "Ploiești" })).hits).toEqual([]);
    expect((await placeAncestorMap(library)).get(craiova.id)).toEqual(new Set([dolj.id]));
    await expect(linkRecordPlace({ library, assertionId: next.id, placeId: "nope" })).rejects.toThrow(/No place/);
  });

  it("tree links and skips are project settings", () => {
    let p = { people: [], settings: { other: 1 } };
    p = linkTreePlace(p, "craiova", "pl_1");
    p = linkTreePlace(p, "atlantis", "none");
    expect(p.settings).toEqual({ other: 1, placeLinks: { craiova: "pl_1", atlantis: "none" }, placeLinkAuto: {} });
    // a link the context lanes found is a suggestion: not counted as linked until confirmed
    const auto = { people: [{ id: "x", birth: { year: 1900, place: "Cluj" } }], settings: { placeLinks: { cluj: "pl_2" }, placeLinkAuto: { cluj: true } } };
    expect(collectPlaceTexts({ assertions: [], decisions: [], records: [], personas: [], regions: [], pages: [], copies: [] }, auto)[0]).toMatchObject({ linked: 0, treeAuto: true });
    expect(linkTreePlace(auto, "cluj", "pl_2").settings.placeLinkAuto).toEqual({});
    p = skipPlaceText(p, "x");
    expect(p.settings.placeSkips).toEqual(["x"]);
    expect(skipPlaceText(p, "x", false).settings.placeSkips).toEqual([]);
  });

  it("matching: linked places compare through the gazetteer (a town inside the county agrees; two towns differ)", () => {
    const up = new Map([["town", new Set(["county"])], ["town2", new Set(["county"])], ["county", new Set()]]);
    expect(comparePlaces({ placeIds: ["town"], places: ["Craiova"] }, { placeIds: ["county"], places: ["Dolj"] }, up)).toBe(1);
    expect(comparePlaces({ placeIds: ["town"], places: ["Craiova"] }, { placeIds: ["town2"], places: ["Craiova"] }, up)).toBe(0.5);   // two towns of one county (graded since the Phase 9 close-out)
    expect(comparePlaces({ places: ["Craiova"] }, { places: ["Craiova, Dolj"] }, up)).toBe(1);          // unlinked: words as before
    expect(placesCompatible({ placeIds: ["town"] }, { placeIds: ["town2"] }, up)).toBe(true);           // same county: kept as a pair
    expect(placesCompatible({ placeIds: ["town"] }, { placeIds: ["far"] }, up)).toBe(false);
  });

  it("merge: record links, tree links, names and the places below move to the place kept; nothing is deleted", async () => {
    const { library, craiova, dolj } = await setup();
    const P = library.places;
    // a second "Craiova" made by hand, with a German name, a village under it, a record and a tree text linked to it
    const dup = await P.createPlace({ kind: "settlement", wikidataId: "Q999" }); await P.addName({ placeId: dup.id, name: "Krajowa", language: "de" });
    const village = await P.createPlace({ kind: "settlement" }); await P.addName({ placeId: village.id, name: "Bariera Vâlcii" });
    await P.addParent({ childId: village.id, parentId: dup.id });
    const g = collectPlaceTexts(await library.searchIndex.snapshot(), null).find((x) => x.key === "craiova");
    await linkRecordPlace({ library, assertionId: g.occurrences[0].assertionId, placeId: dup.id });
    const project = { people: [], settings: { placeLinks: { krajowa: dup.id, other: craiova.id } } };
    const { project: next, moved } = await mergePlaces({ library, project, fromId: dup.id, intoId: craiova.id });
    expect(moved).toEqual({ records: 1, tree: 1, names: 1, children: 1 });
    expect(next.settings.placeLinks).toEqual({ krajowa: craiova.id, other: craiova.id });
    expect((await P.namesOf(craiova.id)).map((n) => n.name).sort()).toEqual(["Craiova", "Krajowa"]);
    expect((await P.getPlace(dup.id))).toMatchObject({ mergedInto: craiova.id, wikidataId: null });
    expect((await P.getPlace(craiova.id)).wikidataId).toBe("Q999");                  // it had none: it takes the other's
    expect((await livePlace(library, dup.id)).id).toBe(craiova.id);
    expect((await P.ancestorsAt(village.id, "1900-01-01")).map((p) => p.id)).toEqual([craiova.id, dolj.id]);
    const snap = await library.searchIndex.snapshot();
    expect(collectPlaceTexts(snap, null).find((x) => x.key === "craiova").occurrences.filter((o) => o.placeId === craiova.id)).toHaveLength(1);
    // a link to the merged place still reaches the kept one; merged places are no longer suggested
    expect((await resolvedFromLinks(library, { placeLinks: { k: dup.id } })).k.placeId).toBe(craiova.id);
    expect((await suggestPlaces(library, { text: "Krajowa", occurrences: [] })).map((s) => s.placeId)).toEqual([craiova.id]);
    await expect(mergePlaces({ library, project, fromId: craiova.id, intoId: craiova.id })).rejects.toThrow(/two different/);
  });

  it("parent edges can be changed (same checks: no overlap, no cycle) and removed", async () => {
    const { library, craiova, dolj, other } = await setup();
    const P = library.places;
    const [edge] = await P.parentEdgesOf(craiova.id);
    await expect(P.updateParent(edge.id, { parentId: craiova.id })).rejects.toThrow(/own parent/);
    const up = await P.addParent({ childId: dolj.id, parentId: other.id });
    await expect(P.updateParent(up.id, { parentId: craiova.id })).rejects.toThrow(/cycle/);      // Dolj under its own town
    await expect(P.addParent({ childId: other.id, parentId: craiova.id })).rejects.toThrow(/cycle/);
    const moved = await P.updateParent(edge.id, { validFrom: "1900", validTo: null });
    expect(moved.validFrom).toBe("1900");
    expect(await P.parentAt(craiova.id, "1890-01-01")).toBeNull();
    await P.removeParent(edge.id);
    expect(await P.parentEdgesOf(craiova.id)).toEqual([]);
  });

  it("the GeoNames user name stays in this device's settings", async () => {
    const storage = freshStorage();
    expect(await getGeoNamesUsername(storage)).toBe("");
    expect(await saveGeoNamesUsername(storage, "  ana_pop ")).toBe("ana_pop");
    expect(await getGeoNamesUsername(storage)).toBe("ana_pop");
    await saveGeoNamesUsername(storage, "");
    expect(await getGeoNamesUsername(storage)).toBe("");
  });
});
