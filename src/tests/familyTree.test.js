import { describe, it, expect } from "vitest";
import { treeFamily, pathToFocus } from "../tree/family.js";
import { growTree, GAP, sub, len } from "../tree/grow.js";
import { SAMPLE_PEOPLE } from "../sampleData.js";

// the 3D family tree: who is on it, and how it grows (feature review, round 2)
const P = (id, father = null, mother = null, spouses = [], more = {}) => ({ id, name: id, sex: "U", birth: {}, death: {}, fatherId: father, motherId: mother, spouseIds: spouses, ...more });
const kinds = (f) => Object.fromEntries([...f.nodes.values()].map((n) => [n.id, `${n.kind}${n.gen}${n.adoptive ? "a" : ""}<${n.from ?? ""}`]));
/** A made-up family: `up` generations of ancestors, and `kids` children each for `down` generations. */
export function bigFamily(up, down, kids) {
  const people = [P("me", null, null, ["wife"]), P("wife", null, null, ["me"])];
  let level = [people[0]];
  for (let g = 1; g <= up; g++) level = level.flatMap((c) => { const f = P(`${c.id}f`), m = P(`${c.id}m`); c.fatherId = f.id; c.motherId = m.id; f.spouseIds = [m.id]; m.spouseIds = [f.id]; people.push(f, m); return [f, m]; });
  level = ["me"];
  for (let g = 1; g <= down; g++) level = level.flatMap((p) => Array.from({ length: kids }, (_, i) => { const c = P(`${p}.${i}`, p); people.push(c); return c.id; }));
  return people;
}

describe("who is on the tree", () => {
  it("ancestors, descendants, spouses and siblings of the focus; not cousins", () => {
    const people = [P("me", "dad", "mum", ["wife"]), P("wife", null, null, ["me"]), P("dad", "gran", null, ["mum"]), P("mum", null, null, ["dad"]), P("gran"), P("sis", "dad", "mum"), P("half", "dad"),
      P("uncle", "gran"), P("cousin", "uncle"), P("kid", "me", "wife", ["inlaw"]), P("inlaw", null, null, ["kid"]), P("grandkid", "kid", "inlaw"), P("else")];
    const f = treeFamily(people, "me");
    expect(kinds(f)).toEqual({ me: "focus0<", wife: "spouse0<me", dad: "root-1<me", mum: "root-1<me", gran: "root-2<dad", sis: "stem0<dad", half: "stem0<dad", kid: "branch1<me", inlaw: "spouse1<kid", grandkid: "branch2<kid" });
    expect(f.extra).toEqual([{ from: "dad", to: "mum", adoptive: false, kind: "couple" }]);
    expect(pathToFocus(f, "grandkid")).toEqual(["grandkid", "kid", "me"]);
    expect(f.nodes.get("gran").line).toBe(f.nodes.get("dad").line);
    expect(f.nodes.get("mum").line).not.toBe(f.nodes.get("dad").line);
  });
  it("both families of an adopted child", () => {
    const f = treeFamily([P("me", "bio", "mum", [], { adoptiveParents: { fatherId: "ado", motherId: "mum", adoptedBy: "father" } }), P("bio"), P("mum"), P("ado")], "me");
    expect(kinds(f)).toMatchObject({ bio: "root-1<me", mum: "root-1<me", ado: "root-1a<me" });
  });
  it("cousins who married: one place each, both lines drawn", () => {
    const f = treeFamily([P("me", "dad", "mum"), P("dad", "g1", null, ["mum"]), P("mum", "g2", null, ["dad"]), P("g1", "root"), P("g2", "root"), P("root")], "me");
    expect(f.nodes.size).toBe(6);
    expect(f.extra.filter((x) => x.kind === "root")).toEqual([{ from: "root", to: "g2", adoptive: false, kind: "root" }]);
  });
  it("a loop in the data ends; one person alone; nobody", () => {
    expect(treeFamily([P("a", "b"), P("b", "a")], "a").nodes.size).toBe(2);
    expect(treeFamily([P("a", "a")], "a").nodes.size).toBe(1);
    expect(treeFamily([P("a")], "a").nodes.size).toBe(1);
    expect(treeFamily([P("a")], "x").nodes.size).toBe(0);
    expect(growTree(treeFamily([], "x")).spots).toEqual([]);
  });
  it("over the limit the nearest stay, the ends say how many more, and one opened grows", () => {
    const people = bigFamily(3, 5, 4), f = treeFamily(people, "me");
    expect(f.nodes.size).toBe(300);
    expect(Math.max(...[...f.nodes.values()].map((n) => Math.abs(n.gen)))).toBeLessThanOrEqual(4);
    const [id, n] = [...f.more].find(([, k]) => k > 1);
    const g = treeFamily(people, "me", { open: new Set([id]) });
    expect(people.filter((p) => p.fatherId === id && g.nodes.has(p.id))).toHaveLength(4);
    expect(g.more.has(id)).toBe(false);
    expect(n).toBeGreaterThan(1);
  });
});

