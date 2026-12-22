import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";

const W = { timeout: 8000 };
const page = (name) => screen.findByRole("main", { name: `Page of ${name}` }, W);
const start = async () => { const { default: App } = await import("../App.jsx"); render(<App />); };

describe("the person page in the app (feature review, round 2)", () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.history.pushState(null, "", "/");
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.pushState(null, "", "/"); });

  it("opens from a name with its own address; relatives open theirs; Back goes to where the first was opened", async () => {
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Page of Dumitru D. Hariton" }, W));
    const p = await page("Dumitru D. Hariton");
    expect(window.location.hash).toBe("#person=i1");
    expect(p).toHaveTextContent("The focus of the timeline");
    expect(within(p).getAllByTestId("person-fact")[0]).toHaveTextContent("Birth");
    fireEvent.click(within(within(p).getByTestId("panel-children")).getByRole("button", { name: "Nicolae D. Hariton" }));
    expect(await page("Nicolae D. Hariton")).toHaveTextContent("of Dumitru D. Hariton");
    fireEvent.click(screen.getByRole("button", { name: "← Back to the timeline" }));
    expect(window.location.hash).toBe("");
    expect(screen.getByRole("button", { name: "Page of Dumitru D. Hariton" })).toBeInTheDocument();
  }, 20000);

  it("a reload opens the same person and still knows the tree they were opened from", async () => {
    window.history.pushState({ cameFrom: { page: "tree" } }, "", "/#person=i2");
    await start();
    await waitFor(() => expect(screen.getByTestId("person-page").getAttribute("aria-label")).toMatch(/^Page of /), W);
    fireEvent.click(screen.getByRole("button", { name: "← Back to the tree" }));
    expect(window.location.hash).toBe("#tree");
  }, 20000);

  it("an address of nobody says so", async () => {
    window.history.pushState(null, "", "/#person=nobody%20here");
    await start();
    expect(await screen.findByText(/This person is not in the open project/, {}, W)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "← Back to the timeline" }));
    expect(await screen.findByRole("button", { name: "Page of Dumitru D. Hariton" })).toBeInTheDocument();
  }, 20000);

  it("Edit and Add a fact open the timeline's form over the page, which shows the change", async () => {
    await start();
    fireEvent.click(await screen.findByRole("button", { name: "Page of Dumitru D. Hariton" }, W));
    const p = await page("Dumitru D. Hariton");
    fireEvent.click(within(p).getByRole("button", { name: "Edit Birth" }));
    let form = await screen.findByRole("dialog");
    fireEvent.change(within(form).getByDisplayValue(/Săhăteni|Buz|Ploie/), { target: { value: "Mizil" } });
    fireEvent.click(within(form).getByRole("button", { name: /^Save/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(p).getAllByTestId("person-fact")[0]).toHaveTextContent("Mizil");
    const n = within(p).getAllByTestId("person-fact").length;
    fireEvent.click(within(p).getByRole("button", { name: "Add a fact" }));
    form = await screen.findByRole("dialog");
    fireEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(within(p).getAllByTestId("person-fact")).toHaveLength(n);
    expect(window.location.hash).toBe("#person=i1");
  }, 20000);
});
