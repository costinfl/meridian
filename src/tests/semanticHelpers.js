import { searchKey } from "../evidence/index.js";

// A small deterministic stand-in for the model of search by meaning: words of one concept (in English and
// Romanian) share a dimension; other words fall in hashed dimensions. Unit vectors, like the real one.
const CONCEPTS = [
  ["died", "death", "murit", "decedat", "deces", "raposat"],
  ["cholera", "holera"],
  ["twins", "gemeni"],
  ["soldier", "ostas", "soldat"],
  ["merchant", "negustor"],
  ["fire", "incendiu", "foc"],
  ["teacher", "taught", "profesor", "profesoru", "invatator"],
];
const DIM = 96;
const conceptOf = new Map(CONCEPTS.flatMap((ws, i) => ws.map((w) => [w, i])));
const hash = (w) => { let h = 7; for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0; return CONCEPTS.length + (h % (DIM - CONCEPTS.length)); };

export function fakeEmbedder({ model = "test-model" } = {}) {
  const calls = [];
  return {
    model, calls,
    async embed(texts, kind) {
      calls.push({ kind, n: texts.length, texts });
      return texts.map((t) => {
        const v = new Float32Array(DIM);
        for (const w of searchKey(t).split(" ").filter((x) => x.length > 2)) v[conceptOf.has(w) ? conceptOf.get(w) : hash(w)] += conceptOf.has(w) ? 3 : 1;
        const n = Math.hypot(...v) || 1;
        return v.map((x) => x / n);
      });
    },
    forget: async () => { calls.push({ kind: "forget" }); },
  };
}
export const passageCalls = (e) => e.calls.filter((c) => c.kind === "passage").reduce((s, c) => s + c.n, 0);
