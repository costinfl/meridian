// The context lanes on the gazetteer (G3). The lanes look a board place up by its Wikidata item; that item now comes
// from the gazetteer place the place text is linked to (project.settings.placeLinks: key → placeId | "none").
//   - a place the lanes found by themselves (best Wikidata match) is linked with a mark in settings.placeLinkAuto: it
//     is a suggestion, shown in Places → To link, never used by matching until you confirm it;
//   - the old per-project matches (settings.contextPlaces: key → { qid, label, … } | "none") move into the gazetteer
//     once, without the network (a place with the item and its label; Refresh from Wikidata fills in the rest).
import { placeByWikidataId } from "./importer.js";
import { placeNameCore } from "../evidence/domain/placeLink.js";
import { searchKey } from "../evidence/domain/normalize.js";
import { fromJdn, OPEN_EARLIEST_DAY, OPEN_LATEST_DAY } from "../evidence/domain/fuzzyDate.js";

/** The gazetteer place for a Wikidata choice { qid, label, description }: the one with that item, or a new one. */
export async function placeForChoice(library, choice) {
  const found = await placeByWikidataId(library, choice.qid);
  if (found) return found;
  const place = await library.places.createPlace({ kind: "settlement", wikidataId: choice.qid });
  if (choice.label) await library.places.addName({ placeId: place.id, name: choice.label, language: "" });
  return place;
}

/** Settings after linking a place text from the lanes (a choice, "none", or a placeId). `auto`: found, not chosen. */
export async function linkFromLanes(library, settings = {}, key, choice, { auto = false } = {}) {
  const placeId = choice === "none" ? "none" : typeof choice === "string" ? choice : (await placeForChoice(library, choice)).id;
  const autoMarks = { ...(settings.placeLinkAuto ?? {}) };
  if (auto) autoMarks[key] = true; else delete autoMarks[key];
  return { ...settings, placeLinks: { ...(settings.placeLinks ?? {}), [key]: placeId }, placeLinkAuto: autoMarks };
}

/** One-time move of settings.contextPlaces into the gazetteer and placeLinks (links you made win). Null if nothing to do. */
export async function migrateContextPlaces(library, settings = {}) {
  const old = settings.contextPlaces;
  if (!old || typeof old !== "object") return null;
  let next = { ...settings };
  for (const [key, choice] of Object.entries(old)) {
    if (next.placeLinks?.[key]) continue;
    if (choice !== "none" && !choice?.qid) continue;
    next = await linkFromLanes(library, next, key, choice, { auto: choice !== "none" && !!choice.auto });
  }
  delete next.contextPlaces;
  return next;
}

/**
 * The states a place was in over time, by the parents with a source in your list (filled from Hotar and confirmed):
 * [{ qid, label, from, to }] in years. Parents without a source (Wikidata's undated ones) say nothing about the past.
 */
export async function statesFromList(library, placeId) {
  const out = [];
  const walk = async (id, from, to, path) => {
    for (const e of await library.places.parentEdgesOf(id)) {
      if (e.hierarchy !== "civil" || !e.source || path.includes(e.parentId)) continue;
      const a = Math.max(from, e.fromDay), b = Math.min(to, e.toDay);
      if (a > b) continue;
      const parent = await library.places.getPlace(e.parentId);
      if (parent?.kind === "country") { if (parent.wikidataId) out.push({ qid: parent.wikidataId, id: parent.id, a, b }); }
      else await walk(e.parentId, a, b, [...path, e.parentId]);
    }
  };
  await walk(placeId, OPEN_EARLIEST_DAY, OPEN_LATEST_DAY, [placeId]);
  const year = (day, open) => (day === open ? null : fromJdn(day).year), merged = [];
  for (const s of out.sort((x, y) => x.a - y.a)) {
    const last = merged[merged.length - 1];
    if (last && last.qid === s.qid && s.a <= last.b + 366) last.b = Math.max(last.b, s.b); else merged.push({ ...s });
  }
  return Promise.all(merged.map(async (s) => ({ qid: s.qid, label: (await library.places.namesOf(s.id)).find((n) => n.language === "en")?.name ?? (await library.places.nameAt(s.id, [s.a, s.b], { language: "ro" }))?.name ?? "", from: year(s.a, OPEN_EARLIEST_DAY), to: year(s.b, OPEN_LATEST_DAY) })));
}

/**
 * What the lanes need per place text, from the links: { [key]: { qid, label, description, country, placeId, auto, states } | "none" }.
 * A place without a Wikidata item (GeoNames, by hand) has qid null: its chip shows, without Wikidata events.
 */
export async function resolvedFromLinks(library, settings = {}) {
  const out = {};
  const today = new Date().toISOString().slice(0, 10);
  for (let [key, id] of Object.entries(settings.placeLinks ?? {})) {   // eslint-disable-line prefer-const
    if (id === "none") { out[key] = "none"; continue; }
    let place = await library.places.getPlace(id);
    while (place?.mergedInto) place = await library.places.getPlace(place.mergedInto);   // merged: the place kept
    if (!place) continue;                                                  // gone: looked up again
    id = place.id;
    const names = await library.places.namesOf(id);
    const label = ((await library.places.nameAt(id, today, { language: "ro" })) ?? (await library.places.nameAt(id, today)) ?? names[0])?.name ?? key;
    const up = await library.places.ancestorsAt(id, today).catch(() => []);
    const top = up[up.length - 1];
    const country = top ? ((await library.places.nameAt(top.id, today))?.name ?? "") : "";
    // the cores of its names ("Comuna Săhăteni" → "sahateni"): a board text written another way joins its chip
    const cores = [...new Set(names.map((n) => placeNameCore(searchKey(n.name))).filter(Boolean))];
    out[key] = { qid: place.wikidataId ?? null, label, description: "", country, placeId: id, auto: !!settings.placeLinkAuto?.[key], cores, states: await statesFromList(library, id) };
  }
  return out;
}
