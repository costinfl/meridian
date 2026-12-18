import { describe, it, expect, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { memoryDeviceStorage } from "./ingestHelpers.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import { createIdxIndex, entryKey } from "../archives/idxIndex.js";
import { entryProfile, entryDays, indexMatches, peopleToSearch, searchYears, searchName, searchPrint, marriageYears, MAX_PEOPLE } from "../resolve/indexMatch.js";
import { currentLinks } from "../conclusions/personaLinks.js";
import { createProject, displayName } from "../models/project.js";
import IndexMatches, { resetNotThis } from "../components/evidence/IndexMatches.jsx";
import { sexOfGivenNames, withoutTitles, isGivenName, givenNameBook } from "../resolve/givenNames.js";
import { getOwnGivenNames, addOwnGivenName, removeOwnGivenName } from "../conclusions/givenNames.js";
import GivenNames from "../components/evidence/GivenNames.jsx";
import { idxFetch } from "./idxFixture.js";

// Archives indexes, part B: Matches searches the index on demand for tree people (reviewer's choice, 2026-12-17)
const person = (id, name, birth = null, death = null) => ({ id, name, birth, death, events: [], periods: [], groups: [] });
const idxOf = (log = []) => createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch({ log }) });

afterEach(() => { cleanup(); resetNotThis(); });

describe("an index row as a record person", () => {
  it("a birth row dates the birth, a death row the death; a marriage row only says alive and of age", () => {
    const b = entryProfile({ name: "Ion Hariton", place: "Ploiești", kind: "b", sortDate: "1866-03-26" });
    expect(b).toMatchObject({ role: "child", given: ["ion"], surnames: ["hariton"], places: ["Ploiești"], sex: "M", death: null });
    expect(b.birth[1] - b.birth[0]).toBe(60);
    const d = entryProfile({ name: "Ion Hariton", kind: "d", sortDate: "1867-01" });
    expect(d).toMatchObject({ role: "deceased", birth: null });
    expect(d.death).toEqual([entryDays({ sortDate: "1867-01" })[0] - 3, entryDays({ sortDate: "1867-01" })[1]]);
    const m = entryProfile({ name: "Ion Hariton", kind: "m", sortDate: "1890" });
    expect(m.alive).toEqual(entryDays({ sortDate: "1890" }));
    expect(entryProfile({ name: "X Y", kind: "b", sortDate: "" }).birth).toBeNull();
  });

  it("who is searched: a name of two words and a year; the years around the life; at most 50, those not found yet first", () => {
    const people = [person("a", "Ion Hariton", { year: 1866 }), person("b", "Ion", { year: 1866 }), person("c", "Maria Popescu"), person("d", "Ana Pop", null, { year: 1900 })];
    expect(peopleToSearch(people).map((p) => p.id)).toEqual(["d", "a"]);
    expect(peopleToSearch(people, { linkedIds: new Set(["d"]) }).map((p) => p.id)).toEqual(["a", "d"]);
    expect(searchYears(people[0])).toEqual({ yearFrom: 1861, yearTo: 1951 });
    expect(searchYears(people[3])).toEqual({ yearFrom: 1815, yearTo: 1905 });
    // searched as printed in the registers: no maiden name in brackets, no initials
    expect([searchName("Maria Hariton (b. Văleanu)"), searchName("Dumitru D. Hariton")]).toEqual(["Maria Hariton", "Dumitru Hariton"]);
    expect(peopleToSearch([person("e", "Ion (b. Pop)", { year: 1850 })])).toEqual([]);
    const many = Array.from({ length: 60 }, (_, i) => person(`p${i}`, `Ion Pop${i}`, { year: 1850 }));
    expect(peopleToSearch(many)).toHaveLength(MAX_PEOPLE);
  });

  it("scored by the Matches scorer: the name and a close date are enough; the name alone (no year to compare) is not", async () => {
    const { entries } = await idxOf().search({ name: "Ion Hariton" });
    const people = [person("p1", "Ion Hariton", { year: 1866, place: "Ploiești" }, { year: 1867 }), person("p2", "Ion Hariton", { year: 1820 })];
    const hits = indexMatches({ found: [{ personId: "p1", entries }, { personId: "p2", entries }], people, displayName: (p) => p.name, keyOf: entryKey });
    expect(hits.map((h) => [h.personId, h.entry.event, h.entry.registerId])).toEqual(expect.arrayContaining([["p1", "naștere", 101], ["p1", "deces", 102]]));
    expect(hits.every((h) => h.personId === "p1" && h.score >= 0.8)).toBe(true);
    expect(hits.some((h) => h.entry.registerId === 201)).toBe(false);   // Ioan Haritun, 1851: born 15 years before
    // "Not this one" (or saved and linked before) is not offered again
    const skip = new Set([`p1|${entryKey(entries.find((e) => e.registerId === 101))}`]);
    expect(indexMatches({ found: [{ personId: "p1", entries }], people, displayName: (p) => p.name, keyOf: entryKey, skip }).map((h) => h.entry.registerId)).toEqual([102]);
    // a death row for a person born after it
    const later = [person("p3", "Ion Hariton", { year: 1880 })];
    expect(indexMatches({ found: [{ personId: "p3", entries }], people: later, displayName: (p) => p.name, keyOf: entryKey }).filter((h) => h.entry.kind === "d")).toEqual([]);
  });
});

