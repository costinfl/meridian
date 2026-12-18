import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { memoryDeviceStorage } from "./ingestHelpers.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, recordsOfPage, scanLinks, linkIndexEntry, unlinkIndexEntry, fuzzyDate } from "../evidence/index.js";
import { createIdxIndex } from "../archives/idxIndex.js";
import { saveIndexEntries } from "../conclusions/indexRecords.js";
import { pageFits, pageIndexScans, indexEntryRecords, scanCandidates, trailingNumber, scanOfIndexRecord, scanAgreement, confirmFromScan, correctFromScan } from "../conclusions/indexScans.js";
import { withdrawalEffects, withdrawRecord, restorable, restoreRecord } from "../conclusions/recordWithdrawal.js";
import { personaProfiles } from "../resolve/profiles.js";
import { ScanSuggestions, InIndex, ScanAgreement, resetScanNotNow } from "../components/evidence/ScanLink.jsx";
import ArchivesSection from "../components/evidence/ArchivesSection.jsx";
import { idxFetch } from "./idxFixture.js";

// Archives indexes, part B: an index entry linked to the record read from its scan (reviewer's choice, 2026-12-17)
const IMAGE = "PH-FD-00006-209-1866(PR5)_0107.TIFF";

async function setup({ fileName = "PH-FD-00006-209-1866(PR5)_0107.jpg", pageCount = 1, sourceId = null } = {}) {
  const storage = memoryDeviceStorage(freshStorage());
  const library = createEvidenceLibrary(storage);
  const idx = createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch() });
  const { entries } = await idx.search({ name: "Hariton" });
  const birth = entries.find((e) => e.event === "naștere");
  const { saved: [index] } = await saveIndexEntries({ library, storage, entries: [birth] });
  // the scan of the register page, with the birth read from it (the child and the father)
  const copy = (await library.copies.registerFile(new TextEncoder().encode(fileName), { fileName, sourceId, pageCount, storage: { mode: "blob", blobKey: fileName } })).copy;
  const { page, wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, width: 1000, height: 1400 });
  const box = await library.pages.addRegion({ pageId: page.id, parentRegionId: wholePageRegion.id, box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.4 }, kind: "block", label: "Entry 12" });
  const run = await library.runs.startRun({ processor: "manual" });
  const event = fuzzyDate({ asWritten: "26 martie 1866", year: 1866, month: 3, day: 26, calendar: "julian" });
  const read = await library.records.createRecord({ kind: "birth", regionIds: [box.id], runId: run.id, event, personas: [{ nameAsWritten: "Ion", role: "child" }, { nameAsWritten: "Gheorghe Hariton", role: "father" }] });
  const other = await library.records.createRecord({ kind: "death", regionIds: [box.id], runId: run.id, personas: [{ nameAsWritten: "Maria Ionescu", role: "deceased" }] });
  const items = await recordsOfPage(library, page.id);
  return { storage, library, idx, birth, index, copy, page, box, read, other, items };
}

afterEach(() => { cleanup(); resetScanNotNow(); });

describe("which page is the scan of an index entry", () => {
  const entry = { image: IMAGE, imageNo: 107, call: "PH-F-00006-209-1866(PR5)", sourceId: "s1" };
  const page = { pageIndex: 0 };
  it("the file is the image the index cites", () => {
    expect(pageFits(entry, { fileName: "PH-FD-00006-209-1866(PR5)_0107.jpg" }, page)).toBe("the file is the image the index cites");
    expect(pageFits(entry, { fileName: "ph-fd-00006-209-1866(pr5)_0107.png" }, page)).toBe("the file is the image the index cites");
  });
  it("the same register (source or call number) at the image's number; a file of several pages by its page number", () => {
    expect(pageFits(entry, { fileName: "scan_107.jpg", sourceId: "s1" }, page)).toBe("same register, image 107");
    expect(pageFits(entry, { fileName: "scan_108.jpg", sourceId: "s1" }, page)).toBeNull();
    expect(pageFits(entry, { fileName: "PH-F-00006-209-1866(PR5) img 107.jpg" }, page)).toBe("same register, image 107");
    expect(pageFits(entry, { fileName: "register.pdf", sourceId: "s1", pageCount: 200 }, { pageIndex: 106 })).toBe("same register, image 107");
    expect(pageFits(entry, { fileName: "register.pdf", sourceId: "s1", pageCount: 200 }, { pageIndex: 7 })).toBeNull();
  });
  it("another register's page with the same number, or an index copy, is not", () => {
    expect(pageFits(entry, { fileName: "IMG_0107.jpg" }, page)).toBeNull();
    expect(pageFits(entry, { fileName: "x.json", mimeType: "application/vnd.meridian.idx-entry+json", sourceId: "s1" }, page)).toBeNull();
    expect(trailingNumber("a_0107.TIFF")).toBe(107);
  });
});

