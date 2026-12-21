import { describe, it, expect } from "vitest";
import { parseGedcom, exportGedcom, mergeGedcomImport, legacyImportId } from "../gedcom.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";
import { normalizeProject, createProject } from "../models/project.js";
import { kinshipLabel } from "../graph/kinship.js";

// Shaped like a GEDCOM 5.5.1 export from a desktop genealogy app: INDI records with FAMC / FAMS pointers and custom
// `_` tags, FAM records with HUSB / WIFE / CHIL and a MARR event. Three generations: grandparents I1 + I2; their
// children I3 (married to I4) and I5 (married to I6); grandchildren I7, I8 (of I3 + I4) and I9 (of I5 + I6).
const GED = `0 HEAD
1 SOUR MyFamilyTree
2 VERS 12.0
1 GEDC
2 VERS 5.5.1
2 FORM LINEAGE-LINKED
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Gheorghe /Popa/
1 SEX M
1 BIRT
2 DATE 12 MAR 1820
2 PLAC Craiova
1 FAMS @F1@
1 _UID 7F3A
0 @I2@ INDI
1 NAME Ana /Ionescu/
1 SEX F
1 FAMS @F1@
0 @I3@ INDI
1 NAME Ion /Popa/
1 SEX M
1 BIRT
2 DATE 1845
1 FAMC @F1@
1 FAMS @F2@
0 @I4@ INDI
1 NAME Elena /Marin/
1 SEX F
1 FAMS @F2@
0 @I5@ INDI
1 NAME Maria /Popa/
1 SEX F
1 BIRT
2 DATE 1848
1 FAMC @F1@
1 FAMS @F3@
0 @I6@ INDI
1 NAME Vasile /Dinu/
1 SEX M
1 FAMS @F3@
0 @I7@ INDI
1 NAME Petre /Popa/
1 SEX M
1 FAMC @F2@
0 @I8@ INDI
1 NAME Sofia /Popa/
1 SEX F
1 FAMC @F2@
0 @I9@ INDI
1 NAME Nicolae /Dinu/
1 SEX M
1 FAMC @F3@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
1 CHIL @I5@
1 MARR
2 DATE 4 JUN 1843
2 PLAC Craiova
1 _UID 99AA
0 @F2@ FAM
1 HUSB @I3@
1 WIFE @I4@
1 CHIL @I7@
1 CHIL @I8@
0 @F3@ FAM
1 HUSB @I6@
1 WIFE @I5@
1 CHIL @I9@
0 TRLR
`;

// imported ids are "imp_" + xref + "_" + a hash of the file and the person (see importId in gedcom.js)
const IDS = Object.fromEntries(parseGedcom(GED).people.map((p) => [legacyImportId(p.id).slice(4), p.id]));
const id = (x) => IDS[x];

