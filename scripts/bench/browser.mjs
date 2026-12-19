// Large-library benchmark, in the browser (2026-12-19). Loads the library written by
// `node scripts/bench/run.mjs --bundle <file>` into the browser's own IndexedDB (one bundle merge, plus a small JPEG
// per scan), then times what a person waits for: the first load, opening Evidence and each of its sections, a search,
// Find matches, Name variants, and the GEDCOM dialog. A step is timed from the click to the moment what it waits for
// is on the page (the index ready, the first record to review, the counts…); the longest task that blocked the page
// meanwhile is noted too.
// Usage: start the dev server (npx vite --port 5174), then
//   node scripts/bench/browser.mjs <bundle.json> [--json out.json] [--url http://localhost:5174/meridian/] [--dev http://localhost:5174]
// For the numbers a person sees, time a production build: `npm run build && npx vite preview --port 5175`, then
// --url http://localhost:5175/meridian/ (the dev server serves every module on its own, which slows the first open of
// each part, the search worker most). The library is still loaded through the dev server's modules (--dev, which
// must stay running): their requests are fetched from it.
// Run by hand with Playwright installed; not in CI.
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const JSON_OUT = flag("--json"), URL = flag("--url") ?? "http://localhost:5174/meridian/", DEV = flag("--dev") ?? "http://localhost:5174";
const BUNDLE = args[0];
if (!BUNDLE) { console.error("usage: node scripts/bench/browser.mjs <bundle.json> [--json out.json]"); process.exit(1); }
const INTERACTIVE = 1000, WHOLE = 30000;

const profile = fs.mkdtempSync(`${process.env.TMPDIR ?? "/tmp"}/meridian-bench-`);
const ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = ctx.pages()[0] ?? await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.route(/wikidata\.org|geonames\.org|huggingface/, (r) => r.fulfill({ status: 503, body: "offline" }));
await page.route("**/__bench/bundle.json", (r) => r.fulfill({ status: 200, contentType: "application/json", body: fs.readFileSync(BUNDLE) }));
// against a build: the modules the loading step imports come from the dev server
if (new globalThis.URL(URL).origin !== new globalThis.URL(DEV).origin) {
  const origin = new globalThis.URL(URL).origin;
  await page.route((u) => u.origin === origin && /^\/meridian\/(src|node_modules|@vite|@id|@fs|@react-refresh)/.test(u.pathname),
    async (r) => { const u = new globalThis.URL(r.request().url()); r.fulfill({ response: await r.fetch({ url: DEV + u.pathname + u.search }) }); });
}
// long tasks (the page blocked for 50 ms or more), from the start
await page.addInitScript(() => {
  window.__long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true }); } catch { /* no long tasks */ }
});
const rows = [];
// a step: from the action to the moment `ready` (a check on the page) holds; the longest blocking task meanwhile
const step = async (name, target, act, ready, { note = null, fromNavigation = false } = {}) => {
  const t0 = fromNavigation ? 0 : await page.evaluate(() => performance.now());
  await act();
  const t1 = await (await page.waitForFunction(ready.fn, ready.arg ?? null, { polling: 25, timeout: 600000 })).jsonValue();
  const longest = await page.evaluate((t) => Math.round(window.__long.filter(([s]) => s >= t).reduce((m, [, d]) => Math.max(m, d), 0)), t0);
  const ms = Math.round(t1 - t0), extra = note ? await note().catch(() => "") : "";
  rows.push({ step: name, ms, target, ok: ms <= target, longestTask: longest, note: extra });
  console.error(`  ${name}: ${ms} ms (longest task ${longest} ms) ${extra}`);
};
const click = (locator) => () => locator.evaluate((el) => el.click());
// ready checks, run in the page: they return performance.now() when the step is done
const has = (selector) => ({ fn: (sel) => document.querySelector(sel) && performance.now(), arg: selector });
const textOf = (selector, re) => ({ fn: ([sel, src]) => new RegExp(src).test(document.querySelector(sel)?.textContent ?? "") && performance.now(), arg: [selector, re] });
const changed = (selector, before) => ({ fn: ([sel, old]) => { const t = document.querySelector(sel)?.textContent; return t != null && t !== old && performance.now(); }, arg: [selector, before] });