describe("given names and titles (polish, 2026-12-18)", () => {
  it("the sex from known given names; titles dropped; either order; unknown or mixed stays unknown", () => {
    expect(sexOfGivenNames(["ion", "hariton"])).toBe("M");
    expect(sexOfGivenNames(["hariton", "elena"])).toBe("F");
    expect(sexOfGivenNames(["niculae", "hariton", "ana"])).toBeNull();      // two people's names, or a note: no sex
    expect(sexOfGivenNames(["popa", "stoica"])).toBeNull();                  // surnames that are given names too are not counted
    expect(sexOfGivenNames(["xyz", "abc"])).toBeNull();
    expect(withoutTitles(["locotenent", "anastase", "ionescu"])).toEqual(["anastase", "ionescu"]);
    expect([isGivenName("gheorghe"), isGivenName("hariton")]).toEqual([true, false]);
    // as a profile: titles out; surname first read given name first
    expect(entryProfile({ name: "Locotenent Anastase Ionescu", kind: "m", sortDate: "1907" })).toMatchObject({ given: ["anastase"], surnames: ["ionescu"], sex: "M" });
    expect(entryProfile({ name: "Hariton Gheorghe", kind: "d", sortDate: "1867" })).toMatchObject({ given: ["gheorghe"], surnames: ["hariton"], sex: "M" });
  });

  it("a man's row is not proposed for a woman of the tree (Anastase for Ana); a row with no sex is not ruled out", () => {
    const row = (name) => ({ registerId: 9, name, place: "Ploiești", event: "căsătorie", kind: "m", sortDate: "1908-01-31", date: "1908-01-31", act: "69", image: "x_0001" });
    const ana = { ...person("a", "Ana Ionescu", { year: 1885, place: "Ploiești" }), sex: "F", events: [{ year: 1907, type: "marriage" }] };
    const run = (entries) => indexMatches({ found: [{ personId: "a", entries }], people: [ana], displayName: (x) => x.name, keyOf: (e) => e.name }).map((h) => h.entry.name);
    expect(run([row("Locotenent Anastase Ionescu"), row("Ana I. Ionescu")])).toEqual(["Ana I. Ionescu"]);
    expect(run([row("Anadora Ionescu")])).toEqual(["Anadora Ionescu"]);   // not a known name: no sex, not ruled out
  });
});

describe("remembered searches and marriages (PR #45 review)", () => {
  it("(a) a person searched is skipped until their name, years or places change", () => {
    const ion = person("a", "Ion Hariton", { year: 1866, place: "Ploiești" }), ana = person("b", "Ana Pop", { year: 1870 });
    const searched = { a: searchPrint(ion) };
    expect(peopleToSearch([ion, ana], { searched }).map((p) => p.id)).toEqual(["b"]);
    for (const changed of [{ ...ion, name: "Ioan Hariton" }, { ...ion, birth: { year: 1867, place: "Ploiești" } }, { ...ion, death: { year: 1900, place: "Ploiești" } }, { ...ion, birth: { year: 1866, place: "Mizil" } }]) {
      expect(peopleToSearch([changed], { searched }).map((p) => p.id)).toEqual(["a"]);
    }
    expect(searchPrint({ ...ion, sex: "M", events: [{ year: 1890 }] })).toBe(searchPrint(ion));   // other changes do not count
  });

  it("(b) a marriage row in the year the tree has them marry (±1) is a close date; otherwise it stays below", () => {
    const row = { registerId: 9, name: "Ion Hariton", place: "Ploiești", event: "căsătorie", kind: "m", sortDate: "1890-05-01", date: "1890-05-01", act: "C-4", image: "x_0001" };
    const married = person("a", "Ion Hariton", { year: 1866, place: "Ploiești" });
    married.events = [{ year: 1889, label: "Marries Ana", type: "marriage" }];
    expect(marriageYears(married)).toEqual([1889]);
    expect(marriageYears(person("x", "X Y"), [{ partner1Id: "x", partner2Id: "y", marriage: { year: 1901 } }])).toEqual([1901]);
    const run = (p) => indexMatches({ found: [{ personId: p.id, entries: [row] }], people: [p], displayName: (x) => x.name, keyOf: entryKey });
    const [hit] = run(married);
    expect(hit.signals.date).toBe(1);
    expect(hit.score).toBeGreaterThanOrEqual(0.8);
    expect(run({ ...married, events: [] })).toEqual([]);
    expect(run({ ...married, events: [{ year: 1895, type: "marriage" }] })).toEqual([]);
    // married after their death: still impossible
    expect(run({ ...married, death: { year: 1885 } })).toEqual([]);
  });
});

