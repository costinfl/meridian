import { describe, it, expect } from "vitest";
import { toLatin, hasOldScript, LETTERS } from "../evidence/domain/transliterate.js";
import { searchKey, dmCodesOfName } from "../evidence/domain/normalize.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, refreshKeys } from "../evidence/index.js";
import { searchLibrary } from "./searchHelpers.js";
import { createSearchService } from "../search/index.js";

describe("Romanian Cyrillic and the transitional alphabet", () => {
  it("reads Cyrillic words by sound, with the Romanian context rules", () => {
    const cases = {
      "Іѡанъ": "Ioan", "Попескꙋ": "Popescu", "Георге": "Gheorghe", "Константин": "Constantin", "Чокан": "Ciocan",
      "Џеорџе": "George", "Щефан": "Ștefan", "Ѳеодор": "Teodor", "Ꙟаинте": "Înainte", "Ꙟпъратꙋл": "Împăratul",
      "Михаил": "Mihail", "Букꙋрещи": "București", "Нікѡлае": "Nicolae", "Дꙋмітрꙋ": "Dumitru", "Плоещи": "Ploești",
      "ІѠАНЪ": "IOAN", "Оуліца": "Ulița",
    };
    for (const [w, l] of Object.entries(cases)) expect(toLatin(w), w).toBe(l);
    expect(toLatin("Василе Іѡнескꙋ, ꙟ сатꙋл Пꙋцꙋл")).toBe("Vasile Ionescu, în satul Puțul");
  });

  it("transitional alphabet: look-alikes in a Latin word are Latin, the period's letters by sound", () => {
    expect(toLatin("Шtefan")).toBe("Ștefan");
    expect(toLatin("Ꙟainte")).toBe("Înainte");
    expect(toLatin("Ioaнъ")).toBe("Ioan");
    expect(toLatin("Рopescu")).toBe("Popescu");          // a Cyrillic Р that looks like P (OCR), in a Latin word
    expect(toLatin("Рѣул")).toBe("Reaul");               // all Cyrillic: Р is R
  });

  it("Latin text is left as it is; the letter table has a reading for every letter", () => {
    for (const t of ["Ion Popescu", "Ștefan Hariton, născut la Săhăteni", "", "12 Martie 1843"]) expect(toLatin(t)).toBe(t);
    expect(hasOldScript("Ștefan")).toBe(false);
    expect(hasOldScript("Іѡанъ")).toBe(true);
    expect(hasOldScript("ȣ")).toBe(true);
    for (const l of LETTERS) { expect(l.latin.length, l.ch).toBeGreaterThan(0); expect(l.up.toLowerCase(), l.ch).toBe(l.ch); }
  });

  it("folded keys and sound codes are the same in either script", () => {
    expect(searchKey("Іѡанъ Попескꙋ")).toBe("ioan popescu");
    expect(searchKey("Щефан")).toBe(searchKey("Ștefan"));
    expect(dmCodesOfName("Попескꙋ")).toEqual(dmCodesOfName("Popescu"));
  });

  it("stored keys from before are refreshed once; places and personas are then found by Latin names", async () => {
    const storage = freshStorage();
    const library = createEvidenceLibrary(storage);
    const town = await library.places.createPlace(); await library.places.addName({ placeId: town.id, name: "Плоещи" });
    const run = await library.runs.startRun({ processor: "manual" });
    const src = await library.sources.create({ title: "Condica", kind: "parish-register" });
    const copy = (await library.copies.registerFile(new TextEncoder().encode("x"), { sourceId: src.id, storage: { mode: "blob", blobKey: "k" } })).copy;
    const page = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, width: 10, height: 10 });
    const { personas } = await library.records.createRecord({ kind: "baptism", regionIds: [page.wholePageRegion.id], runId: run.id, personas: [{ nameAsWritten: "Іѡанъ Попескꙋ", role: "child" }] });
    await library.nameVariants.add({ canonical: "Іѡанъ", variant: "Ivan" });
    // keys as an older version stored them (Cyrillic kept)
    const old = (t) => t.toLowerCase().replace(/[^\p{L}]+/gu, " ").trim();
    await storage.dbPut("evPersonas", { ...personas[0], nameKey: old("Іѡанъ Попескꙋ") });
    const [nm] = await library.places.namesOf(town.id);
    await storage.dbPut("evPlaceNames", { ...nm, nameKey: old("Плоещи") });
    const [pair] = await library.nameVariants.list();
    await storage.dbPut("evNameVariants", { ...pair, canonicalKey: old("Іѡанъ") });
    expect(await library.places.findByName("Ploești")).toEqual([]);
    expect(await refreshKeys(library, storage)).toEqual({ personas: 1, placeNames: 1, variants: 1 });
    expect(await refreshKeys(library, storage)).toBe(null);                                   // once
    expect((await library.places.findByName("Ploești")).map((p) => p.id)).toEqual([town.id]);
    expect((await library.records.findPersonasByName("Ioan Popescu")).map((p) => p.id)).toEqual([personas[0].id]);
    expect((await library.records.getPersona(personas[0].id)).nameAsWritten).toBe("Іѡанъ Попескꙋ");   // as written, unchanged
    expect((await library.nameVariants.list())[0].canonicalKey).toBe("ioan");
  });

  it("search finds Cyrillic text by its Latin reading, and the reverse", async () => {
    const { library, copies, runs } = await searchLibrary();
    const p = await library.pages.addPage({ copyId: copies.c1.id, pageIndex: 5, width: 1000, height: 1400 });
    await library.textLayers.add({ regionId: p.wholePageRegion.id, runId: runs.ocr.id, originalText: "Ꙟ анꙋл 1838 с-аꙋ ботезат Іѡанъ фиюл лꙋи Георге Попескꙋ" });
    const svc = createSearchService(library);
    await svc.ensure();
    const ids = async (q) => (await svc.query({ q })).hits.map((h) => h.regionId);
    expect(await ids("Ioan Popescu")).toContain(p.wholePageRegion.id);
    expect(await ids("Gheorghe")).toContain(p.wholePageRegion.id);
    expect(await ids("Георге")).toContain(p.wholePageRegion.id);
    expect(await ids("Hariton")).not.toContain(p.wholePageRegion.id);
    expect((await ids("Hariton")).length).toBeGreaterThan(0);
    expect(await ids("Харитон")).toEqual(await ids("Hariton"));                             // the reverse
  });
});
