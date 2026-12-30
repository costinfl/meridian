// Place history from Hotar (docs/adr/0009-place-history-via-hotar.md). Hotar publishes the villages of the historical
// Romanian territories and the units they belonged to, as dated claims with sources, in static files on the same site as
// Meridian (www.costinfl.dev/hotar/). They are read in the browser, on demand: no backend, nothing sent but file paths.
//
// Read-only: nothing here is saved or decided (that is gazetteer/hotarImport.js, a user action). `resolve.js` is Hotar's
// own file, copied verbatim and checked with Hotar's own fixture (src/tests/fixtures/hotar/).
import { LEVELS, changeRange, join } from "./resolve.js";

export const HOTAR_SITE = "https://www.costinfl.dev/hotar/";
export const FORMAT = 1;
/** The map and the place's history on Hotar, on a day (YYYY-MM-DD). */
export const hotarUrl = (id, day = null) => `${HOTAR_SITE}#place=${id}${day ? `&date=${day}` : ""}`;

/** Can Hotar have this entry as a village that later joined another one? Only what it knows from old lists and maps; never a village of today. */
export const mayHaveJoined = (id) => /^(h|rohgis):/.test(id ?? "");

export class HotarError extends Error { constructor(kind, message) { super(message); this.kind = kind; } }   // unreachable | format

export const foldName = (s) => String(s ?? "").replace(/[âÂ]/g, "i").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const ARTICLED = { "județ": "județul", "oraș": "orașul", municipiu: "municipiul", "comună": "comuna", raion: "raionul", regiune: "regiunea", gubernie: "gubernia", uezd: "județul", volost: "volostea" };
/** A unit's name as one says it: "județul Prahova", "plasa Câmpu", "Kolozs vármegye". "" for one known by its code only. */
export function unitName(e) {
  const name = (e.names.find((n) => !e.full && n.lang === "ro") ?? e.names[0])?.name;
  if (!name) return "";
  if (e.level === "state" || e.level === "village" || e.exonyms || e.full || e.type === "oblast") return name;
  return `${ARTICLED[e.type] ?? (e.type === "plasă" ? "plasa" : e.type)} ${name}`;
}

const DAY = 864e5, END = "9999-12-31", START = "0000-01-01";
const move = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const inYears = (text) => /^\d{4}(~|\.\.\d{4})?$/.test(text ?? "");
const plainDate = (text) => /^\d{4}(-\d\d){0,2}$/.test(text);

/**
 * A source of some years that saw what it says, such as the dictionary of 1898 to 1902: the same years as beginning and as end.
 * With a day or a month in it ("1946..1950-09-05"), a range is about when the change was, and the claim is only possible.
 */
const seenWithin = (claim) => !!claim.from && claim.from === claim.to && inYears(claim.from);

/** The first day on which a claim with an unsure beginning surely holds. */
const sureFrom = (text) => { const last = changeRange(text)[1]; return /\.\.\d{4}-\d\d-\d\d$/.test(text) ? last : move(last, 1); };

/**
 * The days on which a claim surely holds: { a, b } (b is the first day after), or null. A plain date ("1919") is taken
 * at its beginning on both sides, so one unit ends in 1918 and the next begins in 1919. An unsure one ("1844~",
 * "1778..1800") leaves the unsure years out, up to the day after them; one up to a day ("1940-09-13..1941-01-31") is sure on that day, when a census saw it. A source that only saw the unit within some years ("1898..1902" on both
 * sides) counts for all of them.
 */
export function daysOf(claim) {
  const from = claim.from ? changeRange(claim.from) : null, to = claim.to ? changeRange(claim.to) : null;
  if (seenWithin(claim)) return { a: from[0], b: move(from[1], 1) };
  const a = !from ? START : plainDate(claim.from) ? from[0] : sureFrom(claim.from), b = to ? to[0] : END;
  return a < b ? { a, b } : null;
}

/**
 * The days on which a claim only may hold, because a source does not say when the change was: [{ a, b, began, ended }] (b is
 * the first day after). `began`: it surely holds from the first of these days, only its end is unsure; `ended`: until the last.
 */