describe("Matches → Search the Archives indexes", () => {
  const setup = () => {
    const storage = memoryDeviceStorage(freshStorage()), library = createEvidenceLibrary(storage);
    let project = createProject("P", { people: [person("p1", "Ion Hariton", { year: 1866, place: "Ploiești" }, { year: 1867 }), person("p2", "Maria Popescu"), person("p3", "Ana Pop", { year: 1700 })] });
    const changes = [];
    const onProjectChange = (fn) => { project = fn(project); changes.push(project); };
    return { storage, library, get project() { return project; }, onProjectChange, changes };
  };
  const show = (s, idx, log) => render(<IndexMatches library={s.library} storage={s.storage} project={s.project} onProjectChange={s.onProjectChange} snapshot={null} profiles={new Map()} idx={idx ?? idxOf(log)} />);

  it("asks first, saying what it downloads; Cancel downloads nothing", async () => {
    const s = setup(), log = [];
    show(s, null, log);
    fireEvent.click(screen.getByRole("button", { name: "Search the Archives indexes for 2 people…" }));
    const ask = await screen.findByTestId("index-matches-ask");
    expect(ask.textContent).toMatch(/^Search the Archives indexes for 2 people\? Each name is searched within 5 years of their dates, in the counties of their places\. It downloads less than 0\.1 MB \(1 index file\) from Stare Civilă IDX Finder; nothing is saved or linked until you choose\./);
    expect(log).toEqual(["names/index.json"]);   // only the list of files, to say how much
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("index-matches-ask")).toBeNull();
    expect(log).toEqual(["names/index.json"]);
  });

  it("Search lists the entries that look like tree people; Save and match proposes a candidate; Not this one hides it", async () => {
    const s = setup();
    const view = show(s);
    fireEvent.click(screen.getByRole("button", { name: /^Search the Archives indexes for/ }));
    fireEvent.click(within(await screen.findByTestId("index-matches-ask")).getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByTestId("index-matches-status").textContent).toBe("Searched 2 people: 2 entries look like people of your tree."));
    const hits = screen.getAllByTestId("index-hit");
    expect(hits.map((h) => h.textContent)).toEqual([expect.stringMatching(/^Ion Hariton · (birth|death), .*→Ion Hariton \(b\. 1866\)/), expect.stringMatching(/^Ion Hariton · (birth|death)/)]);
    expect(screen.getByTestId("idx-attribution")).toBeTruthy();
    const birth = hits.find((h) => /birth/.test(h.textContent));
    expect(birth.textContent).toMatch(/Registrul de stare civilă pentru născuți · PH-F-00006-209-1866\(PR5\) · Prahova · act N-12/);
    fireEvent.click(within(birth).getByRole("button", { name: "Save and match" }));
    await waitFor(() => expect(screen.getByTestId("index-matches-status").textContent).toBe("Saved Ion Hariton's index entry; proposed for Ion Hariton under Waiting (above): accept it there."));
    expect(currentLinks(s.project).map((l) => [l.personId, l.status, l.method])).toEqual([["p1", "candidate", "idx-index"]]);
    expect(screen.getAllByTestId("index-hit")).toHaveLength(1);
    fireEvent.click(within(screen.getByTestId("index-hit")).getByRole("button", { name: "Not this one" }));
    expect(screen.queryByTestId("index-hit")).toBeNull();
    // (PR #45 review, a) Ana Pop had nothing: searched, skipped now; Ion Hariton had entries listed: searched again
    expect(s.project.archivesSearch.searched).toEqual({ p3: searchPrint(s.project.people.find((p) => p.id === "p3")) });
    view.unmount();
    const view2 = show(s);
    expect(screen.getByRole("button", { name: /^Search the Archives indexes for/ }).textContent).toBe("Search the Archives indexes for 1 person…");
    expect(screen.getByTestId("index-matches-status").textContent).toBe("1 of 2 searched before (searched again when their name, years or places change).");
    // searched again: the saved-and-matched one and the dismissed one are not offered again
    fireEvent.click(screen.getByRole("button", { name: /^Search the Archives indexes for/ }));
    fireEvent.click(within(await screen.findByTestId("index-matches-ask")).getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.getByTestId("index-matches-status").textContent).toBe("Searched 1 person: nothing that looks like people of your tree."));
    expect(Object.keys(s.project.archivesSearch.searched).sort()).toEqual(["p1", "p3"]);
    // now both are searched: nothing left until someone changes, or Search everyone again
    view2.unmount();
    const view3 = show(s);
    expect(screen.getByRole("button", { name: /^Search the Archives indexes for/ }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Search everyone again" }));
    expect(s.project.archivesSearch.searched).toEqual({});
    view3.unmount();
    show(s);
    expect(screen.getByRole("button", { name: /^Search the Archives indexes for/ }).textContent).toBe("Search the Archives indexes for 2 people…");
  }, 20000);

  it("the index unreachable: says so", async () => {
    const s = setup();
    const idx = createIdxIndex({ base: "https://idx.test/", fetchFn: idxFetch({ fail: new Set(["names/index.json"]) }) });
    show(s, idx);
    fireEvent.click(screen.getByRole("button", { name: /^Search the Archives indexes for/ }));
    await waitFor(() => expect(screen.getByTestId("index-matches-status").textContent).toMatch(/^The Archives index could not be reached/));
  });
});

