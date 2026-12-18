// Archives index entries against tree people (Archives indexes, part B): an index row (name, place, event, date) is
// compared with a tree person by the same comparators and scorer as Matches, as a light profile of a person named in
// one record. Pure: the caller fetches the rows (src/archives) and saves what you pick (src/conclusions, a user
// action). Nothing here saves, links or decides anything (I6).
import { splitName, personProfiles, YEAR_DAYS } from "./profiles.js";
import { comparePair } from "./compare.js";
import { variantKeys } from "./blocking.js";
import { scorePair, DEFAULT_WEIGHTS, DEFAULT_THRESHOLD, MAX_CANDIDATES_PER_PERSONA } from "./score.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";
import { dmCodesOfName, nameTokens } from "../evidence/domain/normalize.js";
import { withoutTitles, givenNameBook } from "./givenNames.js";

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
 * death row the death (within days); a marriage row says they were alive and of age. The sex from the given names
 * when they are known (src/resolve/givenNames.js); no relatives (the indexes name one person per row).
 */
export function entryProfile(entry, id = "idx", book = givenNameBook()) {
  const isGivenName = book.isGivenName;
  // titles are not names ("Locotenent Anastase Ionescu"); a name printed surname first ("Hariton Gheorghe") is read
  // given names first when its last word is a known given name and its first is not (polish, 2026-12-18)
  let words = withoutTitles(nameTokens(String(entry.name ?? "").replace(/\([^)]*\)/g, " ")));
  if (words.length > 1 && isGivenName(words[words.length - 1]) && !isGivenName(words[0])) {
    const k = words.findIndex((w, i) => i > 0 && words.slice(i).every(isGivenName));
    words = [...words.slice(k), ...words.slice(0, k)];
  }
  const n = splitName(words.join(" "));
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
    sex: book.sexOf(n.tokens), birth, death, alive, placeId: null, placeIds: [], places: [entry.place].filter(Boolean),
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
 * What a search for a person depends on (PR #45 review, a): the name searched, the years and the places (whose
 * counties are searched). A person is searched again only when this changes. A small FNV-1a hash.
 */
