// A tiny Stare Civilă IDX Finder site for tests: the manifest, the catalogue, two name shards, a place shard and
// register files, served by a stubbed fetch (gzip files gzipped, as on the live site).
import { gzipSync } from "node:zlib";

export const CATALOGUE = {
  generated_at: "2026-12-03T03:52:28Z", source: "https://descopera.arhivelenationale.ro",
  counties: [{ name: "Alba", prefix: "AB-" }, { name: "Prahova", prefix: "PH-" }], levels: ["Dosar"],
  rows: [
    [1, 101, "PH-F-00006-209-1866(PR5)", "Registrul de stare civilă pentru născuți", "1866", 0],
    [1, 102, "PH-F-00006-209-1866-3(PR5)", "Registrul stării civile pentru: morţi", "1866 – 1867", 0],
    [0, 201, "AB-F-00007-2-3", "Mitrica botezaților", "1850 – 1855", 0],
    [1, 103, "PH-F-00006-209-1870", "Registrul de stare civilă pentru născuți", "1870", 0],
  ],
};
export const R101 = [[101, "Ion Hariton", "Ploiești", "naștere", "1866-03-26", "1866", "N-12", "104", "~0107.TIFF"],
  [101, "Maria Popescu", "Ploiești", "naștere", "1866-04-02", "1866", "N-13", "104", "~0108.TIFF"]];
export const R102 = [[102, "Ion Hariton", "Ploiești", "deces", "12.01.1867", "", "D-3", "7", "~0012.TIFF"],
  [102, "Hariton Gheorghe", "Ploești", "", "1867-02-01", "", "D-9", "8", "~0015.TIFF"]];
// a Prahova village called Altenburg in the index: Abrud's old German name too, in another county
const R103 = [[103, "Ion Popa", "Altenburg", "naștere", "1870-01-09", "1870", "N-1", "1", "~0001.TIFF"]];
const R201 = [[201, "Ioan Haritun", "Abrud", "botez", "1851-05-04", "1851", "", "3", "~0004.TIFF"]];
export const MANIFEST = {
  generated_at: "2026-12-17T13:49:38Z", records: 3, entries: 5, privacy_cutoff_year: 1926, min_token: 3, format: 2,
  columns: ["record_id", "name", "place", "event", "date", "year", "act", "page", "image"],
  shards: { har: [4, 400], ion: [3, 300], pop: [1, 100], gheorghe_: [1, 90] },
  places: { plo: 2, abr: 1, alt: 1 }, registers: { 101: 2, 102: 2, 201: 1, 103: 1 },
};
const FILES = {
  "names/index.json": MANIFEST,
  "catalogue.json": CATALOGUE,
  "names/prefixes.json": { 101: "PH-FD-00006-209-1866(PR5)_", 102: "PH-FD-00006-209-1866-3(PR5)_", 201: "AB-FD-00007_" },
  "names/batches.json": { 101: [[5501, 1], [5502, 101]] },
  "names/n/har.gz": [R101[0], R102[0], R102[1], R201[0]],
  "names/n/ion.gz": [R101[0], R102[0], R201[0]],
  "names/n/pop.gz": [R101[1], R103[0]],
  "names/n/gheorghe_.gz": [R102[1]],
  "names/p/plo.gz": { ploiesti: [[101, 2], [102, 1]], ploesti: [[102, 1]] },
  "names/p/abr.gz": { abrud: [[201, 1]] },
  "names/p/alt.gz": { altenburg: [[103, 1]] },
  "places.json": { places: [["Q1", "Ploiești", "Prahova", { hu: ["Ploieşti"], "ro-x-old": ["Ploești"] }, [44.9, 26.0]], ["Q2", "Abrud", "Alba", { hu: ["Abrudbánya"], de: ["Altenburg"] }, [46.2, 23.0]]] },
  "names/r/101.gz": R101, "names/r/102.gz": R102, "names/r/201.gz": R201, "names/r/103.gz": R103,
};

/** fetch(url) for the fixture site; `log` collects the paths asked for; `fail` makes those paths fail. */
// `files`: paths served instead (the index as rebuilt later: a row corrected or taken out)
export function idxFetch({ base = "https://idx.test/", log = [], fail = new Set(), files = {} } = {}) {
  return async (url) => {
    const path = String(url).slice(`${base}data/`.length);
    log.push(path);
    const all = { ...FILES, ...files };
    if (fail.has(path) || !(path in all)) return new Response("missing", { status: fail.has(path) ? 503 : 404 });
    const json = JSON.stringify(all[path]);
    return new Response(path.endsWith(".gz") ? gzipSync(json) : json, { status: 200 });
  };
}
