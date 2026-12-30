// Filling a place's history from Hotar (docs/adr/0009-place-history-via-hotar.md). USER ACTION.
//   planHotarHistory     what Hotar knows about a place and the units above it, beside what your list has: nothing written
//   resolveHotarPlan     pure: what will be added, changed, removed and left out, for the choices made on the plan
//   applyHotarHistory    writes that, after the researcher confirms
//   followHotar          ties places to the entries that took the place of theirs in Hotar: only the id is written
//   hotarNews            which filled places have something new in Hotar: nothing written
//   updateFromHotar      writes that for many places at once, but only where nothing is left for the researcher to choose
// Meridian allows one civil parent at a time, so nothing is replaced silently and no disagreement is decided here: a
// period for which Hotar has several units stays empty until one is chosen.
import { HOTAR_SITE, foldName, hotarUrl, unitName } from "../atlas/hotarIndex.js";
import { LEVELS } from "../atlas/resolve.js";
import { intervalOf, intervalsOverlap } from "../evidence/domain/validity.js";
import { fromJdn } from "../evidence/domain/fuzzyDate.js";
import { addDays, placeLabel } from "./importer.js";

const KIND = { village: "settlement", commune: "commune", district: "district", county: "county", region: "region", state: "country" };
const live = async (library) => (await library.places.listPlaces()).filter((p) => !p.mergedInto);

/** The places of the list by Hotar unit: by Hotar's id, then Wikidata's; a county, region or state also by its whole name. */
async function finder(library, reader, own = null) {
  const places = (await live(library)).filter((p) => p.id !== own), byName = new Map(), byEntry = new Map();
  // by the id as it is, before one that Hotar has since replaced
  for (const p of places) if (p.hotarId) { const id = reader.get(p.hotarId)?.id; if (id && (!byEntry.has(id) || p.hotarId === id)) byEntry.set(id, p); }
  for (const p of places) if (["county", "region", "country"].includes(p.kind) && !p.hotarId) for (const n of await library.places.namesOf(p.id)) {
    const k = `${p.kind}|${foldName(n.name)}`;
    byName.set(k, new Set([...(byName.get(k) ?? []), p]));
  }
  return (e) => {
    const kind = KIND[e.level], item = e.xref?.wikidata;
    // a town and its municipality are one item in Wikidata: a settlement of the list is never taken for a unit
    const found = byEntry.get(e.id) ?? (item ? places.find((p) => !p.hotarId && p.wikidataId === item && (p.kind === "settlement") === (kind === "settlement")) : null);
    if (found) return found;
    const named = byName.get(`${kind}|${foldName(unitName(e))}`);
    const one = named?.size === 1 ? [...named][0] : null;
    return one && !(item && one.wikidataId) ? one : null;               // two different Wikidata items are two units
  };
}

const sourceOf = (reader, ids, link) => {
  const list = ids.map(reader.source);
  return { title: `Hotar: ${list.map((s) => s.title).join("; ")}`, url: link, licence: [...new Set(list.map((s) => s.licence).filter(Boolean))].join("; ") || null };
};
/** A source as it is credited before anything is added: its title and its licence. */
const credit = (reader, id) => { const s = reader.source(id); return `${s.title}${s.licence ? ` · ${s.licence}` : ""}`; };
const CHOSEN = "the years were chosen by the researcher";
/** A parent that Hotar gave, with Hotar's own years. */
const fromHotar = (edge) => !!edge.source?.url?.startsWith(HOTAR_SITE) && !edge.source.title?.includes(CHOSEN);
/** The Hotar entry that a source's address leads to. */
const entryIn = (url) => /#place=([^&]+)/.exec(url ?? "")?.[1] ?? null;
const dayIn = (from) => (!from ? null : from.length === 4 ? `${from}-07-01` : from.length === 7 ? `${from}-15` : from);
const nameSig = (n) => `${n.name}|${n.language ?? ""}`;

