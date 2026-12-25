import { describe, it, expect } from "vitest";
import { buildForest, lineTo, couldGrow } from "../tree/forest.js";
import { forestFamily } from "../tree/family.js";
import { growTree } from "../tree/grow.js";
import { placeTrees, ROOM, GAP } from "../tree/clearing.js";
import { plantForest } from "../tree/plant.js";
import { surnameOf, givenOf } from "../tree/names.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";
import { P, country } from "./forestHelpers.js";

// the forest of the extended family (2026-12-24): which trees, who is on them, whose is whose, and where they stand
const ids = (f) => [...f.trees.keys()].sort();
const on = (f, t) => [...f.trees.get(t).members].sort();
// me: father Hariton (from gran), mother Văleanu (from vgran and vgma, with an uncle and a cousin)
const M = { sex: "M" }, F = { sex: "F" };
const family = () => [P("me", "dad", "mum", ["wife"], { ...M, name: "Ion Hariton" }), P("wife", null, null, ["me"], { ...F, name: "Elena Hariton (b. Dobre)" }), P("kid", "me", "wife"),
  P("dad", "gran", null, ["mum"], { ...M, name: "Dumitru Hariton" }), P("gran", null, null, [], { ...M, name: "Stoian Hariton", birth: { year: 1790 } }),
  P("mum", "vgran", "vgma", ["dad"], { ...F, name: "Maria Hariton (b. Văleanu)" }), P("vgran", null, null, ["vgma"], { ...M, name: "Radu Văleanu" }), P("vgma", null, null, ["vgran"], { ...F, name: "Ana Văleanu" }),
  P("uncle", "vgran", "vgma", [], M), P("cousin", "uncle"), P("stranger")];

