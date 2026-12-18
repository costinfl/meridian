import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { memoryDeviceStorage } from "./ingestHelpers.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, linkIndexEntry, fuzzyDate } from "../evidence/index.js";
import { createIdxIndex, entryKey } from "../archives/idxIndex.js";
import { saveIndexEntries, checkSavedEntries, recordIndexCheck } from "../conclusions/indexRecords.js";
import { aroundEntry, aroundPerson } from "../resolve/indexMatch.js";
import { givenNameBook } from "../resolve/givenNames.js";
import { addLink, decideLink, currentLinks } from "../conclusions/personaLinks.js";
import { personRecordsFor } from "../conclusions/personRecords.js";
import { createProject } from "../models/project.js";
import ArchivesSection from "../components/evidence/ArchivesSection.jsx";
import IndexMatches, { resetNotThis } from "../components/evidence/IndexMatches.jsx";
import RecordRow from "../components/RecordRow.jsx";
import PersonPanel from "../components/PersonPanel.jsx";
import { displayName } from "../models/project.js";
import { recordsOfPage } from "../evidence/index.js";
import { idxFetch, R101, R102, MANIFEST } from "./idxFixture.js";

// Archives indexes part C (reviewer's choices, 2026-12-18): family around an entry, save all of a person's hits,
// saved entries against the index, index entries on the timeline person.
const idxOf = (opts = {}) => createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch(opts) });
const person = (id, name, birth = null, death = null) => ({ id, name, birth, death, events: [], periods: [], groups: [] });
afterEach(() => { cleanup(); resetNotThis(); });

async function saved(names = ["Ion Hariton"], event = "naștere") {
  const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage), idx = idxOf();
  const { entries } = await idx.search({ name: "Hariton" });
  const picked = entries.filter((e) => names.includes(e.name) && (!event || e.event === event));
  const r = await saveIndexEntries({ library, storage, entries: picked });
  return { storage, library, idx, entries, saved: r.saved };
}

describe("C1: family around an entry", () => {
  it("the surname (given names and titles left out), the place, the county, 25 years before to 60 after", () => {
    expect(aroundEntry({ name: "Niculae Hariton Ana", place: "Ploiești", date: "1907-03-28" }, "Prahova"))
      .toEqual({ name: "Hariton", place: "Ploiești", county: "Prahova", event: "", yearFrom: "1882", yearTo: "1967", year: 1907 });
    expect(aroundEntry({ name: "Locotenent Anastase Ionescu", date: "12.01.1907", year: "" }).name).toBe("Ionescu");
    expect(aroundEntry({ name: "Hariton Gheorghe (fiul lui Ion)", year: "1867" })).toMatchObject({ name: "Hariton", yearFrom: "1842", yearTo: "1927" });
    expect(aroundEntry({ name: "Ion Ana" })).toMatchObject({ name: "Ion Ana", yearFrom: "", yearTo: "" });   // only given names: the whole name
    expect(aroundEntry({ name: "Anadora Hariton", year: "1900" }, "", givenNameBook([{ name: "Anadora", sex: "F" }])).name).toBe("Hariton");   // your own names count
  });

  it("Search around it on a saved entry fills the form and searches; the entry itself is marked", async () => {
    const s = await saved();
    render(<ArchivesSection library={s.library} storage={s.storage} idx={s.idx} openCopyId={s.saved[0].copyId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Search around it" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("Around Ion Hariton (1866): Hariton in Ploiești, 1841–1926. 3 entries."));
    expect(screen.getByLabelText("Name").value).toBe("Hariton");
    expect(screen.getByLabelText("County").value).toBe("Prahova");
    const rows = screen.getAllByTestId("archives-entry").map((r) => r.textContent);
    expect(rows.filter((t) => t.includes("this entry"))).toEqual([expect.stringMatching(/^Ion Haritonthis entryPloieștinaștere/)]);
    expect(rows.some((t) => t.startsWith("Hariton Gheorghe"))).toBe(true);   // Ploești, the settlement's other name, in Prahova
  });
});

describe("C2: save all of a person's hits", () => {
  const setup = () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    let project = createProject("P", { people: [person("p1", "Ion Hariton", { year: 1866, place: "Ploiești" }, { year: 1867 })] });
    return { storage, library, get project() { return project; }, onProjectChange: (fn) => { project = fn(project); } };
  };
  const search = async (s) => {
    render(<IndexMatches library={s.library} storage={s.storage} project={s.project} onProjectChange={s.onProjectChange} snapshot={null} profiles={new Map()} idx={idxOf()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Search the Archives indexes for/ }));
    fireEvent.click(within(await screen.findByTestId("index-matches-ask")).getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getAllByTestId("index-hit")).toHaveLength(2));
  };

  it("Save and match all 2 for a person: both saved and proposed (candidates, nothing accepted)", async () => {
    const s = setup();
    await search(s);
    expect(screen.getAllByRole("button", { name: /^Save and match all 2 for/ })).toHaveLength(1);   // once per person
    fireEvent.click(screen.getByRole("button", { name: "Save and match all 2 for Ion Hariton" }));
    await waitFor(() => expect(screen.getByTestId("index-matches-status").textContent).toBe("Saved 2 entries and proposed them for Ion Hariton under Waiting (above): accept them there."));
    expect(screen.queryByTestId("index-hit")).toBeNull();
    expect(currentLinks(s.project).map((l) => [l.personId, l.status, l.method])).toEqual([["p1", "candidate", "idx-index"], ["p1", "candidate", "idx-index"]]);
    expect(new Set(currentLinks(s.project).map((l) => l.personaId)).size).toBe(2);
  }, 20000);

  it("Save and match all listed", async () => {
    const s = setup();
    await search(s);
    fireEvent.click(screen.getByRole("button", { name: "Save and match all listed (2)" }));
    await waitFor(() => expect(screen.queryByTestId("index-hit")).toBeNull());
    expect(currentLinks(s.project)).toHaveLength(2);
  }, 20000);
});