/** @returns {Promise<{ placeId, hotarId, names: object[], rows: object[], existing: object[], possible: object[], taken: object }>} */
export async function planHotarHistory({ library, reader, placeId, hotarId }) {
  const entity = reader.get(hotarId);
  if (!entity) throw new Error("Hotar does not have this place");
  const find = await finder(library, reader, placeId);
  const placeOf = (id) => (id === entity.id ? placeId : find(reader.get(id))?.id ?? null);
  const edges = new Map(), existing = [];
  const edgesOf = async (id) => { if (!edges.has(id)) edges.set(id, (await library.places.parentEdgesOf(id)).filter((e) => e.hierarchy === "civil")); return edges.get(id); };
  const rowsOf = (id, prefix = "") => reader.history(id).map((r, i) => ({
    ...r, key: `${prefix}${i}`, childName: unitName(reader.get(r.child)), childPlaceId: placeOf(r.child), ...intervalOf(r.from, r.to),
    options: r.options.map((o) => ({ ...o, name: unitName(reader.get(o.id)), placeId: placeOf(o.id), titles: o.src.map((s) => credit(reader, s)), source: sourceOf(reader, o.src, hotarUrl(entity.id, dayIn(r.from ?? r.to))) })),
  }));
  /**
   * The parts of a parent from Hotar that Hotar no longer has, neither for this unit nor for the village it was filled from:
   * [] for anything it still has as possible, for what is not from Hotar, and for what the researcher decided to keep.
   */
  const unsaid = async (edge, child) => {
    if (edge.kept || !fromHotar(edge)) return [];
    const parent = reader.get((await library.places.getPlace(edge.parentId))?.hotarId), from = reader.get(entryIn(edge.source.url));
    if (!parent || !from) return [];
    const said = [...new Set([child, from.id])].flatMap((id) => [...reader.under(id, parent.id), ...reader.possible(id).filter((p) => p.id === parent.id)]).map((s) => intervalOf(s.from, s.to));
    // a list of today is dated anew with each edition: the days between two of them were not taken back
    const now = edge.validTo === null ? said.filter((s) => s.validTo === null) : [];
    return freeParts(edge, said).filter((p) => !now.some((s) => p.toDay + 1 === s.fromDay));
  };
  const rows = rowsOf(entity.id), widthOf = (id) => LEVELS.indexOf(reader.get(id).level);
  /**
   * Is a place above this row's unit in all the years that the row shares with a parent? Then the row says the same as that
   * parent, more exactly. The way there may change with the years: a commune that went from one county to another.
   */
  const leadsTo = (row, edge) => {
    const shared = (a, b) => freeParts(a, freeParts(a, [b]));
    const found = [], seen = new Set(), climb = (unit, spans) => {
      for (const r of rows) if (r.child === unit) for (const span of spans) {
        const id = defaultOption(r), parts = id ? shared(span, r) : [];
        if (!parts.length || seen.has(`${r.key}|${span.fromDay}|${span.toDay}`)) continue;
        seen.add(`${r.key}|${span.fromDay}|${span.toDay}`);
        if (r.options.find((o) => o.id === id).placeId === edge.parentId) found.push(...parts); else climb(id, parts);
      }
    };
    const span = shared(row, edge), option = defaultOption(row);
    if (option) climb(option, span);
    return !!option && span.every((s) => !freeParts(s, found).length);
  };
  // never added by itself: the source does not say when the change was. `above`: the units over it, needed once it is chosen
  const possible = reader.possible(entity.id).map((p, i) => ({
    ...p, ...intervalOf(p.from, p.to), key: `p${i}`, name: unitName(reader.get(p.id)), placeId: placeOf(p.id), titles: p.src.map((s) => credit(reader, s)),
    source: sourceOf(reader, p.src, hotarUrl(entity.id, dayIn(p.from ?? p.to))), above: rowsOf(p.id, `p${i}.`),
  }));
  /**
   * Your list has the more exact parent all through this row (a state, given for the village). The state is then above the
   * highest unit that Hotar has over that parent for these years: a village in a county and in a state makes the county's state.
   */
  const inside = (r, edge, parent) => {
    if (r.within) return;
    r.within = edge.id;
    let top = parent;
    for (const width = Math.min(...r.options.map((o) => widthOf(o.id))), done = new Set(); !done.has(top);) {
      done.add(top);
      const spans = [...reader.possible(top).map((p) => ({ ...intervalOf(p.from, p.to), id: p.id })), ...rows.filter((x) => x.child === top && x.options.length === 1).map((x) => ({ fromDay: x.fromDay, toDay: x.toDay, id: x.options[0].id }))];
      const up = new Set(spans.filter((p) => p.fromDay <= r.fromDay && p.toDay >= r.toDay && widthOf(p.id) < width).map((p) => p.id));
      if (up.size === 1) [top] = up;
    }
    if (!rows.some((x) => x.child === top && intervalsOverlap(x, r))) rows.push({ ...r, key: `w${rows.length}`, child: top, childName: unitName(reader.get(top)), childPlaceId: placeOf(top), within: undefined });
  };
  for (const child of [...new Set(rows.map((r) => r.child))]) {
    const mine = rows.filter((r) => r.child === child), id = mine[0].childPlaceId;
    if (!id) continue;
    // where Hotar's sources say that the parent possibly was the same, since they have it before and after
    const maybe = reader.possible(child).map((p) => ({ ...intervalOf(p.from, p.to), placeId: placeOf(p.id), id: p.id }));
    for (const edge of await edgesOf(id)) {
      const stale = await unsaid(edge, child), remains = freeParts(edge, stale);
      // "1950" that Hotar now dates September 1950 was not taken back, its beginning is only more exact
      const dated = stale.length === 1 && remains.length === 1 && /^\d{4}$/.test(edge.validFrom ?? "") && stale[0].fromDay === edge.fromDay && stale[0].toDay < intervalOf(edge.validFrom, edge.validFrom).toDay ? remains[0] : null;
      // Hotar now has the same parent for longer than when this one was filled (a day of a list became the years between
      // two lists), or with a more exact beginning: Hotar's period takes its place, if it can be added
      // (also when the list has the parent twice, because Hotar had two entries that it now counts as one)
      const unit = !edge.kept && fromHotar(edge) && edge.validFrom !== null ? reader.get((await library.places.getPlace(edge.parentId))?.hotarId)?.id : null, span = dated ?? edge;
      const longer = unit && (dated || !stale.length) && mine.find((r) => !r.today && r.options.length === 1 && r.options[0].id === unit && r.fromDay <= span.fromDay && r.toDay >= span.toDay && (dated || r.fromDay < edge.fromDay || r.toDay > edge.toDay || r.options[0].placeId !== edge.parentId));
      if (longer) { (longer.instead ??= []).push(edge); continue; }
      // what is left of it makes room for these more exact periods, as a parent does of which nothing is taken back
      const room = stale.length ? mine.filter((r) => !r.today && remains.some((p) => intervalsOverlap(r, p)) && remains.every((p) => !intervalsOverlap(r, p) || leadsTo(r, { ...p, parentId: edge.parentId }))) : [];
      if (stale.length) { existing.push({ ask: true, stale, remains, room, edge, child, childName: mine[0].childName, parentName: await placeLabel(library, edge.parentId, dayIn(stale[0].validFrom ?? stale[0].validTo)), start: null, action: "back" }); continue; }
      const agrees = maybe.filter((p) => p.placeId === edge.parentId);
      /** Only a wider unit (the state) in years for which Hotar finds this very parent possible: it is no other answer, only a less exact one. */
      const wider = (r) => agrees.some((p) => p.fromDay <= r.fromDay && p.toDay >= r.toDay && r.options.every((o) => widthOf(o.id) > widthOf(p.id)));
      const same = (r) => r.options.some((o) => o.placeId === edge.parentId);
      // the same thing already: the same parent over the whole period
      const have = mine.filter((r) => r.options.length === 1 && same(r) && edge.validFrom !== null && edge.fromDay <= r.fromDay && (r.today || r.toDay <= edge.toDay));
      for (const r of have) r.have = true;
      if (edge.validFrom !== null) for (const r of mine) if (!r.have && r.to !== null && edge.fromDay <= r.fromDay && edge.toDay >= r.toDay && wider(r)) inside(r, edge, agrees[0].id);
      const over = mine.filter((r) => !r.have && r.within !== edge.id && intervalsOverlap(r, edge));
      if (!over.length) continue;
      // an undated parent (Wikidata, GeoNames) hides the whole history: it is today's, so it is proposed to begin after it,
      // and after the years for which Hotar has another unit as possible
      const closed = [...mine, ...(child === entity.id ? possible : [])].filter((r) => r.to !== null), last = closed.length ? closed.reduce((a, b) => (b.toDay > a.toDay ? b : a)).to : null;
      const next = last && (last.length === 4 ? String(+last + 1) : addDays(last, 1));
      // but as far back as Hotar has this very parent, or finds it possible all the time from one of its lists to the next
      let since = null;
      const now = edge.validFrom === null ? mine.find((r) => r.to === null && same(r)) : null;
      if (now && agrees.length) for (const r of closed.filter((r) => !agrees.includes(r) && !(r.placeId && r.placeId === edge.parentId)).sort((a, b) => b.toDay - a.toDay)) {
        const next = since ?? now, sure = r.options && ((r.options.length === 1 && same(r)) || wider(r));
        if (sure && (r.toDay + 1 === next.fromDay || agrees.some((p) => p.fromDay <= r.toDay + 1 && p.toDay >= next.fromDay - 1))) { since = r; continue; }
        if (since && r.toDay >= since.fromDay) since = null;               // something else for a part of these years
        break;
      }
      const backed = !!since?.from;
      if (backed) for (const r of mine) if (r.fromDay >= since.fromDay && r.to !== null && !same(r) && wider(r)) inside(r, edge, agrees[0].id);
      const start = backed ? since.from : next && edge.validFrom === null && intervalOf(next).fromDay <= edge.toDay ? next : null;
      const open = mine.some((r) => r.to === null && !r.today && same(r));
      // a question only where Hotar says something else for the time (not the same parent, not merely today's)
      const ask = over.some((r) => !r.today && !same(r));
      // Hotar knows more than when this parent was added (or than you do): it can make room for those periods only. That is
      // proposed when nothing is lost: the parent came from Hotar, and is still above the more exact unit.
      const yields = ask && (edge.validFrom !== null || fromHotar(edge)), exact = yields && fromHotar(edge) && over.every((r) => r.today || same(r) || leadsTo(r, edge));
      // a parent of today without years, as Wikidata and GeoNames give it, for which Hotar has the years: nothing to choose
      const imported = edge.validFrom === null && edge.validTo === null && !edge.source && (await Promise.all([edge.childId, edge.parentId].map((p) => library.places.getPlace(p)))).every((p) => p?.wikidataId || p?.geonamesId);
      const current = mine.find((r) => r.to === null && same(r)), dates = imported && (backed || (open && mine.some((r) => r.toDay + 1 === current.fromDay)));
      existing.push({ ask, dates, edge, child, childName: mine[0].childName, parentName: await placeLabel(library, edge.parentId), start, backed, yields, action: exact ? "yield" : !ask || edge.validFrom !== null ? "keep" : open ? "remove" : start ? "start" : "keep" });
    }
  }
  const own = await library.places.namesOf(placeId), have = new Set(own.map(nameSig)), spoken = new Set(own.map((n) => n.language));
  const names0 = entity.names.map((n) => ({ name: n.name, language: n.lang ?? "", source: sourceOf(reader, n.src ?? [], hotarUrl(entity.id)), seen: reader.seen(entity.id, n) })), known = names0.filter((n) => have.has(nameSig(n)));
  // the names you have from Hotar: when they were seen, where that is not kept yet or Hotar knows more
  const seen = own.filter((o) => fromHotar(o)).flatMap((o) => { const n = known.find((k) => nameSig(k) === nameSig(o)); return n && String(n.seen) !== String(o.seen ?? []) ? [{ id: o.id, seen: n.seen, source: n.source }] : []; });
  const names = names0.filter((n) => !have.has(nameSig(n)))
    .map((n) => { const alt = spoken.has(n.language); spoken.add(n.language); return alt ? { ...n, alt } : n; });   // Hotar lists the main name of a language first
  // what the list has for the place and for the units over a possible one, so that a chosen period never overlaps it
  const taken = {};
  if (possible.length) for (const child of new Set([entity.id, ...possible.flatMap((p) => p.above.map((r) => r.child))])) {
    const id = placeOf(child);
    taken[child] = id ? await Promise.all((await edgesOf(id)).map(async (edge) => ({ edge, name: await placeLabel(library, edge.parentId) }))) : [];
  }
  // a village imported before Meridian took today's name first is called by an older one: to be put right, both from Hotar
  const mainName = entity.names.find((n) => n.lang === "ro"), called = own.find((n) => n.language === "ro" && !n.alt), right = own.find((n) => n.language === "ro" && n.name === mainName?.name);
  const rename = entity.level === "village" && called && mainName && called.name !== mainName.name && fromHotar(called) && (!right || fromHotar(right)) ? { from: called, to: right ?? null, name: mainName.name } : null;
  // names that Hotar gave and no longer has; the main name only when another one takes its place
  const dropped = own.filter((o) => {
    const from = !o.kept && fromHotar(o) ? reader.get(entryIn(o.source.url)) : null;
    return from && ![entity, from].some((e) => e.names.some((n) => nameSig({ name: n.name, language: n.lang ?? "" }) === nameSig(o))) && (o !== called || rename);
  });
  return { placeId, hotarId: entity.id, name: unitName(entity), names, rename, seen, dropped, rows, existing, possible, taken };
}

