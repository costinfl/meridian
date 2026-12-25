import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import TreePage from "../components/TreePage.jsx";
import { SAMPLE_PEOPLE } from "../sampleData.js";
import { P } from "./forestHelpers.js";

// the forest on the Tree page (2026-12-24): the switch, the jump and the way back, other trees, find, the list
const M = { sex: "M" }, F = { sex: "F" };
const PEOPLE = [P("me", "dad", "mum", [], { ...M, name: "Ion Hariton" }), P("dad", "gran", null, ["mum"], { ...M, name: "Dumitru Hariton" }), P("gran", null, null, [], { ...M, name: "Stoian Hariton" }),
  P("mum", "vgran", null, ["dad"], { ...F, name: "Maria Hariton (b. Văleanu)" }), P("vgran", null, null, [], { ...M, name: "Radu Văleanu" }), P("uncle", "vgran", null, [], { ...M, name: "Petre Văleanu" }), P("else", null, null, [], { name: "Vasile Străinul" })];
let made;
const fake = async () => ({ createTreeScene: (canvas, opts) => { made = { opts, placeOf: () => ({ x: 9, y: 9, r: 9 }), feet: () => [{ id: "gran", x: 200, y: 300, d: 9, wide: 80 }, { id: "vgran", x: 500, y: 250, d: 30, wide: 30 }] };
  for (const k of ["setTree", "setForest", "resize", "select", "flyTo", "whole", "wholeForest", "jump", "arcs", "turn", "zoom", "pan", "repaint", "setPictures", "dispose"]) made[k] = vi.fn(); return made; } });
