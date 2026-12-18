// Linking places as written to gazetteer places (G2). Meridian suggests; you confirm (reviewer decision).
//   - a record or persona place ("Craiova", "com. Săhăteni") is linked by a USER ACTION that supersedes its place
//     assertion with the same text and `normalizedValue: { placeId }` (history kept, I1);
//   - a place of the tree (birth, death, life events, roles, groups) is linked per folded text in
//     project.settings.placeLinks ({ [key]: placeId | "none" }), shared with the context lanes.
import { PLACE_PROPERTIES, linkedPlaceId, placeNameCore } from "../evidence/domain/placeLink.js";
import { searchKey } from "../evidence/domain/normalize.js";
import { placeKey } from "../context/residence.js";
import { fromJdn, isoOf } from "../evidence/domain/fuzzyDate.js";

/** The key of a place text: folded, first part before a comma ("Cluj, Transilvania" → "cluj"); "" for a placeholder
 * such as "unknown" (as the context lanes). */
export const placeTextKey = (text) => placeKey(text);
export const cleanPlaceText = (text) => placeNameCore(placeTextKey(text));

/**
 * Every place text of the library and the project, grouped by key: [{ key, text, occurrences, linked, unlinked }].
 * occurrence: { kind: "record", assertionId, property, text, subjectId, recordId, sourceId, when (ISO|null), status, placeId }
 *           | { kind: "tree", personId, field, text, year }
 */
export function collectPlaceTexts(snapshot, project = null) {
  const decisionOf = new Map(snapshot.decisions.map((d) => [d.assertionId, d.status]));
  const superseded = new Set(snapshot.assertions.map((a) => a.supersedesId).filter(Boolean));
  const records = new Map(snapshot.records.map((r) => [r.id, r]));
  const personaRecord = new Map(snapshot.personas.map((p) => [p.id, p.recordId]));
  const regions = new Map(snapshot.regions.map((r) => [r.id, r])), pages = new Map(snapshot.pages.map((p) => [p.id, p])), copies = new Map(snapshot.copies.map((c) => [c.id, c]));
  const sourceOfRecord = (rec) => { const reg = regions.get(rec?.regionIds?.[0]); const page = reg ? pages.get(reg.pageId) : null; return page ? copies.get(page.copyId)?.sourceId ?? null : null; };
  const groups = new Map();
  const add = (o) => {
    const key = placeTextKey(o.text);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, { key, spellings: new Map(), occurrences: [] });
    const g = groups.get(key);
    g.occurrences.push(o);
    g.spellings.set(o.text, (g.spellings.get(o.text) ?? 0) + 1);
  };
  for (const a of snapshot.assertions) {
    if (!PLACE_PROPERTIES.includes(a.property) || superseded.has(a.id)) continue;
    const status = decisionOf.get(a.id) ?? a.status;
    if (status === "rejected" || !String(a.originalValue ?? "").trim()) continue;
    const recordId = records.has(a.subjectId) ? a.subjectId : personaRecord.get(a.subjectId) ?? null;
    const rec = records.get(recordId);
    const when = Number.isInteger(rec?.event?.earliestDay) ? isoOf(fromJdn(rec.event.earliestDay, rec.event.calendar ?? "gregorian")) : null;
    add({ kind: "record", assertionId: a.id, property: a.property, text: a.originalValue.trim(), subjectId: a.subjectId, recordId, sourceId: a.citation?.sourceId ?? sourceOfRecord(rec), when, status, placeId: linkedPlaceId(a) });
  }
  for (const p of project?.people ?? []) {
    if (p.birth?.place) add({ kind: "tree", personId: p.id, field: "birth", text: p.birth.place.trim(), year: p.birth.year ?? null });
    if (p.death?.place) add({ kind: "tree", personId: p.id, field: "death", text: p.death.place.trim(), year: p.death.year ?? null });
    for (const [field, list] of [["event", p.events], ["role", p.periods], ["group", p.groups]]) for (const x of list ?? []) if (x.place) add({ kind: "tree", personId: p.id, field, itemId: x.id, text: x.place.trim(), year: x.year ?? x.start ?? null });
  }
  const links = project?.settings?.placeLinks ?? {};
  return [...groups.values()].map((g) => {
    const text = [...g.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const treeLink = links[g.key];
    const treeAuto = !!project?.settings?.placeLinkAuto?.[g.key];   // found by the context lanes: a suggestion
    const linked = g.occurrences.filter((o) => (o.kind === "record" ? !!o.placeId : treeLink && treeLink !== "none" && !treeAuto)).length;
    const skipped = treeLink === "none" || (project?.settings?.placeSkips ?? []).includes(g.key);
    return { key: g.key, text, spellings: [...g.spellings.keys()], occurrences: g.occurrences, linked, unlinked: g.occurrences.length - linked, skipped, treeLink: treeLink ?? null, treeAuto };
  }).sort((a, b) => b.unlinked - a.unlinked || a.text.localeCompare(b.text));
}