/** The option taken when nothing is chosen: the only one, or the one Hotar prefers with a written reason. */
const defaultOption = (row) => (row.options.length === 1 ? row.options[0].id : row.options.filter((o) => o.preferred).length === 1 ? row.options.find((o) => o.preferred).id : "");
export const choiceOf = (row, choices = {}) => choices[row.of ?? row.key] ?? defaultOption(row);
export const actionOf = (x, actions = {}) => actions[x.edge.id] ?? x.action;
/** What happens to a name that Hotar no longer has: "back" (taken back) or "hold" (kept as the researcher's own). */
export const nameActionOf = (n, actions = {}) => actions[n.id] ?? "back";

/** A day as a date for Meridian; the first or the last day of a year as the year. */
const dated = (day, end) => { const d = fromJdn(day), p = (n, w = 2) => String(n).padStart(w, "0"); return (end ? d.month === 12 && d.day === 31 : d.month === 1 && d.day === 1) ? p(d.year, 4) : `${p(d.year, 4)}-${p(d.month)}-${p(d.day)}`; };
/** The parts of a period that `taken` leaves free. Its own dates are kept as written where they are not cut. */
function freeParts(span, taken) {
  let parts = [{ validFrom: span.validFrom, validTo: span.validTo, fromDay: span.fromDay, toDay: span.toDay }];
  for (const t of taken) parts = parts.flatMap((p) => (!intervalsOverlap(p, t) ? [p] : [
    ...(p.fromDay < t.fromDay ? [{ ...p, toDay: t.fromDay - 1, validTo: dated(t.fromDay - 1, true) }] : []), ...(p.toDay > t.toDay ? [{ ...p, fromDay: t.toDay + 1, validFrom: dated(t.toDay + 1, false) }] : [])]));
  return parts.sort((a, b) => a.fromDay - b.fromDay);
}
/** The years chosen for a possible period, as an interval; throws a sentence for the reader when they cannot be used. */
function chosenYears(p, { from, to }) {
  const first = String(from ?? "").trim(), last = String(to ?? "").trim(), within = `Hotar gives ${p.from ?? "…"} – ${p.to ?? "…"}`;
  if (!first || !last) throw new Error("Give the first and the last year.");
  let span;
  try { span = intervalOf(first, last); } catch { throw new Error("Use years or dates, such as 1952 or 1952-09-27, the earlier one first."); }
  if (span.fromDay < p.fromDay || span.toDay > p.toDay) throw new Error(`Choose years within what the source allows: ${within}.`);
  return span;
}

