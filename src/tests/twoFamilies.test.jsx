import { describe, it, expect, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { createProject, normalizeProject } from "../models/project.js";
import { setAdoptive, parentLinks, parentSlots, parentSetsOf, restoreParentSets, addPartners } from "../models/families.js";
import { setParent, addChild, wouldLoop, familyOf } from "../models/personEdit.js";
import { deletePerson, deletionSummary } from "../conclusions/deletePerson.js";
import { treeFindings } from "../models/treeCheck.js";
import { livingStatuses } from "../models/living.js";
import { kinshipLabel } from "../graph/kinship.js";
import { compareRelatives } from "../resolve/compare.js";
import { personProfiles } from "../resolve/profiles.js";
import { personPrint } from "../resolve/run.js";
import { relativesIndex, relativesFor, applyRecordRelative, undoRecordRelative } from "../conclusions/recordRelatives.js";
import { exportGedcom, parseGedcom, mergeGedcomImport } from "../gedcom.js";
import { withholdLiving } from "../gedcomLiving.js";
import { leftOutLine } from "../gedcomImport.js";
import { resolveFixture } from "./resolveHelpers.js";
import { runMatching } from "../workers/resolveClient.js";
import PersonPanel from "../components/PersonPanel.jsx";

// parents by birth and adoptive parents of one child (feature review, round 2, first PR)
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const TODAY = new Date(2026, 11, 22);
const P = (id, sex, birth = null, death = null, more = {}) => ({ id, name: `${id} Pop`, sex, birth: birth ? { year: birth, verified: true } : {}, death: death ? { year: death, verified: true } : {}, events: [], periods: [], groups: [], media: [], spouseIds: [], ...more });
const tree = (...people) => normalizeProject(createProject("T", { people }));
const of = (p, id = "Kid") => p.people.find((x) => x.id === id);
const fams = (p) => p.families.filter((f) => f.children.some((c) => c.personId === "Kid")).map((f) => [f.partner1Id, f.partner2Id, f.children.find((c) => c.personId === "Kid").adoptedBy ?? null]);
// Bio + Mum by birth; Ado + Ada adopted
const four = () => {
  let p = tree(P("Bio", "M", 1840, 1900), P("Mum", "F", 1845, 1900), P("Ado", "M", 1800, 1890), P("Ada", "F", 1805, 1890), P("Kid", "M", 1870, 1940, { fatherId: "Bio", motherId: "Mum" }));
  p = setParent(p, "Kid", "father", "Ado", { adoptive: true });
  return setParent(addPartners(p, "Ado", "Ada"), "Kid", "mother", "Ada", { adoptive: true });
};
const label = (p, focus, person) => { const byId = Object.fromEntries(p.people.map((x) => [x.id, x])); return kinshipLabel(byId, byId[focus], byId[person]); };

describe("two sets of parents: storage", () => {
  it("two families; by birth in fatherId and motherId, the others in adoptiveParents; kept on saving", () => {
    const p = four();
    expect(fams(p)).toEqual([["Bio", "Mum", null], ["Ado", "Ada", "both"]]);
    expect(of(p)).toMatchObject({ fatherId: "Bio", motherId: "Mum", adoptiveParents: { fatherId: "Ado", motherId: "Ada", adoptedBy: "both" } });
    expect(parentLinks(of(p)).map((x) => [x.id, x.role, x.adoptive])).toEqual([["Bio", "father", false], ["Mum", "mother", false], ["Ado", "father", true], ["Ada", "mother", true]]);
    expect(normalizeProject(p)).toBe(p);
    expect(normalizeProject(JSON.parse(JSON.stringify(p))).people).toEqual(JSON.parse(JSON.stringify(p)).people);
  });
  it("a step-parent's adoption: the mother is in both families, once as a parent", () => {
    let p = tree(P("Bio", "M"), P("Mum", "F"), P("Step", "M"), P("Kid", "M", null, null, { fatherId: "Bio", motherId: "Mum" }));
    p = setParent(addPartners(p, "Step", "Mum"), "Kid", "father", "Step", { adoptive: true });
    expect(fams(p)).toEqual([["Bio", "Mum", null], ["Step", "Mum", "father"]]);
    expect(parentLinks(of(p)).map((x) => x.id)).toEqual(["Bio", "Mum", "Step"]);
    p = setParent(p, "Kid", "father", null);                                   // the father by birth removed: one family says it all
    expect(fams(p)).toEqual([["Step", "Mum", "father"]]);
    expect(of(p)).toMatchObject({ fatherId: "Step", motherId: "Mum", adoptedBy: "father", adoptiveParents: null });
    p = setParent(p, "Kid", "father", "Bio");                                  // and back
    expect(fams(p).sort()).toEqual([["Bio", "Mum", null], ["Step", "Mum", "father"]]);
  });
  it("an adoptive father who is not the mother's partner adopts alone", () => {
    const p = setParent(tree(P("Mum", "F"), P("Ado", "M"), P("Kid", "M", null, null, { motherId: "Mum" })), "Kid", "father", "Ado", { adoptive: true });
    expect(fams(p)).toEqual([[null, "Mum", null], ["Ado", null, "father"]]);
    expect(parentSlots(of(p))).toEqual({ birth: { father: null, mother: "Mum" }, adoptive: { father: "Ado", mother: null } });
  });
  it("ticking adoptive moves a parent; nothing happens when the other place is taken", () => {
    const p = four();
    expect(setAdoptive(p, "Kid", "father", true)).toBe(p);
    expect(setAdoptive(p, "Kid", "father", false)).toBe(p);
    const q = setAdoptive(setParent(p, "Kid", "father", null), "Kid", "father", false);
    expect(parentSlots(of(q))).toEqual({ birth: { father: "Ado", mother: "Mum" }, adoptive: { father: null, mother: "Ada" } });
    expect(parentSlots(of(setParent(p, "Kid", "father", "Bio", { adoptive: true })))).toMatchObject({ birth: { father: null }, adoptive: { father: "Bio" } });   // the same person is never both
  });
  it("sets put back exactly; other children stay; a child added to a man gets him by birth", () => {
    const p = four(), sets = parentSetsOf(p, "Kid");
    const q = restoreParentSets(setParent(setParent(p, "Kid", "father", null), "Kid", "mother", null, { adoptive: true }), "Kid", sets);
    expect(of(q)).toEqual(of(p));
    expect(parentSetsOf(q, "Kid")).toEqual(sets);
    const adoptedOnly = setParent(setParent(p, "Kid", "father", null), "Kid", "mother", null);
    expect(parentSlots(of(addChild(adoptedOnly, "Bio", "Kid")))).toEqual({ birth: { father: "Bio", mother: null }, adoptive: { father: "Ado", mother: "Ada" } });
  });
  it("no loop through either family; both parents' children; deleting one leaves the rest", () => {
    const p = four();
    expect(wouldLoop(p, "Ado", "Kid")).toBe(true);
    expect(() => setParent(p, "Ada", "father", "Kid")).toThrow(/own ancestor/);
    expect(familyOf(p, "Ado").children.map((x) => x.id)).toEqual(["Kid"]);
    expect(familyOf(p, "Bio").children.map((x) => x.id)).toEqual(["Kid"]);
    expect(deletionSummary(p, "Kid").parents).toBe(4);
    expect(deletionSummary(p, "Ado").children).toBe(1);
    expect(parentLinks(of(deletePerson(p, "Ado", { decidedBy: "u" }).project)).map((x) => x.id)).toEqual(["Bio", "Mum", "Ada"]);
    expect(parentLinks(of(deletePerson(p, "Bio", { decidedBy: "u" }).project)).map((x) => x.id)).toEqual(["Mum", "Ado", "Ada"]);
  });
});

describe("two sets of parents: names", () => {
  const big = () => {
    let p = four();
    p = { ...p, people: [...p.people, P("Gb", "M"), P("Ga", "M"), P("Uncle", "M"), P("Cousin", "F"), P("Half", "F"), P("Wife", "F"), P("Uwife", "F")] };
    p = setParent(p, "Bio", "father", "Gb"); p = setParent(p, "Ado", "father", "Ga"); p = setParent(p, "Uncle", "father", "Ga"); p = setParent(p, "Cousin", "father", "Uncle"); p = setParent(p, "Half", "father", "Ado");
    return addPartners(addPartners(p, "Kid", "Wife"), "Uncle", "Uwife");
  };
  it("both lines are named, and those through the adoption say so, from either side", () => {
    const p = big();
    const mine = { Bio: "father", Ado: "adoptive father", Ada: "adoptive mother", Gb: "grandparent", Ga: "grandparent, by adoption", Uncle: "uncle, by adoption", Cousin: "first cousin, by adoption", Half: "sibling, by adoption", Uwife: "wife of the uncle, by adoption" };
    for (const [id, want] of Object.entries(mine)) expect([id, label(p, "Kid", id)]).toEqual([id, want]);
    const theirs = { Bio: "child", Ado: "adopted child", Gb: "grandchild", Ga: "grandchild, by adoption", Uncle: "nephew, by adoption", Cousin: "first cousin, by adoption" };
    for (const [id, want] of Object.entries(theirs)) expect([id, label(p, id, "Kid")]).toEqual([id, want]);
    expect(label(p, "Wife", "Ado")).toBe("father-in-law, by adoption");
    expect(label(p, "Wife", "Bio")).toBe("father-in-law");
  });
  it("related both ways: the relation by birth", () => {
    // the grandfather adopts his daughter's child
    let p = tree(P("Gran", "M"), P("Mum", "F", null, null, { fatherId: "Gran" }), P("Kid", "M", null, null, { motherId: "Mum" }), P("Aunt", "F", null, null, { fatherId: "Gran" }));
    p = setParent(p, "Kid", "father", "Gran", { adoptive: true });
    expect(label(p, "Kid", "Aunt")).toBe("aunt");
    expect(label(p, "Kid", "Gran")).toBe("grandparent");
  });
});

describe("two sets of parents: checks and matching", () => {
  it("ages are checked for the parents by birth only; the button is offered while the adoptive place is free", () => {
    const p = four();
    expect(treeFindings(p, { today: TODAY })).toEqual([]);
    const old = (q) => ({ ...q, people: q.people.map((x) => (x.id === "Mum" ? { ...x, birth: { year: 1800 } } : x)) });
    expect(treeFindings(old(p), { today: TODAY }).map((f) => [f.check, f.parent])).toEqual([["mother-old", null]]);
    expect(treeFindings(old(setParent(p, "Kid", "mother", null, { adoptive: true })), { today: TODAY }).map((f) => [f.check, f.parent])).toEqual([["mother-old", "mother"]]);
    const loop = { people: [P("a", "M", null, null, { fatherId: "x", adoptiveParents: { fatherId: "b", motherId: null, adoptedBy: "father" } }), P("b", "M", null, null, { fatherId: "a" }), P("x", "M")] };
    expect(treeFindings(loop, { today: TODAY }).map((f) => f.check)).toEqual(["own-ancestor"]);
  });
  it("living: a child by birth takes 12 years off, an adopted one none", () => {
    const p = tree(P("Bio", "M"), P("Ado", "M"), P("Kid", "M", 1932, 1990, { fatherId: "Bio" })), q = setParent(p, "Kid", "father", "Ado", { adoptive: true });
    const s = livingStatuses(q.people, { year: 2026 });
    expect([s.get("Bio").living, s.get("Ado").living]).toEqual([false, true]);
  });
  it("matching knows both; a mother named otherwise counts against only when the one by birth is known; the print changes", () => {
    const p = four(), persons = personProfiles({ people: p.people, families: p.families }), kid = persons.get("Kid");
    expect([...kid.parents].sort()).toEqual(["Ada", "Ado", "Bio", "Mum"]);
    expect(kid.adoptiveParents).toEqual(["Ado", "Ada"]);
    const value = (given, q) => compareRelatives({ relatives: [{ relation: "mother", given: [given], surnames: ["pop"], personaId: "x" }] }, q, { persons }).value;
    expect(value("mum", kid)).toBe(1);
    expect(value("ada", kid)).toBe(1);
    expect(value("vasilica", kid)).toBeLessThan(0.9);
    expect(value("vasilica", { ...kid, parents: ["Ado", "Ada"] })).toBe(null);
    expect(personPrint(of(p))).not.toBe(personPrint({ ...of(p), adoptiveParents: null }));
  });
});

describe("two sets of parents: a changed person is matched again (I7)", () => {
  it("only the changed ones give the same as everything", async () => {
    const fx = await resolveFixture();
    let p = normalizeProject({ ...createProject("T"), people: fx.people, families: fx.families });
    p = (await runMatching({ library: fx.library, project: p })).apply(p).project;
    const child = p.people.find((x) => x.fatherId), other = p.people.find((x) => x.sex === "M" && x.id !== child.id && x.id !== child.fatherId && !wouldLoop(p, child.id, x.id));
    // the child's waiting proposals are taken away, so that both runs have to find them again
    p = { ...setParent(p, child.id, "father", other.id, { adoptive: true }), personaLinks: p.personaLinks.filter((l) => l.personId !== child.id) };
    const found = async (full) => (await runMatching({ library: fx.library, project: p, full })).result.proposals.filter((x) => x.personId === child.id).map((x) => `${x.personaId}:${x.score}`).sort();
    const changed = await found(false);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed).toEqual(await found(true));
  });
});

