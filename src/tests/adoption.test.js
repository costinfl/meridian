import { describe, it, expect } from "vitest";
import { createProject, normalizeProject } from "../models/project.js";
import { setAdoptive, setParents, isAdoptive, derivePeopleFromFamilies } from "../models/families.js";
import { setParent } from "../models/personEdit.js";
import { treeFindings } from "../models/treeCheck.js";
import { livingStatuses } from "../models/living.js";
import { kinshipLabel } from "../graph/kinship.js";
import { personPrint } from "../resolve/run.js";
import { compareRelatives } from "../resolve/compare.js";
import { exportGedcom, parseGedcom, mergeGedcomImport } from "../gedcom.js";

// adopted children (PR #59 review, a)
const TODAY = new Date(2026, 11, 22);
const P = (id, sex, birth, death = null, more = {}) => ({ id, name: `${id} Popescu`, sex, birth: birth ? { year: birth, verified: true } : {}, death: death ? { year: death, verified: true } : {}, events: [], periods: [], groups: [], media: [], spouseIds: [], ...more });
const tree = (...people) => normalizeProject(createProject("T", { people }));
const checks = (p) => treeFindings(p, { today: TODAY }).map((f) => f.check);
const kid = (p, id = "Radu") => p.people.find((x) => x.id === id);
const both = () => tree(P("Ion", "M", 1800, 1885), P("Ana", "F", 1805, 1880, { spouseIds: ["Ion"] }), P("Radu", "M", 1870, 1940, { fatherId: "Ion", motherId: "Ana" }));
const GED = (indi = "", chil = "") => `0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 @I1@ INDI\n1 NAME Ion /P/\n1 SEX M\n0 @I2@ INDI\n1 NAME Ana /P/\n1 SEX F\n0 @I3@ INDI\n1 NAME Radu /P/\n1 SEX M\n${indi}0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 CHIL @I3@\n${chil}0 TRLR\n`;
const read = (text) => { const g = parseGedcom(text), p = mergeGedcomImport(normalizeProject(createProject("N", { people: [P("x", "M", 1900)] })), g).project; return { g, radu: p.people.find((x) => x.name.startsWith("Radu")) }; };

describe("adopted children", () => {
  it("an adoptive parent's age is not checked, per parent; the order of the births still is", () => {
    const p = both();
    expect(treeFindings(p, { today: TODAY }).map((f) => [f.check, f.parent])).toEqual([["mother-old", "mother"]]);
    const q = setAdoptive(p, "Radu", "mother", true);
    expect(kid(q).adoptedBy).toBe("mother");
    expect(checks(q)).toEqual([]);
    expect(checks(setAdoptive(q, "Radu", "mother", false))).toEqual(["mother-old"]);
    const young = tree(P("Ion", "M", 1860), P("Radu", "M", 1870, 1940, { fatherId: "Ion" }), P("Dan", "M", 1850, 1900, { fatherId: "Ion" }));
    expect(checks(young)).toEqual(["father-too-young", "father-younger"]);
    expect(checks(setAdoptive(setAdoptive(young, "Radu", "father", true), "Dan", "father", true))).toEqual(["father-younger"]);
  });
  it("an adopted child born near a child by birth is fine", () => {
    const at = (month) => ({ year: 1830, month, day: 1, calendar: "gregorian" });
    const p = tree(P("Ana", "F", 1805), { ...P("A", "M"), birth: at(1), motherId: "Ana" }, { ...P("B", "M"), birth: at(5), motherId: "Ana" });
    expect(checks(p)).toEqual(["close-births"]);
    expect(checks(setAdoptive(p, "B", "mother", true))).toEqual([]);
  });
  it("is kept on saving, by a parent who stays, and gone with a parent who goes", () => {
    let p = setAdoptive(setAdoptive(both(), "Radu", "father", true), "Radu", "mother", true);
    expect(kid(p).adoptedBy).toBe("both");
    expect(kid(normalizeProject(JSON.parse(JSON.stringify(p)))).adoptedBy).toBe("both");
    expect(normalizeProject(p)).toBe(p);
    const noMother = setParent(p, "Radu", "mother", null);
    expect(kid(noMother).adoptedBy).toBe("father");
    expect(kid(setParent(noMother, "Radu", "mother", "Ana")).adoptedBy).toBe("father");   // linked again: by birth until said
    expect(kid(setParents(p, "Radu", {})).adoptedBy ?? null).toBe(null);
    const families = p.families.map((f) => ({ ...f, partner1Id: null }));   // the father deleted
    expect(derivePeopleFromFamilies(p.people, families).find((x) => x.id === "Radu").adoptedBy).toBe("mother");
  });
  it("a project without adoptions is not touched", () => {
    const p = both();
    expect("adoptedBy" in kid(p)).toBe(false);
    expect(JSON.stringify(p.families)).not.toContain("adoptedBy");
    expect(personPrint({ ...kid(p) })).toBe(personPrint({ ...kid(p), adoptedBy: null }));
    expect(personPrint({ ...kid(p), adoptedBy: "both" })).not.toBe(personPrint(kid(p)));
  });
  it("relationship names say it", () => {
    const p = setAdoptive(both(), "Radu", "father", true), byId = Object.fromEntries(p.people.map((x) => [x.id, x]));
    expect(kinshipLabel(byId, byId.Radu, byId.Ion)).toBe("adoptive father");
    expect(kinshipLabel(byId, byId.Radu, byId.Ana)).toBe("mother");
    expect(kinshipLabel(byId, byId.Ion, byId.Radu)).toBe("adopted child");
    expect(kinshipLabel(byId, byId.Ana, byId.Radu)).toBe("child");
  });
  it("living: an adoptive parent is older than the child, by how much is not known", () => {
    const p = tree(P("Ion", "M", null), P("Radu", "M", 1932, 1990, { fatherId: "Ion" })), status = (x) => livingStatuses(x.people, { year: 2026 }).get("Ion").living;
    expect(status(p)).toBe(false);
    expect(status(setAdoptive(p, "Radu", "father", true))).toBe(true);
  });
  it("matching: an adoptive mother agrees with a record but never speaks against it", () => {
    const persons = new Map([["m", { id: "m", sex: "F", given: ["ana"], surnames: ["popescu"], birth: null }]]);
    const rec = (given) => ({ relatives: [{ relation: "mother", given: [given], surnames: ["popescu"], personaId: "x" }] });
    const value = (given, adoptiveParents) => compareRelatives(rec(given), { parents: ["m"], adoptiveParents }, { persons }).value;
    expect(value("vasilica", [])).toBeLessThan(0.9);
    expect(value("vasilica", ["m"])).toBe(null);
    expect(value("ana", ["m"])).toBe(1);
  });
});

