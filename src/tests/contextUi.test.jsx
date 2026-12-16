import { describe, it, expect, afterEach, beforeEach } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { useContextLanes } from "../hooks/useContextLanes.js";
import { createProject } from "../models/project.js";
import { freshStorage } from "./evidenceHelpers.js";
import { createEvidenceLibrary } from "../evidence/index.js";

afterEach(() => { cleanup(); window.history.pushState({}, "", "/"); });

/** A stand-in Wikidata client (the same methods as src/context/wikidata.js). */
function fakeWikidata() {
  const calls = [];
  const log = (name, ...a) => calls.push([name, ...a]);
  return {
    calls,
    searchPlace: async (t) => { log("search", t); return t === "Cluj" ? [{ qid: "Q100188", label: "Cluj-Napoca", description: "municipiu", country: "România", settlement: true }] : []; },
    placeHistory: async (q) => { log("history", q); return { states: [{ qid: "Q28513", label: "Austria-Hungary", from: 1867, to: 1918 }, { qid: "Q203493", label: "Kingdom of Romania", from: 1918, to: 1947 }], county: "Cluj County" }; },
    placeEvents: async (q, f, t) => { log("place", q, f, t); return [{ id: "wd:Q1", label: "Cluj bombing", year: 1944, source: "wikidata" }]; },
    stateEvents: async (q, f, t) => { log("state", q, f, t); return q === "Q28513" ? [{ id: "wd:Q2", label: "Hungarian law", year: 1890, source: "wikidata" }] : [{ id: "wd:Q3", label: "Great Union (wd)", year: 1918, source: "wikidata" }]; },
    globalEvents: async (f, t) => { log("global", f, t); return [{ id: "wd:Q4", label: "First World War", year: 1914, end: 1918, source: "wikidata" }]; },
    placePeople: async (q, f, t) => { log("people", q, f, t); return [{ id: "wdp:Q9", name: "Emil Racoviță", born: 1868, died: 1947, how: ["died"], links: 40, kind: "person", source: "wikidata" }]; },
    refresh: async () => { log("refresh"); },
  };
}

function Harness({ initial, wikidata, library = createEvidenceLibrary(freshStorage()) }) {
  const [project, setProject] = useState(initial);
  const [lib] = useState(library);
  const ctx = useContextLanes({ project, people: project.people, storage: null, library: lib, updateProject: (fn) => setProject((p) => fn(p)), wikidata, debounceMs: 0 });
  return (
    <div>
      <button onClick={() => setProject((p) => ({ ...p, settings: { ...p.settings, ctxNotablePeople: !p.settings.ctxNotablePeople } }))}>people</button>
      <button onClick={() => ctx.refresh()}>refresh</button>
      {ctx.lanes.map((l) => <div key={l.id} data-testid={`lane-${l.id}`}>{l.chips.map((c) => `[${c.label}]`).join("")} {l.items.map((i) => `${i.kind === "person" ? "*" : ""}${i.label}@${i.opacity}`).join("|")}</div>)}
      <output data-testid="resolved">{JSON.stringify(ctx.resolved)}</output>
      <output data-testid="settings">{JSON.stringify({ placeLinks: project.settings.placeLinks, placeLinkAuto: project.settings.placeLinkAuto, contextPlaces: project.settings.contextPlaces })}</output>
      {Object.keys(ctx.resolved).map((k) => <button key={k} onClick={() => ctx.choose(k, ctx.resolved[k].placeId)}>{`confirm ${k}`}</button>)}
      <output data-testid="loading">{String(ctx.loading)}</output>
      <output data-testid="ctx-error">{ctx.error}</output>
      <button onClick={() => setProject((p) => ({ ...p, settings: { ...p.settings, ctxSource: p.settings.ctxSource === "builtin" ? "wikidata" : "builtin" } }))}>switch source</button>
    </div>
  );
}

