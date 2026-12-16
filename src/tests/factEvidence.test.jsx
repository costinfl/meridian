import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, toEvidence, writeRecords } from "../evidence/index.js";
import { attachAssertionToFact, attachToProject, detachFromProject, detachableIds, detachedEvidenceOf, factEvidence, searchConfirmedEvidence, factRefOf, dateOfferFor, rangeDateOffersFor, yearOnlyOffersFor } from "../conclusions/factEvidence.js";
import FactEvidence from "../components/evidence/FactEvidence.jsx";
import { ItemModal } from "../components/ItemModal.jsx";
import { checkUserActionOnly } from "./archRules.js";

const DEATH = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "extraction", "death-1866.json"), "utf8"));
let storage, library, source, deathDate, nameA;
beforeEach(async () => {
  storage = freshStorage(); library = createEvidenceLibrary(storage);
  source = await library.sources.create({ title: "Registrul stării civile, Craiova, decese 1866", kind: "civil-register" });
  const copy = (await library.copies.registerFile(new TextEncoder().encode("p32"), { sourceId: source.id, storage: { mode: "blob", blobKey: "k" } })).copy;
  const { wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 31, label: "32", width: 1000, height: 1400 });
  const run = await library.runs.startRun({ processor: "llm-extraction" });
  await writeRecords({ library, runId: run.id, regionId: wholePageRegion.id, records: toEvidence(DEATH), addAssertion: (i) => library.assertions.propose(i) });
  const proposed = await library.assertions.listByStatus("proposed");
  deathDate = proposed.find((a) => a.property === "event.date");
  nameA = proposed.find((a) => a.property === "name" && a.originalValue === "Șfatu Loti");
  await library.assertions.confirmAssertion(deathDate.id, { decidedBy: "user" });
  await library.assertions.confirmAssertion(nameA.id, { decidedBy: "user" });
});
afterEach(() => cleanup());

const project = () => ({
  people: [{ id: "i1", name: "Loti Șfatu", birth: { year: 1804, place: "" }, death: { year: 1866, place: "Craiova" }, events: [{ id: "e1", label: "Burial", year: 1866 }], periods: [], groups: [] }],
  conclusionEvidence: [],
});

