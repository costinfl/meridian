import { describe, it, expect } from "vitest";
import { weighIndex, weighPerson, weighParents, openConflicts, countConflicts, markRecord, undoMark, markParent, unmarkParent, spanOfFact, placeAncestorsFor } from "../conclusions/conflicts.js";
import { attachToProject } from "../conclusions/factEvidence.js";
import { normalizeProject, createProject } from "../models/project.js";
import { fuzzyDate, toJdn } from "../evidence/domain/fuzzyDate.js";

// a small library written by hand: records with people, and confirmed values unless said otherwise
let n = 0;
const lib = () => ({ records: [], personas: [], assertions: [], decisions: [], regions: [{ id: "rg", pageId: "pg" }], pages: [{ id: "pg", copyId: "cp", pageIndex: 3 }], copies: [{ id: "cp", sourceId: "s", fileName: "f.jpg" }], sources: [{ id: "s", title: "Register 1849" }] });
const say = (snap, subjectType, subjectId, property, originalValue, normalizedValue, extra = {}) => {
  const a = { id: `a${++n}`, subjectType, subjectId, property, originalValue, normalizedValue, status: "confirmed", createdAt: "2026-01-01", ...extra };
  snap.assertions.push(a); return a;
};
const at = (y, m = null, d = null, calendar = "gregorian") => fuzzyDate({ asWritten: [d, m, y].filter(Boolean).join("."), year: y, month: m, day: d, calendar });
function record(snap, id, kind, date, people, place = null) {
  snap.records.push({ id, kind, regionIds: ["rg"], event: date });
  for (const [pid, role, name] of people) snap.personas.push({ id: pid, recordId: id, role, nameAsWritten: name ?? pid });
  const d = date && say(snap, "record", id, "event.date", date.asWritten, date);
  const p = place && say(snap, "record", id, "event.place", place.text, place.id ? { placeId: place.id } : null);
  return { d, p };
}
const link = (personId, personaId, status = "accepted") => ({ id: `l-${personId}-${personaId}`, personId, personaId, status, method: "manual" });
const make = (people, links, rest = {}) => normalizeProject({ ...createProject("t", { people }), personaLinks: links, ...rest });
const ion = (birth, more = {}) => ({ id: "ion", name: "Ion Popa", sex: "M", birth, death: {}, events: [], periods: [], groups: [], media: [], spouseIds: [], ...more });
const born = (snap, project, opts) => weighPerson(weighIndex(snap), project, "ion", opts).find((f) => f.kind === "birth");
const birthAgainst = (birth, kind, date) => { const s = lib(); record(s, "r", kind, date, [["p", "child"]]); return born(s, make([ion(birth)], [link("ion", "p")]))?.rows[0].conflict; };

