import { describe, it, expect } from "vitest";
import { unitsOn, check, holds } from "../atlas/resolve.js";
import { createHotar, daysOf, unsureDaysOf, hotarUrl } from "../atlas/hotarIndex.js";
import { SALCIILE, fakeSite, fakeHotar } from "./hotarFixture.js";

const at = (day) => Object.fromEntries(Object.entries(unitsOn(SALCIILE, "siruta:135155", day)).map(([level, units]) => [level, units.map((u) => u.id.replace(/^h:/, "") + (u.certain ? "" : "?"))]));
const history = async (id) => { const r = await fakeHotar().load(); return r.history(id).map((x) => [x.child, x.from, x.to, x.options.map((o) => o.id).sort().join(" or ")]); };

describe("Hotar's resolver, copied verbatim", () => {
  it("gives the answers of Hotar's own test for Sălciile", () => {
    expect(check(SALCIILE)).toEqual([]);
    expect(at("1828-06-01")).toEqual({ district: ["plasa-jilava-ialomita"], county: ["judet-ialomita"], state: ["tara-romaneasca"] });
    expect(at("1892-10-31")).toEqual({ commune: ["siruta:135146"], district: ["plasa-podgoria-cricov"], county: ["judet-prahova"], state: ["regatul-romaniei"] });
    expect(at("1892-11-01")).toEqual({ commune: ["siruta:135146"], district: ["plasa-campu-prahova"], county: ["judet-prahova"], state: ["regatul-romaniei"] });
    expect(at("1900-06-01")).toEqual({ commune: ["siruta:135146"], district: ["plasa-podgoria-cricov", "plasa-campu-prahova?"], county: ["judet-prahova"], state: ["regatul-romaniei"] });
    expect(at("1960-06-01")).toEqual({ commune: ["siruta:135146"], district: ["raion-mizil", "raion-cricov?"], region: ["regiune-ploiesti"], state: ["rpr"] });
  });
});

describe("Hotar's files", () => {
  it("only the unit files are read, once; a failure is told and tried again; a new format is refused", async () => {
    const site = fakeSite();
    const hotar = createHotar({ fetchFn: site.fetchFn });
    await Promise.all([hotar.load(), hotar.load()]);
    expect(site.calls).toEqual(["index.json", "links.json", "salciile.json", "cluj.json"]);
    let down = true;
    const flaky = createHotar({ fetchFn: async (u) => { if (down) throw new Error("offline"); return site.fetchFn(u); } });
    await expect(flaky.load()).rejects.toMatchObject({ kind: "unreachable" });
    down = false;
    expect((await flaky.load()).get("siruta:135155").names[0].name).toBe("Sălciile");
    await expect(createHotar({ fetchFn: fakeSite(undefined, { format: 2 }).fetchFn }).load()).rejects.toMatchObject({ kind: "format" });
  });

  it("the days of a claim: the end is the day of the change, unsure years are left out, seen within some years counts for all", () => {
    expect(daysOf({ from: "1877", to: "1930" })).toEqual({ a: "1877-01-01", b: "1930-01-01" });
    expect(daysOf({ from: "1844~", to: "1874" })).toEqual({ a: "1847-01-01", b: "1874-01-01" });
    expect(daysOf({ from: "1898..1902", to: "1898..1902" })).toEqual({ a: "1898-01-01", b: "1903-01-01" });
    // a census day at the end of an unsure beginning is sure; a range with a day or a month is only possible (Meridian issue 91)
    const census = { from: "1940-09-13..1941-01-31", to: "1941-02-01..1944" }, only = { from: "1946..1950-09-05", to: "1946..1950-09-05" };
    expect(daysOf(census)).toEqual({ a: "1941-01-31", b: "1941-02-01" });
    expect(unsureDaysOf(census).map((w) => [w.a, w.b])).toEqual([["1940-09-13", "1941-01-31"], ["1941-02-01", "1945-01-01"]]);
    expect([daysOf(only), daysOf({ from: "1950-09..1952-08", to: "1950-09..1952-08" })]).toEqual([null, null]);
    expect(unsureDaysOf(only)).toEqual([{ a: "1946-01-01", b: "1950-09-06", began: false, ended: false }]);
    // the same answer as Hotar's own rule on every day
    for (const claim of [census, only]) for (const day of ["1940-09-12", "1940-09-13", "1941-01-30", "1941-01-31", "1941-02-01", "1944-12-31", "1945-01-01", "1946-01-01", "1948-01-01", "1950-09-05", "1950-09-06"]) {
      const inside = (d) => !!d && day >= d.a && day < d.b;
      expect([claim.from, day, inside(daysOf(claim)) ? "certain" : unsureDaysOf(claim).some(inside) ? "possible" : null]).toEqual([claim.from, day, holds(claim, day)]);
    }
    expect(daysOf({ to: "1892-11-01" }).b).toBe("1892-11-01");
    expect(daysOf({ from: "1844~", to: "1845" })).toBeNull();
    expect(hotarUrl("siruta:135155", "1892-11-01")).toBe("https://www.costinfl.dev/hotar/#place=siruta:135155&date=1892-11-01");
  });
});