describe("which trees, and who is on them", () => {
  it("one for each side, from the oldest known ancestor; children fully on both; partners without parents on their partner's", () => {
    const f = buildForest(family(), "me");
    expect(ids(f)).toEqual(["gran", "vgran"]);
    expect(on(f, "gran")).toEqual(["dad", "gran", "kid", "me", "mum", "wife"]);
    expect(on(f, "vgran")).toEqual(["cousin", "dad", "kid", "me", "mum", "uncle", "vgma", "vgran", "wife"]);
    expect([f.homeId, f.own.get("mum"), f.own.get("vgma"), f.own.get("wife"), f.own.get("kid")]).toEqual(["gran", "vgran", "vgran", "gran", "gran"]);
    expect([f.trees.get("gran").name, f.trees.get("vgran").name, f.trees.get("vgran").title]).toEqual(["Hariton", "Văleanu", "the Văleanu tree"]);
    expect(f.people.has("stranger")).toBe(false);
    expect(f.trees.get("gran").joined.get("vgran")).toBe(5);
  });
  it("the mark is on who married in or was adopted, not on every child; the jump has a way back", () => {
    const f = buildForest(family(), "me");
    expect([..."gran dad mum me wife kid".split(" ")].map((x) => f.jumpFrom("gran", x))).toEqual([null, null, "vgran", null, null, null]);
    expect(["mum", "dad", "me", "cousin"].map((x) => f.jumpFrom("vgran", x))).toEqual([null, "gran", null, null]);
    expect([f.treesOf("me"), f.treesOf("mum"), f.treesOf("wife")]).toEqual([["gran", "vgran"], ["vgran", "gran"], ["gran", "vgran"]]);
  });
  it("a second marriage: her other children grow on their own father's tree", () => {
    const f = buildForest([P("a", null, null, ["w"], M), P("w", null, null, ["a", "b"], F), P("b", null, null, ["w"], M), P("x", "a", "w"), P("y", "b", "w")], "x");
    expect(ids(f)).toEqual(["a", "b"]);
    expect([on(f, "a"), on(f, "b"), f.treesOf("w")]).toEqual([["a", "w", "x"], ["b", "w", "y"], ["a", "b"]]);
  });
  it("a father without parents has a tree of his name, a son-in-law too; without children he stands on his wife's", () => {
    const f = buildForest([...family().map((p) => (p.id === "dad" ? { ...p, fatherId: null } : p)), P("sis", "vgran", "vgma", ["law"], F), P("law", null, null, ["sis"], M), P("niece", "law", "sis"), P("aunt", "vgran", "vgma", ["none"], F), P("none", null, null, ["aunt"], M)], "me");
    expect([ids(f), f.homeId, f.own.get("law"), f.own.get("niece"), f.own.get("none")]).toEqual([["dad", "law", "vgran"], "dad", "law", "law", "vgran"]);
    expect([f.jumpFrom("vgran", "law"), f.jumpFrom("law", "sis"), on(f, "law")]).toEqual(["law", "vgran", ["law", "niece", "sis"]]);
    const u = buildForest([P("w", "wf", null, ["h"], F), P("wf", null, null, [], M), P("h", null, null, ["w"]), P("k", "h", "w")], "k");   // sex not entered
    expect(ids(u)).toEqual(["h", "wf"]);
  });
  it("families with no known link have their trees, apart; somebody alone has none", () => {
    const f = buildForest([...family(), P("x", null, null, ["xw"], { ...M, name: "Ion Hariton", birth: { year: 1700 } }), P("xw", null, null, ["x"], F), P("y", null, null, [], M), P("y1", "y"), P("y2", "y1")], "me");
    expect([...f.trees.values()].map((t) => [t.id, t.group]).sort()).toEqual([["gran", 0], ["vgran", 0], ["x", 2], ["y", 1]]);
    expect([f.linked.has("x"), f.people.has("x"), f.people.has("stranger"), f.trees.get("x").joined.size]).toEqual([false, true, false, 0]);
    expect([f.trees.get("x").name, f.trees.get("gran").name]).toEqual(["Hariton, from Ion (1700)", "Hariton, from Stoian (1790)"]);
  });
  it("partners who only share a child, and an unknown father", () => {
    const f = buildForest([P("m", "gm", null, [], F), P("gm"), P("c", "d", "m"), P("d", null, null, [], M), P("alone", null, "m")], "alone");
    expect(ids(f)).toEqual(["d", "gm"]);
    expect(on(f, "gm")).toContain("d");
    expect(f.own.get("alone")).toBe("gm");
    expect(forestFamily(f, "gm").nodes.get("d")).toMatchObject({ kind: "spouse", from: "m" });
  });
  it("an adopted child is on both families' trees, and the leaf leads from each to the other", () => {
    const f = buildForest([P("c", "bio", null, [], { adoptiveParents: { fatherId: "ado", adoptedBy: "father" } }), P("bio"), P("ado", "adoG"), P("adoG")], "c");
    expect(ids(f)).toEqual(["adoG", "bio"]);
    expect([f.own.get("c"), f.jumpFrom("bio", "c"), f.jumpFrom("adoG", "c")]).toEqual(["bio", "adoG", "bio"]);
    expect(forestFamily(f, "adoG").nodes.get("c").adoptive).toBe(true);
  });
  it("cousins who married: one place each on the tree they share, with their children from other marriages", () => {
    const f = buildForest([P("g", null, null, [], M), P("a", "g", null, [], M), P("b", "g", null, [], M), P("a1", "a", null, ["n"], M), P("n", "b1", null, ["a1", "z"], F), P("b1", "b", null, [], M), P("z", null, null, ["n"], M), P("k", "a1", "n"), P("o", "z", "n")], "k");
    expect(ids(f)).toEqual(["g", "z"]);
    const t = forestFamily(f, "g");
    expect(t.nodes.get("n")).toMatchObject({ kind: "branch", from: "b1" });
    expect(t.nodes.has("o")).toBe(true);
    expect(t.extra).toContainEqual({ from: "n", to: "a1", adoptive: false, kind: "couple" });
  });
  it("a loop ends; an earlier partner of somebody who married in is not lost; nobody", () => {
    expect([...buildForest([P("a", "b"), P("b", "a"), P("c", "a")], "c").trees.values()].some((t) => t.members.has("c"))).toBe(true);
    const f = buildForest([P("first", null, null, ["w"], M), P("w", null, null, ["first", "h"], F), P("h", "hg", null, ["w"], M), P("hg", null, null, [], M), P("k", "h", "w")], "k");
    expect(f.trees.get("first").members.has("w")).toBe(true);
    expect(f.jumpFrom("first", "w")).toBe("hg");
    expect(buildForest([], "x")).toBeNull();
    expect(ids(buildForest([P("a")], "a"))).toEqual(["a"]);
  });
  it("two families of one name say who they come from; no surname", () => {
    const f = buildForest([P("a", null, null, ["w"], { ...M, name: "Ion Popa", birth: { year: 1812 } }), P("w", "wf", null, ["a"], F), P("wf", null, null, [], { ...M, name: "Radu Popa" }), P("k", "a", "w", ["s"]), P("s", "sf", null, ["k"]), P("sf", null, null, [], { name: "Vasile" })], "k");
    expect(["a", "wf", "sf"].map((x) => f.trees.get(x).name)).toEqual(["Popa, from Ion (1812)", "Popa, from Radu", "Family of Vasile"]);
    expect([surnameOf("Ana Ionescu (b. Hariton)"), surnameOf("Ion"), surnameOf("Dumitru D. Hariton"), givenOf("Ana Ionescu (b. Hariton)")]).toEqual(["Hariton", null, "Hariton", "Ana"]);
  });
  it("the sample family is one tree, and who could start another", () => {
    const f = buildForest(SAMPLE_PEOPLE, "i1");
    expect([f.trees.size, f.trees.get("i8").name]).toEqual([1, "Hariton"]);
    expect(couldGrow(f, "i1").map((x) => x.surname)).toEqual(["Băltăceanu", "Văleanu"]);
  });
  it.each([200, 900])("a country of %i: everybody somewhere, their own tree holds them, every way over leads back", (n) => {
    const people = country(n), f = buildForest(people, people[n - 5].id);
    for (const id of f.people) {
      const all = f.treesOf(id);
      expect(all.length).toBeGreaterThan(0); expect(all[0]).toBe(f.own.get(id));
      for (const t of all) { const j = f.jumpFrom(t, id); if (j) { expect(f.trees.get(j).members.has(id)).toBe(true); expect(f.treesOf(id)).toContain(t); } }
    }
  });
  it("over the limit, the line to somebody asked for is drawn", () => {
    const people = country(900), f = buildForest(people, people[880].id), t = [...f.trees.values()].sort((a, b) => b.members.size - a.members.size)[0].id, plain = forestFamily(f, t, { limit: 40 });
    const far = [...f.trees.get(t).members].find((id) => !plain.nodes.has(id));
    const g = forestFamily(f, t, { limit: 40, must: lineTo(f, t, far) });
    expect(g.nodes.has(far)).toBe(true);
    for (let x = g.nodes.get(far); x.from; x = g.nodes.get(x.from)) expect(g.nodes.has(x.from)).toBe(true);
  });
});

