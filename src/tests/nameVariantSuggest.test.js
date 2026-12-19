import { describe, it, expect } from "vitest";
import { resolveFixture } from "./resolveHelpers.js";
import { suggestionsForPerson, withNotPairs, notPairsOf, nameCensus, suggestPairs, pairReason, pairAdds, commonFormsView, nameCounts, nameExamples, notPairKey } from "../resolve/nameVariantSuggest.js";
import { COMMON_GIVEN_NAMES } from "../resolve/commonNames.js";
import { variantKeys, blockKeys } from "../resolve/blocking.js";
import { compareGiven, compareSurname } from "../resolve/compare.js";
import { variantSuggestions } from "../conclusions/matching.js";
import { editDistance, fuzzyDate } from "../evidence/index.js";
import { runMatching } from "../workers/resolveClient.js";
import { createProject } from "../models/project.js";

async function census() {
  const fx = await resolveFixture();
  const snapshot = await fx.library.searchIndex.snapshot();
  const tree = fx.people.map((p) => ({ id: p.id, name: p.name }));
  return { fx, c: nameCensus({ snapshot, tree }) };
}
const label = (s) => `${s.kind}:${s.a.key}-${s.b.key}:${s.reason}`;

describe("Suggested name variant pairs (name variants, round 2)", () => {
  it("why two names look like one: common forms, endings, close spelling, sound; not for different names", () => {
    expect(pairReason("given", "ioan", "iohannes")).toMatchObject({ reason: "common", group: "Ioan" });
    expect(pairReason("surname", "hariton", "haritonu")).toMatchObject({ reason: "ending" });
    expect(pairReason("surname", "popescu", "popesco")).toMatchObject({ reason: "ending" });
    expect(pairReason("surname", "baltaceanu", "baltaceano")).toMatchObject({ reason: "ending" });
    expect(pairReason("surname", "cristescu", "cristesku")).toMatchObject({ reason: "spelling" });
    expect(pairReason("surname", "constantinescu", "constandinescu")).toMatchObject({ reason: "spelling" });
    expect(pairReason("given", "maria", "dumitru")).toBeNull();
    expect(pairReason("given", "ana", "ion")).toBeNull();
    expect(pairReason("given", "ion", "ion")).toBeNull();
    // a common form is for given names only
    expect(pairReason("surname", "ioan", "iohannes")).toBeNull();
    expect(editDistance("hariton", "haritonu")).toBe(1);
    expect(editDistance("abcdef", "uvwxyz", 2)).toBe(3);
  });

  it("names in context: counts by kind, most frequent written form, examples that open the record", async () => {
    const { c } = await census();
    expect(nameCounts(c, "Ion")).toMatchObject({ given: { records: 3, tree: 2 } });
    expect(nameCounts(c, "Hariton").surname.records).toBe(8);   // with the children and wives read under the family's surname
    expect(nameCounts(c, "Hariton").surname.tree).toBe(5);
    expect(c.names.get("given|iohannes").written).toBe("Iohannes");
    const ex = nameExamples(c, "given", "Iohannes");
    expect(ex.records).toHaveLength(1);
    expect(ex.records[0].text).toMatch(/^Iohannes Hariton, father · baptism/);
    expect(ex.records[0].open).toMatchObject({ pageId: expect.any(String), copyId: expect.any(String) });
    expect(nameExamples(c, "given", "Ion").tree.map((t) => t.text).sort()).toEqual(["Ion Hariton", "Ion Popescu"]);
    expect(nameExamples(c, "given", "Ion", 2).records).toHaveLength(2);   // at most the number asked
  });

  it("suggests the fixture's spellings, tree names first, record-only pairs only on request, with what they add", async () => {
    const { c } = await census();
    const s = suggestPairs(c);
    const labels = s.map(label);
    expect(labels).toContain("given:ion-iohannes:common");
    expect(labels).toContain("given:ion-ioan:common");
    expect(labels).toContain("surname:hariton-haritonu:ending");
    // the tree's name comes first in a pair
    expect(s.find((x) => x.b.key === "iohannes").a.key).toBe("ion");
    // Ioan – Iohannes and Constandin are only in the records: not without asking
    expect(labels.some((l) => l.includes("ioan-iohannes"))).toBe(false);
    const all = suggestPairs(c, { recordsToo: true }).map(label);
    expect(all).toContain("given:ioan-iohannes:common");
    // what a pair adds: Iohannes Hariton could be compared with Ion Hariton of the tree
    expect(s.find((x) => x.b.key === "iohannes").adds).toEqual({ records: 1, tree: 1 });
    expect(pairAdds(c, "given", "ion", "ioan")).toEqual({ records: 0, tree: 0 });        // Ioan Haritonu: the surname does not agree yet
    expect(pairAdds(c, "surname", "hariton", "haritonu")).toEqual({ records: 0, tree: 0 });   // nor his given name
    // common forms first
    const firstOther = s.findIndex((x) => x.reason !== "common");
    expect(s.slice(firstOther).every((x) => x.reason !== "common")).toBe(true);
    // the same names of different kinds are never paired with each other
    expect(s.every((x) => x.a.kind === x.kind && x.b.kind === x.kind)).toBe(true);
  });

  it("not suggested again once paired (of any kind) or marked Not a pair", async () => {
    const { c } = await census();
    const pairs = [{ canonical: "Ion", variant: "Iohannes", kind: "surname" }];
    const s = suggestPairs(c, { pairs, notPairs: [notPairKey("surname", "haritonu", "hariton")] }).map(label);
    expect(s.some((l) => l.includes("ion-iohannes"))).toBe(false);
    expect(s.some((l) => l.includes("hariton-haritonu"))).toBe(false);
    expect(s).toContain("given:ion-ioan:common");
  });

  it("common forms: offered only where two forms occur, as pairs between them, never the whole group or chained", async () => {
    const { c } = await census();
    const view = commonFormsView(c);
    expect(view).toHaveLength(COMMON_GIVEN_NAMES.length);
    const ioan = view.find((g) => g.name === "Ioan");
    expect(ioan.forms.find((f) => f.form === "Ion")).toMatchObject({ records: 3, tree: 2 });
    expect(ioan.pairable.map(([x, y]) => `${x.key}-${y.key}`).sort()).toEqual(["ioan-iohannes", "ioan-ion", "ion-iohannes"]);
    expect(view.find((g) => g.name === "Ruxandra").pairable).toEqual([]);
    // made pairs drop out; the others stay one step each
    const after = commonFormsView(c, { pairs: [{ canonical: "Ioan", variant: "Ion" }] }).find((g) => g.name === "Ioan");
    expect(after.pairable.map(([x, y]) => `${x.key}-${y.key}`).sort()).toEqual(["ioan-iohannes", "ion-iohannes"]);
    // every group names distinct forms
    for (const g of COMMON_GIVEN_NAMES) expect(new Set([g.name, ...g.forms]).size).toBe(1 + g.forms.length);
  });
});

