// Importing places into the gazetteer (G1). Places are library data (all projects on this device), kept in the
// existing place store: names valid over time (with their language), kind, coordinates, and parents over time. One
// place per Wikidata item and per GeoNames id: importing again adds what is missing and never duplicates.

export const MAX_PARENT_DEPTH = 6;

/** An ISO day moved by n days (partial dates "1950" / "1950-09" are left as they are). */
export function addDays(iso, n) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso ?? "")) return iso;
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Kind of a place from its Wikidata class labels (English). */
export function kindOfTypes(types = []) {
  const t = types.map((x) => x.toLowerCase());
  const has = (re) => t.some((x) => re.test(x));
  if (has(/\b(country|sovereign state|kingdom|empire|principality|republic)\b/)) return "country";
  // a town is often also a "county seat": settlement words come before "county"
  if (has(/municipality|city|town|village|human settlement|neighbourhood|suburb|county seat/)) return "settlement";
  if (has(/\bcommune\b/)) return "commune";
  if (has(/\bcounty\b|\bjudet\b|\bvármegye\b/)) return "county";
  if (has(/region|province|land\b|historical country/)) return "region";
  if (has(/parish/)) return "parish";
  return "other";
}

export const placeByWikidataId = async (library, qid) => (await library.places.listPlaces()).find((p) => !p.mergedInto && p.wikidataId === qid) ?? null;
export const placeByGeonamesId = async (library, id) => (await library.places.listPlaces()).find((p) => !p.mergedInto && String(p.geonamesId ?? "") === String(id)) ?? null;

async function addMissingNames(library, placeId, names) {
  const have = await library.places.namesOf(placeId);
  const same = (a, b) => a.name === b.name && (a.language ?? "") === (b.language ?? "") && (a.validFrom ?? null) === (b.validFrom ?? null) && (a.validTo ?? null) === (b.validTo ?? null);
  let added = 0;
  for (const n of names) {
    if (!n.name || have.some((h) => same(h, n))) continue;
    try { await library.places.addName({ placeId, name: n.name, language: n.language ?? "", validFrom: n.validFrom ?? null, validTo: n.validTo ?? null }); added++; }
    catch { /* a malformed date: the name is skipped */ }
  }
  return added;
}

/** Link child to parent for a period, unless an equal edge exists; an overlapping one (Wikidata often has both) is skipped. */
async function linkParent(library, childId, parentId, hierarchy, validFrom, validTo) {
  const edges = await library.places.parentEdgesOf(childId);
  if (edges.some((e) => e.parentId === parentId && e.hierarchy === hierarchy)) return false;
  try { await library.places.addParent({ childId, parentId, hierarchy, validFrom, validTo }); return true; }
  catch { return false; }   // overlaps another parent for that time, or a loop
}

/**
 * Import a Wikidata place and its civil parents (P131, with dates) up to the country.
 * @returns {Promise<object>} the place
 */
export async function importFromWikidata({ library, wikidata, qid, depth = 0, seen = new Set(), report = { created: 0, updated: 0, names: 0, parents: 0 } }) {
  seen.add(qid);
  const d = await wikidata.placeDetails(qid);
  let place = await placeByWikidataId(library, qid);
  const kind = kindOfTypes(d.types);
  if (!place) {
    place = await library.places.createPlace({ kind, coordinates: d.coordinates, wikidataId: qid, geonamesId: d.geonamesIds[0] ?? null });
    report.created++;
  } else {
    place = await library.places.updatePlace(place.id, { kind: place.kind === "other" ? kind : place.kind, coordinates: place.coordinates ?? d.coordinates, geonamesId: place.geonamesId ?? d.geonamesIds[0] ?? null });
    report.updated++;
  }
  report.names += await addMissingNames(library, place.id, d.names);
  if (depth < MAX_PARENT_DEPTH) {
    // dated parents keep their dates; an undated one holds after the last dated one (Wikidata lists both)
    const dated = d.parents.filter((p) => p.from || p.to).map((p) => ({ ...p }));
    // Wikidata ends one parent the day the next begins: end it the day before, so the periods do not overlap
    for (const p of dated) if (p.to && dated.some((q) => q !== p && q.from === p.to)) p.to = addDays(p.to, -1);
    const lastEnd = dated.map((p) => p.to).filter(Boolean).sort().pop() ?? null;
    const plan = [...dated, ...d.parents.filter((p) => !p.from && !p.to).map((p) => ({ ...p, from: lastEnd ? addDays(lastEnd, 1) : null }))];
    for (const p of plan) {
      const parent = seen.has(p.qid) ? await placeByWikidataId(library, p.qid) : await importFromWikidata({ library, wikidata, qid: p.qid, depth: depth + 1, seen, report });
      if (parent && await linkParent(library, place.id, parent.id, "civil", p.from, p.to)) report.parents++;
    }
  }
  return Object.assign(place, { report });
}

