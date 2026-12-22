import { describe, it, expect } from "vitest";
import { createProject, normalizeProject, createEvent, createPeriod } from "../models/project.js";
import { treeFindings, treeCheck, setTreeChecked } from "../models/treeCheck.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";

const TODAY = new Date(2026, 11, 22);
const P = (id, birth, death, more = {}) => ({ id, name: id, sex: "U", birth: birth && (typeof birth === "number" ? { year: birth } : birth), death: death && (typeof death === "number" ? { year: death } : death), events: [], periods: [], groups: [], spouseIds: [], fatherId: null, motherId: null, ...more });
const ev = (year, label, type = "note", more = {}) => createEvent({ year, label, type, ...more });
const run = (...people) => treeFindings({ people }, { today: TODAY });
const checks = (...people) => run(...people).map((f) => `${f.level}:${f.check}`);
const day = (year, month, d, calendar = "gregorian") => ({ year, month, day: d, calendar });

describe("check the tree: one person", () => {
  it("the sample project has nothing to look at", () => {
    expect(treeFindings(normalizeProject(createProject("S", { people: SAMPLE_PEOPLE })), { today: TODAY })).toEqual([]);
  });
  it("death before birth; the same year fits; missing dates say nothing", () => {
    const [f] = run(P("Ana", 1862, 1850));
    expect(f).toMatchObject({ level: "impossible", check: "death-before-birth", text: "Ana: died 1850, before the birth (1862)" });
    expect(f.facts.map((x) => x.kind)).toEqual(["birth", "death"]);
    expect(checks(P("a", 1851, 1850))).toEqual(["impossible:death-before-birth"]);
    expect(checks(P("a", 1850, 1850), P("b", 1850, null), P("c", null, 1850), P("d", null, null))).toEqual([]);
  });
  it("reads both calendars as real days", () => {
    // 25 Dec 1850 Julian is 6 Jan 1851 Gregorian
    expect(checks(P("a", day(1850, 12, 25, "julian"), day(1851, 1, 5)))).toEqual(["impossible:death-before-birth"]);
    expect(checks(P("a", day(1850, 12, 25, "julian"), day(1851, 1, 6)))).toEqual([]);
    expect(checks(P("a", day(1851, 1, 6), 1850))).toEqual([]);   // the Julian year 1850 reaches 12 January 1851
  });
  it("a qualified date counts only when no day of it fits", () => {
    expect(checks(P("a", { year: 1855, qualifier: "about" }, 1850))).toEqual([]);
    expect(checks(P("a", { year: 1856, qualifier: "about" }, 1850))).toEqual(["impossible:death-before-birth"]);
    expect(checks(P("a", { year: 1900, qualifier: "before" }, 1700))).toEqual([]);
    expect(checks(P("a", 1850, { year: 1800, qualifier: "after" }))).toEqual([]);
    expect(checks(P("a", { year: 1860, qualifier: "between", yearTo: 1870 }, 1859))).toEqual(["impossible:death-before-birth"]);
    expect(checks(P("a", { year: 1850, qualifier: "between", yearTo: 1870 }, 1859))).toEqual([]);
  });
  it("a long life: over 105", () => {
    expect(checks(P("a", day(1800, 1, 1), day(1905, 12, 30)))).toEqual([]);
    expect(checks(P("a", day(1800, 1, 1), day(1906, 1, 10)))).toEqual(["unlikely:long-life"]);
  });
  it("baptism and burial", () => {
    const b = (e) => checks(P("a", day(1850, 5, 2), day(1900, 5, 2), { events: [e] }));
    expect(b(ev(1849, "Baptism", "birth"))).toEqual(["impossible:baptism-before-birth"]);
    expect(b(ev(1840, "Birth of brother Ion", "birth"))).toEqual([]);
    expect(b(ev(1840, "Baptism of Ion", "birth"))).toEqual([]);
    expect(b(ev(1899, "Burial", "death-note"))).toEqual(["impossible:burial-before-death"]);
    expect(b(ev(1900, "Burial", "death-note", { month: 5, day: 5, calendar: "gregorian" }))).toEqual([]);
    expect(b(ev(1900, "Buried at Mizil", "death-note", { month: 6, day: 1, calendar: "gregorian" }))).toEqual([]);
    expect(b(ev(1900, "Buried at Mizil", "death-note", { month: 6, day: 2, calendar: "gregorian" }))).toEqual(["unlikely:late-burial"]);
    expect(checks(P("a", 1850, null, { events: [ev(1840, "Înmormântare", "death-note")] }))).toEqual(["impossible:burial-before-birth"]);
  });
  it("events and roles outside the life", () => {
    const e = (x) => checks(P("a", 1850, 1900, { events: [x] }));
    expect(e(ev(1840, "Moves to Mizil"))).toEqual(["impossible:event-before-birth"]);
    expect(e(ev(1910, "Moves to Mizil"))).toEqual(["unlikely:event-after-death"]);
    for (const label of ["Will proved", "Probate", "Succesiune", "Daughter Ana marries", "Memorial unveiled"]) expect(e(ev(1910, label))).toEqual([]);
    expect(e(ev(1910, "Dies: brother", "death-note"))).toEqual([]);
    const r = (start, end) => checks(P("a", 1850, 1900, { periods: [createPeriod({ start, end, label: "Mayor" })] }));
    expect(r(1880, 1900)).toEqual([]);
    expect(r(1840, 1880)).toEqual(["impossible:role-before-birth"]);
    expect(r(1880, 1910)).toEqual(["unlikely:role-after-death"]);
    expect(r(1905, 1910)).toEqual(["unlikely:role-after-death"]);
  });
  it("a date in the future", () => {
    expect(checks(P("a", 2027, null))).toEqual(["impossible:future"]);
    expect(checks(P("a", 2026, null))).toEqual([]);
    expect(checks(P("a", 1990, null, { periods: [createPeriod({ start: 2010, end: 2062, label: "Teacher" })] }))).toEqual(["impossible:future"]);
  });
});

