// A matching run (P9.T3), pure: profiles, blocking, comparison and scoring over the snapshot and the project's data.
// It only computes PROPOSALS; applying them (adding candidate links, groups) is done by the caller through
// src/conclusions/matching.js, which never accepts anything (I6). Pairs that already have a link of any status,
// rejected pairs and dismissed groups are left out here as well, so nothing rejected is proposed again.
import { personaProfiles, personProfiles } from "./profiles.js";
import { blockPairs, variantKeys, namesakeCounter, DEFAULT_BLOCKING } from "./blocking.js";
import { comparePair } from "./compare.js";
import { scorePair, DEFAULT_WEIGHTS, DEFAULT_THRESHOLD, MAX_CANDIDATES_PER_PERSONA } from "./score.js";
import { groupPersonas } from "./groups.js";
import { changedRecords } from "../graph/update.js";
import { markOf } from "../evidence/domain/snapshotMark.js";

export const RESOLVE_VERSION = "1";

/** A small stable hash of what matching knows about a person (FNV-1a), to find persons changed since the last run. */
export function personPrint(person, acceptedPersonaIds = []) {
  const s = JSON.stringify([person.name, person.displayNameChoice?.name ?? null, person.sex, person.birth?.year ?? null, person.birth?.place ?? "", person.death?.year ?? null, person.death?.place ?? "",
    person.fatherId ?? null, person.motherId ?? null, [...(person.spouseIds ?? [])].sort(), [...acceptedPersonaIds].sort(), ...(person.adoptedBy ? [person.adoptedBy] : []), ...(person.adoptiveParents ? [person.adoptiveParents] : [])]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/**
 * @param {object} input
 *   snapshot, people, families, links (current links of the project), nameVariants, displayName,
 *   previous: { mark, prints } | null  (null or full = true: everything),
 *   dismissedPairs: ["a|b"], weights, threshold, blocking: { marginYears, place }, placeAncestors
 * @returns {{ proposals, groups, counts, mark, prints, scope }}
 *   proposals: [{ personaId, personId, score, signals, veto, detail, usesProposed }] best first, at most 3 per persona;
 *   groups: [{ personaIds, score, pairs: [{ a, b, score, signals }] }]
 */
export function findMatches(input) {
  const { snapshot, people = [], families = [], links = [], nameVariants = snapshot.nameVariants ?? [], displayName, previous = null, full = false,
    dismissedPairs = [], weights = DEFAULT_WEIGHTS, threshold = DEFAULT_THRESHOLD, blocking = DEFAULT_BLOCKING, placeAncestors, placeInfo, placeLinks = {} } = input;
  const t0 = Date.now();
  const personas = personaProfiles(snapshot);
  const persons = personProfiles({ people, families, links, personaProfiles: personas, displayName, placeLinks });
  const acceptedPersonOf = new Map(links.filter((l) => l.status === "accepted").map((l) => [l.personaId, l.personId]));
  const acceptedOf = new Map();
  for (const l of links) if (l.status === "accepted") { if (!acceptedOf.has(l.personId)) acceptedOf.set(l.personId, []); acceptedOf.get(l.personId).push(l.personaId); }
  const prints = Object.fromEntries(people.map((p) => [p.id, personPrint(p, acceptedOf.get(p.id))]));

  // scope: everything, or personas of records changed since the last run and persons changed since then
  let onlyPersonaIds = null, onlyPersonIds = null, scope = "all";
  if (previous && !full) {
    scope = "changed";
    const recs = new Set(changedRecords(snapshot, previous.mark));
    onlyPersonaIds = new Set([...personas.values()].filter((p) => recs.has(p.recordId)).map((p) => p.id));
    // a note's person is compared again when its entry changed (it borrows the entry's birth and parents)
    for (const p of personas.values()) if (p.noteOf && onlyPersonaIds.has(p.noteOf)) onlyPersonaIds.add(p.id);
    for (const p of personas.values()) if (p.scanOf && onlyPersonaIds.has(p.scanOf)) onlyPersonaIds.add(p.id);   // an index entry, when its scan changed
    onlyPersonIds = new Set(people.filter((p) => previous.prints?.[p.id] !== prints[p.id]).map((p) => p.id));
  }
  const variants = variantKeys(nameVariants);
  const { personPairs, personaPairs, counts, buckets, variants: blockVariants } = blockPairs(personas, persons, {
    acceptedPersonaIds: new Set(acceptedPersonOf.keys()), onlyPersonaIds, onlyPersonIds, nameVariants, placeAncestors, placeInfo, ...DEFAULT_BLOCKING, ...blocking,
  });
  const ctx = { persons, personas, acceptedPersonOf, variants, placeAncestors, placeInfo };

  // persona -> person
  const linked = new Set(links.map((l) => `${l.personaId}>${l.personId}`));      // any current link: candidate, accepted or rejected
  const rejected = new Set(links.filter((l) => l.status === "rejected").map((l) => `${l.personaId}>${l.personId}`));
  counts.skippedLinked = 0; counts.skippedRejected = 0; counts.vetoed = 0; counts.belowThreshold = 0;
  const byPersona = new Map();
  for (const [pid, qid] of personPairs) {
    const k = `${pid}>${qid}`;
    if (rejected.has(k)) { counts.skippedRejected++; continue; }
    if (linked.has(k)) { counts.skippedLinked++; continue; }
    const c = comparePair(personas.get(pid), persons.get(qid), ctx);
    const score = scorePair(c, weights);
    if (c.veto) { counts.vetoed++; continue; }
    if (score < threshold) { counts.belowThreshold++; continue; }
    if (!byPersona.has(pid)) byPersona.set(pid, []);
    byPersona.get(pid).push({ personaId: pid, personId: qid, score, signals: c.signals, veto: null, detail: c.detail, usesProposed: personas.get(pid).usesProposed });
  }
  const proposals = [];
  const namesakesOf = namesakeCounter(personas, buckets, blockVariants, { ...DEFAULT_BLOCKING, ...blocking }.marginYears);
  counts.placeTieBroken = 0; counts.farNamesakesLeftOut = 0;
  for (const [pid, list0] of byPersona) {
    breakTiesByPlace(list0, counts);
    const list = leaveOutFarNamesakes(list0, counts);
    // a common name says so (PR #49 review, b): 10 or more namesakes of that age in the records
    const n = namesakesOf(pid);
    if (n >= COMMON_NAME_SHOWN) for (const x of list) x.namesakes = n;
    proposals.push(...list.filter((x) => x.score >= threshold).sort((a, b) => b.score - a.score || (a.personId < b.personId ? -1 : 1)).slice(0, MAX_CANDIDATES_PER_PERSONA));
  }
  proposals.sort((a, b) => b.score - a.score || (a.personaId < b.personaId ? -1 : 1));

  // persona <-> persona: groups of unlinked personas with no tree candidate, that look like one person (groups.js:
  // without chaining, common names need more than a date, each group says why)
  const hasCandidate = new Set([...proposals.map((p) => p.personaId), ...links.filter((l) => l.status === "candidate").map((l) => l.personaId)]);
  const dismissed = new Set(dismissedPairs);
  const compared = [];
  counts.groupPairs = 0;
  for (const [a, b] of personaPairs) {
    if (hasCandidate.has(a) || hasCandidate.has(b) || dismissed.has(`${a}|${b}`)) continue;
    const c = comparePair(personas.get(a), personas.get(b), ctx);
    compared.push({ a, b, score: scorePair(c, weights), veto: c.veto, signals: c.signals });
  }
  const g = groupPersonas({ compared, personas, namesakesOf, threshold });
  const groups = g.groups;
  counts.groupPairs = g.counts.strong;
  counts.groupJoinsRefused = g.counts.refused;
  counts.groupCommonNames = g.counts.commonName;

  counts.proposed = proposals.length;
  counts.groups = groups.length;
  counts.ms = Date.now() - t0;
  return { proposals, groups, counts, mark: markOf(snapshot), prints, scope, parameters: { weights, threshold, blocking, version: RESOLVE_VERSION } };
}

/**
 * Place as a tie-breaker between namesakes (Phase 9 close-out): when a persona has candidates within 0.05 of each
 * other and one of them is of its parish or near it (place 0.8 or more), those whose place is under 0.5 are lowered
 * by 0.1. Changes the list in place.
 */
export const COMMON_NAME_SHOWN = 10;   // namesakes of that age from which a proposal says "a common name"
export const TIE_MARGIN = 0.05, TIE_PENALTY = 0.1;
export function breakTiesByPlace(list, counts = {}) {
  if (list.length < 2) return list;
  const top = Math.max(...list.map((x) => x.score));
  const close = list.filter((x) => top - x.score <= TIE_MARGIN);
  if (close.length < 2 || !close.some((x) => (x.signals.place ?? 0) >= 0.8)) return list;
  for (const x of close) {
    if (x.signals.place != null && x.signals.place < 0.5) {
      x.score = Math.round((x.score - TIE_PENALTY) * 1000) / 1000;
      x.tieBrokenByPlace = true;
      counts.placeTieBroken = (counts.placeTieBroken ?? 0) + 1;
    }
  }
  return list;
}

/**
 * A namesake far apart (more than 40 km, another county: place 0.15) is left out whenever someone of the record's
 * parish or near it (place 0.8 or more) scores higher for the same record person (PR #49 review, a). Returns the
 * list kept.
 */
export function leaveOutFarNamesakes(list, counts = {}) {
  const local = list.filter((x) => (x.signals.place ?? 0) >= 0.8);
  if (!local.length) return list;
  const bestLocal = Math.max(...local.map((x) => x.score));
  const kept = list.filter((x) => !(x.signals.place != null && x.signals.place <= 0.15 && x.score < bestLocal));
  counts.farNamesakesLeftOut = (counts.farNamesakesLeftOut ?? 0) + (list.length - kept.length);
  return kept;
}