describe("a place's history", () => {
  it("a unit ends the day (or the year) before the next one begins", async () => {
    const rows = await history("siruta:135155");
    expect(rows.filter(([c]) => c === "siruta:135155")).toEqual(expect.arrayContaining([
      ["siruta:135155", "1864", "1873", "siruta:135146"], ["siruta:135155", "1874", "1876", "h:comuna-adancata"], ["siruta:135155", "1931", null, "siruta:135146"]]));
    expect(rows).toEqual(expect.arrayContaining([["siruta:135146", "1882", "1892-10-31", "h:plasa-podgoria-cricov"], ["h:judet-prahova", "1859", "1880", "h:principatele-unite"]]));
  });

  it("a disagreement of the sources is kept as one, with all its units", async () => {
    const rows = await history("siruta:135155");
    expect(rows).toContainEqual(["siruta:135146", "1899", "1902", "h:plasa-campu-prahova or h:plasa-podgoria-cricov"]);
    // a source that names raion Cricov without dates does not disagree: it is only possible, some time in these years
    expect(rows).toContainEqual(["siruta:135146", "1952-09-01", "1968-01-31", "h:raion-mizil"]);
  });

  it("a gap stays a gap: no parent for the years no source speaks of", async () => {
    const mine = (await history("siruta:54984")).filter(([c]) => c === "siruta:54984");
    expect(mine.map(([, a, b, u]) => [a, b, u])).toEqual([
      ["1804-08-11", "1815-09-05", "h:transilvania"], ["1815-09-06", "1849-12-31", "h:varmegye-kolozs"], ["1850-01-01", "1867-05-28", "h:transilvania"], ["1867-05-29", "1876-06-18", "h:regatul-ungariei"],
      ["1876-06-19", "1921-07-25", "h:varmegye-kolozs"], ["1921-07-26", "1940-06-27", "h:regatul-romaniei"], ["2026-01-01", null, "siruta:54975"]]);
  });

  it("the state of a county is taken from the village where no source gives the county's", async () => {
    const rows = await history("siruta:54984");
    expect(rows).toEqual(expect.arrayContaining([["h:varmegye-kolozs", "1815-09-06", "1849-12-31", "h:transilvania"], ["h:varmegye-kolozs", "1876-06-19", "1918-11-15", "h:regatul-ungariei"], ["h:regatul-ungariei", "1867-05-29", "1918-10-30", "h:austro-ungaria"]]));
  });

  it("search in any language; a place is matched by its ids, a town through its municipality, else by name and position", async () => {
    const r = await fakeHotar().load();
    expect(r.search("kolozsvar").map((x) => [x.id, x.where])).toEqual([["siruta:54984", "municipiul Cluj-Napoca, județul Cluj, România"]]);
    expect(r.search("Sălc")[0].id).toBe("siruta:135155");
    expect(r.match({ wikidataId: "Q100188", names: ["Cluj-Napoca"] })).toMatchObject({ sure: true, found: [{ id: "siruta:54984" }] });
    expect(r.match({ hotarId: "siruta:135155" })).toMatchObject({ sure: true, found: [{ name: "Sălciile" }] });
    expect(r.match({ names: ["Cluj-Napoca"], coordinates: { lat: 46.77, lon: 23.59 } })).toMatchObject({ sure: false, found: [{ id: "siruta:54984" }] });
    expect(r.match({ names: ["Cluj-Napoca"], coordinates: { lat: 44, lon: 26 } }).found).toEqual([]);
    expect(r.match({ wikidataId: "Q182624", kind: "county", names: [] })).toMatchObject({ sure: true, found: [{ id: "h:judet-cluj" }] });
  });
});
