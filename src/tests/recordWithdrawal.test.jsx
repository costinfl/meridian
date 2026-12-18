import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { memoryDeviceStorage, fakeFile, fixtureBytes } from "./ingestHelpers.js";
import { openReview } from "./workspaceHelpers.js";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import ReviewSection from "../components/evidence/ReviewSection.jsx";
import fs from "node:fs";
import path from "node:path";
import { freshStorage } from "./evidenceHelpers.js";
import {
  createEvidenceLibrary, toEvidence, writeRecords, fuzzyDate, recordsOfPage, withdrawnOfPage, duplicatesOnPage, withdrawnRecordIds,
  recordsToReview, linkNote, noteLinks, markWithdrawn,
} from "../evidence/index.js";
import { rebuildIndex, updateIndex } from "../search/index.js";
import { withdrawalEffects, withdrawRecord, restoreRecord, restorable } from "../conclusions/recordWithdrawal.js";
import { RestoreAsk } from "../components/evidence/WithdrawRecord.jsx";
import { attachToProject } from "../conclusions/factEvidence.js";
import { addLink, decideLink, currentLinks } from "../conclusions/personaLinks.js";
import { personRecordsFor } from "../conclusions/personRecords.js";
import { createProject } from "../models/project.js";

// Withdraw a record (reviewer's choices, 2026-12-17)
const DEATH = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "extraction", "death-1866.json"), "utf8"));

async function fixture() {
  const library = createEvidenceLibrary(freshStorage());
  const copy = (await library.copies.registerFile(new TextEncoder().encode("w"), { fileName: "w.png", storage: { mode: "blob", blobKey: "w" } })).copy;
  const { page, wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, width: 1000, height: 1400 });
  const box = await library.pages.addRegion({ pageId: page.id, parentRegionId: wholePageRegion.id, box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.4 }, kind: "block", label: "Entry 1" });
  const readDeath = async () => {
    const run = await library.runs.startRun({ processor: "llm-extraction" });
    await writeRecords({ library, runId: run.id, regionId: box.id, records: toEvidence(DEATH), addAssertion: (i) => library.assertions.propose(i) });
  };
  await readDeath();
  const [item] = await recordsOfPage(library, page.id);
  return { library, copy, page, box, item, readDeath };
}

describe("the withdrawal mark", () => {
  it("withdrawn and restored: the newest mark counts; the record leaves the page, To review and the snapshot", async () => {
    const { library, page, item } = await fixture();
    const id = item.record.id;
    expect((await recordsToReview(library)).map((r) => r.id)).toEqual([id]);
    await markWithdrawn({ library, recordId: id, reason: "read twice" });
    await expect(markWithdrawn({ library, recordId: id })).rejects.toThrow(/withdrawn already/);
    expect(await recordsOfPage(library, page.id)).toEqual([]);
    const [w] = await withdrawnOfPage(library, page.id);
    expect(w.record.id).toBe(id);
    expect(w.withdrawal.normalizedValue).toEqual({ withdrawn: true, reason: "read twice", ended: { links: [], facts: [], notes: [] } });
    expect(await recordsToReview(library)).toEqual([]);
    const snap = await library.searchIndex.snapshot();
    expect(snap.records).toEqual([]);
    expect(snap.personas).toEqual([]);
    expect(snap.assertions.every((a) => a.property === "withdrawn")).toBe(true);   // only the mark stays
    const all = await library.searchIndex.snapshot({ includeWithdrawn: true });
    expect(all.records.map((r) => r.id)).toEqual([id]);
    expect(withdrawnRecordIds(all.assertions)).toEqual(new Set([id]));
    await restoreRecord({ library, recordId: id });
    expect(withdrawnRecordIds((await library.searchIndex.snapshot({ includeWithdrawn: true })).assertions)).toEqual(new Set());
    expect((await recordsOfPage(library, page.id)).map((i) => i.record.id)).toEqual([id]);
    expect(await withdrawnOfPage(library, page.id)).toEqual([]);
    expect((await recordsOfPage(library, page.id))[0].counts.confirmed).toBe(0);   // the marks are not values
  });

  it("search: not found once withdrawn, found again after Restore (the incremental update)", async () => {
    const { library, item } = await fixture();
    let state = await rebuildIndex(library);
    const found = () => state.index.search("Loti", { prefix: true }).length;
    expect(found()).toBe(1);
    await markWithdrawn({ library, recordId: item.record.id });
    state = (await updateIndex(library, state)).state;
    expect(found()).toBe(0);
    await restoreRecord({ library, recordId: item.record.id });
    state = (await updateIndex(library, state)).state;
    expect(found()).toBe(1);
  });
});

