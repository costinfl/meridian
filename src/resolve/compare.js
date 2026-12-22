// Comparators (P9.T2). Each signal is a value from 0 to 1, or null when it cannot be computed: missing data never
// counts against a pair. A veto (impossible pair: different sex, present after the person's death or before their
// birth) makes the pair score 0. Works for persona -> person and persona <-> persona pairs (same profile fields).
import { YEAR_DAYS } from "./profiles.js";
import { dmCodesOfName } from "../evidence/domain/normalize.js";

/** The pairs for given names or for surnames of a variant map from variantKeys (a plain map is used for both). */
export const variantsFor = (variants, kind) => variants?.[kind] ?? variants;

/** Jaro–Winkler similarity of two strings (0..1). */
export function jaroWinkler(a, b) {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am = new Array(a.length).fill(false), bm = new Array(b.length).fill(false);
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (bm[j] || a[i] !== b[j]) continue;
      am[i] = bm[j] = true; m++; break;
    }
  }
  if (!m) return 0;
  let t = 0, k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3;
  let l = 0;
  while (l < 4 && l < a.length && l < b.length && a[l] === b[l]) l++;
  return jaro + l * 0.1 * (1 - jaro);
}

const sameDm = (a, b) => { const x = new Set(dmCodesOfName(a)); return dmCodesOfName(b).some((c) => x.has(c)); };
const paired = (variants, a, b) => !!variants?.get(a)?.has(b);

/** Best similarity between two lists of folded name tokens: equal or paired variants 1, else Jaro–Winkler, with a floor of 0.85 when they sound alike (DM). */
export function nameSimilarity(as, bs, variants) {
  if (!as?.length || !bs?.length) return null;
  let best = 0;
  for (const a of as) for (const b of bs) {
    let v = a === b || paired(variants, a, b) ? 1 : jaroWinkler(a, b);
    if (v < 0.85 && sameDm(a, b)) v = 0.85;
    if (v > best) best = v;
  }
  return Math.round(best * 1000) / 1000;
}

export function compareGiven(p, q, variants) { return nameSimilarity(p.given, q.given, variantsFor(variants, "given")); }

/**
 * Surnames. A borrowed surname (a child's from the father, a wife's from the husband) or a woman's surname (it
 * changes at marriage) that does not match is unknown, not a mismatch.
 */
export function compareSurname(p, q, variants) {
  const v = nameSimilarity(p.surnames, q.surnames, variantsFor(variants, "surname"));
  if (v == null) return null;
  if (v < 0.8 && (p.surnameFrom || q.surnameFrom || p.sex === "F" || q.sex === "F")) return null;
  return v;
}

const distYears = (a, b) => Math.max(0, a[0] - b[1], b[0] - a[1]) / YEAR_DAYS;
const widthYears = (r) => (r[1] - r[0]) / YEAR_DAYS;

/**
 * Dates. Veto when one side is present (alive) at an event after the other's death or before their birth (one year
 * of slack). Otherwise birth windows: overlapping narrow windows count most; a wide role window (e.g. "a godparent,
 * 14 to 90") overlaps almost anyone and counts little; windows apart lose value with the gap. Deaths likewise.
 */
export function compareDates(p, q) {
  const slack = YEAR_DAYS;
  for (const [x, y] of [[p, q], [q, p]]) {
    if (x.alive && y.death && x.alive[0] > y.death[1] + slack) return { value: 0, veto: "named alive after the death" };
    if (x.alive && y.birth && y.birth[1] - y.birth[0] < 5 * YEAR_DAYS && x.alive[1] < y.birth[0] - slack) return { value: 0, veto: "named before the birth" };
  }
  const parts = [];
  if (p.birth && q.birth) {
    const gap = distYears(p.birth, q.birth);
    const w = Math.max(widthYears(p.birth), widthYears(q.birth));
    parts.push(gap === 0 ? 1 - 0.5 * Math.min(1, w / 60) : Math.max(0, 0.5 * (1 - gap / 10)));
  }
  if (p.death && q.death) {
    const gap = distYears(p.death, q.death);
    parts.push(gap === 0 ? 1 : Math.max(0, 1 - gap / 5));
  }
  if (!parts.length) return { value: null, veto: null };
  return { value: Math.round((parts.reduce((s, x) => s + x, 0) / parts.length) * 1000) / 1000, veto: null };
}

