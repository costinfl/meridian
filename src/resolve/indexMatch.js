// Archives index entries against tree people (Archives indexes, part B): an index row (name, place, event, date) is
// compared with a tree person by the same comparators and scorer as Matches, as a light profile of a person named in
// one record. Pure: the caller fetches the rows (src/archives) and saves what you pick (src/conclusions, a user
// action). Nothing here saves, links or decides anything (I6).
import { splitName, personProfiles, YEAR_DAYS } from "./profiles.js";
import { comparePair } from "./compare.js";
import { variantKeys } from "./blocking.js";
import { scorePair, DEFAULT_WEIGHTS, DEFAULT_THRESHOLD, MAX_CANDIDATES_PER_PERSONA } from "./score.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";
import { dmCodesOfName } from "../evidence/domain/normalize.js";

/** The most tree people one search covers (each is one name search on the index). */
export const MAX_PEOPLE = 50;

const years = (n) => Math.round(n * YEAR_DAYS);
const dmOf = (tokens) => [...new Set(tokens.flatMap((t) => dmCodesOfName(t)))];

/** The day range of an index row's sort date ("1866-03-04", "1866-03", "1866"), or null. */
export function entryDays(entry) {
  const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/.exec(entry?.sortDate ?? "");
  if (!m) return null;
  const y = Number(m[1]), mo = m[2] ? Number(m[2]) : null, d = m[3] ? Number(m[3]) : null;
  if (mo && d) { const j = toJdn(y, mo, d); return [j, j]; }
  if (mo) return [toJdn(y, mo, 1), toJdn(y, mo, 28) + 3];
  return [toJdn(y, 1, 1), toJdn(y, 12, 31)];
}

/**
 * An index row as a profile of a person named in a record: a birth row dates the birth (registered within weeks), a
 * death row the death (within days); a marriage row says they were alive and of age. No sex, no relatives (the
 * indexes name one person per row).
 */
export function entryProfile(entry, id = "idx") {
  const n = splitName(entry.name);
  const days = entryDays(entry);
  let birth = null, death = null, alive = null, role = "subject";
  if (days) {
    const [e0, e1] = days;
    if (entry.kind === "b") { role = "child"; birth = [e0 - 60, e1]; }
    else if (entry.kind === "d") { role = "deceased"; death = [e0 - 3, e1]; }
    else { alive = [e0, e1]; birth = [e0 - years(90), e1 - years(14)]; }
  }
  return {
    id, recordId: id, kind: entry.kind, role, name: entry.name, nameAsWritten: entry.name, occupations: [],
    given: n.given, surnames: n.surnames, tokens: n.tokens, dm: dmOf(n.tokens), surnameDm: dmOf(n.surnames),
    sex: null, birth, death, alive, placeId: null, placeIds: [], places: [entry.place].filter(Boolean),
    relatives: [], others: [], usesProposed: true,
  };
}

/**
 * The name to search the index for: without what is in brackets (a maiden name "(b. Văleanu)", a note) and without
 * initials ("Dumitru D. Hariton" → "Dumitru Hariton"): the indexes print the name as written in the register.
 */
export function searchName(name) {
  return String(name ?? "").replace(/\([^)]*\)/g, " ").split(/\s+/).filter((w) => w.replace(/[^\p{L}]/gu, "").length > 1).join(" ");
}

/** The years to search for a person: around birth and death (±5), the life guessed as 80 years when one is missing. */
export function searchYears(person) {
  const b = person?.birth?.year ?? null, d = person?.death?.year ?? null;
  const from = b ?? (d != null ? d - 80 : null), to = d ?? (b != null ? b + 80 : null);
  return from == null ? null : { yearFrom: from - 5, yearTo: to + 5 };
}

/**
 * The tree people the index can be searched for: a name of at least two words and a birth or death year; those with
 * nothing yet from the index first, then by name. At most MAX_PEOPLE.
 */
export function peopleToSearch(people, { displayName = (p) => p.name ?? "", limit = MAX_PEOPLE, linkedIds = new Set() } = {}) {
  return people
    .filter((p) => searchYears(p) && splitName(searchName(displayName(p))).tokens.length >= 2)
    .sort((a, b) => (linkedIds.has(a.id) - linkedIds.has(b.id)) || displayName(a).localeCompare(displayName(b)))
    .slice(0, limit);
}

/**
 * Score index rows found for tree people.
 * @param {object} input
 *   found: [{ personId, entries }], people, families, links, personaProfiles (Map, for the persons' known names),
 *   displayName, placeLinks, nameVariants, skip: Set of "personId|entryKey" (saved or "Not this one"), keyOf(entry)
 * @returns {[{ personId, entry, score, signals }]} best first, at most 3 per person, at or above the threshold
 */
export function indexMatches({ found = [], people = [], families = [], links = [], personaProfiles = new Map(), displayName, placeLinks = {}, nameVariants = [],
  skip = new Set(), keyOf = (e) => JSON.stringify(e), weights = DEFAULT_WEIGHTS, threshold = DEFAULT_THRESHOLD }) {
  const persons = personProfiles({ people, families, links, personaProfiles, displayName, placeLinks });
  const ctx = { persons, personas: new Map(), acceptedPersonOf: new Map(), variants: variantKeys(nameVariants) };
  const out = [];
  for (const { personId, entries } of found) {
    const q = persons.get(personId);
    if (!q) continue;
    const hits = [];
    for (const entry of entries ?? []) {
      if (skip.has(`${personId}|${keyOf(entry)}`)) continue;
      const c = comparePair(entryProfile(entry), q, ctx);
      if (c.veto) continue;
      // a death before the person's birth year
      if (entry.kind === "d" && q.birthFrom === "stated" && q.birth && entryDays(entry)?.[1] < q.birth[0] - YEAR_DAYS) continue;
      const score = scorePair(c, weights);
      if (score >= threshold) hits.push({ personId, entry, score, signals: c.signals });
    }
    hits.sort((a, b) => b.score - a.score || String(a.entry.sortDate).localeCompare(String(b.entry.sortDate)));
    out.push(...hits.slice(0, MAX_CANDIDATES_PER_PERSONA));
  }
  return out.sort((a, b) => b.score - a.score);
}
