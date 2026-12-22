import { describe, it, expect, afterEach, vi } from "vitest";
import React, { useState } from "react";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import PersonPage from "../components/PersonPage.jsx";
import ShareBundle from "../components/ShareBundle.jsx";
import { FrameEditor } from "../components/person/PortraitPicker.jsx";
import { withoutLivingPortraits } from "../models/portrait.js";
import { normalizeProject, createProject, createSource } from "../models/project.js";

const src = { ...createSource({ title: "Wedding", type: "image", blobKey: "k", fileName: "w.jpg", mimeType: "image/jpeg" }), id: "s1" };
const base = (extra = {}, more = {}) => normalizeProject({ ...createProject("P", { people: [{ id: "a", name: "Ana Popa", sex: "F", birth: { year: 1850 }, death: {}, events: [], periods: [], groups: [], media: [], ...extra }], sources: [src] }), ...more });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("portraits on the page", () => {
  it("initials without a portrait, and when its file is missing", async () => {
    const storage = { loadBlob: vi.fn(async () => null) }, props = { personId: "a", onChange: () => {}, onOpenPerson: () => {}, onClose: () => {}, storage };
    render(<PersonPage project={base()} {...props} />);
    expect(screen.getByTestId("initials")).toHaveTextContent("AP");
    expect(screen.getByRole("button", { name: "Add a portrait…" })).toBeInTheDocument();
    cleanup();
    render(<PersonPage project={base({ portrait: { sourceId: "s1", x: 0.5, y: 0.5, r: 0.3 } })} {...props} />);
    await waitFor(() => expect(storage.loadBlob).toHaveBeenCalledWith("k"));
    expect(screen.getByTestId("initials")).toHaveTextContent("AP");
    expect(screen.getByRole("button", { name: "Change portrait…" })).toBeInTheDocument();
  });

  it("the window offers the project's pictures and refuses a file that is not one", async () => {
    render(<PersonPage project={base()} personId="a" onChange={() => {}} onOpenPerson={() => {}} onClose={() => {}} storage={{ loadBlob: async () => null }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a portrait…" }));
    const box = screen.getByRole("dialog", { name: "Portrait of Ana Popa" });
    fireEvent.change(within(box).getByLabelText("Picture file"), { target: { files: [new File(["x"], "a.pdf", { type: "application/pdf" })] } });
    expect(within(box).getByRole("alert")).toHaveTextContent("Choose a picture");
    fireEvent.click(within(box).getByRole("button", { name: "Use Wedding" }));
    await waitFor(() => expect(within(box).getByRole("alert")).toHaveTextContent("not stored here"));
  });

  it("the frame moves with the arrow keys and is sized with the slider or + and −, inside the picture", () => {
    let now;
    const Host = () => { const [f, set] = useState({ x: 0.5, y: 0.5, r: 0.3 }); now = f; return <FrameEditor img={{ naturalWidth: 400, naturalHeight: 200, src: "" }} frame={f} onChange={set} name="Ana" />; };
    render(<Host />);
    const f = screen.getByTestId("portrait-frame");
    fireEvent.keyDown(f, { key: "ArrowRight", shiftKey: true });
    expect(now.x).toBeCloseTo(0.55);
    for (let i = 0; i < 30; i++) fireEvent.keyDown(f, { key: "ArrowUp" });
    expect(now.y).toBeCloseTo(0.3);
    fireEvent.keyDown(f, { key: "-" });
    expect(now.r).toBeCloseTo(0.29);
    fireEvent.change(screen.getByLabelText("Size of the frame"), { target: { value: "0.1" } });
    expect(now.r).toBeCloseTo(0.1);
  });
});

describe("the question at each share", () => {
  it("says how many and who, and which picture stays anyway", () => {
    const y = new Date().getFullYear() - 20, plan = withoutLivingPortraits(base({ birth: { year: y, sourceId: "s1" }, portrait: { sourceId: "s1", x: 0.5, y: 0.5, r: 0.3 } }));
    const out = vi.fn(), all = vi.fn();
    render(<ShareBundle plan={plan} onInclude={all} onLeaveOut={out} onClose={() => {}} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("1 living person has a portrait: Ana Popa.");
    expect(screen.getByTestId("share-kept")).toHaveTextContent("“Wedding” is in the file either way: a fact cites it.");
    fireEvent.click(screen.getByRole("button", { name: "Leave it out" })); fireEvent.click(screen.getByRole("button", { name: "Include it" }));
    expect([out.mock.calls.length, all.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("Shown as", () => {
  it("chooses among the names in the linked records, and goes back; the entered name is kept", async () => {
    let latest;
    const link = (id, personaId, at) => ({ id, personId: "a", personaId, status: "accepted", decidedBy: "user", decidedAt: at });
    const library = { searchIndex: { snapshot: async () => ({ sources: [], records: [], personas: [], assertions: [], regions: [], pages: [], copies: [] }) },
      personaView: { forPersona: async (id) => ({ facts: {}, asWritten: { nameAsWritten: { x1: "Popa Anna", x2: "Ana Popa" }[id] } }) } };
    const Host = () => { const [p, set] = useState(() => base({}, { personaLinks: [link("l1", "x1", "2026-01-01"), link("l2", "x2", "2026-01-02")] })); latest = p; return <PersonPage project={p} personId="a" onChange={(fn) => set(fn)} onOpenPerson={() => {}} onClose={() => {}} library={library} />; };
    render(<Host />);
    const pick = await screen.findByLabelText("Shown as");
    expect([...pick.options].map((o) => o.textContent)).toEqual(["Ana Popa (as entered)", "Popa Anna (in a record)"]);
    fireEvent.change(pick, { target: { value: "x1" } });
    expect(screen.getByRole("heading", { name: "Popa Anna" })).toBeInTheDocument();
    expect(latest.people[0].name).toBe("Ana Popa");
    fireEvent.change(screen.getByLabelText("Shown as"), { target: { value: "" } });
    expect(screen.getByRole("heading", { name: "Ana Popa" })).toBeInTheDocument();
  });
});