describe("C3: saved entries against the index", () => {
  // the index rebuilt: Ion Hariton's birth corrected to Ioan (same act and image); his death row taken out
  const later = { "names/index.json": { ...MANIFEST, generated_at: "2026-12-20T05:00:00Z" },
    "names/r/101.gz": [[...R101[0].slice(0, 1), "Ioan Hariton", ...R101[0].slice(2)], R101[1]], "names/r/102.gz": [R102[1]] };

  it("unchanged, changed (what differs) and gone; one register file each; nothing changed", async () => {
    const s = await saved(["Ion Hariton"], "");
    expect(s.saved).toHaveLength(2);
    const same = await checkSavedEntries({ library: s.library, storage: s.storage, idx: idxOf() });
    expect(same).toMatchObject({ checked: 2, unchanged: 2, changed: [], gone: [], failed: 0, generatedAt: MANIFEST.generated_at });
    const log = [];
    const r = await checkSavedEntries({ library: s.library, storage: s.storage, idx: idxOf({ files: later, log }) });
    expect(r).toMatchObject({ checked: 2, unchanged: 0, failed: 0, generatedAt: "2026-12-20T05:00:00Z" });
    expect(r.changed.map((c) => [c.entry.name, c.now.name, c.fields])).toEqual([["Ion Hariton", "Ioan Hariton", [{ label: "name", was: "Ion Hariton", is: "Ioan Hariton" }]]]);
    expect(r.gone.map((g) => [g.entry.name, g.entry.act])).toEqual([["Ion Hariton", "D-3"]]);
    expect(log.filter((p) => p.startsWith("names/r/")).sort()).toEqual(["names/r/101.gz", "names/r/102.gz"]);
    expect((await s.library.copies.listCurrent()).length).toBe(2);   // nothing saved or changed
  });

  it("the UI asks first, lists what changed, saves the new row as a new lead; the hint after the index is updated", async () => {
    const s = await saved(["Ion Hariton"], "");
    let project = createProject("P", { people: [] });
    const onProjectChange = (fn) => { project = fn(project); };
    const log = [];
    render(<ArchivesSection library={s.library} storage={s.storage} project={project} onProjectChange={onProjectChange} idx={idxOf({ files: later, log })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Check against the index…" }));
    const ask = await screen.findByTestId("index-check-ask");
    expect(ask.textContent).toMatch(/^Check your 2 saved entries against the index\? It reads 2 register files of the index \(one per register\); nothing is changed\./);
    expect(log.some((p) => p.startsWith("names/r/"))).toBe(false);
    fireEvent.click(within(ask).getByRole("button", { name: "Check" }));
    const result = await screen.findByTestId("index-check-result");
    expect(result.textContent).toMatch(/^Checked 2 saved entries: 0 unchanged, 1 changed, 1 no longer in the index\./);
    expect(screen.getByTestId("index-check-changed").textContent).toMatch(/^Ion Hariton changed in the index: name Ion Hariton → Ioan Hariton\./);
    expect(screen.getByTestId("index-check-gone").textContent).toMatch(/^Ion Hariton \(12\.01\.1867, act D-3\) is no longer in the index; your saved copy stays as it was\./);
    expect(project.archivesCheck.generatedAt).toBe("2026-12-20T05:00:00Z");
    fireEvent.click(within(screen.getByTestId("index-check-changed")).getByRole("button", { name: "Save the new row" }));
    await waitFor(() => expect(screen.getByTestId("index-check-changed").textContent).toMatch(/Saved the new row\./));
    expect((await s.library.copies.listCurrent()).length).toBe(3);   // the old one stays
    cleanup();
    // a check made on an older index: "updated since"
    project = recordIndexCheck(project, "2026-12-01T00:00:00Z", "2026-12-02T10:00:00Z");
    render(<ArchivesSection library={s.library} storage={s.storage} project={project} onProjectChange={onProjectChange} idx={idxOf({ files: later })} />);
    await waitFor(() => expect(screen.getByTestId("index-check-hint").textContent).toBe("Last checked 2026-12-02; the index was updated on 2026-12-20 since your last check."));
  }, 20000);
});

describe("C4: index entries on the timeline person", () => {
  async function linked() {
    const s = await saved();
    const [one] = s.saved;
    let project = createProject("P", { people: [person("p1", "Ion Hariton", { year: 1866 })] });
    const { project: p1, link } = addLink(project, { personId: "p1", personaId: one.personaId });
    project = decideLink(p1, link.id, "accepted", { decidedBy: "user" }).project;
    const nameA = (await s.library.assertions.listCurrentBySubject(one.personaId)).find((a) => a.property === "name");
    project = { ...project, people: project.people.map((p) => (p.id === "p1" ? { ...p, birth: { ...p.birth, assertionIds: [nameA.id] } } : p)) };
    return { ...s, one, project, nameA };
  }

  it("fromIndex, its scan, and the facts that rest on index entries only", async () => {
    const s = await linked();
    let out = personRecordsFor(await s.library.searchIndex.snapshot(), s.project, ["p1"]).p1;
    expect(out.list.map((r) => [r.kind, r.fromIndex, r.scan])).toEqual([["birth", true, null]]);
    expect(out.indexOnly).toEqual([{ key: "birth", label: "Birth" }]);
    // the scan of its register page, read and linked
    const copy = (await s.library.copies.registerFile(new TextEncoder().encode("scan"), { fileName: "PH-FD-00006-209-1866(PR5)_0107.jpg", pageCount: 1, storage: { mode: "blob", blobKey: "scan" } })).copy;
    const { wholePageRegion } = await s.library.pages.addPage({ copyId: copy.id, pageIndex: 0, width: 1000, height: 1400 });
    const run = await s.library.runs.startRun({ processor: "manual" });
    const read = await s.library.records.createRecord({ kind: "birth", regionIds: [wholePageRegion.id], runId: run.id, event: fuzzyDate({ asWritten: "26 martie 1866", year: 1866, month: 3, day: 26, calendar: "julian" }), personas: [{ nameAsWritten: "Ion", role: "child" }] });
    await linkIndexEntry({ library: s.library, indexRecordId: s.one.recordId, recordId: read.record.id });
    const scanName = await s.library.assertions.propose({ subjectType: "persona", subjectId: read.personas[0].id, property: "name", originalValue: "Ion", runId: run.id, citation: { regionId: wholePageRegion.id } });
    out = personRecordsFor(await s.library.searchIndex.snapshot(), s.project, ["p1"]).p1;
    expect(out.list[0].scan).toMatch(/^birth/);
    expect(out.indexOnly).toEqual([{ key: "birth", label: "Birth" }]);   // the scan's own values are not attached yet
    // the birth also rests on the scan's record: not the index only
    const project = { ...s.project, people: s.project.people.map((p) => ({ ...p, birth: { ...p.birth, assertionIds: [s.nameA.id, scanName.id] } })) };
    expect(personRecordsFor(await s.library.searchIndex.snapshot(), project, ["p1"]).p1.indexOnly).toEqual([]);
  });

  it("the Family panel's record row says so", async () => {
    render(<RecordRow r={{ recordId: "r", kind: "birth", when: "1866-03-26", role: "child", names: ["Ion Hariton"], used: ["Birth"], fromIndex: true, scan: null }} />);
    expect(screen.getByTestId("records-index").textContent).toBe("from the Archives index · no scan yet: its values are the index's, not the register's");
    cleanup();
    render(<RecordRow r={{ recordId: "r", kind: "birth", when: "1866-03-26", role: "child", names: ["Ion Hariton"], used: [], fromIndex: true, scan: "birth · 1866 · Ion" }} />);
    expect(screen.getByTestId("records-index").textContent).toBe("from the Archives index · scan: birth · 1866 · Ion");
  });
});

describe("search around a person (PR #47 review, a)", () => {
  it("their surname, the counties of their places, 30 years before birth to 10 after death", () => {
    const p = { ...person("p1", "Ion Hariton", { year: 1866, place: "Ploiești" }, { year: 1920 }) };
    expect(aroundPerson(p, displayName, "Prahova")).toEqual({ name: "Hariton", place: "", county: "Prahova", event: "", yearFrom: "1836", yearTo: "1930" });
    expect(aroundPerson({ ...p, death: null }, displayName)).toMatchObject({ yearFrom: "1836", yearTo: "1956" });
    expect(aroundPerson({ ...p, name: "Maria Hariton (b. Văleanu)", birth: null }, displayName)).toMatchObject({ name: "Hariton", yearFrom: "1810", yearTo: "1930" });
    expect(aroundPerson({ ...p, birth: null, death: null }, displayName)).toBeNull();
  });

  it("Search around them in the Family panel; the Archives section searches the family", async () => {
    const project = createProject("P", { people: [person("p1", "Ion Hariton", { year: 1866, place: "Ploiești" }, { year: 1867 })] });
    const onOpenPage = vi.fn();
    render(<PersonPanel project={project} personId="p1" onChange={() => {}} onOpenPerson={() => {}} onClose={() => {}} records={{ list: [], waitingList: [], undated: 0 }} onOpenPage={onOpenPage} />);
    fireEvent.click(within(screen.getByTestId("panel-records")).getByRole("button", { name: "Search around them" }));
    expect(onOpenPage).toHaveBeenCalledWith({ section: "archives", archives: { personId: "p1", around: true } });
    cleanup();
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    render(<ArchivesSection library={library} storage={storage} project={project} personId="p1" around idx={idxOf()} />);
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("Around Ion Hariton: Hariton in Prahova, 1836–1877. 3 entries."));
    expect([screen.getByLabelText("Name").value, screen.getByLabelText("Place").value]).toEqual(["Hariton", ""]);
  });
});

describe("withdraw an entry no longer in the index (PR #47 review, b)", () => {
  const later = { "names/r/102.gz": [R102[1]] };   // Ion Hariton's death row taken out
  it("Withdraw it… asks (reason preset), withdraws; a check afterwards still lists it, with Restore…", async () => {
    const s = await saved(["Ion Hariton"], "");
    let project = createProject("P", { people: [] });
    const onProjectChange = (fn) => { project = fn(project); };
    const show = () => render(<ArchivesSection library={s.library} storage={s.storage} project={project} onProjectChange={onProjectChange} idx={idxOf({ files: later })} />);
    const check = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Check against the index…" }));
      fireEvent.click(within(await screen.findByTestId("index-check-ask")).getByRole("button", { name: "Check" }));
      return screen.findByTestId("index-check-gone");
    };
    show();
    let gone = await check();
    fireEvent.click(within(gone).getByRole("button", { name: "Withdraw it…" }));
    fireEvent.click(await within(gone).findByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("Withdrawn: Ion Hariton's index entry (no longer in the Archives index). It is listed under Withdrawn index entries, with Restore…."));
    expect(screen.getByTestId("index-check-gone").textContent).toMatch(/is no longer in the index; withdrawn\.Restore…$/);
    const death = s.saved.find((x) => x.entry.event === "deces");
    expect(await recordsOfPage(s.library, death.pageId)).toEqual([]);
    expect((await recordsOfPage(s.library, death.pageId, { withdrawn: true }))[0].record.id).toBe(death.recordId);
    cleanup();
    show();
    gone = await check();   // withdrawn entries are checked too, and can be restored from here
    expect(gone.textContent).toMatch(/withdrawn\.Restore…$/);
    fireEvent.click(within(gone).getByRole("button", { name: "Restore…" }));
    // nothing it ended to bring back: restored at once
    await waitFor(() => expect(screen.getByTestId("index-check-gone").textContent).toMatch(/your saved copy stays as it was\./));
    expect(screen.getByTestId("archives-status").textContent).toMatch(/^Restored: the index entry of Ion Hariton\./);
    expect((await recordsOfPage(s.library, death.pageId))[0].record.id).toBe(death.recordId);
  }, 20000);
});