describe("how it grows", () => {
  const trees = { sample: treeFamily(SAMPLE_PEOPLE, "i1"), alone: treeFamily([P("a")], "a"), "300": treeFamily(bigFamily(5, 5, 4), "me"), deep: treeFamily(bigFamily(7, 1, 2), "me"),
    siblings: treeFamily([P("me", "d", "m"), P("d"), P("m"), ...Array.from({ length: 14 }, (_, i) => P(`s${i}`, "d", "m"))], "me"), children: treeFamily([P("me"), ...Array.from({ length: 16 }, (_, i) => P(`c${i}`, "me"))], "me") };
  it.each(Object.keys(trees))("%s: ancestors under the ground, descendants above, nobody on top of another", (k) => {
    const f = trees[k], t = growTree(f);
    expect(t.spots).toHaveLength(f.nodes.size);
    for (const s of t.spots) { expect(s.pos.every(Number.isFinite)).toBe(true); expect(Math.sign(s.pos[1])).toBe(s.gen < 0 ? -1 : 1); }
    let least = Infinity;
    for (let i = 0; i < t.spots.length; i++) for (let j = i + 1; j < t.spots.length; j++) least = Math.min(least, len(sub(t.spots[i].pos, t.spots[j].pos)));
    expect(least).toBeGreaterThan(GAP * 0.97);
  });
  it.each(Object.keys(trees))("%s: the wood joins without gaps and thins outwards", (k) => {
    const f = trees[k], t = growTree(f), at = new Map(t.spots.map((s) => [s.id, s])), limb = new Map(t.limbs.map((l) => [l.id, l]));
    for (const l of t.limbs) {
      if (l.kind === "vine") continue;
      const n = f.nodes.get(l.id), first = l.pts[0], last = l.pts[l.pts.length - 1];
      if (l.kind !== "trunk") expect(len(sub(last, at.get(l.id).pos))).toBeLessThan(1e-6);
      if (n.from && n.from !== f.focusId) expect(len(sub(first, at.get(n.from).pos))).toBeLessThan(0.2);
      if (n.from === f.focusId) expect(Math.min(...limb.get(f.focusId).pts.map((p) => len(sub(p, first))))).toBeLessThan(Math.max(0.5, t.trunk.r));   // inside the trunk
      expect(l.r[l.kind === "trunk" ? 3 : 0]).toBeGreaterThanOrEqual(l.r[l.r.length - 1]);
      if (["root", "branch"].includes(l.kind) && ["root", "branch"].includes(f.nodes.get(n.from).kind)) expect(l.r[l.r.length - 1]).toBeLessThanOrEqual(limb.get(n.from).r.at(-1) + 1e-9);
    }
  });
  it("the same family grows the same tree; quickly enough", () => {
    expect(growTree(trees.sample)).toEqual(growTree(treeFamily(SAMPLE_PEOPLE, "i1")));
    const t0 = performance.now(); growTree(trees["300"]); expect(performance.now() - t0).toBeLessThan(1500);
  });
});