describe("dates that can and cannot both be true", () => {
  it.each([
    [{ year: 1849 }, at(1851), true], [{ year: 1849 }, at(1849, 3, 12), false], [{ year: 1849, month: 3, day: 12, calendar: "julian" }, at(1849, 3, 24), false],
    [{ year: 1849, month: 3, day: 12, calendar: "gregorian" }, at(1849, 3, 13), true], [{ year: 1849, month: 3, calendar: "gregorian" }, at(1849, 3, 30), false],
    [{ year: 1849 }, at(1849, 12, 28, "julian"), false], [{ year: 1850, month: 1, day: 9, calendar: "gregorian" }, at(1849), false],   // the last days of a Julian year
    [{ year: 1849, qualifier: "about" }, at(1854), false], [{ year: 1849, qualifier: "about" }, at(1856), true],
    [{ year: 1849, qualifier: "before" }, at(1790), false], [{ year: 1849, qualifier: "before" }, at(1851), true],
    [{ year: 1849, qualifier: "after" }, at(1905), false], [{ year: 1849, qualifier: "between", yearTo: 1852 }, at(1852, 12, 30), false], [{ year: 1849, qualifier: "between", yearTo: 1852 }, at(1854), true],
    [{ year: 1849 }, at(1850), true], [{ year: 1850 }, at(1850, 1, 9), false], [{ year: 1850, month: 12, day: 25, calendar: "gregorian" }, at(1851), true],
    [{ place: "Craiova" }, at(1851), false],   // no date to compare with
  ])("birth %j and a birth record %#: %s", (birth, date, conflict) => { expect(birthAgainst(birth, "birth", date)).toBe(conflict); });

  it("a baptism is a conflict only before the birth", () => {
    expect(birthAgainst({ year: 1849 }, "baptism", at(1851))).toBe(false);
    expect(birthAgainst({ year: 1849 }, "baptism", at(1848))).toBe(true);
  });

  it("a burial is a conflict only before the death; a death record either way", () => {
    const f = (kind, y) => { const s = lib(); record(s, "r", kind, at(y), [["p", "deceased"]]); return weighPerson(weighIndex(s), make([ion({}, { death: { year: 1900 } })], [link("ion", "p")]), "ion").find((x) => x.kind === "death").rows[0].conflict; };
    expect([f("burial", 1901), f("burial", 1899), f("death", 1901), f("death", 1900)]).toEqual([false, true, true, false]);
  });

  it("a stated age: more than 3 years away, either way; a stated birth is read instead of an age", () => {
    const f = (birth, age, extra) => { const s = lib(); record(s, "m", "marriage", at(1877, 5, 5), [["p", "groom"]]); say(s, "persona", "p", "age", String(age), { value: age, unit: "years" }); extra?.(s); return born(s, make([ion({ year: birth })], [link("ion", "p")])); };
    // 27 years on 5 May 1877: born 1849 or 1850
    expect([1846, 1845, 1853, 1854].map((y) => f(y, 27).rows[0].conflict)).toEqual([false, true, false, true]);
    expect(f(1849, 27).rows[0].claims[0]).toMatchObject({ kind: "age", text: "27", born: "1849–1850" });
    const both = f(1849, 60, (s) => say(s, "persona", "p", "birth.date", "1849", at(1849)));
    expect(both.rows[0].claims.map((c) => c.kind)).toEqual(["date"]);
  });

  it("a role: a record attached outside its years", () => {
    const f = (y) => { const s = lib(); const { d } = record(s, "r", "other", at(y), [["p", "subject"]]);
      const p = attachToProject(make([ion({}, { periods: [{ id: "k", label: "Mayor", start: 1880, end: 1890 }] })], []), { personId: "ion", kind: "period", factId: "k", assertionId: d.id });
      return weighPerson(weighIndex(s), p, "ion")[0].rows[0].conflict; };
    expect([f(1880), f(1885), f(1890), f(1891), f(1879)]).toEqual([false, false, false, true, true]);
    expect(spanOfFact({ start: 1880 })[1]).toBe(Infinity);
    expect(spanOfFact({ year: 1850, month: 2, day: 3, calendar: "gregorian" })).toEqual([toJdn(1850, 2, 3), toJdn(1850, 2, 3)]);
  });

  it("places: only when both are linked and neither is inside the other", async () => {
    const f = async (mine, theirs) => {
      const s = lib(); record(s, "r", "birth", at(1849), [["p", "child"]], theirs);
      const project = make([ion({ year: 1849, place: "Craiova, Dolj" })], [link("ion", "p")]); project.settings.placeLinks = mine;
      const edges = { cra: ["dolj"], dolj: [], ban: ["buz"], buz: [], bre: ["cra"] }, idx = weighIndex(s);
      const ancestors = await placeAncestorsFor({ places: { parentEdgesOf: async (id) => (edges[id] ?? []).map((parentId) => ({ parentId })) } }, idx, project);
      return born(s, project, { ancestors }).rows[0].conflict;
    };
    expect(await f({ craiova: "cra" }, { text: "Bănia", id: "ban" })).toBe(true);
    expect(await f({ craiova: "cra" }, { text: "Dolj", id: "dolj" })).toBe(false);
    expect(await f({ craiova: "cra" }, { text: "Brestei", id: "bre" })).toBe(false);
    expect(await f({ craiova: "cra" }, { text: "Krajowa" })).toBe(false);   // not linked: may be the same place in another language
    expect(await f({}, { text: "Bănia", id: "ban" })).toBe(false);
  });
});