describe("two sets of parents: records", () => {
  const snap = (kind) => ({ records: [{ id: "r", kind, regionIds: [] }], decisions: [], personas: [{ id: "c", recordId: "r", role: "child", nameAsWritten: "Kid" }, { id: "f", recordId: "r", role: "father", nameAsWritten: "Dumitru" }],
    assertions: kind === "baptism" ? [] : [{ id: "s", subjectType: "persona", subjectId: "c", property: "childOf", objectPersonaId: "f", status: "confirmed" }] });
  const linked = (p) => ({ ...p, relationships: [], personaLinks: [{ id: "l", personId: "Kid", personaId: "c", status: "accepted" }] });
  const look = (p, kind) => relativesFor(relativesIndex(snap(kind)), p, { personId: "Kid", recordId: "r", myPersonas: [{ id: "c", role: "child" }] });
  it("a baptism offers the father by birth beside an adoptive one; Undo puts everything back", () => {
    const p = linked(setParent(setParent(four(), "Kid", "father", null), "Kid", "mother", null));
    const { offers } = look(p, "baptism");
    expect(offers.map((o) => o.label)).toEqual(["Add Dumitru as father (new person)"]);
    const { project, done } = applyRecordRelative(p, { personId: "Kid", recordId: "r", offer: offers[0], newId: "new" });
    expect(parentLinks(of(project)).map((x) => [x.id, x.adoptive])).toEqual([["new", false], ["Ado", true], ["Ada", true]]);
    expect(project.families.find((f) => f.partner1Id === "new").fromRecordId).toBe("r");
    const back = undoRecordRelative(project, done);
    expect(fams(back)).toEqual(fams(p));
    expect(parentLinks(of(back))).toEqual(parentLinks(of(p)));
    expect(back.people).toHaveLength(p.people.length);
  });
  it("a father by birth is not replaced; an adoption record offers the adoptive place; another record says nothing new", () => {
    expect(look(linked(four()), "baptism")).toMatchObject({ offers: [], notes: [{ kind: "conflict" }] });
    const byBirth = linked(tree(P("Bio", "M"), P("Kid", "M", null, null, { fatherId: "Bio" })));
    const { offers } = look(byBirth, "adoption");
    expect(offers.map((o) => o.label)).toEqual(["Add Dumitru as adoptive father (new person)"]);
    expect(parentLinks(of(applyRecordRelative(byBirth, { personId: "Kid", recordId: "r", offer: offers[0], newId: "new" }).project)).map((x) => [x.id, x.adoptive])).toEqual([["Bio", false], ["new", true]]);
    expect(look(linked(setAdoptive(byBirth, "Kid", "father", true)), "marriage")).toMatchObject({ offers: [], notes: [{ kind: "conflict" }] });
  });
});

