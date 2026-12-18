import { describe, it, expect } from "vitest";
import { placeRelation, placesFarApart, placeDistanceKm, comparePlaces, comparePair } from "../resolve/compare.js";
import { blockPairs, namesakeCounter } from "../resolve/blocking.js";
import { breakTiesByPlace, leaveOutFarNamesakes, COMMON_NAME_SHOWN } from "../resolve/run.js";
import { groupPersonas, groupReasons, reasonsLine, corroborationOf } from "../resolve/groups.js";
import { personProfiles } from "../resolve/profiles.js";
import { scorePair } from "../resolve/score.js";
import { toJdn } from "../evidence/domain/fuzzyDate.js";

// Phase 9 close-out (reviewer's choices, 2026-12-18): places in matching, groups without chaining.
const yr = (a, b = a) => [toJdn(a, 1, 1), toJdn(b, 12, 31)];
// a gazetteer: county A (villages a1, a2 in commune ca; a3 elsewhere in A), county B 70 km away (b1)
const up = new Map([["A", new Set()], ["B", new Set()], ["ca", new Set(["A"])], ["dist", new Set(["A"])],
  ["a1", new Set(["ca", "A"])], ["a2", new Set(["ca", "A"])], ["a3", new Set(["dist", "A"])], ["a4", new Set(["dist", "A"])], ["b1", new Set(["B"])], ["x", new Set()]]);
const info = new Map([["A", { kind: "county", lat: 45, lon: 26 }], ["B", { kind: "county", lat: 45.6, lon: 26.4 }], ["ca", { kind: "commune" }], ["dist", { kind: "district" }],
  ["a1", { kind: "settlement", lat: 45.0, lon: 26.0 }], ["a2", { kind: "settlement", lat: 45.05, lon: 26.05 }], ["a3", { kind: "settlement", lat: 45.2, lon: 26.3 }],
  ["a4", { kind: "settlement", lat: 45.21, lon: 26.31 }], ["b1", { kind: "settlement", lat: 45.65, lon: 26.45 }], ["x", { kind: "settlement", lat: 45.06, lon: 26.06 }]]);

describe("places in matching: a graded signal", () => {
  it("same, inside, same commune, near, same district, same county, far", () => {
    const rel = (a, b, i = info) => placeRelation([a], [b], up, i);
    expect(rel("a1", "a1")).toEqual({ value: 1, how: "same" });
    expect(rel("a1", "A")).toEqual({ value: 1, how: "same" });                 // a village inside its county
    expect(rel("a1", "a2")).toEqual({ value: 0.8, how: "near" });              // the same commune
    expect(rel("a2", "x")).toEqual({ value: 0.8, how: "near" });               // no shared place, but within 10 km
    expect(rel("a3", "a4")).toEqual({ value: 0.8, how: "near" });              // within 10 km beats the shared district
    expect(placeRelation(["a3"], ["a4"], up, new Map([["dist", { kind: "district" }]]))).toEqual({ value: 0.65, how: "area" });
    expect(rel("a1", "a3")).toEqual({ value: 0.5, how: "county" });
    expect(rel("a1", "b1")).toEqual({ value: 0.15, how: "far" });
    expect(placeRelation(["a1"], ["b1"], up, new Map())).toEqual({ value: 0.3, how: "apart" });   // no coordinates: just apart
    expect(placeRelation(["a1", "b1"], ["a2"], up, info).value).toBe(0.8);       // the best of the pairs
    expect(Math.round(placeDistanceKm("a1", "b1", info))).toBe(80);
    expect(placeDistanceKm("a1", "ca", info)).toBeNull();
  });

  it("blocking drops a pair only when both have linked places far apart in different counties", () => {
    expect(placesFarApart(["a1"], ["b1"], up, info)).toBe(true);
    expect(placesFarApart(["a1"], ["a3"], up, info)).toBe(false);              // the same county
    expect(placesFarApart(["a1"], [], up, info)).toBe(false);                  // unknown: kept
    expect(placesFarApart(["a1"], ["b1"], up, new Map())).toBe(false);         // no coordinates: kept
    const persona = (id, own, parish) => [id, { id, recordId: "r" + id, role: "child", given: ["ion"], surnames: ["popescu"], birth: yr(1850), placeId: parish, placeIds: [parish, ...own], ownPlaceIds: own }];
    const personas = new Map([persona("p1", ["b1"], "b1"), persona("p2", [], "b1")]);
    const persons = new Map([["t", { id: "t", given: ["ion"], surnames: ["popescu"], birth: yr(1850), placeIds: ["a1"] }]]);
    const r = blockPairs(personas, persons, { placeAncestors: up, placeInfo: info });
    // p1 says it lived in b1 (its own place): dropped; p2 only was baptised in b1 (the record's parish): kept
    expect(r.personPairs).toEqual([["p2", "t"]]);
    expect(r.counts.droppedByDistance).toBe(1);
  });

  it("a godparent's own place corroborates it, not the record's parish", () => {
    const person = { id: "t", given: ["ana"], surnames: ["popescu"], tokens: ["ana", "popescu"], sex: "F", birth: yr(1820), placeIds: ["a1"], places: [], parents: [], spouses: [], children: [], linkedPersonaIds: [], occupations: [] };
    const godmother = (ownPlaceIds) => ({ id: "g", recordId: "r", role: "godparent", given: ["ana"], surnames: ["popescu"], tokens: ["ana", "popescu"], sex: null,
      birth: yr(1760, 1836), alive: yr(1850), placeId: "a1", placeIds: ["a1", ...ownPlaceIds], ownPlaceIds, places: [], ownPlaces: [], occupations: [], relatives: [], others: [] });
    const ctx = { persons: new Map(), personas: new Map(), acceptedPersonOf: new Map(), placeAncestors: up, placeInfo: info };
    const parishOnly = comparePair(godmother([]), person, ctx);
    expect(parishOnly.signals).toMatchObject({ place: 1, placeOwn: null });
    expect(scorePair(parishOnly)).toBeLessThan(0.8);                           // baptised a child in her village: not enough
    const lives = comparePair(godmother(["a1"]), person, ctx);
    expect(lives.signals.placeOwn).toBe(1);
    expect(scorePair(lives)).toBeGreaterThanOrEqual(0.8);
    expect(comparePlaces({ ownPlaceIds: ["a2"], placeIds: ["b1"] }, { placeIds: ["a1"] }, up, info, { own: true })).toBe(0.8);
  });

  it("a person's accepted records add their places (the parish, or a witness's own residence)", () => {
    const pp = new Map([
      ["m", { id: "m", recordId: "r1", role: "groom", given: ["ion"], surnames: ["popescu"], placeIds: ["a2"], ownPlaceIds: [] }],
      ["w", { id: "w", recordId: "r2", role: "witness", given: ["ion"], surnames: ["popescu"], placeIds: ["b1", "a3"], ownPlaceIds: ["a3"] }],
    ]);
    const links = [{ personaId: "m", personId: "t", status: "accepted" }, { personaId: "w", personId: "t", status: "accepted" }];
    const profiles = personProfiles({ people: [{ id: "t", name: "Ion Popescu", birth: { year: 1850, place: "Merei" } }], links, personaProfiles: pp, placeLinks: { merei: "a1" } });
    expect(profiles.get("t").placeIds).toEqual(["a1", "a2", "a3"]);           // not b1: where the witness signed, not where he lived
  });
});