describe("where they stand", () => {
  it("yours in the middle, crowns apart also when everybody is drawn, the same every time", async () => {
    const people = country(300), f = buildForest(people, people[280].id), a = await plantForest(f, { leaves: 2000 }), b = await plantForest(f, { leaves: 2000 });
    expect([...a.places]).toEqual([...b.places]);
    expect(a.places.get(f.homeId)).toEqual([0, 0, 0]);
    const full = a.trees.map((t) => ({ pos: t.pos, side: growTree(forestFamily(f, t.id)).size.side }));
    for (let i = 0; i < full.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(full[i].pos[0] - full[j].pos[0], full[i].pos[2] - full[j].pos[2])).toBeGreaterThan(full[i].side + full[j].side);
    expect(await plantForest(f, { stopped: () => true })).toBeNull();
  });
  it("three hundred trees find room, those joined nearer than the rest", () => {
    const trees = Array.from({ length: 300 }, (_, i) => ({ id: `t${i}`, side: 4 + (i % 7), joined: new Map(i ? [[`t${Math.floor(i / 3)}`, 3]] : []) }));
    for (const t of trees) for (const o of t.joined.keys()) trees.find((x) => x.id === o).joined.set(t.id, 3);
    const { places, reach } = placeTrees(trees, "t0"), d = (a, b) => Math.hypot(places.get(a)[0] - places.get(b)[0], places.get(a)[2] - places.get(b)[2]);
    for (const a of trees) for (const b of trees) if (a.id < b.id) expect(d(a.id, b.id)).toBeGreaterThanOrEqual(a.side + b.side + ROOM - 1e-6);
    const joined = trees.slice(1).map((t, i) => d(t.id, `t${Math.floor((i + 1) / 3)}`)), mean = joined.reduce((s, x) => s + x, 0) / joined.length;
    expect(mean).toBeLessThan(reach * 0.6);
  });
  it("families with no known link stand beyond a gap, each set together", () => {
    const T = (id, group, ...j) => ({ id, side: 5, group, joined: new Map(j.map((x) => [x, 2])) });
    const trees = [T("a", 0, "b"), T("b", 0, "a"), T("c", 1, "d"), T("d", 1, "c"), ...Array.from({ length: 40 }, (_, i) => T(`s${i}`, i + 2))], { places } = placeTrees(trees, "a");
    const d = (x, y = null) => { const p = places.get(x), q = y ? places.get(y) : [0, 0, 0]; return Math.hypot(p[0] - q[0], p[2] - q[2]); };
    const core = d("b") + 5;
    for (const t of trees.slice(2)) expect(d(t.id) - 5).toBeGreaterThanOrEqual(core + GAP - 1e-6);
    for (const x of trees) for (const y of trees) if (x.id < y.id) expect(d(x.id, y.id)).toBeGreaterThanOrEqual(10 + (x.group === y.group ? ROOM : GAP) - 1e-6);
    expect(d("c", "d")).toBeLessThan(10 + 4 * ROOM);
  });
});
