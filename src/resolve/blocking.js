// Blocking (P9.T1): which pairs are worth comparing. Two profiles share a block when a phonetic (Daitch–Mokotoff)
// code of their surnames matches, including one step of the name variants you paired; then pairs whose birth
// windows cannot meet (with a margin of `marginYears`) are dropped, and, if `place` is on, pairs whose places are
// known and incompatible. Two kinds of pairs:
//   persona -> person : personas not accepted for anyone, against every tree person;
//   persona <-> persona: two such personas from different records (to group records of one unknown person).
import { dmCodesOfName, searchKey } from "../evidence/domain/normalize.js";
import { YEAR_DAYS } from "./profiles.js";
import { placeIdsRelate, placesFarApart, variantsFor } from "./compare.js";
export { variantsFor };

// place: the old strict rule (off). farPlaces (Phase 9 close-out, on): a pair is dropped only when both sides have
// linked places, no place above them is shared, and every two of them are more than 60 km apart
export const DEFAULT_BLOCKING = { marginYears: 10, place: false, farPlaces: true };

/**
 * Folded name -> folded names paired with it (one step only, as in search). The map holds every pair; its `given` and
 * `surname` maps hold only the pairs for given names or for surnames (a pair's `kind`: "given", "surname" or "both";
 * pairs made before kinds existed are both). Matches compares given names with `given` and surnames with `surname`.
 */
export function variantKeys(nameVariants = []) {
  const make = () => new Map();
  const all = make(), given = make(), surname = make();
  const add = (m, a, b) => { if (!m.has(a)) m.set(a, new Set()); m.get(a).add(b); };
  for (const v of nameVariants) {
    const a = v.canonicalKey ?? searchKey(v.canonical), b = v.variantKey ?? searchKey(v.variant);
    const kind = v.kind ?? "both";
    for (const m of [all, ...(kind !== "surname" ? [given] : []), ...(kind !== "given" ? [surname] : [])]) { add(m, a, b); add(m, b, a); }
  }
  all.given = given; all.surname = surname;
  return all;
}


/**
 * Block keys of a profile: each DM code of its surnames (and of their paired variants), combined with the first letter
 * of each of its given names (and of their variants: Ion ~ Iohannes share "i", Constantin ~ Costandin "c"). Two people
 * named Ion Popescu and Maria Popescu are not compared; Ion and Ioan Popescu are.
 */
export function blockKeys(profile, variants = new Map()) {
  const expand = (list, kind) => { const m = variantsFor(variants, kind); const out = new Set(list); for (const x of list) for (const v of m?.get(x) ?? []) out.add(v); return [...out]; };
  const codes = new Set();
  for (const n of expand(profile.surnames, "surname")) for (const c of dmCodesOfName(n)) codes.add(c);
  const initials = new Set(expand(profile.given ?? [], "given").map((g) => g[0]).filter(Boolean));
  if (!initials.size) initials.add("*");
  const out = [];
  for (const c of codes) for (const i of initials) out.push(`${c}:${i}`);
  return out;
}

export function datesCompatible(a, b, marginYears = DEFAULT_BLOCKING.marginYears) {
  if (!a || !b) return true;
  const m = marginYears * YEAR_DAYS;
  return a[0] <= b[1] + m && b[0] <= a[1] + m;
}

// a profile's linked places for distance blocking: a persona's own places only (residence, birth place), never the
// record's parish (a groom marries in the bride's parish, a mother has her child baptised in her husband's); a tree
// person's linked places
const linkedIds = (x) => (x.recordId ? x.ownPlaceIds ?? [] : x.placeIds ?? []);
const tokensOf = (places) => new Set(places.flatMap((p) => searchKey(p).split(" ").filter((t) => t.length >= 3)));
/** Places: unknown on either side = compatible; same place id, a parent of the other, or a shared word = compatible. */
export function placesCompatible(a, b, placeAncestors = new Map()) {
  const ia = a.placeIds?.length ? a.placeIds : a.placeId ? [a.placeId] : [], ib = b.placeIds?.length ? b.placeIds : b.placeId ? [b.placeId] : [];
  if (ia.length && ib.length) return placeIdsRelate(ia, ib, placeAncestors, { sharedParent: true });
  if (!a.places?.length || !b.places?.length) return true;
  const ta = tokensOf(a.places);
  for (const t of tokensOf(b.places)) if (ta.has(t)) return true;
  return false;
}