describe("two sets of parents: GEDCOM", () => {
  const read = (text, into = normalizeProject(createProject("N", { people: [P("x", "M", 1900)] }))) => { const g = parseGedcom(text), r = mergeGedcomImport(into, g); return { g, ...r, names: parentLinks(r.project.people.find((x) => x.name === "Kid Pop")).map((x) => `${r.project.people.find((y) => y.id === x.id).name.split(" ")[0]}:${x.adoptive ? "a" : "b"}`) }; };
  it.each(["5.5.1", "7.0"])("%s: both families out and in; imported twice, nothing is added", (version) => {
    const p = four(), text = exportGedcom(p.people, { version, families: p.families });
    expect(text.match(/1 CHIL @KID@/g)).toHaveLength(2);
    expect(text).toMatch(/1 FAMC @F1@\n2 PEDI birth\n1 FAMC @F2@\n2 PEDI adopted/i);
    const one = read(text);
    expect(one.names).toEqual(["Bio:b", "Mum:b", "Ado:a", "Ada:a"]);
    expect(one.g.skipped.parents).toBe(0);
    const two = read(text, one.project);
    expect([two.addedPeople, two.addedFamilies, two.updatedFamilies]).toEqual([0, 0, 0]);
    let step = tree(P("Bio", "M"), P("Mum", "F"), P("Step", "M"), P("Kid", "M", null, null, { fatherId: "Bio", motherId: "Mum" }));
    step = setParent(addPartners(step, "Step", "Mum"), "Kid", "father", "Step", { adoptive: true });
    expect(read(exportGedcom(step.people, { version, families: step.families })).names).toEqual(["Bio:b", "Mum:b", "Step:a"]);
  });
  it("two families, neither marked: the first is used and it is said; a later file can add the adoptive one", () => {
    const text = exportGedcom(four().people, { families: four().families }), plain = text.replace(/2 PEDI \w+\n/g, "");
    const r = read(plain);
    expect(r.names).toEqual(["Bio:b", "Mum:b"]);
    expect(leftOutLine(r.g.skipped)).toContain("more parents for 1 child");
    expect(read(text, r.project).names).toEqual(["Bio:b", "Mum:b", "Ado:a", "Ada:a"]);
  });
  it("a living parent is hidden in either family; leaving one out does not turn the other into an adoptive parent", () => {
    const p = four(), people = p.people.map((x) => (["Ado", "Bio"].includes(x.id) ? { ...x, birth: { year: 1990 }, death: {} } : x));
    const out = (mode) => { const w = withholdLiving({ people, families: p.families }, new Set(["Ado", "Bio"]), mode); return exportGedcom(w.people, { families: w.families }); };
    expect(out("living")).not.toMatch(/Ado|Bio/);
    expect(out("living").match(/1 NAME Living/g)).toHaveLength(2);
    expect(out("omit")).not.toMatch(/Ado|Bio|Living/);
    const step = setAdoptive(tree(P("Step", "M", 1990), P("Mum", "F", 1850, 1900), P("Kid", "M", 1870, 1900, { fatherId: "Step", motherId: "Mum" })), "Kid", "father", true);
    const w = withholdLiving({ people: step.people, families: step.families }, new Set(["Step"]), "omit");
    expect(exportGedcom(w.people, { families: w.families })).not.toMatch(/PEDI|ADOP/);
  });
});