describe("withdrawRecord: what it ends, shown first", () => {
  async function inUse() {
    const f = await fixture();
    const { library, item } = f;
    const loti = item.personas.find((p) => p.persona.role === "deceased").persona;
    const witness = item.personas.find((p) => p.persona.role !== "deceased").persona;
    const p1 = { id: "p1", name: "Șfatu Loti", events: [], periods: [], groups: [] }, p2 = { id: "p2", name: "Alecsandru Drăgoiescu", events: [], periods: [], groups: [] };
    let project = createProject("P", { people: [p1, p2] });
    // an accepted link and a waiting one
    const a = addLink(project, { personId: p1.id, personaId: loti.id }); project = decideLink(a.project, a.link.id, "accepted", { decidedBy: "user" }).project;
    project = addLink(project, { personId: p2.id, personaId: witness.id, method: "matching" }).project;
    // the death date, confirmed and attached to her death
    const date = item.recordAssertions.find((x) => x.property === "event.date");
    await library.assertions.confirmAssertion(date.id, { decidedBy: "user" });
    project = { ...project, people: project.people.map((p) => (p.id === p1.id ? { ...p, death: { ...(p.death ?? {}), year: 1866, assertionIds: [] } } : p)) };
    project = attachToProject(project, { personId: p1.id, kind: "death", assertionId: date.id });
    // a stamp linked to this entry
    const run = await library.runs.startRun({ processor: "manual" });
    const note = await library.records.createRecord({ kind: "marriage", regionIds: [f.box.id], runId: run.id, event: fuzzyDate({ year: 1870, calendar: "julian" }), personas: [{ nameAsWritten: "Loti", role: "subject" }] });
    await linkNote({ library, noteRecordId: note.record.id, entryRecordId: item.record.id });
    return { ...f, project, p1, p2, date, note };
  }

  it("lists the links, the facts and the note links; withdrawing ends them and keeps the facts; Restore brings back only the record", async () => {
    const { library, project, item, p1, date, note } = await inUse();
    const fx = await withdrawalEffects({ library, project, recordId: item.record.id });
    expect(fx.label).toBe("death · 1866 · Șfatu Loti");
    expect(fx.links.map((l) => [l.personName, l.link.status])).toEqual([["Șfatu Loti", "accepted"], ["Alecsandru Drăgoiescu", "candidate"]]);
    expect(fx.facts).toEqual([{ personId: p1.id, kind: "death", factId: null, label: "Șfatu Loti's death", assertionIds: [date.id], stances: { [date.id]: "supports" } }]);
    expect(fx.notes).toEqual([{ recordId: note.record.id, label: "marriage · 1870 · Loti", role: "note", noteRecordId: note.record.id, entryRecordId: item.record.id, notePersonaId: null, entryPersonaId: null }]);
    expect(fx).toMatchObject({ confirmed: 1 });
    expect(fx.proposed).toBeGreaterThan(10);

    const { project: next } = await withdrawRecord({ library, project, recordId: item.record.id, reason: "read twice" });
    const personaIds = new Set(item.personas.map((p) => p.persona.id));
    expect(currentLinks(next).filter((l) => personaIds.has(l.personaId)).map((l) => [l.status, l.rationale])).toEqual([["rejected", "Record withdrawn"], ["rejected", "Record withdrawn"]]);
    const death = next.people.find((p) => p.id === p1.id).death;
    expect(death.year).toBe(1866);                                   // the fact stays
    expect(death.assertionIds).toEqual([]);                          // the evidence is detached
    expect(next.conclusionEvidence.find((e) => e.assertionId === date.id).detachedAt).toBeTruthy();
    expect((await noteLinks(library)).entryOf.has(note.record.id)).toBe(false);
    // the person's records no longer show it
    const snap = await library.searchIndex.snapshot();
    expect(personRecordsFor(snap, project, [p1.id])[p1.id]?.list ?? []).toEqual([]);

    await restoreRecord({ library, recordId: item.record.id });
    expect(currentLinks(next).filter((l) => personaIds.has(l.personaId) && l.status === "accepted")).toEqual([]);   // links do not come back
    expect((await noteLinks(library)).entryOf.has(note.record.id)).toBe(false);
  });

  it("Restore offers back what was ended, unchanged since; the ticked ones come back (PR #43 review, a)", async () => {
    const { library, project, item, p1, date, note } = await inUse();
    const { project: next } = await withdrawRecord({ library, project, recordId: item.record.id, reason: "wrong box" });
    const offer = await restorable({ library, project: next, recordId: item.record.id });
    expect(offer.reason).toBe("wrong box");
    expect([...offer.links, ...offer.facts, ...offer.notes].map((x) => x.line)).toEqual([
      "The link of Șfatu Loti to Șfatu Loti", expect.stringMatching(/^The waiting match of .+ with Alecsandru Drăgoiescu$/),
      "Its evidence on Șfatu Loti's death", "The link of the note marriage · 1870 · Loti to this entry",
    ]);
    expect(offer.changed).toBe(0);
    // without a project, only the note link is offered
    expect((await restorable({ library, project: null, recordId: item.record.id })).notes).toHaveLength(1);
    // the waiting match left ended (unticked)
    const { project: back, brought } = await restoreRecord({ library, project: next, recordId: item.record.id, bringBack: [offer.links[0].key, offer.facts[0].key, offer.notes[0].key] });
    expect(brought).toEqual({ links: 1, facts: 1, notes: 1, scans: 0 });
    const personaIds = new Set(item.personas.map((p) => p.persona.id));
    expect(currentLinks(back).filter((l) => personaIds.has(l.personaId)).map((l) => [l.personId, l.status, l.rationale]).sort()).toEqual([["p1", "accepted", "Record restored"], ["p2", "rejected", "Record withdrawn"]]);
    const death = back.people.find((p) => p.id === p1.id).death;
    expect(death.assertionIds).toEqual([date.id]);
    expect(back.conclusionEvidence.filter((e) => e.assertionId === date.id).map((e) => e.detachedAt ?? null)).toEqual([null]);   // the same entry, live again
    expect((await noteLinks(library)).entryOf.get(note.record.id)).toBe(item.record.id);
    await expect(restorable({ library, project: back, recordId: item.record.id })).rejects.toThrow(/not withdrawn/);
  });

  it("Restore does not offer what changed since: a link decided again, a fact gone, a note linked elsewhere", async () => {
    const { library, project, item, p1, note } = await inUse();
    let { project: next } = await withdrawRecord({ library, project, recordId: item.record.id });
    const loti = item.personas.find((p) => p.persona.role === "deceased").persona;
    const now = currentLinks(next).find((l) => l.personaId === loti.id);
    next = decideLink(next, now.id, "accepted", { decidedBy: "user" }).project;              // accepted again by hand
    next = { ...next, people: next.people.map((p) => (p.id === p1.id ? { ...p, death: null } : p)) };   // the death removed
    const run = await library.runs.startRun({ processor: "manual" });
    const other = await library.records.createRecord({ kind: "birth", regionIds: [item.record.regionIds[0]], runId: run.id, personas: [{ nameAsWritten: "X", role: "child" }] });
    await linkNote({ library, noteRecordId: note.record.id, entryRecordId: other.record.id });   // the stamp now on another entry
    const offer = await restorable({ library, project: next, recordId: item.record.id });
    expect([...offer.links, ...offer.facts, ...offer.notes].map((x) => x.line)).toEqual([expect.stringMatching(/^The waiting match of .+ with Alecsandru Drăgoiescu$/)]);
    expect(offer.changed).toBe(3);
  });

  it("RestoreAsk: each ticked; untick, then Restore brings back the rest", async () => {
    const { library, project, item } = await inUse();
    const { project: next } = await withdrawRecord({ library, project, recordId: item.record.id });
    const changed = [], done = [];
    render(<RestoreAsk library={library} project={next} onProjectChange={(fn) => changed.push(fn(next))} recordId={item.record.id} name="death record of Șfatu Loti" onDone={(m) => done.push(m)} onCancel={() => {}} />);
    const ask = await screen.findByTestId("restore-ask");
    await waitFor(() => expect(within(ask).getAllByRole("checkbox")).toHaveLength(4));
    expect(ask.textContent).toMatch(/^Restore the death record of Șfatu Loti\? Bring back what withdrawing it ended/);
    expect(within(ask).getAllByRole("checkbox").every((c) => c.checked)).toBe(true);
    fireEvent.click(within(ask).getByLabelText(/The waiting match of/));
    fireEvent.click(within(ask).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(done).toEqual(["Restored: the death record of Șfatu Loti, with 1 link, 1 attachment, 1 note link brought back."]));
    expect(changed).toHaveLength(1);
    cleanup();
  });

  it("without a project: the evidence half only", async () => {
    const { library, item } = await inUse();
    const fx = await withdrawalEffects({ library, project: null, recordId: item.record.id });
    expect(fx.links).toEqual([]);
    expect(fx.facts).toEqual([]);
    const out = await withdrawRecord({ library, project: null, recordId: item.record.id });
    expect(out.project).toBeNull();
  });
});