describe("adoption in GEDCOM", () => {
  it.each(["5.5.1", "7.0"])("%s: by both, by one, and back", (version) => {
    const out = (p) => exportGedcom(p.people, { version, families: p.families });
    const one = setAdoptive(both(), "Radu", "father", true), two = setAdoptive(one, "Radu", "mother", true);
    expect(out(both())).not.toMatch(/PEDI|ADOP/);
    expect(out(two)).toContain(version === "7.0" ? "2 PEDI ADOPTED" : "2 PEDI adopted");
    expect(out(one)).toMatch(/1 ADOP( Y)?\n2 FAMC @F1@\n3 ADOP HUSB/);
    for (const [p, by] of [[one, "father"], [two, "both"], [both(), null]]) {
      const { g, radu } = read(out(p));
      expect(radu.adoptedBy ?? null).toBe(by);
      expect(radu.events).toEqual([]);
      expect(g.skipped.undated).toBe(0);
    }
  });
  it("reads the other ways programs write it; a dated adoption is also an event", () => {
    expect(read(GED("1 FAMC @F1@\n2 PEDI Adopted\n")).radu.adoptedBy).toBe("both");
    expect(read(GED("1 FAMC @F1@\n2 PEDI birth\n")).radu.adoptedBy ?? null).toBe(null);
    expect(read(GED("", "2 _FREL Adopted\n2 _MREL Natural\n")).radu.adoptedBy).toBe("father");
    const { radu } = read(GED("1 ADOP\n2 DATE 5 MAR 1880\n2 FAMC @F1@\n3 ADOP WIFE\n1 FAMC @F1@\n"));
    expect(radu.adoptedBy).toBe("mother");
    expect(radu.events).toMatchObject([{ year: 1880, month: 3, day: 5, label: "Adoption", type: "adoption" }]);
    expect(isAdoptive(radu, "father")).toBe(false);
  });
  it("one parent marked on the event and the link marked adopted: the event says which", () => {
    expect(read(GED("1 FAMC @F1@\n2 PEDI adopted\n1 ADOP\n2 FAMC @F1@\n3 ADOP HUSB\n")).radu.adoptedBy).toBe("father");
  });
});
