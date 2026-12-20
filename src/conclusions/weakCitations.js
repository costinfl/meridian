import { citationsOf, displayName } from "../models/project.js";
import { formatFactDate } from "../models/factDate.js";

// Facts that rest on weak citations (PR #56 review, b, 2026-12-19): every citation of the fact has a quality, and
// none is better than questionable (GEDCOM QUAY 0 unreliable, 1 questionable). An invitation or a message can show
// a marriage, with less confidence than a register; such a fact is listed in To review so a better source can be
// looked for. A fact with a citation whose quality is not given is not listed (nothing is guessed), and nothing is
// changed: the list only points to the facts.

export const WEAK_QUALITY = 1;

const KIND_LABEL = { birth: "Birth", death: "Death" };

/** Every citation of the fact has a quality, and none is better than questionable. */
export function isWeakFact(fact) {
  const list = citationsOf(fact);
  return list.length > 0 && list.every((c) => Number.isInteger(c.quality) && c.quality <= WEAK_QUALITY);
}

/**
 * @param {object} project
 * @returns {{ personId: string, person: string, kind: string, itemId: string|null, label: string, when: string,
 *   verified: boolean, citations: object[] }[]}  in the order of the people and their facts
 */
export function weakCitationFacts(project) {
  const out = [];
  const consider = (p, kind, fact, label, when) => {
    if (!isWeakFact(fact)) return;
    const list = citationsOf(fact);
    out.push({ personId: p.id, person: displayName(p), kind, itemId: fact.id ?? null, label, when, verified: !!fact.verified, citations: list });
  };
  for (const p of project?.people ?? []) {
    for (const kind of ["birth", "death"]) if (p[kind]) consider(p, kind, p[kind], KIND_LABEL[kind], p[kind].year ? formatFactDate(p[kind]) : "");
    for (const e of p.events ?? []) consider(p, "event", e, e.label || "Event", e.year ? formatFactDate(e) : "");
    for (const r of p.periods ?? []) consider(p, "period", r, r.label || "Role", r.start != null ? `${r.start}–${r.end ?? ""}` : "");
    for (const g of p.groups ?? []) consider(p, "group", g, g.label || "Group", g.start != null ? `${g.start}–${g.end ?? ""}` : "");
  }
  return out;
}