export function unsureDaysOf(claim) {
  if (seenWithin(claim)) return [];                // seen within some years: daysOf counts all of them
  const unsure = (text) => (text && !plainDate(text) ? changeRange(text) : null), from = unsure(claim.from), to = unsure(claim.to);
  if (!from && !to) return [];
  if (!daysOf(claim)) return [{ began: !!claim.from && !from, ended: !!claim.to && !to, a: from ? from[0] : claim.from ? changeRange(claim.from)[0] : START, b: to ? move(to[1], 1) : claim.to ? changeRange(claim.to)[0] : END }].filter((w) => w.a < w.b);
  return [...(from ? [{ a: from[0], b: sureFrom(claim.from), began: false, ended: true }] : []), ...(to ? [{ a: to[0], b: move(to[1], 1), began: true, ended: false }] : [])].filter((w) => w.a < w.b);
}

/** The start and the end of a period as dates for Meridian: a year when the source gives a year; the end is included. */
function written(a, b, yearly) {
  const year = (day) => day.endsWith("-01-01") && yearly.has(day);
  return { from: a === START ? null : year(a) ? a.slice(0, 4) : a, to: b === END ? null : year(b) ? String(+b.slice(0, 4) - 1).padStart(4, "0") : move(b, -1) };
}

/**
 * When a source saw what it says, by source: { [source]: "1931" | "1898–1902" | "today" }. Only for a source that describes one
 * time (a census, a list of communes, a dictionary), which shows in its claims: what they surely say is about the same days.
 */
function timesOf(claims) {
  const times = new Map();
  for (const c of claims) {
    // the days it surely saw: a law or census of one day may say of each place how much longer it possibly was so
    const days = daysOf(c), one = seenWithin(c), seen = days && (one || (c.fromAttested && (!c.to || c.toAttested || !plainDate(c.to))));
    const k = !seen ? null : !c.to ? "today" : `${days.a.slice(0, 4)}|${move(days.b, -1).slice(0, 4)}|${days.a}|${days.b}`;
    for (const s of c.src) if (!times.has(s)) times.set(s, k); else if (times.get(s) !== k) times.set(s, null);
  }
  const text = (k) => { const [a, b] = k.split("|"); return !b || a === b ? a : `${a}–${b}`; };
  return Object.fromEntries([...times].filter(([, k]) => k).map(([s, k]) => [s, text(k)]));
}

const km = (p, q) => { const f = Math.PI / 180, x = (q[1] - p[1]) * f * Math.cos((p[0] + q[0]) / 2 * f), y = (q[0] - p[0]) * f; return 6371 * Math.hypot(x, y); };