export function searchPrint(person, displayName = (p) => p.name ?? "") {
  const y = searchYears(person);
  const str = JSON.stringify([searchName(displayName(person)), y?.yearFrom ?? null, y?.yearTo ?? null, person?.birth?.place ?? "", person?.death?.place ?? ""]);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** The tree people the index can be searched for: a name of at least two words and a birth or death year. */
export const searchable = (people, displayName = (p) => p.name ?? "") =>
  people.filter((p) => searchYears(p) && splitName(searchName(displayName(p))).tokens.length >= 2);

/**
 * The next people to search: searchable, not searched yet as they are now (`searched`: personId → searchPrint of the
 * last search; PR #45 review, a), those with nothing yet from the index first, then by name. At most MAX_PEOPLE.
 */
export function peopleToSearch(people, { displayName = (p) => p.name ?? "", limit = MAX_PEOPLE, linkedIds = new Set(), searched = {} } = {}) {
  return searchable(people, displayName)
    .filter((p) => searched[p.id] !== searchPrint(p, displayName))
    .sort((a, b) => (linkedIds.has(a.id) - linkedIds.has(b.id)) || displayName(a).localeCompare(displayName(b)))
    .slice(0, limit);
}

/** The years a person married, from the tree: marriage events and their families' marriage year (PR #45 review, b). */
export function marriageYears(person, families = []) {
  const ys = (person?.events ?? []).filter((e) => e.type === "marriage" && Number.isInteger(e.year)).map((e) => e.year);
  for (const f of families) {
    if (f.partner1Id !== person?.id && f.partner2Id !== person?.id) continue;
    const y = f.marriage?.year ?? f.marriageYear ?? null;
    if (Number.isInteger(y)) ys.push(y);
  }
  return [...new Set(ys)];
}

/**
 * Score index rows found for tree people.
 * @param {object} input
 *   found: [{ personId, entries }], people, families, links, personaProfiles (Map, for the persons' known names),
 *   displayName, placeLinks, nameVariants, skip: Set of "personId|entryKey" (saved or "Not this one"), keyOf(entry),
 *   givenNames: your own [{ name, sex }] (Settings & tools)
 * @returns {[{ personId, entry, score, signals }]} best first, at most 3 per person, at or above the threshold
 */
export function indexMatches({ found = [], people = [], families = [], links = [], personaProfiles = new Map(), displayName, placeLinks = {}, nameVariants = [],
  skip = new Set(), keyOf = (e) => JSON.stringify(e), givenNames = [], weights = DEFAULT_WEIGHTS, threshold = DEFAULT_THRESHOLD }) {
  const persons = personProfiles({ people, families, links, personaProfiles, displayName, placeLinks });
  const ctx = { persons, personas: new Map(), acceptedPersonOf: new Map(), variants: variantKeys(nameVariants) };
  const byId = new Map(people.map((p) => [p.id, p]));
  const book = givenNameBook(givenNames);
  const out = [];
  for (const { personId, entries } of found) {
    const q = persons.get(personId);
    if (!q) continue;
    const married = marriageYears(byId.get(personId), families);
    const hits = [];
    for (const entry of entries ?? []) {
      if (skip.has(`${personId}|${keyOf(entry)}`)) continue;
      const c = comparePair(entryProfile(entry, "idx", book), q, ctx);
      if (c.veto) continue;
      // a death before the person's birth year
      if (entry.kind === "d" && q.birthFrom === "stated" && q.birth && entryDays(entry)?.[1] < q.birth[0] - YEAR_DAYS) continue;
      // a marriage row in a year the tree has them marry (±1) is a close date (PR #45 review, b)
      const y = Number(String(entry.sortDate ?? "").slice(0, 4)) || null;
      if (entry.kind === "m" && y && married.some((m) => Math.abs(m - y) <= 1)) c.signals = { ...c.signals, date: 1 };
      const score = scorePair(c, weights);
      if (score >= threshold) hits.push({ personId, entry, score, signals: c.signals });
    }
    hits.sort((a, b) => b.score - a.score || String(a.entry.sortDate).localeCompare(String(b.entry.sortDate)));
    out.push(...hits.slice(0, MAX_CANDIDATES_PER_PERSONA));
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * The search for an entry's family (Archives indexes part C): its surname (the words that are not known given names,
 * titles dropped; the whole name when nothing else is left), in its place and its register's county, from 25 years
 * before to 60 after (brothers and sisters, the parents' deaths, the marriages).
 * @param {{ name, place, date?, year? }} entry   as saved (no sort date needed)
 * @param {string} county   the register's county
 */
export function aroundEntry(entry, county = "", book = givenNameBook()) {
  // the words as printed (their spelling kept), each read as its folded token
  const words = String(entry?.name ?? "").replace(/\([^)]*\)/g, " ").split(/\s+/).filter(Boolean)
    .map((w) => ({ w, t: nameTokens(w)[0] })).filter((x) => x.t && withoutTitles([x.t]).length);
  const surname = words.filter((x) => !book.isGivenName(x.t));
  const name = (surname.length ? surname : words).map((x) => x.w).join(" ");
  const y = Number(/\b(1[5-9]\d\d|20\d\d)\b/.exec(`${entry?.date ?? ""} ${entry?.year ?? ""}`)?.[1]) || null;
  return { name, place: String(entry?.place ?? "").trim(), county: county || "", event: "", yearFrom: y ? String(y - 25) : "", yearTo: y ? String(y + 60) : "", year: y };
}

/**
 * The search around a tree person (PR #47 review, a): their surname, in the counties of their places, from 30 years
 * before their birth (the parents' marriage, older brothers and sisters) to 10 years after their death (their
 * children, their widow or widower). No place: a family moves within a county.
 * @returns {{ name, place, county, event, yearFrom, yearTo } | null} null without a surname or a year
 */
export function aroundPerson(person, displayName, county = "", book = givenNameBook()) {
  const q = aroundEntry({ name: searchName(displayName(person) || person?.name || "") }, county, book);
  const b = person?.birth?.year ?? null, d = person?.death?.year ?? null;
  if (!q.name || (b == null && d == null)) return null;
  const from = (b ?? d - 80) - 30, to = (d ?? b + 80) + 10;
  return { name: q.name, place: "", county, event: "", yearFrom: String(from), yearTo: String(to) };
}
