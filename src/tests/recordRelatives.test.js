import { describe, it, expect, vi } from "vitest";
import { relativesIndex, relativesFor, applyRecordRelative, undoRecordRelative, addRecordRelative, linkRecordPerson, undoRecordLink } from "../conclusions/recordRelatives.js";
import { personRecordsFor } from "../conclusions/personRecords.js";
import { setParent, addSpouse } from "../models/personEdit.js";
import { currentLinks } from "../conclusions/personaLinks.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";

const rec = (id, kind, y) => ({ id, kind, regionIds: [], event: { asWritten: `${kind} ${y}`, earliestDay: toJdn(y, 6, 1, "gregorian") } });
const persona = (id, recordId, role, nameAsWritten) => ({ id, recordId, role, nameAsWritten });
const link = (id, personId, personaId, status = "accepted") => ({ id, personId, personaId, status });
const snap = {
  records: [rec("bap", "baptism", 1878), rec("mar", "marriage", 1900), rec("bap3", "baptism", 1880)],
  personas: [
    persona("c", "bap", "child", "Gheorghe"), persona("f", "bap", "father", "Dumitru Hariton"), persona("m", "bap", "mother", "Elena"),
    persona("gp", "bap", "godparent", "Maria Popescu"), persona("pr", "bap", "priest", "Pr. Ion"),
    persona("gr", "mar", "groom", "Gheorghe Hariton"), persona("br", "mar", "bride", "Ana"),
    persona("c3", "bap3", "child", "Vasile"), persona("x3", "bap3", "other", "Ion Hariton"),
  ],
  assertions: [
    { id: "s-m", subjectType: "persona", subjectId: "m", property: "sex", originalValue: "F", status: "confirmed" },
    { id: "n-f", subjectType: "persona", subjectId: "f", property: "name", originalValue: "Dumitru D. Hariton", status: "proposed" },
    // bap3: the record states Ion is Vasile's father (proposed), though his role is "other"
    { id: "rel3", subjectType: "persona", subjectId: "c3", property: "childOf", objectPersonaId: "x3", status: "proposed" },
    // the stated godparent tie is rejected: no offer, even though the roles would give one
    { id: "relgp", subjectType: "persona", subjectId: "gp", property: "godparentOf", objectPersonaId: "c", status: "proposed" },
  ],
  decisions: [{ assertionId: "relgp", status: "rejected" }],
};
const people = [{ id: "g", name: "Gheorghe", sex: "M" }, { id: "e", name: "Elena", sex: "F" }, { id: "v", name: "Vasile", sex: "M" }, { id: "a", name: "Ana", sex: "F" }];
const base = { people, families: [], relationships: [], personaLinks: [link("l1", "g", "c"), link("l2", "e", "m"), link("l3", "v", "c3"), link("l4", "g", "gr")] };
const idx = relativesIndex(snap);
const offersOf = (project, personId, recordId, ids) => relativesFor(idx, project, { personId, recordId, myPersonas: snap.personas.filter((p) => ids.includes(p.id)) });

describe("relatives from a record: the offers", () => {
  it("the child's baptism: father as a new person (name and sex from the record), mother linked; the priest and a rejected godparent give none", () => {
    const out = offersOf(base, "g", "bap", ["c"]);
    expect(out.offers.map((o) => [o.relation, o.slot, o.otherName, o.otherPersonId, o.newPerson, o.label])).toEqual([
      ["parent", "father", "Dumitru D. Hariton", null, { name: "Dumitru D. Hariton", sex: "M" }, "Add Dumitru D. Hariton as father (new person)"],
      ["parent", "mother", "Elena", "e", null, "Add Elena as mother"],
    ]);
  });

  it("from the other side: the mother's row offers the child", () => {
    expect(offersOf(base, "e", "bap", ["m"]).offers.map((o) => [o.relation, o.slot, o.otherPersonId, o.label])).toEqual([["child", "mother", "g", "Add Gheorghe as child"]]);
  });

  it("a stated relation wins over the roles, and a proposed one is confirmed by the click", () => {
    const [o] = offersOf(base, "v", "bap3", ["c3"]).offers;
    expect(o).toMatchObject({ relation: "parent", slot: "father", otherName: "Ion Hariton", assertionIds: ["rel3"], needsConfirm: true, label: "Confirm and add Ion Hariton as father (new person)" });
  });

  it("marriage: the spouse; godparent from a baptism when not rejected", () => {
    expect(offersOf(base, "g", "mar", ["gr"]).offers.map((o) => o.label)).toEqual(["Add Ana as wife (new person)"]);
    const s2 = { ...snap, decisions: [] };
    expect(relativesFor(relativesIndex(s2), base, { personId: "g", recordId: "bap", myPersonas: [snap.personas[0]] }).offers.map((o) => o.relation))
      .toEqual(["parent", "parent", "godparent"]);
  });

  it("already on the timeline: shown as present; a different parent: a note, no offer; waiting in Matches: a note", () => {
    let p = setParent(base, "g", "mother", "e");
    p = { ...p, people: [...p.people, { id: "ion", name: "Ion", sex: "M" }] };
    p = setParent(p, "g", "father", "ion");
    p = { ...p, personaLinks: [...p.personaLinks, link("l9", "a", "br", "candidate")] };
    const out = offersOf(p, "g", "bap", ["c"]);
    expect(out.offers).toEqual([]);
    expect(out.present).toEqual(["mother Elena"]);
    expect(out.notes.map((n) => n.text)).toEqual(["The record names Dumitru D. Hariton as father; the timeline has Ion."]);
    expect(offersOf(p, "g", "mar", ["gr"]).notes.map((n) => n.kind)).toEqual(["waiting"]);
  });

  it("a spouse already on the timeline: the unlinked bride is pointed to her, not offered as a new wife; Same person links her, Undo unlinks (PR #39 review, a)", () => {
    const p0 = { ...base, people: [...base.people, { id: "w", name: "Ana Hariton", sex: "F" }] };
    const p = addSpouse(p0, "g", "w");
    const out = offersOf(p, "g", "mar", ["gr"]);
    expect(out.offers).toEqual([]);
    expect(out.notes).toEqual([expect.objectContaining({ kind: "spouse-known", otherPersonaId: "br", text: "The record names Ana as wife; the timeline has Ana Hariton.", sameAs: [{ personId: "w", name: "Ana Hariton" }] })]);
    const { project, done } = linkRecordPerson(p, { personaId: "br", personId: "w" });
    expect(currentLinks(project).find((l) => l.personaId === "br")).toMatchObject({ personId: "w", status: "accepted" });
    expect(offersOf(project, "g", "mar", ["gr"])).toMatchObject({ offers: [], notes: [], present: ["wife Ana Hariton"] });
    expect(undoRecordLink(project, done).personaLinks).toEqual(p.personaLinks);
  });

  it("personRecordsFor carries them on each record", () => {
    const e = personRecordsFor(snap, base, ["g"]).g.list.find((x) => x.recordId === "bap");
    expect(e.relativeOffers.map((o) => o.slot)).toEqual(["father", "mother"]);
    expect(e).toMatchObject({ relativesPresent: [], relativeNotes: [] });
  });
});

