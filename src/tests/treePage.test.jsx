import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import TreePage from "../components/TreePage.jsx";
import { SAMPLE_PEOPLE } from "../sampleData.js";

// the Tree page: chip, find, growing from somebody else, the list without 3D (feature review, round 2)
let made;
const fake = async () => ({ createTreeScene: (canvas, opts) => { made = { canvas, opts, setTree: vi.fn(), resize: vi.fn(), select: vi.fn(), flyTo: vi.fn(), whole: vi.fn(), turn: vi.fn(), zoom: vi.fn(), pan: vi.fn(), placeOf: () => ({ x: 100, y: 100, r: 20 }), repaint: vi.fn(), dispose: vi.fn() }; return made; } });
const show = async (more = {}) => {
  const p = { people: [...SAMPLE_PEOPLE, { id: "x", name: "Vasile Străinul", birth: {}, death: {}, spouseIds: [] }], focusId: "i1", onOpenPerson: vi.fn(), onFocus: vi.fn(), onClose: vi.fn(), loadScene: fake, ...more };
  const r = render(<TreePage {...p} />);
  await waitFor(() => expect(screen.queryByText("The tree is growing…")).toBeNull());
  return { ...p, ...r, again: (q) => r.rerender(<TreePage {...p} {...q} />) };
};
const pick = (id) => React.act(() => made.opts.onSelect(id));
const find = (words, name) => { const box = screen.getByRole("combobox", { name: "Find on the tree" }); fireEvent.focus(box); fireEvent.change(box, { target: { value: words } }); fireEvent.click(screen.getByRole("option", { name })); };
beforeEach(() => { made = null; vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the Tree page", () => {
  it("draws the family of the focus; somebody chosen has a chip, and their line to the focus is lit", async () => {
    const p = await show();
    expect(screen.getByRole("heading", { name: "Tree of Dumitru D. Hariton" })).toBeInTheDocument();
    await waitFor(() => expect(made.setTree).toHaveBeenCalled());   // drawn after the heading shows
    expect(made.setTree.mock.calls[0][1].find((x) => x.focus).name).toBe("Dumitru D. Hariton");
    pick("i8");
    const chip = screen.getByRole("dialog", { name: "About Stoian Hariton" });
    expect(chip).toHaveTextContent("grandparent of Dumitru D. Hariton");
    expect(chip).toHaveTextContent("1 child");
    expect(made.select).toHaveBeenLastCalledWith("i8", ["i8", "i2", "i1"]);
    expect(made.flyTo).toHaveBeenLastCalledWith("i8");
    fireEvent.click(within(chip).getByRole("button", { name: "Open their page" }));
    expect(p.onOpenPerson).toHaveBeenCalledWith("i8");
    fireEvent.click(within(chip).getByRole("button", { name: "Focus on the timeline" }));
    expect(p.onFocus).toHaveBeenCalledWith("i8");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("grows from somebody else, and back; keys turn and zoom", async () => {
    await show();
    pick("i8"); fireEvent.click(screen.getByRole("button", { name: "Grow the tree from here" }));
    expect(screen.getByRole("heading", { name: "Tree of Stoian Hariton" })).toBeInTheDocument();
    expect(made.setTree).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), { keep: false });
    fireEvent.click(screen.getByRole("button", { name: "Back to Dumitru D. Hariton" }));
    expect(screen.getByRole("heading", { name: "Tree of Dumitru D. Hariton" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowLeft" }); fireEvent.keyDown(window, { key: "+" }); fireEvent.keyDown(window, { key: "ArrowUp", shiftKey: true });
    expect(made.turn).toHaveBeenCalledTimes(1); expect(made.zoom).toHaveBeenCalledTimes(1); expect(made.pan).toHaveBeenCalledWith(0, 1);
  });
  it("finds somebody on the tree, and offers to grow it from somebody who is not", async () => {
    await show();
    find("Stoian", /Stoian Hariton/);
    expect(screen.getByRole("dialog", { name: "About Stoian Hariton" })).toBeInTheDocument();
    find("Vasile", /Vasile Străinul.*not on this tree/);
    fireEvent.click(within(screen.getByRole("dialog", { name: /not on this tree/ })).getByRole("button", { name: "Grow the tree from here" }));
    expect(screen.getByRole("heading", { name: "Tree of Vasile Străinul" })).toBeInTheDocument();
    expect(screen.getByText("1 person")).toBeInTheDocument();
  });
  it("a change to the family is drawn from where one stands; other changes draw nothing", async () => {
    const p = await show();
    p.again({ people: p.people.map((x) => ({ ...x })) });
    expect(made.setTree).toHaveBeenCalledTimes(1);
    p.again({ people: [...p.people, { id: "new", name: "Ion", fatherId: "i1", birth: {}, death: {}, spouseIds: [] }] });
    expect(made.setTree).toHaveBeenCalledTimes(2);
    expect(made.setTree.mock.calls[1][2]).toEqual({ keep: true });
  });
  it("without 3D: the same people as a list, with the same actions", async () => {
    const p = await show({ loadScene: async () => { throw new Error("no WebGL"); } });
    expect(screen.getByRole("status")).toHaveTextContent("cannot draw in 3D");
    fireEvent.click(within(screen.getByRole("region", { name: "Grandparents" })).getByRole("button", { name: /Stoian Hariton/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open their page" }));
    expect(p.onOpenPerson).toHaveBeenCalledWith("i8");
  });
  it("as a list on request; everything is released on leaving; nobody in the project", async () => {
    const p = await show();
    fireEvent.click(screen.getByRole("button", { name: "As a list" }));
    expect(screen.getByRole("region", { name: "Children" })).toBeInTheDocument();
    const canvas = made.canvas;
    p.unmount();
    expect(made.dispose).toHaveBeenCalled(); expect(canvas.isConnected).toBe(false);
    render(<TreePage people={[]} focusId={null} onClose={() => {}} loadScene={fake} />);
    expect(screen.getByText(/Nobody is in this project yet/)).toBeInTheDocument();
  });
});
