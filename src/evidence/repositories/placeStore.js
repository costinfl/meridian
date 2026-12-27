import { newId, nowIso } from "../ids.js";
import { EvidenceError, invalid, notFound, pick, requireOneOf, requireString } from "../domain/errors.js";
import { dayRangeOf, intervalOf, intervalsOverlap, validDuring } from "../domain/validity.js";
import { searchKey } from "../domain/normalize.js";
import { PLACE_KIND_WORDS } from "../domain/placeLink.js";
import { hasOldScript } from "../domain/transliterate.js";

export const PLACE_KINDS = ["settlement", "parish", "commune", "district", "county", "region", "country", "other"];
export const HIERARCHIES = ["civil", "church"];
const PLACES = "evPlaces", NAMES = "evPlaceNames", PARENTS = "evPlaceParents";

/**
 * Places, the names they carried over time, and where they sat in the civil and church hierarchies
 * over time. Queries take a `when`: ISO date ("1885-03-01"), FuzzyDate, day number or [fromDay, toDay].
 */
// one parent per child, hierarchy and moment; no cycles (the child must not already be an ancestor of the new parent)
async function checkEdge(o, edge, ignoreId, parentEdges) {
  const { childId, parentId, hierarchy } = edge;
  for (const e of await parentEdges(o, childId, hierarchy)) {
    if (e.id !== ignoreId && intervalsOverlap(e, edge)) throw new EvidenceError("conflict", `place already has a ${hierarchy} parent during that period`);
  }
  const range = [edge.fromDay, edge.toDay];
  const seen = new Set([parentId]);
  const stack = [parentId];
  while (stack.length) {
    const cur = stack.pop();
    for (const e of await parentEdges(o, cur, hierarchy, range)) {
      if (e.parentId === childId) throw new EvidenceError("invariant", "hierarchy would contain a cycle");
      if (!seen.has(e.parentId)) { seen.add(e.parentId); stack.push(e.parentId); }
    }
  }
}

/** Where a name or a parent was read (another project's data): { title, url, licence }, or nothing. */
const sourceField = (s) => (s?.title ? { source: { title: String(s.title), url: s.url ?? null, licence: s.licence ?? null } } : {});
/** When a name was seen, where a source gives no period of use: short texts ("1931", "1898–1902", "today"). */
const seenField = (s) => (Array.isArray(s) && s.length ? { seen: s.map(String) } : {});