/**
 * @param {object} plan     from planHotarHistory
 * @param {object} choices  { [row.key]: unit id | "" (leave the period empty) }
 * @param {object} actions  { [edge.id]: "keep" | "start" | "yield" (make room for Hotar's periods) | "remove",
 *   for what Hotar no longer has "back" (take it back) | "hold" (keep it, and do not ask again) }; a name's id: "back" | "hold"
 * @param {object} picks    { [possible.key]: { from, to } } the possible periods the researcher takes over, with their years
 * @returns {{ add, change, split, remove, empty, covered, blocked, picked }} rows (add: { row, option }) and existing parents;
 *   split: [{ x, parts }] what stays of a parent that makes room; back: the same for one that Hotar no longer has;
 *   instead: parents that a longer period of `add` replaces;
 *   disputed: [{ row, parts }] the years of `empty` for which the list has nothing either;
 *   dropped: names taken back; held: { edges, names } kept from now on;
 *   picked: { [possible.key]: { error } | { parts, by } } (by: what the list or Hotar surely has in the part left out)
 */
export function resolveHotarPlan(plan, choices = {}, actions = {}, picks = {}) {
  const out = { add: [], change: [], split: [], instead: [], remove: [], back: [], dropped: [], held: { edges: [], names: [] }, empty: [], disputed: [], covered: [], blocked: [], picked: {} }, stays = new Map();
  const yielding = new Map(), stay = (child, span, x) => stays.set(child, [...(stays.get(child) ?? []), { ...span, edgeId: x.edge.id, parentId: x.edge.parentId, parentName: x.parentName }]);
  for (const n of plan.dropped ?? []) (nameActionOf(n, actions) === "back" ? out.dropped : out.held.names).push(n);
  for (const x of plan.existing) {
    const action = actionOf(x, actions);
    if (action === "back") {
      out.back.push({ x, parts: x.remains });
      if (x.room.length) yielding.set(x.child, [...(yielding.get(x.child) ?? []), x]); else for (const p of x.remains) stay(x.child, p, x);
      continue;
    }
    if (action === "hold") out.held.edges.push(x);
    if (action === "yield") { yielding.set(x.child, [...(yielding.get(x.child) ?? []), x]); continue; }
    if (action === "remove") { out.remove.push(x); continue; }
    if (action === "start") out.change.push(x);
    stay(x.child, action === "start" ? intervalOf(x.start, x.edge.validTo) : x.edge, x);
  }
  /** The parents of a unit that make room: only for periods that will really be added, so that no year is left without one. */
  const makeRoom = (child) => {
    const solid = stays.get(child) ?? [], mine = plan.rows.filter((r) => r.child === child && !r.have && !r.today);
    for (const x of yielding.get(child) ?? []) {
      const back = out.back.find((b) => b.x === x), spans = back ? x.remains : [x.edge];
      const cuts = (back ? mine.filter((r) => x.room.includes(r)) : mine).filter((r) => { const o = r.options.find((k) => k.id === choiceOf(r, choices)); return o && r.within !== x.edge.id && o.placeId !== x.edge.parentId && spans.some((s) => intervalsOverlap(r, s)) && !solid.some((s) => intervalsOverlap(s, r)); });
      const parts = spans.flatMap((s) => freeParts(s, cuts));
      if (back) back.parts = parts; else if (cuts.length) out.split.push({ x, parts });
      for (const p of parts) stay(child, p, x);
    }
    yielding.delete(child);
  };
  const used = new Set([plan.hotarId]);                  // only the units that the choices lead to
  for (const row of plan.rows) {
    if (!used.has(row.child)) continue;
    if (yielding.has(row.child)) makeRoom(row.child);     // rows come lowest unit first: what leads here is known
    const option = row.options.find((o) => o.id === choiceOf(row, choices));
    if (!option) {
      out.empty.push(row);
      const parts = freeParts(row, stays.get(row.child) ?? []);          // none: chosen before
      if (parts.length) out.disputed.push({ row, parts });
      continue;
    }
    if (row.have) { used.add(option.id); out.covered.push(row); continue; }
    // years that become free by taking something back are filled, also when the rest of the period is there already
    const freed = row.today ? [] : out.back.filter(({ x }) => x.child === row.child).flatMap(({ x }) => x.stale).flatMap((s) => freeParts(s, freeParts(s, [row]))).flatMap((p) => freeParts(p, stays.get(row.child) ?? []));
    const clash = (stays.get(row.child) ?? []).find((s) => intervalsOverlap(s, row));
    if (!clash || clash.parentId === option.placeId) used.add(option.id);
    // `within`: your list has the more exact parent all through it (one with nothing else to ask is not in `existing`)
    if (!clash && row.within && !plan.existing.some((x) => x.edge.id === row.within)) out.covered.push(row);
    else if (!clash) { out.add.push({ row, option }); out.instead.push(...(row.instead ?? [])); }
    else if (freed.length) { used.add(option.id); freed.forEach((p, i) => out.add.push({ row: { ...row, ...p, key: `${row.key}/f${i}`, of: row.key, from: p.validFrom, to: p.validTo }, option })); }
    else if (row.today || clash.parentId === option.placeId || row.within === clash.edgeId) out.covered.push(row);
    else out.blocked.push({ row, by: clash.parentName });
  }
  // the possible periods taken over: never over what the list keeps or what Hotar is sure of
  const doing = new Map(plan.existing.map((x) => [x.edge.id, { x, action: actionOf(x, actions) }]));
  const parted = new Map([...out.split, ...out.back].map((s) => [s.x.edge.id, s.parts]));
  const taken = (child) => [
    ...(plan.taken?.[child] ?? []).flatMap(({ edge, name }) => { const d = doing.get(edge.id); if (parted.has(edge.id)) return parted.get(edge.id).map((p) => ({ ...p, name })); return d?.action === "remove" ? [] : [{ ...(d?.action === "start" ? intervalOf(d.x.start, edge.validTo) : edge), name }]; }),
    ...out.add.filter((a) => a.row.child === child).map((a) => ({ fromDay: a.row.fromDay, toDay: a.row.toDay, name: a.option.name }))];
  const add = (row, span, option, has) => freeParts(span, has).map((part, i) => {
    const one = { ...row, ...part, key: `${row.key}/${i}`, of: row.key, from: part.validFrom, to: part.validTo, chosen: true };
    out.add.push({ row: one, option });
    return one;
  });
  for (const p of plan.possible ?? []) {
    if (!picks[p.key]) continue;
    let span;
    try { span = chosenYears(p, picks[p.key]); } catch (e) { out.picked[p.key] = { error: e.message }; continue; }
    const has = taken(plan.hotarId), option = { id: p.id, name: p.name, placeId: p.placeId, titles: p.titles, source: { ...p.source, title: `${p.source.title}; ${CHOSEN}, the source allows ${p.from ?? "…"} – ${p.to ?? "…"}` } };
    const parts = add({ key: p.key, child: plan.hotarId, childName: plan.name, options: [option] }, span, option, has);
    out.picked[p.key] = { parts, by: [...new Set(has.filter((t) => intervalsOverlap(t, span)).map((t) => t.name))] };
    if (!parts.length) continue;
    const reached = new Set([p.id]);
    for (const row of p.above) {
      if (row.today || !reached.has(row.child) || !intervalsOverlap(row, span)) continue;
      const over = row.options.find((o) => o.id === choiceOf(row, choices));
      if (!over) { out.empty.push({ ...row, chosen: true }); continue; }
      reached.add(over.id);
      add(row, row, over, taken(row.child));
    }
  }
  return out;
}

