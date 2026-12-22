import { describe, it, expect, beforeEach } from "vitest";
import React, { useState } from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { freshStorage } from "./evidenceHelpers.js";
import EvidencePanel from "../components/evidence/EvidencePage.jsx";
import { createProject, normalizeProject } from "../models/project.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";

// a project from before the evidence layer: its facts are the ones to convert
const older = (p) => normalizeProject({ ...p, createdAt: "2026-10-01T00:00:00.000Z" });
const clone = (x) => JSON.parse(JSON.stringify(x));
let storage;
beforeEach(() => { storage = freshStorage(); cleanup(); });

function Host({ initial }) {
  const [project, setProject] = useState(initial);
  return <EvidencePanel storage={storage} project={project} onProjectChange={(fn) => setProject((p) => fn(p))} onClose={() => {}} initialSection="ai" />;
}

describe("Evidence panel: legacy facts (P4.T3, P4.T4 UI)", () => {
  it("shows the dry-run report, converts on click, then offers the one-time confirmation of verified facts", async () => {
    const project = older(createProject("Hariton", { people: clone(SAMPLE_PEOPLE) }));
    render(<Host initial={project} />);
    expect(screen.getByTestId("dry-run").textContent).toMatch(/Would create: 8 records/);
    expect(screen.queryByRole("button", { name: /Confirm .* verified/ })).toBeNull();      // not before converting

    fireEvent.click(screen.getByRole("button", { name: /Convert \d+ legacy items to evidence/ }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Done: 71 assertions, 8 personas/));
    expect(screen.getByRole("status").textContent).toMatch(/Nothing was confirmed or accepted/);
    expect(await storage.dbCount("evAssertions")).toBe(71);
    expect((await storage.dbGetAllByIndex("evAssertionDecisions", "byStatus", "confirmed"))).toEqual([]); // I6

    const confirm = await screen.findByRole("button", { name: "Confirm 5 verified facts" });
    expect(screen.getByRole("button", { name: /Nothing left to convert/ })).toBeDisabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Confirmed 5 verified facts/));
    expect((await storage.dbGetAllByIndex("evAssertionDecisions", "byStatus", "confirmed"))).toHaveLength(7); // birth and death: date + place
    await waitFor(() => expect(screen.queryByRole("button", { name: /Confirm .* verified/ })).toBeNull());
  });

  it("legacy links wait as candidates and are accepted one person at a time", async () => {
    const project = older(createProject("Hariton", { people: clone(SAMPLE_PEOPLE) }));
    render(<Host initial={project} />);
    expect(screen.queryByTestId("legacy-links")).toBeNull();                               // nothing to link before converting
    fireEvent.click(screen.getByRole("button", { name: /Convert \d+ legacy items to evidence/ }));
    await waitFor(() => expect(screen.getByTestId("legacy-links").textContent).toMatch(/8 people have a legacy record/));
    expect(screen.getAllByRole("button", { name: /^Accept link for / })).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Accept link for Dumitru D. Hariton" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Accept link for / })).toHaveLength(7));
    expect(screen.queryByRole("button", { name: "Accept link for Dumitru D. Hariton" })).toBeNull();
    expect(screen.getByTestId("legacy-links").textContent).toMatch(/7 people/);
  });

  it("lists anomalies, reports failures instead of crashing, and shows nothing legacy-related without a project", async () => {
    const odd = older(createProject("T", { people: [{ id: "a", name: "A", events: [{ id: "e", label: "x", verified: true }], periods: [], groups: [] }] }));
    const { unmount } = render(<Host initial={odd} />);
    expect(screen.getByText(/anomalies noticed/)).toBeTruthy();
    unmount();
    render(<EvidencePanel storage={storage} project={null} onClose={() => {}} initialSection="ai" />);
    expect(screen.queryByTestId("legacy-section")).toBeNull();
  });

  it("is in Settings & tools only: not for a project made since the evidence layer, nor once nothing is left", async () => {
    const people = clone(SAMPLE_PEOPLE).slice(0, 1);
    const first = render(<Host initial={normalizeProject(createProject("New", { people }))} />);
    expect(screen.queryByTestId("legacy-section")).toBeNull();
    expect(screen.queryByRole("button", { name: /Legacy facts/ })).toBeNull();
    first.unmount();
    let saved;
    const Keep = ({ initial }) => { const [project, setProject] = useState(initial); saved = project; return <EvidencePanel storage={storage} project={project} onProjectChange={(fn) => setProject((p) => fn(p))} onClose={() => {}} initialSection="ai" />; };
    const second = render(<Keep initial={older(createProject("Old", { people }))} />);
    fireEvent.click(screen.getByRole("button", { name: /Convert \d+ legacy items/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Confirm \d+ verified facts/ }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Confirmed/));
    expect(screen.getByLabelText("legacy facts need attention")).toBeTruthy();   // a link still waits
    fireEvent.click(screen.getByRole("button", { name: /^Accept link for/ }));
    await waitFor(() => expect(screen.queryByLabelText("legacy facts need attention")).toBeNull());
    second.unmount();
    render(<Keep initial={saved} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("legacy-section")).toBeNull();
  });
});
