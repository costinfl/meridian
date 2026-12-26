import { followJoined } from "./domain/joined.js";
import { pickCurrent } from "./repositories/textLayerStore.js";
import { snapshotTokenOf } from "./repositories/searchIndexStore.js";

// WITHDRAWAL_PROPERTY of withdrawal.js, written here: withdrawal.js imports notes.js, which uses this reader (no cycle)
const WITHDRAWAL_PROPERTY = "withdrawn";

// A read-only view of the library over ONE snapshot (large-library performance, 2026-12-19). Lists that read the
// whole library (records to review, the GEDCOM evidence) used one store read per record, persona and assertion: fine
// for a few pages, seconds for thousands of records. This view answers the same calls, with the same results and in
// the same order as the stores (an index lookup returns rows in id order, as getAll does), from maps built once.
// Read only, and as fresh as the snapshot it was made from: make a new one after a write.

const groupBy = (rows, field) => {
  const m = new Map();
  for (const r of rows) {
    const keys = Array.isArray(r[field]) ? r[field] : [r[field]];
    for (const k of keys) { if (k == null) continue; let l = m.get(k); if (!l) m.set(k, (l = [])); l.push(r); }
  }
  return m;
};

// the maps of one kept snapshot, built once however many lists read it (see snapshotTokenOf)
const basesOf = new WeakMap();
const byId = (rows) => new Map((rows ?? []).map((r) => [r.id, r]));

/**
 * @param snapshot library.searchIndex.snapshot({ includeWithdrawn: true }) (withdrawn records are the callers' choice)
 * @returns the subset of the library API that recordsOfPage, recordsToReview and gedcomEvidence read, all async.
 *   `repositories`: library.repositories (names of repositories); `runs`: library.runs.everything(), with
 *   `rawOutput(id)` (library.runs.getRawOutput) for the documents' text status
 */
export function snapshotReader(snapshot, { repositories = null, runs: runData = null, rawOutput = null } = {}) {
  const token = snapshotTokenOf(snapshot);
  let base = token ? basesOf.get(token) : null;
  if (!base) { base = baseOf(snapshot); if (token) basesOf.set(token, base); }
  const v = (x) => Promise.resolve(x);
  const reader = { ...base, repositories: { get: (id) => (repositories ? repositories.get(id) : v(null)) } };
  if (runData) {
    // runs and their items (not in the snapshot: an item changes in place)
    const runs = byId(runData.runs), itemsByPage = groupBy(runData.items ?? [], "pageId"), itemsByRun = groupBy(runData.items ?? [], "runId");
    reader.runs = {
      getRun: (id) => v(runs.get(id) ?? null),
      itemsForPage: (pageId) => v([...(itemsByPage.get(pageId) ?? [])]),
      listItems: (runId) => v([...(itemsByRun.get(runId) ?? [])].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))),
      getRawOutput: (id) => (rawOutput ? rawOutput(id) : v(null)),
    };
  }
  return reader;
}

function baseOf(snapshot) {
  const records = byId(snapshot.records), personas = byId(snapshot.personas), regions = byId(snapshot.regions), pages = byId(snapshot.pages);
  const copies = byId(snapshot.copies), sources = byId(snapshot.sources);
  const decisionOf = new Map((snapshot.decisions ?? []).map((d) => [d.assertionId, d]));
  // the effective assertion: the stored row with its decision event merged (as assertionStore's hydrate does)
  const merge = (row) => { const d = decisionOf.get(row.id); return d ? { ...row, status: d.status, decidedBy: d.decidedBy, decidedAt: d.decidedAt } : row; };
  const assertions = new Map((snapshot.assertions ?? []).map((a) => [a.id, merge(a)]));
  const all = [...assertions.values()];
  const bySubject = groupBy(all, "subjectId"), personasByRecord = groupBy(snapshot.personas ?? [], "recordId");
  const recordsByRegion = groupBy(snapshot.records ?? [], "regionIds"), regionsByPage = groupBy(snapshot.regions ?? [], "pageId");
  const pagesByCopy = groupBy(snapshot.pages ?? [], "copyId"), layersByRegion = groupBy(snapshot.textLayers ?? [], "regionId");
  const layers = byId(snapshot.textLayers);
  const nextRegion = new Map();
  for (const r of regions.values()) if (r.supersedesId && !nextRegion.has(r.supersedesId)) nextRegion.set(r.supersedesId, r);
  const currentOf = (subjectId) => {
    const list = bySubject.get(subjectId) ?? [];
    const superseded = new Set(list.map((a) => a.supersedesId).filter(Boolean));
    return list.filter((a) => !superseded.has(a.id));
  };
  const v = (x) => Promise.resolve(x);
  return {
    records: {
      getRecord: (id) => v(records.get(id) ?? null),
      getPersona: (id) => v(personas.get(id) ?? null),
      personasOf: (recordId) => v([...(personasByRecord.get(recordId) ?? [])]),
      recordsByRegion: (regionId) => v([...(recordsByRegion.get(regionId) ?? [])]),
    },
    pages: {
      getPage: (id) => v(pages.get(id) ?? null),
      getRegion: (id) => v(regions.get(id) ?? null),
      listRegions: (pageId) => v([...(regionsByPage.get(pageId) ?? [])]),
      wholePageRegion: (pageId) => v((regionsByPage.get(pageId) ?? []).find((r) => r.kind === "page") ?? null),
      listPages: (copyId) => v([...(pagesByCopy.get(copyId) ?? [])].sort((a, b) => a.pageIndex - b.pageIndex)),
      /** The newest version of a region (follows corrections forward); null if it does not exist. */
      currentRegion: (regionId) => {
        let cur = regions.get(regionId) ?? null;
        const seen = new Set();
        while (cur && nextRegion.has(cur.id) && !seen.has(cur.id)) { seen.add(cur.id); cur = nextRegion.get(cur.id); }
        return v(cur);
      },
    },
    copies: {
      get: (id) => v(copies.get(id) ?? null),
      listCurrent: () => v([...copies.values()].filter((c) => !c.supersededByCopyId)),
    },
    sources: { get: (id) => v(followJoined(sources, id)) },
    textLayers: {
      get: (id) => v(layers.get(id) ?? null),
      current: (regionId, kind = "transcription") => v(pickCurrent(layersByRegion.get(regionId) ?? [], kind)),
    },
    assertions: {
      get: (id) => v(assertions.get(id) ?? null),
      listCurrentBySubject: (subjectId) => v(currentOf(subjectId)),
      /** By effective status, in the store's order: stored as such first, then decided, in decision order. */
      listByStatus: (status) => {
        const decided = (snapshot.decisions ?? []).filter((d) => d.status === status).map((d) => assertions.get(d.assertionId)).filter(Boolean);
        const stored = status === "proposed" ? all.filter((a) => a.status === "proposed" && !decisionOf.has(a.id))
          : status === "confirmed" ? all.filter((a) => !decisionOf.has(a.id) && a.status === "confirmed") : [];
        const seen = new Set(), out = [];
        for (const a of [...stored, ...(status === "proposed" ? [] : decided)]) if (!seen.has(a.id)) { seen.add(a.id); out.push(a); }
        return v(out);
      },
    },
    /** Whether a record is withdrawn (its current withdrawal mark says so), as withdrawal.isWithdrawn. */
    isWithdrawn: (recordId) => v(!!currentOf(recordId).find((a) => a.property === WITHDRAWAL_PROPERTY)?.normalizedValue?.withdrawn),
  };
}