describe("evidence on timeline facts (P6.T5)", () => {
  it("finds confirmed evidence by any word of a name, with where it was read", async () => {
    expect((await library.records.searchPersonas("loti")).map((p) => p.nameAsWritten)).toEqual(["Șfatu Loti"]);
    expect(await library.records.searchPersonas("sfatu loti")).toHaveLength(1);
    const found = await searchConfirmedEvidence(library, "Loti");
    expect(found.map((f) => f.assertion.property).sort()).toEqual(["event.date", "name"]);   // only the confirmed ones
    const date = found.find((f) => f.assertion.property === "event.date");
    expect(date).toMatchObject({ source: { title: source.title }, page: { pageIndex: 31, label: "32" }, record: { kind: "death" } });
  });

  it("attaches only confirmed evidence, once, to birth/death or a listed fact, with a conclusionEvidence entry", async () => {
    const p1 = await attachAssertionToFact({ library, project: project(), personId: "i1", kind: "death", assertionId: deathDate.id });
    expect(p1.people[0].death).toEqual({ year: 1866, place: "Craiova", assertionIds: [deathDate.id] });   // values untouched
    expect(p1.conclusionEvidence).toEqual([expect.objectContaining({ conclusion: { kind: "fact", id: "i1#death" }, assertionId: deathDate.id, stance: "supports" })]);
    const p2 = attachToProject(p1, { personId: "i1", kind: "death", assertionId: deathDate.id });
    expect(p2.people[0].death.assertionIds).toEqual([deathDate.id]);
    expect(p2.conclusionEvidence).toHaveLength(1);
    const p3 = await attachAssertionToFact({ library, project: p2, personId: "i1", kind: "event", factId: "e1", assertionId: nameA.id });
    expect(p3.people[0].events[0].assertionIds).toEqual([nameA.id]);
    expect(factRefOf("i1", "event", "e1")).toBe("i1#event:e1");

    const stillProposed = (await library.assertions.listByStatus("proposed"))[0];
    await expect(attachAssertionToFact({ library, project: project(), personId: "i1", kind: "death", assertionId: stillProposed.id })).rejects.toThrow(/only confirmed/);
    await expect(attachAssertionToFact({ library, project: project(), personId: "i1", kind: "event", factId: "nope", assertionId: nameA.id })).rejects.toThrow(/no longer exists/);
    expect((await factEvidence(library, p3.people[0].death)).map((x) => x.assertion.id)).toEqual([deathDate.id]);
  });

  it("I6: automated code may not attach evidence to facts", () => {
    expect(checkUserActionOnly({ "extract/y.js": "attachAssertionToFact({ library, project })" })).toHaveLength(1);
    expect(checkUserActionOnly({ "resolve/y.js": "detachFromProject(project, {})" })).toHaveLength(1);
  });

  it("detach (PR #36): off the fact, the entry kept and marked; attach again revives the same entry; own assertions stay", async () => {
    // the death already rests on its own (legacy) assertion "own": not attached with Attach, so never detachable
    const base = { ...project(), people: project().people.map((p) => ({ ...p, death: { ...p.death, assertionIds: ["own"], preferredAssertionId: "own" } })) };
    const p1 = attachToProject(attachToProject(base, { personId: "i1", kind: "death", assertionId: deathDate.id }), { personId: "i1", kind: "death", assertionId: nameA.id });
    expect(detachableIds(p1, "i1", "death")).toEqual([deathDate.id, nameA.id]);
    const p2 = detachFromProject(p1, { personId: "i1", kind: "death", assertionIds: [deathDate.id, "own"], at: "2026-12-16T10:00:00.000Z" });
    expect(p2.people[0].death).toEqual({ year: 1866, place: "Craiova", assertionIds: ["own", nameA.id], preferredAssertionId: "own" });   // values untouched
    expect(p2.conclusionEvidence).toHaveLength(2);
    expect(p2.conclusionEvidence.find((e) => e.assertionId === deathDate.id).detachedAt).toBe("2026-12-16T10:00:00.000Z");
    expect(detachableIds(p2, "i1", "death")).toEqual([nameA.id]);
    expect(detachedEvidenceOf(p2, "i1", "death").map((e) => e.assertionId)).toEqual([deathDate.id]);
    expect(() => detachFromProject(p2, { personId: "i1", kind: "death", assertionIds: ["own"] })).toThrow(/nothing attached/);
    expect(() => detachFromProject(p2, { personId: "i1", kind: "event", factId: "nope", assertionIds: [nameA.id] })).toThrow(/no longer exists/);
    // attached again: the same entry, live, the id back on the fact
    const p3 = attachToProject(p2, { personId: "i1", kind: "death", assertionId: deathDate.id });
    expect(p3.conclusionEvidence).toHaveLength(2);
    expect(p3.conclusionEvidence.find((e) => e.assertionId === deathDate.id)).not.toHaveProperty("detachedAt");
    expect(p3.people[0].death.assertionIds).toEqual(["own", nameA.id, deathDate.id]);
    expect(detachedEvidenceOf(p3, "i1", "death")).toEqual([]);
    // I1: the assertions themselves are not touched
    expect((await library.assertions.get(deathDate.id)).status).toBe("confirmed");
  });

  it("a fact added from a record says where it came from, with Open the record (PR #38 review, a)", async () => {
    const onOpenRecord = vi.fn();
    render(<FactEvidence storage={storage} fact={{ year: 1866, fromRecordId: deathDate.subjectId, assertionIds: [] }} onAttach={async () => {}} onOpenRecord={onOpenRecord} />);
    const origin = await screen.findByTestId("fact-origin", {}, { timeout: 4000 });
    expect(origin.textContent).toMatch(/^Added from the death of 1866 \(la douădieci și șase ale lunii Martie \[1866\]/);
    fireEvent.click(within(origin).getByRole("button", { name: "Open the record" }));
    expect(onOpenRecord).toHaveBeenCalledWith({ copyId: expect.any(String), pageId: expect.any(String), regionId: expect.any(String) });
  });

  it("the Evidence section: Detach, Undo, Detached earlier and Attach again", async () => {
    const onAttach = vi.fn(async () => {}), onDetach = vi.fn(async () => {});
    const fact = { year: 1866, assertionIds: [deathDate.id, nameA.id] };
    const { rerender } = render(<FactEvidence storage={storage} fact={fact} onAttach={onAttach} onDetach={onDetach} detachable={[deathDate.id]} />);
    const box = await screen.findByTestId("fact-evidence");
    await waitFor(() => expect(within(box).getAllByTestId("evidence-row")).toHaveLength(2));
    expect(within(box).getAllByRole("button", { name: /^Detach / })).toHaveLength(1);   // only what was attached with Attach
    fireEvent.click(within(box).getByRole("button", { name: /^Detach date/ }));
    await waitFor(() => expect(within(box).getByTestId("fact-evidence-status").textContent).toMatch(/^Detached\. The fact's own values are unchanged\./));
    expect(onDetach).toHaveBeenCalledWith([deathDate.id]);
    await waitFor(() => expect(within(box).getAllByTestId("evidence-row")).toHaveLength(1));
    fireEvent.click(within(box).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(onAttach).toHaveBeenCalledWith(deathDate.id));
    await waitFor(() => expect(within(box).getAllByTestId("evidence-row")).toHaveLength(2));
    // detached earlier (from the project): collapsed, with Attach again
    rerender(<FactEvidence storage={storage} fact={fact} onAttach={onAttach} onDetach={onDetach} detachable={[]} detached={[{ assertionId: deathDate.id, detachedAt: "2026-12-16T10:00:00.000Z" }]} />);
    const earlier = await within(box).findByTestId("evidence-detached");
    expect(earlier.textContent).toBe("Detached earlier (1)");
    fireEvent.click(within(earlier).getByRole("button", { name: "Detached earlier (1)" }));
    expect(earlier.textContent).toMatch(/detached 2026-12-16/);
    onAttach.mockClear();
    fireEvent.click(within(earlier).getByRole("button", { name: /^Attach again date/ }));
    await waitFor(() => expect(onAttach).toHaveBeenCalledWith(deathDate.id));
  });

  it("the Evidence section searches, attaches and lists", async () => {
    const onAttach = vi.fn(async () => {});
    render(<FactEvidence storage={storage} fact={{ year: 1866 }} defaultQuery="Loti" onAttach={onAttach} />);
    const box = await screen.findByTestId("fact-evidence");
    await within(box).findByText("No evidence attached to this fact yet.");
    fireEvent.click(within(box).getByRole("button", { name: "Attach evidence…" }));
    const results = await within(box).findByTestId("evidence-results");
    expect(results.textContent).toMatch(/Registrul stării civile, Craiova, decese 1866, page 32 \(32\)/);
    fireEvent.click(within(results).getByRole("button", { name: /^Attach date/ }));
    await waitFor(() => expect(within(box).getByTestId("fact-evidence-status").textContent).toMatch(/Attached/));
    expect(onAttach).toHaveBeenCalledWith(deathDate.id);
    await waitFor(() => expect(within(box).getAllByTestId("evidence-row")[0].textContent).toMatch(/death record · date/));
  });

  it("the item editor shows the Evidence section only when the evidence layer is on", async () => {
    const descriptor = { mode: "edit", kind: "death", laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item: { year: 1866, place: "Craiova", assertionIds: [deathDate.id] } };
    const { unmount } = render(<ItemModal descriptor={descriptor} storage={storage} onSave={() => {}} onDelete={() => {}} onClose={() => {}} />);
    expect(screen.queryByTestId("fact-evidence")).toBeNull();
    unmount();
    const onAttach = vi.fn(async () => {});
    render(<ItemModal descriptor={descriptor} storage={storage} onSave={() => {}} onDelete={() => {}} onClose={() => {}} evidence={{ onAttach, defaultQuery: "Loti" }} />);
    const box = await screen.findByTestId("fact-evidence", {}, { timeout: 4000 });
    await waitFor(() => expect(within(box).getAllByTestId("evidence-row")).toHaveLength(1));
    expect(within(box).getByRole("button", { name: "Attach evidence…" })).toBeTruthy();
  });
});

describe("Use the record's date (reviewer decision, 2026-12-15)", () => {
  it("offers the day of an attached confirmed record in the same year, not another year, not when the fact has it", async () => {
    const date = await library.assertions.get(deathDate.id);                    // 26 March 1866, Julian
    expect(dateOfferFor({ fact: { year: 1866 }, assertions: [date] })).toMatchObject({ year: 1866, month: 3, day: 26, calendar: "julian", text: "26 March 1866 (Julian) = 7 April 1866 (Gregorian)", assertionId: deathDate.id });
    expect(dateOfferFor({ fact: { year: 1866, month: 3, calendar: "julian" }, assertions: [date] })).toMatchObject({ day: 26 });   // adds the day
    expect(dateOfferFor({ fact: { year: 1867 }, assertions: [date] })).toBeNull();
    expect(dateOfferFor({ fact: { year: 1866, month: 3, day: 26, calendar: "julian" }, assertions: [date] })).toBeNull();
    expect(dateOfferFor({ fact: { year: 1866 }, assertions: [{ ...date, status: "proposed" }] })).toBeNull();
  });

  it("Go back to the year only (PR #36 review, a): when the fact's day came from a detached record no attached one gives", async () => {
    const date = await library.assertions.get(deathDate.id);                    // 26 March 1866, Julian
    const fact = { year: 1866, month: 3, day: 26, calendar: "julian" };
    expect(yearOnlyOffersFor({ item: fact, detached: [date] })).toEqual([{ which: null, year: 1866, text: "26 March 1866 (Julian) = 7 April 1866 (Gregorian)" }]);
    expect(yearOnlyOffersFor({ item: fact, detached: [date], attached: [date] })).toEqual([]);           // still given by an attached one
    expect(yearOnlyOffersFor({ item: { year: 1866 }, detached: [date] })).toEqual([]);                  // already the year only
    expect(yearOnlyOffersFor({ item: { ...fact, day: 25 }, detached: [date] })).toEqual([]);            // typed by hand, not the record's
    const role = { start: 1866, startMonth: 3, startDay: 26, startCalendar: "julian", end: 1870 };
    expect(yearOnlyOffersFor({ item: role, range: true, detached: [date] }).map((o) => o.which)).toEqual(["start"]);
    // the editor: the offer, and the click saves the year only
    const onUseDate = vi.fn();
    render(<FactEvidence storage={storage} fact={{ ...fact, assertionIds: [] }} onAttach={async () => {}} onDetach={async () => {}} onUseDate={onUseDate}
      detached={[{ assertionId: deathDate.id, detachedAt: "2026-12-16T10:00:00.000Z" }]} />);
    const offer = await screen.findByTestId("year-only-offer", {}, { timeout: 4000 });
    expect(offer.textContent).toMatch(/^The date 26 March 1866 \(Julian\).* came from a record you detached\./);
    fireEvent.click(within(offer).getByRole("button", { name: "Go back to the year only" }));
    expect(onUseDate).toHaveBeenCalledWith({ year: 1866, month: null, day: null, calendar: null });
  });

  it("the item editor shows the offer; the click saves the record's day and month on the fact", async () => {
    const descriptor = { mode: "edit", kind: "death", id: undefined, laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item: { year: 1866, place: "Craiova", assertionIds: [deathDate.id] } };
    const onSave = vi.fn();
    render(<ItemModal descriptor={descriptor} storage={storage} onSave={onSave} onDelete={() => {}} onClose={() => {}} evidence={{ onAttach: async () => {}, defaultQuery: "Loti" }} />);
    const offer = await screen.findByTestId("date-offer", {}, { timeout: 4000 });
    expect(offer.textContent).toContain("26 March 1866 (Julian) = 7 April 1866 (Gregorian)");
    fireEvent.click(within(offer).getByRole("button", { name: "Use the record's date" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ kind: "death", mode: "edit", laneId: "i1", values: expect.objectContaining({ year: 1866, month: 3, day: 26, calendar: "julian" }) }));
  });
});

describe("Use the record's date for a role's or group's start or end (PR #29 review, b)", () => {
  it("offers the record's day for the end whose year it falls in, never one that puts the start after the end", async () => {
    const date = await library.assertions.get(deathDate.id);                    // 26 March 1866, Julian
    const offers = (item) => rangeDateOffersFor({ item, assertions: [date] }).map((o) => `${o.which} ${o.text}`);
    expect(offers({ start: 1866, end: 1870 })).toEqual(["start 26 March 1866 (Julian) = 7 April 1866 (Gregorian)"]);
    expect(offers({ start: 1860, end: 1866 })).toEqual(["end 26 March 1866 (Julian) = 7 April 1866 (Gregorian)"]);
    expect(offers({ start: 1866, end: 1866 })).toEqual(["end 26 March 1866 (Julian) = 7 April 1866 (Gregorian)"]);   // as a start it would come after an end at the start of 1866
    expect(offers({ start: 1866, end: 1866, endMonth: 12, endCalendar: "julian" }).map((o) => o.split(" ")[0])).toEqual(["start", "end"]);
    expect(offers({ start: 1860, end: 1866, endMonth: 3, endDay: 26, endCalendar: "julian" })).toEqual([]);   // already its date
    expect(offers({ start: 1850, end: 1860 })).toEqual([]);
  });

  it("the role editor shows the offer; the click saves the day and month on that end only", async () => {
    const descriptor = { mode: "edit", kind: "period", id: "r1", laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item: { id: "r1", start: 1860, end: 1866, label: "Clerk", assertionIds: [deathDate.id] } };
    const onSave = vi.fn();
    render(<ItemModal descriptor={descriptor} storage={storage} onSave={onSave} onDelete={() => {}} onClose={() => {}} evidence={{ onAttach: async () => {}, defaultQuery: "Loti" }} />);
    const offer = await screen.findByTestId("date-offer", {}, { timeout: 4000 });
    expect(offer.textContent).toContain("26 March 1866 (Julian) = 7 April 1866 (Gregorian)");
    expect(within(offer).queryByRole("button", { name: "Use it for the start" })).toBeNull();
    fireEvent.click(within(offer).getByRole("button", { name: "Use it for the end" }));
    const call = onSave.mock.calls[0][0];
    expect(call).toMatchObject({ kind: "period", mode: "edit", id: "r1", laneId: "i1", values: { end: 1866, endMonth: 3, endDay: 26, endCalendar: "julian" } });
    expect(Object.keys(call.values).sort()).toEqual(["end", "endCalendar", "endDay", "endMonth"]);
  });
});

describe("the date fields of the item editor", () => {
  const open = (onSave, item = { year: 1850, place: "Ploiești" }) => render(<ItemModal descriptor={{ mode: "edit", kind: "birth", laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item }} storage={storage} onSave={onSave} onDelete={() => {}} onClose={() => {}} />);

  it("a day and month are saved with the calendar guessed from the year, and previewed in both calendars", () => {
    const onSave = vi.fn();
    open(onSave);
    fireEvent.change(screen.getByLabelText("Month"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "12" } });
    expect(screen.getByLabelText("Calendar").value).toBe("julian");
    expect(screen.getByTestId("date-preview").textContent).toBe("12 March 1850 (Julian) = 24 March 1850 (Gregorian)");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave.mock.calls[0][0].values).toMatchObject({ year: 1850, month: 3, day: 12, calendar: "julian", place: "Ploiești" });
  });

  it("a day that does not exist is refused with a message; clearing the month clears the day", () => {
    const onSave = vi.fn();
    open(onSave, { year: 1850, month: 4, day: 2, calendar: "gregorian", place: "" });
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "31" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("April 1850 has no day 31 in the Gregorian calendar.");
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Month"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const v = onSave.mock.calls[0][0].values;
    expect(v.year).toBe(1850);
    expect(v.month).toBeUndefined();
    expect(v.calendar).toBeUndefined();
  });
});
