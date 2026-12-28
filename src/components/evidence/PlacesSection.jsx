import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { collectPlaceTexts, suggestPlaces, linkPlaceGroup, linkTreePlace, skipPlaceText, linkedPlacesBySource, searchGazetteer, placeUsage } from "../../gazetteer/linking.js";
import { importFromWikidata, importFromGeoNames, createManualPlace, placeLabel } from "../../gazetteer/importer.js";
import { importFromHotar } from "../../gazetteer/hotarImport.js";
import { hotarUrl } from "../../atlas/hotarIndex.js";
import HotarHistory, { JoinedNote, hotarFor } from "./HotarHistory.jsx";
import HotarNews from "./HotarNews.jsx";
import { mergePlaces } from "../../gazetteer/merge.js";
import { createGeoNames, getGeoNamesUsername } from "../../gazetteer/geonames.js";
import { settingsCache } from "../../context/wikidata.js";
import { wikidataFor } from "../../hooks/useContextLanes.js";
import { PLACE_KINDS, HIERARCHIES } from "../../evidence/index.js";
import LatinHint from "./LatinHint.jsx";
import OldLetters from "./OldLetters.jsx";

// Places (gazetteer G4): the place texts of your records and tree, linked to one place list.
//   To link — each text with Meridian's suggestions; you confirm (Link), look it up on Wikidata or GeoNames, or say it
//             is not a place. A record's link is a new confirmed assertion with the same text (history kept).
//   Place list — names over time, parents over time (civil and church), coordinates, what is linked; edit, add a place
//             or parish by hand, refresh from Wikidata, merge two places that are the same.
const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px" };
const h3 = { font: "700 13px Archivo, sans-serif", color: C.ink, margin: "10px 0 4px" };
const PAGE = 30;

/** A place's name with the places above it, at a date. */
function PlaceName({ library, id, when = null, version = 0 }) {
  const [label, setLabel] = useState("…");
  useEffect(() => { let alive = true; placeLabel(library, id, when).then((l) => alive && setLabel(l || "(no name)")).catch(() => alive && setLabel("(gone)")); return () => { alive = false; }; }, [library, id, when, version]);
  return <>{label}</>;
}

/** Choose a place from the list by typing part of a name. */
function PlacePicker({ library, label, onPick, exclude = null }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  useEffect(() => {
    let alive = true;
    if (q.trim().length < 2) { setFound([]); return undefined; }
    searchGazetteer(library, q).then((r) => alive && setFound(r.filter((p) => p.id !== exclude).slice(0, 8)));
    return () => { alive = false; };
  }, [library, q, exclude]);
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 2 }}>
      <input aria-label={label} placeholder="type a place name" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...input, width: 200 }} />
      {found.map((p) => <button key={p.id} style={{ ...mini, textAlign: "left" }} onClick={() => { onPick(p); setQ(""); }}><PlaceName library={library} id={p.id} /></button>)}
    </span>
  );
}

