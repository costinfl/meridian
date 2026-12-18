import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { memoryDeviceStorage } from "./ingestHelpers.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, fuzzyDate, recordsOfPage } from "../evidence/index.js";
import { createPlaceStore } from "../evidence/repositories/placeStore.js";
import { placeNameCore } from "../evidence/domain/placeLink.js";
import { createIdxIndex } from "../archives/idxIndex.js";
import { saveIndexEntries } from "../conclusions/indexRecords.js";
import { withdrawRecord } from "../conclusions/recordWithdrawal.js";
import { dateOfferFor } from "../conclusions/factEvidence.js";
import { putRecordFact } from "../conclusions/recordFacts.js";
import { checkFactDate, factDateFields, formatFactDate, qualifierOf, qualifiedYears, boardQualifiedSpan } from "../models/factDate.js";
import { parseGedcom, exportGedcom, parseGedcomDate, gedcomDate } from "../gedcom.js";
import { personProfiles, factWindow } from "../resolve/profiles.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";
import { createProject } from "../models/project.js";
import ArchivesSection from "../components/evidence/ArchivesSection.jsx";
import { ItemModal } from "../components/ItemModal.jsx";
import { resetNotThis } from "../components/evidence/IndexMatches.jsx";
import { idxFetch } from "./idxFixture.js";

// Small fixes round (reviewer's choices, 2026-12-18): withdrawn index entries, TIFF scans (tiff.test.js),
// "Județul X" places, GEDCOM about / before / after / between dates.
afterEach(() => { cleanup(); resetNotThis(); });

describe("F1: withdrawn Archives index entries", () => {
  it("are listed with their reason, and Restore… brings one back", async () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    const idx = createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch() });
    const { entries } = await idx.search({ name: "Hariton" });
    const { saved } = await saveIndexEntries({ library, storage, entries: entries.filter((e) => e.name === "Ion Hariton" && e.event === "naștere") });
    const [birth] = saved;
    await withdrawRecord({ library, recordId: birth.recordId, reason: "a double of another entry" });
    let project = createProject("P", { people: [] });
    render(<ArchivesSection library={library} storage={storage} project={project} onProjectChange={(fn) => { project = fn(project); }} idx={idx} />);
    const list = await screen.findByTestId("withdrawn-index-entries");
    expect(list.textContent).toMatch(/^Withdrawn index entries \(1\)/);
    const [row] = within(list).getAllByTestId("withdrawn-index-entry");
    expect(row.textContent).toMatch(/Ion Hariton/);
    expect(row.textContent).toMatch(/withdrawn: a double of another entry/);
    fireEvent.click(within(row).getByRole("button", { name: "Restore…" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toMatch(/^Restored: the index entry of Ion Hariton\./));
    expect((await recordsOfPage(library, birth.pageId))[0].record.id).toBe(birth.recordId);
    await waitFor(() => expect(screen.queryByTestId("withdrawn-index-entries")).toBeNull());
  }, 20000);
});

describe("F3: a place named with its kind word is found by its name alone", () => {
  it("'Dolj' finds 'Județul Dolj', 'Săhăteni' finds 'com Săhăteni'; an exact name comes first", async () => {
    const places = createPlaceStore(freshStorage());
    const county = await places.createPlace({ kind: "county" });
    await places.addName({ placeId: county.id, name: "Județul Dolj" });
    const village = await places.createPlace();
    await places.addName({ placeId: village.id, name: "com Săhăteni" });
    expect((await places.findByName("Dolj")).map((p) => p.id)).toEqual([county.id]);
    expect((await places.findByName("Săhăteni")).map((p) => p.id)).toEqual([village.id]);
    expect((await places.findByName("Județul Dolj")).map((p) => p.id)).toEqual([county.id]);
    const town = await places.createPlace();
    await places.addName({ placeId: town.id, name: "Dolj" });
    expect((await places.findByName("Dolj")).map((p) => p.id)).toEqual([town.id, county.id]);
    expect((await places.findByName("judetul Nowhere"))).toEqual([]);
    expect(placeNameCore("judetul dolj")).toBe("dolj");
  });
});