describe("your own given names (PR #46 review, a)", () => {
  it("a name you add gives the row its sex, and yours wins over the lists", () => {
    const book = givenNameBook([{ name: "Anadora", sex: "F" }, { name: "Stoica", sex: "M" }, { name: "Gheorghița", sex: "F" }]);
    expect(book.sexOf(["anadora", "ionescu"])).toBe("F");
    expect(book.sexOf(["gheorghita"])).toBe("F");
    expect(book.isGivenName("stoica")).toBe(true);
    expect(givenNameBook().known("Gheorghița").sex).toBe("both");
    expect(givenNameBook().known("Ana").sex).toBe("F");
    expect(entryProfile({ name: "Ionescu Anadora", kind: "b", sortDate: "1890" }, "idx", book)).toMatchObject({ given: ["anadora"], sex: "F" });
    const row = { registerId: 9, name: "Anadora Ionescu", place: "Ploiești", event: "căsătorie", kind: "m", sortDate: "1908-01-31", date: "1908-01-31", act: "69", image: "x_0001" };
    const ion = { ...person("a", "Anadora Ionescu", { year: 1880, place: "Ploiești" }), sex: "M", events: [{ year: 1907, type: "marriage" }] };   // a man of the tree, by your tree
    const run = (givenNames) => indexMatches({ found: [{ personId: "a", entries: [row] }], people: [ion], displayName: (x) => x.name, keyOf: (e) => e.name, givenNames }).length;
    expect(run([])).toBe(1);                                // unknown name: no sex, proposed
    expect(run([{ name: "Anadora", sex: "F" }])).toBe(0);   // yours says a woman's name: vetoed for a man
  });

  it("kept as a setting; Settings & tools adds and removes them", async () => {
    const storage = memoryDeviceStorage(freshStorage());
    expect(await getOwnGivenNames(storage)).toEqual([]);
    await addOwnGivenName(storage, { name: "Tănase", sex: "M" });
    await addOwnGivenName(storage, { name: "tanase", sex: "F" });   // the same name: replaced
    expect(await getOwnGivenNames(storage)).toEqual([{ name: "tanase", sex: "F" }]);
    await expect(addOwnGivenName(storage, { name: "Ana Maria", sex: "F" })).rejects.toThrow(/one word/);
    await removeOwnGivenName(storage, "Tanase");
    expect(await getOwnGivenNames(storage)).toEqual([]);
    render(<GivenNames storage={storage} />);
    fireEvent.change(await screen.findByLabelText("Given name"), { target: { value: "Ana" } });
    expect(screen.getByText("Known already as a woman's name.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Given name"), { target: { value: "Pârvu" } });
    fireEvent.click(screen.getByRole("button", { name: "Add name" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Added: Pârvu, a man's name."));
    expect(screen.getAllByTestId("given-name").map((li) => li.textContent)).toEqual(["PârvumanRemove"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Pârvu" }));
    await waitFor(() => expect(screen.queryAllByTestId("given-name")).toHaveLength(0));
    expect(await getOwnGivenNames(storage)).toEqual([]);
  });
});