/** Look a text up on Wikidata, Hotar (and GeoNames, with your user name) and import a result into the place list. */
function LookUp({ library, text, wikidata, geonames, hotar, onImported }) {
  const [q, setQ] = useState(text);
  const [res, setRes] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const search = async () => {
    setBusy(true); setMsg(""); setRes(null);
    const out = [];
    try { for (const f of await wikidata.searchPlace(q)) out.push({ source: "Wikidata", id: f.qid, label: f.label, detail: [f.description, f.country].filter(Boolean).join(" · ") }); }
    catch (e) { setMsg(`Wikidata: ${e.message}`); }
    try { const r = await hotar.load(); for (const h of r.search(q, 10)) { const to = r.joined(h.id); out.push({ source: "Hotar", id: h.id, label: h.name, as: h.as, detail: [h.where, to && (to.year ? `joined ${to.name} in ${to.year}` : `later part of ${to.name}`)].filter(Boolean).join("; ") }); } }
    catch (e) { setMsg((m) => `${m ? `${m}; ` : ""}${e.message}`); }
    const gn = await geonames();
    if (gn) {
      try { for (const g of await gn.search(q)) out.push({ source: "GeoNames", id: g.geonameId, label: g.name, detail: [g.kind, g.adminName1, g.countryName].filter(Boolean).join(" · ") }); }
      catch (e) { setMsg((m) => `${m ? `${m}; ` : ""}GeoNames: ${e.message}`); }
    }
    setRes(out); setBusy(false);
  };
  const take = async (r) => {
    setBusy(true); setMsg(`Importing ${r.label} and the places above it…`);
    try {
      if (r.source === "Hotar") {
        const place = await importFromHotar({ library, reader: await hotar.load(), hotarId: r.id }), { fresh, empty, blocked } = place.report;
        const said = fresh ? `Imported ${r.label} with its history.${empty + blocked ? ` ${empty + blocked} period${empty + blocked === 1 ? "" : "s"} left empty: open Fill history from Hotar in Place list to choose.` : ""}` : `${r.label} was in your list already: open Fill history from Hotar in Place list.`;
        setMsg(said); setRes(null); setBusy(false); onImported?.(place, said); return;
      }
      const place = r.source === "Wikidata" ? await importFromWikidata({ library, wikidata, qid: r.id }) : await importFromGeoNames({ library, geonames: await geonames(), wikidata, geonameId: r.id });
      setMsg(`Imported ${r.label}.`); setRes(null); onImported?.(place);
    } catch (e) { setMsg(`Import failed: ${e.message}`); }
    setBusy(false);
  };
  return (
    <div data-testid="place-lookup" style={{ margin: "6px 0 6px 12px" }}>
      <input aria-label="Look up place" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...input, width: 200 }} />{" "}
      <button style={mini} disabled={busy || !q.trim()} onClick={search}>Search</button>
      {res && !res.length && <div style={small}>Nothing found. Try another spelling, or add the place by hand in Place list.</div>}
      {res?.map((r) => (
        <div key={`${r.source}:${r.id}`} style={{ ...small, display: "flex", gap: 6, alignItems: "baseline" }}>
          <button style={mini} disabled={busy} onClick={() => take(r)}>Import</button>
          <span style={{ color: C.ink }}>{r.label}{r.as ? ` (${r.as})` : ""}</span><span>{r.detail}</span><span>({r.source})</span>
        </div>
      ))}
      {msg && <div role="status" style={small}>{msg}</div>}
    </div>
  );
}

