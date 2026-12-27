import fs from "node:fs";
import path from "node:path";
import { createHotar } from "../atlas/hotarIndex.js";

export const SALCIILE = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "hotar", "salciile.json"), "utf8"));
const src = { ohm: { title: "OpenHistoricalMap", licence: "CC0 1.0" }, histogis: { title: "HistoGIS", licence: "CC BY 4.0" }, wikidata: { title: "Wikidata", licence: "CC0 1.0" } };
const e = (id, level, type, name, more = {}) => ({ id, level, type, names: [{ name, lang: "ro", src: ["wikidata"] }], ...more });
/** Cluj as Hotar has it, shortened: one county name for two periods from two sources, provinces and states on the village. */
export const CLUJ = {
  sources: src,
  entities: [
    e("siruta:54984", "village", "sat", "Cluj-Napoca", { coord: [46.78, 23.56], xref: { wikidata: "Q16898189" }, names: [{ name: "Cluj-Napoca", lang: "ro", src: ["wikidata"] }, { name: "Kolozsvár", lang: "hu", src: ["wikidata"] }] }),
    e("siruta:54975", "commune", "municipiu", "Cluj-Napoca", { xref: { wikidata: "Q100188" } }), e("h:judet-cluj", "county", "județ", "Cluj", { xref: { wikidata: "Q182624" } }),
    { ...e("h:varmegye-kolozs", "county", "vármegye", "Kolozs vármegye", { full: true }), names: [{ name: "Kolozs vármegye", lang: "hu" }, { name: "Comitatul Cluj", lang: "ro" }] },
    e("h:transilvania", "region", "principat", "Transilvania", { exonyms: true }), e("h:regatul-ungariei", "region", "regat", "Regatul Ungariei", { exonyms: true }),
    e("h:imperiul-austriac", "state", "stat", "Imperiul Austriac", { xref: { wikidata: "Q131964" } }), e("h:austro-ungaria", "state", "stat", "Austro-Ungaria", { xref: { wikidata: "Q28513" } }),
    e("h:regatul-romaniei", "state", "stat", "Regatul României", { xref: { wikidata: "Q203493" } }), e("h:romania", "state", "republică", "România", { xref: { wikidata: "Q218" } }),
  ],
  claims: [
    { child: ["siruta:54984"], parent: "h:varmegye-kolozs", from: "1815-09-06", to: "1850-01-01", src: ["histogis"] }, { child: ["siruta:54984"], parent: "h:varmegye-kolozs", from: "1876-06-19", to: "1921-07-26", src: ["ohm"] },
    { child: ["siruta:54984"], parent: "h:transilvania", from: "1804-08-11", to: "1867-05-29", src: ["ohm"] }, { child: ["siruta:54984"], parent: "h:regatul-ungariei", from: "1867-05-29", to: "1918-11-16", src: ["ohm"] },
    { child: ["siruta:54984"], parent: "h:imperiul-austriac", from: "1804-08-11", to: "1867-05-29", src: ["ohm"] }, { child: ["siruta:54984"], parent: "h:austro-ungaria", from: "1867-05-29", to: "1918-10-31", src: ["ohm"] },
    { child: ["siruta:54984"], parent: "h:regatul-romaniei", from: "1919", to: "1940-06-28", src: ["ohm"] },
    { child: "siruta:54984", parent: "siruta:54975", from: "2026-01-01", fromAttested: true, src: ["wikidata"] }, { child: "siruta:54975", parent: "h:judet-cluj", from: "2026-01-01", fromAttested: true, src: ["wikidata"] }, { child: "h:judet-cluj", parent: "h:romania", from: "2026-01-01", fromAttested: true, src: ["wikidata"] },
  ],
};

/** Hotar's site as a stand-in: { fetchFn, calls }. */
export function fakeSite(files = { "salciile.json": SALCIILE, "cluj.json": CLUJ }, index = {}, links = {}) {
  const calls = [];
  const all = { "index.json": { format: 1, links: "links.json", files: Object.keys(files).map((path) => ({ path, what: "units" })).concat({ path: "areas.json", what: "areas" }), ...index }, "links.json": { same: [], near: [], ...links }, ...files };
  return { calls, fetchFn: async (url) => { const p = url.split("/data/")[1]; calls.push(p); return p in all ? { ok: true, status: 200, json: async () => structuredClone(all[p]) } : { ok: false, status: 404 }; } };
}
export const fakeHotar = (...a) => createHotar({ fetchFn: fakeSite(...a).fetchFn });
