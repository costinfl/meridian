import React, { useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { idxIndex, entryKey, recordUrl } from "../../archives/idxIndex.js";
import { saveIndexEntries, savedEntries } from "../../conclusions/indexRecords.js";
import { currentLinks } from "../../conclusions/personaLinks.js";
import { getOwnGivenNames } from "../../conclusions/givenNames.js";
import { INDEX_METHOD } from "../../conclusions/matching.js";
import { indexMatches, peopleToSearch, searchable, searchPrint, searchYears, searchName, MAX_PEOPLE } from "../../resolve/indexMatch.js";
import { indexSearchState, recordIndexSearch, forgetIndexSearch, proposeIndexLink } from "../../conclusions/indexRecords.js";
import { displayName } from "../../models/project.js";
import { Attribution } from "./ArchivesSection.jsx";
import { today } from "../../conclusions/researchLog.js";
import { useResearchLog } from "../research/ResearchList.jsx";

// Matches → the Archives indexes, on demand (Archives indexes, part B): the index is searched for tree people (each
// person's name, years around their life, the counties of their places), after you agree to the download; the rows
// are scored like any record (src/resolve/indexMatch.js) and the good ones are listed. Nothing is saved or linked
// until you press Save and match, which saves the entry and proposes it for the person (a candidate, accepted above).

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mono = { font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const primary = { ...btnStyle(true), padding: "2px 8px", fontSize: 11 };
const card = { border: `1px solid ${C.rule}`, borderRadius: 3, background: "#fff", padding: 8, marginBottom: 8 };
const EVENT = { b: "birth", m: "marriage", d: "death", o: "" };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const mb = (bytes) => (bytes < 1e5 ? "less than 0.1 MB" : `about ${(bytes / 1e6).toFixed(1)} MB`);
const shownDate = (e) => (e.date && !String(e.date).startsWith("#") ? e.date : e.year || e.date || "");

// "Not this one" is remembered for the session (the page's lifetime), not saved
const notThis = new Set();
/** Tests: forget the session's "Not this one". */
export function resetNotThis() { notThis.clear(); }

/**
 * @param {{ library, storage, project, onProjectChange, snapshot, profiles: Map, idx?, onSaved?: () => void }} props
 */
export default function IndexMatches({ library, storage, project, onProjectChange, snapshot, profiles, idx: injected = null, onSaved = null }) {
  const idx = useMemo(() => injected ?? idxIndex(), [injected]);
  const [ask, setAsk] = useState(null);         // { people, estimate }
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [hits, setHits] = useState(null);       // [{ personId, entry, score, signals }]
  const [generatedAt, setGeneratedAt] = useState(null);
  const [nothing, setNothing] = useState(null);   // of the last search: the people with nothing in the index that looks like them
  const log = useResearchLog(project, onProjectChange);
  const [, setTick] = useState(0);

  const people = project?.people ?? [];
  const byId = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p])), [people]);
  const indexLinked = useMemo(() => new Set(currentLinks(project ?? {}).filter((l) => l.method === INDEX_METHOD).map((l) => l.personId)), [project]);
  // who was searched, as they were then (PR #45 review, a): the next run goes on with the others
  const searched = useMemo(() => indexSearchState(project).searched, [project]);
  const candidates = useMemo(() => peopleToSearch(people, { displayName, linkedIds: indexLinked, searched }), [people, indexLinked, searched]);
  const eligible = useMemo(() => searchable(people, displayName).length, [people]);
  const done = eligible - peopleToSearch(people, { displayName, searched, limit: Infinity }).length;

  const prepare = async () => {
    setBusy("Reading the index's list of files…"); setMessage("");
    try {
      const estimate = await idx.estimate(candidates.map((p) => searchName(displayName(p))));
      setAsk({ people: candidates, estimate });
    } catch (e) { setMessage(`The Archives index could not be reached (${e.message}).`); }
    setBusy("");
  };

  const run = async () => {
    const list = ask.people;
    setAsk(null); setHits(null); setNothing(null);
    const found = [], ok = [], partly = new Set(), known = new Set();   // registers not read; entries saved for them before
    let failed = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      setBusy(`Searching the Archives indexes: ${i + 1} of ${list.length} (${displayName(p)})…`);
      try {
        const places = [p.birth?.place, p.death?.place].filter(Boolean);
        const counties = new Set((await Promise.all(places.map((pl) => idx.countyOfPlace(pl).catch(() => "")))).filter(Boolean));
        const r = await idx.search({ name: searchName(displayName(p)), county: [...counties], ...searchYears(p) });
        setGeneratedAt(r.generatedAt);
        if (r.entries.length) found.push({ personId: p.id, entries: r.entries });
        ok.push(p);
        if (r.more) partly.add(p.id);
      } catch { failed++; }
    }
    try {
      // entries saved and linked to the person before (any status) are not offered again
      const saved = await savedEntries(library, found.flatMap((f) => f.entries));
      const linked = new Set(currentLinks(project).map((l) => `${l.personaId}>${l.personId}`));
      const skip = new Set(notThis);
      for (const f of found) for (const e of f.entries) {
        const s = saved.get(entryKey(e));
        if (s?.personaId && linked.has(`${s.personaId}>${f.personId}`)) { skip.add(`${f.personId}|${entryKey(e)}`); known.add(f.personId); }
      }
      const givenNames = await getOwnGivenNames(storage);
      const out = indexMatches({
        found, people: people.map((p) => ({ ...p, name: displayName(p) || p.name || "" })), families: project.families ?? [], links: currentLinks(project),
        personaProfiles: profiles ?? new Map(), displayName: (p) => p.name, nameVariants: snapshot?.nameVariants ?? [], skip, keyOf: entryKey, givenNames,
      });
      setHits(out);
      // searched: those the index could be read for and that have nothing waiting here (a person with entries listed
      // is searched again next time, until you saved or passed over them)
      const waiting = new Set(out.map((h) => h.personId));
      const prints = Object.fromEntries(ok.filter((p) => !waiting.has(p.id)).map((p) => [p.id, searchPrint(p, displayName)]));
      if (Object.keys(prints).length) onProjectChange((latest) => recordIndexSearch(latest, prints));
      setNothing(ok.filter((p) => !waiting.has(p.id) && !partly.has(p.id) && !known.has(p.id)).map((p) => p.id));
      setMessage(`Searched ${plural(list.length, "person", "people")}${failed ? ` (${failed} could not be searched)` : ""}: ${out.length ? `${plural(out.length, "entry looks", "entries look")} like people of your tree.` : "nothing that looks like people of your tree."}`);
    } catch (e) { setMessage(e.message); }
    setBusy("");
  };

  // one hit, a person's hits or all listed (part C): saved in one go, then each proposed for its person on the project
  // as it is now (not as it was when the search began); nothing is accepted here
  const saveAndMatch = async (list) => {
    setBusy("Saving…");
    try {
      const r = await saveIndexEntries({ library, storage, project: null, entries: list.map((h) => h.entry), generatedAt });
      const pairs = list.map((h, i) => [h.personId, r.saved[i]?.personaId]).filter(([, personaId]) => personaId);
      if (pairs.length) onProjectChange((latest) => pairs.reduce((p, [personId, personaId]) => proposeIndexLink(p, personId, personaId), latest));
      const gone = new Set(list);
      setHits((x) => x.filter((y) => !gone.has(y)));
      const who = [...new Set(list.map((h) => h.personId))];
      setMessage(list.length === 1
        ? `Saved ${list[0].entry.name}'s index entry; proposed for ${displayName(byId[list[0].personId])} under Waiting (above): accept it there.`
        : `Saved ${list.length} entries and proposed them for ${who.length === 1 ? displayName(byId[who[0]]) : plural(who.length, "person", "people")} under Waiting (above): accept them there.`);
      onSaved?.();
    } catch (e) { setMessage(`Not saved: ${e.message}`); }
    setBusy("");
  };
  const dismiss = (h) => { notThis.add(`${h.personId}|${entryKey(h.entry)}`); setHits((x) => x.filter((y) => y !== h)); setTick((t) => t + 1); };

  const perPerson = new Map();
  for (const h of hits ?? []) { if (!perPerson.has(h.personId)) perPerson.set(h.personId, []); perPerson.get(h.personId).push(h); }
  if (!project) return null;
  return (
    <div data-testid="index-matches" style={{ margin: "8px 0" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button style={mini} disabled={!!busy || !!ask || !candidates.length} onClick={prepare}
          title="Search the National Archives' name indexes (through Stare Civilă IDX Finder) for people of your tree with a name and a year">
          Search the Archives indexes for {plural(candidates.length, "person", "people")}…
        </button>
        {done > 0 && !busy && !ask && <button style={mini} title="Search everyone again, also those searched before and unchanged since" onClick={() => onProjectChange((latest) => forgetIndexSearch(latest))}>Search everyone again</button>}
        <span role="status" data-testid="index-matches-status" style={small}>{busy || message || [
          done ? `${done} of ${eligible} searched before (searched again when their name, years or places change).` : "",
          eligible - done > MAX_PEOPLE ? `The next ${MAX_PEOPLE} of ${eligible - done}; those not yet found in the index first.` : "",
        ].filter(Boolean).join(" ")}</span>
      </div>
      {ask && (
        <div data-testid="index-matches-ask" style={{ ...card, background: C.paperHi, marginTop: 6 }}>
          <div style={{ ...small, color: C.ink }}>
            Search the Archives indexes for {plural(ask.estimate.searchable, "person", "people")}? Each name is searched within 5 years of their
            dates, in the counties of their places. It downloads {mb(ask.estimate.bytes)} ({plural(ask.estimate.files, "index file", "index files")}) from
            Stare Civilă IDX Finder; nothing is saved or linked until you choose.
            {ask.estimate.skipped ? ` ${plural(ask.estimate.skipped, "name is", "names are")} too short or too common to search.` : ""}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <button style={primary} disabled={!ask.estimate.searchable} onClick={run}>Search</button>
            <button style={mini} onClick={() => setAsk(null)}>Cancel</button>
          </div>
        </div>
      )}
      {!busy && nothing?.length > 0 && (
        <button style={{ ...mini, marginTop: 6 }} title={nothing.map((id) => displayName(byId[id])).join(", ")} onClick={() => {
          log.put("searches", { where: "National Archives name indexes (IDX)", personIds: nothing, lookedFor: "Each one's name, in the counties of their places", result: "nothing", lookedAt: today(), origin: "archives-index",
            note: `The years around each life. No entry that looks like them.${generatedAt ? ` Index of ${String(generatedAt).slice(0, 10)}.` : ""}` }, "Added to the research log.");
          setNothing(null);
        }}>Log “nothing found” for {plural(nothing.length, "person", "people")}</button>)}
      {log.notice}
      {hits?.length > 0 && (
        <div data-testid="index-hits" style={{ marginTop: 6 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "4px 0" }}>
            <span style={{ font: "700 12px Archivo, sans-serif", color: C.ink }}>From the Archives indexes ({hits.length})</span>
            {hits.length > 1 && <button style={mini} disabled={!!busy} onClick={() => saveAndMatch(hits)}>Save and match all listed ({hits.length})</button>}
          </div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {hits.map((h) => {
              const e = h.entry, reg = e.register;
              return (
                <li key={`${h.personId}|${entryKey(e)}`} data-testid="index-hit" style={card}>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                    <div style={{ ...small, color: C.ink, minWidth: 220 }}>
                      <b>{e.name}</b> · {[EVENT[e.kind] || e.event, shownDate(e), e.place].filter(Boolean).join(", ")}
                      <div style={mono}>{reg ? `${reg.title}${reg.call ? ` · ${reg.call}` : ""}${reg.county ? ` · ${reg.county}` : ""}` : `register ${e.registerId}`}{e.act ? ` · act ${e.act}` : ""}{e.image ? ` · image ${e.image}` : ""}</div>
                    </div>
                    <div style={{ font: "700 13px Archivo, sans-serif", color: C.slate, alignSelf: "center" }} aria-label={`score ${h.score}`}>{h.score.toFixed(2)} →</div>
                    <div style={{ ...small, color: C.ink, alignSelf: "center" }}>{displayName(byId[h.personId])}{byId[h.personId]?.birth?.year ? ` (b. ${byId[h.personId].birth.year})` : ""}</div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                    <button style={primary} disabled={!!busy} onClick={() => saveAndMatch([h])}>Save and match</button>
                    {perPerson.get(h.personId)?.[0] === h && perPerson.get(h.personId).length > 1 && <button style={mini} disabled={!!busy} onClick={() => saveAndMatch(perPerson.get(h.personId))}>Save and match all {perPerson.get(h.personId).length} for {displayName(byId[h.personId])}</button>}
                    <button style={mini} onClick={() => dismiss(h)}>Not this one</button>
                    <button style={mini} onClick={() => window.open(recordUrl(e.registerId), "_blank", "noopener")}>Open on the Archives site</button>
                  </div>
                </li>
              );
            })}
          </ul>
          <Attribution generatedAt={generatedAt} />
        </div>
      )}
    </div>
  );
}