try {
  await page.goto(URL); await page.waitForTimeout(2500);
  console.error("loading the library into the browser…");
  const loaded = await page.evaluate(async () => {
    const t = performance.now();
    const { storage } = await import("/meridian/src/storage/StorageService.js");
    const { createEvidenceLibrary } = await import("/meridian/src/evidence/index.js");
    const { evidence, project } = await (await fetch("/__bench/bundle.json")).json();
    const library = createEvidenceLibrary(storage);
    await library.bundle.merge(evidence);
    const merged = performance.now() - t;
    // a small scan per copy, so pages open and the GEDCOM export can cut the records' boxes
    const c = document.createElement("canvas"); c.width = 600; c.height = 850;
    const g = c.getContext("2d");
    for (const copy of evidence.copies) {
      g.fillStyle = "#f4ecd8"; g.fillRect(0, 0, 600, 850); g.fillStyle = "#222"; g.font = "22px serif";
      for (let i = 0; i < 5; i++) { g.strokeRect(30, 17 + i * 161, 540, 145); g.fillText(`${copy.fileName} — entry ${i + 1}`, 50, 60 + i * 161); }
      await storage.saveBlob(copy.storage.blobKey, await new Promise((r) => c.toBlob(r, "image/jpeg", 0.7)));
    }
    const list = await storage.listProjects();
    await storage.saveProject({ ...project, id: list[0]?.id ?? project.id, settings: { ...project.settings, evidenceUi: true } });
    return { merged: Math.round(merged), total: Math.round(performance.now() - t), records: evidence.counts.records, copies: evidence.copies.length };
  });
  console.error(`  loaded ${loaded.records} records in ${loaded.merged} ms (with scans ${loaded.total} ms)`);
  rows.push({ step: "load the library (bundle merge, not a user step)", ms: loaded.merged, target: Infinity, ok: true, longestTask: 0, note: `${loaded.records} records` });

  const firstName = await page.evaluate(async () => (await (await fetch("/__bench/bundle.json")).json()).project.people[0].name);
  await step("first load of the app", 3000, () => page.reload(), { fn: (n) => document.body.innerText.includes(n) && performance.now(), arg: firstName }, { fromNavigation: true });
  await step("open Evidence (Search, index ready)", INTERACTIVE, click(page.getByRole("button", { name: "Evidence" }).first()), textOf('[data-testid="index-status"]', "indexed"),
    { note: () => page.getByTestId("index-status").textContent() });
  const nav = (label) => page.getByRole("navigation", { name: "Evidence sections" }).getByRole("button", { name: label }).first();
  const results = '[data-testid="search-results"] [role="status"]';
  for (const q of ["Ion Hariton", "Maria", "Iohannes Haritonu"]) {   // each with a different count of results (the check waits for the count line to change)
    const before = await page.evaluate((sel) => document.querySelector(sel)?.textContent ?? null, results);
    await step(`search: ${q}`, INTERACTIVE, async () => { await page.getByLabel("Search for").fill(q); await page.getByLabel("Search for").press("Enter"); }, changed(results, before),
      { note: () => page.locator(results).textContent() });
  }
  await step("Documents (with values waiting)", INTERACTIVE, click(nav(/^Documents/)), has('[data-testid="proposals-waiting"]'), { note: () => page.getByTestId("proposals-waiting").textContent() });
  await step("To review (first record)", INTERACTIVE, click(nav(/^To review/)), has('[data-testid="review-card"]'), { note: () => page.getByTestId("review-count").textContent() });
  await step("People", INTERACTIVE, click(nav(/^People/)), has('[data-testid="people-section"]'));
  await step("Matches (ready to find)", INTERACTIVE, click(nav(/^Matches/)), { fn: () => [...document.querySelectorAll("button")].some((b) => b.textContent === "Find matches" && !b.disabled) && performance.now() },
    { note: async () => `${await page.getByTestId("match-candidate").count()} waiting shown` });
  await step("Find matches (whole library)", WHOLE, click(page.getByRole("button", { name: /^Find matches/ })), textOf('[data-testid="matches-status"]', "Compared|failed"),
    { note: async () => `${(await page.getByTestId("matches-status").textContent()).slice(0, 90)} · ${await page.getByTestId("match-candidate").count()} shown` });
  await step("Places (list)", INTERACTIVE, click(nav(/^Places/)), has('[data-testid="place-group"]'), { note: async () => `${await page.getByTestId("place-group").count()} groups shown` });
  await step("Settings & tools (Name variants)", INTERACTIVE, click(nav(/^Settings & tools/)), has('[data-testid="variant-suggestion"]'), { note: async () => `${await page.getByTestId("variant-suggestion").count()} suggestions shown` });
  await step("back to the timeline", INTERACTIVE, click(page.getByRole("button", { name: "← Timeline" })), { fn: () => !document.querySelector('[data-testid="evidence-page"]') && performance.now() });
  await step("GEDCOM dialog (counts)", WHOLE, async () => {
    await page.getByRole("button", { name: /^Export/ }).first().click();
    await page.getByRole("button", { name: /GEDCOM/ }).click();
  }, { fn: () => { const t = document.querySelector('[data-testid="gedcom-counts"]')?.textContent ?? ""; return t && !/Reading/.test(t) && performance.now(); } }, { note: () => page.getByTestId("gedcom-counts").textContent() });
  {
    const dlg = page.getByTestId("gedcom-export");
    const box = dlg.getByRole("checkbox", { name: /images/i }).first();
    if (await box.count() && !(await box.isChecked())) await box.check();
    const t0 = Date.now();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 600000 }), dlg.getByRole("button", { name: "Export" }).click()]);
    await dl.path();
    const ms = Date.now() - t0;
    rows.push({ step: "GEDCOM export with images", ms, target: WHOLE, ok: ms <= WHOLE, longestTask: 0, note: dl.suggestedFilename() });
    console.error(`  GEDCOM export with images: ${ms} ms`);
  }
  // opening Evidence on another day: the index is stored, only loaded
  await page.keyboard.press("Escape").catch(() => {});
  await step("first load again", 3000, () => page.reload(), { fn: (n) => document.body.innerText.includes(n) && performance.now(), arg: firstName }, { fromNavigation: true });
  await step("open Evidence (index stored)", INTERACTIVE, click(page.getByRole("button", { name: "Evidence" }).first()), textOf('[data-testid="index-status"]', "indexed"));
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`\nLarge-library benchmark in the browser (Chromium, real IndexedDB): ${loaded.records} records\n`);
  console.log(pad("step", 40), pad("ms", 8), pad("target", 8), "ok", " longest task", " note");
  for (const r of rows) console.log(pad(r.step, 40), pad(r.ms, 8), pad(r.target === Infinity ? "-" : r.target, 8), r.ok ? "✓ " : "✗ ", pad(r.longestTask, 12), r.note);
  if (errors.length) console.log("\npage errors:", errors);
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ rows, errors }, null, 1));
} finally {
  await ctx.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
