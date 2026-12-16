import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildLanes, lookupsFor, chipAliases } from "../context/lanes.js";
import { placesOfBoard } from "../context/residence.js";
import { recordMarksFor, recordEntriesFor, placeRecordList } from "../context/recordMarks.js";
import { createWikidata, settingsCache } from "../context/wikidata.js";

// The context lanes of the board (context lanes B3): built from the people on the board, their places, Wikidata
// (looked up when the board changes, one step at a time, every answer cached on this device) and your own events.
// "Built-in only" makes no network calls at all.
// Places (gazetteer G3): a place text of the board is linked to a gazetteer place (settings.placeLinks); its Wikidata
// item drives the lookups. A place the lanes find by themselves is linked with an "auto" mark (a suggestion). The old
// settings.contextPlaces are moved into the gazetteer once.

const IDLE = { loading: false, error: "" };

let shared = null;   // one Wikidata client per page: its queue spaces all calls out
// (under the test runner there is no network: tests pass their own stand-in)
const NO_NETWORK = () => Promise.reject(new Error("no network in tests"));
export const wikidataFor = (storage) => (shared ??= createWikidata({ cache: storage?.getSetting ? settingsCache(storage) : null, ...(import.meta.env?.VITEST ? { fetchImpl: NO_NETWORK } : {}) }));

// the evidence library and the gazetteer code are loaded when first needed (they are not in the first bundle)
const gazetteerFor = async (library, storage) => {
  const [lib, links] = await Promise.all([library ? Promise.resolve(library) : storage?.dbGet ? import("../evidence/index.js").then((m) => m.createEvidenceLibrary(storage)) : Promise.resolve(null), import("../gazetteer/contextLinks.js")]);
  return lib ? { library: lib, ...links } : null;
};

