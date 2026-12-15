import { describe, it, expect } from "vitest";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import { importFromWikidata, importFromGeoNames, createManualPlace, kindOfTypes, placeLabel, addDays } from "../gazetteer/importer.js";
import { kindOfFeature } from "../gazetteer/geonames.js";

/** A stand-in Wikidata client: Cluj → Cluj County → Romania; Kolozs County → Austria-Hungary for 1876–1918. */
function fakeWikidata() {
  const calls = [];
  const D = {
    Q100188: { qid: "Q100188", types: ["city", "municipality of Romania"], coordinates: { lat: 46.77, lon: 23.59 }, geonamesIds: ["681290"],
      names: [{ name: "Cluj-Napoca", language: "ro", validFrom: "1974-10-18", validTo: null }, { name: "Cluj", language: "ro", validFrom: null, validTo: "1974-10-17" },
        { name: "Kolozsvár", language: "hu", validFrom: null, validTo: null }, { name: "Klausenburg", language: "de", validFrom: null, validTo: null }],
      parents: [{ qid: "QKOLOZS", label: "Kolozs County", from: "1876", to: "1918-12-01" }, { qid: "Q182624", label: "Cluj County", from: "1918-12-01", to: null }, { qid: "Q182624", label: "Cluj County", from: null, to: null }] },
    QKOLOZS: { qid: "QKOLOZS", types: ["county of the Kingdom of Hungary"], coordinates: null, geonamesIds: [], names: [{ name: "Kolozs vármegye", language: "hu" }], parents: [{ qid: "Q28513", from: null, to: null }] },
    Q28513: { qid: "Q28513", types: ["empire", "historical country"], coordinates: null, geonamesIds: [], names: [{ name: "Austria-Hungary", language: "en" }], parents: [] },
    Q182624: { qid: "Q182624", types: ["county of Romania"], coordinates: null, geonamesIds: ["681291"], names: [{ name: "Cluj", language: "ro" }, { name: "Județul Cluj", language: "ro" }], parents: [{ qid: "Q218", from: null, to: null }] },
    Q218: { qid: "Q218", types: ["sovereign state", "country"], coordinates: null, geonamesIds: ["798549"], names: [{ name: "România", language: "ro" }, { name: "Romania", language: "en" }], parents: [] },
  };
  return {
    calls,
    placeDetails: async (qid) => { calls.push(qid); if (!D[qid]) throw new Error(`no ${qid}`); return structuredClone(D[qid]); },
    byGeonamesId: async (gn) => ({ 681291: "Q182624", 798549: "Q218" }[gn] ?? null),
  };
}

describe("Gazetteer import (G1)", () => {
  it("imports a Wikidata place with its names over time and its parents up to the country; no duplicates", async () => {
    const library = createEvidenceLibrary(freshStorage());
    const wd = fakeWikidata();
    const cluj = await importFromWikidata({ library, wikidata: wd, qid: "Q100188" });
    expect(cluj).toMatchObject({ kind: "settlement", wikidataId: "Q100188", geonamesId: "681290", coordinates: { lat: 46.77, lon: 23.59 } });
    expect(cluj.report).toMatchObject({ created: 5 });
    // names at a time: Cluj (ro) in 1900, Cluj-Napoca after 1974; Kolozsvár any time
    expect((await library.places.namesAt(cluj.id, "1900-01-01")).map((n) => n.name).sort()).toEqual(["Cluj", "Klausenburg", "Kolozsvár"]);
    expect((await library.places.namesAt(cluj.id, "1990-01-01", { language: "ro" }))[0].name).toBe("Cluj-Napoca");
    expect((await library.places.findByName("Kolozsvar", "1900-01-01")).map((p) => p.id)).toEqual([cluj.id]);
    // parents over time: Kolozs County → Austria-Hungary in 1900, Cluj County → Romania in 1930
    expect(await placeLabel(library, cluj.id, "1900-06-01")).toBe("Cluj, Kolozs vármegye, Austria-Hungary");
    expect(await placeLabel(library, cluj.id, "1930-06-01")).toBe("Cluj, Cluj, România");
    // importing again changes nothing
    const n = (await library.places.listPlaces()).length;
    const again = await importFromWikidata({ library, wikidata: wd, qid: "Q100188" });
    expect(again.id).toBe(cluj.id);
    expect((await library.places.listPlaces()).length).toBe(n);
    expect(again.report).toMatchObject({ created: 0, names: 0, parents: 0 });
  });

  it("a GeoNames village joins the Wikidata county and country above it", async () => {
    const library = createEvidenceLibrary(freshStorage());
    const wd = fakeWikidata();
    const geonames = {
      details: async () => ({ geonameId: "999", name: "Sohodol", kind: "settlement", coordinates: { lat: 46.7, lon: 23.5 }, names: [{ name: "Sohodol", language: "" }, { name: "Szohodol", language: "hu" }],
        hierarchy: [{ geonameId: "798549", name: "Romania", kind: "country" }, { geonameId: "681291", name: "Cluj", kind: "county" }, { geonameId: "999", name: "Sohodol", kind: "settlement" }] }),
    };
    const village = await importFromGeoNames({ library, geonames, wikidata: { ...wd, byGeonamesId: async (gn) => ({ 681291: "Q182624", 798549: "Q218" }[gn] ?? null) }, geonameId: "999" });
    expect(village).toMatchObject({ geonamesId: "999", kind: "settlement" });
    expect(await placeLabel(library, village.id)).toBe("Sohodol, Cluj, România");
    expect((await library.places.listPlaces()).filter((p) => p.wikidataId === "Q182624")).toHaveLength(1);
    // a GeoNames place that Wikidata knows is imported from Wikidata
    const viaWd = await importFromGeoNames({ library, geonames, wikidata: wd, geonameId: "681291" });
    expect(viaWd.wikidataId).toBe("Q182624");
  });

  it("manual places (a parish in the church hierarchy); kinds; dates", async () => {
    const library = createEvidenceLibrary(freshStorage());
    const parish = await createManualPlace({ library, name: "Parohia Săhăteni", kind: "parish" });
    const village = await createManualPlace({ library, name: "Săhăteni", parentId: parish.id, hierarchy: "church" });
    expect((await library.places.parentAt(village.id, "1900-01-01", "church")).id).toBe(parish.id);
    expect(await library.places.parentAt(village.id, "1900-01-01", "civil")).toBeNull();
    expect([kindOfTypes(["county of Romania"]), kindOfTypes(["city", "county seat in Romania"]), kindOfTypes(["commune of Romania"]), kindOfTypes(["empire"]), kindOfTypes(["mountain"])]).toEqual(["county", "settlement", "commune", "country", "other"]);
    expect([kindOfFeature("P", "PPL"), kindOfFeature("A", "ADM1"), kindOfFeature("A", "PCLI")]).toEqual(["settlement", "county", "country"]);
    expect([addDays("1918-12-01", -1), addDays("1876", 1)]).toEqual(["1918-11-30", "1876"]);
  });
});