/** Write a plan with the choices made on it. @returns {Promise<{ added, changed, removed, created, names, failed: string[] }>} */
export async function applyHotarHistory({ library, reader, plan, choices = {}, actions = {}, picks = {} }) {
  const todo = resolveHotarPlan(plan, choices, actions, picks), report = { added: 0, changed: 0, removed: 0, created: 0, names: 0, back: 0, failed: [] };
  const made = new Map([[plan.hotarId, plan.placeId]]), find = await finder(library, reader, plan.placeId);
  const items = new Set((await live(library)).map((p) => p.wikidataId).filter(Boolean));
  const ensure = async (id) => {
    if (made.has(id)) return made.get(id);
    const e = reader.get(id);
    let place = find(e);
    if (place) { if (place.hotarId !== e.id) await library.places.updatePlace(place.id, { hotarId: e.id }); }
    else {
      place = await library.places.createPlace({ kind: KIND[e.level], hotarId: e.id, wikidataId: items.has(e.xref?.wikidata) ? null : e.xref?.wikidata ?? null });
      report.created++;
      // "județul Cluj", not "Cluj": the whole name takes the place of the short one it is made of
      const whole = unitName(e), main = e.names.find((n) => whole === n.name) ?? e.names.find((n) => n.lang === "ro") ?? e.names[0], langs = new Set();
      for (const n of [{ ...main, name: whole, lang: main.name === whole ? main.lang : "ro" }, ...e.names.filter((n) => n !== main)]) { const alt = langs.has(n.lang); langs.add(n.lang); await library.places.addName({ placeId: place.id, name: n.name, language: n.lang ?? "", alt, seen: reader.seen(e.id, n.name === whole ? main : n), source: n.src?.length ? sourceOf(reader, n.src, hotarUrl(e.id)) : { title: "Hotar", url: hotarUrl(e.id), licence: null } }); }
    }
    made.set(id, place.id);
    return place.id;
  };
  for (const x of todo.remove) { await library.places.removeParent(x.edge.id); report.removed++; }
  for (const x of todo.change) { await library.places.updateParent(x.edge.id, { validFrom: x.start }); report.changed++; }
  for (const edge of todo.instead) await library.places.removeParent(edge.id);
  for (const x of todo.held.edges) await library.places.updateParent(x.edge.id, { kept: true });
  for (const n of todo.held.names) await library.places.updateName(n.id, { kept: true });
  for (const { x: { edge, stale }, parts: [first, ...rest] } of [...todo.back, ...todo.split]) {
    if (first) await library.places.updateParent(edge.id, { validFrom: first.validFrom, validTo: first.validTo }); else await library.places.removeParent(edge.id);
    for (const p of rest) await library.places.addParent({ childId: edge.childId, parentId: edge.parentId, validFrom: p.validFrom, validTo: p.validTo, source: edge.source ?? null });
    if (stale) report.back++; else report.changed++;
  }
  await library.places.updatePlace(plan.placeId, { hotarId: plan.hotarId });
  for (const n of plan.names) { await library.places.addName({ placeId: plan.placeId, ...n, alt: n.alt && !(n.name === plan.rename?.name && n.language === "ro") }); report.names++; }
  for (const n of plan.seen ?? []) await library.places.updateName(n.id, { seen: n.seen, source: n.source });
  if (plan.rename) { await library.places.updateName(plan.rename.from.id, { alt: true }); if (plan.rename.to) await library.places.updateName(plan.rename.to.id, { alt: false }); report.renamed = plan.rename.name; }
  for (const n of todo.dropped) { await library.places.removeName(n.id); report.back++; }
  for (const { row, option } of todo.add) {
    const childId = await ensure(row.child), parentId = await ensure(option.id);
    try { await library.places.addParent({ childId, parentId, validFrom: row.from, validTo: row.to, source: option.source }); report.added++; }
    catch (e) { report.failed.push(`${row.childName} under ${option.name}: ${e.message}`); }
  }
  return report;
}

