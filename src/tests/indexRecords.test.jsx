import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import ArchivesSection from "../components/evidence/ArchivesSection.jsx";
import DocumentsSection from "../components/evidence/DocumentsSection.jsx";
import PersonPanel from "../components/PersonPanel.jsx";
import { memoryDeviceStorage } from "./ingestHelpers.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary, recordsOfPage, recordsToReview } from "../evidence/index.js";
import { createIdxIndex } from "../archives/idxIndex.js";
import { saveIndexEntries, savedEntries, readEntryFile, recordKindOf, registerKind, isIndexCopy, INDEX_LINK_METHOD } from "../conclusions/indexRecords.js";
import { currentLinks } from "../conclusions/personaLinks.js";
import { waitingMatches } from "../conclusions/matching.js";
import { createProject } from "../models/project.js";
import { idxFetch } from "./idxFixture.js";

// Archives indexes (reviewer's choices, 2026-12-17): saving an index entry as a record (a lead)
async function setup() {
  const storage = memoryDeviceStorage(freshStorage());
  const library = createEvidenceLibrary(storage);
  const idx = createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch() });
  const { entries } = await idx.search({ name: "Hariton" });
  return { storage, library, entries };
}

describe("saving index entries", () => {
  it("the repository, the register as a source, the entry as a copy, a record whose values are proposed", async () => {
    const { storage, library, entries } = await setup();
    const birth = entries.find((e) => e.event === "naștere");
    const { saved, project, linked } = await saveIndexEntries({ library, storage, entries: [birth], generatedAt: "2026-12-17T13:49:38Z" });
    expect(project).toBeNull(); expect(linked).toBe(0);
    const [s] = saved;
    expect(s.already).toBe(false);
    const copy = await library.copies.get(s.copyId);
    expect(isIndexCopy(copy)).toBe(true);
    expect(copy).toMatchObject({ fileName: expect.stringMatching(/^idx-entry-101-[0-9a-f]{12}\.json$/), accessUrl: "https://descopera.arhivelenationale.ro/cota/?cid=101", accessedAt: "2026-12-17T13:49:38Z" });
    const repo = await library.repositories.get(copy.accessedViaRepositoryId);
    expect(repo).toMatchObject({ name: "Arhivele Naționale ale României", kind: "archive" });
    const source = await library.sources.get(copy.sourceId);
    expect(source).toMatchObject({ kind: "civil-register", title: "Registrul de stare civilă pentru născuți", url: "https://descopera.arhivelenationale.ro/cota/?cid=101", dateText: "1866", repositoryId: repo.id });
    expect(source.callNumber.file).toBe("PH-F-00006-209-1866(PR5)");
    expect(source.citation).toMatch(/© Arhivele Naționale ale României — descopera.arhivelenationale.ro · CC BY-NC-ND 4.0/);
    // the file: the entry as published, with the register and the attribution
    const file = await readEntryFile({ storage, copy });
    expect(file.entry).toEqual({ registerId: 101, name: "Ion Hariton", place: "Ploiești", event: "naștere", date: "1866-03-26", year: "1866", act: "N-12", page: "104", image: "PH-FD-00006-209-1866(PR5)_0107.TIFF" });
    expect(file.register).toEqual({ call: "PH-F-00006-209-1866(PR5)", title: "Registrul de stare civilă pentru născuți", years: "1866", county: "Prahova" });
    // the record: a birth, the child, the values as printed and proposed (agent import), citing the entry's region
    const [item] = await recordsOfPage(library, s.pageId);
    expect(item.record).toMatchObject({ id: s.recordId, kind: "birth" });
    expect(item.personas.map((p) => [p.persona.nameAsWritten, p.persona.role])).toEqual([["Ion Hariton", "child"]]);
    const all = [...item.recordAssertions, ...item.personas.flatMap((p) => p.assertions)];
    expect(all.map((a) => [a.property, a.originalValue, a.status, a.agent]).sort()).toEqual([
      ["event.date", "1866-03-26", "proposed", "import"], ["event.place", "Ploiești", "proposed", "import"], ["name", "Ion Hariton", "proposed", "import"],
    ]);
    expect(all.every((a) => a.citationRegionId === s.regionId)).toBe(true);
    expect(all.find((a) => a.property === "event.date").normalizedValue.calendar).toBe("julian");   // before 1919, as Meridian reads dates
    expect((await recordsToReview(library)).map((r) => r.id)).toEqual([s.recordId]);
  });

  it("the same entry again is not saved twice; the register's source is shared; already saved is known", async () => {
    const { storage, library, entries } = await setup();
    const [a, b] = entries.filter((e) => e.registerId === 102);
    const first = await saveIndexEntries({ library, storage, entries: [a] });
    const again = await saveIndexEntries({ library, storage, entries: [a, b] });
    expect(again.saved.map((s) => s.already)).toEqual([true, false]);
    expect(again.saved[0].recordId).toBe(first.saved[0].recordId);
    expect((await library.copies.listCurrent()).filter(isIndexCopy)).toHaveLength(2);
    expect((await library.sources.list()).filter((s) => s.url.endsWith("cid=102"))).toHaveLength(1);
    expect((await library.repositories.list())).toHaveLength(1);
    const known = await savedEntries(library, entries);
    expect(known.size).toBe(2);
    expect([...known.values()].map((k) => k.record.kind)).toEqual(["death", "death"]);
  });

  it("Save and link: the persona is proposed for the person as a candidate, never accepted", async () => {
    const { storage, library, entries } = await setup();
    const project = createProject("P", { people: [{ id: "p1", name: "Ion Hariton", events: [], periods: [], groups: [] }] });
    const { project: next, saved, linked } = await saveIndexEntries({ library, storage, project, entries: entries.slice(0, 1), linkTo: "p1" });
    expect(linked).toBe(1);
    expect(currentLinks(next).map((l) => [l.personId, l.personaId, l.status, l.method])).toEqual([["p1", saved[0].personaId, "candidate", INDEX_LINK_METHOD]]);
    expect(waitingMatches(currentLinks(next)).map((l) => l.method)).toEqual(["idx-index"]);   // Matches lists it, to accept
    const again = await saveIndexEntries({ library, storage, project: next, entries: entries.slice(0, 1), linkTo: "p1" });
    expect(again.linked).toBe(0);
  });

  it("the kind and role from the event and the register", () => {
    const reg = (title) => ({ title });
    expect(registerKind("Mitrica botezaților")).toBe("parish-register");
    expect(registerKind("Registrul stării civile pentru: morţi")).toBe("civil-register");
    expect(recordKindOf({ kind: "b", event: "naștere", register: reg("Registru născuți") })).toEqual({ kind: "birth", role: "child" });
    expect(recordKindOf({ kind: "b", event: "botez", register: reg("Mitrica botezaților") })).toEqual({ kind: "baptism", role: "child" });
    expect(recordKindOf({ kind: "m", event: "căsătorie", register: reg("x") })).toEqual({ kind: "marriage", role: "subject" });
    expect(recordKindOf({ kind: "d", event: "deces", register: reg("x") })).toEqual({ kind: "death", role: "deceased" });
    expect(recordKindOf({ kind: "d", event: "înmormântare", register: reg("x") })).toEqual({ kind: "burial", role: "deceased" });
    expect(recordKindOf({ kind: "o", event: "divorț", register: reg("x") })).toEqual({ kind: "divorce", role: "subject" });
    expect(recordKindOf({ kind: "o", event: "rectificare act de", register: reg("x") })).toEqual({ kind: "other", role: "subject" });
  });

  it("a date that is not a date stays as written (unparsed)", async () => {
    const { storage, library, entries } = await setup();
    const e = { ...entries[0], date: "#Num!", year: "", sortDate: "" };
    const { saved } = await saveIndexEntries({ library, storage, entries: [e] });
    const [item] = await recordsOfPage(library, saved[0].pageId);
    expect(item.record.event).toBeNull();
    expect(item.recordAssertions.map((a) => [a.property, a.originalValue])).toContainEqual(["x-event.date-unparsed", "#Num!"]);
  });
});