describe("Context lanes looked up from the board (B3)", () => {
  it("a person born in Cluj: the place is found, its history and events fetched, countries at the time", async () => {
    const wd = fakeWikidata();
    const initial = { ...createProject("T"), people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Cluj" }, death: { year: 1950 } }] };
    render(<Harness initial={initial} wikidata={wd} />);
    await waitFor(() => expect(screen.getByTestId("lane-local").textContent).toMatch(/\[Cluj-Napoca\].*Cluj bombing@1/));
    expect(JSON.parse(screen.getByTestId("resolved").textContent)).toMatchObject({ cluj: { qid: "Q100188", label: "Cluj-Napoca", auto: true } });
    await waitFor(() => expect(screen.getByTestId("lane-national").textContent).toMatch(/\[Austria-Hungary\]\[Romania\].*Hungarian law@1/));
    expect(screen.getByTestId("lane-global").textContent).toMatch(/First World War@1/);
    expect(screen.getByTestId("lane-local").textContent).not.toMatch(/Săhăteni/);
    expect(wd.calls.map((c) => c[0])).toEqual(["search", "history", "place", "global", "state", "state"]);
    // nothing new: no more calls
    await new Promise((r) => setTimeout(r, 30));
    expect(wd.calls).toHaveLength(6);
  });

  it("a failing lookup does not stop the others; answers show as they come; the failure is retried next time", async () => {
    const wd = fakeWikidata();
    let failState = true;
    const stateEvents = wd.stateEvents;
    wd.stateEvents = async (q, f, t) => { if (q === "Q28513" && failState) { wd.calls.push(["state-fail", q]); throw new Error("Wikidata answered 502"); } return stateEvents(q, f, t); };
    const initial = { ...createProject("T"), people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Cluj" }, death: { year: 1950 } }] };
    const { rerender } = render(<Harness initial={initial} wikidata={wd} />);
    await waitFor(() => expect(screen.getByTestId("lane-national").textContent).toMatch(/Great Union \(wd\)@1/));
    expect(screen.getByTestId("lane-local").textContent).toMatch(/Cluj bombing@1/);              // kept despite the failure
    expect(screen.getByTestId("lane-national").textContent).not.toMatch(/Hungarian law/);
    expect(screen.getByTestId("loading").textContent).toBe("false");
    expect(wd.calls.filter((c) => c[0] === "state-fail")).toHaveLength(1);
    void rerender;
  });

  it("notable people only while switched on; Refresh history looks everything up again and keeps the place matches", async () => {
    const wd = fakeWikidata();
    const initial = { ...createProject("T"), people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Cluj" }, death: { year: 1950 } }] };
    render(<Harness initial={initial} wikidata={wd} />);
    await waitFor(() => expect(screen.getByTestId("loading").textContent).toBe("false"));
    await waitFor(() => expect(screen.getByTestId("lane-national").textContent).toMatch(/Hungarian law/));
    expect(wd.calls.some((c) => c[0] === "people")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "people" }));
    await waitFor(() => expect(screen.getByTestId("lane-local").textContent).toMatch(/\*Emil Racoviță \(1868–1947\)@1/));
    expect(wd.calls.filter((c) => c[0] === "people")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "people" }));                  // off: hidden, no new calls
    await waitFor(() => expect(screen.getByTestId("lane-local").textContent).not.toMatch(/Racoviță/));
    const before = wd.calls.length;
    const resolvedBefore = screen.getByTestId("resolved").textContent;
    fireEvent.click(screen.getByRole("button", { name: "refresh" }));
    await waitFor(() => expect(wd.calls.slice(before).map((c) => c[0])).toEqual(["refresh", "history", "place", "global", "state", "state"]));
    expect(screen.getByTestId("resolved").textContent).toBe(resolvedBefore);          // your place matches kept
    expect(wd.calls.slice(before).some((c) => c[0] === "search")).toBe(false);
  });

  it("places are linked in the gazetteer: found ones are suggestions until confirmed; the old matches move over once", async () => {
    const wd = fakeWikidata();
    const library = createEvidenceLibrary(freshStorage());
    const initial = { ...createProject("T"), people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Cluj" }, death: { year: 1950 } }] };
    render(<Harness initial={initial} wikidata={wd} library={library} />);
    await waitFor(() => expect(screen.getByTestId("lane-local").textContent).toMatch(/Cluj bombing@1/));
    const places = await library.places.listPlaces();
    expect(places.map((p) => p.wikidataId)).toEqual(["Q100188"]);
    let settings = JSON.parse(screen.getByTestId("settings").textContent);
    expect(settings).toEqual({ placeLinks: { cluj: places[0].id }, placeLinkAuto: { cluj: true } });
    fireEvent.click(screen.getByRole("button", { name: "confirm cluj" }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId("settings").textContent).placeLinkAuto).toEqual({}));
    await waitFor(() => expect(JSON.parse(screen.getByTestId("resolved").textContent).cluj.auto).toBe(false));
    cleanup();
    // an older project: its matches become links (no network); "none" stays none; the same item is one place
    const wd2 = fakeWikidata();
    const old = { ...createProject("T", { settings: { contextPlaces: { cluj: { qid: "Q100188", label: "Cluj-Napoca", description: "municipiu", auto: false }, sahateni: "none", ploiesti: { qid: "Q172417", label: "Ploiești", auto: true } } } }),
      people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Cluj" }, death: { year: 1950 } }] };
    render(<Harness initial={old} wikidata={wd2} library={library} />);
    await waitFor(() => expect(JSON.parse(screen.getByTestId("settings").textContent).contextPlaces).toBeUndefined());
    settings = JSON.parse(screen.getByTestId("settings").textContent);
    expect(settings.placeLinks).toMatchObject({ cluj: places[0].id, sahateni: "none" });
    expect(settings.placeLinkAuto).toEqual({ ploiesti: true });
    expect((await library.places.listPlaces()).map((p) => p.wikidataId).sort()).toEqual(["Q100188", "Q172417"]);
    await waitFor(() => expect(screen.getByTestId("lane-local").textContent).toMatch(/Cluj bombing@1/));
    expect(wd2.calls.some((c) => c[0] === "search")).toBe(false);                     // nothing looked up again
  });

  it("a place without a Wikidata item (GeoNames, by hand) shows its chip and is not looked up", async () => {
    const wd = fakeWikidata();
    const library = createEvidenceLibrary(freshStorage());
    const village = await library.places.createPlace({ kind: "settlement" });
    await library.places.addName({ placeId: village.id, name: "Sohodol", language: "ro" });
    const initial = { ...createProject("T", { settings: { placeLinks: { sohodol: village.id } } }), people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Sohodol" }, death: { year: 1950 } }] };
    render(<Harness initial={initial} wikidata={wd} library={library} />);
    await waitFor(() => expect(screen.getByTestId("lane-local").textContent).toMatch(/\[Sohodol\]/));
    await waitFor(() => expect(wd.calls.map((c) => c[0])).toEqual(["global"]));
  });

  it("Built-in only makes no calls", async () => {
    const wd = fakeWikidata();
    const initial = { ...createProject("T", { settings: { ctxSource: "builtin" } }), people: [{ id: "a", name: "Ion", birth: { year: 1850, place: "Ploiești" }, death: { year: 1920 } }] };
    render(<Harness initial={initial} wikidata={wd} />);
    await new Promise((r) => setTimeout(r, 30));
    expect(wd.calls).toEqual([]);
    expect(screen.getByTestId("lane-local").textContent).toMatch(/\[Ploiești\].*Railway reaches Ploiești/);
  });
});

describe("Context lanes on the timeline (B3)", () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  });

  it("the sample board shows its places as chips; a chip fades its events; the source switch; the Places panel", async () => {
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const chips = await screen.findByTestId("ctx-chips-local");
    expect(within(chips).getAllByRole("button").map((b) => b.textContent)).toEqual(expect.arrayContaining(["Săhăteni", "Ploiești"]));
    const ploiesti = within(chips).getByRole("button", { name: "Ploiești" });
    expect(ploiesti.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(ploiesti);
    await waitFor(() => expect(within(screen.getByTestId("ctx-chips-local")).getByRole("button", { name: "Ploiești" }).getAttribute("aria-pressed")).toBe("false"));
    expect(within(screen.getByTestId("ctx-chips-national")).getByRole("button", { name: "Romania" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Context source"), { target: { value: "builtin" } });
    await waitFor(() => expect(screen.getByLabelText("Context source").value).toBe("builtin"));
    fireEvent.click(screen.getByRole("button", { name: "Places" }));
    const panel = await screen.findByTestId("places-panel");
    expect(within(panel).getAllByTestId("place-row").length).toBeGreaterThanOrEqual(2);
    expect(panel.textContent).toMatch(/Built-in only: nothing is looked up/);
  });

  it("a context lane grows with its periods; drag its bottom edge to resize, double-click for automatic (gazetteer review)", async () => {
    const { default: App } = await import("../App.jsx");
    render(<App />);
    await screen.findByTestId("ctx-chips-local");
    const track = () => document.querySelector('[data-lane="ctx:global"]');
    const auto = parseFloat(track().style.height);
    expect(auto).toBeGreaterThanOrEqual(56);
    // the periods drawn never reach the dots row
    const handle = screen.getByTestId("ctx-resize-global");
    fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 160, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 160, pointerId: 1 });
    await waitFor(() => expect(parseFloat(track().style.height)).toBe(Math.min(auto + 60, 56 + 12 * 15)));
    // smallest: what does not fit is counted
    fireEvent.pointerDown(handle, { clientY: 300, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 0, pointerId: 1 });
    await waitFor(() => expect(parseFloat(track().style.height)).toBe(56));
    if (auto > 56) expect(within(track()).getByTestId("ctx-more").textContent).toMatch(/^\+\d+ more$/);
    // keys, then double-click: automatic again
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    await waitFor(() => expect(parseFloat(track().style.height)).toBe(71));
    fireEvent.doubleClick(handle);
    await waitFor(() => expect(parseFloat(track().style.height)).toBe(auto));
  });
});