/**
 * Import a village found in Hotar. A new place gets its whole history, but for the periods on which the sources
 * disagree; one that is already in the list is only tied to Hotar and gets the names it lacks (its parents: Fill history).
 */
export async function importFromHotar({ library, reader, hotarId }) {
  const e = reader.get(hotarId);
  if (!e) throw new Error("Hotar does not have this place");
  const places = await live(library), item = e.xref?.wikidata;
  let place = places.find((p) => p.hotarId === e.id) ?? places.find((p) => p.hotarId && reader.get(p.hotarId)?.id === e.id) ?? (item ? places.find((p) => !p.hotarId && p.wikidataId === item) : null);
  const fresh = !place;
  if (fresh) place = await library.places.createPlace({ kind: KIND[e.level], hotarId: e.id, wikidataId: item ?? null, coordinates: e.coord ? { lat: e.coord[0], lon: e.coord[1] } : null });
  const plan = await planHotarHistory({ library, reader, placeId: place.id, hotarId: e.id });
  const report = await applyHotarHistory({ library, reader, plan: fresh ? plan : { ...plan, rows: [], existing: [], possible: [], rename: null, dropped: [] }, actions: Object.fromEntries(plan.existing.map((x) => [x.edge.id, "keep"])) });
  const left = fresh ? resolveHotarPlan(plan, {}, Object.fromEntries(plan.existing.map((x) => [x.edge.id, "keep"]))) : null;
  return Object.assign(await library.places.getPlace(place.id), { report: { ...report, fresh, empty: left?.empty.length ?? 0, blocked: left?.blocked.length ?? 0 } });
}