/** One place text: where it comes from, the suggestions, and the actions. */
function PlaceGroup({ library, group, linkedBySource, sourceTitle, version, act, project, wikidata, geonames, hotar, onProjectChange }) {
  const [sugg, setSugg] = useState(null);
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    let alive = true;
    suggestPlaces(library, group, { linkedBySource }).then((s) => {
      // a link the context lanes found by themselves comes first
      if (group.treeAuto && group.treeLink && !s.some((x) => x.placeId === group.treeLink)) s.unshift({ placeId: group.treeLink, score: 1, why: ["found by the context lanes"] });
      if (alive) setSugg(s.slice(0, 4));
    }).catch(() => alive && setSugg([]));
    return () => { alive = false; };
  }, [library, group, linkedBySource, version]);
  const rec = group.occurrences.filter((o) => o.kind === "record"), tree = group.occurrences.filter((o) => o.kind === "tree");
  const sources = [...new Set(rec.filter((o) => !o.placeId).map((o) => o.sourceId))];
  const when = rec.find((o) => o.when)?.when ?? null;
  // which: undefined = every occurrence; a source id = that source's records; "tree" = the tree's
  const link = (placeId, which) => act("Linking", async () => {
    let n = 0;
    if (which !== "tree") n += (await linkPlaceGroup({ library, project: null, group: { ...group, occurrences: rec }, placeId, sourceId: which })).linked;
    if ((which === undefined || which === "tree") && tree.length) { onProjectChange?.((p) => linkTreePlace(p, group.key, placeId)); n += tree.length; }
    return `Linked ${n} “${group.text}” to the place.`;
  });
  return (
    <li data-testid="place-group" style={{ borderTop: `1px solid ${C.rule}`, padding: "8px 0" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <strong style={{ font: "700 13px Archivo, sans-serif", color: C.ink }}>{group.text}</strong><LatinHint text={group.text} />
        {group.spellings.length > 1 && <span style={small}>also {group.spellings.filter((s) => s !== group.text).join(", ")}</span>}
        <span style={small}>
          {rec.length ? `${rec.length} in records${sources.length ? ` (${sources.map(sourceTitle).join("; ")})` : ""}` : ""}
          {rec.length && tree.length ? " · " : ""}{tree.length ? `${tree.length} in the tree` : ""}
          {group.linked ? ` · ${group.linked} linked` : ""}
        </span>
      </div>
      {group.skipped ? (
        <div style={small}>Not a place (you said so). <button style={mini} onClick={() => act("", async () => { onProjectChange?.((p) => skipPlaceText(p, group.key, false)); return `“${group.text}” is back in the list.`; })}>Bring back</button></div>
      ) : (
        <>
          {sugg === null ? <div style={small}>Looking for suggestions…</div> : !sugg.length ? <div style={small}>No place in your list has this name. Look it up, or add it by hand in Place list.</div> : (
            <ul style={{ listStyle: "none", margin: "4px 0", padding: 0 }}>
              {sugg.map((s) => (
                <li key={s.placeId} data-testid="place-suggestion" style={{ ...small, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "baseline", marginBottom: 3 }}>
                  <span style={{ color: C.ink }}><PlaceName library={library} id={s.placeId} when={when} version={version} /></span>
                  <span>— {s.why.join("; ")}</span>
                  {group.unlinked > 0 && (sources.length <= 1 ? (
                    <button style={mini} onClick={() => link(s.placeId, undefined)}>Link {group.unlinked === 1 ? "it" : `all ${group.unlinked}`}</button>
                  ) : (
                    <>
                      {sources.map((sid) => <button key={sid ?? "none"} style={mini} onClick={() => link(s.placeId, sid)}>Link the {rec.filter((o) => !o.placeId && o.sourceId === sid).length} from {sourceTitle(sid)}</button>)}
                      {tree.length > 0 && <button style={mini} onClick={() => link(s.placeId, "tree")}>Link the tree's</button>}
                    </>
                  ))}
                </li>
              ))}
            </ul>
          )}
          <div style={{ display: "flex", gap: 6 }}>
            {wikidata && <button style={mini} onClick={() => setLooking(!looking)}>Look up…</button>}
            <button style={mini} onClick={() => act("", async () => { onProjectChange?.((p) => skipPlaceText(p, group.key)); return `“${group.text}” left out: not a place.`; })} title="Not a place (or not now): it leaves the list until you bring it back">Not a place</button>
          </div>
          {looking && <LookUp library={library} text={group.text.split(",")[0]} wikidata={wikidata} geonames={geonames} hotar={hotar} onImported={(_, said) => { setLooking(false); act("", async () => (said ? `${said} It is now among the suggestions.` : "Imported: it is now among the suggestions.")); }} />}
        </>
      )}
    </li>
  );
}

function ToLink({ library, groups, snap, project, onProjectChange, version, act, wikidata, geonames, hotar }) {
  const [onlyUnlinked, setOnlyUnlinked] = useState(true);
  const [showSkipped, setShowSkipped] = useState(false);
  const [source, setSource] = useState("");
  const [kind, setKind] = useState("");
  const [shown, setShown] = useState(PAGE);
  const titles = useMemo(() => new Map((snap?.sources ?? []).map((s) => [s.id, s.title])), [snap]);
  const sourceTitle = (id) => (id ? titles.get(id) ?? "a source" : "no source");
  const linkedBySource = useMemo(() => linkedPlacesBySource(groups), [groups]);
  const list = groups.filter((g) => (showSkipped || !g.skipped) && (!onlyUnlinked || g.unlinked > 0 || g.skipped)
    && (!source || g.occurrences.some((o) => o.sourceId === source)) && (!kind || g.occurrences.some((o) => o.kind === kind)));
  return (
    <div>
      <div style={{ ...small, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
        <label><input type="checkbox" checked={onlyUnlinked} onChange={(e) => setOnlyUnlinked(e.target.checked)} /> only not yet linked</label>
        <label><input type="checkbox" checked={showSkipped} onChange={(e) => setShowSkipped(e.target.checked)} /> show “not a place”</label>
        <label>Source <select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} style={input}><option value="">all</option>{(snap?.sources ?? []).filter((s) => !s.joinedIntoId).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
        <label>From <select aria-label="From" value={kind} onChange={(e) => setKind(e.target.value)} style={input}><option value="">records and tree</option><option value="record">records</option><option value="tree">tree</option></select></label>
      </div>
      {!list.length && <div style={small}>{groups.length ? "Every place text is linked (or set aside)." : "No place texts yet: places come from records (event places, residences) and from your tree."}</div>}
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {list.slice(0, shown).map((g) => <PlaceGroup key={g.key} library={library} group={g} linkedBySource={linkedBySource} sourceTitle={sourceTitle} version={version} act={act} project={project} onProjectChange={onProjectChange} wikidata={wikidata} geonames={geonames} hotar={hotar} />)}
      </ul>
      {list.length > shown && <button style={mini} onClick={() => setShown(shown + PAGE)}>Show more ({list.length - shown})</button>}
    </div>
  );
}

// one row per name and period, with its languages ("Craiova — ro, en, de — always")
const nameRows = (names) => {
  const rows = new Map();
  for (const n of names) {
    const key = `${n.name}|${n.validFrom ?? ""}|${n.validTo ?? ""}`;
    const r = rows.get(key) ?? { key, name: n.name, validFrom: n.validFrom, validTo: n.validTo, languages: [], source: n.source ?? null, seen: [] };
    for (const t of Array.isArray(n.seen) ? n.seen.map(String) : []) if (!r.seen.includes(t)) r.seen.push(t);
    if (n.language && !r.languages.includes(n.language)) r.languages.push(n.language);
    rows.set(key, r);
  }
  return [...rows.values()].map((r) => ({ ...r, languages: r.languages.sort((a, b) => (a === "ro" ? -1 : b === "ro" ? 1 : a.localeCompare(b))) }));
};
const span = (from, to) => (from || to ? `${from ?? "…"} – ${to ?? "…"}` : "always");

/** When a name was in use; for one from a source that gives no years (Hotar), when it was seen. */
const nameTime = (n) => {
  if (n.validFrom || n.validTo) return span(n.validFrom, n.validTo);
  const years = n.seen.filter((t) => t !== "today").sort(), all = [...years, ...(n.seen.includes("today") ? ["today"] : [])];
  if (!all.length) return n.source ? "no years given" : "always";
  return `${years.length ? "in " : ""}${all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0]}`;
};

/** Where a name or a parent was read, with its licence. It may come from somebody's bundle: only a web address is a link. */
export function SourceNote({ source }) {
  if (!source) return null;
  const says = `${source.title}${source.licence ? ` · ${source.licence}` : ""}`;
  return /^https?:\/\//i.test(source.url ?? "") ? <a href={source.url} target="_blank" rel="noreferrer" style={{ color: C.slate }}>{says}</a> : <span>{says}</span>;
}

function PlaceDetail({ library, placeId, groups, project, onProjectChange, version, act, wikidata, hotar, fill = false, onClose }) {
  const [d, setD] = useState(null);
  const [nm, setNm] = useState({ name: "", language: "ro", validFrom: "", validTo: "" });
  const [par, setPar] = useState({ parent: null, hierarchy: "civil", validFrom: "", validTo: "" });
  const [into, setInto] = useState(null);
  const [filling, setFilling] = useState(fill);        // opened from Hotar's news: with its Fill history
  const box = useRef(null);
  const ready = !!d?.place;
  useEffect(() => { if (fill && ready) box.current?.scrollIntoView?.({ block: "start" }); }, [fill, ready]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const place = await library.places.getPlace(placeId);
      const names = await library.places.namesOf(placeId);
      const parents = (await library.places.parentEdgesOf(placeId)).sort((a, b) => a.fromDay - b.fromDay);
      if (alive) setD({ place, names: names.sort((a, b) => (a.fromDay ?? -Infinity) - (b.fromDay ?? -Infinity) || a.name.localeCompare(b.name)), parents });
    })();
    return () => { alive = false; };
  }, [library, placeId, version]);
  if (!d?.place) return null;
  const { place } = d;
  const used = placeUsage(groups, project, placeId);
  const when = used.records.map((o) => o.when).filter((w) => /^\d{4}-\d\d-\d\d$/.test(w ?? "")).sort()[0] ?? null;   // your earliest record there
  return (
    <div data-testid="place-detail" ref={box} style={{ scrollMarginTop: 8, border: `1px solid ${C.rule}`, borderRadius: 4, padding: 10, margin: "8px 0", background: "#fff" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <strong style={{ font: "700 14px Fraunces, Georgia, serif", color: C.ink }}><PlaceName library={library} id={placeId} version={version} /></strong>
        <span style={small}>{place.kind}</span>
        {place.wikidataId && <a href={`https://www.wikidata.org/wiki/${place.wikidataId}`} target="_blank" rel="noreferrer" style={{ ...small, color: C.slate }}>{place.wikidataId}</a>}
        {place.geonamesId && <a href={`https://www.geonames.org/${place.geonamesId}`} target="_blank" rel="noreferrer" style={{ ...small, color: C.slate }}>GeoNames {place.geonamesId}</a>}
        {place.coordinates && <a href={`https://www.openstreetmap.org/?mlat=${place.coordinates.lat}&mlon=${place.coordinates.lon}#map=12/${place.coordinates.lat}/${place.coordinates.lon}`} target="_blank" rel="noreferrer" style={{ ...small, color: C.slate }}>{place.coordinates.lat.toFixed(3)}, {place.coordinates.lon.toFixed(3)} (map)</a>}
        <span style={{ flex: 1 }} />
        {place.wikidataId && wikidata && <button style={mini} onClick={() => act("Refreshing from Wikidata", async () => { const r = await importFromWikidata({ library, wikidata, qid: place.wikidataId }); return `Refreshed: ${r.report.names} new names, ${r.report.parents} new parents, ${r.report.created} new places.`; })}>Refresh from Wikidata</button>}
        {place.hotarId && <a href={hotarUrl(place.hotarId, when)} target="_blank" rel="noreferrer" style={{ ...small, color: C.slate }}>Open in Hotar{when ? ` at ${when}` : ""}</a>}
        {!filling && place.kind !== "parish" && <button style={mini} title="What it belonged to over time, from dated and sourced data; you confirm before anything is written" onClick={() => setFilling(true)}>Fill history from Hotar…</button>}
        <button style={mini} onClick={onClose}>Close</button>
      </div>
      <JoinedNote library={library} place={place} name={(d.names.find((n) => n.language === "ro" && !n.alt) ?? d.names[0])?.name ?? "it"} hotar={hotar} onOpen={onClose} />
      {filling && <HotarHistory library={library} place={place} names={d.names} hotar={hotar} when={when} act={act} onClose={() => setFilling(false)} />}
      <div style={h3}>Names over time</div>
      <table style={{ ...small, borderCollapse: "collapse" }}><tbody>
        {nameRows(d.names).map((n) => <tr key={n.key} data-testid="place-name"><td style={{ color: C.ink, paddingRight: 10 }}>{n.name}<LatinHint text={n.name} /></td><td style={{ paddingRight: 10 }}>{n.languages.join(", ") || "—"}</td><td>{nameTime(n)}</td><td style={{ paddingLeft: 10 }}><SourceNote source={n.source} /></td></tr>)}
      </tbody></table>
      <div style={{ ...small, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 4 }}>
        <input aria-label="New name" placeholder="name" value={nm.name} onChange={(e) => setNm({ ...nm, name: e.target.value })} style={{ ...input, width: 140 }} />
        <input aria-label="Name language" placeholder="ro, hu, de…" value={nm.language} onChange={(e) => setNm({ ...nm, language: e.target.value })} style={{ ...input, width: 60 }} />
        <input aria-label="Name from" placeholder="from (YYYY or date)" value={nm.validFrom} onChange={(e) => setNm({ ...nm, validFrom: e.target.value })} style={{ ...input, width: 120 }} />
        <input aria-label="Name until" placeholder="until" value={nm.validTo} onChange={(e) => setNm({ ...nm, validTo: e.target.value })} style={{ ...input, width: 120 }} />
        <button style={mini} disabled={!nm.name.trim()} onClick={() => act("Adding the name", async () => { await library.places.addName({ placeId, name: nm.name.trim(), language: nm.language.trim(), validFrom: nm.validFrom.trim() || null, validTo: nm.validTo.trim() || null }); setNm({ ...nm, name: "", validFrom: "", validTo: "" }); return "Name added."; })}>Add name</button>
      </div>
      <div style={h3}>Belongs to</div>
      {!d.parents.length && <div style={small}>Nothing above it yet.</div>}
      {d.parents.map((e) => (
        <div key={e.id} data-testid="place-parent" style={{ ...small, display: "flex", gap: 6, alignItems: "baseline" }}>
          <span style={{ color: C.ink }}><PlaceName library={library} id={e.parentId} version={version} /></span><span>{e.hierarchy === "church" ? "church" : "civil"}, {span(e.validFrom, e.validTo)}</span><SourceNote source={e.source} />
          <button style={mini} onClick={() => act("Removing", async () => { await library.places.removeParent(e.id); return "Removed from above."; })}>Remove</button>
        </div>
      ))}
      <div style={{ ...small, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "flex-start", marginTop: 4 }}>
        {par.parent ? <span style={{ color: C.ink }}>under <PlaceName library={library} id={par.parent.id} /> <button style={mini} onClick={() => setPar({ ...par, parent: null })}>×</button></span>
          : <PlacePicker library={library} label="Parent place" exclude={placeId} onPick={(p) => setPar({ ...par, parent: p })} />}
        <select aria-label="Hierarchy" value={par.hierarchy} onChange={(e) => setPar({ ...par, hierarchy: e.target.value })} style={input}>{HIERARCHIES.map((h) => <option key={h} value={h}>{h}</option>)}</select>
        <input aria-label="Parent from" placeholder="from" value={par.validFrom} onChange={(e) => setPar({ ...par, validFrom: e.target.value })} style={{ ...input, width: 90 }} />
        <input aria-label="Parent until" placeholder="until" value={par.validTo} onChange={(e) => setPar({ ...par, validTo: e.target.value })} style={{ ...input, width: 90 }} />
        <button style={mini} disabled={!par.parent} onClick={() => act("Adding", async () => { await library.places.addParent({ childId: placeId, parentId: par.parent.id, hierarchy: par.hierarchy, validFrom: par.validFrom.trim() || null, validTo: par.validTo.trim() || null }); setPar({ parent: null, hierarchy: par.hierarchy, validFrom: "", validTo: "" }); return "Added above."; })}>Add above</button>
      </div>
      <div style={h3}>Linked</div>
      <div style={small} data-testid="place-usage">
        {used.records.length ? `${used.records.length} in records: ${[...new Set(used.records.map((o) => o.text))].join("; ")}.` : "No records."}
        {" "}{used.tree.length ? `Tree: ${used.tree.join(", ")}.` : "Not in the tree."}
      </div>
      <div style={h3}>The same place as another?</div>
      <div style={{ ...small, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "flex-start" }}>
        {into ? <span style={{ color: C.ink }}>merge into <PlaceName library={library} id={into.id} /> <button style={mini} onClick={() => setInto(null)}>×</button></span>
          : <PlacePicker library={library} label="Merge into" exclude={placeId} onPick={setInto} />}
        <button style={mini} disabled={!into} onClick={() => {
          if (!window.confirm("Merge this place into the other? Its links, names and the places under it move there; it leaves the list.")) return;
          act("Merging", async () => {
            const { project: next, moved } = await mergePlaces({ library, project, fromId: placeId, intoId: into.id });
            if (next !== project) onProjectChange?.((p) => ({ ...p, settings: { ...p.settings, placeLinks: { ...(p.settings?.placeLinks ?? {}), ...Object.fromEntries(Object.entries(next.settings.placeLinks).filter(([, v]) => v === into.id)) } } }));
            onClose(into.id);
            return `Merged: ${moved.records} record links, ${moved.tree} tree links, ${moved.names} names and ${moved.children} places below moved.`;
          });
        }}>Merge</button>
      </div>
    </div>
  );
}

function PlaceList({ library, groups, project, onProjectChange, version, act, wikidata, geonames, hotar }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null);
  const [fill, setFill] = useState(null);       // the place opened from Hotar's news
  const [adding, setAdding] = useState(null);   // "lookup" | "hand"
  const [hand, setHand] = useState({ name: "", kind: "settlement", parent: null, hierarchy: "civil" });
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { let alive = true; searchGazetteer(library, q).then((r) => alive && setList(r)); return () => { alive = false; }; }, [library, q, version]);
  return (
    <div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
        <input aria-label="Find a place" placeholder="find a place" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...input, width: 220 }} />
        <OldLetters />
        <span style={small}>{list ? `${list.length} place${list.length === 1 ? "" : "s"}` : ""}</span>
        <span style={{ flex: 1 }} />
        {wikidata && <button style={mini} onClick={() => setAdding(adding === "lookup" ? null : "lookup")}>Look up and import…</button>}
        <button style={mini} onClick={() => setAdding(adding === "hand" ? null : "hand")}>Add by hand…</button>
      </div>
      {adding === "lookup" && <LookUp library={library} text={q} wikidata={wikidata} geonames={geonames} hotar={hotar} onImported={(p, said) => { setAdding(null); setOpen(p.id); act("", async () => said ?? "Imported."); }} />}
      {adding === "hand" && (
        <div data-testid="place-by-hand" style={{ ...small, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "flex-start", margin: "6px 0" }}>
          <input aria-label="Place name" placeholder="name" value={hand.name} onChange={(e) => setHand({ ...hand, name: e.target.value })} style={{ ...input, width: 160 }} />
          <select aria-label="Kind" value={hand.kind} onChange={(e) => setHand({ ...hand, kind: e.target.value })} style={input}>{PLACE_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
          {hand.parent ? <span style={{ color: C.ink }}>under <PlaceName library={library} id={hand.parent.id} /> <button style={mini} onClick={() => setHand({ ...hand, parent: null })}>×</button></span>
            : <PlacePicker library={library} label="Under" onPick={(p) => setHand({ ...hand, parent: p })} />}
          <select aria-label="Hierarchy of the new place" value={hand.hierarchy} onChange={(e) => setHand({ ...hand, hierarchy: e.target.value })} style={input}>{HIERARCHIES.map((h) => <option key={h} value={h}>{h}</option>)}</select>
          <button style={mini} disabled={!hand.name.trim()} onClick={() => act("Adding", async () => {
            const p = await createManualPlace({ library, name: hand.name.trim(), kind: hand.kind, parentId: hand.parent?.id ?? null, hierarchy: hand.hierarchy });
            setHand({ name: "", kind: hand.kind, parent: null, hierarchy: hand.hierarchy }); setAdding(null); setOpen(p.id);
            return `Added ${hand.name.trim()}.`;
          })}>Add</button>
          <span>A parish goes under its church (hierarchy “church”); a village under its commune.</span>
        </div>
      )}
      <HotarNews library={library} hotar={hotar} version={version} act={act} Name={PlaceName} onOpen={(id) => { setFill(id); setOpen(id); }} />
      {open && <PlaceDetail key={open === fill ? `${open} fill` : open} fill={open === fill} library={library} placeId={open} groups={groups} project={project} onProjectChange={onProjectChange} version={version} act={act} wikidata={wikidata} hotar={hotar} onClose={(next) => { setFill(null); setOpen(typeof next === "string" ? next : null); }} />}
      {list && !list.length && <div style={small}>{q ? "No place has this name." : "The place list is empty: link places in To link (Look up imports them), or add one."}</div>}
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {(list ?? []).slice(0, shown).map((p) => (
          <li key={p.id} data-testid="place-item" style={{ borderTop: `1px solid ${C.rule}`, padding: "4px 0", display: "flex", gap: 8, alignItems: "baseline" }}>
            <button style={{ ...mini, border: "none", textAlign: "left", color: C.ink, fontWeight: open === p.id ? 700 : 500 }} onClick={() => setOpen(open === p.id ? null : p.id)}><PlaceName library={library} id={p.id} version={version} /></button>
            <span style={small}>{p.kind}{p.wikidataId ? " · Wikidata" : ""}{p.geonamesId ? " · GeoNames" : ""}</span>
          </li>
        ))}
      </ul>
      {(list?.length ?? 0) > shown && <button style={mini} onClick={() => setShown(shown + PAGE)}>Show more ({list.length - shown})</button>}
    </div>
  );
}

