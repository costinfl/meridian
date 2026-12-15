import { describe, it, expect, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { searchLibrary } from "./searchHelpers.js";
import { createSearchService } from "../search/index.js";
import PlacesSection from "../components/evidence/PlacesSection.jsx";
import { createProject } from "../models/project.js";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** A stand-in Wikidata: Craiova → Dolj County → Romania. */
function fakeWikidata() {
  const D = {
    Q12345: { qid: "Q12345", types: ["municipality of Romania", "city"], coordinates: { lat: 44.33, lon: 23.82 }, geonamesIds: [], names: [{ name: "Craiova", language: "ro" }, { name: "Krajowa", language: "de" }], parents: [{ qid: "QDOLJ", from: null, to: null }] },
    QDOLJ: { qid: "QDOLJ", types: ["county of Romania"], coordinates: null, geonamesIds: [], names: [{ name: "Județul Dolj", language: "ro" }], parents: [{ qid: "Q218", from: null, to: null }] },
    Q218: { qid: "Q218", types: ["country"], coordinates: null, geonamesIds: [], names: [{ name: "România", language: "ro" }], parents: [] },
  };
  return {
    searchPlace: async (t) => (/craiova/i.test(t) ? [{ qid: "Q12345", label: "Craiova", description: "municipiu în județul Dolj", country: "România" }] : []),
    placeDetails: async (qid) => structuredClone(D[qid]),
    byGeonamesId: async () => null,
  };
}

function Harness({ library, initial }) {
  const [project, setProject] = useState(initial);
  return (
    <>
      <PlacesSection library={library} project={project} onProjectChange={(fn) => setProject((p) => fn(p))} wikidata={fakeWikidata()} geonames={null} />
      <output data-testid="settings">{JSON.stringify(project.settings)}</output>
    </>
  );
}

describe("Places section (gazetteer G4)", () => {
  it("look up and import a place, link a record's texts to it, search finds them by county; Not a place; the place list", async () => {
    const { library } = await searchLibrary();
    const initial = { ...createProject("T"), people: [{ id: "p1", name: "Ion", birth: { year: 1850, place: "Săhăteni" } }] };
    render(<Harness library={library} initial={initial} />);
    const craiova = (await screen.findAllByTestId("place-group")).find((g) => within(g).queryByText("Craiova"));
    await waitFor(() => expect(craiova.textContent).toMatch(/No place in your list has this name/));
    expect(craiova.textContent).toMatch(/4 in records \(Registrul stării civile, Craiova, decese 1866\)/);
    // Look up → Import: Craiova with Dolj and Romania above it, now a suggestion
    fireEvent.click(within(craiova).getByRole("button", { name: "Look up…" }));
    fireEvent.click(within(craiova).getByRole("button", { name: "Search" }));
    fireEvent.click(await within(craiova).findByRole("button", { name: "Import" }));
    const suggestion = await within(craiova).findByTestId("place-suggestion", {}, { timeout: 5000 });
    await waitFor(() => expect(suggestion.textContent).toMatch(/Craiova, Județul Dolj, România/));
    expect(suggestion.textContent).toMatch(/named so in 1866/);
    // Link all 4 (one source): the group leaves the "only not yet linked" list
    fireEvent.click(within(suggestion).getByRole("button", { name: "Link all 4" }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toBe("Linked 4 “Craiova” to the place."));
    await waitFor(() => expect(screen.getAllByTestId("place-group").some((g) => within(g).queryByText("Craiova"))).toBe(false));
    const svc = createSearchService(library);
    await svc.ensure();
    expect((await svc.query({ q: "Loti", place: "Județul Dolj" })).hits.length).toBeGreaterThan(0);
    // a tree place set aside
    const sah = screen.getAllByTestId("place-group").find((g) => within(g).queryByText("Săhăteni"));
    expect(sah.textContent).toMatch(/1 in the tree/);
    fireEvent.click(within(sah).getByRole("button", { name: "Not a place" }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId("settings").textContent).placeSkips).toEqual(["sahateni"]));
    // the place list: Craiova's names, what it belongs to, what is linked
    fireEvent.click(screen.getByRole("tab", { name: "Place list" }));
    fireEvent.change(screen.getByLabelText("Find a place"), { target: { value: "craiova" } });
    await waitFor(() => expect(screen.getAllByTestId("place-item")).toHaveLength(1));
    fireEvent.click(within(screen.getByTestId("place-item")).getByRole("button"));
    const detail = await screen.findByTestId("place-detail");
    await waitFor(() => expect(within(detail).getAllByTestId("place-name").map((r) => r.textContent)).toEqual(["Craiova" + "ro" + "always", "Krajowa" + "de" + "always"]));
    await waitFor(() => expect(within(detail).getByTestId("place-parent").textContent).toMatch(/Județul Dolj, România/));
    expect(within(detail).getByTestId("place-usage").textContent).toMatch(/4 in records/);
    expect(within(detail).getByRole("link", { name: /44\.330, 23\.820 \(map\)/ }).getAttribute("href")).toMatch(/openstreetmap\.org/);
    // a parish by hand, in the church hierarchy under Craiova
    fireEvent.click(screen.getByRole("button", { name: "Add by hand…" }));
    const hand = screen.getByTestId("place-by-hand");
    fireEvent.change(within(hand).getByLabelText("Place name"), { target: { value: "Parohia Sf. Dumitru" } });
    fireEvent.change(within(hand).getByLabelText("Kind"), { target: { value: "parish" } });
    fireEvent.change(within(hand).getByLabelText("Under"), { target: { value: "Craiova" } });
    fireEvent.click(await within(hand).findByRole("button", { name: /^Craiova/ }));
    fireEvent.change(within(hand).getByLabelText("Hierarchy of the new place"), { target: { value: "church" } });
    fireEvent.click(within(hand).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.getByTestId("places-status").textContent).toBe("Added Parohia Sf. Dumitru."));
    const parish = (await library.places.listPlaces()).find((p) => p.kind === "parish");
    expect((await library.places.parentEdgesOf(parish.id)).map((e) => e.hierarchy)).toEqual(["church"]);
  });
});
