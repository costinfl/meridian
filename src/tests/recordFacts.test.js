import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, toEvidence, writeRecords } from "../evidence/index.js";
import { recordFactOffer } from "../conclusions/personRecords.js";
import { addRecordFact, applyRecordFact, undoRecordFact } from "../conclusions/recordFacts.js";
import { detachableIds } from "../conclusions/attachedEvidence.js";
import { checkUserActionOnly } from "./archRules.js";

// A fact from a record (reviewer's choices, 2026-12-16): the death of 26 March 1866 (Julian) at Craiova
const DEATH = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "extraction", "death-1866.json"), "utf8"));
let library, date, place, record;
beforeEach(async () => {
  library = createEvidenceLibrary(freshStorage());
  const source = await library.sources.create({ title: "Decese 1866", kind: "civil-register" });
  const copy = (await library.copies.registerFile(new TextEncoder().encode("p32"), { sourceId: source.id, storage: { mode: "blob", blobKey: "k" } })).copy;
  const { wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 31, width: 1000, height: 1400 });
  const run = await library.runs.startRun({ processor: "llm-extraction" });
  await writeRecords({ library, runId: run.id, regionId: wholePageRegion.id, records: toEvidence(DEATH), addAssertion: (i) => library.assertions.propose(i) });
  const proposed = await library.assertions.listByStatus("proposed");
  date = proposed.find((a) => a.property === "event.date");
  place = proposed.find((a) => a.property === "event.place");
  record = await library.records.getRecord(date.subjectId);
});
const project = () => ({ people: [{ id: "i1", name: "Loti Șfatu", birth: { year: 1804 }, events: [], periods: [], groups: [] }], conclusionEvidence: [] });

describe("a fact from a record (recordFacts)", () => {
  it("Confirm and add Death: the death filled with the day, month and place, the values confirmed and attached (detachable)", async () => {
    const offer = recordFactOffer(project().people[0], { kind: "death", roles: ["deceased"], year: 1866, date, place });
    expect(offer).toMatchObject({ factKind: "death", label: "Death", year: 1866, date: { month: 3, day: 26, calendar: "julian" }, needsConfirm: true });
    const next = await addRecordFact({ library, project: project(), personId: "i1", recordId: record.id, offer });
    expect(next.people[0].death).toMatchObject({ year: 1866, month: 3, day: 26, calendar: "julian", place: place.originalValue, fromRecordId: record.id, assertionIds: [date.id, place.id] });
    expect((await library.assertions.get(date.id)).status).toBe("confirmed");
    expect((await library.assertions.get(place.id)).status).toBe("confirmed");
    expect(detachableIds(next, "i1", "death")).toEqual([date.id, place.id]);
    expect(next.people[0].birth).toEqual({ year: 1804 });
  });

  it("refuses a record whose value was rejected, and a person who is gone", async () => {
    await library.assertions.rejectAssertion(place.id, { decidedBy: "user" });
    const offer = recordFactOffer(project().people[0], { kind: "death", roles: ["deceased"], year: 1866, date, place: await library.assertions.get(place.id) });
    await expect(addRecordFact({ library, project: project(), personId: "i1", recordId: record.id, offer })).rejects.toThrow(/rejected/);
    await expect(addRecordFact({ library, project: project(), personId: "gone", recordId: record.id, offer: { ...offer, assertionIds: [] } })).rejects.toThrow(/no longer exists/);
  });

  it("a new event of the record's kind, and Undo takes off only what the add put on", () => {
    const offer = recordFactOffer(project().people[0], { kind: "census", roles: ["head"], year: 1838, date, place });
    const { project: added, factId } = applyRecordFact(project(), { personId: "i1", recordId: "rec", offer, factId: "ev1" });
    expect(factId).toBe("ev1");
    expect(added.people[0].events).toEqual([expect.objectContaining({ id: "ev1", type: "census", label: "Census", year: 1866, month: 3, day: 26, place: place.originalValue, fromRecordId: "rec", assertionIds: [date.id, place.id] })]);
    expect(added.conclusionEvidence).toHaveLength(2);
    const edited = { ...added, people: added.people.map((p) => ({ ...p, name: "Loti" })) };   // a change made since
    const undone = undoRecordFact(edited, { personId: "i1", factKind: "event", factId: "ev1", assertionIds: offer.assertionIds });
    expect(undone.people[0]).toMatchObject({ name: "Loti", events: [] });
    expect(undone.conclusionEvidence).toEqual([]);
    // a filled birth goes back to what it was
    const noBirth = { ...project(), people: [{ ...project().people[0], birth: { year: null, assertionIds: [] } }] };
    const b = applyRecordFact(noBirth, { personId: "i1", recordId: "rec", offer: { ...offer, factKind: "birth", label: "Birth" } });
    expect(undoRecordFact(b.project, { personId: "i1", factKind: "birth", before: b.before, assertionIds: offer.assertionIds }).people[0].birth).toEqual({ year: null, assertionIds: [] });
  });

  it("I6: automated code may not add facts from records", () => {
    expect(checkUserActionOnly({ "resolve/z.js": "addRecordFact({ library, project })" })).toHaveLength(1);
  });
});