/**
 * Tie the places of the list to the entries that Hotar says took the place of theirs (or that theirs is now joined with).
 * Only the id is written: nothing you see of a place changes. Two places that lead to one entry are left as they are.
 * @returns {Promise<{ followed: number, doubled: { placeId, otherId }[] }>}
 */
export async function followHotar({ library, reader }) {
  const out = { followed: 0, doubled: [] }, tied = (await live(library)).filter((p) => p.hotarId), holder = new Map();
  for (const p of tied) if (reader.get(p.hotarId)?.id === p.hotarId && !holder.has(p.hotarId)) holder.set(p.hotarId, p.id);
  for (const p of tied) {
    const id = reader.get(p.hotarId)?.id;
    if (!id || holder.get(id) === p.id) continue;
    if (holder.has(id)) { out.doubled.push({ placeId: p.id, otherId: holder.get(id) }); continue; }
    holder.set(id, p.id);
    await library.places.updatePlace(p.id, { hotarId: id });
    out.followed++;
  }
  return out;
}

/** The one choice that the researcher can make for many places together (`back` of updateFromHotar). */
export const TAKE_BACK = "whether to take back what Hotar no longer says";
/** Not in the way of the other years: these stay empty until the researcher chooses, as for a village new in the list. */
export const DISAGREE = "the sources disagree on some years";
/** May "Update all" fill a place with these choices left (choicesLeft)? `back`: the researcher agreed to take back. */
export const together = (choices, back = false) => choices.every((c) => c === DISAGREE || (back && c === TAKE_BACK));
/**
 * What the researcher would have to choose in a plan, or [] when it only adds to what is there. `together` says which of it
 * keeps a place out of "Update all".
 * A parent of today that Wikidata or GeoNames gave without years gets those that Hotar has for it, so that no recent year is
 * left without one. A period that Hotar gave earlier may make room for its more exact ones, as long as nothing is lost (action "yield").
 */
export function choicesLeft(plan, todo = resolveHotarPlan(plan)) {
  const settled = (x) => x.dates && ["start", "remove"].includes(actionOf(x));
  return [
    plan.rename && `its main name would become ${plan.rename.name}`,
    (todo.blocked.length > 0 || [...todo.change, ...todo.remove, ...plan.existing.filter((x) => x.ask && !x.stale && actionOf(x) !== "yield")].some((x) => !settled(x))) && "your list has something else for some of the years",
    todo.empty.length > 0 && DISAGREE,
    (todo.back.length > 0 || todo.dropped.length > 0) && TAKE_BACK,
  ].filter(Boolean);
}

/**
 * The Hotar entry of a place: the one it is tied to, or for one that was never filled the one that is surely it (the same
 * Wikidata item), unless another place of the list has it. `among`: what Hotar has by its names only, for the researcher to say.
 */
async function entryOf({ library, reader, place, tied }) {
  if (place.hotarId) return { id: reader.get(place.hotarId)?.id ?? null, fresh: false, among: 0 };
  const names = (await library.places.namesOf(place.id)).map((n) => n.name), m = reader.match({ wikidataId: place.wikidataId, kind: place.kind, names, coordinates: place.coordinates });
  return m.sure && !tied.has(m.found[0].id) ? { id: m.found[0].id, fresh: true, among: 0 } : { id: null, fresh: true, among: m.found.length };
}
const tiedOf = (places, reader) => new Set(places.filter((p) => p.hotarId).map((p) => reader.get(p.hotarId)?.id ?? p.hotarId));

/**
 * Fill many places from Hotar, after the researcher confirmed the summary. Each is looked at again just before it is
 * written, since an earlier one may have changed the units they share; one with something to choose is left alone, but for
 * years on which the sources disagree: those stay empty, and the others are filled (`open`: at how many places).
 * Stopping leaves the places done so far complete. `undo`: for library.places.undoChanges.
 * `back`: the researcher agreed to take back, at all of these places, what Hotar no longer says.
 * @returns {Promise<{ updated: string[], left: number, open: number, back: number, added: number, changed: number, names: number, failed: string[], undo: object[] }>}
 */