export function compareSex(p, q) {
  if (!p.sex || !q.sex) return { value: null, veto: null };
  return p.sex === q.sex ? { value: 1, veto: null } : { value: 0, veto: "different sex" };
}

/** Place ids of a profile (a record's place, a linked residence or birth place; a tree person's linked places). */
const idsOf = (x) => (x.placeIds?.length ? x.placeIds : x.placeId ? [x.placeId] : []);
/** Two sets of gazetteer places: the same place, one inside the other, or (loosely) a shared place above both. */
export function placeIdsRelate(a, b, placeAncestors = new Map(), { sharedParent = false } = {}) {
  const up = (id) => placeAncestors.get(id) ?? new Set();
  for (const x of a) for (const y of b) {
    if (x === y || up(x).has(y) || up(y).has(x)) return true;
    if (sharedParent) for (const z of up(x)) if (up(y).has(z)) return true;
  }
  return false;
}

/** Kilometres between two places with coordinates (haversine); null when either has none. */
export function placeDistanceKm(x, y, placeInfo = new Map()) {
  const a = placeInfo.get(x), b = placeInfo.get(y);
  if (!Number.isFinite(a?.lat) || !Number.isFinite(b?.lat)) return null;
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Phase 9 close-out (reviewer's choice, 2026-12-18): how close two linked places are, graded
export const PLACE_SAME = 1, PLACE_NEAR = 0.8, PLACE_AREA = 0.65, PLACE_COUNTY = 0.5, PLACE_APART = 0.3, PLACE_FAR = 0.15;
const LOCAL_KINDS = new Set(["parish", "commune"]), AREA_KINDS = new Set(["district"]), COUNTY_KINDS = new Set(["county"]);
export const NEAR_KM = 10, FAR_KM = 40, BLOCK_FAR_KM = 60;

/**
 * How two sets of gazetteer places relate: { value, how }. The same place or one inside the other: 1 ("same"); a
 * shared parish or commune, or within 10 km: 0.8 ("near"); a shared district: 0.65 ("area"); a shared county (or a
 * shared place of unknown kind): 0.5 ("county"); else more than 40 km apart: 0.15 ("far"); else 0.3 ("apart").
 * The best of all the pairs of places counts. `placeInfo`: Map id -> { kind, lat, lon } (optional).
 */
export function placeRelation(a, b, placeAncestors = new Map(), placeInfo = new Map()) {
  const up = (id) => placeAncestors.get(id) ?? new Set();
  let best = null;
  const take = (value, how) => { if (!best || value > best.value) best = { value, how }; };
  for (const x of a) for (const y of b) {
    if (x === y || up(x).has(y) || up(y).has(x)) return { value: PLACE_SAME, how: "same" };
    let shared = null;
    for (const z of up(x)) {
      if (!up(y).has(z)) continue;
      const kind = placeInfo.get(z)?.kind;
      const v = LOCAL_KINDS.has(kind) ? PLACE_NEAR : AREA_KINDS.has(kind) ? PLACE_AREA : PLACE_COUNTY;
      if (shared == null || v > shared) shared = v;
    }
    const km = placeDistanceKm(x, y, placeInfo);
    if (km != null && km <= NEAR_KM) take(PLACE_NEAR, "near");
    if (shared != null) take(shared, shared === PLACE_NEAR ? "near" : shared === PLACE_AREA ? "area" : "county");
    else take(km != null && km > FAR_KM ? PLACE_FAR : PLACE_APART, km != null && km > FAR_KM ? "far" : "apart");
  }
  return best;
}

/** Two sets of linked places clearly far apart (for blocking): no shared place above them and more than 60 km between every pair. */
export function placesFarApart(a, b, placeAncestors = new Map(), placeInfo = new Map()) {
  if (!a.length || !b.length) return false;
  const up = (id) => placeAncestors.get(id) ?? new Set();
  for (const x of a) for (const y of b) {
    if (x === y || up(x).has(y) || up(y).has(x)) return false;
    for (const z of up(x)) if (up(y).has(z)) return false;
    const km = placeDistanceKm(x, y, placeInfo);
    if (km == null || km <= BLOCK_FAR_KM) return false;
  }
  return true;
}

const wordsOfPlaces = (ps) => new Set(ps.flatMap((x) => x.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").split(/[^\p{L}]+/u).filter((t) => t.length >= 3)));
/**
 * Places: graded by the gazetteer when both sides have linked places (placeRelation); else 1 when a place word is
 * shared, 0.3 when both are known and differ; unknown when either has none. `own`: use only the first side's own
 * places (residence, birth place), not its record's parish.
 */
export function comparePlaces(p, q, placeAncestors = new Map(), placeInfo = new Map(), { own = false } = {}) {
  const ia = own ? p.ownPlaceIds ?? idsOf(p) : idsOf(p), ib = idsOf(q);   // (a profile made before own places: its places)
  if (ia.length && ib.length) return placeRelation(ia, ib, placeAncestors, placeInfo).value;   // both linked to the gazetteer: decided by it
  const ta = own ? p.ownPlaces ?? p.places ?? [] : p.places ?? [];
  if (!ta.length || !q.places?.length) return null;
  const a = wordsOfPlaces(ta);
  for (const t of wordsOfPlaces(q.places)) if (a.has(t)) return 1;
  return PLACE_APART;
}

const narrowWindow = (r) => !!r && (r[1] - r[0]) <= 5 * YEAR_DAYS;
/**
 * Occupation: the work named in the record (a witness's "plugar", "preot", "învățător") against the roles of the tree
 * person. 1 when they share a word of 4 letters or more, else the best Jaro–Winkler between words; unknown when
 * either side names none.
 */
export function compareOccupation(p, q) {
  const words = (list) => [...new Set((list ?? []).flatMap((x) => String(x).toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").split(/[^\p{L}]+/u).filter((w) => w.length >= 4)))];
  const a = words(p.occupations), b = words(q.occupations);
  if (!a.length || !b.length) return null;
  let best = 0;
  for (const x of a) for (const y of b) best = Math.max(best, x === y ? 1 : jaroWinkler(x, y));
  return Math.round(best * 1000) / 1000;
}

/** Roles whose value is in their details (age, place, work) rather than in relatives named in the record. */
export const DETAIL_ROLES = new Set(["godparent", "witness", "informant"]);

const MATCHING_RELATION = { father: ["father", "parent"], mother: ["mother", "parent"], parent: ["father", "mother", "parent"], spouse: ["spouse"], child: ["child"] };

/** A profile's relatives as [{ relation, given, surnames, personId }], for a persona (from its record) or a person (from families). */
export function relativesOf(profile, ctx) {
  if (profile.relatives) {
    return profile.relatives.map((r) => {
      const o = ctx.personas?.get(r.personaId);
      return { relation: r.relation, given: r.given, surnames: r.surnames, personId: ctx.acceptedPersonOf?.get(r.personaId) ?? null, birth: o?.birth ?? null, narrow: narrowWindow(o?.birth) };
    });
  }
  const out = [];
  const adoptive = new Set(profile.adoptiveParents ?? []);
  const add = (relation, id) => { const x = ctx.persons?.get(id); if (x) out.push({ relation, given: x.given, surnames: x.surnames, personId: id, birth: x.birth, narrow: x.birthFrom === "stated", adoptive: relation !== "child" && relation !== "spouse" && adoptive.has(id) }); };
  for (const id of profile.parents ?? []) { const x = ctx.persons?.get(id); add(x?.sex === "F" ? "mother" : x?.sex === "M" ? "father" : "parent", id); }
  for (const id of profile.spouses ?? []) add("spouse", id);
  for (const id of profile.children ?? []) add("child", id);
  return out;
}

/**
 * Relatives: for each relative named on one side (father, mother, spouse, child), the best match among the other
 * side's relatives of the same kind; the mean over the relatives that could be compared. The same linked person on
 * both sides counts 1. Returns { value, matches: [{ relation, a, b, value }] }.
 */
export function compareRelatives(p, q, ctx = {}) {
  const ra = relativesOf(p, ctx), rb = relativesOf(q, ctx);
  const matches = [];
  for (const a of ra) {
    const options = rb.filter((b) => MATCHING_RELATION[a.relation]?.includes(b.relation));
    if (!options.length) continue;
    let best = null, byBirth = null;   // byBirth: the best among the relatives who are not adoptive parents
    for (const b of options) {
      let v;
      let linked = false, dated = false;
      if (a.personId && b.personId) { v = a.personId === b.personId ? 1 : 0; linked = v === 1; }
      else {
        const g = nameSimilarity(a.given, b.given, variantsFor(ctx.variants, "given"));
        const s = nameSimilarity(a.surnames, b.surnames, variantsFor(ctx.variants, "surname"));
        const parts = [g, a.relation === "mother" || a.relation === "spouse" ? (s != null && s >= 0.8 ? s : null) : s].filter((x) => x != null);
        v = parts.length ? parts.reduce((x, y) => x + y, 0) / parts.length : null;
        // the relative's own dates: a baptised child born within a year or two of the tree child's birth year is a
        // strong sign; born far apart, the same name means little
        if (v != null && a.birth && b.birth && (a.narrow || b.narrow)) {
          const gap = distYears(a.birth, b.birth);
          if (a.narrow && b.narrow && gap <= 2) dated = true;
          else if (gap > 5) v *= 0.3;
        }
      }
      if (v == null) continue;
      const m = { relation: a.relation, a: [...a.given, ...a.surnames].join(" "), b: [...b.given, ...b.surnames].join(" "), value: Math.round(v * 1000) / 1000, linked, dated };
      if (!best || v > best.value) best = m;
      if (!a.adoptive && !b.adoptive && (!byBirth || v > byBirth.value)) byBirth = m;
    }
    // a record of the birth names the parents by birth: an adoptive parent can agree with a record, never speak against it
    if (best && best.value < 0.9) best = byBirth;
    if (best) matches.push(best);
  }
  if (!matches.length) return { value: null, matches };
  return { value: Math.round((matches.reduce((s, m) => s + m.value, 0) / matches.length) * 1000) / 1000, matches };
}

/** The persons around a profile: for a persona, the persons the other people of its record are accepted as; for a person, their family and the persons around their accepted personas. */
export function associatesOf(profile, ctx) {
  const out = new Set();
  if (profile.recordId) {
    for (const o of profile.others ?? []) { const pid = ctx.acceptedPersonOf?.get(o); if (pid) out.add(pid); }
    return out;
  }
  for (const id of [...(profile.parents ?? []), ...(profile.spouses ?? []), ...(profile.children ?? [])]) out.add(id);
  for (const pid of profile.linkedPersonaIds ?? []) {
    for (const o of ctx.personas?.get(pid)?.others ?? []) { const x = ctx.acceptedPersonOf?.get(o); if (x && x !== profile.id) out.add(x); }
  }
  return out;
}

/** FAN overlap: 1 when someone around one side is someone around the other (shared persons listed); unknown otherwise. */
export function compareFan(p, q, ctx = {}) {
  const a = associatesOf(p, ctx), b = associatesOf(q, ctx);
  const shared = [...a].filter((x) => b.has(x));
  return { value: shared.length ? 1 : null, shared };
}

/**
 * All signals for a pair. ctx: { persons, personas, acceptedPersonOf: Map personaId -> personId, variants, placeAncestors, placeInfo }.
 * @returns {{ signals: { given, surname, date, sex, place, relatives, fan }, veto: string|null, detail }}
 */
export function comparePair(p, q, ctx = {}) {
  const date = compareDates(p, q), sex = compareSex(p, q);
  const relatives = compareRelatives(p, q, ctx), fan = compareFan(p, q, ctx);
  return {
    signals: {
      given: compareGiven(p, q, ctx.variants), surname: compareSurname(p, q, ctx.variants), date: date.value, sex: sex.value,
      place: comparePlaces(p, q, ctx.placeAncestors, ctx.placeInfo), relatives: relatives.value, fan: fan.value,
      occupation: compareOccupation(p, q),
      detailRole: DETAIL_ROLES.has(p.role) || DETAIL_ROLES.has(q.role) ? 1 : 0,
      // a godparent's, witness's or informant's own place (where they lived), not the record's parish (Phase 9 close-out)
      placeOwn: DETAIL_ROLES.has(p.role) ? comparePlaces(p, q, ctx.placeAncestors, ctx.placeInfo, { own: true })
        : DETAIL_ROLES.has(q.role) ? comparePlaces(q, p, ctx.placeAncestors, ctx.placeInfo, { own: true }) : null,
      // how many relatives agree strongly (names of relatives are common: one alone corroborates little)
      relativesStrong: relatives.matches.filter((m) => m.value >= 0.9).length,
      relativesLinked: relatives.matches.some((m) => m.value === 1 && m.linked) ? 1 : 0,
      relativesDated: relatives.matches.filter((m) => m.value >= 0.9 && m.dated).length,
    },
    veto: sex.veto ?? date.veto ?? null,
    detail: { relatives: relatives.matches, fanShared: fan.shared },
  };
}
