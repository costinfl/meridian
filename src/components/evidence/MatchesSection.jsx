import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { prepareRecords, recordPart } from "../../graph/projection.js";
import { parentLinks } from "../../graph/kinship.js";
import { personaProfiles, personDraft } from "../../resolve/profiles.js";
import { createResolveClient, runMatching } from "../../workers/resolveClient.js";
import { currentLinks } from "../../conclusions/personaLinks.js";
import {
  waitingMatches, MANUAL_METHOD, INDEX_METHOD, AGENT_METHOD, openGroups, matchingState, acceptMatch, rejectMatch, linkMatchTo, createPersonFromPersonas,
  linkGroupTo, dismissGroup, removeFromGroup, variantSuggestions, setMatchingWeights, unlinkMatch, acceptedLinks,
} from "../../conclusions/matching.js";
import { calibrationReport, MIN_DECISIONS } from "../../resolve/calibration.js";
import { DEFAULT_WEIGHTS, DEFAULT_THRESHOLD } from "../../resolve/score.js";
import { groupReasons, reasonsLine } from "../../resolve/groups.js";
import { displayName } from "../../models/project.js";
import { HitCrop, MEANING_SETTING } from "./SearchSection.jsx";
import { createSearchClient } from "../../workers/searchClient.js";
import { personaSentences, personNoteTexts } from "../../search/passages.js";
import LatinHint from "./LatinHint.jsx";
import { nameCensus, suggestionsForPerson, notPairsOf, withNotPairs, notPairKey } from "../../resolve/nameVariantSuggest.js";
import IndexMatches from "./IndexMatches.jsx";
import { noteFactOffers, addNoteFact, skipNoteFact } from "../../conclusions/noteFacts.js";
import { personRecordsFor } from "../../conclusions/personRecords.js";
import { addRecordFact, applyRecordFact, undoRecordFact } from "../../conclusions/recordFacts.js";
import { addRecordRelative, applyRecordRelative, undoRecordRelative, linkRecordPerson, undoRecordLink } from "../../conclusions/recordRelatives.js";

// Matches (P9.T4): who in the records is who in the tree. "Find matches" runs locally (no AI, no cost) and proposes
// candidates; nothing is linked until you decide here. Rejected pairs are never proposed again.

const DECIDED_BY = "user";
const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mono = { font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const primary = { ...btnStyle(true), padding: "2px 8px", fontSize: 11 };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "2px 6px" };
const card = { border: `1px solid ${C.rule}`, borderRadius: 3, background: "#fff", padding: 8, marginBottom: 8 };
const SIGNAL_LABELS = { given: "given name", surname: "surname", date: "dates", sex: "sex", place: "place", occupation: "work", relatives: "relatives", fan: "people around" };
const BANDS = [["", "any score"], ["0.9", "0.90 and up"], ["0.8", "0.80–0.90"], ["0.7", "0.70–0.80"]];
const inBand = (s, b) => !b || (b === "0.9" ? s >= 0.9 : b === "0.8" ? s >= 0.8 && s < 0.9 : s < 0.8);
const yearOf = (day) => new Date((day - 2440588) * 864e5).getUTCFullYear();   // day: a Julian day number
/** Years of a range of days. Within one year it is the year of its middle: a year of the old calendar ends in January of ours. */
export const range = (r) => { if (!r) return ""; const a = yearOf(r[0]), b = yearOf(r[1]); return a === b ? String(a) : r[1] - r[0] <= 367 ? String(yearOf((r[0] + r[1]) / 2)) : `${a}–${b}`; };
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "");