describe("Archives indexes: the section", () => {
  afterEach(() => cleanup());
  const idxOf = () => createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch() });

  it("search, save one (proposed), Saved · Open shows the entry and its values; the attribution; Documents lists it apart", async () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    const onSaved = vi.fn();
    render(<ArchivesSection library={library} storage={storage} idx={idxOf()} onSaved={onSaved} />);
    await waitFor(() => expect(screen.getByLabelText("County").querySelectorAll("option")).toHaveLength(3));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hariton" } });
    fireEvent.change(screen.getByLabelText("County"), { target: { value: "Prahova" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("3 entries."));
    const rows = screen.getAllByTestId("archives-entry");
    expect(rows[0].textContent).toMatch(/^Ion HaritonPloieștinaștere1866-03-26N-12104PH-FD-00006-209-1866\(PR5\)_0107\.TIFFPH-F-00006-209-1866\(PR5\)Prahova · 1866Save$/);
    expect(screen.getByTestId("idx-attribution").textContent).toMatch(/^© Arhivele Naționale ale României — descopera\.arhivelenationale\.ro · CC BY-NC-ND 4\.0 · the index via Stare Civilă IDX Finder \(index of 2026-12-17\)\. Values are shown exactly as printed .* Entries after 1926 \(the last 100 years\) are not published there\.$/);
    fireEvent.click(within(rows[0]).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("Saved 1 index entry; its values are proposed: review it in To review."));
    expect(onSaved).toHaveBeenCalled();
    expect((await recordsToReview(library))).toHaveLength(1);
    const row = screen.getAllByTestId("archives-entry")[0];
    expect(within(row).queryByRole("button", { name: "Save" })).toBeNull();
    // two more, selected together
    for (const r of screen.getAllByTestId("archives-entry").slice(1)) fireEvent.click(within(r).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Save selected (2)" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("Saved 2 index entries; their values are proposed: review them in To review."));
    expect(screen.getByTestId("saved-index-entries").querySelector("summary").textContent).toBe("Saved index entries (3)");
    fireEvent.click(within(screen.getAllByTestId("archives-entry")[0]).getByRole("button", { name: "Open" }));
    const view = await screen.findByTestId("idx-entry");
    await waitFor(() => expect(within(view).getAllByRole("button", { name: /^Confirm(?! all)/ }).length).toBe(3));
    expect(view.textContent).toMatch(/^← Archives indexesIndex entry: Ion HaritonNameIon HaritonPlacePloieștiEventnaștereDate1866-03-26ActN-12Register page104ImagePH-FD-00006-209-1866\(PR5\)_0107\.TIFFRegisterRegistrul de stare civilă pentru născuți · PH-F-00006-209-1866\(PR5\) · Prahova · 1866/);
    fireEvent.click(within(view).getAllByRole("button", { name: /^Confirm(?! all)/ })[0]);
    await waitFor(() => expect(within(view).getAllByRole("button", { name: /^Confirm(?! all)/ }).length).toBe(2));
    fireEvent.click(within(view).getByRole("button", { name: "← Archives indexes" }));
    await screen.findByTestId("archives-section");
    cleanup();
    // Documents: not in the list of documents, a note instead
    const openArchives = vi.fn();
    render(<DocumentsSection storage={storage} library={library} onOpenArchives={openArchives} />);
    const note = await screen.findByTestId("index-entries-note");
    expect(note.textContent).toBe("3 Archives index entries are saved too; they have no pages to read and are listed in Archives indexes. Open Archives indexes");
    expect(screen.queryByTestId("copy-list")).toBeNull();
    fireEvent.click(within(note).getByRole("button", { name: "Open Archives indexes" }));
    expect(openArchives).toHaveBeenCalled();
  }, 20000);

  it("from a person: prefilled (name, county of their place, years) and searched; Save and link proposes a candidate", async () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    let project = createProject("P", { people: [{ id: "p1", name: "Ion Hariton", birth: { year: 1866, place: "Ploiești" }, events: [], periods: [], groups: [] }] });
    const changes = [];
    const onProjectChange = (fn) => { project = fn(project); changes.push(project); };
    render(<ArchivesSection library={library} storage={storage} idx={idxOf()} project={project} onProjectChange={onProjectChange} personId="p1" />);
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("2 entries."));
    expect([screen.getByLabelText("Name").value, screen.getByLabelText("County").value, screen.getByLabelText("From year").value, screen.getByLabelText("To year").value]).toEqual(["Ion Hariton", "Prahova", "1861", "1951"]);
    fireEvent.click(within(screen.getAllByTestId("archives-entry")[0]).getByRole("button", { name: "Save and link" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("Saved 1 index entry; its values are proposed: review it in To review. Proposed for Ion Hariton in Matches (1 candidate); accept it there."));
    expect(changes).toHaveLength(1);
    expect(currentLinks(project).map((l) => [l.personId, l.status, l.method])).toEqual([["p1", "candidate", "idx-index"]]);
  }, 20000);

  it("from a person born in one county and died in another: both counties (PR #44 review, b)", async () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    const project = createProject("P", { people: [{ id: "p1", name: "Hari", birth: { year: 1850, place: "Abrud" }, death: { year: 1867, place: "Ploiești" }, events: [], periods: [], groups: [] }] });
    render(<ArchivesSection library={library} storage={storage} idx={idxOf()} project={project} onProjectChange={() => {}} personId="p1" />);
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("4 entries."));
    const county = screen.getByLabelText("County");
    expect(county.value).toBe("Alba|Prahova");
    expect(county.selectedOptions[0].textContent).toBe("Alba or Prahova");
    expect(screen.getAllByTestId("archives-entry").map((r) => r.textContent.match(/(Alba|Prahova) ·/)[1])).toEqual(["Alba", "Prahova", "Prahova", "Prahova"]);
    fireEvent.change(county, { target: { value: "Alba" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("1 entry."));
  });

  it("a place with other names: Also searched as (polish, 2026-12-18)", async () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    render(<ArchivesSection library={library} storage={storage} idx={idxOf()} />);
    fireEvent.change(screen.getByLabelText("Place"), { target: { value: "Abrudbánya" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("1 entry."));
    expect(screen.getByTestId("place-names").textContent).toBe("Also searched as: Abrud, Altenburg (the settlement's other names, in its county).");
    expect(screen.getByTestId("archives-entry").textContent).toMatch(/Ioan Haritun/);
  });

  it("unreachable: says so, nothing breaks", async () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    const idx = createIdxIndex({ base: "https://idx.test/", fetchFn: async () => { throw new Error("offline"); } });
    render(<ArchivesSection library={library} storage={storage} idx={idx} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hariton" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByTestId("archives-status").textContent).toBe("The Archives index could not be reached (offline)."));
  });
});

describe("Find in Archives indexes on a person", () => {
  afterEach(() => cleanup());
  it("the Family panel's Records offers it; it opens Archives indexes for the person", () => {
    const project = createProject("P", { people: [{ id: "p1", name: "Ion Hariton", events: [], periods: [], groups: [] }] });
    const onOpenPage = vi.fn();
    render(<PersonPanel project={project} personId="p1" onChange={() => {}} onOpenPerson={() => {}} onClose={() => {}} records={{ list: [], waitingList: [], undated: 0 }} onOpenPage={onOpenPage} />);
    fireEvent.click(within(screen.getByTestId("panel-records")).getByRole("button", { name: "Find in Archives indexes" }));
    expect(onOpenPage).toHaveBeenCalledWith({ section: "archives", archives: { personId: "p1" } });
  });
});