describe("place as a tie-breaker between namesakes", () => {
  const cand = (personId, score, place) => ({ personId, score, signals: { place } });
  it("lowers a namesake from elsewhere when one of the parish scores about as high", () => {
    const list = [cand("far", 0.86, 0.15), cand("here", 0.84, 1)];
    const counts = {};
    breakTiesByPlace(list, counts);
    expect(list.map((x) => [x.personId, x.score])).toEqual([["far", 0.76], ["here", 0.84]]);
    expect(list[0].tieBrokenByPlace).toBe(true);
    expect(counts.placeTieBroken).toBe(1);
  });
  it("does nothing when the scores are apart, nobody is of the parish, or places are unknown", () => {
    const a = [cand("far", 0.95, 0.15), cand("here", 0.84, 1)];
    expect(breakTiesByPlace(a).map((x) => x.score)).toEqual([0.95, 0.84]);
    const b = [cand("x", 0.86, 0.15), cand("y", 0.85, 0.5)];
    expect(breakTiesByPlace(b).map((x) => x.score)).toEqual([0.86, 0.85]);
    const c = [cand("x", 0.86, null), cand("y", 0.85, 1)];
    expect(breakTiesByPlace(c).map((x) => x.score)).toEqual([0.86, 0.85]);
  });
});

