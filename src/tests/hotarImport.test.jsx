import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";
import { placeLabel } from "../gazetteer/importer.js";
import { mergePlaces } from "../gazetteer/merge.js";
import { planHotarHistory, resolveHotarPlan, applyHotarHistory, importFromHotar, hotarNews, followHotar, updateFromHotar, choicesLeft } from "../gazetteer/hotarImport.js";
import { resolvedFromLinks, statesFromList } from "../gazetteer/contextLinks.js";
import { statesOfPlace, statesDuring, lineOf } from "../context/historicalStates.js";
import PlacesSection, { SourceNote } from "../components/evidence/PlacesSection.jsx";
import HotarNews from "../components/evidence/HotarNews.jsx";
import { createProject } from "../models/project.js";
import { fakeHotar, CLUJ as CLUJ_DATA, SALCIILE as SALCIILE_DATA } from "./hotarFixture.js";

afterEach(cleanup);
const CLUJ = "siruta:54984", SALCIILE = "siruta:135155";

/** The list as a Wikidata import leaves it: Cluj → Cluj County → Romania, without dates. */
async function clujFromWikidata() {
  const library = createEvidenceLibrary(freshStorage()), P = library.places;
  const add = async (kind, name, wikidataId) => { const p = await P.createPlace({ kind, wikidataId }); await P.addName({ placeId: p.id, name, language: "ro" }); return p; };
  const cluj = await add("settlement", "Cluj-Napoca", "Q100188"), county = await add("county", "Județul Cluj", "Q182624"), romania = await add("country", "România", "Q218");
  const edge = await P.addParent({ childId: cluj.id, parentId: county.id });
  await P.addParent({ childId: county.id, parentId: romania.id });
  return { library, cluj, county, romania, edge };
}
const all = async (library) => { const out = []; for (const p of await library.places.listPlaces()) out.push(...await library.places.parentEdgesOf(p.id)); return out; };

describe("filling a place's history from Hotar", () => {
  it("planning writes nothing; the undated parent of today is proposed to begin after the known history", async () => {
    const { library, cluj, county, edge } = await clujFromWikidata(), reader = await fakeHotar().load();
    const plan = await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ });
    expect(await all(library)).toHaveLength(2);
    expect(plan.existing.filter((x) => x.ask)).toMatchObject([{ parentName: "Județul Cluj, România", action: "start", start: "1940-06-28" }]);
    await applyHotarHistory({ library, reader, plan });
    const label = (day) => placeLabel(library, cluj.id, day);
    expect(await label("1830-01-01")).toBe("Cluj-Napoca, Comitatul Cluj, Transilvania, Imperiul Austriac");
    expect(await label("1900-01-01")).toBe("Cluj-Napoca, Comitatul Cluj, Regatul Ungariei, Austro-Ungaria");
    expect(await label("1925-01-01")).toBe("Cluj-Napoca, Regatul României");
    expect(await label("2026-06-01")).toBe("Cluj-Napoca, Județul Cluj, România");
    expect(await library.places.parentAt(cluj.id, "1800-01-01")).toBeNull();
    expect((await library.places.parentEdgesOf(cluj.id)).find((e) => e.id === edge.id)).toMatchObject({ parentId: county.id, validFrom: "1940-06-28", validTo: null });
    // the kingdom and today's republic are two places; no place was made for the municipality, which nothing leads to
    const places = await library.places.listPlaces();
    expect(places.filter((p) => p.kind === "country").map((p) => p.wikidataId).sort()).toEqual(["Q131964", "Q203493", "Q218", "Q28513"]);
    expect(places.some((p) => p.hotarId === "siruta:54975")).toBe(false);
  });

  it("each parent and name carries its source, link and licence, and a second run finds nothing to add", async () => {
    const { library, cluj } = await clujFromWikidata(), reader = await fakeHotar().load();
    await applyHotarHistory({ library, reader, plan: await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ }) });
    const e = (await library.places.parentEdgesOf(cluj.id)).find((x) => x.validFrom === "1815-09-06");
    expect(e.source).toEqual({ title: "Hotar: HistoGIS", url: "https://www.costinfl.dev/hotar/#place=siruta:54984&date=1815-09-06", licence: "CC BY 4.0" });
    expect((await library.places.namesOf(cluj.id)).find((n) => n.name === "Kolozsvár").source).toMatchObject({ title: "Hotar: Wikidata", licence: "CC0 1.0" });
    const before = (await all(library)).length;
    const again = await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ });
    expect(resolveHotarPlan(again)).toMatchObject({ add: [], change: [], remove: [], blocked: [] });
    expect(again.names).toEqual([]);
    expect(await applyHotarHistory({ library, reader, plan: again })).toMatchObject({ added: 0, created: 0, names: 0, failed: [] });
    expect(await all(library)).toHaveLength(before);
  });

  it("a parent you keep is not overwritten: Hotar's periods for that time are left out and said so", async () => {
    const { library, cluj, edge } = await clujFromWikidata(), reader = await fakeHotar().load();
    const plan = await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ });
    const todo = resolveHotarPlan(plan, {}, { [edge.id]: "keep" });
    expect(todo.add).toEqual([]);
    expect(todo.blocked[0].by).toBe("Județul Cluj, România");
    await applyHotarHistory({ library, reader, plan, actions: { [edge.id]: "keep" } });
    expect(await all(library)).toHaveLength(2);
  });

  it("a disagreement stays empty until you choose; a new village comes with its history", async () => {
    const library = createEvidenceLibrary(freshStorage()), reader = await fakeHotar().load();
    const place = await importFromHotar({ library, reader, hotarId: SALCIILE });
    expect(place).toMatchObject({ kind: "settlement", hotarId: SALCIILE });
    expect(place.report).toMatchObject({ fresh: true, failed: [] });
    expect(place.report.empty).toBe(1);                                  // the plasă of 1899 to 1902
    expect(await placeLabel(library, place.id, "1890-01-01")).toBe("Sălciile, comuna Sălciile, plasa Podgoria-Cricov, județul Prahova, Regatul României");
    expect(await placeLabel(library, place.id, "1900-06-01")).toBe("Sălciile, comuna Sălciile");
    const plan = await planHotarHistory({ library, reader, placeId: place.id, hotarId: SALCIILE });
    const row = plan.rows.find((r) => r.options.length > 1 && r.from === "1899");
    expect(await applyHotarHistory({ library, reader, plan, choices: { [row.key]: "h:plasa-podgoria-cricov" } })).toMatchObject({ failed: [] });
    expect(await placeLabel(library, place.id, "1900-06-01")).toBe("Sălciile, comuna Sălciile, plasa Podgoria-Cricov, județul Prahova, Regatul României");
  });

  it("importing a village that is in the list already changes none of its parents", async () => {
    const { library, cluj } = await clujFromWikidata(), reader = await fakeHotar().load();
    await library.places.updatePlace(cluj.id, { wikidataId: "Q16898189" });
    const before = await library.places.parentEdgesOf(cluj.id);
    const place = await importFromHotar({ library, reader, hotarId: CLUJ });
    expect(place).toMatchObject({ id: cluj.id, hotarId: CLUJ, report: { fresh: false, added: 0, names: 1 } });
    expect(await library.places.parentEdgesOf(cluj.id)).toEqual(before);
  });

  it("merging keeps the sources and Hotar's id; records without a source stay as they were", async () => {
    const { library, cluj } = await clujFromWikidata(), reader = await fakeHotar().load(), P = library.places;
    const other = await P.createPlace({ kind: "settlement" });
    await P.addName({ placeId: other.id, name: "Clus", language: "ro" });
    expect((await P.namesOf(other.id))[0]).not.toHaveProperty("source");
    await applyHotarHistory({ library, reader, plan: await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ }) });
    await mergePlaces({ library, project: null, fromId: cluj.id, intoId: other.id });
    expect((await P.getPlace(other.id)).hotarId).toBe(CLUJ);
    expect((await P.parentEdgesOf(other.id)).find((e) => e.validFrom === "1815-09-06").source.title).toBe("Hotar: HistoGIS");
  });
});

describe("the context lanes after Fill history", () => {
  it("the confirmed states come first, the table fills the other years, and a table that contradicts them is left out", async () => {
    const { library, cluj } = await clujFromWikidata(), reader = await fakeHotar().load();
    expect(await statesFromList(library, cluj.id)).toEqual([]);          // undated parents say nothing about the past
    await applyHotarHistory({ library, reader, plan: await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ }) });
    const states = (await resolvedFromLinks(library, { placeLinks: { cluj: cluj.id } })).cluj.states;
    expect(states.map((s) => [s.qid, s.from, s.to])).toEqual([["Q131964", 1804, 1867], ["Q28513", 1867, 1918], ["Q203493", 1919, 1940]]);
    const all = statesOfPlace({ states: [], county: "Cluj County" }, states);
    const at = (list, y) => statesDuring(list, y, y).map((x) => x.state.label);
    expect([1790, 1850, 1900, 1930, 1945, 1970].map((y) => at(all, y)[0])).toEqual(["Habsburg monarchy", "Austrian Empire", "Austria-Hungary", "Kingdom of Romania", "Kingdom of Romania", "Socialist Republic of Romania"]);
    expect(new Set(["Q147909", "Q121932", "Q219"].map((qid) => lineOf({ qid }).key))).toEqual(new Set(["bulgaria"]));
    // a village of Suceava county that was in the Old Kingdom: Moldavia's table, not Bukovina's
    const old = statesOfPlace({ states: [], county: "Suceava County" }, [{ qid: "Q203493", label: "Regatul României", from: 1881, to: 1940 }]);
    expect([at(old, 1850), at(old, 1900), at(old, 1970)].flat()).toEqual(["Principality of Moldavia", "Kingdom of Romania", "Socialist Republic of Romania"]);
    expect(at(statesOfPlace({ states: [], county: "Suceava County" }), 1900)).toEqual(["Austria-Hungary"]);
  });
});