/**
 * Import a GeoNames place (a village Wikidata lacks). If Wikidata knows it (its GeoNames id), the Wikidata place is
 * imported instead. Parents come from the GeoNames hierarchy, each one joined to its Wikidata place when one exists.
 */
export async function importFromGeoNames({ library, geonames, wikidata = null, geonameId, report = { created: 0, updated: 0, names: 0, parents: 0 } }) {
  if (wikidata) {
    const qid = await wikidata.byGeonamesId(geonameId).catch(() => null);
    if (qid) return importFromWikidata({ library, wikidata, qid, report });
  }
  const d = await geonames.details(geonameId);
  const ensure = async (g) => {
    let p = await placeByGeonamesId(library, g.geonameId);
    if (!p && wikidata) {
      const qid = await wikidata.byGeonamesId(g.geonameId).catch(() => null);
      if (qid) p = await importFromWikidata({ library, wikidata, qid, depth: MAX_PARENT_DEPTH, report });   // no deeper: the chain is given here
    }
    if (!p) { p = await library.places.createPlace({ kind: g.kind, coordinates: g.coordinates, geonamesId: g.geonameId }); report.created++; await addMissingNames(library, p.id, [{ name: g.name, language: "" }]); }
    return p;
  };
  // the chain: country … parent; then the place itself
  const chain = d.hierarchy.filter((g) => g.geonameId !== d.geonameId);
  let place = await placeByGeonamesId(library, d.geonameId);
  if (!place) { place = await library.places.createPlace({ kind: d.kind, coordinates: d.coordinates, geonamesId: d.geonameId }); report.created++; }
  report.names += await addMissingNames(library, place.id, d.names);
  let child = place;
  for (const g of [...chain].reverse()) {
    const parent = await ensure(g);
    if (await linkParent(library, child.id, parent.id, "civil", null, null)) report.parents++;
    child = parent;
  }
  return Object.assign(place, { report });
}

/** A place made by hand (e.g. a parish), with a name and optionally a parent in the civil or church hierarchy. */
export async function createManualPlace({ library, name, kind = "settlement", parentId = null, hierarchy = "civil", language = "ro" }) {
  if (!String(name ?? "").trim()) throw new Error("A place needs a name");
  const place = await library.places.createPlace({ kind });
  await library.places.addName({ placeId: place.id, name: name.trim(), language });
  if (parentId) await library.places.addParent({ childId: place.id, parentId, hierarchy });
  return place;
}

/** A short label for a place: its current (or first) name, with the parent chain ("Săhăteni, Buzău County, Romania"). */
export async function placeLabel(library, placeId, when = null) {
  const at = when ?? new Date().toISOString().slice(0, 10);
  // the Romanian name valid then (alphabetical among several), else any name it ever had
  const nameOf = async (id) => (await library.places.nameAt(id, at, { language: "ro" }))?.name
    ?? (await library.places.namesOf(id)).sort((a, b) => (b.language === "ro") - (a.language === "ro") || !!a.alt - !!b.alt || a.name.localeCompare(b.name))[0]?.name ?? "?";
  const chain = await library.places.ancestorsAt(placeId, at).catch(() => []);
  return [await nameOf(placeId), ...(await Promise.all(chain.map((p) => nameOf(p.id))))].join(", ");
}
