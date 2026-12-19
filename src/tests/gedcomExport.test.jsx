import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import GedcomExport from "../components/GedcomExport.jsx";
import JSZip from "jszip";
import { resolveFixture } from "./resolveHelpers.js";
import { exportGedcom, fuzzyGedcomDate, parseGedcom, parseGedcomDate, legacyImportId } from "../gedcom.js";
import { readGedcomFile } from "../gedcomImport.js";
import { gedcomPackage } from "../gedcomZip.js";
import { gedcomEvidence, pageText, readableDate } from "../conclusions/gedcomEvidence.js";
import { addLink, decideLink } from "../conclusions/personaLinks.js";
import { derivePeopleFromFamilies } from "../models/families.js";
import { createProject } from "../models/project.js";
import { fuzzyDate } from "../evidence/index.js";
import { markWithdrawn } from "../evidence/withdrawal.js";

afterEach(() => cleanup());

// GEDCOM export with sources (2026-12-19): confirmed values and accepted links only; 5.5.1 and 7.0; images in a zip.
async function setup() {
  const fx = await resolveFixture();
  const { library, personas } = fx;
  const persona = (k) => personas[k];
  const regionOf = async (k) => (await library.records.getRecord(persona(k).recordId)).regionIds[0];
  // Ion's birth: a confirmed date read in his baptism, and a proposed one that must not go out
  const confirmed = await library.assertions.enterAsUser({ runId: fx.run.id, subjectType: "persona", subjectId: persona("b1850.child").id, property: "birth.date",
    originalValue: "născut la 2 mai 1850", normalizedValue: fuzzyDate({ year: 1850, month: 5, day: 2, calendar: "julian" }), citation: { regionId: await regionOf("b1850.child") } });
  const ai = await library.runs.startRun({ processor: "llm-extraction" });
  const proposed = await library.assertions.propose({ runId: ai.id, subjectType: "persona", subjectId: persona("b1850.child").id, property: "birth.date",
    originalValue: "3 mai 1850 (AI)", normalizedValue: fuzzyDate({ year: 1850, month: 5, day: 3, calendar: "julian" }), citation: { regionId: await regionOf("b1850.child") } });
  const people = fx.people.map((p) => ({
    ...p,
    birth: p.birth?.year ? { ...p.birth, verified: true, ...(p.id === "t3" ? { month: 5, day: 2, calendar: "julian", assertionIds: [confirmed.id, proposed.id] } : {}) } : p.birth,
    death: p.death?.year ? { ...p.death, verified: true } : p.death,
  }));
  let project = { ...createProject("T"), people: derivePeopleFromFamilies(people, fx.families), families: fx.families };
  const link = (k, personId, status) => {
    const r = addLink(project, { personId, personaId: persona(k).id });
    project = status ? decideLink(r.project, r.link.id, status, { decidedBy: "user" }).project : r.project;
  };
  link("b1850.child", "t3", "accepted");      // already cited by Ion's birth fact: not repeated
  link("b1877.father", "t3", "accepted");     // a baptism without a fact: BAPM
  link("d1890.deceased", "t1", "accepted");   // a death agreeing with Dumitru's DEAT: cited there
  link("m1875.groom", "t3", "accepted");      // a marriage of a couple of the tree: on their FAM
  link("m1875.bride", "t4", "accepted");
  link("b1852.child", "t6");                  // a candidate: never exported
  link("d1890.informant", "t3", "rejected");  // rejected: never exported
  return { fx, project };
}
const block = (ged, start) => { const lines = ged.split("\n"); const i = lines.findIndex((l) => l.startsWith(start)); let j = i + 1; while (j < lines.length && !lines[j].startsWith("0 ")) j++; return lines.slice(i, j).join("\n"); };