describe("Switching to Built-in only during a lookup (2026-12-16)", () => {
  it("clears 'looking up…' at once; back on Wikidata, the lookups start again", async () => {
    const wd = fakeWikidata();
    let answer;
    const search = wd.searchPlace;
    wd.searchPlace = (t) => { wd.calls.push(["search-held", t]); return new Promise((r) => { answer = () => r(search(t)); }); };   // Wikidata busy
    const initial = { ...createProject("T"), people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Cluj" }, death: { year: 1950 } }] };
    render(<Harness initial={initial} wikidata={wd} />);
    await waitFor(() => expect(screen.getByTestId("loading").textContent).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: "switch source" }));                 // Built-in only
    await waitFor(() => expect(screen.getByTestId("loading").textContent).toBe("false"));
    answer();                                                                                 // the late answer is ignored
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByTestId("loading").textContent).toBe("false");
    expect(JSON.parse(screen.getByTestId("resolved").textContent)).toEqual({});
    wd.searchPlace = search;
    fireEvent.click(screen.getByRole("button", { name: "switch source" }));                 // back to Wikidata
    await waitFor(() => expect(screen.getByTestId("lane-local").textContent).toMatch(/\[Cluj-Napoca\].*Cluj bombing@1/));
    expect(screen.getByTestId("loading").textContent).toBe("false");
  });

  it("an old Wikidata error is not shown on Built-in only", async () => {
    const wd = fakeWikidata();
    wd.globalEvents = async () => { throw new Error("Wikidata answered 502"); };
    const initial = { ...createProject("T"), people: [{ id: "a", name: "Ana Pop", birth: { year: 1880, place: "Cluj" }, death: { year: 1950 } }] };
    render(<Harness initial={initial} wikidata={wd} />);
    await waitFor(() => expect(screen.getByTestId("ctx-error").textContent).toMatch(/Wikidata did not answer 1 lookup/));
    fireEvent.click(screen.getByRole("button", { name: "switch source" }));
    await waitFor(() => expect(screen.getByTestId("ctx-error").textContent).toBe(""));
  });
});