describe("the scan link", () => {
  it("the page suggests the entry; its records of the same kind and name first", async () => {
    const { library, page, items, index, read } = await setup();
    const [rec] = await indexEntryRecords(library);
    expect(rec).toMatchObject({ recordId: index.recordId, act: "N-12", image: IMAGE, imageNo: 107, kind: "birth", name: "Ion Hariton", call: "PH-F-00006-209-1866(PR5)" });
    const { suggestions, linked } = await pageIndexScans(library, page);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].why).toBe("the file is the image the index cites");
    expect(suggestions[0].candidates.map((c) => [c.item.record.id, c.why])).toEqual([[read.record.id, "same kind and name"], [expect.any(String), "on this page"]]);
    expect(linked.size).toBe(0);
    expect(scanCandidates(rec, items)[0].item.record.id).toBe(read.record.id);
  });

  it("Link writes one confirmed user assertion on the index record; Unlink supersedes it; hidden from the values", async () => {
    const { library, page, index, read } = await setup();
    const a = await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    expect(a).toMatchObject({ property: "indexEntryOf", status: "confirmed", agent: "manual", subjectId: index.recordId, normalizedValue: { recordId: read.record.id }, citationRegionId: index.regionId });
    expect(await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id })).toMatchObject({ id: a.id });   // the same again: nothing new
    expect((await scanLinks(library)).scanOf.get(index.recordId)).toBe(read.record.id);
    const after = await pageIndexScans(library, page);
    expect(after.suggestions).toEqual([]);
    expect(after.linked.get(read.record.id).map((e) => e.recordId)).toEqual([index.recordId]);
    expect(await scanOfIndexRecord(library, index.recordId)).toMatchObject({ recordId: read.record.id, pageId: page.id, label: "birth · 1866 · Ion" });
    const [indexItem] = await recordsOfPage(library, index.pageId);
    expect(indexItem.counts).toEqual({ proposed: 3, confirmed: 0, rejected: 0 });   // the link is not a value to review
    await unlinkIndexEntry({ library, indexRecordId: index.recordId });
    expect((await scanLinks(library)).scanOf.size).toBe(0);
    expect((await pageIndexScans(library, page)).suggestions).toHaveLength(1);
    await expect(linkIndexEntry({ library, indexRecordId: index.recordId, recordId: index.recordId })).rejects.toThrow(/its own scan/);
  });

  it("Matches reads the two together: the index's person borrows the scan record's birth and father", async () => {
    const { library, index, read } = await setup();
    const before = personaProfiles(await library.searchIndex.snapshot()).get(index.personaId);
    expect(before.relatives).toEqual([]);
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const prof = personaProfiles(await library.searchIndex.snapshot()).get(index.personaId);
    expect(prof.scanOf).toBe(read.personas.find((p) => p.role === "child").id);
    expect(prof.relatives.map((r) => [r.relation, r.name])).toEqual([["father", "Gheorghe Hariton"]]);
  });

  it("withdrawing either record ends the link; Restore offers it back", async () => {
    const { library, index, read } = await setup();
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const fx = await withdrawalEffects({ library, recordId: read.record.id });
    expect(fx.scans).toEqual([{ indexRecordId: index.recordId, recordId: read.record.id, label: "birth · 1866 · Ion Hariton", role: "index" }]);
    await withdrawRecord({ library, recordId: read.record.id });
    expect((await scanLinks(library)).scanOf.size).toBe(0);
    const offer = await restorable({ library, recordId: read.record.id });
    expect(offer.scans.map((x) => x.line)).toEqual(["The link of the Archives index entry birth · 1866 · Ion Hariton to this record"]);
    const { brought } = await restoreRecord({ library, recordId: read.record.id, bringBack: offer.scans.map((x) => x.key) });
    expect(brought.scans).toBe(1);
    expect((await scanLinks(library)).scanOf.get(index.recordId)).toBe(read.record.id);
    // the index record withdrawn: the same, from its side
    expect((await withdrawalEffects({ library, recordId: index.recordId })).scans).toEqual([{ indexRecordId: index.recordId, recordId: read.record.id, label: "birth · 1866 · Ion", role: "scan" }]);
    await withdrawRecord({ library, recordId: index.recordId });
    expect((await scanLinks(library)).scanOf.size).toBe(0);
    expect((await restorable({ library, recordId: index.recordId })).scans.map((x) => x.line)).toEqual(["Its link, as an Archives index entry, to its scan birth · 1866 · Ion"]);
  });
});

