import { describe, it, expect } from "vitest";
import { notePage, by } from "./notesHelpers.js";
import { recordsOfPage, suggestEntries, suggestSubject, linkNote, unlinkNote, noteLinks, noteSubjects } from "../evidence/index.js";
import { createProject } from "../models/project.js";
import { addLink, decideLink, currentLinks } from "../conclusions/personaLinks.js";
import { noteCandidates, MATCH_METHOD } from "../conclusions/matching.js";
import { personaProfiles } from "../resolve/profiles.js";
import { findMatches } from "../resolve/run.js";

const personaProfilesOf = async (library) => personaProfiles(await library.searchIndex.snapshot());


describe("stamps and margin notes: linking a note to its entry", () => {
  it("suggests the entry beside the note, then the next; and the entry's child as the note's subject", async () => {
    const { library, page, A, B, N } = await notePage();
    const items = await recordsOfPage(library, page.id);
    const note = items.find((i) => i.record.id === N.record.id);
    const s = suggestEntries(note, items);
    expect(s.map((x) => x.item.record.id)).toEqual([A.record.id, B.record.id]);
    expect(s[0].why).toBe("beside this note");
    expect(suggestSubject(N.personas, A.personas)).toEqual({ notePersonaId: by(N, "Ioan Popa").id, entryPersonaId: by(A, "Ion Popa").id });
    // a box around the note comes first
    const around = { ...items.find((i) => i.record.id === B.record.id), region: { kind: "block", box: { x0: 0.6, y0: 0.1, x1: 1, y1: 0.3 } } };
    expect(suggestEntries(note, [items.find((i) => i.record.id === A.record.id), around])[0]).toMatchObject({ item: around, why: "around this note" });
  });

  it("Link writes two confirmed assertions citing the note; Change and Unlink supersede them (history kept)", async () => {
    const { library, A, B, N, regions } = await notePage();
    const on = await linkNote({ library, noteRecordId: N.record.id, entryRecordId: A.record.id, notePersonaId: by(N, "Ioan Popa").id, entryPersonaId: by(A, "Ion Popa").id });
    expect(on).toMatchObject({ property: "noteOn", status: "confirmed", normalizedValue: { recordId: A.record.id }, originalValue: "baptism · 1850 · Ion Popa" });
    expect(on.citation.regionId).toBe(regions.rN.id);
    let l = await noteLinks(library);
    expect(l.entryOf.get(N.record.id)).toBe(A.record.id);
    expect(l.notesOf.get(A.record.id)).toEqual([N.record.id]);
    expect(l.subjectOf.get(by(N, "Ioan Popa").id)).toBe(by(A, "Ion Popa").id);
    expect(await noteSubjects(library)).toEqual([{ notePersonaId: by(N, "Ioan Popa").id, entryPersonaId: by(A, "Ion Popa").id, entryName: "Ion Popa" }]);
    // linking again the same way writes nothing new
    await linkNote({ library, noteRecordId: N.record.id, entryRecordId: A.record.id, notePersonaId: by(N, "Ioan Popa").id, entryPersonaId: by(A, "Ion Popa").id });
    expect((await library.assertions.listBySubject(N.record.id)).filter((a) => a.property === "noteOn")).toHaveLength(1);
    // change: on Maria's entry, about Maria
    await linkNote({ library, noteRecordId: N.record.id, entryRecordId: B.record.id, notePersonaId: by(N, "Ana Dinu").id, entryPersonaId: by(B, "Maria Stan").id });
    l = await noteLinks(library);
    expect(l.entryOf.get(N.record.id)).toBe(B.record.id);
    expect(l.notesOf.get(A.record.id)).toBeUndefined();
    expect([...l.subjectOf]).toEqual([[by(N, "Ana Dinu").id, by(B, "Maria Stan").id]]);    // Ioan's link was superseded
    await unlinkNote({ library, noteRecordId: N.record.id });
    l = await noteLinks(library);
    expect(l.entryOf.size + l.subjectOf.size).toBe(0);
    const history = (await library.assertions.listBySubject(N.record.id)).filter((a) => a.property === "noteOn");
    expect(history.map((a) => a.normalizedValue.recordId)).toEqual(expect.arrayContaining([A.record.id, B.record.id, null]));
  });

  it("refuses a person outside the entry, a note on itself, and one person without the other", async () => {
    const { library, A, B, N } = await notePage();
    await expect(linkNote({ library, noteRecordId: N.record.id, entryRecordId: A.record.id, notePersonaId: by(N, "Ioan Popa").id, entryPersonaId: by(B, "Maria Stan").id })).rejects.toThrow(/not in the entry/);
    await expect(linkNote({ library, noteRecordId: N.record.id, entryRecordId: N.record.id })).rejects.toThrow(/on itself/);
    await expect(linkNote({ library, noteRecordId: N.record.id, entryRecordId: A.record.id, notePersonaId: by(N, "Ioan Popa").id })).rejects.toThrow(/both persons/);
    expect((await noteLinks(library)).entryOf.size).toBe(0);
  });
});

