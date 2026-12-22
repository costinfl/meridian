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
