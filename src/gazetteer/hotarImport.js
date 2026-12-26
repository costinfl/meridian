// Filling a place's history from Hotar (docs/adr/0009-place-history-via-hotar.md). USER ACTION.
//   planHotarHistory     what Hotar knows about a place and the units above it, beside what your list has: nothing written
//   resolveHotarPlan     pure: what will be added, changed, removed and left out, for the choices made on the plan
//   applyHotarHistory    writes that, after the researcher confirms
// Meridian allows one civil parent at a time, so nothing is replaced silently and no disagreement is decided here: a
// period for which Hotar has several units stays empty until one is chosen.
import { foldName, hotarUrl, unitName } from "../atlas/hotarIndex.js";
import { intervalOf, intervalsOverlap } from "../evidence/domain/validity.js";
import { addDays, placeLabel } from "./importer.js";

const KIND = { village: "settlement", commune: "commune", district: "district", county: "county", region: "region", state: "country" };
const live = async (library) => (await library.places.listPlaces()).filter((p) => !p.mergedInto);

/** The places of the list by Hotar unit: by Hotar's id, then Wikidata's; a county, region or state also by its whole name. */
async function finder(library, own = null) {
  const places = (await live(library)).filter((p) => p.id !== own), byName = new Map();
  for (const p of places) if (["county", "region", "country"].includes(p.kind) && !p.hotarId) for (const n of await library.places.namesOf(p.id)) {
    const k = `${p.kind}|${foldName(n.name)}`;
    byName.set(k, new Set([...(byName.get(k) ?? []), p]));
  }
  return (e) => {
    const kind = KIND[e.level], item = e.xref?.wikidata;
    // a town and its municipality are one item in Wikidata: a settlement of the list is never taken for a unit
    const found = places.find((p) => p.hotarId === e.id) ?? (item ? places.find((p) => !p.hotarId && p.wikidataId === item && (p.kind === "settlement") === (kind === "settlement")) : null);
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
const dayIn = (from) => (!from ? null : from.length === 4 ? `${from}-07-01` : from.length === 7 ? `${from}-15` : from);
const nameSig = (n) => `${n.name}|${n.language ?? ""}`;

/** @returns {Promise<{ placeId, hotarId, names: object[], rows: object[], existing: object[], possible: object[] }>} */
export async function planHotarHistory({ library, reader, placeId, hotarId }) {
  const entity = reader.get(hotarId);
  if (!entity) throw new Error("Hotar does not have this place");
  const find = await finder(library, placeId);
  const placeOf = (id) => (id === entity.id ? placeId : find(reader.get(id))?.id ?? null);
  const edges = new Map(), existing = [];
  const rows = reader.history(entity.id).map((r, i) => ({
    ...r, key: String(i), childName: unitName(reader.get(r.child)), childPlaceId: placeOf(r.child), ...intervalOf(r.from, r.to),
    options: r.options.map((o) => ({ ...o, name: unitName(reader.get(o.id)), placeId: placeOf(o.id), titles: o.src.map((s) => credit(reader, s)), source: sourceOf(reader, o.src, hotarUrl(entity.id, dayIn(r.from ?? r.to))) })),
  }));
  // shown, never added: the source does not say when the change was
  const possible = reader.possible(entity.id).map((p) => ({ ...p, name: unitName(reader.get(p.id)), titles: p.src.map((s) => credit(reader, s)) }));
  for (const child of [...new Set(rows.map((r) => r.child))]) {
    const mine = rows.filter((r) => r.child === child), id = mine[0].childPlaceId;
    if (!id) continue;
    if (!edges.has(id)) edges.set(id, (await library.places.parentEdgesOf(id)).filter((e) => e.hierarchy === "civil"));
    for (const edge of edges.get(id)) {
      const same = (r) => r.options.some((o) => o.placeId === edge.parentId);
      // the same thing already: the same parent over the whole period
      const have = mine.filter((r) => r.options.length === 1 && same(r) && edge.validFrom !== null && edge.fromDay <= r.fromDay && (r.today || r.toDay <= edge.toDay));
      for (const r of have) r.have = true;
      const over = mine.filter((r) => !r.have && intervalsOverlap(r, edge));
      if (!over.length) continue;
      // an undated parent (Wikidata, GeoNames) hides the whole history: it is today's, so it is proposed to begin after it,
      // and after the years for which Hotar has another unit as possible
      const closed = [...mine, ...(child === entity.id ? possible.map((p) => ({ ...p, ...intervalOf(p.from, p.to) })) : [])].filter((r) => r.to !== null), last = closed.length ? closed.reduce((a, b) => (b.toDay > a.toDay ? b : a)).to : null;
      const next = last && (last.length === 4 ? String(+last + 1) : addDays(last, 1));
      const start = next && edge.validFrom === null && intervalOf(next).fromDay <= edge.toDay ? next : null;
      const open = mine.some((r) => r.to === null && !r.today && same(r));
      // a question only where Hotar says something else for the time (not the same parent, not merely today's)
      const ask = over.some((r) => !r.today && !same(r));
      existing.push({ ask, edge, child, childName: mine[0].childName, parentName: await placeLabel(library, edge.parentId), start, action: !ask || edge.validFrom !== null ? "keep" : open ? "remove" : start ? "start" : "keep" });
    }
  }
  const own = await library.places.namesOf(placeId), have = new Set(own.map(nameSig)), spoken = new Set(own.map((n) => n.language));
  const names = entity.names.map((n) => ({ name: n.name, language: n.lang ?? "", source: sourceOf(reader, n.src ?? [], hotarUrl(entity.id)) })).filter((n) => !have.has(nameSig(n)))
    .map((n) => { const alt = spoken.has(n.language); spoken.add(n.language); return alt ? { ...n, alt } : n; });   // Hotar lists the main name of a language first
  return { placeId, hotarId: entity.id, names, rows, existing, possible };
}

/** The option taken when nothing is chosen: the only one, or the one Hotar prefers with a written reason. */
const defaultOption = (row) => (row.options.length === 1 ? row.options[0].id : row.options.filter((o) => o.preferred).length === 1 ? row.options.find((o) => o.preferred).id : "");
export const choiceOf = (row, choices = {}) => choices[row.key] ?? defaultOption(row);
export const actionOf = (x, actions = {}) => actions[x.edge.id] ?? x.action;

/**
 * @param {object} plan     from planHotarHistory
 * @param {object} choices  { [row.key]: unit id | "" (leave the period empty) }
 * @param {object} actions  { [edge.id]: "keep" | "start" | "remove" }
 * @returns {{ add, change, remove, empty, covered, blocked }} rows (add: { row, option }) and existing parents
 */
export function resolveHotarPlan(plan, choices = {}, actions = {}) {
  const out = { add: [], change: [], remove: [], empty: [], covered: [], blocked: [] }, stays = new Map();
  for (const x of plan.existing) {
    const action = actionOf(x, actions);
    if (action === "remove") { out.remove.push(x); continue; }
    if (action === "start") out.change.push(x);
    const span = action === "start" ? intervalOf(x.start, x.edge.validTo) : x.edge;
    stays.set(x.child, [...(stays.get(x.child) ?? []), { ...span, parentId: x.edge.parentId, parentName: x.parentName }]);
  }
  const used = new Set([plan.hotarId]);                  // only the units that the choices lead to
  for (const row of plan.rows) {
    if (!used.has(row.child)) continue;
    const option = row.options.find((o) => o.id === choiceOf(row, choices));
    if (!option) { out.empty.push(row); continue; }
    if (row.have) { used.add(option.id); out.covered.push(row); continue; }
    const clash = (stays.get(row.child) ?? []).find((s) => intervalsOverlap(s, row));
    if (!clash || clash.parentId === option.placeId) used.add(option.id);
    if (!clash) out.add.push({ row, option });
    else if (row.today || clash.parentId === option.placeId) out.covered.push(row);
    else out.blocked.push({ row, by: clash.parentName });
  }
  return out;
}

/** Write a plan with the choices made on it. @returns {Promise<{ added, changed, removed, created, names, failed: string[] }>} */
export async function applyHotarHistory({ library, reader, plan, choices = {}, actions = {} }) {
  const todo = resolveHotarPlan(plan, choices, actions), report = { added: 0, changed: 0, removed: 0, created: 0, names: 0, failed: [] };
  const made = new Map([[plan.hotarId, plan.placeId]]), find = await finder(library, plan.placeId);
  const items = new Set((await live(library)).map((p) => p.wikidataId).filter(Boolean));
  const ensure = async (id) => {
    if (made.has(id)) return made.get(id);
    const e = reader.get(id);
    let place = find(e);
    if (place) { if (!place.hotarId) await library.places.updatePlace(place.id, { hotarId: e.id }); }
    else {
      place = await library.places.createPlace({ kind: KIND[e.level], hotarId: e.id, wikidataId: items.has(e.xref?.wikidata) ? null : e.xref?.wikidata ?? null });
      report.created++;
      // "județul Cluj", not "Cluj": the whole name takes the place of the short one it is made of
      const whole = unitName(e), main = e.names.find((n) => whole === n.name) ?? e.names.find((n) => n.lang === "ro") ?? e.names[0], langs = new Set();
      for (const n of [{ ...main, name: whole, lang: main.name === whole ? main.lang : "ro" }, ...e.names.filter((n) => n !== main)]) { const alt = langs.has(n.lang); langs.add(n.lang); await library.places.addName({ placeId: place.id, name: n.name, language: n.lang ?? "", alt, source: n.src?.length ? sourceOf(reader, n.src, hotarUrl(e.id)) : { title: "Hotar", url: hotarUrl(e.id), licence: null } }); }
    }
    made.set(id, place.id);
    return place.id;
  };
  for (const x of todo.remove) { await library.places.removeParent(x.edge.id); report.removed++; }
  for (const x of todo.change) { await library.places.updateParent(x.edge.id, { validFrom: x.start }); report.changed++; }
  await library.places.updatePlace(plan.placeId, { hotarId: plan.hotarId });
  for (const n of plan.names) { await library.places.addName({ placeId: plan.placeId, ...n }); report.names++; }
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
  let place = places.find((p) => p.hotarId === e.id) ?? (item ? places.find((p) => !p.hotarId && p.wikidataId === item) : null);
  const fresh = !place;
  if (fresh) place = await library.places.createPlace({ kind: KIND[e.level], hotarId: e.id, wikidataId: item ?? null, coordinates: e.coord ? { lat: e.coord[0], lon: e.coord[1] } : null });
  const plan = await planHotarHistory({ library, reader, placeId: place.id, hotarId: e.id });
  const report = await applyHotarHistory({ library, reader, plan: fresh ? plan : { ...plan, rows: [], existing: [] }, actions: Object.fromEntries(plan.existing.map((x) => [x.edge.id, "keep"])) });
  const left = fresh ? resolveHotarPlan(plan, {}, Object.fromEntries(plan.existing.map((x) => [x.edge.id, "keep"]))) : null;
  return Object.assign(await library.places.getPlace(place.id), { report: { ...report, fresh, empty: left?.empty.length ?? 0, blocked: left?.blocked.length ?? 0 } });
}