describe("stamps and margin notes in Matches", () => {
  const subjects = [{ notePersonaId: "note-ioan", entryPersonaId: "entry-ion", entryName: "Ion Popa" }];
  const base = () => {
    let p = { ...createProject("T"), people: [{ id: "t1", name: "Ion Popa" }, { id: "t2", name: "Ion Popa (other)" }] };
    const l = addLink(p, { personId: "t1", personaId: "entry-ion", method: "manual" });
    return decideLink(l.project, l.link.id, "accepted", { decidedBy: "user" }).project;
  };

  it("the note's person becomes a CANDIDATE for the tree person the entry's person is accepted for", () => {
    const { project, added } = noteCandidates(base(), subjects);
    expect(added).toBe(1);
    const link = currentLinks(project).find((l) => l.personaId === "note-ioan");
    expect(link).toMatchObject({ personId: "t1", status: "candidate", method: MATCH_METHOD, score: 1, rationale: "Note on the entry of Ion Popa" });
    expect(link.signals).toMatchObject({ note: true, entryName: "Ion Popa" });
    expect(noteCandidates(project, subjects).added).toBe(0);              // once
  });

  it("nothing while the entry's person is not accepted; a rejected pair is never proposed again; an accepted note person is left alone", () => {
    const plain = { ...createProject("T"), people: [{ id: "t1", name: "Ion Popa" }] };
    expect(noteCandidates(plain, subjects).added).toBe(0);
    let p = noteCandidates(base(), subjects).project;
    const cand = currentLinks(p).find((l) => l.personaId === "note-ioan");
    p = decideLink(p, cand.id, "rejected", { decidedBy: "user" }).project;
    expect(noteCandidates(p, subjects).added).toBe(0);
    let q = base();
    const other = addLink(q, { personId: "t2", personaId: "note-ioan" });
    q = decideLink(other.project, other.link.id, "accepted", { decidedBy: "user" }).project;
    expect(noteCandidates(q, subjects).added).toBe(0);
  });
});

describe("stamps and margin notes in matching (PR #20 review, b)", () => {
  it("the note's person borrows the entry's birth window and parents, and is proposed for the tree person on that strength", async () => {
    const { library, A, N } = await notePage();
    const tree = [
      { id: "t1", name: "Ion Popa", sex: "M", birth: { year: 1850 }, fatherId: "t0", events: [], periods: [], groups: [] },
      { id: "t0", name: "Gheorghe Popa", sex: "M", birth: { year: 1820 }, events: [], periods: [], groups: [] },
    ];
    const families = [{ id: "f0", partner1Id: "t0", partner2Id: null, children: [{ personId: "t1", order: 0 }] }];
    const ioan = by(N, "Ioan Popa").id;
    const run = async () => findMatches({ snapshot: await library.searchIndex.snapshot(), people: tree, families, links: [] }).proposals.find((p) => p.personaId === ioan && p.personId === "t1");
    const before = await run();
    const p0 = (await personaProfilesOf(library)).get(ioan);
    expect(p0.relatives.some((r) => r.relation === "father")).toBe(false);
    await linkNote({ library, noteRecordId: N.record.id, entryRecordId: A.record.id, notePersonaId: ioan, entryPersonaId: by(A, "Ion Popa").id });
    const p1 = (await personaProfilesOf(library)).get(ioan);
    const child = (await personaProfilesOf(library)).get(by(A, "Ion Popa").id);
    expect(p1.noteOf).toBe(by(A, "Ion Popa").id);
    expect(p1.birth).toEqual(child.birth);                                          // the baptism's narrow window
    expect(p1.relatives).toEqual(expect.arrayContaining([expect.objectContaining({ relation: "father", name: "Gheorghe Popa", fromEntry: true })]));
    const after = await run();
    expect(after).toBeTruthy();
    expect(after.score).toBeGreaterThan(before?.score ?? 0);
  });
});