const TODAY = "wikidata";   // Hotar's source for the places of today
function reader(files, links) {
  // `join` lists a place's names file by file: today's file first, so that its main name is today's and not the one of
  // 1904 (Stejaru, once Porcăreț); the others follow as older names
  const ofToday = (f) => !!f.sources?.[TODAY];
  // a name read with a space at its end would not be the one that the place list keeps
  for (const f of files) for (const e of f.entities ?? []) if (e.names?.some((n) => n.name !== n.name?.trim())) e.names = e.names.map((n) => ({ ...n, name: String(n.name ?? "").trim() })).filter((n) => n.name);
  const data = join([...files.filter(ofToday), ...files.filter((f) => !ofToday(f))], links.same ?? []);
  const times = timesOf(data.claims), said = new Map(), nameKey = (id, n) => `${id}|${n.lang ?? ""}|${n.name}`;
  // who gives each name: a file of several sources that does not say which one has it says nothing about its time
  for (const f of files) for (const e of f.entities) for (const n of e.names) {
    const src = n.src ?? (Object.keys(f.sources).length === 1 ? Object.keys(f.sources) : []), k = nameKey(data.alias.get(e.id) ?? e.id, n);
    said.set(k, [...(said.get(k) ?? []), ...src]);
  }
  /** When a name of a place was seen, as far as the sources say: ["1904", "1931", "today"]. Only the main name of a language is today's. */
  function seen(id, n) {
    const e = byId.get(id), main = e?.names.find((x) => x.lang === n.lang);
    return [...new Set((said.get(nameKey(id, n)) ?? []).map((s) => times[s]).filter((t) => t && (t !== "today" || main?.name === n.name)))].sort();
  }
  const byId = new Map(data.entities.map((e) => [e.id, e])), up = new Map(), down = new Map();
  const push = (map, k, v) => { if (map.has(k)) map.get(k).push(v); else map.set(k, [v]); };
  for (const c of data.claims) { push(up, c.child, c); push(down, c.parent, c); }
  const byItem = new Map();
  for (const e of data.entities) if (e.xref?.wikidata) push(byItem, e.xref.wikidata, e);
  const rank = (e) => LEVELS.indexOf(e?.level);
  let names = null;
  const now = (id) => byId.get(data.alias.get(id) ?? id) ?? null;
  // Hotar's replaced ids (links.json `moved`: [old id, new id, reason]), from which an old id is followed to its entry of
  // today, over several steps if need be. An id that Hotar still has is never moved.
  const moved = new Map(), absorbed = new Map();
  // `absorbed` has the same form, for a village that is only a part of the new entry (merged into it later): never followed, only told.
  for (const [list, map] of [[links.moved, moved], [links.absorbed, absorbed]]) for (const [from, to] of Array.isArray(list) ? list.filter(Array.isArray) : []) if (typeof from === "string" && typeof to === "string" && from !== to) push(map, from, to);
  // `joined`: [village, the village it later joined, source], of an entry that Hotar still has. Told, never followed.
  const joinedTo = new Map();
  for (const x of Array.isArray(links.joined) ? links.joined.filter(Array.isArray) : []) { const [from, to] = [now(x[0]), now(x[1])]; if (from && to && from !== to && !joinedTo.has(from.id)) joinedTo.set(from.id, { to, source: typeof x[2] === "string" ? x[2] : null }); }
  /** The entries of today that an id leads to: one as a rule, several where Hotar split it, none where it is gone. */
  function heirs(id, maps = [moved]) {
    const found = new Set(), stack = [id], done = new Set();
    while (stack.length) {
      const x = stack.pop(), e = now(x);
      if (done.has(x)) continue;
      done.add(x);
      if (e) found.add(e); else stack.push(...maps.flatMap((m) => m.get(x) ?? []).reverse());   // in Hotar's order
    }
    return [...found];
  }
  /** The entry of an id, also of one that Hotar replaced; null when it is gone, or when several took its place. */
  const get = (id) => { const e = now(id); if (e) return e; const all = heirs(id); return all.length === 1 ? all[0] : null; };
  const source = (id) => { const s = data.sources[id]; return { title: s?.credit ? `${s.title} (${s.credit})` : s?.title ?? id, url: s?.url ?? null, licence: s?.licence ?? null }; };

  /**
   * The units above `id` on a day, by level rank: Map(rank → Map(unit id → { src, preferred, seen })). `apart`: units that are
   * left out where a source only saw them within some years, with all that is reached through them.
   */
  function above(id, day, apart = null) {
    const found = new Map(), stack = [id], done = new Set([id]);
    while (stack.length) for (const c of up.get(stack.pop()) ?? []) {
      const d = c.days === undefined ? (c.days = daysOf(c)) : c.days;
      const e = byId.get(c.parent);
      if (!d || !e || day < d.a || day >= d.b || (apart?.includes(c.parent) && seenWithin(c))) continue;
      if (!done.has(c.parent)) { done.add(c.parent); stack.push(c.parent); }
      if (!unitName(e)) continue;                                      // a commune known by its code only: the next level is used
      const r = rank(e), level = found.get(r) ?? found.set(r, new Map()).get(r), old = level.get(e.id);
      level.set(e.id, { src: [...new Set([...(old?.src ?? []), ...c.src])], preferred: !!(old?.preferred || c.preferred), seen: (old?.seen ?? true) && !!c.fromAttested && !c.to });
    }
    return found;
  }
  const nearest = (found, r) => { const k = [...found.keys()].filter((x) => x > r).sort((a, b) => a - b)[0]; return k === undefined ? null : found.get(k); };

  const unsureOf = (c) => (c.unsure ??= unsureDaysOf(c));
  /** The units found above a village for its unit `u`, with those of the same level that a source gives `u` itself as possible; as found when a source is sure of one. */
  function withUnsure(u, day, found) {
    const own = up.get(u) ?? [], sure = (c) => { const d = c.days === undefined ? (c.days = daysOf(c)) : c.days; return !!d && day >= d.a && day < d.b; };
    const level = found && rank(byId.get([...found.keys()][0]));
    const more = found ? own.filter((c) => rank(byId.get(c.parent)) === level && !found.has(c.parent) && unsureOf(c).some((w) => day >= w.a && day < w.b)) : [];
    if (!more.length || own.some((c) => found.has(c.parent) && sure(c))) return found;
    const out = new Map(found);
    for (const c of more) out.set(c.parent, { src: [...new Set([...(out.get(c.parent)?.src ?? []), ...c.src])], preferred: false, seen: false });
    return out;
  }

  /**
   * What a place belonged to: [{ child, from, to, today, options: [{ id, src, preferred }] }], for the place itself first
   * and then for each unit above it. More than one option: the sources disagree. `today`: seen today only, no beginning.
   * Where the sources give a village its county and its state, but not the county its state, the village's is used. When a
   * source gives the county another one as possible at the time, both are options: a village of the military frontier does
   * not put its whole county there (Hotar issue 12).
   */
  function history(id) {
    const cuts = new Set(), yearly = new Set(), seen = new Set([id]), stack = [id];
    while (stack.length) for (const c of up.get(stack.pop()) ?? []) {
      const d = c.days === undefined ? (c.days = daysOf(c)) : c.days;
      if (d) { cuts.add(d.a); cuts.add(d.b); if (inYears(c.from)) yearly.add(d.a); if (inYears(c.to)) yearly.add(d.b); }
      if (c.child !== id) for (const w of unsureOf(c)) { cuts.add(w.a); cuts.add(w.b); }
      if (!seen.has(c.parent)) { seen.add(c.parent); stack.push(c.parent); }
    }
    const days = [...cuts].sort(), rows = new Map();
    days.forEach((a, i) => {
      if (a === END) return;
      const b = days[i + 1] ?? END, mine = above(id, a);
      const add = (child, options) => {
        if (!options?.size) return;
        const key = [...options].map(([u, o]) => u + o.preferred + o.seen).sort().join();
        const list = rows.get(child) ?? rows.set(child, []).get(child), last = list[list.length - 1];
        if (last && last.key === key && last.b === a) { last.b = b; for (const [u, o] of options) { const old = last.options.get(u); old.src = [...new Set([...old.src, ...o.src])]; } return; }
        list.push({ key, a, b, options: new Map([...options].map(([u, o]) => [u, { ...o }])) });
      };
      add(id, nearest(mine, rank(byId.get(id))));
      for (const [r, units] of mine) for (const u of units.keys()) {
        // the only unit of its level: all that is above the place is above it, so a disagreement stays one; where the
        // units of this level disagree already, each has its own units above it, else the village's; but not those of a unit
        // only seen within some years (Noua Suliță, on the border: its Austrian Bezirk is not in the județ of its Russian volost)
        add(u, units.size === 1 ? withUnsure(u, a, nearest(mine, r)) : nearest(above(u, a), r) ?? withUnsure(u, a, nearest(above(id, a, [...units.keys()].filter((x) => x !== u)), r)));
      }
    });
    const order = [...rows.keys()].sort((x, y) => (y === id) - (x === id) || rank(byId.get(x)) - rank(byId.get(y)) || rows.get(x)[0].a.localeCompare(rows.get(y)[0].a));
    return order.flatMap((child) => rows.get(child).map((r) => ({
      child, ...written(r.a, r.b, yearly), today: r.b === END && [...r.options.values()].every((o) => o.seen),
      options: [...r.options].map(([u, o]) => ({ id: u, src: o.src, preferred: o.preferred })).sort((x, y) => y.preferred - x.preferred || x.id.localeCompare(y.id)),
    })));
  }

  /**
   * What the sources give only as possible, for the place itself: [{ from, to, id, src, began, ended }], "in this unit at some time within
   * these years". It is not part of `history` and is never taken as an answer. Left out where another source is sure of it.
   */
  function possible(id) {
    const mine = up.get(id) ?? [], sure = mine.map((c) => ({ id: c.parent, ...daysOf(c) })).filter((d) => d.a), out = new Map();
    for (const c of mine) for (const w of unsureDaysOf(c)) {
      const e = byId.get(c.parent);
      if (!e || !unitName(e) || sure.some((d) => d.id === c.parent && d.a <= w.a && d.b >= w.b)) continue;
      const key = `${c.parent} ${w.a} ${w.b}`, old = out.get(key);
      out.set(key, { ...w, began: w.began || !!old?.began, ended: w.ended || !!old?.ended, id: c.parent, src: [...new Set([...(old?.src ?? []), ...c.src])] });
    }
    const whole = new Set([...out.values()].flatMap((w) => [w.a, w.b]));   // a window from 1 January to 31 December is written in years
    return [...out.values()].sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b) || rank(byId.get(x.id)) - rank(byId.get(y.id))).map((w) => ({ ...written(w.a, w.b, whole), id: w.id, src: w.src, began: w.began, ended: w.ended }));
  }

  /** The stretches of days between two changes above a unit, each with all units surely over it then. */
  const spans = new Map();
  function spansOf(id) {
    if (spans.has(id)) return spans.get(id);
    const cuts = new Set(), seen = new Set([id]), stack = [id];
    while (stack.length) for (const c of up.get(stack.pop()) ?? []) {
      const d = c.days === undefined ? (c.days = daysOf(c)) : c.days;
      if (d) { cuts.add(d.a); cuts.add(d.b); }
      if (!seen.has(c.parent)) { seen.add(c.parent); stack.push(c.parent); }
    }
    const days = [...cuts].filter((a) => a !== END).sort();
    const out = days.map((a, i) => ({ a, b: days[i + 1] ?? END, over: new Set([...above(id, a).values()].flatMap((units) => [...units.keys()])) }));
    spans.set(id, out);
    return out;
  }
  /** When `parent` was surely above `id`, at any level: [{ from, to }] as days (null: open), in order. */
  function under(id, parent) {
    const out = [];
    for (const { a, b, over } of spansOf(id)) {
      if (!over.has(parent)) continue;
      const last = out[out.length - 1];
      if (last?.b === a) last.b = b; else out.push({ a, b });
    }
    return out.map(({ a, b }) => ({ from: a === START ? null : a, to: b === END ? null : move(b, -1) }));
  }

  /** The units above a place on a day in one line, nearest first ("comuna Fulga, județul Prahova, România"). */
  const where = (id, day) => { const f = above(id, day); return [...f.keys()].sort((a, b) => a - b).map((r) => [...f.get(r).keys()].map((u) => unitName(byId.get(u))).join(" / ")).join(", "); };
  const today = () => new Date().toISOString().slice(0, 10);
  const describe = (e) => ({ id: e.id, name: unitName(e), level: e.level, where: where(e.id, today()) || where(e.id, "1930-07-01") || where(e.id, "1904-07-01") || where(e.id, "1900-07-01"), coordinates: e.coord ? { lat: e.coord[0], lon: e.coord[1] } : null, wikidataId: e.xref?.wikidata ?? null });

  const yearOf = (source) => /^(?:Law|Decree) \d+\/(\d{4})$/.exec(source ?? "")?.[1] ?? null;
  /** The villages that later joined this one, by name: [{ id, name, where, day, year, source }]. `where`: their commune on `day`, when one is known. */
  function joinedBy(id) {
    const into = get(id)?.id, commune = LEVELS.indexOf("commune");
    return [...joinedTo].filter(([, x]) => into && x.to.id === into).map(([from, { source }]) => {
      const day = ["1931-07-15", "1904-07-01", "1956-02-21"].find((d) => above(from, d).has(commune)) ?? null;
      return { id: from, name: unitName(byId.get(from)), where: day ? where(from, day) : "", day, year: yearOf(source), source };
    }).sort((a, b) => a.name.localeCompare(b.name, "ro"));
  }
  /**
   * The village that this one later joined: { id, name, where, year, source }, or null. The year only from a law or decree,
   * whose name has it; an article says that it happened, not when.
   */
  function joined(id) {
    const e = get(id), found = e ? joinedTo.get(e.id) : null, into = e ? [] : partOf(id);
    if (found) return { id: found.to.id, name: unitName(found.to), where: describe(found.to).where, year: yearOf(found.source), source: found.source };
    return into.length === 1 ? { id: into[0].id, name: into[0].name, where: into[0].where, year: null, source: null } : null;
  }

  /** Villages by name, in any language and of any time: whole names first, then names that begin so. `as`: the name found, when it is not the main one. */
  function search(text, limit = 15) {
    const q = foldName(text);
    if (q.length < 2) return [];
    names ??= data.entities.filter((e) => e.level === "village").flatMap((e) => [...new Map(e.names.map((n) => [foldName(n.name), n.name]).reverse())].reverse().map(([k, name]) => [k, e, name]));
    const best = new Map();
    for (const [k, e, name] of names) { const s = k === q ? 2 : k.startsWith(q) ? 1 : 0; if (s > (best.get(e)?.s ?? 0)) best.set(e, { s, name }); }
    return [...best].sort(([a, x], [b, y]) => y.s - x.s || !!b.coord - !!a.coord || a.id.localeCompare(b.id)).slice(0, limit).map(([e, { name }]) => { const d = describe(e); return foldName(name) === foldName(d.name) ? d : { ...d, as: name }; });
  }

  /**
   * The entries of Hotar that a place of the list may be: { sure, found }. Sure: by Hotar's or Wikidata's id. A town is one
   * item in Wikidata and two entries in Hotar (the municipality and the settlement): for a settlement, the latter.
   */
  function match({ hotarId = null, wikidataId = null, kind = "settlement", names: own = [], coordinates = null }) {
    const known = hotarId && get(hotarId);
    if (known) return { sure: true, found: [describe(known)] };
    const several = hotarId ? heirs(hotarId) : [];
    if (several.length) return { sure: false, found: several.map(describe) };
    const into = partOf(hotarId);
    if (into.length) return { sure: false, absorbed: true, found: into };
    const items = byItem.get(wikidataId) ?? [], keys = new Set(own.map(foldName));
    const same = (e) => e.names.some((n) => keys.has(foldName(n.name)));
    if (kind === "settlement") {
      const village = items.find((e) => e.level === "village");
      if (village) return { sure: true, found: [describe(village)] };
      const seats = items.filter((e) => e.level === "commune").flatMap((e) => (down.get(e.id) ?? []).filter((c) => !c.to).map((c) => byId.get(c.child))).filter((e) => e?.level === "village" && same(e));
      if (seats.length) return { sure: new Set(seats).size === 1, found: [...new Set(seats)].map(describe) };
    } else if (items.length) return { sure: items.length === 1, found: items.map(describe) };
    if (kind !== "settlement" || !keys.size) return { sure: false, found: [] };
    const at = coordinates && [coordinates.lat, coordinates.lon];
    const near = data.entities.filter((e) => e.level === "village" && same(e) && (!at || !e.coord || km(at, e.coord) < 5));
    return { sure: false, found: near.slice(0, 15).map(describe) };
  }

  /** The villages of today that took in the village of a replaced id; [] when the id still leads to an entry of its own. */
  const partOf = (id) => (id && !heirs(id).length ? heirs(id, [moved, absorbed]).map(describe) : []);

  return { get, partOf, joined, joinedBy, source, seen, under, history, possible, where, search, match, describe, level: (id) => byId.get(id)?.level };
}

