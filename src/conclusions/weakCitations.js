import { citationsOf, displayName } from "../models/project.js";
import { formatFactDate } from "../models/factDate.js";

// Facts that rest on weak citations (PR #56 review, b, 2026-12-19): every citation of the fact has a quality, and
// none is better than questionable (GEDCOM QUAY 0 unreliable, 1 questionable). An invitation or a message can show
// a marriage, with less confidence than a register; such a fact is listed in To review so a better source can be
// looked for. A fact with a citation whose quality is not given is not listed (nothing is guessed), and nothing is
// changed: the list only points to the facts.

export const WEAK_QUALITY = 1;

const KIND_LABEL = { birth: "Birth", death: "Death" };

/** The ring of a fact on the timeline (PR #56 review, 2026-12-20): "weak" on weak citations only, "none" without
 *  any citation or source yet, else null. */
export function ringOf(fact) {
  if (!fact) return null;
  if (isWeakFact(fact)) return "weak";
  return citationsOf(fact).length ? null : "none";
}

/** What the ring means, for the marker's hover. */
export function ringLine(fact) {
  const r = ringOf(fact);
  if (r === "weak") return fact.weakChecked ? "On weak citations only; checked: no better source found" : "On weak citations only (questionable or unreliable)";
  return r === "none" ? "No source yet" : "";
}

/** Every citation of the fact has a quality, and none is better than questionable. */
export function isWeakFact(fact) {
  const list = citationsOf(fact);
  return list.length > 0 && list.every((c) => Number.isInteger(c.quality) && c.quality <= WEAK_QUALITY);
}

/**
 * @param {object} project
 * @param {{ checked?: boolean }} [opts]  checked: true lists the ones marked "checked, no better source exists" instead
 * @returns {{ personId: string, person: string, kind: string, itemId: string|null, label: string, when: string,
 *   verified: boolean, citations: object[] }[]}  in the order of the people and their facts
 */
export function weakCitationFacts(project, { checked = false } = {}) {
  const out = [];
  const consider = (p, kind, fact, label, when) => {
    if (!isWeakFact(fact) || !!fact.weakChecked !== checked) return;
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

/**
 * Mark a weak fact "checked, no better source exists" (or take the mark away): it leaves To review and its count; the
 * ring stays, saying so. Pure: returns the new project. `ref`: { personId, kind, itemId }.
 */
export function setWeakChecked(project, { personId, kind, itemId }, checked) {
  const mark = (f) => (checked ? { ...f, weakChecked: true } : (({ weakChecked, ...rest }) => rest)(f));   // eslint-disable-line no-unused-vars
  const ARR = { event: "events", period: "periods", group: "groups" };
  return {
    ...project,
    people: (project.people ?? []).map((p) => {
      if (p.id !== personId) return p;
      if (kind === "birth" || kind === "death") return { ...p, [kind]: mark(p[kind] ?? {}) };
      return { ...p, [ARR[kind]]: (p[ARR[kind]] ?? []).map((x) => (x.id === itemId ? mark(x) : x)) };
    }),
  };
}

/** The weak facts checked with no better source that are not verified: GEDCOM export writes them all the same. */
export function checkedWeakUnverified(people) {
  return (people ?? []).flatMap((p) => [p.birth, p.death, ...(p.events ?? []), ...(p.periods ?? []), ...(p.groups ?? [])])
    .filter((f) => f && !f.verified && f.weakChecked && isWeakFact(f)).length;
}
