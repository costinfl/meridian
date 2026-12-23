import { describe, it, expect } from "vitest";
import { createProject, normalizeProject } from "../models/project.js";
import { setParent, addSpouse } from "../models/personEdit.js";
import { addLink, currentLinks, currentLinkFor } from "../conclusions/personaLinks.js";
import { acceptMatch } from "../conclusions/matching.js";
import { addConclusionEvidence, addProofNote, addRelationship } from "../conclusions/conclusions.js";
import { deletePerson, deletionSummary, PERSON_DELETED, sameButView } from "../conclusions/deletePerson.js";
import { describeDeletion } from "../components/person/DeletePart.jsx";

const byId = (p) => Object.fromEntries(p.people.map((x) => [x.id, x]));

/** Ion (a) and Elena (b) with a child Gheorghe (c); Ion's father Dumitru (d); Ion also married Ana (e), no children. */
function tree() {
  let p = normalizeProject({ ...createProject("T"), people: [
    { id: "a", name: "Ion Hariton", sex: "M", birth: { year: 1850, place: "Săhăteni" }, events: [{ id: "ev1", year: 1875, label: "Marries" }] },
    { id: "b", name: "Elena Băltăceanu", sex: "F", birth: { year: 1856 } },
    { id: "c", name: "Gheorghe Hariton", sex: "M", birth: { year: 1878 } },
    { id: "d", name: "Dumitru Hariton", sex: "M", birth: { year: 1818 } },
    { id: "e", name: "Ana Pop", sex: "F", birth: { year: 1852 } },
  ], families: [], annotations: [{ id: "br1", laneKey: "p:a", start: 1870, end: 1880, text: "check" }, { id: "br2", laneKey: "p:c", start: 1890, end: 1900, text: "keep" }] });
  p = setParent(p, "c", "father", "a"); p = setParent(p, "c", "mother", "b"); p = addSpouse(p, "a", "b");
  p = setParent(p, "a", "father", "d");
  p = addSpouse(p, "a", "e");
  // record links: persona P1 accepted for Ion (its proposal for Dumitru rejected because of it); P2 proposed for Ion
  let r = addLink(p, { personId: "a", personaId: "P1" }); p = r.project; const ionP1 = r.link;
  r = addLink(p, { personId: "d", personaId: "P1" }); p = r.project; const dumitruP1 = r.link;
  p = acceptMatch(p, ionP1.id, { decidedBy: "user" }).project;
  p = addLink(p, { personId: "a", personaId: "P2" }).project;
  p = addConclusionEvidence(p, { conclusion: { kind: "fact", id: "a#birth" }, assertionId: "as1" }).project;
  p = addConclusionEvidence(p, { conclusion: { kind: "fact", id: "c#birth" }, assertionId: "as2" }).project;
  p = addRelationship(p, { personAId: "a", personBId: "c", type: "godparent" }).project;
  p = addProofNote(p, { subjects: [{ kind: "fact", id: "a#birth" }, { kind: "fact", id: "c#birth" }], text: "Two baptisms disagree" }).project;
  p = { ...p, settings: { ...p.settings, focusPersonId: "a", relativeIds: ["c", "d"], noteFactSkips: ["r1>a", "r2>c"], matching: { prints: { a: "x", c: "y" } } } };
  return { p, dumitruP1 };
}

