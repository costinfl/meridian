/*
 * Suggested name variant pairs and names in context (name variants, round 2, 2026-12-19).
 *
 * Meridian reads the given names and surnames of the record people and of the tree, and proposes pairs of names that
 * look like one name written two ways: they sound alike, are spelled a letter or two apart, differ by an ending
 * (Hariton ~ Haritonu, -escu ~ -esco), or are two forms of one common Romanian name (Ioan ~ Iohannes). These are
 * proposals only (I6): nothing is paired until the researcher presses Pair, and "Not a pair" hides a suggestion.
 * Each name shows how often it occurs and where; a suggestion says how many more record people Matches could
 * compare with people of the tree once it is paired. Pairs are one step and never chained.
 */
import { dmCodesOfName, searchKey, editDistance } from "../evidence/domain/normalize.js";
import { prepareRecords, recordPart } from "../graph/projection.js";
import { personaProfiles, splitName } from "./profiles.js";
import { snapshotTokenOf } from "../evidence/repositories/searchIndexStore.js";
import { jaroWinkler } from "./compare.js";
import { variantKeys } from "./blocking.js";
import { commonGroups } from "./commonNames.js";

export const KINDS = ["given", "surname"];
export const SOUND_MIN = 0.85;          // Jaro–Winkler for two names with a shared Daitch–Mokotoff code
export const EXAMPLES = 5;
export const NOT_PAIRS_SETTING = "nameVariantsNotPairs";   // before PR #51 review (b): a device setting, moved into the project

/**
 * Pairs marked Not a pair are kept in the project (settings.nameVariantsNotPairs: ["given|a|b", …], folded, sorted),
 * so they travel with the bundle and are the same on every device (PR #51 review, b).
 */
export const notPairsOf = (project) => project?.settings?.nameVariantsNotPairs ?? [];
export function withNotPairs(project, keys) {
  const next = [...new Set([...notPairsOf(project), ...keys])].sort();
  return { ...project, settings: { ...(project?.settings ?? {}), nameVariantsNotPairs: next } };
}

/** The key of a suggestion that was marked Not a pair (kind and the two folded names, sorted). */
export const notPairKey = (kind, a, b) => [kind, ...[a, b].sort()].join("|");