/**
 * Hotar's data, read when first needed (about 4 MB compressed) and kept for the session.
 * @param {{ base?: string, fetchFn?: typeof fetch }} [o]
 */
export function createHotar({ base = HOTAR_SITE, fetchFn = (...a) => globalThis.fetch(...a) } = {}) {
  let ready = null;
  const get = async (path) => {
    let response;
    try { response = await fetchFn(`${base}data/${path}`); } catch (e) { throw new HotarError("unreachable", `Hotar could not be reached (${e.message}).`); }
    if (!response.ok) throw new HotarError("unreachable", `Hotar could not be reached (${path}: HTTP ${response.status}).`);
    try { return await response.json(); } catch (e) { throw new HotarError("unreachable", `Hotar's file ${path} could not be read (${e.message}).`); }
  };
  return {
    /** The reader: { get, source, history, where, search, match }. A failure is not remembered. */
    load() {
      ready ??= (async () => {
        const index = await get("index.json");
        if (index.format !== FORMAT) throw new HotarError("format", `Hotar has changed its files (format ${index.format}); this version of Meridian reads format ${FORMAT}.`);
        const [links, ...files] = await Promise.all([get(index.links ?? "links.json"), ...index.files.filter((f) => f.what === "units").map((f) => get(f.path))]);
        return reader(files, links);
      })();
      ready.catch(() => { ready = null; });
      return ready;
    },
  };
}