describe("check the tree: families", () => {
  const child = (birth, more) => P("Kid", birth, null, more);
  const mother = (b, m, d = null) => checks(P("Mum", b, d), child(m, { motherId: "Mum" }));
  const father = (b, m, d = null) => checks(P("Dad", b, d), child(m, { fatherId: "Dad" }));
  it("a parent's age at the birth", () => {
    expect(mother(1860, 1850)).toEqual(["impossible:mother-younger"]);
    expect(mother(day(1850, 1, 1), day(1861, 12, 1))).toEqual(["impossible:mother-too-young"]);
    expect(mother(day(1850, 1, 1), day(1862, 1, 1))).toEqual(["unlikely:mother-young"]);
    expect(mother(day(1850, 1, 1), day(1865, 1, 1))).toEqual([]);
    expect(mother(day(1850, 1, 1), day(1900, 12, 1))).toEqual([]);
    expect(mother(day(1850, 1, 1), day(1901, 1, 10))).toEqual(["unlikely:mother-old"]);
    expect(father(day(1850, 1, 1), day(1901, 1, 10))).toEqual([]);
    expect(father(day(1850, 1, 1), day(1926, 1, 10))).toEqual(["unlikely:father-old"]);
    expect(mother(1850, 1862)).toEqual(["unlikely:mother-young"]);   // years alone: 11 to 13, not said to be impossible
  });
  it("a parent dead before the birth", () => {
    expect(mother(1830, day(1860, 5, 2), day(1860, 5, 1))).toEqual(["impossible:mother-dead"]);
    expect(mother(1830, day(1860, 5, 2), day(1860, 5, 2))).toEqual([]);
    expect(father(1830, day(1860, 10, 1), day(1860, 1, 1))).toEqual([]);
    expect(father(1830, day(1860, 12, 1), day(1860, 1, 1))).toEqual(["impossible:father-dead"]);
    expect(father(1830, 1861, 1860)).toEqual([]);
  });
  it("brothers and sisters: twins fit, five months do not, half-siblings by the father do", () => {
    const two = (a, b, more = { motherId: "Mum" }) => checks(P("Mum", 1830, null), P("Dad", 1830, null), P("a", a, null, more), P("b", b, null, more));
    expect(two(day(1860, 1, 1), day(1860, 1, 2))).toEqual([]);
    expect(two(day(1860, 6, 1), day(1860, 1, 1))).toEqual(["unlikely:close-births"]);
    expect(two(day(1860, 1, 1), day(1860, 10, 1))).toEqual([]);
    expect(two(1860, 1860)).toEqual([]);
    expect(two(day(1860, 1, 1), day(1860, 6, 1), { fatherId: "Dad" })).toEqual([]);
  });
  it("a couple's marriage is checked against both partners", () => {
    const project = normalizeProject({ ...createProject("T", { people: [P("A", 1850, 1870), P("B", 1862, 1930)] }), families: [{ id: "f", partner1Id: "A", partner2Id: "B", children: [], marriage: { year: 1875 } }] });
    const found = treeFindings(project, { today: TODAY });
    expect(found.map((f) => [f.personId, f.level, f.check])).toEqual([["A", "impossible", "couple-after-death"], ["B", "unlikely", "young-marriage"]]);
    expect(found[0].facts[1]).toMatchObject({ kind: "event", itemId: "f#marriage" });
  });
  it("somebody their own ancestor, once per loop", () => {
    const found = run(P("a", null, null, { fatherId: "b" }), P("b", null, null, { motherId: "c" }), P("c", null, null, { fatherId: "a" }), P("d", null, null, { fatherId: "a" }));
    expect(found.map((f) => f.check)).toEqual(["own-ancestor"]);
    expect(found[0].text).toBe("a is among their own ancestors: a ← b ← c ← a");
    expect(run(P("s", null, null, { fatherId: "s" }))).toHaveLength(1);
  });
});

