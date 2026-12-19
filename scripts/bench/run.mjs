// Large-library benchmark, library level (2026-12-19). Seeds the test library of scripts/bench/seed.js into an
// in-memory IndexedDB (fake-indexeddb) and times what the app does with it: the snapshot every view reads, the search
// index (full build, a search, an update after new records), Find matches (full and incremental), Name variants, the
// records of a person, the GEDCOM export and the project bundle. Prints a table against the targets (an interactive
// step under 1 s, a whole-library run under 30 s) and writes it as JSON.
// Usage: node scripts/bench/run.mjs [scale=1] [seed=7] [--json out.json] [--bundle out.json] [--from bundle.json]
//   --bundle  also write the seeded library and project (for scripts/bench/browser.mjs, and for --from)
//   --seed-only  with --bundle: seed, write the file, stop
//   --from    load a library written by --bundle instead of seeding it again (seeding takes minutes at scale 1)
// Run by hand, not in CI. Source modules are loaded through Vite (the evidence code imports a JSON schema).
import fs from "node:fs";
import { createServer } from "vite";

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const JSON_OUT = flag("--json"), BUNDLE_OUT = flag("--bundle"), FROM = flag("--from");
const SEED_ONLY = args.includes("--seed-only") && args.splice(args.indexOf("--seed-only"), 1);
const SCALE = Number(args[0] ?? 1), SEED = Number(args[1] ?? 7);
const root = new URL("../..", import.meta.url).pathname.replace(/\/$/, "");