describe("A pair's kind (given names, surnames or both)", () => {
  it("the store keeps a kind (old rows are both) and changes it", async () => {
    const { fx } = await census();
    const p = await fx.library.nameVariants.add({ canonical: "Hariton", variant: "Haritonu", kind: "surname" });
    expect(p.kind).toBe("surname");
    expect((await fx.library.nameVariants.add({ canonical: "Ion", variant: "Ioan" })).kind).toBe("both");
    expect((await fx.library.nameVariants.setKind(p.id, "both")).kind).toBe("both");
    expect((await fx.library.nameVariants.list()).find((x) => x.id === p.id).kind).toBe("both");
    await expect(fx.library.nameVariants.setKind(p.id, "middle")).rejects.toThrow();
    await expect(fx.library.nameVariants.add({ canonical: "A", variant: "B", kind: "x" })).rejects.toThrow();
    expect((await fx.library.nameVariants.add({ canonical: "Ana", variant: "Anna", origin: "suggested", kind: "given" })).origin).toBe("suggested");
  });

  it("Matches uses a given-name pair only for given names and a surname pair only for surnames (compare, blocking)", () => {
    const given = variantKeys([{ canonical: "Hariton", variant: "Ion", kind: "given" }]);
    const surname = variantKeys([{ canonical: "Hariton", variant: "Ion", kind: "surname" }]);
    const both = variantKeys([{ canonical: "Hariton", variant: "Ion" }]);   // an old row: both
    const p = { given: ["hariton"], surnames: ["hariton"] }, q = { given: ["ion"], surnames: ["ion"] };
    expect(compareGiven(p, q, given)).toBe(1);
    expect(compareSurname(p, q, given)).toBeLessThan(1);
    expect(compareGiven(p, q, surname)).toBeLessThan(1);
    expect(compareSurname(p, q, surname)).toBeGreaterThan(compareSurname(p, q, given));
    expect(compareGiven(p, q, both)).toBe(1);
    expect(compareSurname(p, q, both)).toBe(compareSurname(p, q, surname));
    // blocking: a surname pair expands surnames, not given names
    const keys = (v) => new Set(blockKeys({ surnames: ["popa"], given: ["hariton"] }, v));
    const none = keys(new Map());
    expect([...keys(variantKeys([{ canonical: "Hariton", variant: "Ion", kind: "surname" }]))]).toEqual([...none]);
    expect(keys(given).size).toBeGreaterThan(none.size);
    // the whole map (Search) still holds every pair
    expect(given.get("hariton").has("ion") && surname.get("hariton").has("ion")).toBe(true);
  });

  it("matching with kinds: a surname-only pair does not pair given names; incremental equals full on new records (I7)", async () => {
    const { fx } = await census();
    await fx.library.nameVariants.add({ canonical: "Ion", variant: "Iohannes", kind: "given" });
    await fx.library.nameVariants.add({ canonical: "Ion", variant: "Ioan", kind: "surname" });   // wrongly for surnames
    await fx.library.nameVariants.add({ canonical: "Hariton", variant: "Haritonu", kind: "surname" });
    const project = { ...createProject("T"), people: fx.people, families: fx.families };
    const first = await runMatching({ library: fx.library, project });
    const given = (res, k) => res.proposals.find((x) => x.personaId === fx.personas[k].id && x.personId === "t3")?.signals.given;
    expect(given(first.result, "b1877.father")).toBe(1);                 // Iohannes ~ Ion: the pair is for given names
    expect(given(first.result, "m1875.groom")).toBeLessThan(1);          // Ioan ~ Ion: the pair is for surnames only (spelling alone)
    let p = first.apply(project).project;
    const pg = await fx.library.pages.addPage({ copyId: fx.copy.id, pageIndex: 51, label: "51", width: 10, height: 10 });
    const rec = await fx.library.records.createRecord({ kind: "baptism", regionIds: [pg.wholePageRegion.id], runId: fx.run.id, event: fuzzyDate({ year: 1881, month: 3, day: 1, calendar: "julian" }),
      personas: [{ nameAsWritten: "Gheorghe", role: "child" }, { nameAsWritten: "Iohannes Haritonu", role: "father" }, { nameAsWritten: "Elena", role: "mother" }] });
    const inc = await runMatching({ library: fx.library, project: p });
    const full = await runMatching({ library: fx.library, project: p, full: true });
    const ids = new Set(rec.personas.map((x) => x.id));
    const onNew = (res) => res.proposals.filter((x) => ids.has(x.personaId)).map((x) => `${x.personaId}>${x.personId}:${x.score}`).sort();
    expect(inc.result.scope).toBe("changed");
    expect(onNew(inc.result)).toEqual(onNew(full.result));
    expect(onNew(inc.result).length).toBeGreaterThan(0);
  });

  it("pairs learned from Matches get their kind from where they came from", () => {
    expect(variantSuggestions("Iohannes Haritonu", "Ion Hariton", [])).toEqual([
      { canonical: "Ion", variant: "Iohannes", kind: "given" }, { canonical: "Hariton", variant: "Haritonu", kind: "surname" }]);
  });

  it("a tree person's suggestions (after an accept in Matches) and Not a pair in the project (PR #51 review)", async () => {
    const { c } = await census();
    const forIon = suggestionsForPerson(c, "t3").map(label);
    expect(forIon).toContain("given:ion-iohannes:common");
    expect(forIon).toContain("surname:hariton-haritonu:ending");
    expect(forIon.every((l) => /ion|hariton/.test(l))).toBe(true);
    // record-only names are included here (Ioan is not in the tree, but it is one of Ion's forms)
    expect(forIon).toContain("given:ion-ioan:common");
    // the record's own pair already offered is not repeated; Not a pair and made pairs are left out
    expect(suggestionsForPerson(c, "t3", { skip: [{ canonical: "Ion", variant: "Iohannes" }] }).map(label)).not.toContain("given:ion-iohannes:common");
    const p = withNotPairs(withNotPairs({ settings: { x: 1 } }, ["surname|hariton|haritonu"]), ["surname|hariton|haritonu", "given|ioan|ion"]);
    expect(notPairsOf(p)).toEqual(["given|ioan|ion", "surname|hariton|haritonu"]);
    expect(p.settings.x).toBe(1);
    expect(suggestionsForPerson(c, "t3", { notPairs: notPairsOf(p) }).map(label).some((l) => /haritonu|ion-ioan/.test(l))).toBe(false);
    expect(suggestionsForPerson(c, "nobody")).toEqual([]);
    expect(suggestionsForPerson(c, "t3", { limit: 1 })).toHaveLength(1);
  });
});