// the graded place signal in words (Phase 9 close-out)
const PLACE_WORDS = { 1: "same place", 0.8: "same parish or near", 0.65: "same district", 0.5: "same county", 0.3: "elsewhere", 0.15: "far apart" };
function Signals({ signals, detail, meaning = null }) {
  const parts = Object.entries(SIGNAL_LABELS).filter(([k]) => signals?.[k] != null)
    .map(([k, label]) => `${label} ${Number(signals[k]).toFixed(2)}${k === "place" && PLACE_WORDS[signals[k]] ? ` (${PLACE_WORDS[signals[k]]})` : ""}`);
  const rel = (signals?.relativesMatched ?? detail?.relatives ?? []).map((m) => `${m.relation} ${m.a} ↔ ${m.b}`);
  return (
    <div data-testid="match-signals" style={mono}>
      {signals?.note && <span data-testid="note-reason" style={{ color: C.ink }}>note on the entry of {signals.entryName}<LatinHint text={signals.entryName} />{parts.length ? " · " : ""}</span>}
      {parts.join(" · ")}{rel.length ? ` · ${rel.join("; ")}` : ""}
      {signals?.usesProposed && <span style={{ color: C.rel[1] }}> · based on proposed values</span>}
      {signals?.tieBrokenByPlace && <span data-testid="tie-broken"> · lowered: a namesake of the record's parish scores about as high</span>}
      {meaning && <span data-testid="meaning-reason" title={`Closeness in meaning ${meaning.score.toFixed(2)}: a hint, not a match by itself`}> · the record's “{meaning.value}” agrees in meaning with your note “{meaning.note.length > 90 ? `${meaning.note.slice(0, 90)}…` : meaning.note}”</span>}
      {signals?.namesakes > 0 && <span data-testid="common-name" style={{ color: C.rel[1] }}> · a common name: {signals.namesakes} namesakes of that age in your records; check with care</span>}
    </div>
  );
}

/** How good the proposals were, from your decisions; suggested weights only on request. */
function Calibration({ project, onProjectChange }) {
  const report = useMemo(() => calibrationReport(currentLinks(project), { weights: matchingState(project)?.weights ?? DEFAULT_WEIGHTS }), [project]);
  const custom = matchingState(project)?.weights;
  const th = { textAlign: "left", font: "600 11px Archivo, sans-serif", color: C.inkSoft, padding: "1px 8px 1px 0" };
  const td = { ...mono, padding: "1px 8px 1px 0" };
  return (
    <details data-testid="calibration" style={{ ...small, margin: "6px 0" }}>
      <summary style={{ cursor: "pointer" }}>How good are the proposals? ({report.decisions} decided: {report.accepted} accepted, {report.rejected} rejected)</summary>
      {report.decisions === 0 ? <div>Accept or reject some proposals first.</div> : (
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap", marginTop: 4 }}>
          <table><thead><tr><th style={th}>Score</th><th style={th}>Decided</th><th style={th}>Accepted</th></tr></thead>
            <tbody>{report.bands.map((b) => <tr key={b.label}><td style={td}>{b.label}</td><td style={td}>{b.n}</td><td style={td}>{b.rate == null ? "—" : `${Math.round(b.rate * 100)}%`}</td></tr>)}</tbody></table>
          <table><thead><tr><th style={th}>Signal</th><th style={th}>Accepted (mean)</th><th style={th}>Rejected (mean)</th></tr></thead>
            <tbody>{report.signals.map((x) => <tr key={x.signal}><td style={td}>{SIGNAL_LABELS[x.signal]}</td><td style={td}>{x.accepted ?? "—"}</td><td style={td}>{x.rejected ?? "—"}</td></tr>)}</tbody></table>
        </div>
      )}
      {report.suggestion ? (
        <div data-testid="calibration-suggestion" style={{ marginTop: 4 }}>
          Suggested from your decisions: {Object.entries(report.suggestion.weights).map(([k, v]) => `${SIGNAL_LABELS[k]} ${v.toFixed(2)}`).join(" · ")}; propose from {report.suggestion.threshold.toFixed(2)}.{" "}
          <button style={mini} onClick={() => onProjectChange((p) => setMatchingWeights(p, report.suggestion))}>Use these weights</button>
        </div>
      ) : report.decisions > 0 && <div style={{ marginTop: 4 }}>Weights can be suggested after {MIN_DECISIONS} decisions with both accepts and rejects.</div>}
      {custom && (
        <div style={{ marginTop: 4 }}>Your weights are in use (propose from {(matchingState(project)?.threshold ?? DEFAULT_THRESHOLD).toFixed(2)}).{" "}
          <button style={mini} onClick={() => onProjectChange((p) => setMatchingWeights(p, null))}>Back to the standard weights</button></div>
      )}
    </details>
  );
}

function PersonaSide({ library, prof, rec, box, onOpen }) {
  if (!prof) return <div style={small}>(this record is no longer in the library)</div>;
  return (
    <div style={{ display: "flex", gap: 8, minWidth: 0, flex: "1 1 280px" }}>
      {rec?.pageId && box && <HitCrop library={library} hit={{ pageId: rec.pageId, box }} />}
      <div style={{ minWidth: 0 }}>
        <div style={{ font: "700 12.5px Archivo, sans-serif", color: C.ink }}>“{prof.nameAsWritten}”<LatinHint text={prof.nameAsWritten} /> <span style={{ ...small, fontWeight: 400 }}>as {prof.role}</span></div>
        <div style={small}>{rec?.kind}{rec?.dateLabel ? ` · ${rec.dateLabel}` : ""}{rec?.placeText ? ` · ${rec.placeText}` : ""}</div>
        <div style={small}>{prof.birth ? `born ${range(prof.birth)}` : ""}{prof.sex ? ` · ${prof.sex === "M" ? "man" : "woman"}` : ""}</div>
        {prof.relatives.length > 0 && <div style={small}>{prof.relatives.map((r) => `${r.relation}: ${r.name}`).join(" · ")}</div>}
        {onOpen && rec?.pageId && <button style={{ ...mini, marginTop: 4 }} onClick={() => onOpen(rec)}>Open page</button>}
      </div>
    </div>
  );
}

function PersonSide({ person, byId }) {
  if (!person) return <div style={small}>(person not in this project)</div>;
  const nameOf = (id) => (byId[id] ? displayName(byId[id]) : "");
  const rels = [...parentLinks(person).map((x) => `${x.adoptive ? "adoptive " : ""}${x.role}: ${nameOf(x.id)}`), ...(person.spouseIds ?? []).map((s) => `spouse: ${nameOf(s)}`)].filter(Boolean);
  return (
    <div style={{ flex: "1 1 220px", minWidth: 0 }}>
      <div style={{ font: "700 12.5px Archivo, sans-serif", color: C.ink }}>{displayName(person)}</div>
      <div style={small}>{person.birth?.year ?? "?"}–{person.death?.year ?? "…"}{person.birth?.place ? ` · born ${person.birth.place}` : ""}</div>
      {rels.length > 0 && <div style={small}>{rels.join(" · ")}</div>}
    </div>
  );
}

/** Waiting matches and groups shown at a time (Show more adds as many again). */
const LIST_PAGE = 20;

function PersonPicker({ people, label, onPick, exclude }) {
  const [v, setV] = useState("");
  return (
    <span style={{ display: "inline-flex", gap: 4 }}>
      <select aria-label={label} value={v} onChange={(e) => setV(e.target.value)} style={input}>
        <option value="">{label}…</option>
        {people.filter((p) => p.id !== exclude).map((p) => <option key={p.id} value={p.id}>{displayName(p)}{p.birth?.year ? ` (${p.birth.year})` : ""}</option>)}
      </select>
      <button style={mini} disabled={!v} onClick={() => onPick(v)}>Link</button>
    </span>
  );
}

/** @param {{ library, project, onProjectChange: (updater) => void, onOpen?: (record) => void }} props */
export default function MatchesSection({ library, storage = null, project, onProjectChange, onOpen, idx = null, searchClient = null }) {
  const [snapshot, setSnapshot] = useState(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState({ personId: "", band: "" });
  const [suggest, setSuggest] = useState([]);           // name variant suggestions after accepts
  const [linkedFilter, setLinkedFilter] = useState("");
  const [linkedShown, setLinkedShown] = useState(20);
  // waiting matches and groups shown a page at a time (large-library performance, 2026-12-19): each row has a picker of
  // the whole tree, so thousands of rows at once took the page half a minute to draw
  const [waitingShown, setWaitingShown] = useState(LIST_PAGE);
  const [groupsShown, setGroupsShown] = useState(LIST_PAGE);
  useEffect(() => { setWaitingShown(LIST_PAGE); }, [filter.personId, filter.band]);
  const [offers, setOffers] = useState([]);            // stamps' and notes' events that can go on the timeline
  // after an accept, the fact the record gives that the person lacks (PR #38 review, b): { personId, personName, recordId, offer }
  const [factOffer, setFactOffer] = useState(null);
  const [factDone, setFactDone] = useState(null);       // { text, undo }
  // the relatives the accepted record gives (relatives from a record, 2026-12-17): { personId, personName, recordId, kind, offers, done: { key: { text, undo } } }
  const [relCard, setRelCard] = useState(null);
  const clientRef = useRef(null);
  useEffect(() => () => { clientRef.current?.close(); clientRef.current = null; }, []);

  const reload = async () => setSnapshot(await library.searchIndex.snapshot());
  useEffect(() => { reload().catch((e) => setError(e.message)); }, [library]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let off = false;
    if (library && project) noteFactOffers({ library, project }).then((o) => { if (!off) setOffers(o); }).catch(() => {});
    return () => { off = true; };
  }, [library, project]);
  const addOffer = async (o) => {
    try {
      const next = await addNoteFact({ library, project, offer: o, decidedBy: DECIDED_BY });
      onProjectChange(() => next);
      setMessage(o.action === "attach" ? `Attached to ${o.personName}'s ${o.factKind === "death" ? "death" : `“${o.existingLabel}”`} as evidence.` : `Added to ${o.personName}'s timeline: ${o.label}, ${o.year}.`);
      await reload();
    } catch (e) { setError(e.message); }
  };

  const addFactOffer = async (f) => {
    const factId = f.offer.factKind === "event" ? crypto.randomUUID() : null;
    const before = f.offer.factKind === "event" ? null : (project.people ?? []).find((p) => p.id === f.personId)?.[f.offer.factKind] ?? null;
    try {
      await addRecordFact({ library, project, personId: f.personId, recordId: f.recordId, offer: f.offer, decidedBy: DECIDED_BY });   // checks, confirms
      onProjectChange((latest) => applyRecordFact(latest, { personId: f.personId, recordId: f.recordId, offer: f.offer, factId }).project);
      setFactOffer(null);
      setFactDone({ text: `Added ${f.offer.label} to ${f.personName}'s timeline: ${f.offer.year}${f.offer.place ? `, ${f.offer.place}` : ""}. The record is attached as its evidence.`,
        undo: () => { onProjectChange((latest) => undoRecordFact(latest, { personId: f.personId, factKind: f.offer.factKind, factId, before, assertionIds: f.offer.assertionIds })); setFactDone({ text: "Undone. The record's values stay confirmed." }); } });
      await reload();
    } catch (e) { setError(e.message); }
  };

  const addRelativeOffer = async (o) => {
    const c = relCard, newId = o.otherPersonId ? null : `p_${crypto.randomUUID().slice(0, 8)}`;
    const mark = (res) => setRelCard((x) => (x && x.recordId === c.recordId ? { ...x, done: { ...x.done, [o.key]: res } } : x));
    try {
      await addRecordRelative({ library, project, personId: c.personId, recordId: c.recordId, offer: o, decidedBy: DECIDED_BY, newId });   // checks, confirms
      let done = null;
      onProjectChange((latest) => { const out = applyRecordRelative(latest, { personId: c.personId, recordId: c.recordId, offer: o, decidedBy: DECIDED_BY, newId }); done = out.done; return out.project; });
      mark({ text: `Added ${o.otherName} as ${c.personName}'s ${o.word}.${o.otherPersonId ? "" : " New person made from the record and linked to it."}`,
        undo: () => { if (done) onProjectChange((latest) => undoRecordRelative(latest, done)); mark({ text: `Undone.${o.needsConfirm ? " The record's relation stays confirmed." : ""}` }); } });
      await reload();
    } catch (e) { setError(e.message); }
  };

  // the record's bride is the wife already on the timeline (PR #39 review, a)
  const linkSame = (n, to) => {
    const c = relCard;
    const mark = (res) => setRelCard((x) => (x && x.recordId === c.recordId ? { ...x, done: { ...x.done, [n.key]: res } } : x));
    try {
      linkRecordPerson(project, { personaId: n.otherPersonaId, personId: to.personId, decidedBy: DECIDED_BY });   // checks
      let done = null;
      onProjectChange((latest) => { const out = linkRecordPerson(latest, { personaId: n.otherPersonaId, personId: to.personId, decidedBy: DECIDED_BY }); done = out.done; return out.project; });
      mark({ text: `Linked: ${n.otherName} in this record is ${to.name}.`, undo: () => { if (done) onProjectChange((latest) => undoRecordLink(latest, done)); mark({ text: "Undone." }); } });
    } catch (e) { setError(e.message); }
  };

  const profiles = useMemo(() => (snapshot ? personaProfiles(snapshot) : new Map()), [snapshot]);
  const records = useMemo(() => {
    if (!snapshot) return { byId: new Map(), boxOf: () => null };
    const ctx = prepareRecords(snapshot);
    const byId = new Map();
    for (const id of ctx.records.keys()) { const part = recordPart(ctx, id); if (part) byId.set(id, part.record); }
    const regions = new Map(snapshot.regions.map((r) => [r.id, r]));
    const personaRegion = new Map(snapshot.personas.map((p) => [p.id, p.regionId]));
    return { byId, boxOf: (personaId, rec) => regions.get(personaRegion.get(personaId) ?? rec?.regionId)?.box ?? null };
  }, [snapshot]);
  const people = useMemo(() => [...(project?.people ?? [])].sort((a, b) => displayName(a).localeCompare(displayName(b))), [project]);
  const byId = useMemo(() => Object.fromEntries((project?.people ?? []).map((p) => [p.id, p])), [project]);
  // links made by hand and put back to waiting come first (you already looked at them); they have no score
  const byHand = (l) => l.method === MANUAL_METHOD || l.method === INDEX_METHOD || l.method === AGENT_METHOD;   // proposed by you: first
  const waiting = useMemo(() => (project ? waitingMatches(currentLinks(project)) : []).sort((a, b) => (byHand(b) - byHand(a)) || (b.score ?? 0) - (a.score ?? 0)), [project]);
  const shown = waiting.filter((l) => (!filter.personId || l.personId === filter.personId) && (byHand(l) ? !filter.band : inBand(l.score ?? 0, filter.band)));

  // meaning as a reason (PR #50 review, b): when search by meaning is on in this browser, a proposal says when the
  // record's values (occupation, notes such as a cause of death) agree in meaning with your notes on the person.
  // Only shown, never scored or stored: nothing is decided by it (I6).
  const [meaningOn, setMeaningOn] = useState(false);
  const [agree, setAgree] = useState(() => new Map());
  const meaningRef = useRef(null);
  useEffect(() => { storage?.getSetting(MEANING_SETTING).then((x) => setMeaningOn(!!x?.on)).catch(() => {}); }, [storage]);
  useEffect(() => () => { if (!searchClient) { meaningRef.current?.close(); meaningRef.current = null; } }, [searchClient]);
  const sentences = useMemo(() => (snapshot && meaningOn ? personaSentences(snapshot) : new Map()), [snapshot, meaningOn]);
  const meaningPairs = useMemo(() => (meaningOn ? shown.filter((l) => !byHand(l)).slice(0, 50)
    .map((l) => ({ id: l.id, values: sentences.get(l.personaId) ?? [], notes: personNoteTexts(project, l.personId) }))
    .filter((x) => x.values.length && x.notes.length) : []), [meaningOn, sentences, project, shown.map((l) => l.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const pairsKey = JSON.stringify(meaningPairs);
  useEffect(() => {
    if (!meaningPairs.length) return undefined;
    let off = false;
    const client = (meaningRef.current ??= searchClient ?? createSearchClient({ library }));
    client.call("meaningCompare", { pairs: meaningPairs }).then((r) => { if (!off) setAgree(new Map(r.map((x) => [x.id, x]))); }).catch(() => {});
    return () => { off = true; };
  }, [pairsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = openGroups(project);
  const linked = useMemo(() => (project ? acceptedLinks(project) : []), [project]);
  const linkedList = linked.filter((l) => !linkedFilter || l.personId === linkedFilter);
  const METHOD = { "entity-resolution": "from Matches", manual: "by hand", "legacy-import": "from a legacy fact", [INDEX_METHOD]: "from the Archives index", [AGENT_METHOD]: "from a research agent" };
  const last = matchingState(project)?.lastRun;

  // base: the project to match (by default the one shown); prefix: what the click that started the run did
  const find = async (full, { base = project, prefix = "" } = {}) => {
    setBusy(full ? "Rechecking everything…" : "Finding matches…"); setError(""); setMessage(prefix);
    try {
      clientRef.current ??= createResolveClient({ library });
      const { result, apply } = await runMatching({ library, project: base, client: clientRef.current, full });
      let summary = null;
      onProjectChange((latest) => { const r = apply(latest); summary = r; return r.project; });
      const c = result.counts;
      setMessage(`${prefix ? `${prefix} Rechecked: ` : ""}Compared ${c.rawPairs.toLocaleString()} pairs · ${summary?.added ?? c.proposed} proposed · ${c.groups} group${c.groups === 1 ? "" : "s"}${c.skippedRejected ? ` · ${c.skippedRejected} skipped (rejected before)` : ""} · ${c.ms} ms`);
      await reload();
    } catch (e) { setError(e.message); }
    finally { setBusy(""); }
  };
  const decide = (fn, note) => { try { onProjectChange((p) => fn(p).project); if (note) setMessage(note); } catch (e) { setError(e.message); } };
  // Unlink / Back to waiting free a record person: Matches is rechecked in full at once (local, no cost), so they are
  // proposed for other people of the tree without Recheck everything (reviewer decision, 2026-12-15)
  const unlink = (l, wrong) => {
    const note = wrong ? "Unlinked; this pair will not be proposed again." : "Back to waiting.";
    let base;
    try { base = unlinkMatch(project, l.id, { decidedBy: DECIDED_BY, wrong }).project; } catch (e) { setError(e.message); return; }
    decide((p) => unlinkMatch(p, l.id, { decidedBy: DECIDED_BY, wrong }), note);
    if (!busy) find(true, { base, prefix: note });
  };
  const accept = (l) => {
    const prof = profiles.get(l.personaId), person = byId[l.personId];
    decide((p) => acceptMatch(p, l.id, { decidedBy: DECIDED_BY }), `Accepted: “${prof?.nameAsWritten}” is ${displayName(person)}.${l.signals?.note || prof?.noteOf ? " Its event can now go on the timeline (From stamps and notes, above)." : ""}`);
    // the record gives a fact they don't have: offer it here (stamps and notes have their own offers above)
    setFactDone(null); setFactOffer(null); setRelCard(null);
    if (!(l.signals?.note || prof?.noteOf) && snapshot && person) {
      try {
        const recordId = snapshot.personas.find((p) => p.id === l.personaId)?.recordId;
        const after = acceptMatch(project, l.id, { decidedBy: DECIDED_BY }).project;
        const entry = personRecordsFor(snapshot, after, [l.personId], { waiting: false })[l.personId]?.list.find((e) => e.recordId === recordId);
        if (entry?.addOffer) setFactOffer({ personId: l.personId, personName: displayName(person), recordId, kind: entry.kind, offer: entry.addOffer });
        const known = (entry?.relativeNotes ?? []).filter((n) => n.kind === "spouse-known");
        if (entry?.relativeOffers?.length || known.length) setRelCard({ personId: l.personId, personName: displayName(person), recordId, kind: entry.kind, offers: entry.relativeOffers, known, done: {} });
      } catch { /* no offer */ }
    }
    const s = variantSuggestions(prof?.name, displayName(person), snapshot?.nameVariants ?? []);
    // and the Name variants screen's suggestions for this person's names (PR #51 review, a)
    try {
      if (snapshot && person) {
        const census = nameCensus({ snapshot, tree: (project?.people ?? []).map((x) => ({ id: x.id, name: displayName(x) })) });
        for (const x of suggestionsForPerson(census, person.id, { pairs: snapshot.nameVariants ?? [], notPairs: notPairsOf(project), skip: s })) {
          s.push({ canonical: x.a.written, variant: x.b.written, kind: x.kind, why: x.text, notKey: notPairKey(x.kind, x.a.key, x.b.key) });
        }
      }
    } catch { /* no suggestions */ }
    if (s.length) setSuggest((x) => [...x, ...s.filter((n) => !x.some((y) => y.canonical === n.canonical && y.variant === n.variant))]);
  };
  const addVariant = async (v) => {
    try { await library.nameVariants.add({ canonical: v.canonical, variant: v.variant, origin: v.notKey ? "suggested" : "learned", kind: v.kind ?? "both" }); setMessage(`Name variant added: ${v.canonical} – ${v.variant} (${v.kind === "surname" ? "surnames" : v.kind === "given" ? "given names" : "given names and surnames"}).`); }
    catch (e) { setError(e.message); }
    setSuggest((x) => x.filter((y) => y !== v));
    reload();
  };
  const create = (personaIds, groupId = null) => {
    const draft = personDraft(personaIds.map((id) => profiles.get(id)));
    decide((p) => createPersonFromPersonas(p, personaIds, draft, { decidedBy: DECIDED_BY, groupId }), `New person created: ${draft.name}. Add them to the timeline with + relative.`);
  };

  if (!project) return null;
  return (
    <div data-testid="matches-section">
      <div style={{ font: "700 13px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Matches: who in the records is who in your tree</div>
      <div style={small}>
        Find matches compares the people named in records with the people of your tree, and with each other, on this
        device (no AI, no cost). Nothing is linked until you accept it; a rejected match is never proposed again.
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "8px 0" }}>
        <button style={primary} disabled={!!busy || !snapshot} onClick={() => find(false)}>Find matches</button>
        <button style={mini} disabled={!!busy || !snapshot} onClick={() => find(true)} title="Compare everything again, not only what changed since the last run">Recheck everything</button>
        <span role="status" data-testid="matches-status" style={small}>{busy || message || (last ? `Last run ${when(last.at)}: ${last.counts.proposed} proposed, ${last.counts.groups} groups (${last.scope === "all" ? "everything" : "changes only"}).` : "Not run yet.")}</span>
      </div>
      {error && <div role="alert" style={{ ...small, color: C.focus }}>{error}</div>}
      {storage && <IndexMatches library={library} storage={storage} project={project} onProjectChange={onProjectChange} snapshot={snapshot} profiles={profiles} idx={idx} onSaved={() => reload().catch(() => {})} />}
      <Calibration project={project} onProjectChange={onProjectChange} />

      {suggest.length > 0 && (
        <div data-testid="variant-suggestions" style={{ ...card, background: C.paperHi }}>
          {suggest.some((v) => !v.notKey) && <div style={small}>The record spells a name differently from your tree. Pair the spellings so search and matching treat them as one name?</div>}
          {suggest.filter((v) => !v.notKey).map((v) => (
            <span key={`${v.canonical}|${v.variant}`} style={{ display: "inline-flex", gap: 4, marginRight: 10 }}>
              <button style={mini} onClick={() => addVariant(v)}>Add name variant {v.canonical} – {v.variant}</button>
              <button style={{ ...mini, border: "none" }} aria-label={`Ignore ${v.canonical} – ${v.variant}`} onClick={() => setSuggest((x) => x.filter((y) => y !== v))}>×</button>
            </span>
          ))}
          {suggest.some((v) => v.notKey) && <div data-testid="person-variant-suggestions" style={{ ...small, marginTop: 4 }}>Also suggested for this person's names (as in Name variants):</div>}
          {suggest.filter((v) => v.notKey).map((v) => (
            <div key={v.notKey} style={{ ...small, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <span>{v.canonical} – {v.variant} · {v.kind === "surname" ? "surnames" : "given names"} · {v.why}</span>
              <button style={mini} onClick={() => addVariant(v)}>Pair {v.canonical} – {v.variant}</button>
              <button style={mini} onClick={() => { onProjectChange((p) => withNotPairs(p, [v.notKey])); setSuggest((x) => x.filter((y) => y !== v)); }}>Not a pair</button>
              <button style={{ ...mini, border: "none" }} aria-label={`Ignore ${v.canonical} – ${v.variant}`} onClick={() => setSuggest((x) => x.filter((y) => y !== v))}>×</button>
            </div>
          ))}
        </div>
      )}

      {(factOffer || factDone) && (
        <div data-testid="record-fact" style={{ ...card, background: C.paperHi, ...small, color: C.ink, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {factOffer ? <>
            <span>The {factOffer.kind} gives <strong>{factOffer.personName}</strong> a {factOffer.offer.label.toLowerCase()} the timeline doesn't have: {factOffer.offer.year}{factOffer.offer.place ? `, ${factOffer.offer.place}` : ""}.</span>
            <button style={{ ...mini, ...btnStyle(true), padding: "2px 8px", fontSize: 11 }} onClick={() => addFactOffer(factOffer)}
              title={factOffer.offer.needsConfirm ? "The record's date and place are still proposed: this click also confirms them" : undefined}>
              {factOffer.offer.needsConfirm ? `Confirm and add ${factOffer.offer.label}` : `Add ${factOffer.offer.label} from this record`}</button>
            <button style={mini} onClick={() => setFactOffer(null)}>Not now</button>
          </> : <>
            <span role="status">{factDone.text}</span>
            {factDone.undo && <button style={mini} onClick={factDone.undo}>Undo</button>}
          </>}
        </div>
      )}

      {relCard && (
        <div data-testid="record-relatives" style={{ ...card, background: C.paperHi, ...small, color: C.ink }}>
          <div>The {relCard.kind} names relatives of <strong>{relCard.personName}</strong>{relCard.offers.length ? " the timeline doesn't have" : ""}:</div>
          {relCard.known.map((n) => (
            <div key={n.key} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", padding: "2px 0" }}>
              {relCard.done[n.key] ? <>
                <span role="status">{relCard.done[n.key].text}</span>
                {relCard.done[n.key].undo && <button style={mini} onClick={relCard.done[n.key].undo}>Undo</button>}
              </> : <>
                <span>{n.text}</span>
                {n.sameAs.map((to) => <button key={to.personId} style={{ ...mini, ...btnStyle(true), padding: "2px 8px", fontSize: 11 }} onClick={() => linkSame(n, to)}>Same person as {to.name}</button>)}
              </>}
            </div>
          ))}
          {relCard.offers.map((o) => (
            <div key={o.key} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", padding: "2px 0" }}>
              {relCard.done[o.key] ? <>
                <span role="status">{relCard.done[o.key].text}</span>
                {relCard.done[o.key].undo && <button style={mini} onClick={relCard.done[o.key].undo}>Undo</button>}
              </> : <button style={{ ...mini, ...btnStyle(true), padding: "2px 8px", fontSize: 11 }} onClick={() => addRelativeOffer(o)}
                title={o.needsConfirm ? "The record's relation is still proposed: this click also confirms it" : undefined}>{o.label}</button>}
            </div>
          ))}
          {[...relCard.offers, ...relCard.known].some((o) => !relCard.done[o.key]) && <button style={{ ...mini, marginTop: 4 }} onClick={() => setRelCard(null)}>Not now</button>}
        </div>
      )}

      {offers.length > 0 && (
        <div data-testid="note-facts" style={{ ...card, background: C.paperHi }}>
          <div style={{ font: "700 12px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>From stamps and notes</div>
          {offers.map((o) => (
            <div key={o.key} data-testid="note-fact" style={{ ...small, color: C.ink, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", padding: "3px 0" }}>
              <span><strong>{o.personName}</strong> — {o.label} · {o.year}{o.place ? ` · ${o.place}` : ""}<LatinHint text={o.place} />
                {o.action === "attach" && <span style={{ color: o.stance === "contradicts" ? C.focus : C.inkSoft }}> ({o.stance === "contradicts" ? `the timeline says ${o.existingYear}: attach as contradicting evidence` : `already on the timeline${o.existingLabel ? ` as “${o.existingLabel}”` : ""}: attach as evidence`})</span>}
                {o.action === "fill-death" && <span style={{ color: C.inkSoft }}> (no death on the timeline yet)</span>}
              </span>
              <button style={{ ...mini, ...btnStyle(true), padding: "2px 8px", fontSize: 11 }} onClick={() => addOffer(o)}
                title={o.needsConfirm ? "The note's date and place are still proposed: this click also confirms them" : undefined}>
                {o.action === "attach" ? (o.needsConfirm ? "Confirm and attach" : "Attach") : (o.needsConfirm ? "Confirm and add" : "Add to timeline")}
              </button>
              <button style={mini} onClick={() => decide((p) => ({ project: skipNoteFact(p, o.key) }))}>Not this one</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ font: "700 12px Archivo, sans-serif", color: C.ink, margin: "10px 0 4px" }}>Proposed for people of your tree ({waiting.length})</div>
      {waiting.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6, ...small }}>
          <label>Person <select aria-label="Filter by person" value={filter.personId} onChange={(e) => setFilter({ ...filter, personId: e.target.value })} style={input}>
            <option value="">anyone</option>{people.filter((p) => waiting.some((l) => l.personId === p.id)).map((p) => <option key={p.id} value={p.id}>{displayName(p)}</option>)}
          </select></label>
          <label>Score <select aria-label="Filter by score" value={filter.band} onChange={(e) => setFilter({ ...filter, band: e.target.value })} style={input}>
            {BANDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select></label>
        </div>
      )}
      {!waiting.length && <div style={small}>Nothing waiting. {last ? "" : "Press Find matches."}</div>}
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {shown.slice(0, waitingShown).map((l) => {
          const prof = profiles.get(l.personaId), rec = prof ? records.byId.get(prof.recordId) : null;
          return (
            <li key={l.id} data-testid="match-candidate" style={card}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                <PersonaSide library={library} prof={prof} rec={rec} box={prof ? records.boxOf(l.personaId, rec) : null} onOpen={onOpen} />
                {byHand(l)
                  ? (l.method === INDEX_METHOD
                    ? <div data-testid="from-index" style={{ ...small, fontStyle: "italic", alignSelf: "center" }} title="You saved this Archives index entry for this person">from the Archives index →</div>
                    : l.method === AGENT_METHOD ? <div data-testid="from-agent" style={{ ...small, fontStyle: "italic", alignSelf: "center" }} title="A research agent found this for this person">from a research agent →</div>
                    : <div data-testid="by-hand" style={{ ...small, fontStyle: "italic", alignSelf: "center" }} title="You linked this by hand, then put it back to waiting">by hand →</div>)
                  : <div style={{ font: "700 13px Archivo, sans-serif", color: C.slate, alignSelf: "center" }} aria-label={`score ${l.score}`}>{(l.score ?? 0).toFixed(2)} →</div>}
                <PersonSide person={byId[l.personId]} byId={byId} />
              </div>
              {l.method === AGENT_METHOD && l.rationale && <div data-testid="agent-says" style={{ ...small, marginTop: 4, overflowWrap: "anywhere" }}>{l.rationale}</div>}
              <Signals signals={l.signals} meaning={agree.get(l.id) ?? null} />
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                <button style={primary} onClick={() => accept(l)}>Accept</button>
                <button style={mini} onClick={() => decide((p) => rejectMatch(p, l.id, { decidedBy: DECIDED_BY }), "Rejected; it will not be proposed again.")}>Reject</button>
                <PersonPicker people={people} label="Someone else" exclude={l.personId} onPick={(pid) => decide((p) => linkMatchTo(p, l.id, pid, { decidedBy: DECIDED_BY }), `Linked to ${displayName(byId[pid])}.`)} />
                <button style={mini} title="Not anyone in the tree yet: create a person from this record (this proposal is then rejected)" onClick={() => create([l.personaId])}>Create new person</button>
              </div>
            </li>
          );
        })}
      </ul>
      {shown.length > waitingShown && <button data-testid="waiting-more" style={mini} onClick={() => setWaitingShown((n) => n + LIST_PAGE)}>Show more ({shown.length - waitingShown})</button>}

      <details data-testid="linked-list" style={{ margin: "10px 0 4px" }}>
        <summary style={{ font: "700 12px Archivo, sans-serif", color: C.ink, cursor: "pointer" }}>Linked to people of your tree ({linked.length})</summary>
        <div style={{ ...small, margin: "4px 0" }}>
          Every record person you linked, newest first. <strong>Unlink</strong> if a link was wrong (it will not be proposed again);
          <strong> Back to waiting</strong> if you are no longer sure. Proposals rejected only because of that link come back.
        </div>
        {linked.length > 0 && (
          <label style={{ ...small, display: "block", marginBottom: 6 }}>Person <select aria-label="Linked person" value={linkedFilter} onChange={(e) => { setLinkedFilter(e.target.value); setLinkedShown(20); }} style={input}>
            <option value="">anyone</option>{people.filter((p) => linked.some((l) => l.personId === p.id)).map((p) => <option key={p.id} value={p.id}>{displayName(p)}</option>)}
          </select></label>
        )}
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {linkedList.slice(0, linkedShown).map((l) => {
            const prof = profiles.get(l.personaId), rec = prof ? records.byId.get(prof.recordId) : null;
            return (
              <li key={l.id} data-testid="linked-item" style={card}>
                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <PersonaSide library={library} prof={prof} rec={rec} box={prof ? records.boxOf(l.personaId, rec) : null} onOpen={onOpen} />
                  <div style={{ ...small, alignSelf: "center" }}>linked {METHOD[l.method] ?? l.method}{l.decidedAt ? ` · ${new Date(l.decidedAt).toLocaleDateString()}` : ""} →</div>
                  <PersonSide person={byId[l.personId]} byId={byId} />
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <button style={mini} disabled={!!busy} onClick={() => unlink(l, true)}>Unlink (wrong)</button>
                  <button style={mini} disabled={!!busy} onClick={() => unlink(l, false)}>Back to waiting</button>
                </div>
              </li>
            );
          })}
        </ul>
        {linkedList.length > linkedShown && <button style={mini} onClick={() => setLinkedShown((n) => n + 50)}>Show more ({linkedList.length - linkedShown})</button>}
      </details>

      <div style={{ font: "700 12px Archivo, sans-serif", color: C.ink, margin: "10px 0 4px" }}>Same person in several records, not in your tree ({groups.length})</div>
      {!groups.length && <div style={small}>No groups.</div>}
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {groups.slice(0, groupsShown).map((g) => (
          <li key={g.id} data-testid="match-group" style={card}>
            <div style={{ ...small, marginBottom: 4 }}>
              {g.personaIds.length} records · score {g.score.toFixed(2)}{g.usesProposed && <span style={{ color: C.rel[1] }}> · based on proposed values</span>}
            </div>
            {(() => { const why = reasonsLine(g.reasons ?? groupReasons(g.pairs ?? [])); return why ? <div data-testid="group-reasons" style={{ ...small, color: C.ink, marginBottom: 4 }}>Grouped because: {why}</div> : null; })()}
            {g.personaIds.map((id) => {
              const prof = profiles.get(id), rec = prof ? records.byId.get(prof.recordId) : null;
              return (
                <div key={id} style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 6 }}>
                  <PersonaSide library={library} prof={prof} rec={rec} box={prof ? records.boxOf(id, rec) : null} onOpen={onOpen} />
                  <button style={mini} onClick={() => decide((p) => removeFromGroup(p, g.id, id, { decidedBy: DECIDED_BY }), "Removed from the group.")}>Not this one</button>
                </div>
              );
            })}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button style={primary} onClick={() => create(g.personaIds, g.id)}>Create new person from these</button>
              <PersonPicker people={people} label="Link all to" onPick={(pid) => decide((p) => linkGroupTo(p, g.id, pid, { decidedBy: DECIDED_BY }), `Linked to ${displayName(byId[pid])}.`)} />
              <button style={mini} onClick={() => decide((p) => dismissGroup(p, g.id, { decidedBy: DECIDED_BY }), "Not the same; this group will not be proposed again.")}>Not the same</button>
            </div>
          </li>
        ))}
      </ul>
      {groups.length > groupsShown && <button data-testid="groups-more" style={mini} onClick={() => setGroupsShown((n) => n + LIST_PAGE)}>Show more ({groups.length - groupsShown})</button>}
    </div>
  );
}