describe("two sets of parents: the family panel", () => {
  let latest;
  const Host = ({ start, id = "Kid" }) => { const [p, set] = useState(start); latest = p; return <PersonPanel project={p} personId={id} onChange={(fn) => set(fn)} onOpenPerson={() => {}} onClose={() => {}} />; };
  const pick = (name, text) => { const box = screen.getByRole("combobox", { name }); fireEvent.focus(box); fireEvent.change(box, { target: { value: text } }); fireEvent.keyDown(box, { key: "Enter" }); };
  it("one set looks as before; the second group is opened, filled and closed again", () => {
    render(<Host start={tree(P("Bio", "M"), P("Mum", "F"), P("Ado", "M"), P("Kid", "M", null, null, { fatherId: "Bio", motherId: "Mum" }))} />);
    expect(screen.queryByTestId("panel-adoptive")).toBeNull();
    fireEvent.click(screen.getByText("Add adoptive parents…"));
    pick("Set adoptive father", "Ado");
    expect(parentSlots(of(latest))).toMatchObject({ birth: { father: "Bio", mother: "Mum" }, adoptive: { father: "Ado" } });
    expect(within(screen.getByTestId("panel-by-birth")).getByText("Bio Pop")).toBeTruthy();
    expect(within(screen.getByTestId("panel-adoptive")).getByText("Ado Pop")).toBeTruthy();
    expect(screen.queryByLabelText("Adoptive father")).toBeNull();                 // both places taken: nothing to move
    fireEvent.click(screen.getByLabelText("Remove adoptive father"));
    expect(parentLinks(of(latest)).map((x) => x.id)).toEqual(["Bio", "Mum"]);
  });
  it("ticking adoptive opens the place by birth; the step-parent's family names the mother by birth", () => {
    render(<Host start={tree(P("Step", "M"), P("Mum", "F"), P("Kid", "M", null, null, { fatherId: "Step", motherId: "Mum" }))} />);
    fireEvent.click(screen.getByLabelText("Adoptive father"));
    expect(screen.getByTestId("panel-father").textContent).toContain("not known");
    expect(screen.getByTestId("panel-adoptive-mother").textContent).toContain("Mum Pop, the mother by birth");
    cleanup();
    render(<Host start={four()} id="Ado" />);
    expect(screen.getByTestId("panel-children").textContent).toContain("(adopted)");
    cleanup();
    render(<Host start={four()} id="Bio" />);
    expect(screen.getByTestId("panel-children").textContent).not.toContain("(adopted)");
  });
});