describe("GEDCOM export with sources", () => {
  it("gathers confirmed values and accepted links only, with their sources and pages (read only)", async () => {
    const { fx, project } = await setup();
    const before = JSON.stringify(project);
    const ev = await gedcomEvidence(fx.library, project);
    expect(JSON.stringify(project)).toBe(before);
    expect(ev.factCitations["t3#birth"]).toHaveLength(1);
    expect(ev.factCitations["t3#birth"][0]).toMatchObject({ sourceId: fx.src.id, text: "Ion: născut la 2 mai 1850", page: "page 1" });
    expect(Object.keys(ev.linkedRecords).sort()).toEqual(["t1", "t3", "t4"]);
    expect(ev.linkedRecords.t3.map((r) => r.kind)).toEqual(["baptism", "marriage", "baptism"]);
    expect(ev.linkedRecords.t3.find((r) => r.kind === "marriage").linkedPersonIds.sort()).toEqual(["t3", "t4"]);
    expect(ev.sources).toEqual([expect.objectContaining({ id: fx.src.id, title: "Registre Craiova" })]);
    expect(ev.images.length).toBe(4);   // whole-page records here: one image per page
    expect(pageText({ fileName: "reg.pdf" }, { label: "f. 23v", pageIndex: 3 })).toBe("reg.pdf, f. 23v");
    expect(pageText({ fileName: "reg.pdf" }, { label: "", pageIndex: 3 })).toBe("reg.pdf, page 4");
    expect(ev.linkedRecords.t3[2].citation.text).toBe("Iohannes Hariton, father · baptism 20 Feb 1877 (Julian)");
    expect(readableDate(fuzzyDate({ year: 1877, month: 2 }))).toBe("Feb 1877");
    expect(readableDate(fuzzyDate({ year: 1877, modifier: "about" }))).toBe("1875–1879");
    expect(readableDate(null)).toBe("");
  });

  it("5.5.1: facts cite their records; linked records are cited on the fact they agree with, as an event, or on the family", async () => {
    const { fx, project } = await setup();
    const ev = await gedcomEvidence(fx.library, project);
    const ged = exportGedcom(project.people, { evidence: ev });
    const ion = block(ged, "0 @T3@ INDI");
    expect(ion).toMatch(/1 BIRT\n2 DATE @#DJULIAN@ 2 MAY 1850\n2 SOUR @S1@\n3 PAGE page 1\n3 DATA\n4 TEXT Ion: născut la 2 mai 1850/);
    expect(ion).not.toMatch(/3 mai 1850 \(AI\)/);                          // proposed: left out
    expect(ion.match(/1 BAPM/g)).toHaveLength(1);                           // 1877 baptism (father); his own 1850 is on BIRT
    expect(ion).toMatch(/1 BAPM\n2 DATE @#DJULIAN@ 20 FEB 1877\n2 SOUR @S1@\n3 PAGE page 3\n3 DATA\n4 TEXT Iohannes Hariton, father · baptism/);
    expect(ion).not.toMatch(/MARR|TYPE Marriage/);
    expect(block(ged, "0 @T1@ INDI")).toMatch(/1 DEAT\n2 DATE 1890\n2 SOUR @S1@\n3 PAGE page 4\n3 DATA\n4 TEXT Dumitru Hariton, deceased · death/);
    expect(block(ged, "0 @T6@ INDI")).not.toMatch(/SOUR/);                 // a candidate link
    expect(ged).not.toMatch(/informant/);                                   // a rejected link
    const fam = block(ged, "0 @F2@ FAM");
    expect(fam).toMatch(/1 MARR\n2 DATE @#DJULIAN@ 12 OCT 1875\n2 SOUR @S1@/);
    expect(fam.match(/1 MARR/g)).toHaveLength(1);                           // once for the couple
    expect(block(ged, "0 @S1@ SOUR")).toMatch(/1 TITL Registre Craiova/);
    expect(ged).toMatch(/^0 HEAD\n1 SOUR MERIDIAN\n1 GEDC\n2 VERS 5\.5\.1\n2 FORM LINEAGE-LINKED\n1 CHAR UTF-8/);
    // Meridian's own import reads it back: the people and families
    const back = parseGedcom(ged);
    expect(back.people.map((p) => p.name).sort()).toEqual(project.people.map((p) => p.name.replace(/\s*\(b\..*\)$/, "")).sort());
    expect(back.families.length).toBe(ged.match(/ FAM$/gm).length);
  });

  it("a withdrawn record is not cited", async () => {
    const { fx, project } = await setup();
    await markWithdrawn({ library: fx.library, recordId: fx.personas["b1877.father"].recordId, reason: "read twice" });
    const ev = await gedcomEvidence(fx.library, project);
    expect(ev.linkedRecords.t3.map((r) => r.kind)).toEqual(["baptism", "marriage"]);
  });

  it("7.0: header, calendars without escapes, xrefs, no CONC; without evidence, 5.5.1 is as before", async () => {
    const { fx, project } = await setup();
    const long = "x".repeat(450);
    const people = project.people.map((p) => (p.id === "t5" ? { ...p, events: [{ id: "e1", label: "Note", type: "note", year: 1900, verified: true, note: long }] } : p));
    const ged7 = exportGedcom(people, { version: "7.0", evidence: await gedcomEvidence(fx.library, project) });
    expect(ged7).toMatch(/^0 HEAD\n1 GEDC\n2 VERS 7\.0\n1 SOUR MERIDIAN\n/);
    expect(ged7).not.toMatch(/CHAR|CONC|@#D/);
    expect(ged7).toMatch(/2 DATE JULIAN 2 MAY 1850/);
    expect(ged7).toMatch(new RegExp(`3 NOTE ${long}|2 NOTE ${long}`));
    // without evidence, the 5.5.1 output does not change
    const plain = exportGedcom(people);
    expect(plain).not.toMatch(/PAGE|DATA|BAPM/);
    expect(exportGedcom(people, { evidence: null })).toBe(plain);
  });

  it("7.0 cross-references are letters, digits and _ only", () => {
    const ged = exportGedcom([{ id: "a-b.c", name: "Ion Popa", sex: "M" }], { version: "7.0" });
    expect(ged).toMatch(/0 @A_B_C@ INDI/);
  });

  it("a fact not ticked Verified goes out when confirmed evidence stands behind it, not otherwise (PR #52 review, a)", async () => {
    const { fx, project } = await setup();
    const unverified = (p) => ({ ...p, birth: p.birth?.year ? { ...p.birth, verified: false } : p.birth, death: p.death?.year ? { ...p.death, verified: false } : p.death });
    const people = project.people.map(unverified);
    const ev = await gedcomEvidence(fx.library, { ...project, people });
    const ged = exportGedcom(people, { evidence: ev });
    expect(block(ged, "0 @T3@ INDI")).toMatch(/1 BIRT\n2 DATE @#DJULIAN@ 2 MAY 1850\n2 SOUR @S1@/);   // confirmed evidence
    expect(block(ged, "0 @T6@ INDI")).not.toMatch(/BIRT/);                                     // no evidence: as before
    // only a proposed value behind it: not exported
    const ai = await fx.library.runs.startRun({ processor: "llm-extraction" });
    const region = (await fx.library.records.getRecord(fx.personas["b1852.child"].recordId)).regionIds[0];
    const prop = await fx.library.assertions.propose({ runId: ai.id, subjectType: "persona", subjectId: fx.personas["b1852.child"].id, property: "birth.date",
      originalValue: "1851", normalizedValue: fuzzyDate({ year: 1851 }), citation: { regionId: region } });
    const people2 = people.map((p) => (p.id === "t6" ? { ...p, birth: { ...p.birth, assertionIds: [prop.id] } } : p));
    expect(block(exportGedcom(people2, { evidence: await gedcomEvidence(fx.library, { ...project, people: people2 }) }), "0 @T6@ INDI")).not.toMatch(/BIRT/);
    // without evidence the export is as before: verified facts only
    expect(exportGedcom(people)).not.toMatch(/BIRT|DEAT/);
  });

  it("an image is the record's box cut from its page; the citation names the whole page (PR #52 review, b)", async () => {
    const fx = await resolveFixture();
    const { library } = fx;
    const pg = await library.pages.addPage({ copyId: fx.copy.id, pageIndex: 60, label: "f. 23v", width: 1000, height: 1400 });
    const entry = await library.pages.addRegion({ pageId: pg.page.id, parentRegionId: pg.wholePageRegion.id, box: { x0: 0.1, y0: 0.2, x1: 0.9, y1: 0.4 }, kind: "block", label: "Entry 4" });
    const rec = await library.records.createRecord({ kind: "baptism", regionIds: [entry.id], runId: fx.run.id, event: fuzzyDate({ year: 1880, month: 1, day: 3, calendar: "julian" }),
      personas: [{ nameAsWritten: "Ana", role: "child" }, { nameAsWritten: "Ion Hariton", role: "father" }] });
    // a value read on the whole page still points to the record's box
    const a = await library.assertions.enterAsUser({ runId: fx.run.id, subjectType: "persona", subjectId: rec.personas[1].id, property: "occupation", originalValue: "plugar", citation: { regionId: pg.wholePageRegion.id } });
    let project = { ...createProject("T"), people: [{ id: "t3", name: "Ion Hariton", sex: "M", events: [{ id: "e1", label: "Farmer", type: "work", year: 1880, assertionIds: [a.id] }] }] };
    const r = addLink(project, { personId: "t3", personaId: rec.personas[1].id });
    project = decideLink(r.project, r.link.id, "accepted", { decidedBy: "user" }).project;
    const ev = await gedcomEvidence(library, project);
    expect(ev.images).toEqual([expect.objectContaining({ key: entry.id, regionId: entry.id, pageId: pg.page.id, box: expect.objectContaining({ x0: 0.1, y1: 0.4 }) })]);
    expect(ev.images[0].title).toMatch(/Registre Craiova, .*f\. 23v, baptism record$/);
    const seen = [];
    const z = await gedcomPackage({ people: project.people, evidence: ev, withImages: true, baseName: "t", loadImage: async (im) => { seen.push(im.box); return { bytes: new Uint8Array([9]), mimeType: "image/jpeg" }; } });
    expect(seen).toEqual([expect.objectContaining({ x0: 0.1, y0: 0.2, x1: 0.9, y1: 0.4 })]);   // one image: the entry, for both citations
    const ged = await (await JSZip.loadAsync(z.bytes)).file("t.ged").async("string");
    expect(ged).toMatch(/1 EVEN Farmer\n2 TYPE work\n2 DATE 1880\n2 SOUR @S1@\n3 PAGE [^\n]*\n3 DATA\n4 TEXT Ion Hariton: plugar\n3 OBJE\n4 FILE media\/[\w-]+\.jpg/);   // not ticked, confirmed
    expect(ged).not.toMatch(/BAPM/);                                  // the record is already the event's evidence
    expect(ged.match(/4 FILE \S+/g)).toHaveLength(1);
    expect(ged).toMatch(/3 PAGE [^\n]*f\. 23v\n/);   // PAGE names the whole page
  });

  it("record dates: day, month, year, about, before, after and ranges", () => {
    const d = (x) => fuzzyGedcomDate(fuzzyDate(x));
    expect(d({ year: 1850, month: 5, day: 2, calendar: "julian" })).toBe("@#DJULIAN@ 2 MAY 1850");
    expect(d({ year: 1850, month: 5 })).toBe("MAY 1850");
    expect(d({ year: 1850 })).toBe("1850");
    expect(d({ year: 1850, modifier: "about" })).toBe("ABT 1850");
    expect(d({ year: 1850, modifier: "before" })).toBe("BEF 1850");
    expect(d({ year: 1850, modifier: "after" })).toBe("AFT 1850");
    expect(fuzzyGedcomDate({ earliest: "1849-01-01", latest: "1851-12-31", calendar: "gregorian", precision: "year" })).toBe("BET 1849 AND 1851");
    expect(fuzzyGedcomDate(null)).toBe("");
  });

  it("the dialog: version, images, what goes out; Export saves the right file", async () => {
    const { fx, project } = await setup();
    const ev = await gedcomEvidence(fx.library, project);
    const saved = [];
    const done = vi.fn();
    render(<GedcomExport people={project.people} sources={[]} baseName="tree" loadEvidence={async () => ev}
      loadImage={async () => ({ bytes: new Uint8Array([1]), mimeType: "image/jpeg" })} onDownload={(b, n) => saved.push([b, n])} onDone={done} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("gedcom-counts").textContent).toBe("6 people · 1 fact with sources · 5 linked records · 4 record images"));
    expect(screen.getByLabelText(/Include the records/).checked).toBe(true);
    fireEvent.click(screen.getByLabelText(/7\.0/));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0][1]).toBe("tree.gdz");
    expect(done).toHaveBeenCalledWith("Exported GEDCOM 7.0 with 1 fact cited and 5 linked records, 4 record images");
    cleanup();
    // without the evidence layer: the .ged as before, images not offered
    const saved2 = [];
    render(<GedcomExport people={project.people} sources={[]} baseName="tree" loadEvidence={null} onDownload={(b, n) => saved2.push([b, n])} onDone={() => {}} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("gedcom-counts").textContent).toMatch(/0 record images/));
    expect(screen.getByLabelText(/Include the records/).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(saved2.map((x) => x[1])).toEqual(["tree.ged"]));
  });

  it("zip (5.5.1) and GEDZIP (7.0): the .ged and the page images, FILE paths that exist; a page without an image keeps its text", async () => {
    const { fx, project } = await setup();
    const ev = await gedcomEvidence(fx.library, project);
    const noImage = ev.images[0].key;
    const loadImage = async (p) => (p.key === noImage ? null : { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/jpeg" });
    const z5 = await gedcomPackage({ people: project.people, evidence: ev, withImages: true, loadImage, baseName: "tree" });
    expect(z5).toMatchObject({ fileName: "tree.zip", images: 3, missing: 1 });
    const zip5 = await JSZip.loadAsync(z5.bytes);
    const ged5 = await zip5.file("tree.ged").async("string");
    const files5 = [...ged5.matchAll(/\d FILE (\S+)/g)].map((m) => m[1]);
    expect(files5.length).toBeGreaterThan(0);
    for (const f of files5) expect(zip5.file(f)).toBeTruthy();
    expect(ged5).toMatch(/3 OBJE\n4 FILE media\/[\w-]+\.jpg\n5 FORM jpg\n4 TITL Registre Craiova, page \d/);
    expect(ged5).toMatch(/3 PAGE page 1\n3 DATA\n4 TEXT Ion: născut la 2 mai 1850\n/);   // the page without an image: text only
    const z7 = await gedcomPackage({ people: project.people, version: "7.0", evidence: ev, withImages: true, loadImage, baseName: "tree" });
    expect(z7.fileName).toBe("tree.gdz");
    const zip7 = await JSZip.loadAsync(z7.bytes);
    const ged7 = await zip7.file("gedcom.ged").async("string");
    expect(ged7).toMatch(/3 OBJE @O1@/);
    expect(ged7).toMatch(/0 @O1@ OBJE\n1 FILE media\/[\w-]+\.jpg\n2 FORM image\/jpeg/);
    for (const f of [...ged7.matchAll(/\d FILE (\S+)/g)].map((m) => m[1])) expect(zip7.file(f)).toBeTruthy();
    // every pointer resolves to a record
    const defined = new Set([...ged7.matchAll(/^0 (@\w+@)/gm)].map((m) => m[1]));
    for (const m of ged7.matchAll(/^[1-9] \w+ (@\w+@)$/gm)) expect(defined.has(m[1])).toBe(true);
    // without images: the .ged alone
    const plain = await gedcomPackage({ people: project.people, evidence: ev, withImages: false, loadImage, baseName: "tree" });
    expect(plain).toMatchObject({ fileName: "tree.ged", mimeType: "text/plain" });
    expect(plain.text).not.toMatch(/OBJE/);
  });

  it("Meridian's own export reads back: people, families, Julian dates, the record citations as citations (GEDCOM 7.0 import)", async () => {
    const { fx, project } = await setup();
    const ev = await gedcomEvidence(fx.library, project);
    for (const version of ["5.5.1", "7.0"]) {
      const back = parseGedcom(exportGedcom(project.people, { version, evidence: ev }));
      expect(back.version).toBe(version);
      const ion = back.people.find((p) => legacyImportId(p.id) === "imp_T3");
      expect(ion.birth).toMatchObject({ year: 1850, month: 5, day: 2, calendar: "julian" });
      expect(ion.birth.citations[0]).toMatchObject({ sourceId: ion.birth.sourceId, page: "page 1", text: "Ion: născut la 2 mai 1850" });
      expect(back.sources.find((s) => s.id === ion.birth.sourceId).title).toBe("Registre Craiova");
      const bapm = ion.events.find((e) => e.label === "Baptism");
      expect(bapm).toMatchObject({ year: 1877, month: 2, day: 20, calendar: "julian" });
      expect(bapm.citations[0].text).toMatch(/^Iohannes Hariton, father · baptism/);
      expect(back.people.find((p) => legacyImportId(p.id) === "imp_T1").death.citations[0].text).toMatch(/^Dumitru Hariton, deceased · death/);
      expect(back.families.some((f) => parseGedcomDate(f.marriage.date).year === 1875)).toBe(true);
    }
  });

  it("a GEDZIP from the export imports: its .ged read, its images handed on with the citations that show them (GEDCOM 7.0 import; PR #54 review, b)", async () => {
    const { fx, project } = await setup();
    const ev = await gedcomEvidence(fx.library, project);
    const z7 = await gedcomPackage({ people: project.people, version: "7.0", evidence: ev, withImages: true, loadImage: async () => ({ bytes: new Uint8Array([1]), mimeType: "image/jpeg" }), baseName: "tree" });
    const f = new Blob([z7.bytes]); f.name = z7.fileName;
    const back = await readGedcomFile(f);
    expect(back.people).toHaveLength(project.people.length);
    expect(back.media).toHaveLength(z7.images);
    // the image records are read by the citations that point to them, the marriage's too (PR #56 review, a)
    expect(back.skipped.records).toEqual({});
    expect(back.skipped.tags).toEqual({});
    expect(back.families.find((f) => f.marriage.citations)?.marriage.citations[0].mediaFiles).toHaveLength(1);
    const files = new Set(back.media.map((m) => m.path));
    const shown = back.people.flatMap((p) => [p.birth, p.death, ...p.events]).flatMap((f) => f?.citations ?? []).flatMap((c) => c.mediaFiles ?? []);
    expect(shown.length).toBeGreaterThan(0);
    for (const m of shown) expect(files.has(m)).toBe(true);
  });
});