const server = await createServer({ root, configFile: false, logLevel: "error", server: { middlewareMode: true, hmr: false }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
const load = (p) => server.ssrLoadModule(p);
try {
  const { IDBFactory, IDBKeyRange } = await import("fake-indexeddb");
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  const { IndexedDBAdapter } = await load("/src/storage/adapters/IndexedDBAdapter.js");
  const seed = await load("/scripts/bench/seed.js");
  const search = await load("/src/search/index.js");
  const { runMatching } = await load("/src/workers/resolveClient.js");
  const { applyMatches } = await load("/src/conclusions/matching.js");
  const names = await load("/src/resolve/nameVariantSuggest.js");
  const { personaProfiles } = await load("/src/resolve/profiles.js");
  const { personRecordsFor } = await load("/src/conclusions/personRecords.js");
  const { gedcomEvidence } = await load("/src/conclusions/gedcomEvidence.js");
  const { gedcomPackage } = await load("/src/gedcomZip.js");
  const { evidenceSeedsOf } = await load("/src/conclusions/evidenceSeeds.js");
  const { recordsToReview } = await load("/src/evidence/index.js");

  const rows = [];
  const time = async (step, target, fn, note = "") => {
    const t = performance.now();
    const out = await fn();
    const ms = Math.round(performance.now() - t);
    rows.push({ step, ms, target, ok: ms <= target, note: typeof note === "function" ? note(out) : note });
    process.stderr.write(`  ${step}: ${ms} ms\n`);
    return out;
  };
  const INTERACTIVE = 1000, WHOLE = 30000;

  const storage = new IndexedDBAdapter();
  let library, project, counts;
  if (FROM) {
    const saved = JSON.parse(fs.readFileSync(FROM, "utf8"));
    const { createEvidenceLibrary } = await load("/src/evidence/index.js");
    library = createEvidenceLibrary(storage);
    await time("load the library from a bundle (one transaction)", WHOLE, () => library.bundle.merge(saved.evidence));
    project = saved.project;
    const c = saved.evidence.counts;
    counts = saved.counts ?? { pages: c.pages, records: c.records, personas: c.personas, assertions: c.assertions, tree: project.people.length, accepted: project.personaLinks.filter((l) => l.status === "accepted").length };
  } else {
    process.stderr.write(`seeding (scale ${SCALE}, seed ${SEED})…\n`);
    let lastShown = 0;
    const seeded = await time("seed the library (not a user step)", Infinity, () => seed.seedLibrary(storage, { scale: SCALE, seed: SEED,
      onProgress: (d, n) => { if (d - lastShown >= 100 || d === n) { lastShown = d; process.stderr.write(`  ${d}/${n} pages\n`); } } }));
    library = seeded.library;
    const p = seed.seedProject(seeded);
    project = p.project;
    counts = { ...seeded.counts, ...p.counts };
    if (BUNDLE_OUT) {
      // every source, record person and value (and so every record, page and scan): the whole library
      const whole = await library.searchIndex.snapshot({ includeWithdrawn: true });
      const all = await library.bundle.collect({ sourceIds: whole.sources.map((x) => x.id), personaIds: whole.personas.map((x) => x.id), assertionIds: whole.assertions.map((x) => x.id) });
      fs.writeFileSync(BUNDLE_OUT, JSON.stringify({ evidence: all, project, counts }));
      process.stderr.write(`wrote ${BUNDLE_OUT} (${Math.round(fs.statSync(BUNDLE_OUT).size / 1e6)} MB, ${all.counts.records} records, ${all.counts.assertions} assertions)\n`);
    }
    if (SEED_ONLY) process.exit(0);
  }
  process.stderr.write(JSON.stringify(counts) + "\n");

  const snap = await time("read the library (snapshot)", INTERACTIVE, () => library.searchIndex.snapshot());
  // Documents: what the list shows for every document (text status, values waiting), as DocumentsSection's refresh
  const { textStatusOf } = await load("/src/ingest/pipeline.js");
  const { proposalsByPage, recordsOfPage, snapshotReader } = await load("/src/evidence/index.js");
  await time("Documents: status of every document", INTERACTIVE, async () => {
    const copies = await library.copies.listCurrent();
    const st = await textStatusOf({ library, copyIds: copies.map((c) => c.id) });
    const view = snapshotReader ? snapshotReader(await library.searchIndex.snapshot({ includeWithdrawn: true })) : library;   // as DocumentsSection reads (the view since 2026-12-19)
    for (const c of copies) st[c.id].proposed = (await proposalsByPage(view, c.id, recordsOfPage)).reduce((m, w) => m + w.proposed, 0);
    return st;
  }, (st) => `${Object.keys(st).length} documents`);
  await time("records waiting for review", INTERACTIVE, () => recordsToReview(library), (r) => `${r.length ?? Object.keys(r).length} records`);
  // search
  const service = search.createSearchService(library);
  await time("search index: full build", WHOLE, () => service.rebuild(), (r) => `${r.docCount} documents`);
  await time("search index: load stored (opening Search)", INTERACTIVE, async () => { const s = search.createSearchService(library); return s.ensure(); });
  const queries = ["Ion Hariton", "Iohannes Haritonu", "Maria", "Popescu Săhăteni", "botez 1850", "Constantin Ionescu", "fierar", "Gheorghe Dumitrescu", "Ana Popa", "Elena Băltăceanu"];
  for (const q of queries.slice(0, 4)) await time(`search: "${q}"`, INTERACTIVE, () => service.query({ q, limit: 50 }), (r) => `${r.hits.length} hits`);
  await time("search: 10 searches in a row", INTERACTIVE * 10, async () => { for (const q of queries) await service.query({ q }); });
  // matching
  const full = await time("Find matches: whole library", WHOLE, () => runMatching({ library, project, full: true }), (r) => `${r.result.counts.proposed} proposals, ${r.result.counts.groups ?? 0} groups`);
  project = full.apply(project).project;
  await time("Find matches: again, nothing changed", INTERACTIVE * 5, () => runMatching({ library, project }), (r) => `${r.result.counts.proposed} proposals`);
  await time("record people profiles", INTERACTIVE, () => personaProfiles(snap), (r) => `${r.size} profiles`);
  // name variants
  const tree = project.people.map((p) => ({ id: p.id, name: p.name }));
  const census = await time("Name variants: the names in use", INTERACTIVE, () => names.nameCensus({ snapshot: snap, tree }));
  const pairs = await library.nameVariants.list();
  await time("Name variants: suggestions", INTERACTIVE, () => names.suggestPairs(census, { pairs, notPairs: names.notPairsOf(project) }), (r) => `${r.length} suggestions`);
  await time("Name variants: with the records' names", INTERACTIVE, () => names.suggestPairs(census, { pairs, recordsToo: true }), (r) => `${r.length} suggestions`);
  // the board: the records of the people shown (a family of ~30) and of everyone
  const shown = project.people.slice(0, 30).map((p) => p.id);
  await time("timeline: records of 30 people", INTERACTIVE, () => personRecordsFor(snap, project, shown));
  await time("timeline: records of all 500 people", INTERACTIVE, () => personRecordsFor(snap, project, project.people.map((p) => p.id)));
  // GEDCOM and the project bundle
  const ev = await time("GEDCOM: the evidence behind it", WHOLE, () => gedcomEvidence(library, project), (r) => `${Object.keys(r.linkedRecords).length} people with records, ${r.images.length} images`);
  await time("GEDCOM: the file (5.5.1)", INTERACTIVE * 5, () => gedcomPackage({ people: project.people, version: "5.5.1", evidence: ev }), (r) => `${Math.round((r.text?.length ?? r.bytes.length) / 1024)} KB`);
  await time("GEDCOM: the file (7.0)", INTERACTIVE * 5, () => gedcomPackage({ people: project.people, version: "7.0", evidence: ev }));
  const bundle = await time("project bundle: collect its evidence", WHOLE, () => library.bundle.collect(evidenceSeedsOf(project)), (r) => `${r.counts.assertions} assertions`);
  // incremental search after 50 new records (a page of records more, ten times)
  const more = await seed.seedLibrary(storage, { scale: 0.01, seed: SEED + 1 });
  await time("search index: update after new records", INTERACTIVE * 5, () => service.update(), (r) => `${r.changed} changed${r.full ? " (full)" : ""}`);
  // I7: the updated index finds the same as a full rebuild
  const fresh = search.createSearchService(library); await fresh.rebuild();
  // every document each search matches (runQuery stops at 100 results, where equal scores may be cut either way)
  const ids = (svc, q) => svc.current().index.search(q).map((h) => h.id).sort().join();
  for (const q of queries) if (ids(service, q) !== ids(fresh, q)) throw new Error(`incremental and full search differ for "${q}"`);
  rows.push({ step: "check: incremental search equals full (I7)", ms: 0, target: 0, ok: true, note: `${more.counts.records} records added` });
  void bundle;

  const pad = (s, n) => String(s).padEnd(n);
  console.log(`\nLarge-library benchmark — scale ${SCALE}, seed ${SEED}: ${counts.pages} pages, ${counts.records} records, ${counts.personas} record people, ${counts.assertions} assertions; tree ${counts.tree}, ${counts.accepted} accepted links\n`);
  console.log(pad("step", 46), pad("ms", 8), pad("target", 8), "ok", " note");
  for (const r of rows) console.log(pad(r.step, 46), pad(r.ms, 8), pad(r.target === Infinity ? "-" : r.target, 8), r.ok ? "✓ " : "✗ ", r.note);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ scale: SCALE, seed: SEED, counts, rows }, null, 1));
} finally {
  await server.close();
}