describe("Places: Fill history and look-up", () => {
  it("a source from somebody's bundle is a link only when it is a web address", () => {
    render(<><SourceNote source={{ title: "Good", url: "https://example.org/a", licence: "CC BY" }} /><SourceNote source={{ title: "Bad", url: "javascript:alert(1)" }} /><SourceNote source={{ title: "None", url: null }} /></>);
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Good · CC BY"]); expect(screen.getByText("Bad")).toBeTruthy(); expect(screen.getByText("None")).toBeTruthy();
  });
  const show = (library, hotar) => render(<PlacesSection library={library} project={createProject("T")} onProjectChange={() => {}} wikidata={{ searchPlace: async () => [] }} geonames={null} hotar={hotar} />);
  const open = async () => { fireEvent.click(screen.getByRole("tab", { name: "Place list" })); fireEvent.click(await screen.findByRole("button", { name: /^Cluj-Napoca/ })); return screen.findByTestId("place-detail"); };

  it("shows what is added and changed, and writes only after the button", async () => {
    const { library } = await clujFromWikidata();
    show(library, fakeHotar());
    const detail = await open();
    fireEvent.click(within(detail).getByRole("button", { name: "Fill history from Hotar…" }));
    const box = await screen.findByTestId("hotar-history");
    const button = await within(box).findByRole("button", { name: /^Add \d+ parents, change 1/ });
    expect(within(box).getByTestId("hotar-existing").textContent).toMatch(/Cluj-Napoca under Județul Cluj, România, always/);
    expect(within(box).getByRole("link", { name: "Open in Hotar" }).getAttribute("href")).toBe("https://www.costinfl.dev/hotar/#place=siruta:54984");
    expect(await all(library)).toHaveLength(2);
    // what the list has already (today's county) is folded away
    const covered = () => within(box).getAllByTestId("hotar-row").filter((r) => r.dataset.state === "covered").length;
    expect(covered()).toBe(0);
    fireEvent.click(within(box).getByRole("button", { name: /already in your list: show$/ }));
    expect(covered()).toBeGreaterThan(0);
    // keeping the undated parent leaves nothing to add
    fireEvent.change(within(box).getByLabelText(/^Cluj-Napoca under/), { target: { value: "keep" } });
    expect(within(box).getAllByTestId("hotar-row").every((r) => r.dataset.state !== "add")).toBe(true);
    fireEvent.change(within(box).getByLabelText(/^Cluj-Napoca under/), { target: { value: "start" } });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/^From Hotar: \d+ parents added, 1 changed, 0 removed, 1 name added\.$/));
    expect(screen.queryByTestId("hotar-history")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("place-detail").textContent).toMatch(/HistoGIS · CC BY 4\.0/));
    expect((await library.places.listPlaces()).some((p) => p.hotarId === "h:varmegye-kolozs")).toBe(true);
  });

  it("what a source gives only as possible is shown with its credit and never added", async () => {
    const raion = (id, name) => ({ id, level: "district", type: "raion", names: [{ name, lang: "ro" }] });
    const wiki = { sources: { rowiki1950: { title: "Wikipedia în limba română", credit: "autorii Wikipediei", licence: "CC BY-SA 4.0" } }, entities: [raion("h:raion-a", "Unu"), raion("h:raion-b", "Doi"), raion("h:raion-c", "Trei")], claims: [
      { child: [CLUJ], parent: "h:raion-a", from: "1950", to: "1952", src: ["rowiki1950"] },
      { child: [CLUJ], parent: "h:raion-b", from: "1952", to: "1952..1968", src: ["rowiki1950"] },
      { child: [CLUJ], parent: "h:raion-c", from: "1969", to: "1970..1975", src: ["rowiki1950"] },
    ] };
    const { library, cluj } = await clujFromWikidata(), hotar = fakeHotar({ "cluj.json": CLUJ_DATA, "rowiki/1950.json": wiki }), reader = await hotar.load();
    expect(reader.possible(CLUJ).map((p) => [p.id, p.from, p.to])).toEqual([["h:raion-b", "1952", "1968"], ["h:raion-c", "1970", "1975"]]);
    expect(reader.history(CLUJ).filter((r) => r.options.some((o) => o.id.startsWith("h:raion"))).map((r) => [r.options[0].id, r.from, r.to])).toEqual([["h:raion-a", "1950", "1951"], ["h:raion-c", "1969", "1969"]]);
    // today's county is proposed to begin after the possible years, not in the middle of them
    expect((await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ })).existing.find((x) => x.child === CLUJ).start).toBe("1976");
    show(library, hotar);
    fireEvent.click(within(await open()).getByRole("button", { name: "Fill history from Hotar…" }));
    const text = (await screen.findByTestId("hotar-possible")).textContent;
    expect(text).toMatch(/within 1952 – 1968raionul DoiWikipedia în limba română \(autorii Wikipediei\) · CC BY-SA 4\.0/);
    fireEvent.click(screen.getByRole("button", { name: /^Add \d+ parents/ }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/^From Hotar: /));
    const places = await library.places.listPlaces(), id = (h) => places.find((p) => p.hotarId === h)?.id;
    expect(id("h:raion-b")).toBeUndefined();
    expect((await library.places.parentEdgesOf(cluj.id)).find((e) => e.parentId === id("h:raion-a")).source).toMatchObject({ title: "Hotar: Wikipedia în limba română (autorii Wikipediei)", licence: "CC BY-SA 4.0" });
  });

  const wikiFile = () => {
    const unit = (id, level, type, name) => ({ id, level, type, names: [{ name, lang: "ro" }] }), src = ["rowiki1950"];
    return { sources: { rowiki1950: { title: "Wikipedia", licence: "CC BY-SA 4.0" } }, entities: [unit("h:raion-b", "district", "raion", "Doi"), unit("h:raion-d", "district", "raion", "Patru"), unit("h:regiune-x", "region", "regiune", "X"), unit("h:regiune-y", "region", "regiune", "Y")], claims: [
      { child: [CLUJ], parent: "h:raion-b", from: "1952", to: "1952..1968", src }, { child: [CLUJ], parent: "h:raion-d", from: "1956-02-21", to: "1956-02-22", src },
      { child: "h:raion-b", parent: "h:regiune-x", from: "1950", to: "1960", src }, { child: "h:raion-b", parent: "h:regiune-y", from: "1960", to: "1968", src }] };
  };

  it("a possible period is added with the years chosen, around what is sure, with the units above it", async () => {
    const { library, cluj } = await clujFromWikidata(), hotar = fakeHotar({ "cluj.json": CLUJ_DATA, "rowiki/1950.json": wikiFile() }), reader = await hotar.load();
    const plan = await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ }), key = plan.possible[0].key;
    const tryYears = (from, to) => resolveHotarPlan(plan, {}, {}, { [key]: { from, to } }).picked[key];
    expect(tryYears("1952", "").error).toMatch(/first and the last/);
    expect(tryYears("1940", "1955").error).toMatch(/Hotar gives 1952 – 1968/);
    expect(tryYears("1960", "1955").error).toMatch(/earlier one first/);
    expect(tryYears("abc", "1955").error).toMatch(/Use years/);
    expect(tryYears("1956-02-21", "1956-02-21")).toMatchObject({ parts: [], by: ["raionul Patru"] });
    show(library, hotar);
    fireEvent.click(within(await open()).getByRole("button", { name: "Fill history from Hotar…" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Add raionul Doi/ }));
    const add = () => screen.getByRole("button", { name: /^Add \d+ parents/ });
    expect(screen.getByLabelText("raionul Doi: first year").value).toBe("1952");      // the source is sure of the beginning only
    expect(add().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("raionul Doi: last year"), { target: { value: "1958" } });
    expect(screen.getByTestId("hotar-possible-row").textContent).toMatch(/Will be added: 1952 – 1956-02-20, 1956-02-22 – 1958\. The rest is taken by raionul Patru\./);
    fireEvent.click(add());
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/^From Hotar: /));
    expect(screen.getByTestId("places-status").textContent).not.toMatch(/Not added/);
    const places = await library.places.listPlaces(), id = (h) => places.find((p) => p.hotarId === h)?.id;
    const mine = (await library.places.parentEdgesOf(cluj.id)).filter((e) => e.parentId === id("h:raion-b"));
    expect(mine.map((e) => [e.validFrom, e.validTo]).sort()).toEqual([["1952", "1956-02-20"], ["1956-02-22", "1958"]]);
    expect(mine[0].source).toMatchObject({ title: "Hotar: Wikipedia; the years were chosen by the researcher, the source allows 1952 – 1968", licence: "CC BY-SA 4.0" });
    // the region of those years only
    expect((await library.places.parentEdgesOf(id("h:raion-b"))).map((e) => [e.parentId === id("h:regiune-x"), e.validFrom, e.validTo])).toEqual([[true, "1950", "1959"]]);
    // later, the same place again: what was added is not overlapped
    const again = await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ }), r = resolveHotarPlan(again, {}, {}, { [again.possible[0].key]: { from: "1952", to: "1962" } });
    expect(r.picked[again.possible[0].key].parts.map((x) => [x.from, x.to])).toEqual([["1959", "1962"]]);
    expect(r.add.filter((x) => x.row.child === "h:raion-b").map((x) => [x.option.id, x.row.from, x.row.to])).toEqual([["h:regiune-y", "1960", "1967"]]);
  });

  it("a parent from Hotar makes room when Hotar knows more, and no year is lost", async () => {
    const library = createEvidenceLibrary(freshStorage()), before = await fakeHotar({ "cluj.json": CLUJ_DATA }).load();
    const cluj = await importFromHotar({ library, reader: before, hotarId: CLUJ });
    const src = ["tablou"], more = { sources: { tablou: { title: "Tablou 1931", licence: "CC0 1.0" } }, entities: [{ id: "h:oras-cluj", level: "commune", type: "oraș", names: [{ name: "Cluj", lang: "ro" }] }, { id: "h:regatul-romaniei", level: "state", type: "stat", names: [{ name: "Regatul României", lang: "ro" }], xref: { wikidata: "Q203493" } }],
      claims: [{ child: [CLUJ], parent: "h:oras-cluj", from: "1931-07-15", to: "1931-07-16", src }, { child: "h:oras-cluj", parent: "h:regatul-romaniei", from: "1931-07-15", to: "1931-07-16", src }] };
    const hotar = fakeHotar({ "cluj.json": CLUJ_DATA, "tablou/1931.json": more }), reader = await hotar.load(), plan = await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ });
    const x = plan.existing.find((e) => e.ask);
    expect([x.parentName, x.action]).toEqual(["Regatul României", "yield"]);
    expect(resolveHotarPlan(plan, {}, { [x.edge.id]: "keep" })).toMatchObject({ add: [], split: [], blocked: [{ by: "Regatul României" }] });
    show(library, hotar);
    fireEvent.click(within(await open()).getByRole("button", { name: "Fill history from Hotar…" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Add 2 parents, change 1/ }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/^From Hotar: 2 parents added, 1 changed, 0 removed/));
    const names = new Map(await Promise.all((await library.places.listPlaces()).map(async (p) => [p.id, p.hotarId])));
    const edges = (await library.places.parentEdgesOf(cluj.id)).filter((e) => e.validFrom >= "1919" && e.validFrom < "1950").sort((a, b) => a.fromDay - b.fromDay);
    expect(edges.map((e) => [names.get(e.parentId), e.validFrom, e.validTo])).toEqual([["h:regatul-romaniei", x.edge.validFrom, "1931-07-14"], ["h:oras-cluj", "1931-07-15", "1931-07-15"], ["h:regatul-romaniei", "1931-07-16", x.edge.validTo]]);
    expect(edges[2].source).toEqual(x.edge.source);
    const again = resolveHotarPlan(await planHotarHistory({ library, reader, placeId: cluj.id, hotarId: CLUJ }));
    expect([again.add, again.split, again.blocked]).toEqual([[], [], []]);
    // a parent the researcher dated is asked about, and kept unless told otherwise
    const other = createEvidenceLibrary(freshStorage()), c = await importFromHotar({ library: other, reader: before, hotarId: CLUJ }), old = (await other.places.parentEdgesOf(c.id)).find((e) => e.validFrom === x.edge.validFrom);
    await other.places.removeParent(old.id);
    await other.places.addParent({ childId: c.id, parentId: old.parentId, validFrom: old.validFrom, validTo: old.validTo });
    expect((await planHotarHistory({ library: other, reader, placeId: c.id, hotarId: CLUJ })).existing.find((e) => e.ask)).toMatchObject({ action: "keep", yields: true });
  });

  it("Check Hotar for news names the filled places with something new, and opens them to be confirmed", async () => {
    const library = createEvidenceLibrary(freshStorage()), before = fakeHotar({ "cluj.json": CLUJ_DATA, "salciile.json": SALCIILE_DATA });
    const view = show(library, before);
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    await screen.findByText(/The place list is empty/);
    expect(screen.queryByRole("button", { name: "Check Hotar for news" })).toBeNull();      // nothing was filled from Hotar yet
    expect(screen.queryByTestId("hotar-hint")).toBeNull();
    view.unmount();
    const own = await clujFromWikidata(), view2 = show(own.library, before);
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    expect((await screen.findByTestId("hotar-hint")).textContent).toMatch(/None of these places has its history from Hotar yet/);
    view2.unmount();
    const old = await before.load(), cluj = await importFromHotar({ library, reader: old, hotarId: CLUJ });
    await importFromHotar({ library, reader: old, hotarId: SALCIILE });
    expect(await hotarNews({ library, reader: old })).toEqual({ checked: 2, news: [], kept: [], open: [{ placeId: expect.any(String), disputed: expect.any(Array) }], gone: [], unsure: [], unknown: 0 });
    const src = ["tablou"], more = { sources: { tablou: { title: "Tablou 1931", licence: "CC0 1.0" } }, entities: [{ id: "h:oras-cluj", level: "commune", type: "oraș", names: [{ name: "Cluj", lang: "ro" }] }, CLUJ_DATA.entities.find((e) => e.id === "h:regatul-romaniei")],
      claims: [{ child: [CLUJ], parent: "h:oras-cluj", from: "1931-07-15", to: "1931-07-16", src }, { child: "h:oras-cluj", parent: "h:regatul-romaniei", from: "1931-07-15", to: "1931-07-16", src }] };
    const edges = async () => (await Promise.all((await library.places.listPlaces()).map((p) => library.places.parentEdgesOf(p.id)))).flat().length, had = await edges();
    show(library, fakeHotar({ "cluj.json": CLUJ_DATA, "salciile.json": SALCIILE_DATA, "tablou/1931.json": more }));
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    // Sălciile has nothing new, and years on which the sources disagree: it is named apart
    const open = await screen.findByTestId("hotar-open"), [row, ...others] = screen.getAllByTestId("hotar-news-row").filter((x) => !open.contains(x));
    expect([others.length, within(open).getAllByTestId("hotar-news-row").length]).toEqual([0, 1]);
    expect(row.textContent).toMatch(/1931-07-15 orașul Cluj; 1 period for the units above it/);
    expect(screen.getByTestId("hotar-news").textContent).toMatch(/1 place has something new, of 2 checked/);
    expect(await edges()).toBe(had);
    fireEvent.click(within(row).getByRole("button", { name: "Open" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Add 2 parents, change 1/ }));
    await waitFor(() => expect(screen.getByTestId("hotar-news").textContent).toMatch(/Nothing new to add: 2 places checked/));
    // what your list keeps instead is told apart
    const mine = (await library.places.parentEdgesOf(cluj.id)).filter((e) => e.validFrom >= "1919" && e.validFrom < "1950").sort((a, b) => a.fromDay - b.fromDay);
    for (const e of mine) await library.places.removeParent(e.id);
    await library.places.addParent({ childId: cluj.id, parentId: mine[0].parentId, validFrom: mine[0].validFrom, validTo: mine.at(-1).validTo });
    const again = await hotarNews({ library, reader: await fakeHotar({ "cluj.json": CLUJ_DATA, "salciile.json": SALCIILE_DATA, "tablou/1931.json": more }).load() });
    expect([again.news, again.kept.map((k) => k.periods[0].name)]).toEqual([[], ["orașul Cluj"]]);
  });


  const village = (id, ...names) => ({ id, level: "village", type: "sat", names: names.map((name) => ({ name, lang: "ro" })) });
  const file = (source, entities, claims) => ({ sources: { [source]: { title: source, licence: "CC0 1.0" } }, entities, claims: claims.map((c) => ({ ...c, src: [source] })) });
  const comuna = { id: "h:comuna-x", level: "commune", type: "comună", names: [{ name: "X", lang: "ro" }] };

  it("Update all fills the places with nothing to choose, after a summary, and leaves the others as they are; years in dispute stay empty and named", async () => {
    const ids = ["siruta:1", "siruta:2", "siruta:3", "siruta:4", "siruta:5"], state = { id: "h:stat", level: "state", type: "stat", names: [{ name: "Statul", lang: "ro" }] }, y = { ...comuna, id: "h:comuna-y", names: [{ name: "Y", lang: "ro" }] };
    const under = (child, parent, from = "1900", to = "1950") => ({ child, parent, from, to, fromAttested: true, toAttested: true });
    const base = [under(ids, "h:stat")], vs = (...n) => ids.map((id, i) => village(id, n[i] ?? `Sat ${i + 1}`));
    const before = { "a.json": file("states", [...vs("Sat 1", "Sat 2", "Sat 3", "Sat 4", "Vechi"), state], base) };
    const after = { ...before, "b.json": file("tablou1931", [...vs("Sat 1", "Satul Unu", "Sat 3", "Sat 4", "Vechi"), comuna, state], [under(ids, "h:comuna-x", "1931-07-15", "1931-07-16"), under("h:comuna-x", "h:stat", "1931-07-15", "1931-07-16")]),
      "c.json": file("other", [village("siruta:4", "Sat 4"), comuna, y], [under("siruta:4", "h:comuna-x", "1960-01-01", "1961-01-01"), under("siruta:4", "h:comuna-y", "1960-01-01", "1961-01-01")]), "today.json": file("wikidata", [village("siruta:5", "Nou")], []) };
    const setup = async () => {
      const library = createEvidenceLibrary(freshStorage()), old = await fakeHotar(before).load(), at = {};
      for (const id of ids) at[id] = (await importFromHotar({ library, reader: old, hotarId: id })).id;
      const [edge] = await library.places.parentEdgesOf(at["siruta:3"]);                     // the third one's parent is the researcher's own
      await library.places.removeParent(edge.id); await library.places.addParent({ childId: edge.childId, parentId: edge.parentId, validFrom: "1900", validTo: "1950" });
      return { library, at };
    };
    /** Everything the list says, by name instead of by id. */
    const said = async ({ library }) => {
      const places = await library.places.listPlaces(), named = new Map(), out = [];
      for (const p of places) { const n = await library.places.namesOf(p.id); named.set(p.id, p.hotarId); out.push(...n.map((x) => `${p.hotarId} ${x.name} ${!!x.alt} ${x.seen ?? ""}`)); }
      for (const p of places) out.push(...(await library.places.parentEdgesOf(p.id)).map((e) => `${p.hotarId} < ${named.get(e.parentId)} ${e.validFrom} ${e.validTo} ${e.source?.title}`));
      return out.sort();
    };
    const reader = await fakeHotar(after).load(), one = await setup(), many = await setup(), start = await said(many);
    const { news } = await hotarNews({ library: many.library, reader }), byId = Object.fromEntries(news.map((n) => [n.placeId, n]));
    expect(ids.map((id) => byId[many.at[id]]?.choices)).toEqual([[], [], undefined, ["the sources disagree on some years"], ["its main name would become Nou"]]);
    // the same as confirming each of them by itself
    for (const id of [ids[0], ids[1], ids[3]]) await applyHotarHistory({ library: one.library, reader, plan: await planHotarHistory({ library: one.library, reader, placeId: one.at[id], hotarId: id }) });
    show(many.library, fakeHotar(after));
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    fireEvent.click(await screen.findByRole("button", { name: "Update all…" }));
    const box = screen.getByTestId("hotar-update-all");
    expect(box.textContent).toMatch(/Update 3 places: add up to 4 periods and 1 name, with their sources\.3 longer periods that came from Hotar before make room.*At 1 place the sources disagree on some years: these stay empty, for you to choose later.*1 place with something to choose stays in the list/);
    expect(await said(many)).toEqual(start);                                                    // nothing yet
    fireEvent.click(within(box).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("hotar-update-all")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Update all…" }));
    fireEvent.click(screen.getByRole("button", { name: "Update 3 places" }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toBe("From Hotar: 3 places updated, 4 periods and 1 name added, 3 changed to fit. At 1 place the sources disagree on some years: these stay empty for you to choose."));
    expect(screen.queryByRole("button", { name: "Update all…" })).toBeNull();                  // at once: the list shows what is left
    expect(await said(many)).toEqual(await said(one));
    await waitFor(() => expect(screen.getAllByTestId("hotar-news-row").filter((r) => /to choose/.test(r.textContent))).toHaveLength(1));
    // the one with years in dispute is filled but for these, and stays named until they are chosen
    const [disputed] = (await hotarNews({ library: many.library, reader, ids: [many.at["siruta:4"]] })).open;
    expect(disputed.disputed).toEqual([{ from: "1960-01-01", to: "1960-12-31", name: "comuna X or comuna Y" }]);
    expect((await many.library.places.parentEdgesOf(many.at["siruta:4"])).some((e) => e.validFrom >= "1950")).toBe(false);
    expect(screen.getByTestId("hotar-open").textContent).toMatch(/1 place with years on which the sources disagree.*1960-01-01 – 1960-12-31 comuna X or comuna Y/);
    expect(screen.queryByRole("button", { name: "Update all…" })).toBeNull();
    // and taken back, to the last row
    fireEvent.click(screen.getByRole("button", { name: "Undo the update" }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toBe("Undone: 3 places are as before the update."));
    expect(await said(many)).toEqual(start);
    expect(screen.queryByRole("button", { name: "Undo the update" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Update all…" })).toBeTruthy();
    // but not over a later change: then nothing at all is taken back
    const P = many.library.places, full = () => P.captureList(), first = await full(), done = await updateFromHotar({ library: many.library, reader, ids: ids.slice(0, 2).map((id) => many.at[id]) });
    const unit = (await P.listPlaces()).find((p) => p.hotarId === "h:comuna-x"), later = await P.addName({ placeId: unit.id, name: "Al meu", language: "ro" }), mid = await full();
    await expect(P.undoChanges(done.undo)).rejects.toThrow(/changed since/);
    expect(await full()).toEqual(mid);
    await P.undoChanges([{ store: "evPlaceNames", id: later.id, was: null, is: later }, ...done.undo]);
    expect(await full()).toEqual(first);
    // asked for one with something to choose, it is left alone; stopped, the places done are complete and the rest untouched
    const all5 = await setup(), untouched = await said(all5), list = ids.map((id) => all5.at[id]);
    expect(await updateFromHotar({ library: all5.library, reader, ids: [list[2], list[4], "no such place"] })).toMatchObject({ updated: [], left: 3, open: 0, added: 0 });
    expect(await said(all5)).toEqual(untouched);
    // once chosen, the years are no longer named
    expect(await updateFromHotar({ library: all5.library, reader, ids: [list[3]] })).toMatchObject({ updated: [list[3]], open: 1 });
    const plan = await planHotarHistory({ library: all5.library, reader, placeId: list[3], hotarId: ids[3] }), [q] = resolveHotarPlan(plan).disputed;
    await applyHotarHistory({ library: all5.library, reader, plan, choices: { [q.row.key]: "h:comuna-y" } });
    expect((await hotarNews({ library: all5.library, reader, ids: [list[3]] })).open).toEqual([]);
    let n = 0;
    expect((await updateFromHotar({ library: all5.library, reader, ids: list, stopped: () => n++ > 0 })).updated).toEqual([list[0]]);
    expect(resolveHotarPlan(await planHotarHistory({ library: all5.library, reader, placeId: list[0], hotarId: ids[0] })).add).toEqual([]);
    expect(await all5.library.places.parentEdgesOf(list[1])).toHaveLength(1);
  });

  /** Law of 1968, law of 1981 and today have the same commune; the state is given for the village only. */
  const LAWS = () => {
    const xref = (e, wikidata) => ({ ...e, xref: { wikidata } }), v1 = xref(village("siruta:1", "Sat"), "Q1"), v2 = xref(village("siruta:2", "Deal"), "Q2"), com = xref(comuna, "Q10"), jud = xref({ id: "h:judet-j", level: "county", type: "județ", names: [{ name: "J", lang: "ro" }] }, "Q20");
    const st = (id, name, q) => xref({ id, level: "state", type: "stat", names: [{ name, lang: "ro" }] }, q), law = (from, to) => [{ child: ["siruta:1", "siruta:2"], parent: "h:comuna-x", from, to, fromAttested: true }, { child: "h:comuna-x", parent: "h:judet-j", from, to, fromAttested: true }];
    return { "wikidata/today.json": file("wikidata", [v1, v2, com, jud, st("h:romania", "România", "Q218")], [{ child: ["siruta:1", "siruta:2"], parent: "h:comuna-x", from: "2026-12-26", fromAttested: true }, { child: "h:comuna-x", parent: "h:judet-j", from: "2026-12-26", fromAttested: true }, { child: "h:judet-j", parent: "h:romania", from: "2026-12-26" }]),
      "law/1968.json": file("law1968", [v1, com, jud], law("1968-12-20", "1968-12-21..1981-07-27")), "law/1981.json": file("law1981", [v1, com, jud], law("1981-07-27", "1981-07-28..2026-12-26")),
      "ohm/states.json": file("ohm", [st("h:rsr", "RSR", "Q842794"), st("h:romania", "România", "Q218"), v1, v2, { ...village("siruta:3", "Vale") }, { ...village("siruta:4", "Vale") }], ["siruta:1", "siruta:2"].flatMap((child) => [{ child, parent: "h:rsr", from: "1965-08-21", to: "1989-12-28" }, { child, parent: "h:romania", from: "1989-12-28", to: "2026-12-26" }])) };
  };
  /** As a Wikidata import leaves them: parents without years. */
  const fromWikidata = async () => {
    const library = createEvidenceLibrary(freshStorage()), P = library.places, add = async (kind, name, wikidataId, parent) => { const p = await P.createPlace({ kind, wikidataId }); await P.addName({ placeId: p.id, name, language: "ro" }); if (parent) await P.addParent({ childId: p.id, parentId: parent.id }); return p; };
    const ro = await add("country", "România", "Q218"), j = await add("county", "Județul J", "Q20", ro), x = await add("commune", "X", "Q10", j);
    return { library, add, x, sat: await add("settlement", "Sat", "Q1", x), deal: await add("settlement", "Deal", "Q2", x) };
  };

  it("an undated parent of today begins where Hotar first has it without a break, and the state comes above the county", async () => {
    const { library, sat } = await fromWikidata(), reader = await fakeHotar(LAWS()).load(), at = (day) => placeLabel(library, sat.id, day);
    const plan = await planHotarHistory({ library, reader, placeId: sat.id, hotarId: "siruta:1" });
    expect(plan.existing.map((e) => [e.childName, e.action, e.action === "start" ? e.start : null, e.dates])).toEqual([["Sat", "start", "1968-12-20", true], ["comuna X", "keep", null, true], ["județul J", "remove", null, true]]);
    expect(choicesLeft(plan)).toEqual([]);
    expect((await applyHotarHistory({ library, reader, plan })).failed).toEqual([]);
    expect([await at("1967"), await at("1975"), await at("1985"), await at("1995"), await at("2027-06-01")]).toEqual(["Sat, RSR", "Sat, X, Județul J, RSR", "Sat, X, Județul J, RSR", "Sat, X, Județul J, România", "Sat, X, Județul J, România"]);
    const again = await planHotarHistory({ library, reader, placeId: sat.id, hotarId: "siruta:1" });
    expect(resolveHotarPlan(again)).toMatchObject({ add: [], change: [], remove: [], blocked: [] });
    expect(again.existing.filter((e) => e.ask)).toEqual([]);
    // without the laws nothing says how long it was so: a question for the researcher, not for Update all
    const files = LAWS(), other = await fromWikidata(); delete files["law/1968.json"]; delete files["law/1981.json"];
    const bare = await planHotarHistory({ library: other.library, reader: await fakeHotar(files).load(), placeId: other.sat.id, hotarId: "siruta:1" });
    expect([bare.existing[0].start, bare.existing[0].dates, choicesLeft(bare)]).toEqual(["2026-12-26", false, ["your list has something else for some of the years"]]);
    // nor is a parent changed that is not from Wikidata or GeoNames
    const hand = await fromWikidata(), [edge] = await hand.library.places.parentEdgesOf(hand.sat.id), mine = await hand.library.places.createPlace({ kind: "commune" });
    await hand.library.places.addName({ placeId: mine.id, name: "A mea", language: "ro" }); await hand.library.places.updateParent(edge.id, { parentId: mine.id });
    expect(choicesLeft(await planHotarHistory({ library: hand.library, reader, placeId: hand.sat.id, hotarId: "siruta:1" }))).toEqual(["your list has something else for some of the years"]);
  });

  it("villages never filled from Hotar are filled together when Hotar surely knows them; the others are named", async () => {
    const { library, add, sat, deal } = await fromWikidata(), P = library.places;
    const vale = await add("settlement", "Vale", null), none = await add("settlement", "Nicăieri", null), start = await P.captureList();
    show(library, fakeHotar(LAWS()));
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    fireEvent.click(await screen.findByRole("button", { name: "Update all…" }));
    const box = screen.getByTestId("hotar-update-all").textContent, news = screen.getByTestId("hotar-news");
    expect(box).toMatch(/^Update 2 places, all for the first time: add up to \d+ periods/);
    expect(box).toMatch(/3 parents of today without years, as Wikidata gives them, get the years that Hotar has for them/);
    expect(news.textContent).toMatch(/1 place not filled yet that Hotar has by name only/);
    expect(news.textContent).toMatch(/1 place that Hotar does not have/);
    expect(await P.captureList()).toEqual(start);
    fireEvent.click(screen.getByRole("button", { name: "Update 2 places" }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/^From Hotar: 2 places updated/));
    const tie = async (p) => (await P.getPlace(p.id)).hotarId;
    expect([await tie(sat), await tie(deal), await tie(vale), await tie(none)]).toEqual(["siruta:1", "siruta:2", undefined, undefined]);
    for (const p of [sat, deal]) expect(await placeLabel(library, p.id, "1995")).toMatch(/, X, Județul J, România$/);
    fireEvent.click(screen.getByRole("button", { name: "Undo the update" }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/^Undone: 2 places/));
    expect(await P.captureList()).toEqual(start);
    // two places of the list for one entry: it is given to neither by itself once one has it
    const twin = await add("settlement", "Sat", "Q1"), reader = await fakeHotar(LAWS()).load(), r = await updateFromHotar({ library, reader, ids: [sat.id, twin.id] });
    expect([r.updated, r.left, await tie(twin)]).toEqual([[sat.id], 1, undefined]);
  });

  it("what Hotar has taken back is named and goes only when you confirm; what you added or decided to keep is not named", async () => {
    const S1 = "siruta:11", STATE = "h:stat", unit = (id, level, type, name) => ({ id, level, type, names: [{ name, lang: "ro" }] });
    const base = (today) => file("ohm", [village(S1, "Lunca"), unit(STATE, "state", "stat", "Statul")], [{ child: S1, parent: STATE, from: "1900", to: "1950" }, { child: S1, parent: STATE, from: today, fromAttested: true }]);
    const seen = (names, claims) => file("tablou", [village(S1, ...names), comuna], claims);
    const wrong = seen(["Lunca", " Gresit"],                            // (a stray space, as a few names in Hotar have)
       [{ child: S1, parent: "h:comuna-x", from: "1931-07-15", to: "1931-07-16" }]), right = seen(["Lunca"], []);
    const site = (tablou, today = "2026-12-01") => fakeHotar({ "ohm.json": base(today), "tablou/1931.json": tablou });
    const old = await site(wrong).load(), now = await site(right).load();
    const setup = async () => { const library = createEvidenceLibrary(freshStorage()), p = await importFromHotar({ library, reader: old, hotarId: S1 }); return { library, id: p.id }; };
    const at = (x, day) => placeLabel(x.library, x.id, day), names = async (x) => (await x.library.places.namesOf(x.id)).map((n) => n.name);
    const a = await setup();
    expect(await at(a, "1931-07-15")).toMatch(/comuna X/);
    // nothing is named while Hotar says the same, nor when its list of today has a newer date
    expect((await hotarNews({ library: a.library, reader: old })).news).toEqual([]);
    expect((await hotarNews({ library: a.library, reader: await site(wrong, "2027-02-01").load() })).news).toEqual([]);
    // a parent and a name of your own, which Hotar never had
    const mine = await a.library.places.createPlace({ kind: "commune" });
    await a.library.places.addName({ placeId: mine.id, name: "A mea", language: "ro" });
    await a.library.places.addParent({ childId: a.id, parentId: mine.id, validFrom: "1960", validTo: "1965" });
    await a.library.places.addName({ placeId: a.id, name: "Numele meu", language: "ro", alt: true });
    const start = await a.library.places.captureList(), news = await hotarNews({ library: a.library, reader: now });
    expect(news.news.map((n) => [n.back.map((b) => b.name), n.choices])).toEqual([[[expect.stringMatching(/^comuna X/), "the name Gresit"], ["whether to take back what Hotar no longer says"]]]);
    // Update all leaves it alone
    expect(await updateFromHotar({ library: a.library, reader: now, ids: [a.id] })).toMatchObject({ updated: [], left: 1 });
    expect(await a.library.places.captureList()).toEqual(start);
    // confirmed in the list: the day goes back to the state, your own stays
    show(a.library, site(right));
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    const row = await screen.findByTestId("hotar-news-row");
    expect(row.textContent).toMatch(/Hotar no longer says comuna X.*1931-07-15.*the name Gresit/);
    fireEvent.click(within(row).getByRole("button", { name: "Open" }));
    expect((await screen.findByTestId("hotar-stale")).textContent).not.toMatch(/A mea|Numele meu/);
    fireEvent.click(screen.getByRole("button", { name: /take back 2/ }));
    await waitFor(() => expect(screen.getByTestId("hotar-news").textContent).toMatch(/Nothing new to add/));
    expect([await at(a, "1931-07-15"), await at(a, "1931-07-14"), await at(a, "1962-01-01")]).toEqual(["Lunca, Statul", "Lunca, Statul", "Lunca, comuna A mea"].map((s) => expect.stringMatching(s.replace("comuna ", "(comuna )?"))));
    expect((await names(a)).sort()).toEqual(["Lunca", "Numele meu"]);
    // kept instead: nothing changes and it is not asked again, also after merging the place into another
    const b = await setup(), plan = await planHotarHistory({ library: b.library, reader: now, placeId: b.id, hotarId: S1 }), hold = Object.fromEntries([...plan.existing.filter((x) => x.stale).map((x) => [x.edge.id, "hold"]), ...plan.dropped.map((n) => [n.id, "hold"])]);
    expect(await applyHotarHistory({ library: b.library, reader: now, plan, actions: hold })).toMatchObject({ added: 0, back: 0 });
    expect([await at(b, "1931-07-15"), (await names(b)).includes("Gresit")]).toEqual([expect.stringMatching(/comuna X/), true]);
    expect((await hotarNews({ library: b.library, reader: now })).news).toEqual([]);
    const other = await b.library.places.createPlace({ kind: "settlement" });
    await b.library.places.addName({ placeId: other.id, name: "Lunca", language: "ro" });
    await mergePlaces({ library: b.library, project: createProject(), fromId: b.id, intoId: other.id });
    expect((await hotarNews({ library: b.library, reader: now })).news.flatMap((n) => n.back)).toEqual([]);
  });

  it("a period that Hotar makes longer takes the place of the shorter one: the updated place is as one filled today", async () => {
    const V = "siruta:11", STATE = "h:stat", unit = (id, level, type, name) => ({ id, level, type, names: [{ name, lang: "ro" }] });
    const units = [village(V, "Lunca"), comuna, unit("h:judet-a", "county", "județ", "A"), unit("h:judet-b", "county", "județ", "B"), unit(STATE, "state", "stat", "Statul")];
    const state = [V, "h:judet-a", "h:judet-b"].map((child) => ({ child, parent: STATE, from: "1950", to: "2000" }));
    // before: the commune on the days of two lists, the second time as an entry of its own; the state in between
    const day = (child, parent, from, to) => ({ child, parent, from, to, fromAttested: true, toAttested: true });
    const before = { "a.json": file("law", [...units, { ...comuna, id: "h:comuna-old" }], [...state, day(V, "h:comuna-x", "1968-12-20", "1968-12-21"), day("h:comuna-x", "h:judet-a", "1968-12-20", "1968-12-21"), day(V, "h:comuna-old", "1981-07-27", "1981-07-28"), day("h:comuna-old", "h:judet-b", "1981-07-27", "1981-07-28")]) };
    // now: one commune all the time, which went from one county to another
    const after = { "a.json": file("law", [...units, { ...comuna, id: "h:comuna-old" }], [...state, day(V, "h:comuna-x", "1968-12-20", "1989-04-25"), day("h:comuna-x", "h:judet-a", "1968-12-20", "1981-01-23"), day("h:comuna-x", "h:judet-b", "1981-01-23", "1989-04-25")]) };
    const old = await fakeHotar(before).load(), now = await fakeHotar(after, {}, { same: [["h:comuna-x", "h:comuna-old"]] }).load();
    const setup = async (reader) => { const library = createEvidenceLibrary(freshStorage()); return { library, id: (await importFromHotar({ library, reader, hotarId: V })).id }; };
    const edges = async ({ library, id }) => (await Promise.all((await library.places.parentEdgesOf(id)).map(async (e) => `${e.validFrom} ${e.validTo} ${now.get((await library.places.getPlace(e.parentId)).hotarId)?.id ?? "mine"}`))).sort();
    const at = (x, d) => placeLabel(x.library, x.id, d), a = await setup(old), fresh = await setup(now), start = await a.library.places.captureList();
    expect(await at(a, "1975-01-01")).toBe("Lunca, Statul");
    const news = (await hotarNews({ library: a.library, reader: now })).news;
    expect(news.map((n) => [n.periods, n.choices, n.back])).toEqual([[[{ from: "1968-12-20", to: "1989-04-24", name: "comuna X" }], [], []]]);
    const done = await updateFromHotar({ library: a.library, reader: now, ids: [a.id] });
    expect([done.updated, done.failed]).toEqual([[a.id], []]);
    expect(await edges(a)).toEqual(await edges(fresh));
    expect([await at(a, "1975-01-01"), await at(a, "1985-01-01"), await at(a, "1995-01-01")]).toEqual(["Lunca, comuna X, județul A, Statul", "Lunca, comuna X, județul B, Statul", "Lunca, Statul"]);
    expect((await hotarNews({ library: a.library, reader: now })).news).toEqual([]);
    await a.library.places.undoChanges(done.undo);
    expect(await a.library.places.captureList()).toEqual(start);
    // a parent of your own within these years: nothing is replaced or removed, it is a question
    const b = await setup(old), own = await b.library.places.createPlace({ kind: "commune" });
    await b.library.places.addName({ placeId: own.id, name: "A mea", language: "ro" });
    const wide = (await b.library.places.parentEdgesOf(b.id)).find((e) => e.validFrom === "1968-12-21");
    await b.library.places.updateParent(wide.id, { validFrom: "1973" });
    await b.library.places.addParent({ childId: b.id, parentId: own.id, validFrom: "1970", validTo: "1972" });
    const mine = await edges(b), asked = (await hotarNews({ library: b.library, reader: now })).news;
    expect(asked.map((n) => n.choices.length > 0)).not.toContain(false);
    await applyHotarHistory({ library: b.library, reader: now, plan: await planHotarHistory({ library: b.library, reader: now, placeId: b.id, hotarId: V }) });
    expect(await edges(b)).toEqual(mine);
  });

  it("a year that Hotar now dates to the month is not taken back: no question, and the place is as one filled today", async () => {
    const V = "siruta:11", unit = (id, level, type, name) => ({ id, level, type, names: [{ name, lang: "ro" }] });
    const units = [village(V, "Lunca"), unit("h:raion-a", "district", "raion", "A"), unit("h:raion-b", "district", "raion", "B"), unit("h:stat", "state", "stat", "Statul")];
    const data = (one, two, end) => ({ "a.json": file("law", units, [{ child: V, parent: "h:stat", from: "1948", to: "1968" }, { child: V, parent: "h:raion-a", from: one, to: two }, { child: V, parent: "h:raion-b", from: two, to: end }, ...["a", "b"].map((x) => ({ child: `h:raion-${x}`, parent: "h:stat", from: "1948", to: "1968" }))]) });
    const old = await fakeHotar(data("1950", "1952", "1960")).load(), now = await fakeHotar(data("1950-09", "1952-09", "1960-12")).load();
    const setup = async (reader) => { const library = createEvidenceLibrary(freshStorage()); return { library, id: (await importFromHotar({ library, reader, hotarId: V })).id }; };
    const edges = async ({ library, id }) => (await Promise.all((await library.places.parentEdgesOf(id)).map(async (e) => `${e.validFrom} ${e.validTo} ${(await library.places.getPlace(e.parentId)).hotarId}`))).sort();
    const a = await setup(old), start = await a.library.places.captureList();
    const news = (await hotarNews({ library: a.library, reader: now })).news;
    expect(news.map((n) => [n.choices, n.back])).toEqual([[[], []]]);
    const done = await updateFromHotar({ library: a.library, reader: now, ids: [a.id] });
    expect([done.updated, done.failed]).toEqual([[a.id], []]);
    expect(await edges(a)).toEqual(await edges(await setup(now)));
    expect(await edges(a)).toEqual(["1948 1950-08-31 h:stat", "1950-09-01 1952-08-31 h:raion-a", "1952-09-01 1960-11-30 h:raion-b", "1960-12-01 1967 h:stat"]);
    expect((await hotarNews({ library: a.library, reader: now })).news).toEqual([]);
    await a.library.places.undoChanges(done.undo);
    expect(await a.library.places.captureList()).toEqual(start);
    // more than the rest of that year is gone: that is taken back, and still a question
    const b = await setup(old), later = await fakeHotar(data("1951-03", "1952-09", "1960-12")).load();
    expect((await hotarNews({ library: b.library, reader: later })).news[0].choices).toContain("whether to take back what Hotar no longer says");
    // and what you decided to keep is not replaced
    const c = await setup(old), mine = (await c.library.places.parentEdgesOf(c.id)).find((e) => e.validFrom === "1950");
    await c.library.places.updateParent(mine.id, { kept: true });
    await updateFromHotar({ library: c.library, reader: now, ids: [c.id] });
    expect((await c.library.places.parentEdgesOf(c.id)).find((e) => e.id === mine.id)).toMatchObject({ validFrom: "1950", validTo: "1951" });
  });

  it("Update all takes back what Hotar no longer says only when you tick it; the rest of the period makes room for more exact days", async () => {
    const V = ["siruta:11", "siruta:12"], unit = (id, level, type, name) => ({ id, level, type, names: [{ name, lang: "ro" }] });
    const units = [village(V[0], "Lunca"), village(V[1], "Valea"), unit("h:varmegye-a", "county", "comitat", "A"), unit("h:jaras-a", "district", "járás", "J"), unit("h:stat", "state", "stat", "Statul"), unit("h:regat", "state", "stat", "Regatul")];
    const claim = (child, parent, from, to) => ({ child, parent, from, to }), day = (d) => [d, d.replace("12-30", "12-31")];
    const before = { "a.json": file("law", units, [claim(V, "h:varmegye-a", "1876", "1921"), claim("h:varmegye-a", "h:stat", "1876", "1919"), claim("h:varmegye-a", "h:regat", "1919", "1921"), claim(V, "h:regat", "1921", "1930")]) };
    // now: the county ended in 1918 or 1919, and a census saw the district
    const after = { "a.json": file("law", units, [claim(V, "h:varmegye-a", "1876", "1918-12-01..1919-12-31"), claim(V, "h:jaras-a", ...day("1900-12-30")), claim("h:jaras-a", "h:varmegye-a", ...day("1900-12-30")), claim("h:varmegye-a", "h:stat", "1876", "1919"), claim(V, "h:regat", "1919", "1930")]) };
    const old = await fakeHotar(before).load(), hotar = fakeHotar(after), now = await hotar.load(), library = createEvidenceLibrary(freshStorage());
    for (const hotarId of V) await importFromHotar({ library, reader: old, hotarId });
    const places = (await library.places.listPlaces()).filter((p) => V.includes(p.hotarId)).sort((x, y) => x.hotarId.localeCompare(y.hotarId)), at = (d) => Promise.all(places.map((p) => placeLabel(library, p.id, d))), start = await library.places.captureList();
    const news = (await hotarNews({ library, reader: now })).news;
    expect(news.map((n) => n.choices)).toEqual([["whether to take back what Hotar no longer says"], ["whether to take back what Hotar no longer says"]]);
    // without your word nothing happens
    expect(await updateFromHotar({ library, reader: now, ids: places.map((p) => p.id) })).toMatchObject({ updated: [], left: 2 });
    expect(await library.places.captureList()).toEqual(start);
    let done;
    render(<HotarNews library={library} hotar={hotar} version={0} act={(label, fn) => { done = fn(); }} onOpen={() => {}} Name={({ id }) => <span>{places.find((p) => p.id === id)?.hotarId}</span>} />);
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    fireEvent.click(await screen.findByRole("button", { name: "Update all…" }));
    const box = screen.getByRole("checkbox", { name: /Also take back what Hotar no longer says, at 2 places/ });
    expect(box.checked).toBe(false);
    expect(screen.getByRole("button", { name: "Update 0 places" }).disabled).toBe(true);
    expect(screen.getByTestId("hotar-back-all").textContent).toMatch(/siruta:11: .*A.*\(1920\)/);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Update 2 places" }));
    await waitFor(() => expect(done).toBeTruthy());
    expect(await done).toMatch(/^From Hotar: 2 places updated.*2 taken back/);
    expect(await at("1900-12-30")).toEqual([expect.stringContaining("Lunca, "), expect.stringContaining("Valea, ")]);
    for (const label of await at("1900-12-30")) expect(label).toMatch(/J, .*A, Statul$/);
    for (const label of await at("1890-06-01")) expect(label).toMatch(/A, Statul$/);
    for (const label of await at("1920-06-01")) expect(label).toMatch(/^(Lunca|Valea), Regatul$/);
    fireEvent.click(await screen.findByRole("button", { name: "Undo the update" }));
    await done;
    await waitFor(async () => expect(await library.places.captureList()).toEqual(start));
  });

  it("an old village says which one it later joined, with the source; nothing in the list changes, and today's villages read nothing", async () => {
    const claims = ["h:sat-a", "rohgis:1", "siruta:1"].map((child) => ({ child, parent: "h:comuna-x", from: "1956-02-21", to: "1956-02-22" }));
    const files = { "a.json": file("census1956", [village("h:sat-a", "Boboteni"), village("rohgis:1", "Datcu"), village("siruta:1", "Hangu"), comuna], claims) };
    const joined = [["h:sat-a", "siruta:1", "Law 2/1968"], ["rohgis:1", "siruta:1", "Romanian Wikipedia, Hangu"], ["siruta:1", "siruta:1", "itself"], ["h:none", "siruta:1"], ["h:comuna-x", "h:none"], "nonsense"], absorbed = [["h:sat-half", "siruta:1", "part"]];
    const hotar = () => fakeHotar(files, {}, { joined, absorbed }), reader = await hotar().load();
    expect(["h:sat-a", "rohgis:1", "h:sat-half", "siruta:1", "h:none", "h:comuna-x", null].map((id) => { const j = reader.joined(id); return j && [j.id, j.name, j.year, j.source]; })).toEqual([["siruta:1", "Hangu", "1968", "Law 2/1968"], ["siruta:1", "Hangu", null, "Romanian Wikipedia, Hangu"], ["siruta:1", "Hangu", null, null], null, null, null, null]);
    expect((await fakeHotar(files).load()).joined("h:sat-a")).toBeNull();                      // a file without the list
    const library = createEvidenceLibrary(freshStorage()), at = {};
    for (const id of ["h:sat-a", "siruta:1"]) at[id] = (await importFromHotar({ library, reader, hotarId: id })).id;
    const start = await library.places.captureList(), lazy = hotar(), loads = vi.fn(() => lazy.load());
    show(library, { load: loads });
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Hangu/ }));
    await screen.findByTestId("place-detail");
    expect(loads).not.toHaveBeenCalled();
    // the other way round, on a button: the villages that joined it, and the one of them in your list
    fireEvent.click(screen.getByRole("button", { name: "Villages that joined it" }));
    const by = await screen.findByTestId("hotar-joined-by");
    expect([by.textContent.startsWith("2 villages later joined Hangu"), ...within(by).getAllByRole("listitem").map((x) => x.textContent)]).toEqual([true, "Boboteni, in 1968 (Law 2/1968); in 1956: comuna X In your list", "Datcu, year not given (Romanian Wikipedia, Hangu); in 1956: comuna X"]);
    fireEvent.click(within(by).getByRole("button", { name: "Open Boboteni in your list" }));
    expect(await screen.findByTestId("hotar-joined")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Villages that joined it" })).toBeNull();
    expect([reader.joinedBy("h:sat-a"), reader.joinedBy("h:none")]).toEqual([[], []]);
    fireEvent.click(screen.getByRole("button", { name: /^Hangu/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Villages that joined it" }));
    fireEvent.click(await screen.findByRole("button", { name: "Hide" }));
    expect(screen.queryByTestId("hotar-joined-by")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Boboteni/ }));
    const note = await screen.findByTestId("hotar-joined");
    expect(note.textContent).toMatch(/^Later part of Hangu.*: joined it in 1968\. From Hotar: Law 2\/1968\./);
    expect(within(note).getByRole("link").href).toMatch(/#place=siruta:1$/);
    expect(await library.places.captureList()).toEqual(start);
    // and in Look up, before it is imported
    fireEvent.click(screen.getByRole("button", { name: /Look up/ }));
    fireEvent.change(screen.getByLabelText("Look up place"), { target: { value: "Datcu" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect((await screen.findByText(/later part of Hangu$/)).textContent).toBe("later part of Hangu");
    cleanup();
    // offline, the place opens without the note
    show(library, { load: () => Promise.reject(new Error("offline")) });
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Boboteni/ }));
    await screen.findByTestId("place-detail");
    expect([screen.queryByTestId("hotar-joined"), screen.queryByRole("alert")]).toEqual([null, null]);
    fireEvent.click(screen.getByRole("button", { name: "Villages that joined it" }));
    await screen.findByText(/offline/);
  });

  it("a renamed village is called by today's name, found by the old one, and put right where it was imported by the old one", async () => {
    const old = file("rohgis", [village("siruta:1", "Porcăreț"), comuna], [{ child: "siruta:1", parent: "h:comuna-x", from: "1904-01-01", to: "1905-01-01" }]);
    const now = file("wikidata", [village("siruta:1", "Stejaru", "Stejarul")], []), files = { "rohgis/1904.json": old, "wikidata/today.json": now }, reader = await fakeHotar(files).load();
    expect(reader.search("Porcăreț").map((x) => [x.name, x.as])).toEqual([["Stejaru", "Porcăreț"]]);
    expect(reader.search("stejaru").map((x) => [x.name, x.as])).toEqual([["Stejaru", undefined]]);
    const library = createEvidenceLibrary(freshStorage()), ro = async (id) => (await library.places.namesAt(id, "2020", { language: "ro" })).map((n) => [n.name, !!n.alt]);
    const fresh = await importFromHotar({ library, reader, hotarId: "siruta:1" });
    expect(await ro(fresh.id)).toEqual([["Stejaru", false], ["Porcăreț", true], ["Stejarul", true]]);
    expect((await hotarNews({ library, reader })).news).toEqual([]);
    // as an earlier version left it
    for (const n of await library.places.namesOf(fresh.id)) await library.places.updateName(n.id, { alt: n.name !== "Porcăreț" });
    expect((await hotarNews({ library, reader })).news).toMatchObject([{ parents: 0, names: 0, rename: "Stejaru" }]);
    show(library, fakeHotar(files));
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    const row = await screen.findByTestId("hotar-news-row");
    expect(row.textContent).toMatch(/today's name is Stejaru/);
    fireEvent.click(within(row).getByRole("button", { name: "Open" }));
    expect((await screen.findByTestId("hotar-rename")).textContent).toMatch(/Main name: Stejaru, as today\. Porcăreț stays as an older name\./);
    fireEvent.click(screen.getByRole("button", { name: /correct the main name$/ }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/Main name: Stejaru\./));
    expect(await ro(fresh.id)).toEqual([["Stejaru", false], ["Porcăreț", true], ["Stejarul", true]]);
    // a main name you gave yourself is yours
    for (const n of await library.places.namesOf(fresh.id)) await library.places.updateName(n.id, { alt: true });
    await library.places.addName({ placeId: fresh.id, name: "Stejaru de Sus", language: "ro" });
    expect((await hotarNews({ library, reader })).news).toEqual([]);
  });

  it("an older name says when it was seen, from the sources that describe one time", async () => {
    const day = (from, to, more = { fromAttested: true, toAttested: true }) => [{ child: "siruta:1", parent: "h:comuna-x", from, to, ...more }];
    const files = {
      "a.json": file("tablou1931", [village("siruta:1", "Porcăreț"), comuna], day("1931-07-15", "1931-07-16")), "b.json": file("census1956", [village("siruta:1", "Porcăreț"), comuna], day("1956-02-21", "1956-02-22")),
      "c.json": file("dictionary", [village("siruta:1", "Porcărețul"), comuna], day("1898..1902", "1898..1902", {})), "d.json": file("wikidata", [village("siruta:1", "Stejaru", "Stejarul"), comuna], day("2026-01-01", undefined, { fromAttested: true })),
      // a law of one day: how long it possibly stayed so differs from place to place
      "g.json": file("law1968", [village("siruta:1", "Stejaru Nou"), village("siruta:2", "Alta"), comuna], [...day("1968-12-20", "1968-12-21..1981-07-27", { fromAttested: true }), { child: "siruta:2", parent: "h:comuna-x", from: "1968-12-20", to: "1968-12-21", fromAttested: true, toAttested: true }]),
      // a source of a whole period, and a file of two sources that does not say which one has the name: no years from them
      "e.json": file("law", [village("siruta:1", "Stejăriș"), comuna], day("1950", "1968", {})), "f.json": { ...file("x1931", [village("siruta:1", "Stejărel"), comuna], day("1931-07-15", "1931-07-16")), sources: { x1931: { title: "X" }, tablou1931: { title: "tablou1931" } } },
    };
    const library = createEvidenceLibrary(freshStorage()), reader = await fakeHotar(files).load(), place = await importFromHotar({ library, reader, hotarId: "siruta:1" });
    const kept = async () => Object.fromEntries((await library.places.namesOf(place.id)).map((n) => [n.name, n.seen]));
    const want = { Stejaru: ["today"], Stejarul: undefined, "Porcăreț": ["1931", "1956"], "Porcărețul": ["1898–1902"], "Stejaru Nou": ["1968"], "Stejăriș": undefined, "Stejărel": undefined };
    expect(await kept()).toEqual(want);
    await library.places.addName({ placeId: place.id, name: "La Porci", language: "ro", alt: true });
    show(library, fakeHotar(files));
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Stejaru/ }));
    const text = async (name) => (await screen.findAllByTestId("place-name")).map((r) => r.textContent).find((t) => t.startsWith(`${name}ro`));
    expect([await text("Stejaru"), await text("Porcăreț"), await text("Porcărețul"), await text("Stejăriș"), await text("La Porci")].map((t) => t.match(/ro(today|always|no years given|in [\d–]+(?: and \d+)?)/)[1]))
      .toEqual(["today", "in 1931 and 1956", "in 1898–1902", "no years given", "always"]);
    // names imported before this was kept: not news, but noted with the next Fill history
    const older = createEvidenceLibrary(freshStorage()), p = await importFromHotar({ library: older, reader: { ...reader, seen: () => [] }, hotarId: "siruta:1" });
    expect((await hotarNews({ library: older, reader })).news).toEqual([]);
    const plan = await planHotarHistory({ library: older, reader, placeId: p.id, hotarId: "siruta:1" });
    expect(plan.seen).toHaveLength(4);
    await applyHotarHistory({ library: older, reader, plan });
    expect(Object.fromEntries((await older.places.namesOf(p.id)).map((n) => [n.name, n.seen]))).toEqual(want);
  });

  it("a replaced id is followed to its new entry: over several steps, to one entry only, never for an id Hotar still has", async () => {
    const claim = (child) => [{ child, parent: "h:comuna-y", from: "1931-07-15", to: "1931-07-16" }], y = { ...comuna, id: "h:comuna-y" };
    const before = { "tablou/1931.json": file("tablou1931", [village("h:sat-a", "Porcăreț"), village("h:sat-b", "Bobești"), village("h:sat-c", "Cucești"), comuna], ["h:sat-a", "h:sat-b", "h:sat-c"].map((child) => ({ child, parent: "h:comuna-x", from: "1931-07-15", to: "1931-07-16" }))) };
    const after = { "tablou/1931.json": file("tablou1931", [village("siruta:1", "Porcăreț"), village("siruta:2", "Bobești"), village("siruta:3", "Cucești de Sus"), village("siruta:4", "Cucești de Jos"), y], claim(["siruta:1", "siruta:2"])) };
    const moved = [["h:sat-a", "h:sat-a2", "matched"], ["h:sat-a2", "siruta:1", "matched"], ["h:comuna-x", "h:comuna-y"], ["h:sat-c", "siruta:3"], ["h:sat-c", "siruta:4"], ["siruta:2", "siruta:1"], ["h:loop", "h:loop2"], ["h:loop2", "h:loop"], "nonsense", ["h:sat-b"]];
    const hotar = () => fakeHotar(after, {}, { moved }), reader = await hotar().load(), of = (id) => reader.get(id)?.id ?? null;
    expect(["h:sat-a", "h:sat-a2", "h:comuna-x", "siruta:2", "h:sat-c", "h:sat-b", "h:loop"].map(of)).toEqual(["siruta:1", "siruta:1", "h:comuna-y", "siruta:2", null, null, null]);
    expect(reader.match({ hotarId: "h:sat-c", names: ["Cucești"] })).toMatchObject({ sure: false, found: [{ id: "siruta:3" }, { id: "siruta:4" }] });
    const library = createEvidenceLibrary(freshStorage()), old = await fakeHotar(before).load(), places = {};
    for (const id of ["h:sat-a", "h:sat-b", "h:sat-c"]) places[id] = (await importFromHotar({ library, reader: old, hotarId: id })).id;
    const units = (await library.places.listPlaces()).length, tie = async (id) => (await library.places.getPlace(places[id])).hotarId;
    // the same history under new ids: nothing to add, and no second commune
    const plan = await planHotarHistory({ library, reader, placeId: places["h:sat-a"], hotarId: "h:sat-a" });
    expect([plan.hotarId, resolveHotarPlan(plan).add]).toEqual(["siruta:1", []]);
    show(library, hotar());
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    await screen.findByText(/2 places followed to their new entry in Hotar/);          // the village and its commune
    expect(screen.getByTestId("hotar-news").textContent).toMatch(/2 places whose entry Hotar no longer has/);
    expect([await tie("h:sat-a"), await tie("h:sat-b"), await tie("h:sat-c")]).toEqual(["siruta:1", "h:sat-b", "h:sat-c"]);
    expect(await library.places.listPlaces()).toHaveLength(units);
    // a village of the list that Hotar now counts as another one of it: told, and left as it is
    const twin = await library.places.createPlace({ kind: "settlement", hotarId: "h:sat-a2" });
    expect(await followHotar({ library, reader })).toEqual({ followed: 0, doubled: [{ placeId: twin.id, otherId: places["h:sat-a"] }] });
    expect((await library.places.getPlace(twin.id)).hotarId).toBe("h:sat-a2");
    // and importing by the new id finds the place tied by the old one
    await library.places.updatePlace(twin.id, { hotarId: null }); await library.places.updatePlace(places["h:sat-a"], { hotarId: "h:sat-a" });
    expect((await importFromHotar({ library, reader, hotarId: "siruta:1" })).id).toBe(places["h:sat-a"]);
  });

  it("a village that Hotar counts as merged into another is told, never followed", async () => {
    const claim = (child) => [{ child, parent: "h:comuna-x", from: "1931-07-15", to: "1931-07-16" }];
    const old = await fakeHotar({ "a.json": file("tablou1931", [village("h:sat-a", "Bobești"), comuna], claim("h:sat-a")) }).load();
    const now = () => fakeHotar({ "a.json": file("tablou1931", [village("siruta:1", "Iana"), comuna], claim("siruta:1")) }, {}, { moved: [["h:sat-a", "h:sat-a2", "spelling"]], absorbed: [["h:sat-a2", "siruta:1", "merged into it"]] });
    const library = createEvidenceLibrary(freshStorage()), reader = await now().load(), place = await importFromHotar({ library, reader: old, hotarId: "h:sat-a" });
    expect([reader.get("h:sat-a"), reader.partOf("h:sat-a").map((x) => x.name), reader.partOf("siruta:1"), reader.partOf(null)]).toEqual([null, ["Iana"], [], []]);
    expect(await followHotar({ library, reader })).toEqual({ followed: 0, doubled: [] });
    show(library, now());
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    await waitFor(() => expect(screen.getByTestId("hotar-news").textContent).toMatch(/Bobești.*later merged into Iana/));
    fireEvent.click(within(screen.getByTestId("hotar-news")).getByText("Open"));
    fireEvent.click(await screen.findByRole("button", { name: "Fill history from Hotar…" }).catch(() => screen.getByText(/part of another one/)));
    expect(await screen.findByText(/part of another one, into which it was later merged/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "This one" })).toBeTruthy();
    expect((await library.places.getPlace(place.id)).hotarId).toBe("h:sat-a");
  });

  it("a place whose entry Hotar replaced is named, and tied to the new one when you choose it", async () => {
    const claim = (child) => [{ child, parent: "h:comuna-x", from: "1931-07-15", to: "1931-07-16" }];
    const before = await fakeHotar({ "tablou/1931.json": file("tablou1931", [village("h:sat-porcaret", "Porcăreț"), comuna], claim("h:sat-porcaret")) }).load();
    const library = createEvidenceLibrary(freshStorage()), place = await importFromHotar({ library, reader: before, hotarId: "h:sat-porcaret" });
    show(library, fakeHotar({ "wikidata/today.json": file("wikidata", [village("siruta:1", "Stejaru")], []), "tablou/1931.json": file("tablou1931", [village("siruta:1", "Porcăreț"), comuna], claim("siruta:1")) }));
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Check Hotar for news" }));
    await screen.findByText(/1 place whose entry Hotar no longer has/);
    await waitFor(() => expect(screen.getByTestId("hotar-news-row").textContent).toMatch(/Porcăreț/));
    fireEvent.click(within(screen.getByTestId("hotar-news-row")).getByRole("button", { name: "Open" }));
    fireEvent.click(await screen.findByRole("button", { name: "This one" }));
    expect(screen.getByTestId("hotar-history").textContent).not.toMatch(/Hotar no longer has/);
    fireEvent.click(await screen.findByRole("button", { name: /^Add 0 parents, add 1 name, correct the main name/ }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/Main name: Stejaru/));
    expect((await library.places.getPlace(place.id)).hotarId).toBe("siruta:1");
    expect((await library.places.nameAt(place.id, "2020", { language: "ro" })).name).toBe("Stejaru");
    expect((await library.places.parentEdgesOf(place.id))).toHaveLength(1);
  });

  it("offline, it says so and changes nothing", async () => {
    const { library } = await clujFromWikidata();
    show(library, undefined);
    fireEvent.click(within(await open()).getByRole("button", { name: "Fill history from Hotar…" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Hotar could not be reached .* Nothing was changed\./);
    expect(await all(library)).toHaveLength(2);
  });

  it("Look up finds a village in Hotar and imports it", async () => {
    const library = createEvidenceLibrary(freshStorage());
    show(library, fakeHotar());
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.click(await screen.findByRole("button", { name: "Look up and import…" }));
    fireEvent.change(screen.getByLabelText("Look up place"), { target: { value: "Sălciile" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const box = screen.getByTestId("place-lookup");
    expect((await within(box).findByText("(Hotar)")).parentElement.textContent).toMatch(/Sălciile.*județul Prahova, România/);
    fireEvent.click(within(box).getByRole("button", { name: "Import" }));
    await waitFor(async () => expect((await library.places.listPlaces()).some((p) => p.hotarId === SALCIILE)).toBe(true));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toMatch(/^Imported Sălciile with its history\. 1 period left empty: open Fill history/));
  });
});