// the written words of a name, with their folded keys (to show "Iohannes" rather than "iohannes")
const writtenWords = (name) => String(name ?? "").replace(/[()]/g, " ").split(/[\s,;]+/).filter(Boolean).map((w) => [searchKey(w), w.replace(/[^\p{L}\p{M}'’-]+/gu, "")]);

/**
 * Every name of the records and the tree, by kind: Map "kind|key" -> { kind, key, written, records: [personaId],
 * tree: [personId] }. `snapshot`: the library snapshot (library.searchIndex.snapshot()); `tree`: [{ id, name }] with
 * the people's display names (resolve does not import models). Also returns the profiles and records it read.
 */
// the records of a kept snapshot, read once (large-library performance, 2026-12-19; see snapshotTokenOf)
const recordsOf = new WeakMap();
function recordsFrom(snapshot) {
  const token = snapshotTokenOf(snapshot);
  if (token && recordsOf.has(token)) return recordsOf.get(token);
  const records = new Map();
  const ctx = prepareRecords(snapshot);
  for (const id of ctx.records.keys()) { const part = recordPart(ctx, id); if (part) records.set(id, part.record); }
  if (token) recordsOf.set(token, records);
  return records;
}

export function nameCensus({ snapshot, tree = [] }) {
  const profiles = snapshot ? personaProfiles(snapshot) : new Map();
  const records = snapshot ? recordsFrom(snapshot) : new Map();
  const names = new Map();
  const note = (kind, key, written, side, id) => {
    if (!key || key.length < 2) return;
    const k = `${kind}|${key}`;
    if (!names.has(k)) names.set(k, { kind, key, forms: new Map(), records: [], tree: [], seen: { records: new Set(), tree: new Set() } });
    const e = names.get(k);
    if (!e.seen[side].has(id)) { e.seen[side].add(id); e[side].push(id); }
    if (written) e.forms.set(written, (e.forms.get(written) ?? 0) + 1);
  };
  const add = (side, id, name, given, surnames) => {
    const words = new Map(writtenWords(name));
    for (const g of given) note("given", g, words.get(g), side, id);
    for (const s of surnames) note("surname", s, words.get(s), side, id);
  };
  for (const p of profiles.values()) add("records", p.id, p.name, p.given, p.surnames);
  const treeProfiles = new Map();
  for (const t of tree) {
    const n = splitName(t.name);
    treeProfiles.set(t.id, { id: t.id, name: t.name, given: n.given, surnames: n.surnames });
    add("tree", t.id, t.name, n.given, n.surnames);
  }
  for (const e of names.values()) {
    // the most frequent written form, capitalised as written
    e.written = [...e.forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? e.key;
    delete e.forms;
    delete e.seen;
  }
  return { names, profiles, records, tree: treeProfiles };
}

const ending = (x) => x.replace(/(esc|ean)o$/, "$1u").replace(/u$/, "");

/** Why two folded names of one kind look like one name, or null. */
export function pairReason(kind, a, b, groups = null) {
  if (a === b) return null;
  if (kind === "given") {
    const g = (groups ?? GROUPS).find((x) => x.keys.includes(a) && x.keys.includes(b));
    if (g) return { reason: "common", text: `common forms of ${g.name}`, group: g.name };
  }
  if (a.length >= 3 && b.length >= 3 && ending(a) === ending(b)) return { reason: "ending", text: "the same name with another ending" };
  const short = Math.min(a.length, b.length);
  if (short >= 4) {
    const d = editDistance(a, b, 2);
    if (d <= (short >= 7 ? 2 : 1)) return { reason: "spelling", text: `spelling ${d} letter${d === 1 ? "" : "s"} apart` };
  }
  const da = dmCodesOfName(a), db = new Set(dmCodesOfName(b));
  if (short >= 3 && da.some((c) => db.has(c)) && jaroWinkler(a, b) >= SOUND_MIN) return { reason: "sound", text: "they sound alike" };
  return null;
}
const GROUPS = commonGroups(searchKey);

/**
 * What pairing a and b (of one kind) would add to Matches: the record people with one of the names, not the other,
 * whose other part of the name (the surname for a given-name pair, the given names for a surname pair) already
 * agrees with a person of the tree who has the other name. { records: n, tree: m }.
 */
export function pairAdds(census, kind, a, b) {
  const other = kind === "given" ? "surnames" : "given";
  const own = kind === "given" ? "given" : "surnames";
  const rec = new Set(), tree = new Set();
  for (const [x, y] of [[a, b], [b, a]]) {
    const ex = census.names.get(`${kind}|${x}`), ey = census.names.get(`${kind}|${y}`);
    if (!ex || !ey) continue;
    const treeOthers = new Map();   // other-part key -> tree person ids having x
    for (const id of ex.tree) for (const o of census.tree.get(id)?.[other] ?? []) { if (!treeOthers.has(o)) treeOthers.set(o, []); treeOthers.get(o).push(id); }
    for (const pid of ey.records) {
      const p = census.profiles.get(pid);
      if (!p || p[own].includes(x)) continue;
      for (const o of p[other]) for (const tid of treeOthers.get(o) ?? []) { rec.add(pid); tree.add(tid); }
    }
  }
  return { records: rec.size, tree: tree.size };
}

/**
 * Suggested pairs: [{ kind, a: entry, b: entry, reason, text, group?, adds }], common forms first, then by what they
 * add. Left out: pairs already made (of any kind: the kind can be changed on the pair), pairs marked Not a pair, and
 * pairs where neither name occurs in the tree unless `recordsToo`.
 */
export function suggestPairs(census, { pairs = [], notPairs = [], recordsToo = false, limit = Infinity } = {}) {
  const made = variantKeys(pairs);
  const hidden = new Set(notPairs);
  const out = [];
  const seen = new Set();
  const consider = (kind, ea, eb) => {
    const [x, y] = [ea, eb].sort((p, q) => (p.key < q.key ? -1 : 1));
    const k = notPairKey(kind, x.key, y.key);
    if (seen.has(k)) return;
    seen.add(k);
    if (hidden.has(k) || made.get(x.key)?.has(y.key)) return;
    if (!recordsToo && !x.tree.length && !y.tree.length) return;
    if (!x.records.length && !y.records.length) return;     // two tree names only: nothing for Matches to read
    const why = pairReason(kind, x.key, y.key);
    if (!why) return;
    // the tree's name first (Ioan — Iohannes): the one Matches looks for
    const [a, b] = y.tree.length > x.tree.length ? [y, x] : [x, y];
    out.push({ kind, a, b, ...why, adds: pairAdds(census, kind, a.key, b.key), recordOnly: !a.tree.length && !b.tree.length });
  };
  for (const kind of KINDS) {
    const list = [...census.names.values()].filter((e) => e.kind === kind);
    // compared only within a shared Daitch–Mokotoff code or the same first two letters, so many names stay fast
    const buckets = new Map();
    const put = (b, e) => { if (!buckets.has(b)) buckets.set(b, []); buckets.get(b).push(e); };
    for (const e of list) {
      for (const c of dmCodesOfName(e.key)) put(`dm:${c}`, e);
      put(`p:${e.key.slice(0, 2)}`, e);
    }
    for (const b of buckets.values()) for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) consider(kind, b[i], b[j]);
    if (kind === "given") {
      const byKey = new Map(list.map((e) => [e.key, e]));
      for (const g of GROUPS) {
        const here = g.keys.map((k) => byKey.get(k)).filter(Boolean);
        for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) consider(kind, here[i], here[j]);
      }
    }
  }
  const rank = (s) => (s.reason === "common" ? 0 : 1);
  out.sort((p, q) => rank(p) - rank(q) || Number(p.recordOnly) - Number(q.recordOnly) || q.adds.records - p.adds.records
    || (q.a.records.length + q.b.records.length) - (p.a.records.length + p.b.records.length) || p.a.key.localeCompare(q.a.key) || p.b.key.localeCompare(q.b.key));
  return out.slice(0, limit);
}

/** The common forms with what occurs: [{ name, forms: [{ form, key, records, tree }], pairable: [[form, form]] }]. */
export function commonFormsView(census, { pairs = [] } = {}) {
  const made = variantKeys(pairs);
  return GROUPS.map((g) => {
    const forms = g.forms.map((form) => {
      const key = searchKey(form), e = census.names.get(`given|${key}`);
      return { form, key, records: e?.records.length ?? 0, tree: e?.tree.length ?? 0 };
    }).filter((f, i, all) => all.findIndex((x) => x.key === f.key) === i);
    const here = forms.filter((f) => f.records || f.tree);
    const pairable = [];
    for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
      if (!made.get(here[i].key)?.has(here[j].key)) pairable.push([here[i], here[j]]);
    }
    return { name: g.name, forms, pairable };
  });
}

/** How often a written name occurs, by kind: { given: {records, tree}, surname: {records, tree} }. */
export function nameCounts(census, name) {
  const key = searchKey(name);
  const out = {};
  for (const kind of KINDS) { const e = census.names.get(`${kind}|${key}`); out[kind] = { records: e?.records.length ?? 0, tree: e?.tree.length ?? 0 }; }
  return out;
}

/**
 * Up to 5 places where a name occurs: record people ({ personaId, recordId, text, open: { copyId, pageId, regionId } },
 * a record opens its page) and people of the tree ({ personId, text }).
 */
export function nameExamples(census, kind, name, max = EXAMPLES) {
  const e = census.names.get(`${kind}|${searchKey(name)}`);
  if (!e) return { records: [], tree: [] };
  const records = e.records.slice(0, max).map((pid) => {
    const p = census.profiles.get(pid), r = census.records.get(p?.recordId);
    const when = r?.dateLabel || r?.dateText || "";
    const where = r?.placeText || r?.fileName || "";
    return {
      personaId: pid, recordId: p?.recordId,
      text: [`${p?.nameAsWritten || p?.name || "?"}, ${p?.role ?? "named"}`, [r?.kind, when].filter(Boolean).join(" "), where].filter(Boolean).join(" · "),
      open: r ? { copyId: r.copyId, pageId: r.pageId, regionId: r.regionId } : null,
    };
  });
  const tree = e.tree.slice(0, max).map((id) => ({ personId: id, text: census.tree.get(id)?.name ?? id }));
  return { records, tree };
}

/**
 * After a link is accepted in Matches (PR #51 review, a): the suggestions of the Name variants screen for that tree
 * person's names (a pair one of whose names is one of the person's given names or surnames, of that kind), record-only
 * names included, best first. `skip`: pairs already offered from the record itself ([{ canonical, variant }]).
 */
export function suggestionsForPerson(census, personId, { pairs = [], notPairs = [], skip = [], limit = 5 } = {}) {
  const t = census.tree.get(personId);
  if (!t) return [];
  const mine = { given: new Set(t.given), surname: new Set(t.surnames) };
  const skipped = new Set(skip.map((v) => [searchKey(v.canonical), searchKey(v.variant)].sort().join("|")));
  return suggestPairs(census, { pairs, notPairs, recordsToo: true })
    .filter((x) => (mine[x.kind].has(x.a.key) || mine[x.kind].has(x.b.key)) && !skipped.has([x.a.key, x.b.key].sort().join("|")))
    .slice(0, limit);
}