describe("what is compared", () => {
  const conflicting = (change) => { const s = lib(), { d } = record(s, "r", "birth", at(1851), [["p", "child"]]); const p = change?.(s, d) ?? make([ion({ year: 1849 })], [link("ion", "p")]); return { s, d, f: born(s, p), p }; };
  it("only confirmed values, the newest version, of accepted people", () => {
    expect(conflicting().f).toMatchObject({ open: 1, rows: [{ recordId: "r", state: "open", stance: null, source: "Register 1849", page: "4" }] });
    expect(conflicting((s, d) => { d.status = "proposed"; }).f).toBeUndefined();
    expect(conflicting((s, d) => { s.decisions.push({ assertionId: d.id, status: "rejected" }); }).f).toBeUndefined();
    expect(conflicting((s, d) => { say(s, "record", "r", "event.date", "1849", at(1849), { supersedesId: d.id }); }).f.rows[0].conflict).toBe(false);
    expect(conflicting(() => make([ion({ year: 1849 })], [link("ion", "p", "candidate")])).f).toBeUndefined();
  });
  it("not the timeline's own converted facts, and not a birth where they are the father", () => {
    const { f } = conflicting(() => make([ion({ year: 1849 })], [{ ...link("ion", "p"), method: "legacy-import" }]));
    expect(f).toBeUndefined();
    const s = lib(); record(s, "r", "birth", at(1880), [["p", "father"]]);
    expect(born(s, make([ion({ year: 1849 })], [link("ion", "p")]))).toBeUndefined();
  });
  it("a record attached and accepted counts once, also when its value was corrected after it was attached", () => {
    const s = lib(), { d } = record(s, "r", "birth", at(1851), [["p", "child"]]);
    const p = attachToProject(make([ion({ year: 1849 })], [link("ion", "p")]), { personId: "ion", kind: "birth", assertionId: d.id });
    say(s, "record", "r", "event.date", "1852", at(1852), { supersedesId: d.id });
    const f = born(s, p);
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({ stance: "supports", state: "open", claims: [{ text: "1852" }] });   // attached is not the same as weighed
  });
});

describe("the researcher's word", () => {
  const setup = () => { const s = lib(), { d, p: pl } = record(s, "r", "birth", at(1851), [["p", "child"]], { text: "Craiova" }); const idx = weighIndex(s); return { s, d, pl, idx, project: make([ion({ year: 1849, place: "Craiova" })], [link("ion", "p")]) }; };
  const look = (x, p) => weighPerson(x.idx, p, "ion")[0];
  it.each([["supports", "supports", 2], ["contradicts", "contradicts", 1], ["none", null, 0]])("%s settles it, and Undo puts everything back", (decision, stance, attached) => {
    const x = setup(), f = look(x, x.project), { project, done } = markRecord(x.project, f, f.rows[0], decision);
    expect(look(x, project)).toMatchObject({ open: 0, rows: [{ state: "settled", stance, decision }] });
    expect(project.people[0].birth.assertionIds).toHaveLength(attached);
    expect(project.people[0].birth.year).toBe(1849);   // the fact itself is not changed
    const back = undoMark(project, done);
    expect(back.people).toEqual(x.project.people);
    expect(back.conclusionEvidence).toEqual([]);
    expect(back.conflictChecks).toEqual([]);
  });
  it("one word after another, and the Undo of the last gives the one before", () => {
    const x = setup(); let f = look(x, x.project);
    const a = markRecord(x.project, f, f.rows[0], "contradicts").project; f = look(x, a);
    const b = markRecord(a, f, f.rows[0], "supports"); f = look(x, b.project);
    expect(f.rows[0]).toMatchObject({ stance: "supports", state: "settled" });
    expect(undoMark(b.project, b.done)).toEqual(expect.objectContaining({ conclusionEvidence: a.conclusionEvidence, conflictChecks: a.conflictChecks }));
    f = look(x, a);
    const c = markRecord(a, f, f.rows[0], "none").project;
    expect(look(x, c).rows[0]).toMatchObject({ stance: null, state: "settled" });
    expect(c.conclusionEvidence[0].detachedAt).toBeTruthy();   // the trail stays
  });
  it("comes back when the fact or the record's value changes, not when a note is added", () => {
    const x = setup(), f = look(x, x.project), { project } = markRecord(x.project, f, f.rows[0], "contradicts");
    const withBirth = (patch) => ({ ...project, people: project.people.map((p) => ({ ...p, birth: { ...p.birth, ...patch } })) });
    expect(look(x, withBirth({ note: "seen" })).open).toBe(0);
    expect(look(x, withBirth({ year: 1848 })).rows[0]).toMatchObject({ state: "open", changed: true });
    expect(look(x, withBirth({ year: 1851 })).rows[0]).toMatchObject({ state: "open", conflict: false, stance: "contradicts" });   // now it agrees
    say(x.s, "record", "r", "event.date", "1853", at(1853), { supersedesId: x.d.id });
    expect(weighPerson(weighIndex(x.s), project, "ion")[0].open).toBe(1);
  });
  it("a record attached as contradicting before there were checks is settled", () => {
    const x = setup(), p = attachToProject(x.project, { personId: "ion", kind: "birth", assertionId: x.d.id, stance: "contradicts" });
    expect(look(x, p)).toMatchObject({ open: 0, rows: [{ state: "settled", stance: "contradicts" }] });
  });
  it("attached again after a detach: as it was, unless said otherwise", () => {
    const x = setup(), t = { personId: "ion", kind: "birth", assertionId: "z" };
    const p = attachToProject(x.project, { ...t, stance: "contradicts" });
    const off = { ...p, conclusionEvidence: p.conclusionEvidence.map((e) => ({ ...e, detachedAt: "2026" })) };
    expect(attachToProject(off, t).conclusionEvidence).toEqual(p.conclusionEvidence);
    expect(attachToProject(off, { ...t, stance: "supports" }).conclusionEvidence[0].stance).toBe("supports");
  });
});

