import { newId, nowIso } from "../ids.js";
import { EvidenceError, invalid, notFound, pick, requireOneOf, requireString } from "../domain/errors.js";

export const SOURCE_KINDS = [
  "parish-register", "civil-register", "census", "newspaper-title", "newspaper-issue",
  "book", "archival-document", "image", "web", "other",
];
const STORE = "evSources";
const EDITABLE = [
  "kind", "title", "issuingAuthority", "placeText", "dateText", "dateRange", "url", "languages", "script",
  "repositoryId", "callNumber", "parentSourceId", "citation",
];

const blankCall = { fond: "", inventory: "", file: "" };

/** The row of a work, or of the one it was joined into. */
async function follow(get, id) {
  let cur = (await get(id)) ?? null;
  for (const seen = new Set(); cur?.joinedIntoId && !seen.has(cur.id);) {
    seen.add(cur.id);
    const to = await get(cur.joinedIntoId);
    if (!to) break;
    cur = to;
  }
  return cur;
}

/** The original work: register volume, newspaper issue, book, census... (not a file: see copies). */
export function createSourceStore(storage) {
  async function check(o, rec, selfId) {
    requireOneOf(rec.kind, SOURCE_KINDS, "kind");
    requireString(rec.title, "title");
    if (!Array.isArray(rec.languages)) throw invalid("languages must be an array");
    if (rec.dateRange && (typeof rec.dateRange !== "object" || (rec.dateRange.from && rec.dateRange.to && rec.dateRange.from > rec.dateRange.to))) {
      throw invalid("dateRange must be { from, to } with from <= to");
    }
    if (rec.repositoryId && !(await o.get("evRepositories", rec.repositoryId))) throw notFound("Repository", rec.repositoryId);
    if (rec.parentSourceId) {
      // parent must exist and the hierarchy must stay acyclic
      let cursor = rec.parentSourceId;
      const seen = new Set();
      while (cursor) {
        if (cursor === selfId) throw new EvidenceError("invariant", "source hierarchy would contain a cycle");
        if (seen.has(cursor)) break;
        seen.add(cursor);
        const p = await o.get(STORE, cursor);
        if (!p) throw notFound("Parent source", cursor);
        cursor = p.parentSourceId;
      }
    }
  }

  return {
    async create(input = {}) {
      const now = nowIso();
      const rec = {
        id: newId(),
        kind: input.kind ?? "other",
        title: input.title,
        issuingAuthority: input.issuingAuthority ?? "",
        placeText: input.placeText ?? "", // free text until places exist (Phase 3)
        dateText: input.dateText ?? "", // the date as written ("12 Martie 1843")
        dateRange: input.dateRange ?? null,
        url: input.url ?? "", // where an online source lives
        languages: input.languages ?? [],
        script: input.script ?? "",
        repositoryId: input.repositoryId ?? null,
        callNumber: { ...blankCall, ...(input.callNumber ?? {}) },
        parentSourceId: input.parentSourceId ?? null,
        citation: input.citation ?? "",
        createdAt: now, updatedAt: now,
      };
      if (typeof rec.title === "string") rec.title = rec.title.trim();
      await storage.dbTransact([STORE, "evRepositories"], "readwrite", async (o) => {
        await check(o, rec, rec.id);
        await o.add(STORE, rec);
      });
      return rec;
    },
    /** The work; one that was joined into another gives that one. */
    get: (id) => follow((x) => storage.dbGet(STORE, x), id),
    /** Every work, without those joined into another. */
    async list() {
      return (await storage.dbGetAll(STORE)).filter((s) => !s.joinedIntoId).sort((a, b) => a.title.localeCompare(b.title));
    },
    children: (parentId) => storage.dbGetAllByIndex(STORE, "byParent", parentId),
    /** Parent chain, nearest first. */
    async ancestors(id) {
      const out = [];
      let cur = await storage.dbGet(STORE, id);
      while (cur?.parentSourceId) {
        cur = await storage.dbGet(STORE, cur.parentSourceId);
        if (!cur || out.some((x) => x.id === cur.id)) break;
        out.push(cur);
      }
      return out;
    },
    /** Descriptive metadata of the work may be corrected (it is not evidence content). */
    async update(id, patch) {
      let result;
      await storage.dbTransact([STORE, "evRepositories"], "readwrite", async (o) => {
        const cur = await follow((x) => o.get(STORE, x), id);
        if (!cur) throw notFound("Source", id);
        const next = { ...cur, ...pick(patch, EDITABLE), updatedAt: nowIso() };
        if (patch && "callNumber" in patch) next.callNumber = { ...blankCall, ...(patch.callNumber ?? {}) };
        if (typeof next.title === "string") next.title = next.title.trim();
        await check(o, next, cur.id);
        await o.put(STORE, next);
        result = next;
      });
      return result;
    },
    /**
     * USER ACTION: two rows are the same work. The files and the parts of `fromId` go to `toId`; `fromId` stays, marked
     * `joinedIntoId`, so old references still find the work. No evidence is touched (I1).
     * @returns {{ fromId, toId, copyIds, childIds, parentWas }}  what `unjoin` needs
     */
    async join(fromId, toId) {
      let done;
      await storage.dbTransact([STORE, "evCopies"], "readwrite", async (o) => {
        const from = await o.get(STORE, fromId), to = await o.get(STORE, toId), now = nowIso();
        if (!from) throw notFound("Source", fromId);
        if (!to) throw notFound("Source", toId);
        if (fromId === toId || from.joinedIntoId || to.joinedIntoId) throw new EvidenceError("conflict", "these are one work already");
        const copies = await o.getAllByIndex("evCopies", "bySource", fromId), children = (await o.getAllByIndex(STORE, "byParent", fromId)).filter((c) => c.id !== toId);
        for (const c of copies) await o.put("evCopies", { ...c, sourceId: toId, updatedAt: now });
        for (const c of children) await o.put(STORE, { ...c, parentSourceId: toId, updatedAt: now });
        // the kept one may stand below the joined one: it takes its place, so the hierarchy stays without a loop
        let above = to.parentSourceId, below = false;
        for (const seen = new Set(); above && !seen.has(above);) { if (above === fromId) { below = true; break; } seen.add(above); above = (await o.get(STORE, above))?.parentSourceId; }
        if (below) await o.put(STORE, { ...to, parentSourceId: from.parentSourceId ?? null, updatedAt: now });
        await o.put(STORE, { ...from, joinedIntoId: toId, updatedAt: now });
        done = { fromId, toId, copyIds: copies.map((c) => c.id), childIds: children.map((c) => c.id), parentWas: below ? to.parentSourceId : undefined };
      });
      return done;
    },
    /** Undo a join: what it moved goes back, unless it was given another source since. */
    async unjoin({ fromId, toId, copyIds = [], childIds = [], parentWas }) {
      await storage.dbTransact([STORE, "evCopies"], "readwrite", async (o) => {
        const from = await o.get(STORE, fromId), now = nowIso();
        if (from?.joinedIntoId !== toId) throw new EvidenceError("conflict", "these are two works already");
        const { joinedIntoId, ...rest } = from;   // eslint-disable-line no-unused-vars
        await o.put(STORE, { ...rest, updatedAt: now });
        for (const id of copyIds) { const c = await o.get("evCopies", id); if (c?.sourceId === toId) await o.put("evCopies", { ...c, sourceId: fromId, updatedAt: now }); }
        for (const id of childIds) { const c = await o.get(STORE, id); if (c?.parentSourceId === toId) await o.put(STORE, { ...c, parentSourceId: fromId, updatedAt: now }); }
        if (parentWas !== undefined) { const to = await o.get(STORE, toId); if (to) await o.put(STORE, { ...to, parentSourceId: parentWas, updatedAt: now }); }
      });
    },
  };
}