describe("It is right", () => {
  const project = (death) => normalizeProject(createProject("T", { people: [P("Ana", 1862, death), P("Ion", 1700, 1810)] }));
  it("puts one aside, also after saving; a changed date is checked again; Look again brings it back", () => {
    const p = project(1850), { open } = treeCheck(p, { today: TODAY });
    expect(open.map((f) => f.level)).toEqual(["impossible", "unlikely"]);
    const q = normalizeProject(JSON.parse(JSON.stringify(setTreeChecked(p, open[0].id, true))));
    expect(treeCheck(q, { today: TODAY })).toMatchObject({ open: [{ check: "long-life" }], aside: [{ check: "death-before-birth" }] });
    const changed = { ...q, people: q.people.map((x) => (x.id === "Ana" ? { ...x, death: { ...x.death, year: 1851 } } : x)) };
    expect(treeCheck(changed, { today: TODAY }).open).toHaveLength(2);
    expect(treeCheck(setTreeChecked(q, open[0].id, false), { today: TODAY }).aside).toEqual([]);
  });
  it("600 people are checked fast enough for every edit", () => {
    const people = Array.from({ length: 600 }, (_, i) => P(`p${i}`, 1700 + (i % 200), 1760 + (i % 200), { motherId: i > 30 ? `p${i - 30}` : null, fatherId: i > 40 ? `p${i - 40}` : null, events: [ev(1720 + (i % 200), "Moves"), ev(1725 + (i % 200), "Marries X", "marriage")] }));
    treeFindings({ people }, { today: TODAY });
    const t = performance.now(); treeFindings({ people }, { today: TODAY }); const ms = performance.now() - t;
    console.log(`600 people: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(200);
  });
});