describe("the scan link on the page and on the entry", () => {
  it("Index entry: …: link it to a record on this page? Link; then In the Archives index, Unlink", async () => {
    const { library, page, read } = await setup();
    const done = [];
    const { suggestions } = await pageIndexScans(library, page);
    render(<ScanSuggestions library={library} suggestions={suggestions} onDone={(m) => done.push(m)} />);
    const box = screen.getByTestId("scan-suggestions");
    expect(box.textContent).toMatch(/Index entry: birth · 1866 · Ion Hariton, act N-12, image PH-FD-00006-209-1866\(PR5\)_0107\.TIFF \(the file is the image the index cites\): link it to a record on this page\?/);
    expect(within(box).getByRole("combobox").value).toBe(read.record.id);
    fireEvent.click(within(box).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(done).toEqual([expect.stringMatching(/^Linked: the birth record of Ion is the Archives index entry Ion Hariton \(act N-12\)\. Matches reads the two together\.$/)]));
    cleanup();
    const { linked } = await pageIndexScans(library, page);
    render(<InIndex library={library} entries={linked.get(read.record.id)} onDone={(m) => done.push(m)} />);
    expect(screen.getByTestId("in-index").textContent).toMatch(/^In the Archives index: birth · 1866 · Ion Hariton, act N-12/);
    fireEvent.click(screen.getByRole("button", { name: "Unlink" }));
    await waitFor(() => expect(done[1]).toMatch(/^Unlinked/));
    expect((await scanLinks(library)).scanOf.size).toBe(0);
  });

  it("Not now hides the suggestion; with no record yet it says to enter one", async () => {
    const { library, page } = await setup();
    const { suggestions } = await pageIndexScans(library, page);
    const done = [];
    const { rerender } = render(<ScanSuggestions library={library} suggestions={[{ ...suggestions[0], candidates: [] }]} onDone={(m) => done.push(m)} />);
    expect(screen.getByTestId("scan-suggestion").textContent).toMatch(/Draw its box and enter its record, then link them here\./);
    // a record entered while the suggestion is shown: it is offered at once, and Link works (seen in the real browser)
    rerender(<ScanSuggestions library={library} suggestions={suggestions} onDone={(m) => done.push(m)} />);
    expect(screen.getByRole("combobox").value).toBe(suggestions[0].candidates[0].item.record.id);
    expect(screen.getByRole("button", { name: "Link" }).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    rerender(<ScanSuggestions library={library} suggestions={suggestions} onDone={(m) => done.push(m)} />);
    expect(screen.queryByTestId("scan-suggestions")).toBeNull();
  });

  it("the saved entry shows its scan, with Show page", async () => {
    const { storage, library, idx, index, read, page } = await setup();
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const opened = [];
    render(<ArchivesSection library={library} storage={storage} idx={idx} openCopyId={index.copyId} onOpenRecord={(r) => opened.push(r)} />);
    const scan = await screen.findByTestId("idx-scan");
    expect(scan.textContent).toMatch(/^Scan: the birth · 1866 · Ion, read from the register page\./);
    fireEvent.click(within(scan).getByRole("button", { name: "Show page" }));
    expect(opened).toEqual([{ copyId: page.copyId, pageId: page.id, regionId: read.record.regionIds[0] }]);
  });
});

describe("values from the scan (polish, 2026-12-18)", () => {
  const values = async (library, index) => {
    const [item] = await recordsOfPage(library, index.pageId);
    return Object.fromEntries([...item.recordAssertions, ...item.personas.flatMap((p) => p.assertions)].filter((a) => a.property !== "indexEntryOf").map((a) => [a.property, a.status]));
  };

  it("the scan agrees on the name (the child, Ion) and the date; a place it says otherwise is listed; Confirm confirms the agreeing ones", async () => {
    const { library, index, read, box } = await setup();
    expect(await scanAgreement(library, index.recordId)).toBeNull();   // not linked yet
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const run = await library.runs.startRun({ processor: "manual" });
    await library.assertions.propose({ subjectType: "record", subjectId: read.record.id, property: "event.place", originalValue: "Mizil", runId: run.id, citation: { regionId: box.id } });
    const a = await scanAgreement(library, index.recordId);
    expect(a.agree.map((x) => [x.label, x.scanValue])).toEqual(expect.arrayContaining([["name", "Ion"], ["date", "26 martie 1866"]]));
    expect(a.agree).toHaveLength(2);
    expect(a.differ.map((x) => [x.label, x.scanValue, x.assertion.originalValue])).toEqual([["place", "Mizil", "Ploiești"]]);
    expect(await confirmFromScan({ library, indexRecordId: index.recordId, assertionIds: a.agree.map((x) => x.assertion.id) })).toBe(2);
    expect(await values(library, index)).toEqual({ name: "confirmed", "event.date": "confirmed", "event.place": "proposed" });
    expect((await scanAgreement(library, index.recordId)).agree).toEqual([]);
  });

  it("a value that no longer agrees, or one not asked for, is not confirmed", async () => {
    const { library, index, read } = await setup();
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const a = await scanAgreement(library, index.recordId);
    const date = a.agree.find((x) => x.label === "date").assertion;
    await library.assertions.rejectAssertion(date.id, { decidedBy: "user" });   // decided meanwhile
    expect(await confirmFromScan({ library, indexRecordId: index.recordId, assertionIds: [date.id] })).toBe(0);
    expect(await values(library, index)).toEqual({ name: "proposed", "event.date": "rejected", "event.place": "proposed" });
    await unlinkIndexEntry({ library, indexRecordId: index.recordId });
    await expect(confirmFromScan({ library, indexRecordId: index.recordId, assertionIds: [] })).rejects.toThrow(/not linked/);
  });

  it("the offer on the page's record and on the entry: The scan agrees on the entry's name and date · Confirm 2 values", async () => {
    const { storage, library, idx, index, read, page } = await setup();
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const done = [];
    const { linked } = await pageIndexScans(library, page);
    render(<InIndex library={library} entries={linked.get(read.record.id)} onDone={(m) => done.push(m)} />);
    const offer = await screen.findByTestId("scan-agreement");
    expect(offer.textContent).toMatch(/^The scan agrees on the entry's (name and date|date and name)\.Confirm 2 values$/);
    cleanup();
    render(<ArchivesSection library={library} storage={storage} idx={idx} openCopyId={index.copyId} />);
    const onEntry = await screen.findByTestId("scan-agreement");
    fireEvent.click(within(onEntry).getByRole("button", { name: "Confirm 2 values" }));
    await waitFor(() => expect(screen.getByTestId("idx-entry-status").textContent).toBe("Confirmed 2 values of the index entry: the scan agrees."));
    await waitFor(() => expect(screen.queryByTestId("scan-agreement")).toBeNull());   // nothing left to decide from the scan
    expect(await values(library, index)).toEqual({ name: "confirmed", "event.date": "confirmed", "event.place": "proposed" });
  });
});

describe("the scan's value where they differ (PR #46 review, b)", () => {
  it("Use the scan's place: a confirmed correction citing the scan, the index's value kept superseded; checked again", async () => {
    const { library, index, read, box } = await setup();
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const run = await library.runs.startRun({ processor: "manual" });
    await library.assertions.propose({ subjectType: "record", subjectId: read.record.id, property: "event.place", originalValue: "Mizil", runId: run.id, citation: { regionId: box.id } });
    const { differ: [d] } = await scanAgreement(library, index.recordId);
    const a = await correctFromScan({ library, indexRecordId: index.recordId, assertionId: d.assertion.id });
    expect(a).toMatchObject({ property: "event.place", originalValue: "Mizil", supersedesId: d.assertion.id, status: "confirmed", subjectId: d.assertion.subjectId });
    expect(a.citation.regionId).toBe(box.id);
    const now = await scanAgreement(library, index.recordId);
    expect(now.differ).toEqual([]);
    expect(now.agree.map((x) => x.label).sort()).toEqual(["date", "name"]);   // the correction is not proposed: nothing more to confirm about the place
    await expect(correctFromScan({ library, indexRecordId: index.recordId, assertionId: d.assertion.id })).rejects.toThrow(/no longer differs/);
  });

  it("the button on the entry", async () => {
    const { storage, library, idx, index, read, box } = await setup();
    await linkIndexEntry({ library, indexRecordId: index.recordId, recordId: read.record.id });
    const run = await library.runs.startRun({ processor: "manual" });
    await library.assertions.propose({ subjectType: "record", subjectId: read.record.id, property: "event.place", originalValue: "Mizil", runId: run.id, citation: { regionId: box.id } });
    render(<ArchivesSection library={library} storage={storage} idx={idx} openCopyId={index.copyId} />);
    const line = await screen.findByTestId("scan-differs");
    expect(line.textContent).toBe("The scan says place Mizil; the index, Ploiești.Use the scan's place");
    fireEvent.click(within(line).getByRole("button", { name: "Use the scan's place" }));
    await waitFor(() => expect(screen.getByTestId("idx-entry-status").textContent).toBe("The index entry's place is now the scan's: Mizil (the index's value is kept, superseded)."));
    await waitFor(() => expect(screen.queryByTestId("scan-differs")).toBeNull());
  });
});