describe("record groups without chaining", () => {
  const prof = (id, extra = {}) => [id, { id, recordId: "r" + id, sex: "F", birth: yr(1820, 1825), ...extra }];
  const strongDate = { date: 0.9 }, strongRel = { date: 0.9, relativesStrong: 2 };
  it("A~B and B~C strong, but A and C differ: two groups, not one chain", () => {
    const personas = new Map([prof("a"), prof("b"), prof("c")]);
    const compared = [{ a: "a", b: "b", score: 0.9, signals: strongRel }, { a: "b", b: "c", score: 0.85, signals: strongRel }, { a: "a", b: "c", score: 0.4, signals: {} }];
    const r = groupPersonas({ compared, personas, threshold: 0.8 });
    expect(r.groups.map((g) => g.personaIds)).toEqual([["a", "b"]]);
    expect(r.counts.refused).toBe(1);
    // with A and C compatible, the three are one group
    const ok = groupPersonas({ compared: [...compared.slice(0, 2), { a: "a", b: "c", score: 0.75, signals: {} }], personas, threshold: 0.8 });
    expect(ok.groups.map((g) => g.personaIds)).toEqual([["a", "b", "c"]]);
  });
  it("refuses two personas of one record, a different sex, a veto, or dates that cannot meet", () => {
    const base = (extra) => groupPersonas({ compared: [{ a: "a", b: "b", score: 0.9, signals: strongRel }, { a: "b", b: "c", score: 0.9, signals: strongRel }], personas: new Map([prof("a"), prof("b"), prof("c", extra)]), threshold: 0.8 }).groups.map((g) => g.personaIds);
    expect(base({})).toEqual([["a", "b", "c"]]);                                // a and c not compared, dates compatible
    expect(base({ recordId: "ra" })).toEqual([["a", "b"]]);
    expect(base({ sex: "M" })).toEqual([["a", "b"]]);
    expect(base({ birth: yr(1880) })).toEqual([["a", "b"]]);
  });
  it("a common name agreeing only on a date does not group; relatives or the same parish make up for it", () => {
    const personas = new Map([prof("a"), prof("b"), prof("c"), prof("d")]);
    const many = Array.from({ length: 25 }, (_, i) => [[`a`, `n${i}`], [`b`, `n${i}`], [`c`, `n${i}`], [`d`, `n${i}`]]).flat();
    const r = groupPersonas({ compared: [{ a: "a", b: "b", score: 0.85, signals: strongDate }, { a: "c", b: "d", score: 0.85, signals: { ...strongDate, place: 1 } }], personas, personaPairs: many, threshold: 0.8 });
    expect(r.groups.map((g) => g.personaIds)).toEqual([["c", "d"]]);
    expect(r.counts.commonName).toBe(1);
    // a rare name: the date is enough, as before
    expect(groupPersonas({ compared: [{ a: "a", b: "b", score: 0.85, signals: strongDate }], personas, threshold: 0.8 }).groups).toHaveLength(1);
  });
  it("says why a group was formed", () => {
    const pairs = [{ signals: strongRel }, { signals: { relativesLinked: 1, place: 0.8 } }, { signals: { fan: 1, detailRole: 1, occupation: 0.9 } }];
    expect(groupReasons(pairs).map((r) => [r.key, r.pairs])).toEqual([["relatives", 2], ["fan", 1], ["place", 1], ["work", 1], ["date", 1]]);
    expect(reasonsLine(groupReasons(pairs.slice(0, 2)))).toBe("the same relatives named (2 pairs) · the same parish or nearby · ages or dates agree");
    expect(corroborationOf(strongDate)).toMatchObject({ date: true, beyondDate: false });
    const g = groupPersonas({ compared: [{ a: "a", b: "b", score: 0.9, signals: strongRel }], personas: new Map([prof("a"), prof("b")]), threshold: 0.8 }).groups[0];
    expect(g).toMatchObject({ personaIds: ["a", "b"], score: 0.9, reasons: [{ key: "relatives", text: "the same relatives named", pairs: 1 }, { key: "date", text: "ages or dates agree", pairs: 1 }] });
  });
});

describe("PR #49 review", () => {
  const cand = (personId, score, place) => ({ personId, score, signals: { place } });
  it("(a) a namesake far apart is left out when one of the record's parish or near scores higher", () => {
    const counts = {};
    expect(leaveOutFarNamesakes([cand("far", 0.92, 0.15), cand("here", 0.99, 1)], counts).map((x) => x.personId)).toEqual(["here"]);
    expect(counts.farNamesakesLeftOut).toBe(1);
    expect(leaveOutFarNamesakes([cand("far", 0.99, 0.15), cand("here", 0.92, 1)]).map((x) => x.personId)).toEqual(["far", "here"]);   // the far one scores higher: kept
    expect(leaveOutFarNamesakes([cand("far", 0.9, 0.15), cand("near", 0.95, 0.8)]).map((x) => x.personId)).toEqual(["near"]);
    expect(leaveOutFarNamesakes([cand("far", 0.9, 0.15), cand("county", 0.95, 0.5)]).map((x) => x.personId)).toEqual(["far", "county"]);   // nobody of the parish
    expect(leaveOutFarNamesakes([cand("apart", 0.9, 0.3), cand("here", 0.95, 1)]).map((x) => x.personId)).toEqual(["apart", "here"]);    // only far apart
    expect(leaveOutFarNamesakes([cand("unknown", 0.9, null), cand("here", 0.95, 1)])).toHaveLength(2);
  });

  it("(b) namesakes of that age are counted from the name blocks, other records only, the same in full and incremental runs", () => {
    const persona = (id, recordId, birth, given = "ion") => [id, { id, recordId, given: [given], surnames: ["popescu"], birth }];
    const personas = new Map([persona("p", "r0", yr(1850)), persona("a", "r1", yr(1851)), persona("b", "r2", yr(1855, 1860)), persona("c", "r0", yr(1850)),
      persona("old", "r3", yr(1790)), persona("ana", "r4", yr(1850), "ana")]);
    const full = blockPairs(personas, new Map());
    const inc = blockPairs(personas, new Map(), { onlyPersonaIds: new Set(["old"]) });
    for (const r of [full, inc]) expect(namesakeCounter(personas, r.buckets, r.variants)("p")).toBe(2);   // a and b; not c (same record), old, ana
    expect(COMMON_NAME_SHOWN).toBe(10);
  });
});