/**
 * @param {Map} personas  personaProfiles(...)
 * @param {Map} persons   personProfiles(...)
 * @param {object} opts   { acceptedPersonaIds: Set, onlyPersonaIds?: Set, onlyPersonIds?: Set (incremental: a pair is kept when
 *                         its persona, or its person, is in these sets; with neither set, everything), nameVariants,
 *                         marginYears, place, placeAncestors }
 * @returns {{ personPairs: [personaId, personId][], personaPairs: [personaId, personaId][], counts }}
 */
export function blockPairs(personas, persons, opts = {}) {
  const { acceptedPersonaIds = new Set(), onlyPersonaIds = null, onlyPersonIds = null, nameVariants = [], marginYears = DEFAULT_BLOCKING.marginYears, place = DEFAULT_BLOCKING.place, farPlaces = DEFAULT_BLOCKING.farPlaces, placeAncestors, placeInfo } = opts;
  const variants = variantKeys(nameVariants);
  const pool = [...personas.values()].filter((p) => !acceptedPersonaIds.has(p.id));
  const counts = { personas: personas.size, pooled: pool.length, persons: persons.size, noSurname: 0, buckets: 0, comparedBlocks: 0, rawPairs: 0, personPairs: 0, personaPairs: 0, droppedByDate: 0, droppedByPlace: 0, droppedByDistance: 0 };
  const buckets = new Map();   // code -> { personas: [], persons: [] }
  const put = (code, kind, id) => { if (!buckets.has(code)) buckets.set(code, { personas: [], persons: [] }); buckets.get(code)[kind].push(id); };
  for (const p of pool) {
    const keys = blockKeys(p, variants);
    if (!keys.length) { counts.noSurname++; continue; }
    for (const k of keys) put(k, "personas", p.id);
  }
  for (const q of persons.values()) for (const k of blockKeys(q, variants)) put(k, "persons", q.id);
  counts.buckets = buckets.size;

  const incremental = !!(onlyPersonaIds || onlyPersonIds);
  const wanted = (id) => !incremental || !!onlyPersonaIds?.has(id);
  const wantedPerson = (id) => !incremental || !!onlyPersonIds?.has(id);
  const seen = new Set();
  const personPairs = [], personaPairs = [];
  const keep = (a, b) => {
    counts.rawPairs++;
    if (!datesCompatible(a.birth, b.birth, marginYears)) { counts.droppedByDate++; return false; }
    if (place && !placesCompatible(a, b, placeAncestors)) { counts.droppedByPlace++; return false; }
    if (farPlaces && placeInfo && placesFarApart(linkedIds(a), linkedIds(b), placeAncestors, placeInfo)) { counts.droppedByDistance++; return false; }
    return true;
  };
  for (const { personas: ps, persons: qs } of buckets.values()) {
    if (ps.length) counts.comparedBlocks++;
    for (const pid of ps) {
      const a = personas.get(pid);
      for (const qid of qs) {
        if (!wanted(pid) && !wantedPerson(qid)) continue;
        const k = `${pid}>${qid}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (keep(a, persons.get(qid))) personPairs.push([pid, qid]);
      }
    }
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const [x, y] = ps[i] < ps[j] ? [ps[i], ps[j]] : [ps[j], ps[i]];
      if (!wanted(x) && !wanted(y)) continue;
      const a = personas.get(x), b = personas.get(y);
      if (a.recordId === b.recordId) continue;                // never two people of one record
      const k = `${x}=${y}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (keep(a, b)) personaPairs.push([x, y]);
    }
  }
  counts.personPairs = personPairs.length;
  counts.personaPairs = personaPairs.length;
  return { personPairs, personaPairs, counts, buckets, variants };
}

/**
 * How many record people share a name with this one and could be of its age (PR #49 review, b): the personas of its
 * name blocks, from other records, whose birth windows can meet its own. The same in full and incremental runs.
 */
export function namesakeCounter(personas, buckets, variants, marginYears = DEFAULT_BLOCKING.marginYears) {
  const cache = new Map();
  return (id) => {
    if (cache.has(id)) return cache.get(id);
    const p = personas.get(id);
    const seen = new Set();
    if (p) for (const k of blockKeys(p, variants)) for (const o of buckets.get(k)?.personas ?? []) {
      if (o === id || seen.has(o)) continue;
      const q = personas.get(o);
      if (q && q.recordId !== p.recordId && datesCompatible(p.birth, q.birth, marginYears)) seen.add(o);
    }
    cache.set(id, seen.size);
    return seen.size;
  };
}