describe("deleting a person (reviewer decision, 2026-12-15)", () => {
  it("the confirmation says what goes", () => {
    const { p } = tree();
    const s = deletionSummary(p, "a");
    expect(s).toMatchObject({ name: "Ion Hariton", facts: 2, parents: 1, spouses: 2, children: 1, linked: 1, proposed: 1, evidence: 1, last: false });
    expect(describeDeletion(s)).toEqual(["2 facts", "the links to 1 parent, 2 spouses, 1 child", "2 record links (the people in the records go back to Matches)", "1 evidence attachment"]);
  });

  it("removes the person, their facts and brackets; children keep the other parent; empty families go", () => {
    const { p } = tree();
    const next = deletePerson(p, "a", { decidedBy: "user" }).project;
    const people = byId(next);
    expect(people.a).toBeUndefined();
    expect(people.c).toMatchObject({ fatherId: null, motherId: "b" });                  // keeps the mother
    expect(people.b.spouseIds ?? []).toEqual([]);
    expect(people.e.spouseIds ?? []).toEqual([]);
    expect(people.d.spouseIds ?? []).toEqual([]);
    expect(next.families.some((f) => [f.partner1Id, f.partner2Id].includes("a") || f.children.some((c) => c.personId === "a"))).toBe(false);
    expect(next.families.filter((f) => f.partner2Id === "e" || f.partner1Id === "e")).toEqual([]);   // the childless couple went
    expect(next.annotations.map((a) => a.id)).toEqual(["br2"]);
    expect(normalizeProject(next).people.find((x) => x.id === "a")).toBeUndefined();
  });

  it("record links go back to waiting: superseded (history kept), and proposals rejected because of them come back", () => {
    const { p, dumitruP1 } = tree();
    const before = p.personaLinks.length;
    const next = deletePerson(p, "a", { decidedBy: "user" }).project;
    expect(next.personaLinks.length).toBeGreaterThan(before);                          // nothing removed
    expect(next.personaLinks.slice(0, before)).toEqual(p.personaLinks);
    const ion = currentLinks(next).filter((l) => l.personId === "a");
    expect(ion.map((l) => [l.personaId, l.status, l.rationale]).sort()).toEqual([["P1", "rejected", PERSON_DELETED], ["P2", "rejected", PERSON_DELETED]]);
    expect(currentLinkFor(next, "d", "P1")).toMatchObject({ status: "candidate", supersedesId: expect.any(String) });   // Dumitru's proposal is back
    expect(currentLinkFor(p, "d", "P1").status).toBe("rejected");                    // (before: rejected because Ion was accepted)
  });

  it("evidence, relationships, proof notes and the board follow; the rest is untouched", () => {
    const { p } = tree();
    const next = deletePerson(p, "a", { decidedBy: "user" }).project;
    expect(next.conclusionEvidence.map((c) => c.conclusion.id)).toEqual(["c#birth"]);
    expect(next.relationships).toEqual([]);
    expect(next.proofNotes).toEqual([expect.objectContaining({ text: "Two baptisms disagree", subjects: [{ kind: "fact", id: "c#birth" }] })]);
    expect(next.settings).toMatchObject({ focusPersonId: "c", relativeIds: ["d"], noteFactSkips: ["r2>c"], matching: { prints: { c: "y" } } });
    const other = deletePerson(p, "d", { decidedBy: "user" }).project;
    expect(other.settings).toMatchObject({ focusPersonId: "a", relativeIds: ["c"] });
  });

  it("needs a decision maker, a known person, and leaves at least one person", () => {
    const { p } = tree();
    expect(() => deletePerson(p, "a", {})).toThrow(/decidedBy/);
    expect(() => deletePerson(p, "zz", { decidedBy: "user" })).toThrow(/No person zz/);
    const one = normalizeProject({ ...createProject("T"), people: [{ id: "x", name: "Solo" }], families: [] });
    expect(deletionSummary(one, "x").last).toBe(true);
    expect(() => deletePerson(one, "x", { decidedBy: "user" })).toThrow("A project needs at least one person");
  });
});

describe("the Undo notice stays until something else changes (PR #25 review, a)", () => {
  it("a pan, a zoom or a save time is not a change; anything else is", () => {
    const { p } = tree();
    expect(sameButView(p, p)).toBe(true);
    expect(sameButView(p, { ...p, updatedAt: "2027-01-01T00:00:00Z", settings: { ...p.settings, view: { start: 1800, ppy: 9 } } })).toBe(true);
    expect(sameButView(p, { ...p, settings: { ...p.settings, focusPersonId: "d" } })).toBe(false);
    expect(sameButView(p, { ...p, people: [...p.people] })).toBe(false);
    expect(sameButView(p, { ...p, extra: 1 })).toBe(false);
    expect(sameButView(p, null)).toBe(false);
  });
});