// withRecords: your records on the Local lane (the evidence layer is on); recordsKey: read them again when it changes
// (App passes its page, so coming back from Evidence shows what was read there)
export function useContextLanes({ project, people, storage, library = null, updateProject, wikidata = null, debounceMs = 600, withRecords = false, recordsKey = null }) {
  const source = project?.settings?.ctxSource ?? "wikidata";
  const notablePeople = !!project?.settings?.ctxNotablePeople;   // on demand: looked up only when switched on
  const [refreshing, setRefreshing] = useState(0);              // "Refresh history": a run that ignores what it knows
  const gaz = useRef(null);
  const gazetteer = () => (gaz.current ??= gazetteerFor(library, storage));
  const placeLinks = project?.settings?.placeLinks, placeLinkAuto = project?.settings?.placeLinkAuto, oldPlaces = project?.settings?.contextPlaces;
  const [gazVersion, setGazVersion] = useState(0);              // bumped when a linked place changes in the gazetteer
  // read from the gazetteer for the links of the moment; no lookups until it matches them (else a place just linked
  // would look unlinked for a moment and be searched again)
  const [read, setRead] = useState(null);
  const resolved = read && read.links === placeLinks && read.auto === placeLinkAuto ? read.map : null;
  const shown = read?.map ?? null;                                // what the lanes draw meanwhile
  // the old per-project matches move into the gazetteer once
  useEffect(() => {
    if (!oldPlaces) return undefined;
    let alive = true;
    (async () => {
      const g = await gazetteer();
      if (!g || !alive) return;
      const next = await g.migrateContextPlaces(g.library, { placeLinks: {}, placeLinkAuto: {}, contextPlaces: oldPlaces });
      if (!alive || !next) return;
      updateProject((p) => {
        const { contextPlaces, ...settings } = p.settings ?? {};   // eslint-disable-line no-unused-vars
        return { ...p, settings: { ...settings, placeLinks: { ...next.placeLinks, ...(settings.placeLinks ?? {}) }, placeLinkAuto: { ...next.placeLinkAuto, ...(settings.placeLinkAuto ?? {}) } } };
      });
    })().catch(() => {});
    return () => { alive = false; };
  }, [oldPlaces]); // eslint-disable-line react-hooks/exhaustive-deps
  // what the lanes need of each linked place (its Wikidata item, its name), read from the gazetteer
  useEffect(() => {
    let alive = true;
    (async () => {
      const g = await gazetteer();
      const r = g ? await g.resolvedFromLinks(g.library, { placeLinks, placeLinkAuto }) : {};
      if (alive) setRead({ links: placeLinks, auto: placeLinkAuto, map: r });
    })().catch(() => { if (alive) setRead({ links: placeLinks, auto: placeLinkAuto, map: {} }); });
    return () => { alive = false; };
  }, [placeLinks, placeLinkAuto, gazVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const [histories, setHistories] = useState({});
  const [fetched, setFetched] = useState({ place: {}, state: {}, people: {}, global: [] });
  const [status, setStatus] = useState(IDLE);
  const done = useRef(new Set());   // lookups already made in this page session
  const board = people.filter(Boolean);
  // what the lookups depend on: the board's places and years, the place choices, the histories known
  const boardKey = JSON.stringify(board.map((p) => [p.id, p.birth, p.death, (p.events ?? []).map((e) => [e.year, e.place]), (p.periods ?? []).map((e) => [e.start, e.end, e.place]), (p.groups ?? []).map((e) => [e.start, e.end, e.place])]));

  useEffect(() => {
    // a run cut short (cleanup sets alive = false) never clears its own "looking up…": with no lookups to make now
    // (built-in only, or nobody on the board), nothing is loading and an old Wikidata error no longer applies
    if (source !== "wikidata" || !board.length) { setStatus((st) => (st.loading || st.error ? IDLE : st)); return undefined; }
    if (!resolved || oldPlaces) return undefined;
    let alive = true;
    const wd = wikidata ?? wikidataFor(storage);
    const fresh = (key) => !done.current.has(key);
    const timer = setTimeout(async () => {
      const need = lookupsFor(board, { resolved, histories });
      // after Refresh history, the places' histories are looked up again too (the old ones stay on screen until then)
      if (refreshing) need.history = [...new Set(Object.values(resolved).filter((r) => r && r !== "none" && r.qid).map((r) => r.qid))];
      if (!notablePeople) need.placePeople = [];
      const pending = [...need.unresolved.map((u) => `search:${u.key}`), ...need.history.map((q) => `history:${q}`), ...need.placeEvents.map((q) => `place:${q.qid}:${q.from}:${q.to}`), ...need.placePeople.map((q) => `people:${q.qid}:${q.from}:${q.to}`),
        ...need.stateEvents.map((q) => `state:${q.qid}:${q.from}:${q.to}`), ...(need.global ? [`global:${need.global.from}:${need.global.to}`] : [])].filter(fresh);
      if (!pending.length) { if (alive) setStatus((st) => (st.loading ? { ...st, loading: false } : st)); return; }
      setStatus({ loading: true, error: "", done: 0, total: pending.length });
      let failed = 0, count = 0;
      // one lookup at a time; each answer shows as soon as it arrives; a failed lookup (Wikidata busy) does not stop
      // the others and is tried again next time (from the cache, if it arrived meanwhile)
      const step = async (key, fn, apply) => {
        if (!alive || !fresh(key)) return;
        try { const v = await fn(); if (!alive) return; done.current.add(key); apply(v); }
        catch { failed++; }
        count++;
        if (alive) setStatus((st) => ({ ...st, done: count }));
      };
      // 1. places not chosen yet: the best settlement Wikidata finds (you can change it in Places)
      const choices = {};
      for (const u of need.unresolved) {
        await step(`search:${u.key}`, () => wd.searchPlace(u.place), (found) => {
          const best = found[0];
          choices[u.key] = best ? { qid: best.qid, label: best.label, description: best.description, country: best.country ?? "", auto: true } : "none";
        });
      }
      if (Object.keys(choices).length && alive) {
        // linked in the gazetteer with an "auto" mark: a suggestion until you confirm it (Places, or Evidence → Places)
        const g = await gazetteer();
        if (!g || !alive) return;
        let links = {};
        for (const [key, choice] of Object.entries(choices)) links = await g.linkFromLanes(g.library, links, key, choice, { auto: true });
        if (!alive) return;
        updateProject((p) => ({ ...p, settings: { ...p.settings, placeLinks: { ...(p.settings?.placeLinks ?? {}), ...links.placeLinks }, placeLinkAuto: { ...(p.settings?.placeLinkAuto ?? {}), ...links.placeLinkAuto } } }));
        return;   // the new links re-run this effect
      }
      // 2. their states over time
      const hist = {};
      for (const qid of need.history) await step(`history:${qid}`, () => wd.placeHistory(qid), (h) => { hist[qid] = h; });
      if (Object.keys(hist).length && alive) { setHistories((h) => ({ ...h, ...hist })); return; }
      // 3. events, each shown as it comes
      const put = (kind, qid) => (events) => setFetched((f) => ({ ...f, [kind]: { ...f[kind], [qid]: events } }));
      for (const q of need.placeEvents) await step(`place:${q.qid}:${q.from}:${q.to}`, () => wd.placeEvents(q.qid, q.from, q.to), put("place", q.qid));
      for (const q of need.placePeople) await step(`people:${q.qid}:${q.from}:${q.to}`, () => wd.placePeople(q.qid, q.from, q.to), put("people", q.qid));
      if (need.global) await step(`global:${need.global.from}:${need.global.to}`, () => wd.globalEvents(need.global.from, need.global.to), (g) => setFetched((f) => ({ ...f, global: g })));
      // today's Romania (Q218) has so many items that its query is the slowest: it comes last
      const states = [...need.stateEvents].sort((a, b) => (a.qid === "Q218") - (b.qid === "Q218"));
      for (const q of states) await step(`state:${q.qid}:${q.from}:${q.to}`, () => wd.stateEvents(q.qid, q.from, q.to), put("state", q.qid));
      if (alive && refreshing) setRefreshing(0);
      if (alive) setStatus({ loading: false, error: failed ? `Wikidata did not answer ${failed} lookup${failed === 1 ? "" : "s"} (busy or offline); they are tried again next time. Showing what arrived, the cache and the built-in history.` : "", done: count, total: pending.length });
    }, debounceMs);
    return () => { alive = false; clearTimeout(timer); };
  }, [source, boardKey, resolved, histories, notablePeople, refreshing]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Look everything up again on Wikidata (the place matches you chose are kept). */
  const refresh = async () => {
    if (source !== "wikidata") return;
    await (wikidata ?? wikidataFor(storage)).refresh();
    done.current.clear();
    setRefreshing((n) => n + 1);
  };

  /** You choose the place of a text (a Wikidata choice, a placeId, or "none"): a confirmed link. */
  const choose = async (key, choice) => {
    const g = await gazetteer();
    if (!g) return;
    const next = await g.linkFromLanes(g.library, { placeLinks: {}, placeLinkAuto: {} }, key, choice);
    updateProject((p) => {
      const auto = { ...(p.settings?.placeLinkAuto ?? {}) };
      delete auto[key];
      return { ...p, settings: { ...p.settings, placeLinks: { ...(p.settings?.placeLinks ?? {}), ...next.placeLinks }, placeLinkAuto: auto } };
    });
    setGazVersion((n) => n + 1);
  };

  // your records at the linked places of the board (reviewer's choices, 2026-12-16): read from the library, no network
  const [records, setRecords] = useState({ items: [], undated: {}, unlinked: {}, lists: {}, unlinkedEntries: {} });
  // the board's own Local chips linked to a place (a text that joins another's chip is not one; lanes.js chipAliases)
  const linkedChips = useMemo(() => {
    const keys = [...placesOfBoard(board, {}).keys()];
    const aliases = chipAliases(keys, shown ?? {});
    return keys.filter((k) => !(k in aliases) && shown?.[k] && shown[k] !== "none" && shown[k].placeId).map((key) => ({ key, placeId: shown[key].placeId, label: shown[key].label }));
  }, [shown, boardKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const chipsKey = JSON.stringify(linkedChips);
  useEffect(() => {
    if (!withRecords || !linkedChips.length) { setRecords((r) => (r.items.length || Object.keys(r.unlinked).length ? { items: [], undated: {}, unlinked: {}, lists: {}, unlinkedEntries: {} } : r)); return undefined; }
    let alive = true;
    (async () => {
      const g = await gazetteer();
      if (!g || !alive) return;
      const [snap, { collectPlaceTexts }, { unlinkedFor, nameCores }] = await Promise.all([g.library.searchIndex.snapshot(), import("../gazetteer/linking.js"), import("../context/unlinkedRecords.js")]);
      // records read at a chip's place (any of its names) but not linked yet: the chip says so (reviewer's choices, 2026-12-16)
      const named = await Promise.all(linkedChips.map(async (c) => ({ ...c, names: nameCores(await g.library.places.namesOf(c.placeId)) })));
      const unlinked = unlinkedFor(collectPlaceTexts(snap, null), named);
      // the place lists (PR #37): every record of a chip, and the ones read there but not linked yet
      const unlinkedEntries = Object.fromEntries(Object.entries(unlinked).map(([k, v]) => [k, recordEntriesFor(snap, v.recordIds)]));
      if (alive) setRecords({ ...recordMarksFor(snap, linkedChips), unlinked, unlinkedEntries });
    })().catch(() => {});
    return () => { alive = false; };
  }, [withRecords, chipsKey, recordsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const lanes = useMemo(() => buildLanes({
    people: board, resolved: shown ?? {}, histories, fetched, own: project?.contextEvents ?? [], filters: project?.settings?.ctxFilters ?? {}, source, notablePeople, records: records.items, undatedRecords: records.undated, unlinkedRecords: records.unlinked,
  }), [boardKey, shown, histories, fetched, project?.contextEvents, project?.settings?.ctxFilters, source, notablePeople, records]); // eslint-disable-line react-hooks/exhaustive-deps
  // a Local chip's whole list (its keys merged: one place, one chip)
  const placeRecords = useCallback((chip) => placeRecordList(records.lists, chip?.keys ?? [chip?.key], records.unlinkedEntries), [records]);
  return { lanes, placeRecords, source, resolved: shown ?? {}, choose, notablePeople, refresh, loading: status.loading, error: status.error, progress: status.loading ? { done: status.done ?? 0, total: status.total ?? 0 } : null, wikidata: source === "wikidata" ? (wikidata ?? wikidataFor(storage)) : null };
}