describe("F4: about / before / after / between dates", () => {
  it("are checked, stored and written", () => {
    expect(checkFactDate({ year: "1850", qualifier: "about" }).value).toEqual({ year: 1850, month: null, day: null, calendar: null, qualifier: "about" });
    expect(checkFactDate({ year: "1850", qualifier: "between", yearTo: "1855" }).value).toMatchObject({ qualifier: "between", yearTo: 1855 });
    expect(checkFactDate({ year: "1850", qualifier: "between", yearTo: "1840" }).error).toBe("The last year must be 1850 or later.");
    expect(checkFactDate({ year: "1850", qualifier: "between" }).error).toBe("Type the last year for between.");
    expect(checkFactDate({ year: "1850", qualifier: "exact" }).value).toEqual({ year: 1850, month: null, day: null, calendar: null });
    expect(factDateFields({ year: 1850, qualifier: "after", yearTo: 1855 })).toMatchObject({ qualifier: "after", yearTo: undefined });
    const text = (f) => formatFactDate(f);
    expect(["about", "before", "after", "estimated", "calculated"].map((qualifier) => text({ year: 1850, qualifier })))
      .toEqual(["about 1850", "before 1850", "after 1850", "estimated 1850", "calculated 1850"]);
    expect(text({ year: 1850, qualifier: "between", yearTo: 1855 })).toBe("between 1850 and 1855");
    expect(text({ year: 1850, month: 3, day: 12, calendar: "gregorian", qualifier: "about" })).toBe("about 12 March 1850");
    expect(text({ year: 1850, qualifier: "nonsense" })).toBe("1850");
    expect(qualifierOf({ year: 1850, qualifier: "between", yearTo: 1840 })).toEqual({ qualifier: "about", yearTo: null });   // a broken range reads as about
  });

  it("GEDCOM: ABT, BEF, AFT, BET … AND, EST and CAL are read and written back", () => {
    const cases = { "ABT 1850": "about", "BEF 1850": "before", "AFT 1850": "after", "EST 1850": "estimated", "CAL 1850": "calculated" };
    for (const [ged, qualifier] of Object.entries(cases)) {
      expect(parseGedcomDate(ged)).toEqual({ year: 1850, qualifier });
      expect(gedcomDate(parseGedcomDate(ged))).toBe(ged);
    }
    expect(parseGedcomDate("BET 1850 AND 1855")).toEqual({ year: 1850, qualifier: "between", yearTo: 1855 });
    expect(gedcomDate({ year: 1850, qualifier: "between", yearTo: 1855 })).toBe("BET 1850 AND 1855");
    expect(parseGedcomDate("BEF @#DJULIAN@ 12 MAR 1850")).toEqual({ year: 1850, month: 3, day: 12, calendar: "julian", qualifier: "before" });
    expect(gedcomDate({ year: 1850, month: 3, day: 12, calendar: "julian", qualifier: "before" })).toBe("BEF @#DJULIAN@ 12 MAR 1850");
    expect(parseGedcomDate("BET 1855 AND 1850")).toEqual({ year: 1855 });   // the wrong way round: the year only
    expect(parseGedcomDate("FROM 1850 TO 1860")).toEqual({ year: 1850 });

    const ged = ["0 HEAD", "0 @I1@ INDI", "1 NAME Ana /Pop/", "1 BIRT", "2 DATE ABT 1850", "1 DEAT", "2 DATE BET 1900 AND 1905",
      "1 EVEN Moved", "2 TYPE note", "2 DATE AFT 1880", "0 TRLR"].join("\n");
    const [p] = parseGedcom(ged).people;
    expect(p.birth).toMatchObject({ year: 1850, qualifier: "about" });
    expect(p.death).toMatchObject({ year: 1900, qualifier: "between", yearTo: 1905 });
    expect(p.events[0]).toMatchObject({ year: 1880, qualifier: "after" });
    const back = exportGedcom([{ ...p, birth: { ...p.birth, verified: true }, death: { ...p.death, verified: true }, events: p.events.map((e) => ({ ...e, verified: true })) }], { sources: [] });
    expect(back).toContain("2 DATE ABT 1850");
    expect(back).toContain("2 DATE BET 1900 AND 1905");
    expect(back).toContain("2 DATE AFT 1880");
  });

  it("the editor: Date is, and year for between, the preview; exact clears the qualifier", () => {
    const saved = [];
    const open = (item) => render(<ItemModal descriptor={{ mode: "edit", kind: "birth", laneKey: "p:i1", laneId: "i1", laneIsPerson: true, item }} onSave={(x) => saved.push(x)} onDelete={() => {}} onClose={() => {}} />);
    open({ year: 1850, qualifier: "about" });
    expect(screen.getByLabelText("Date is").value).toBe("about");
    expect(screen.getByTestId("date-preview").textContent).toBe("about 1850");
    fireEvent.change(screen.getByLabelText("Date is"), { target: { value: "between" } });
    fireEvent.change(screen.getByLabelText("And year"), { target: { value: "1855" } });
    expect(screen.getByTestId("date-preview").textContent).toBe("between 1850 and 1855");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved.at(-1).values).toMatchObject({ year: 1850, qualifier: "between", yearTo: 1855 });
    fireEvent.change(screen.getByLabelText("And year"), { target: { value: "1840" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("The last year must be 1850 or later.");
    cleanup();
    open({ year: 1850, qualifier: "before" });
    fireEvent.change(screen.getByLabelText("Date is"), { target: { value: "" } });
    expect(screen.queryByLabelText("And year")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved.at(-1).values).toMatchObject({ year: 1850, qualifier: undefined, yearTo: undefined });
    expect("qualifier" in saved.at(-1).values).toBe(true);   // undefined: taken off the fact
  });

  it("matching windows follow the qualifier", () => {
    const y = (a, b) => [toJdn(a, 1, 1), toJdn(b, 12, 31)];
    expect(factWindow({ year: 1850 })).toEqual(y(1850, 1850));
    expect(factWindow({ year: 1850, qualifier: "about" })).toEqual(y(1845, 1855));
    expect(factWindow({ year: 1850, qualifier: "estimated" })).toEqual(y(1845, 1855));
    expect(factWindow({ year: 1850, qualifier: "before" })).toEqual(y(1800, 1850));
    expect(factWindow({ year: 1850, qualifier: "after" })).toEqual(y(1850, 1900));
    expect(factWindow({ year: 1850, qualifier: "between", yearTo: 1856 })).toEqual(y(1850, 1856));
    const profiles = personProfiles({ people: [
      { id: "a", name: "Ana Pop", birth: { year: 1850, qualifier: "about" }, death: { year: 1900, qualifier: "after" } },
      { id: "b", name: "Ion Pop", death: { year: 1900, qualifier: "before" } },
    ] });
    expect(profiles.get("a")).toMatchObject({ birth: y(1845, 1855), death: y(1900, 1950), birthFrom: "stated" });
    expect(profiles.get("b").death).toEqual(y(1850, 1900));
  });

  it("a record's full date inside a qualified date's years is offered to make it exact (PR #48 review, b)", () => {
    const at = (id, year, month, day, createdAt = "2026-01-01") => ({ id, status: "confirmed", createdAt, normalizedValue: fuzzyDate({ asWritten: "x", year, month, day, calendar: "gregorian" }) });
    const date = at("d1", 1850, 3, 12);
    expect(dateOfferFor({ fact: { year: 1850 }, assertions: [date] })).toMatchObject({ month: 3, day: 12 });
    expect(dateOfferFor({ fact: { year: 1850 }, assertions: [date] }).makesExact).toBeUndefined();
    expect(dateOfferFor({ fact: { year: 1848, qualifier: "about" }, assertions: [date] }))
      .toMatchObject({ year: 1850, month: 3, day: 12, makesExact: true, text: "12 March 1850", factText: "about 1848", assertionId: "d1" });
    expect(dateOfferFor({ fact: { year: 1844, qualifier: "about" }, assertions: [date] })).toBeNull();                  // outside ±5
    expect(dateOfferFor({ fact: { year: 1849, qualifier: "between", yearTo: 1851 }, assertions: [date] })).toMatchObject({ makesExact: true });
    expect(dateOfferFor({ fact: { year: 1849, qualifier: "after" }, assertions: [date] })).toMatchObject({ makesExact: true });
    expect(dateOfferFor({ fact: { year: 1849, qualifier: "before" }, assertions: [date] })).toBeNull();
    expect(dateOfferFor({ fact: { year: 1850, qualifier: "about" }, assertions: [at("m", 1850, 3, null)] })).toBeNull();   // a month alone is not a full date
    expect(dateOfferFor({ fact: { year: 1850, qualifier: "about" }, assertions: [{ ...date, status: "proposed" }] })).toBeNull();
    expect(qualifiedYears({ year: 1850, qualifier: "before" })).toEqual([1800, 1850]);
    expect(qualifiedYears({ year: 1850 })).toBeNull();
    const project = createProject("P", { people: [{ id: "a", name: "Ana", birth: { year: 1850, qualifier: "between", yearTo: 1852 }, events: [], periods: [], groups: [] }] });
    const { project: next } = putRecordFact(project, { personId: "a", recordId: "r1", factKind: "birth", year: 1851, date: { month: 3, day: 2, calendar: "gregorian" } });
    const birth = next.people[0].birth;
    expect(birth).toMatchObject({ year: 1851, month: 3, day: 2 });
    expect(birth).not.toHaveProperty("qualifier");
    expect(birth).not.toHaveProperty("yearTo");
  });

  it("the board's span of a qualified date (PR #48 review, a)", () => {
    expect(boardQualifiedSpan({ year: 1850 })).toBeNull();
    expect(boardQualifiedSpan({ year: 1850, qualifier: "about" })).toEqual({ kind: "about", from: 1845, to: 1856 });
    expect(boardQualifiedSpan({ year: 1850, qualifier: "calculated" })).toEqual({ kind: "about", from: 1845, to: 1856 });
    expect(boardQualifiedSpan({ year: 1850, qualifier: "between", yearTo: 1855 })).toEqual({ kind: "between", from: 1850, to: 1856 });
    expect(boardQualifiedSpan({ year: 1850, qualifier: "before" })).toEqual({ kind: "before", from: 1840, to: 1851 });
    expect(boardQualifiedSpan({ year: 1850, qualifier: "after" })).toEqual({ kind: "after", from: 1850, to: 1861 });
  });
});
