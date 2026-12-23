import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";

describe("Delete person… on the person page, with Undo (reviewer decision, 2026-12-15)", () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  });
  afterEach(() => { cleanup(); window.history.pushState({}, "", "/"); });

  it("asks first, says what goes, removes the lane, and Undo brings it back", async () => {
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const openFamily = async () => fireEvent.click(await screen.findByRole("button", { name: "Page of Gheorghe D. Hariton" }, { timeout: 5000 }));
    await openFamily();
    const panel = await screen.findByTestId("person-page");
    fireEvent.click(within(panel).getByRole("button", { name: "Delete person…" }));
    const confirm = within(panel).getByTestId("delete-confirm");
    expect(confirm.textContent).toMatch(/Delete Gheorghe D\. Hariton\? This removes \d+ facts; the links to 2 parents/);
    expect(confirm.textContent).toMatch(/The documents and what was read in them are kept\. You can undo right after\./);
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(within(panel).queryByTestId("delete-confirm")).toBeNull();

    fireEvent.click(within(panel).getByRole("button", { name: "Delete person…" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByTestId("person-page")).toBeNull());
    expect(screen.queryByRole("button", { name: "Page of Gheorghe D. Hariton" })).toBeNull();   // the lane is gone
    const undo = screen.getByTestId("undo-delete");
    expect(undo.textContent).toMatch(/^Deleted Gheorghe D\. Hariton\./);

    fireEvent.click(within(undo).getByRole("button", { name: "Undo" }));
    await screen.findByRole("button", { name: "Page of Gheorghe D. Hariton" });                // back, on the board
    expect(screen.queryByTestId("undo-delete")).toBeNull();
    await openFamily();
    expect(within(await screen.findByTestId("person-page")).getByTestId("panel-father").textContent).toMatch(/Dumitru D\. Hariton/);   // with his family
  });

  it("the notice stays until something else changes, or until it is closed", async () => {
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const del = async (name) => {
      fireEvent.click(await screen.findByRole("button", { name: `Page of ${name}` }, { timeout: 5000 }));
      const panel = await screen.findByTestId("person-page");
      fireEvent.click(within(panel).getByRole("button", { name: "Delete person…" }));
      fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
      await waitFor(() => expect(screen.queryByTestId("person-page")).toBeNull());
    };
    await del("Gheorghe D. Hariton");
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByTestId("undo-delete")).toBeInTheDocument();                           // no time limit
    // another change (a name saved on a person page) closes it
    fireEvent.click(screen.getByRole("button", { name: "Page of Dumitru D. Hariton" }));
    const panel = await screen.findByTestId("person-page");
    fireEvent.change(within(panel).getByLabelText("Name"), { target: { value: "Dumitru D. Hariton Jr" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByTestId("undo-delete")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "← Back to the timeline" }));
    await waitFor(() => expect(screen.queryByTestId("person-page")).toBeNull());
    // × closes it
    await del("Dumitru S. Hariton");
    fireEvent.click(within(screen.getByTestId("undo-delete")).getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("undo-delete")).toBeNull();
  });
});