export function createPlaceStore(storage) {
  const checkCoords = (c) => {
    if (c == null) return null;
    if (!(c.lat >= -90 && c.lat <= 90 && c.lon >= -180 && c.lon <= 180)) throw invalid("coordinates must be { lat, lon } in range");
    return { lat: c.lat, lon: c.lon };
  };

  /** Parent edges of `placeId` in `hierarchy`, optionally only those valid during `range`. */
  async function parentEdges(o, placeId, hierarchy, range) {
    const edges = (await o.getAllByIndex(PARENTS, "byChild", placeId)).filter((e) => e.hierarchy === hierarchy);
    return range ? edges.filter((e) => validDuring(e, range)) : edges;
  }

  return {
    async createPlace({ kind = "settlement", coordinates = null, geonamesId = null, wikidataId = null, hotarId = null } = {}) {
      const now = nowIso();
      const place = { id: newId(), kind: requireOneOf(kind, PLACE_KINDS, "kind"), coordinates: checkCoords(coordinates), geonamesId, wikidataId, ...(hotarId ? { hotarId } : {}), createdAt: now, updatedAt: now };
      await storage.dbAdd(PLACES, place);
      return place;
    },
    getPlace: (id) => storage.dbGet(PLACES, id).then((r) => r ?? null),
    listPlaces: () => storage.dbGetAll(PLACES),
    async updatePlace(id, patch) {
      const cur = await storage.dbGet(PLACES, id);
      if (!cur) throw notFound("Place", id);
      const next = { ...cur, ...pick(patch, ["kind", "coordinates", "geonamesId", "wikidataId", "hotarId", "mergedInto"]), updatedAt: nowIso() };
      requireOneOf(next.kind, PLACE_KINDS, "kind"); next.coordinates = checkCoords(next.coordinates);
      await storage.dbPut(PLACES, next);
      return next;
    },

    /* ---- undoing one large change of the list ---- */
    /** The list as it is now, to compare with after a change. */
    async captureList() { return Object.fromEntries(await Promise.all([PLACES, NAMES, PARENTS].map(async (s) => [s, new Map((await storage.dbGetAll(s)).map((r) => [r.id, r]))]))); },
    /** What changed since `before` (captureList): [{ store, id, was, is }], null where there was or is no row. */
    async changesSince(before) {
      const now = await this.captureList(), out = [];
      for (const store of [PLACES, NAMES, PARENTS]) for (const id of new Set([...before[store].keys(), ...now[store].keys()])) {
        const was = before[store].get(id) ?? null, is = now[store].get(id) ?? null;
        if (JSON.stringify(was) !== JSON.stringify(is)) out.push({ store, id, was, is });
      }
      return out;
    },
    /** Take these changes back, all or none: refused when one of the rows, or a name or parent of a place it added, was changed since. */
    async undoChanges(changes) {
      await storage.dbTransact([PLACES, NAMES, PARENTS], "readwrite", async (o) => {
        const later = () => { throw invalid("the place list was changed since, so this cannot be undone any more"); }, mine = new Set(changes.map((c) => c.id)), added = new Set(changes.filter((c) => c.store === PLACES && !c.was).map((c) => c.id));
        for (const c of changes) if (JSON.stringify((await o.get(c.store, c.id)) ?? null) !== JSON.stringify(c.is)) later();
        if (added.size) {
          for (const n of await o.getAll(NAMES)) if (added.has(n.placeId) && !mine.has(n.id)) later();
          for (const e of await o.getAll(PARENTS)) if ((added.has(e.childId) || added.has(e.parentId)) && !mine.has(e.id)) later();
        }
        for (const c of changes) if (c.was) await o.put(c.store, c.was); else await o.delete(c.store, c.id);
      });
    },

    /* ---- names ---- */
    async addName({ placeId, name, language = "", validFrom = null, validTo = null, source = null, alt = false, seen = null } = {}) {
      const rec = { id: newId(), placeId, name: requireString(name, "name"), nameKey: searchKey(name), language, ...intervalOf(validFrom, validTo), ...sourceField(source), ...seenField(seen), ...(alt ? { alt: true } : {}), createdAt: nowIso() };
      await storage.dbTransact([NAMES, PLACES], "readwrite", async (o) => {
        if (!(await o.get(PLACES, placeId))) throw notFound("Place", placeId);
        await o.add(NAMES, rec);
      });
      return rec;
    },
    async updateName(id, patch) {
      let out;
      await storage.dbTransact([NAMES], "readwrite", async (o) => {
        const cur = await o.get(NAMES, id);
        if (!cur) throw notFound("PlaceName", id);
        const next = { ...cur, ...pick(patch, ["name", "language", "validFrom", "validTo", "alt", "kept"]), ...sourceField(patch.source), ...seenField(patch.seen) };
        if (!next.alt) delete next.alt;
        if (Array.isArray(patch.seen) && !patch.seen.length) delete next.seen;
        next.name = requireString(next.name, "name"); next.nameKey = searchKey(next.name);
        Object.assign(next, intervalOf(next.validFrom, next.validTo));
        await o.put(NAMES, next);
        out = next;
      });
      return out;
    },
    /** Remove a name of a place; its last one stays. */
    removeName: (id) => storage.dbTransact([NAMES], "readwrite", async (o) => {
      const cur = await o.get(NAMES, id);
      if (!cur) return;
      if ((await o.getAllByIndex(NAMES, "byPlace", cur.placeId)).length < 2) throw invalid("a place needs a name");
      await o.delete(NAMES, id);
    }),
    /** Recompute nameKey of names with old script (maintenance after the keys learnt Cyrillic). */
    async rekeyNames() {
      let n = 0;
      await storage.dbTransact([NAMES], "readwrite", async (o) => {
        for (const r of await o.getAll(NAMES)) {
          if (!hasOldScript(r.name) || searchKey(r.name) === r.nameKey) continue;
          await o.put(NAMES, { ...r, nameKey: searchKey(r.name) }); n++;
        }
      });
      return n;
    },
    namesOf: (placeId) => storage.dbGetAllByIndex(NAMES, "byPlace", placeId),
    /** Names valid at `when`, preferred language first when given; an `alt` name (an older or lesser one) after the others. */
    async namesAt(placeId, when, { language } = {}) {
      const range = dayRangeOf(when);
      const names = (await storage.dbGetAllByIndex(NAMES, "byPlace", placeId)).filter((n) => validDuring(n, range));
      return names.sort((a, b) => (language ? (b.language === language) - (a.language === language) : 0) || !!a.alt - !!b.alt || a.name.localeCompare(b.name));
    },
    async nameAt(placeId, when, opts) {
      return (await this.namesAt(placeId, when, opts))[0] ?? null;
    },
    /** Places that carried this name (accent- and case-insensitive) at any time, or at `when` if given. */
    // also the names written with a kind word before it ("Județul Dolj" for "Dolj"; small fixes, 2026-12-18), after
    // the exact ones
    async findByName(text, when) {
      const key = searchKey(text);
      const hits = await storage.dbGetAllByIndex(NAMES, "byNameKey", key);
      if (key && !PLACE_KIND_WORDS.some((w) => key.startsWith(`${w} `))) {
        for (const w of PLACE_KIND_WORDS) hits.push(...await storage.dbGetAllByIndex(NAMES, "byNameKey", `${w} ${key}`));
      }
      const range = when == null ? null : dayRangeOf(when);
      const ids = [...new Set(hits.filter((n) => !range || validDuring(n, range)).map((n) => n.placeId))];
      return (await Promise.all(ids.map((id) => storage.dbGet(PLACES, id)))).filter(Boolean);
    },

    /* ---- hierarchy ---- */
    async addParent({ childId, parentId, hierarchy = "civil", validFrom = null, validTo = null, source = null } = {}) {
      requireOneOf(hierarchy, HIERARCHIES, "hierarchy");
      if (childId === parentId) throw invalid("a place cannot be its own parent");
      const edge = { id: newId(), childId, parentId, hierarchy, ...intervalOf(validFrom, validTo), ...sourceField(source), createdAt: nowIso() };
      await storage.dbTransact([PARENTS, PLACES], "readwrite", async (o) => {
        if (!(await o.get(PLACES, childId))) throw notFound("Place", childId);
        if (!(await o.get(PLACES, parentId))) throw notFound("Place", parentId);
        await checkEdge(o, edge, null, parentEdges);
        await o.add(PARENTS, edge);
      });
      return edge;
    },
    /** Change a parent edge (another parent, other dates): the same checks as addParent. Gazetteer editing (G4). */
    async updateParent(edgeId, patch = {}) {
      let out;
      await storage.dbTransact([PARENTS, PLACES], "readwrite", async (o) => {
        const cur = await o.get(PARENTS, edgeId);
        if (!cur) throw notFound("PlaceParent", edgeId);
        const next = { ...cur, ...pick(patch, ["parentId", "validFrom", "validTo", "kept"]) };
        Object.assign(next, intervalOf(next.validFrom, next.validTo));
        if (next.childId === next.parentId) throw invalid("a place cannot be its own parent");
        if (!(await o.get(PLACES, next.parentId))) throw notFound("Place", next.parentId);
        await checkEdge(o, next, edgeId, parentEdges);
        await o.put(PARENTS, next);
        out = next;
      });
      return out;
    },
    /** Remove a parent edge (reference data you edit, not evidence). */
    removeParent: (edgeId) => storage.dbTransact([PARENTS], "readwrite", (o) => o.delete(PARENTS, edgeId)),
    parentEdgesOf: (childId) => storage.dbGetAllByIndex(PARENTS, "byChild", childId),
    /** The parent place at `when` (null if none). */
    async parentAt(placeId, when, hierarchy = "civil") {
      const range = dayRangeOf(when);
      const edge = (await storage.dbGetAllByIndex(PARENTS, "byChild", placeId)).find((e) => e.hierarchy === hierarchy && validDuring(e, range));
      return edge ? (await storage.dbGet(PLACES, edge.parentId)) ?? null : null;
    },
    /** Parent chain at `when`, nearest first. */
    async ancestorsAt(placeId, when, hierarchy = "civil") {
      const out = [], seen = new Set([placeId]);
      let cur = placeId;
      for (;;) {
        const parent = await this.parentAt(cur, when, hierarchy);
        if (!parent || seen.has(parent.id)) break;
        out.push(parent); seen.add(parent.id); cur = parent.id;
      }
      return out;
    },
    /** Places directly below `placeId` at `when`. */
    async childrenAt(placeId, when, hierarchy = "civil") {
      const range = dayRangeOf(when);
      const edges = (await storage.dbGetAllByIndex(PARENTS, "byParent", placeId)).filter((e) => e.hierarchy === hierarchy && validDuring(e, range));
      return (await Promise.all(edges.map((e) => storage.dbGet(PLACES, e.childId)))).filter(Boolean);
    },
  };
}