describe("GEDCOM import keeps families (Phase 8 review)", () => {
  it("reads FAM records: partners, children in order, marriage; parents and spouses on people", () => {
    const { people, families } = parseGedcom(GED);
    expect(people).toHaveLength(9);
    expect(families).toHaveLength(3);
    const f1 = families.find((f) => f.partner1Id === id("I1"));
    expect(f1).toMatchObject({ partner2Id: id("I2"), marriage: { year: 1843, month: 6, day: 4, place: "Craiova" }, status: "accepted", rationale: "Imported from GEDCOM" });
    expect(f1.children.map((c) => c.personId)).toEqual([id("I3"), id("I5")]);
    const by = Object.fromEntries(people.map((p) => [p.id, p]));
    expect(by[id("I3")]).toMatchObject({ fatherId: id("I1"), motherId: id("I2") });
    expect(by[id("I9")]).toMatchObject({ fatherId: id("I6"), motherId: id("I5") });
    expect(by[id("I1")].spouseIds).toEqual([id("I2")]);
    expect(by[id("I5")].spouseIds).toEqual([id("I6")]);
  });

  it("the relations survive normalizeProject and give precise kinship labels", () => {
    const base = normalizeProject(createProject("T"));
    const { project } = mergeGedcomImport(base, parseGedcom(GED));
    const p = normalizeProject(project);
    const by = Object.fromEntries(p.people.map((x) => [x.id, x]));
    const label = (focus, other) => kinshipLabel(by, by[id(focus)], by[id(other)]);
    expect(label("I7", "I3")).toBe("father");
    expect(label("I7", "I1")).toBe("grandparent");
    expect(label("I7", "I8")).toBe("sibling");
    expect(label("I7", "I9")).toBe("first cousin");
    expect(label("I7", "I5")).toBe("aunt");
    expect(label("I7", "I6")).toMatch(/^husband of the aunt$/);
    expect(label("I9", "I4")).not.toBe("relative");
  });

  it("re-importing into a project that already has the people adds the families, not the people", () => {
    const parsed = parseGedcom(GED);
    // the earlier import kept people only (no families)
    const before = normalizeProject({ ...createProject("T"), people: parsed.people.map((p) => ({ ...p, fatherId: null, motherId: null, spouseIds: [] })), families: [] });
    const r = mergeGedcomImport(before, parseGedcom(GED));
    expect(r.addedPeople).toBe(0);
    expect(r.addedFamilies).toBe(3);
    expect(r.project.people).toHaveLength(9);
    expect(r.project.people.find((p) => p.id === id("I7"))).toMatchObject({ fatherId: id("I3"), motherId: id("I4") });
    // and once more: nothing new
    const again = mergeGedcomImport(r.project, parseGedcom(GED));
    expect([again.addedPeople, again.addedFamilies, again.updatedFamilies]).toEqual([0, 0, 0]);
    expect(again.project.families).toHaveLength(3);
  });

  it("a child already placed with other parents keeps them; a couple's missing child is added", () => {
    const parsed = parseGedcom(GED);
    const before = normalizeProject({ ...createProject("T"), people: parsed.people.map((p) => ({ ...p })), families: [
      { id: "fx", partner1Id: id("I1"), partner2Id: id("I2"), children: [{ personId: id("I3"), order: 0 }], marriage: { date: null, placeText: "" }, status: "accepted", rationale: "" },
      { id: "fy", partner1Id: id("I6"), partner2Id: null, children: [{ personId: id("I9"), order: 0 }], marriage: { date: null, placeText: "" }, status: "accepted", rationale: "" },
    ] });
    const r = mergeGedcomImport(before, parsed);
    const fx = r.project.families.find((f) => f.id === "fx");
    expect(fx.children.map((c) => c.personId)).toEqual([id("I3"), id("I5")]);
    expect(r.updatedFamilies).toBe(1);
    expect(r.project.people.find((p) => p.id === id("I9"))).toMatchObject({ fatherId: id("I6"), motherId: null });  // kept
  });

  it("an export from Meridian reads back with the same families", () => {
    const { project } = mergeGedcomImport(normalizeProject(createProject("T")), parseGedcom(GED));
    const back = parseGedcom(exportGedcom(project.people));
    expect(back.families).toHaveLength(3);
    const kid = back.people.find((p) => p.name === "Petre Popa");
    const dad = back.people.find((p) => p.id === kid.fatherId);
    expect(dad.name).toBe("Ion Popa");
  });
});

// A hand-written GEDCOM 7.0 file whose INDI xrefs (I1–I3) overlap those of Meridian's own 7.0 export
const HAND7 = `0 HEAD
1 GEDC
2 VERS 7.0
1 SOUR HANDWRITTEN
0 @I1@ INDI
1 NAME Matei /Stan/
1 SEX M
1 BIRT
2 DATE 2 FEB 1901
1 FAMS @F1@
0 @I2@ INDI
1 NAME Ileana /Stan/
1 SEX F
1 FAMS @F1@
0 @I3@ INDI
1 NAME Radu /Stan/
1 SEX M
1 BIRT
2 DATE 1925
1 FAMC @F1@
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I3@
0 TRLR
`;