const button = (name) => screen.getByRole("button", { name });
const click = (name) => fireEvent.click(button(name));
const show = async (more = {}, forest = true) => {
  const p = { people: PEOPLE, focusId: "me", onOpenPerson: vi.fn(), onFocus: vi.fn(), onClose: vi.fn(), loadScene: fake, ...more }, r = render(<TreePage {...p} />);
  await waitFor(() => expect(screen.queryByText("The tree is growing…")).toBeNull());
  if (forest) { click("Forest"); await screen.findByTestId("tree-signs"); }
  return { ...p, ...r };
};
const pick = (id) => React.act(() => made.opts.onSelect(id));
const on = () => made.setTree.mock.calls.at(-1), chip = (name) => screen.getByRole("dialog", { name: `About ${name}` });
const find = (words, name) => { const box = screen.getByRole("combobox", { name: "Find on the tree" }); fireEvent.focus(box); fireEvent.change(box, { target: { value: words } }); fireEvent.click(screen.getByRole("option", { name })); };
beforeEach(() => { made = null; vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the forest", () => {
  it("opens at the family of the focus; the leaf marks who married in; the mother leads over and Back returns", async () => {
    await show();
    expect(screen.getByTestId("tree-page")).toHaveTextContent("2 trees, 6 people. You are at the Hariton tree: 4 people");
    expect(on()[2]).toEqual({ keep: false, at: "gran" });
    expect(on()[1].filter((x) => x.mark).map((x) => x.id)).toEqual(["mum"]);
    pick("mum");
    expect(made.arcs).toHaveBeenLastCalledWith("mum", [{ tree: "vgran", id: "mum" }]);
    fireEvent.click(within(chip("Maria Hariton (b. Văleanu)")).getByRole("button", { name: "Go to the Văleanu tree" }));
    expect(on()[2]).toEqual({ keep: false, at: "vgran" });
    expect(made.jump).toHaveBeenLastCalledWith("mum");
    expect(made.flyTo).toHaveBeenCalledTimes(1);   // the choice; the jump is not flown over again
    expect(made.select).toHaveBeenLastCalledWith("mum", ["mum", "vgran"]);
    click("Back to the Hariton tree");
    expect(on()[2].at).toBe("gran");
    expect(chip("Maria Hariton (b. Văleanu)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Back to the Hariton/ })).toBeNull();
  });
  it("a child is on both trees: no mark, but the way is offered", async () => {
    await show(); pick("me");
    expect(screen.getByTestId("also-on")).toHaveTextContent("Also on: Văleanu");
    fireEvent.click(within(chip("Ion Hariton")).getByRole("button", { name: "Go to the Văleanu tree" })); expect(made.jump).toHaveBeenLastCalledWith("me");
  });
  it("from today's tree: a grandparent on the mother's side leads to their family's tree", async () => {
    await show({}, false); pick("vgran");
    fireEvent.click(within(chip("Radu Văleanu")).getByRole("button", { name: "Go to the Văleanu tree" }));
    await screen.findByTestId("tree-signs");
    expect(on()[2].at).toBe("vgran");
    expect(made.jump).toHaveBeenLastCalledWith("vgran");
    expect(button("Forest")).toHaveAttribute("aria-pressed", "true");
  });
  it("the switch keeps the person; somebody not on today's tree is offered there", async () => {
    await show(); pick("dad"); click("Tree");
    expect(made.setForest).toHaveBeenLastCalledWith(null);
    expect(chip("Dumitru Hariton")).toBeInTheDocument();
    click("Forest"); find("petre", /Petre/);
    expect(on()[2].at).toBe("vgran");
    click("Tree");
    expect(screen.getByRole("dialog", { name: "Petre Văleanu is not on this tree" })).toHaveTextContent("Grow the tree from here");
  });
  it("another tree by its sign, by a click on it, and by moving over", async () => {
    await show(); click("Go to the Văleanu tree");
    expect(made.jump).toHaveBeenLastCalledWith(null);
    React.act(() => made.opts.onTree("gran")); expect(on()[2].at).toBe("gran"); expect(made.jump).toHaveBeenCalledTimes(2);
    React.act(() => made.opts.onArrive("vgran")); expect(on()[2].at).toBe("vgran"); expect(made.jump).toHaveBeenCalledTimes(2);
    click("Whole forest"); expect(made.wholeForest).toHaveBeenCalled();
    React.act(() => made.opts.onHover(null, 5, 5, "gran")); expect(screen.getByText("The Hariton tree")).toBeInTheDocument();
  });
  it("somebody not joined to it is said so, and their own tree can grow", async () => {
    await show(); find("vasile", /Vasile/);
    expect(screen.getByRole("dialog")).toHaveTextContent("Not joined to the forest of Ion Hariton");
    click("Grow the tree from here");
    expect(screen.getByRole("heading", { name: "Tree of Vasile Străinul" })).toBeInTheDocument();
  });
  it("a family with no known link: at the edge, found, and said so", async () => {
    await show({ people: [...PEOPLE, P("far", null, null, [], { ...M, name: "Toma Neagu" }), P("son", "far", null, [], { ...M, name: "Luca Neagu" })] });
    expect(screen.getByTestId("tree-page")).toHaveTextContent("2 trees, 6 people; at the edge 1 tree with no known link, 2 people. You are at");
    find("luca", /Luca/);
    expect(on()[2].at).toBe("far");
    expect(chip("Luca Neagu")).toHaveTextContent("no known link to Ion Hariton");
    click("As a list");
    expect(screen.getByRole("button", { name: /^Neagu 2 people, no known link/ })).toBeInTheDocument();
    click("Tree");
    expect(screen.getByRole("dialog")).toHaveTextContent("No birth, marriage or adoption links them.");
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Go to the Neagu tree" })).toBeInTheDocument();
  });
  it("as a list, also without 3D: the trees by name, one open at a time", async () => {
    await show({ loadScene: async () => { throw new Error("no 3D"); } }, false); click("Forest");
    expect(screen.getByText(/so the forest is shown as a list/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Hariton 4 people, the family of Ion Hariton/ })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: /^Văleanu 5 people/ }));
    expect(within(screen.getByRole("region", { name: "Oldest known ancestors" })).getByRole("button")).toHaveTextContent("Radu Văleanu");
    expect(within(screen.getByRole("region", { name: "Children" })).getAllByRole("button")).toHaveLength(3);
  });
  it("one family: says whose parent starts another tree", async () => {
    const p = await show({ people: SAMPLE_PEOPLE, focusId: "i1" });
    expect(screen.getByRole("note")).toHaveTextContent("One family so far. Add a parent of Elena Hariton (b. Băltăceanu) or of Maria Hariton (b. Văleanu) on their page, and the tree of that family grows here.");
    fireEvent.click(within(screen.getByRole("note")).getAllByRole("button")[0]); expect(p.onOpenPerson).toHaveBeenCalledWith("i4");
  });
  it("is found as it was left", async () => {
    const memory = {}; await show({ memory }); pick("mum"); fireEvent.click(within(chip("Maria Hariton (b. Văleanu)")).getByRole("button", { name: "Go to the Văleanu tree" })); cleanup();
    await show({ memory }, false); await screen.findByTestId("tree-signs");
    expect(on()[2].at).toBe("vgran"); expect(chip("Maria Hariton (b. Văleanu)")).toBeInTheDocument(); expect(button("Back to the Hariton tree")).toBeInTheDocument();
  });
});
