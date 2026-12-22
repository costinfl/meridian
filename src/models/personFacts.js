// The facts of one person in date order, for their page (feature review, round 2, 2026-12-22). Pure.
import { citationsOf } from "./project.js";
import { coupleEvent } from "./coupleFacts.js";
import { COUPLE_FACTS } from "./families.js";
import { formatFactDate, formatRange } from "./factDate.js";

const LAST = 10 ** 9;
/** Something is known of a birth or death: a year, a place, a note or a source. */
export const isKnown = (f) => !!f && (Number.isInteger(f.year) || !!f.place || !!f.note || citationsOf(f).length > 0 || (f.assertionIds ?? []).length > 0);
// a death known only by its year comes after what else happened that year
const day = (y, m, d, end) => (Number.isInteger(y) ? y * 10000 + (m ?? (end ? 13 : 0)) * 100 + (d ?? (end ? 32 : 0)) : LAST);

/**
 * @returns {{ key, kind, item, label, when, undated }[]}  kind and item as the timeline's editor takes them; a
 *   couple's marriage or divorce once for each couple, also without a year (which the timeline does not show)
 */
export function factsInOrder(project, personId) {
  const p = (project?.people ?? []).find((x) => x.id === personId);
  if (!p) return [];
  const out = [];
  const add = (kind, item, label, at, when) => out.push({ key: item.id ?? kind, kind, item, label, at, when: when || "", undated: at === LAST });
  const event = (kind, item, label) => add(kind, item, label, day(item.year, item.month, item.day, kind === "death"), formatFactDate(item));
  if (isKnown(p.birth)) event("birth", p.birth, "Birth");
  for (const e of p.events ?? []) event("event", e, e.label || e.type || "Event");
  const shown = new Set((p.events ?? []).map((e) => e.id));
  for (const f of project.families ?? []) {
    if (f.partner1Id !== personId && f.partner2Id !== personId) continue;
    for (const which of COUPLE_FACTS) { const e = coupleEvent(project, f.id, which, personId); if (e && !shown.has(e.id)) event("event", e, e.label); }
  }
  for (const [kind, list, word] of [["period", p.periods, "Role"], ["group", p.groups, "Group"]]) {
    for (const x of list ?? []) add(kind, x, x.label || word, day(x.start, x.startMonth, x.startDay), formatRange(x));
  }
  if (isKnown(p.death)) event("death", p.death, "Death");
  return out.sort((a, b) => a.at - b.at).map(({ at, ...f }) => f);   // eslint-disable-line no-unused-vars
}

/** The sources of a person, each once: cited by their facts (how many), linked to them, pinned, or their portrait. */
export function sourcesOfPerson(project, personId) {
  const p = (project?.people ?? []).find((x) => x.id === personId), facts = factsInOrder(project, personId);
  return (project?.sources ?? []).map((source) => {
    const cited = facts.filter((f) => citationsOf(f.item).some((c) => c.sourceId === source.id)).map((f) => f.label);
    const uses = [p?.portrait?.sourceId === source.id && "portrait", (p?.media ?? []).some((m) => m.sourceId === source.id) && "pinned on the timeline", (source.linkedPersonIds ?? []).includes(personId) && "linked"].filter(Boolean);
    return { source, cited, uses };
  }).filter((s) => s.cited.length || s.uses.length).sort((a, b) => b.cited.length - a.cited.length || String(a.source.title).localeCompare(String(b.source.title)));
}
