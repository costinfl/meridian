import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createIdxIndex, variantKey, normalizeDate, eventCode, imagePage, fold, citeEntry, shardsFor, recordUrl } from "../archives/idxIndex.js";
import { idxFetch, MANIFEST } from "./idxFixture.js";

// Archives indexes (reviewer's choices, 2026-12-17): reading Stare Civilă IDX Finder's static index
const fixture = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "idx", f), "utf8"));
const source = fs.readFileSync(path.join(__dirname, "..", "archives", "idxIndex.js"), "utf8");

describe("the rules copied from IDX Finder agree with its own fixtures", () => {
  it("the BEGIN/END blocks are there", () => {
    for (const b of ["variantKey", "derived", "pages"]) expect(source).toMatch(new RegExp(`// BEGIN ${b}[\\s\\S]*// END ${b}`));
  });
  it("variantKey (tests/variants.json)", () => {
    for (const [word, key] of Object.entries(fixture("variants.json"))) expect([word, variantKey(fold(word))]).toEqual([word, key]);
  });
  it("normalizeDate and eventCode (tests/derived.json)", () => {
    for (const [date, year, event, act, title, sortDate, code] of fixture("derived.json")) {
      expect([date, normalizeDate(date, year), eventCode(event, act, title)]).toEqual([date, sortDate, code]);
    }
  });
  it("imagePage (tests/pages.json)", () => {
    for (const [starts, image, expected] of fixture("pages.json")) expect(imagePage(starts, image)).toEqual(expected);
  });
  it("shardsFor: a prefix shard and the exact-word shards", () => {
    const keys = Object.keys(MANIFEST.shards);
    expect(shardsFor(keys, "hariton")).toEqual(["har"]);
    expect(shardsFor(keys, "gheorghe")).toEqual(["gheorghe_"]);
    expect(shardsFor(keys, "xyz")).toEqual([]);
  });
});