/**
 * Gazetteer places that may be this text: by name at the dates it was written (and at any time, scored lower), with a
 * bonus when the place sits under the places already linked from the same source (one register, one county).
 * @returns {Promise<{ placeId, score, why: string[] }[]>} best first
 */
export async function suggestPlaces(library, group, { linkedBySource = new Map() } = {}) {
  const name = cleanPlaceText(group.text);
  if (!name) return [];
  const whens = group.occurrences.map((o) => o.when ?? (o.year ? `${o.year}-07-01` : null)).filter(Boolean).sort();
  const when = whens[Math.floor(whens.length / 2)] ?? null;
  const atTime = when ? new Set((await library.places.findByName(name, when)).map((p) => p.id)) : new Set();
  const ever = (await library.places.findByName(name)).filter((p) => !p.mergedInto);
  const sources = new Set(group.occurrences.map((o) => o.sourceId).filter(Boolean));
  const near = new Set();
  for (const s of sources) for (const id of linkedBySource.get(s) ?? []) {
    near.add(id);
    for (const a of await library.places.ancestorsAt(id, when ?? new Date().toISOString().slice(0, 10)).catch(() => [])) near.add(a.id);
  }
  const out = [];
  for (const p of ever) {
    const why = [], up = await library.places.ancestorsAt(p.id, when ?? new Date().toISOString().slice(0, 10)).catch(() => []);
    let score = 0.4;
    if (atTime.has(p.id)) { score += 0.3; why.push(when ? `named so in ${when.slice(0, 4)}` : "name"); } else why.push("an earlier or later name");
    if (p.kind === "settlement" || p.kind === "commune") { score += 0.1; why.push(p.kind); }
    if (up.some((a) => near.has(a.id)) || near.has(p.id)) { score += 0.2; why.push("same area as other places of this source"); }
    out.push({ placeId: p.id, score: Math.round(score * 100) / 100, why });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Places already linked, by source: Map sourceId → [placeId] (for suggestions). */
export function linkedPlacesBySource(groups) {
  const m = new Map();
  for (const g of groups) for (const o of g.occurrences) if (o.kind === "record" && o.placeId && o.sourceId) {
    if (!m.has(o.sourceId)) m.set(o.sourceId, new Set());
    m.get(o.sourceId).add(o.placeId);
  }
  return new Map([...m].map(([k, v]) => [k, [...v]]));
}

/**
 * USER ACTION: link a place as written in a record (or persona) to a gazetteer place: a confirmed assertion with the
 * same text superseding it, `normalizedValue: { placeId }`. A proposed value is thereby also confirmed as read.
 */
export async function linkRecordPlace({ library, assertionId, placeId, decidedBy = "user" }) {
  const old = await library.assertions.get(assertionId);
  if (!old) throw new Error(`No assertion ${assertionId}`);
  if (!PLACE_PROPERTIES.includes(old.property)) throw new Error("not a place");
  if (!(await library.places.getPlace(placeId))) throw new Error(`No place ${placeId}`);
  if (linkedPlaceId(old) === placeId) return old;
  const run = await library.runs.startRun({ processor: "manual", processorVersion: "place-link-1", parameters: { action: "link-place", assertionId, placeId } });
  try {
    const a = await library.assertions.enterAsUser({
      subjectType: old.subjectType, subjectId: old.subjectId, property: old.property, originalValue: old.originalValue,
      normalizedValue: { placeId }, runId: run.id, citation: old.citation, supersedesId: old.id,
    }, { decidedBy });
    await library.runs.finishRun(run.id, "succeeded");
    return a;
  } catch (e) {
    await library.runs.finishRun(run.id, "failed").catch(() => {});
    throw e;
  }
}

/** USER ACTION: link (or "none") a place text of the tree. Returns the new project. */
export function linkTreePlace(project, key, placeId) {
  const auto = { ...(project.settings?.placeLinkAuto ?? {}) };
  delete auto[key];
  return { ...project, settings: { ...(project.settings ?? {}), placeLinks: { ...(project.settings?.placeLinks ?? {}), [key]: placeId }, placeLinkAuto: auto } };
}

/** USER ACTION: this text is not a place (or not now): it leaves the list until you bring it back. */
export function skipPlaceText(project, key, skip = true) {
  const cur = new Set(project.settings?.placeSkips ?? []);
  if (skip) cur.add(key); else cur.delete(key);
  return { ...project, settings: { ...(project.settings ?? {}), placeSkips: [...cur] } };
}

/**
 * USER ACTION: link every unlinked occurrence of a text group (optionally only those of one source) to one place.
 * Records get superseding assertions; the tree's text gets its link. Returns { project, linked }.
 */
export async function linkPlaceGroup({ library, project, group, placeId, sourceId = undefined, decidedBy = "user" }) {
  let linked = 0;
  for (const o of group.occurrences) {
    if (o.kind !== "record" || o.placeId === placeId) continue;
    if (sourceId !== undefined && o.sourceId !== sourceId) continue;
    await linkRecordPlace({ library, assertionId: o.assertionId, placeId, decidedBy });
    linked++;
  }
  let next = project;
  if (project && group.occurrences.some((o) => o.kind === "tree")) { next = linkTreePlace(project, group.key, placeId); linked += group.occurrences.filter((o) => o.kind === "tree").length; }
  return { project: next, linked };
}

/** Every place's ancestors at any time (for matching): Map placeId → Set(ancestor ids), both hierarchies. */
export async function placeAncestorMap(library) {
  const parents = new Map();
  for (const p of await library.places.listPlaces()) parents.set(p.id, (await library.places.parentEdgesOf(p.id)).map((e) => e.parentId));
  const out = new Map();
  for (const id of parents.keys()) {
    const seen = new Set(), stack = [...(parents.get(id) ?? [])];
    while (stack.length) { const x = stack.pop(); if (seen.has(x) || x === id) continue; seen.add(x); stack.push(...(parents.get(x) ?? [])); }
    out.set(id, seen);
  }
  return out;
}

/** Every place's kind and coordinates (for matching, Phase 9 close-out): Map placeId → { kind, lat, lon }. */
export async function placeInfoMap(library) {
  const out = new Map();
  for (const p of await library.places.listPlaces()) out.set(p.id, { kind: p.kind, lat: p.coordinates?.lat ?? null, lon: p.coordinates?.lon ?? null });
  return out;
}

/** Gazetteer places whose names contain the text (any time), merged places left out; "" lists them all. */
export async function searchGazetteer(library, text = "") {
  const q = searchKey(text);
  const out = [];
  for (const p of await library.places.listPlaces()) {
    if (p.mergedInto) continue;
    const names = await library.places.namesOf(p.id);
    if (!q || names.some((n) => n.nameKey.includes(q))) out.push({ ...p, names });
  }
  const first = (p) => p.names.find((n) => n.language === "ro")?.name ?? p.names[0]?.name ?? "";
  return out.sort((a, b) => first(a).localeCompare(first(b), "ro"));
}

/** What is linked to a place: { records: [occurrence], tree: [key] } (from collectPlaceTexts groups). */
export function placeUsage(groups, project, placeId) {
  const records = groups.flatMap((g) => g.occurrences.filter((o) => o.kind === "record" && o.placeId === placeId));
  const tree = Object.entries(project?.settings?.placeLinks ?? {}).filter(([, v]) => v === placeId).map(([k]) => k);
  return { records, tree };
}