export async function updateFromHotar({ library, reader, ids, back = false, onProgress = () => {}, stopped = () => false }) {
  const out = { updated: [], left: 0, open: 0, back: 0, added: 0, changed: 0, names: 0, failed: [], undo: [] }, before = await library.places.captureList();
  for (const [i, id] of ids.entries()) {
    if (stopped()) break;
    onProgress(i, ids.length); await new Promise((done) => setTimeout(done));      // the page stays usable
    const place = await library.places.getPlace(id), entry = place && !place.mergedInto ? await entryOf({ library, reader, place, tied: tiedOf(await live(library), reader) }) : null;
    if (!entry?.id) { out.left++; continue; }
    const plan = await planHotarHistory({ library, reader, placeId: id, hotarId: entry.id });
    const todo = resolveHotarPlan(plan);
    if (!together(choicesLeft(plan, todo), back)) { out.left++; continue; }
    let r;
    try { r = await applyHotarHistory({ library, reader, plan }); }
    catch (e) { out.failed.push(`${plan.name}: ${e.message}`); break; }              // such as a full disk: the next would fail too
    out.updated.push(id); out.open += todo.disputed.length > 0; out.back += r.back; out.added += r.added; out.changed += r.changed; out.names += r.names; out.failed.push(...r.failed);
  }
  out.undo = await library.places.changesSince(before);
  return out;
}

/**
 * What Hotar has now that the places tied to it do not, and what it has for villages never filled from it: nothing is written. Counted as Fill history would propose it.
 * @param {{ ids?: string[], onProgress?: (done: number, of: number) => void, stopped?: () => boolean }} o  ids: only these places
 * @returns {Promise<{ checked: number, news: { back: { from, to, name }[], placeId, fresh: boolean, parents, names, rename, periods: { from, to, name }[], choices: string[], adds: string[], cuts: string[], dated: string[] }[], kept: { placeId, periods }[], open: { placeId, disputed }[], gone: { placeId }[], unsure: { placeId }[], unknown: number }>}
 *   fresh: never filled before; unsure: never filled, and Hotar has it by its name only; unknown: how many Hotar does not have;
 *   gone: Hotar no longer has the entry it was tied to;
 *   choices: what is left to choose (choicesLeft); disputed: the years on which the sources disagree and your list has nothing;
 *   open: places with such years and nothing to add; adds, cuts, dated: what it adds, which parents make room and which of today's get years, to count
 *   what several places share once;
 *   news: has something to add or to put right; kept: Hotar has something else for years that your list keeps, and nothing to add
 */
export async function hotarNews({ library, reader, ids = null, onProgress = () => {}, stopped = () => false }) {
  const only = ids && new Set(ids), out = { checked: 0, news: [], kept: [], open: [], gone: [], unsure: [], unknown: 0 };
  const all = await live(library), tied = tiedOf(all, reader), places = all.filter((p) => p.kind === "settlement" && (!only || only.has(p.id)));
  for (const [i, place] of places.entries()) {
    if (stopped()) break;
    if (i % 10 === 0) { onProgress(i, places.length); await new Promise((done) => setTimeout(done)); }   // the page stays usable
    const entry = await entryOf({ library, reader, place, tied });
    if (!entry.id && entry.fresh) { out.checked++; if (entry.among) out.unsure.push({ placeId: place.id }); else out.unknown++; continue; }
    if (!entry.id) { out.checked++; out.gone.push({ placeId: place.id, into: reader.partOf(place.hotarId).map((x) => x.name) }); continue; }
    const plan = await planHotarHistory({ library, reader, placeId: place.id, hotarId: entry.id }), todo = resolveHotarPlan(plan);
    const own = (rows) => rows.filter((r) => r.row.child === plan.hotarId), said = ({ row, option }) => ({ from: row.from, to: row.to, name: (option ?? row.options[0]).name });
    const blocked = own(todo.blocked).map(said), units = (row) => `${row.child === plan.hotarId ? "" : `${row.childName} under `}${row.options.map((o) => o.name).join(" or ")}`;
    const disputed = todo.disputed.flatMap(({ row, parts }) => parts.map((p) => ({ from: p.validFrom, to: p.validTo, name: units(row) })));
    out.checked++;
    const back = [...todo.back.flatMap(({ x }) => x.stale.map((s) => ({ from: s.validFrom, to: s.validTo, name: `${x.child === plan.hotarId ? "" : `${x.childName} under `}${x.parentName}` }))), ...todo.dropped.map((n) => ({ name: `the name ${n.name}` }))];
    if (todo.add.length || plan.names.length || plan.rename || back.length) out.news.push({ back, disputed, placeId: place.id, fresh: entry.fresh, parents: todo.add.length, names: plan.names.length, rename: plan.rename?.name ?? null, periods: own(todo.add).map(said), choices: choicesLeft(plan, todo), adds: todo.add.map(({ row, option }) => `${row.child}|${row.from}|${row.to}|${option.id}`), cuts: todo.split.map((s) => s.x.edge.id), dated: [...todo.change, ...todo.remove].filter((x) => x.dates).map((x) => x.edge.id) });
    else {
      if (blocked.length) out.kept.push({ placeId: place.id, periods: blocked });
      if (disputed.length) out.open.push({ placeId: place.id, disputed });
    }
  }
  return out;
}