describe("searching the index", () => {
  const index = (o = {}) => createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch(o) });

  it("a name: the rarest word's shards, every word, spelling variants; entries as printed with the register", async () => {
    const log = [];
    const r = await index({ log }).search({ name: "Ioan Hariton" });
    expect(log.filter((p) => p.startsWith("names/n/"))).toEqual(["names/n/ion.gz"]);   // ion (300 bytes) is a smaller download than har (400)
    expect(r.entries.map((e) => [e.name, e.date, e.kind, e.register.county])).toEqual([   // Ioan = Ion; Haritun is another word
      ["Ion Hariton", "1866-03-26", "b", "Prahova"],
      ["Ion Hariton", "12.01.1867", "d", "Prahova"],
    ]);
    const e = r.entries[0];
    expect(e).toMatchObject({ registerId: 101, place: "Ploiești", event: "naștere", act: "N-12", page: "104", image: "PH-FD-00006-209-1866(PR5)_0107.TIFF", sortDate: "1866-03-26", eventCode: "b" });
    expect(e.register).toMatchObject({ call: "PH-F-00006-209-1866(PR5)", title: "Registrul de stare civilă pentru născuți", y0: 1866, y1: 1866 });
    expect(r.entries[1].sortDate).toBe("1867-01-12");
    expect(r).toMatchObject({ total: 2, generatedAt: MANIFEST.generated_at, privacyCutoffYear: 1926 });
  });

  it("filters: county, event and years; Haritun and Hariton are different words", async () => {
    const idx = index();
    expect((await idx.search({ name: "Hariton", county: "Prahova", event: "d" })).entries.map((e) => e.name)).toEqual(["Ion Hariton", "Hariton Gheorghe"]);
    expect((await idx.search({ name: "Hariton", yearFrom: 1867 })).entries.map((e) => e.date)).toEqual(["12.01.1867", "1867-02-01"]);
    expect((await idx.search({ name: "Haritun" })).entries.map((e) => e.name)).toEqual(["Ioan Haritun"]);
    expect((await idx.search({ name: "Hariton", county: "Alba" })).entries).toEqual([]);
    // several counties (a person born in one and died in another; PR #44 review, b)
    expect((await idx.search({ name: "Hari", county: "Alba|Prahova" })).total).toBe(4);
    expect((await idx.search({ name: "Hari", county: ["Alba"] })).entries.map((e) => e.name)).toEqual(["Ioan Haritun"]);
    expect((await idx.search({ place: "Abrud", county: "Alba|Prahova" })).entries.map((e) => e.name)).toEqual(["Ioan Haritun"]);
    expect((await idx.search({ place: "Abrud", county: "Prahova" })).entries).toEqual([]);
  });

  it("a place only: the registers whose place index has it, then their entries", async () => {
    const log = [];
    const r = await index({ log }).search({ place: "Ploiești" });
    expect(log.filter((p) => p.startsWith("names/p/") || p.startsWith("names/r/")).sort()).toEqual(["names/p/plo.gz", "names/r/101.gz", "names/r/102.gz"]);
    // with the settlement's other name (places.json): Hariton Gheorghe, written in "Ploești" (polish, 2026-12-18)
    expect(r.entries.map((e) => e.name)).toEqual(["Ion Hariton", "Maria Popescu", "Ion Hariton", "Hariton Gheorghe"]);
    expect(r.placeNames).toEqual(["Ploiești", "Ploești"]);
  });

  it("a settlement's other names: searched with a name or alone, in any language; unknown places as typed", async () => {
    const idx = index();
    expect(await idx.placeNames("Abrud")).toEqual(["Abrud", "Abrudbánya", "Altenburg"]);
    expect(await idx.placeNames("Ploești")).toEqual(["Ploești", "Ploiești"]);   // Ploieşti (cedilla) is the same name folded
    expect(await idx.placeNames("Nowhere")).toEqual(["Nowhere"]);
    const byOld = await idx.search({ place: "Abrudbánya" });
    expect(byOld.entries.map((e) => [e.name, e.place])).toEqual([["Ioan Haritun", "Abrud"]]);
    expect(byOld.placeNames).toEqual(["Abrudbánya", "Abrud", "Altenburg"]);
    // an other name counts in the settlement's county only: Altenburg in Prahova is another village
    expect((await idx.search({ place: "Abrud" })).entries.map((e) => e.place)).toEqual(["Abrud"]);
    expect((await idx.search({ name: "Popa", place: "Abrud" })).entries).toEqual([]);
    expect((await idx.search({ name: "Popa", place: "Altenburg" })).entries.map((e) => [e.name, e.register.county])).toEqual([["Ion Popa", "Prahova"]]);
    expect((await idx.search({ name: "Hariton", place: "Ploiești" })).entries.map((e) => e.place)).toEqual(["Ploiești", "Ploiești", "Ploești"]);
    expect((await idx.search({ name: "Hariton", place: "Abrud" })).placeNames).toEqual(["Abrud", "Abrudbánya", "Altenburg"]);
    expect((await idx.search({ name: "Popescu" })).placeNames).toEqual([]);   // no place: nothing to say
  });

  it("too short, unreachable, and a failed file is fetched again", async () => {
    const fail = new Set(["names/index.json"]);
    const idx = index({ fail });
    await expect(idx.search({ name: "Io" })).rejects.toMatchObject({ kind: "unreachable" });
    fail.clear();
    await expect(idx.search({ name: "Io" })).rejects.toMatchObject({ kind: "short", message: "Type a name or a place of at least 3 letters." });
    expect((await idx.search({ name: "Popescu" })).total).toBe(1);
  });

  it("the image in the Archives' viewer, and the citation with the attribution", async () => {
    const idx = index();
    const [e] = (await idx.search({ name: "Ion Hariton", county: "Prahova", event: "b" })).entries;
    expect(await idx.imageLink(e)).toBe(`https://descopera.arhivelenationale.ro/wp-content/themes/anr-theme/libs/pdfjs/web/viewer.html?file=${encodeURIComponent("https://descopera.arhivelenationale.ro/api/media/file?id=101&type=fisiere&mediaId=5502")}#page=7`);
    expect(citeEntry(e)).toBe("Ion Hariton, naștere 1866-03-26, Ploiești, act N-12, page 104, image PH-FD-00006-209-1866(PR5)_0107.TIFF. Registrul de stare civilă pentru născuți, PH-F-00006-209-1866(PR5), Prahova. https://descopera.arhivelenationale.ro/cota/?cid=101 (index via Stare Civilă IDX Finder). © Arhivele Naționale ale României — descopera.arhivelenationale.ro · CC BY-NC-ND 4.0.");
    expect(recordUrl(5)).toBe("https://descopera.arhivelenationale.ro/cota/?cid=5");
  });
});
