import { describe, it, expect, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { searchLibrary } from "./searchHelpers.js";
import { createSearchService } from "../search/index.js";
import NameVariants from "../components/evidence/NameVariants.jsx";
import { resolveFixture } from "./resolveHelpers.js";
import { createProject } from "../models/project.js";
import { NOT_PAIRS_SETTING } from "../resolve/nameVariantSuggest.js";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

let latest = null;   // the Harness's project, for checks
function Harness({ initial, ...props }) {
  const [project, setProject] = useState(initial);
  latest = project;
  return <NameVariants {...props} project={project} onProjectChange={(fn) => setProject((p) => fn(p))} />;
}

describe("Name variants screen (Phase 7 review, c)", () => {
  it("add, list, filter and remove pairs; search follows (the index is rebuilt without a removed pair)", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { library } = await searchLibrary();
    const svc = createSearchService(library);
    const before = (await library.nameVariants.list()).length;
    render(<NameVariants library={library} />);
    await waitFor(() => expect(screen.getAllByTestId("variant-pair").length).toBe(before), { timeout: 5000 });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hariton" } });
    fireEvent.change(screen.getByLabelText("Variant"), { target: { value: "Haritonescu" } });
    fireEvent.click(screen.getByRole("button", { name: "Add pair" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Paired: Hariton – Haritonescu."), { timeout: 5000 });
    await waitFor(() => expect(screen.getAllByTestId("variant-pair")).toHaveLength(before + 1), { timeout: 5000 });
    // the same name once folded is refused
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ştefan" } });
    fireEvent.change(screen.getByLabelText("Variant"), { target: { value: "Stefan" } });
    fireEvent.click(screen.getByRole("button", { name: "Add pair" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/same/), { timeout: 5000 });
    // search uses the pair
    expect((await svc.query({ q: "Haritonescu" })).hits.length).toBeGreaterThan(0);
    // filter
    fireEvent.change(screen.getByLabelText("Filter pairs"), { target: { value: "haritonesc" } });
    expect(screen.getAllByTestId("variant-pair")).toHaveLength(1);
    // remove: gone from the list, from the store, and from search
    fireEvent.click(within(screen.getByTestId("variant-pair")).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(screen.queryAllByTestId("variant-pair")).toHaveLength(0), { timeout: 5000 });
    await waitFor(async () => expect((await library.nameVariants.list()).some((p) => p.variant === "Haritonescu")).toBe(false), { timeout: 5000 });
    await waitFor(async () => expect(await library.searchIndex.get()).toBeNull(), { timeout: 5000 });
    expect((await createSearchService(library).query({ q: "Haritonescu" })).hits).toEqual([]);
  });

  it("round 2: suggestions with counts and what they add; Pair, Not a pair (kept), kinds, common forms, examples open a page", async () => {
    const fx = await resolveFixture();
    const project = { ...createProject("T"), people: fx.people, families: fx.families };
    const onOpen = vi.fn();
    const view = render(<Harness library={fx.library} initial={project} storage={fx.storage} onOpen={onOpen} />);
    await waitFor(() => expect(screen.getAllByTestId("variant-suggestion").length).toBeGreaterThan(2), { timeout: 5000 });
    const sug = () => screen.getAllByTestId("variant-suggestion");
    const iohannes = sug().find((el) => el.textContent.includes("Iohannes"));
    expect(iohannes.textContent).toMatch(/Ion \(3 in records, 2 in your tree\)/);
    expect(iohannes.textContent).toMatch(/Iohannes \(1 in records\)/);
    expect(iohannes.textContent).toMatch(/common forms of Ioan/);
    expect(iohannes.textContent).toMatch(/compare 1 more record person with 1 person of your tree/);
    // a name's examples: the record opens its page
    fireEvent.click(within(iohannes).getByRole("button", { name: "Where Iohannes occurs" }));
    const ex = within(iohannes).getByTestId("name-examples");
    expect(ex.textContent).toMatch(/Iohannes Hariton, father · baptism/);
    fireEvent.click(within(ex).getByRole("button", { name: "Open page" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ pageId: expect.any(String) }));
    // Pair: added as suggested, for given names; it leaves the suggestions and joins the list
    fireEvent.click(within(iohannes).getByRole("button", { name: "Pair Ion – Iohannes" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Paired: Ion – Iohannes (given names)."), { timeout: 5000 });
    expect((await fx.library.nameVariants.list())[0]).toMatchObject({ canonical: "Ion", variant: "Iohannes", origin: "suggested", kind: "given" });
    await waitFor(() => expect(screen.getAllByTestId("variant-pair")).toHaveLength(1), { timeout: 5000 });
    expect(sug().some((el) => el.textContent.includes("Iohannes"))).toBe(false);
    // grouped by name, one step: Ion's line and Iohannes' line
    expect(screen.getAllByTestId("variant-group").map((g) => g.textContent.split("(")[0].trim()).sort()).toEqual(["Iohannes", "Ion"]);
    // the kind can be changed
    fireEvent.change(screen.getByLabelText("For Ion – Iohannes"), { target: { value: "both" } });
    await waitFor(async () => expect((await fx.library.nameVariants.list())[0].kind).toBe("both"), { timeout: 5000 });
    // Not a pair: hidden, kept in the project (it travels with the bundle), still hidden on the next visit
    const surname = sug().find((el) => el.textContent.includes("Haritonu"));
    expect(surname.textContent).toMatch(/surnames · the same name with another ending/);
    fireEvent.click(within(surname).getByRole("button", { name: "Not a pair Hariton – Haritonu" }));
    await waitFor(() => expect(sug().some((el) => el.textContent.includes("Haritonu"))).toBe(false), { timeout: 5000 });
    await waitFor(() => expect(latest.settings.nameVariantsNotPairs).toEqual(["surname|hariton|haritonu"]), { timeout: 5000 });
    const kept = latest;
    view.unmount();
    render(<Harness library={fx.library} initial={kept} storage={fx.storage} onOpen={onOpen} />);
    await waitFor(() => expect(screen.getAllByTestId("variant-suggestion").length).toBeGreaterThan(0), { timeout: 5000 });
    await waitFor(() => expect(screen.getAllByTestId("variant-suggestion").some((el) => el.textContent.includes("Haritonu"))).toBe(false), { timeout: 5000 });
    // record-only suggestions on request
    expect(screen.getAllByTestId("variant-suggestion").some((el) => el.textContent.includes("Constandin"))).toBe(false);
    // common forms: every group, Pair where two forms occur
    const common = screen.getByTestId("common-forms");
    expect(common.textContent).toMatch(/Common forms \(42 groups\)/);
    common.open = true; fireEvent(common, new Event("toggle"));
    await waitFor(() => expect(within(common).getAllByTestId("common-group")).toHaveLength(42), { timeout: 5000 });
    const ioan = within(common).getAllByTestId("common-group").find((g) => g.textContent.startsWith("Ioan:"));
    expect(ioan.textContent).toMatch(/Ion \(3 in records, 2 in tree\)/);
    fireEvent.click(within(ioan).getByRole("button", { name: "Pair Ioan – Ion" }));
    await waitFor(async () => expect((await fx.library.nameVariants.list()).some((p) => p.canonical === "Ioan" && p.variant === "Ion" && p.kind === "given")).toBe(true), { timeout: 5000 });
  });

  it("Not a pair kept on the device before is moved into the project once (PR #51 review, b)", async () => {
    const fx = await resolveFixture();
    await fx.storage.putSetting(NOT_PAIRS_SETTING, ["surname|hariton|haritonu"]);
    const project = { ...createProject("T"), people: fx.people, families: fx.families };
    render(<Harness library={fx.library} initial={project} storage={fx.storage} />);
    await waitFor(() => expect(latest.settings.nameVariantsNotPairs).toEqual(["surname|hariton|haritonu"]), { timeout: 5000 });
    await waitFor(async () => expect(await fx.storage.getSetting(NOT_PAIRS_SETTING)).toEqual([]), { timeout: 5000 });
    await waitFor(() => expect(screen.getAllByTestId("variant-suggestion").length).toBeGreaterThan(0), { timeout: 5000 });
    expect(screen.getAllByTestId("variant-suggestion").some((el) => el.textContent.includes("Haritonu"))).toBe(false);
  });
});