/** @param {{ library, project, onProjectChange, storage, wikidata?, geonames?, hotar? (clients, for tests) }} props */
export default function PlacesSection({ library, project, onProjectChange, storage = null, wikidata: wdProp = null, geonames: gnProp = undefined, hotar: hotarProp = null, focusKeys = null, focusLabel = "", onBack = null }) {
  // opened from the timeline's Places panel on the texts of one place (unlinked records): only those, until Show all
  const [focus, setFocus] = useState(focusKeys?.length ? focusKeys : null);
  const [tab, setTab] = useState("link");
  const [snap, setSnap] = useState(null);
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; library.searchIndex.snapshot().then((s) => alive && setSnap(s)); return () => { alive = false; }; }, [library, version]);
  const groups = useMemo(() => (snap ? collectPlaceTexts(snap, project) : []), [snap, project]);
  const wikidata = wdProp ?? (storage?.getSetting ? wikidataFor(storage) : null);
  const hotar = hotarProp ?? hotarFor();
  const geonames = async () => {
    if (gnProp !== undefined) return gnProp;
    const username = await getGeoNamesUsername(storage);
    return username ? createGeoNames({ username, cache: settingsCache(storage) }) : null;
  };
  const act = async (label, fn) => {
    setBusy(true); if (label) setMsg(`${label}…`);
    try { setMsg(await fn()); } catch (e) { console.error("Meridian places:", e); setMsg(`Failed: ${e.message}`); }
    setBusy(false); setVersion((n) => n + 1);
  };
  const waiting = groups.filter((g) => g.unlinked > 0 && !g.skipped).length;
  return (
    <div data-testid="places-section" aria-busy={busy}>
      <div style={{ font: "700 17px Fraunces, Georgia, serif", color: C.ink }}>Places</div>
      <div style={{ ...small, marginBottom: 8 }}>
        One place list for your records, your tree and the context lanes. Places carry their names over time and what they
        belonged to (civil and church), so a search for a county finds its villages and matching knows two spellings are one place.
        Linking a record's place records your decision beside the text as written; a proposed value is thereby also confirmed.
      </div>
      <div role="tablist" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button role="tab" aria-selected={tab === "link"} style={btnStyle(tab === "link")} onClick={() => setTab("link")}>To link{waiting ? ` (${waiting})` : ""}</button>
        <button role="tab" aria-selected={tab === "list"} style={btnStyle(tab === "list")} onClick={() => setTab("list")}>Place list</button>
      </div>
      {msg && <div role="status" data-testid="places-status" style={{ ...small, color: C.ink, marginBottom: 6 }}>{msg}</div>}
      {tab === "link" && focus && (
        <div data-testid="places-focus" style={{ ...small, color: C.ink, marginBottom: 6 }}>
          Showing the place texts of the timeline's {focusLabel || "place"}. <button style={mini} onClick={() => setFocus(null)}>Show all</button>
          {onBack && <> <button style={mini} onClick={onBack} title="Back to the timeline: what you linked shows on the lane">← Back to the timeline</button></>}
        </div>
      )}
      {tab === "link" && <ToLink library={library} groups={focus ? groups.filter((g) => focus.includes(g.key)) : groups} snap={snap} project={project} onProjectChange={onProjectChange} version={version} act={act} wikidata={wikidata} geonames={geonames} hotar={hotar} />}
      {tab === "list" && <PlaceList library={library} groups={groups} project={project} onProjectChange={onProjectChange} version={version} act={act} wikidata={wikidata} geonames={geonames} hotar={hotar} />}
    </div>
  );
}