describe("GEDCOM import keeps people of different files apart", () => {
  const sample7 = exportGedcom(SAMPLE_PEOPLE, { version: "7.0" });
  const xrefOf = (p) => legacyImportId(p.id).slice(4);

  it("two different files with overlapping xrefs both import fully, each family with its own people", () => {
    const a = parseGedcom(HAND7), b = parseGedcom(sample7);
    expect(a.people.map(xrefOf)).toEqual(["I1", "I2", "I3"]);
    expect(b.people.map(xrefOf)).toEqual(expect.arrayContaining(["I1", "I2", "I3"]));   // the same xrefs
    const r1 = mergeGedcomImport(normalizeProject(createProject("T")), a);
    const r2 = mergeGedcomImport(r1.project, b);
    expect(r1.addedPeople).toBe(3);
    expect(r2.addedPeople).toBe(b.people.length);                                       // none "already here"
    expect(r2.project.people).toHaveLength(3 + b.people.length);
    const by = Object.fromEntries(r2.project.people.map((p) => [p.id, p]));
    const radu = r2.project.people.find((p) => p.name === "Radu Stan");
    expect([by[radu.fatherId].name, by[radu.motherId].name]).toEqual(["Matei Stan", "Ileana Stan"]);
    // the second file's families point at its own people
    for (const f of b.families) for (const pid of [f.partner1Id, f.partner2Id, ...f.children.map((c) => c.personId)].filter(Boolean)) {
      expect(b.people.some((p) => p.id === pid)).toBe(true);
    }
    expect(b.families.length).toBeGreaterThan(0);
    expect(r2.addedFamilies).toBe(b.families.length);
  });

  it("the same file read twice gives the same ids, and imported again adds nothing", () => {
    expect(parseGedcom(HAND7).people.map((p) => p.id)).toEqual(parseGedcom(HAND7).people.map((p) => p.id));
    const r1 = mergeGedcomImport(normalizeProject(createProject("T")), parseGedcom(GED));
    const r2 = mergeGedcomImport(r1.project, parseGedcom(GED));
    expect([r2.addedPeople, r2.addedFamilies, r2.updatedFamilies]).toEqual([0, 0, 0]);
    expect(r2.project.people).toHaveLength(9);
    expect(r2.project.families).toHaveLength(3);
  });

  // a project that imported GED before ids included the file: people "imp_I1" … "imp_I9" and their families
  const legacyProject = (edit = (p) => p) => {
    const parsed = parseGedcom(GED);
    const old = (pid) => (pid ? legacyImportId(pid) : pid);
    return normalizeProject({
      ...createProject("T"),
      people: parsed.people.map((p) => edit({ ...p, id: old(p.id), fatherId: old(p.fatherId), motherId: old(p.motherId), spouseIds: p.spouseIds.map(old) })),
      families: parsed.families.map((f) => ({ ...f, partner1Id: old(f.partner1Id), partner2Id: old(f.partner2Id), children: f.children.map((c) => ({ ...c, personId: old(c.personId) })) })),
    });
  };

  it("a project imported before the change re-imports the same file without duplicates", () => {
    const before = legacyProject();
    expect(before.people.map((p) => p.id)).toContain("imp_I1");
    const r = mergeGedcomImport(before, parseGedcom(GED));
    expect([r.addedPeople, r.addedFamilies, r.updatedFamilies]).toEqual([0, 0, 0]);
    expect(r.project.people.map((p) => p.id).sort()).toEqual(before.people.map((p) => p.id).sort());
    expect(r.project.families).toHaveLength(3);
  });

  it("… also when some of those people were edited since, and adds a family the old import lacked", () => {
    const before = legacyProject((p) => (p.id === "imp_I7" ? { ...p, name: "Petru Popa", birth: { year: 1870 } } : p));
    const noF3 = { ...before, families: before.families.filter((f) => f.partner1Id !== "imp_I6") };
    const r = mergeGedcomImport(noF3, parseGedcom(GED));
    expect(r.addedPeople).toBe(0);
    expect(r.addedFamilies).toBe(1);
    expect(r.project.people.find((p) => p.id === "imp_I9")).toMatchObject({ fatherId: "imp_I6", motherId: "imp_I5" });
    expect(r.project.people.find((p) => p.id === "imp_I7").name).toBe("Petru Popa");   // kept as edited
  });

  it("a different file after an old import is not taken for it: its people are added", () => {
    const r = mergeGedcomImport(legacyProject(), parseGedcom(HAND7));
    expect(r.addedPeople).toBe(3);
    expect(r.project.people).toHaveLength(12);
    const radu = r.project.people.find((p) => p.name === "Radu Stan");
    expect(r.project.people.find((p) => p.id === radu.fatherId).name).toBe("Matei Stan");
  });
});