describe("relatives from a record: add and Undo", () => {
  it("a new father: person made, link accepted, parent set, family marked; Undo takes all of it off", () => {
    const [o] = offersOf(base, "g", "bap", ["c"]).offers;
    const { project, done } = applyRecordRelative(base, { personId: "g", recordId: "bap", offer: o, newId: "p_new" });
    const dad = project.people.find((x) => x.id === "p_new");
    expect(dad).toMatchObject({ name: "Dumitru D. Hariton", sex: "M" });
    expect(project.people.find((x) => x.id === "g").fatherId).toBe("p_new");
    expect(project.personaLinks.filter((l) => l.personId === "p_new").at(-1)).toMatchObject({ personaId: "f", status: "accepted" });
    expect(project.families.find((f) => f.partner1Id === "p_new").fromRecordId).toBe("bap");
    const back = undoRecordRelative(project, done);
    expect(back.people.map((x) => x.id)).toEqual(["g", "e", "v", "a"]);
    expect(back.people.find((x) => x.id === "g").fatherId ?? null).toBeNull();
    expect(back.personaLinks).toEqual(base.personaLinks);
    expect(back.families).toEqual([]);
  });

  it("Undo keeps changes made since, and puts back the slot as it was", () => {
    const o = offersOf(base, "g", "bap", ["c"]).offers[1];   // mother Elena
    const { project, done } = applyRecordRelative(base, { personId: "g", recordId: "bap", offer: o });
    const later = setParent(project, "v", "father", "g");
    const back = undoRecordRelative(later, done);
    expect(back.people.find((x) => x.id === "g").motherId ?? null).toBeNull();
    expect(back.people.find((x) => x.id === "v").fatherId).toBe("g");
  });

  it("a godparent is an accepted relationship; a spouse a couple; the stated relation is attached as evidence", () => {
    const s2 = { ...snap, decisions: [] };
    const gpo = relativesFor(relativesIndex(s2), base, { personId: "g", recordId: "bap", myPersonas: [snap.personas[0]] }).offers.find((x) => x.relation === "godparent");
    const g1 = applyRecordRelative(base, { personId: "g", recordId: "bap", offer: gpo, newId: "p_gp" });
    expect(g1.project.relationships).toEqual([expect.objectContaining({ personAId: "p_gp", personBId: "g", type: "godparent", status: "accepted", fromRecordId: "bap" })]);
    expect(g1.project.conclusionEvidence).toEqual([expect.objectContaining({ conclusion: { kind: "relationship", id: g1.done.relationshipId }, assertionId: "relgp" })]);
    expect(undoRecordRelative(g1.project, g1.done)).toMatchObject({ relationships: [], conclusionEvidence: [] });
    const p = { ...base, personaLinks: [...base.personaLinks, link("l5", "a", "br")] };
    const [so] = offersOf(p, "g", "mar", ["gr"]).offers;
    const s = applyRecordRelative(p, { personId: "g", recordId: "mar", offer: so });
    expect(s.project.people.find((x) => x.id === "g").spouseIds).toEqual(["a"]);
    expect(undoRecordRelative(s.project, s.done).people.find((x) => x.id === "g").spouseIds).toEqual([]);
  });

  it("addRecordRelative confirms a proposed stated relation and refuses a rejected one", async () => {
    const [o] = offersOf(base, "v", "bap3", ["c3"]).offers;
    const confirmAssertion = vi.fn();
    const library = { assertions: { get: async () => ({ status: "proposed" }), confirmAssertion } };
    const { project } = await addRecordRelative({ library, project: base, personId: "v", recordId: "bap3", offer: o, newId: "p_ion" });
    expect(confirmAssertion).toHaveBeenCalledWith("rel3", { decidedBy: "user" });
    expect(project.people.find((x) => x.id === "v").fatherId).toBe("p_ion");
    const rejected = { assertions: { get: async () => ({ status: "rejected" }), confirmAssertion } };
    await expect(addRecordRelative({ library: rejected, project: base, personId: "v", recordId: "bap3", offer: o })).rejects.toThrow(/rejected/);
  });
});