describe("parents, and the list of the project", () => {
  const family = () => {
    const s = lib(); record(s, "r", "baptism", at(1849, 5, 5), [["c", "child", "Ion"], ["m", "mother", "Elena"]]);
    const ana = { ...ion({}), id: "ana", name: "Ana Popa", sex: "F" };
    return { s, project: make([ion({ year: 1849 }, { motherId: "ana" }), ana], [link("ion", "c")]) };
  };
  it("a record that names another mother; Not a conflict, and back; asked again for another mother", () => {
    const { s, project } = family(), idx = weighIndex(s), [t] = weighParents(idx, project, "ion");
    expect(t).toMatchObject({ childId: "ion", parentId: "ana", slot: "mother", otherName: "Elena", state: "open", ref: { kind: "parent", id: "ion>ana" } });
    const p = markParent(project, t);
    expect(weighParents(idx, p, "ion")[0].state).toBe("settled");
    expect(weighParents(idx, unmarkParent(p, t), "ion")[0].state).toBe("open");
  });
  it.each([["Ana", 0], ["Popa Ana", 0], ["Anna Popa", 0], ["Elena Popa", 1], ["Ana Ionescu", 1], ["Ina", 1]])("a mother nobody linked yet, written %s: %i", (name, n) => {
    const { s, project } = family(); s.personas.find((p) => p.id === "m").nameAsWritten = name;
    expect(weighParents(weighIndex(s), project, "ion")).toHaveLength(n);
  });
  it("lists each open question once, a couple's marriage from one partner", () => {
    const { s, project } = family(), { d } = record(s, "w", "marriage", at(1880), [["g", "groom"], ["b", "bride"]]);
    const eva = { ...ion({}), id: "eva", name: "Eva", sex: "F" };
    let p = { ...project, people: [...project.people, eva], families: [...project.families, { id: "f", partner1Id: "ion", partner2Id: "eva", children: [], marriage: { year: 1870 } }] };
    p = normalizeProject(attachToProject(normalizeProject(p), { personId: "ion", kind: "event", factId: "f#marriage", assertionId: d.id }));
    const list = openConflicts(weighIndex(s), p);
    expect(list.map((x) => [x.person, x.facts.map((f) => f.ref), x.parents.length])).toEqual([["Ion Popa", ["f#marriage"], 1]]);
    expect(countConflicts(list)).toBe(2);
    expect(openConflicts(weighIndex(lib()), p)).toEqual([]);
  });
});

