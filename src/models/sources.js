// Removing a source of the project (feature review, round 1): what cites it, and the project without it. Pure.
import { citationsOf } from "./project.js";

const FACT_LISTS = ["events", "periods", "groups"];
const cites = (f, id) => !!f && citationsOf(f).some((c) => c.sourceId === id);

/** How many facts cite the source (a couple's marriage once). */
export function citedBy(project, id) {
  const own = (project?.people ?? []).flatMap((p) => [p.birth, p.death, ...FACT_LISTS.flatMap((k) => p[k] ?? [])]).filter((f) => !f?.familyId);
  return [...own, ...(project?.families ?? []).flatMap((f) => [f.marriage, f.divorce])].filter((f) => cites(f, id)).length;
}

/** The project without the source and the citations of it; a fact that had others takes its next one's source. */
export function removeSource(project, id) {   // somebody whose portrait it is has initials again
  const fix = (f) => {
    if (!cites(f, id)) return f;
    const { citations, weakChecked, ...rest } = f;   // the check was of these citations   // eslint-disable-line no-unused-vars
    const left = citationsOf(f).filter((c) => c.sourceId !== id);
    return { ...rest, sourceId: f.sourceId === id ? left[0]?.sourceId ?? null : f.sourceId, ...(citations ? { citations: left } : {}) };
  };
  const each = (list) => { const next = (list ?? []).map(fix); return next.some((f, i) => f !== list[i]) ? next : list; };
  const people = (project.people ?? []).map((p) => {
    const next = { birth: fix(p.birth), death: fix(p.death), ...Object.fromEntries(FACT_LISTS.map((k) => [k, each(p[k])])) };
    const { portrait, ...rest } = p, q = portrait?.sourceId === id ? rest : p;
    return q !== p || Object.entries(next).some(([k, v]) => v !== p[k]) ? { ...q, ...next } : p;
  });
  const families = project.families?.map((f) => { const marriage = fix(f.marriage), divorce = fix(f.divorce); return marriage !== f.marriage || divorce !== f.divorce ? { ...f, marriage, ...(divorce ? { divorce } : {}) } : f; });
  return { ...project, people, ...(families ? { families } : {}), sources: (project.sources ?? []).filter((s) => s.id !== id) };
}

/** An archive reference in words: "fond 12, inventory 3, file 45", or "". */
export const referenceOf = (callNumber) => ["fond", "inventory", "file"].filter((k) => String(callNumber?.[k] ?? "").trim()).map((k) => `${k} ${String(callNumber[k]).trim()}`).join(", ");

/** What cites the source, to show and open: [{ personId, factId (null: birth, death), kind, label, year, familyId? }], a couple's marriage once. */
export function citingFacts(project, id) {
  const out = [], push = (personId, kind, f, label) => cites(f, id) && out.push({ personId, kind, factId: f.id ?? null, label, year: f.year ?? f.start ?? null });
  for (const p of project?.people ?? []) {
    push(p.id, "birth", p.birth, "Birth"); push(p.id, "death", p.death, "Death");
    for (const [k, kind] of [["events", "event"], ["periods", "period"], ["groups", "group"]]) for (const f of p[k] ?? []) if (!f.familyId) push(p.id, kind, f, f.label || kind);
  }
  for (const f of project?.families ?? []) for (const [which, word] of [["marriage", "Marriage"], ["divorce", "Divorce"]]) if (cites(f[which], id)) out.push({ personId: f.partner1Id ?? f.partner2Id, familyId: f.id, kind: which, factId: null, label: word, year: f[which].year ?? null });
  return out;
}

/** Every reference to one source of the project turned to another: citations, pictures, pins, eras, notes, searches. */
export function repointSource(project, from, to) {
  const walk = (x) => {
    if (Array.isArray(x)) { const next = x.map(walk); return next.some((v, i) => v !== x[i]) ? next : x; }
    if (!x || typeof x !== "object") return x;
    let out = x;
    for (const [k, v] of Object.entries(x)) { const n = k === "sourceId" && v === from ? to : walk(v); if (n !== v) { if (out === x) out = { ...x }; out[k] = n; } }
    return out;
  };
  const { sources, ...rest } = project;
  return { ...walk(rest), sources };
}