describe("duplicatesOnPage: read twice", () => {
  it("the same kind, date and main person; the newer one is marked", async () => {
    const { library, page, readDeath } = await fixture();
    expect(duplicatesOnPage(await recordsOfPage(library, page.id)).size).toBe(0);
    await readDeath();
    const items = await recordsOfPage(library, page.id);   // newest first
    const d = duplicatesOnPage(items);
    expect(d.get(items[0].record.id)).toEqual({ otherId: items[1].record.id, newer: true });
    expect(d.get(items[1].record.id)).toEqual({ otherId: items[0].record.id, newer: false });
    // another person: not a duplicate
    const other = { ...items[0], personas: [{ persona: { ...items[0].personas[0].persona, role: "deceased", nameAsWritten: "Ion Popa" } }] };
    expect(duplicatesOnPage([items[1], other]).size).toBe(0);
  });
});

describe("withdraw in the page workspace and in To review", () => {
  afterEach(() => cleanup());
  function services() {
    const engines = { imageSize: async () => ({ width: 1000, height: 1400 }), docxText: async () => "", openPdf: async () => { throw new Error("no PDF"); } };
    const ocr = { reset() {}, async terminate() {}, async recognize() { return { text: "Actu de încetare din viață", confidence: 80, words: [], raw: "{}" }; } };
    return async () => ({ engines, ocr });
  }
  it("read twice: both cards say so; the newer is withdrawn after the question (Cancel first); Withdrawn (1) and Restore", async () => {
    globalThis.URL.createObjectURL = vi.fn(() => "blob:page"); globalThis.URL.revokeObjectURL = vi.fn();
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    render(<DocumentsSection storage={storage} library={library} services={services()} />);
    const input = screen.getByTestId("doc-files");
    Object.defineProperty(input, "files", { value: [fakeFile("a.png", fixtureBytes("scan.png"))], configurable: true });
    fireEvent.change(input);
    await waitFor(() => expect(screen.getByTestId("documents-status").textContent).toMatch(/Added: 1 new/), { timeout: 4000 });
    fireEvent.click(screen.getByRole("button", { name: "Read a.png" }));
    await waitFor(() => expect(screen.getByTestId("documents-status").textContent).toMatch(/^Read 1 pages\./), { timeout: 4000 });
    const page = (await library.pages.listPages((await library.copies.listCurrent())[0].id))[0];
    const whole = await library.pages.wholePageRegion(page.id);
    const box = await library.pages.addRegion({ pageId: page.id, parentRegionId: whole.id, box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.4 }, kind: "block", label: "Entry 1" });
    for (let i = 0; i < 2; i++) {   // the same entry read twice
      const run = await library.runs.startRun({ processor: "llm-extraction" });
      await writeRecords({ library, runId: run.id, regionId: box.id, records: toEvidence(DEATH), addAssertion: (x) => library.assertions.propose(x) });
    }
    const dialog = await openReview("a.png");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Records" }));
    await waitFor(() => expect(within(dialog).getAllByTestId("record-card")).toHaveLength(2), { timeout: 4000 });
    const hints = within(dialog).getAllByTestId("duplicate-hint").map((h) => h.textContent);
    expect(hints).toEqual([
      "Looks like a duplicate of the death record of Șfatu Loti read earlier on this page (same kind, date and person).Withdraw this one…",
      "Looks like a duplicate of the death record of Șfatu Loti read later on this page (same kind, date and person).",
    ]);
    const newer = within(dialog).getAllByTestId("record-card")[0];
    fireEvent.click(within(newer).getByRole("button", { name: "Withdraw this one…" }));
    const ask = await within(newer).findByTestId("withdraw-ask");
    await waitFor(() => expect(ask.textContent).toMatch(/^Withdraw this record \(death · 1866 · Șfatu Loti\)\? It is not deleted/));
    expect(ask.textContent).toMatch(/Its \d+ proposed values are kept in the history, not shown\.Reason/);
    expect(within(ask).getByLabelText("Reason for withdrawing").value).toBe("read twice");   // from the duplicate hint (PR #43 review, b)
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(within(dialog).queryByTestId("withdraw-ask")).toBeNull();
    expect(within(dialog).getAllByTestId("record-card")).toHaveLength(2);
    fireEvent.click(within(within(dialog).getAllByTestId("record-card")[0]).getByRole("button", { name: "Withdraw record…" }));
    const ask2 = await within(dialog).findByTestId("withdraw-ask");
    const reason = await within(ask2).findByLabelText("Reason for withdrawing");
    expect(reason.value).toBe("");
    fireEvent.change(reason, { target: { value: "other" } });
    fireEvent.change(within(ask2).getByLabelText("Reason, in your words"), { target: { value: "  copy of page 3 " } });
    fireEvent.click(within(ask2).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(within(dialog).getAllByTestId("record-card")).toHaveLength(1));
    expect(within(dialog).getByTestId("records-status").textContent).toBe("Withdrawn: death · 1866 · Șfatu Loti. It is listed under Withdrawn on its page, where it can be restored.");
    expect(within(dialog).queryByTestId("duplicate-hint")).toBeNull();
    const gone = within(dialog).getByTestId("withdrawn-records");
    expect(gone.querySelector("summary").textContent).toBe("Withdrawn (1)");
    expect(within(gone).getByTestId("withdrawn-record").textContent).toMatch(/withdrawn .* · copy of page 3Restore$/);
    fireEvent.click(within(gone).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(within(dialog).getAllByTestId("record-card")).toHaveLength(2));
    expect(within(dialog).getByTestId("records-status").textContent).toBe("Restored: the death record of Șfatu Loti. Links and attachments it had are not restored; link or attach them again where needed.");
    expect(within(dialog).queryByTestId("withdrawn-records")).toBeNull();
  }, 30000);

  it("To review: Withdraw… asks, then the card leaves the list; the project's links end", async () => {
    const { library, item } = await fixture();
    const loti = item.personas.find((p) => p.persona.role === "deceased").persona;
    let project = createProject("P", { people: [{ id: "p1", name: "Șfatu Loti", events: [], periods: [], groups: [] }] });
    const a = addLink(project, { personId: "p1", personaId: loti.id }); project = decideLink(a.project, a.link.id, "accepted", { decidedBy: "user" }).project;
    const changed = [];
    render(<ReviewSection library={library} onOpen={() => {}} project={project} onProjectChange={(fn) => changed.push(fn(project))} />);
    const card = await screen.findByTestId("review-card");
    fireEvent.click(within(card).getByRole("button", { name: "Withdraw…" }));
    const ask = await within(card).findByTestId("withdraw-ask");
    await waitFor(() => expect(ask.textContent).toMatch(/Ends the link of Șfatu Loti to Șfatu Loti\./));
    fireEvent.click(within(ask).getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(screen.getByTestId("review-empty")).toBeTruthy());
    expect(changed).toHaveLength(1);
    expect(currentLinks(changed[0]).find((l) => l.personaId === loti.id).status).toBe("rejected");
  });
});
