import React, { useEffect, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { followHotar, hotarNews, updateFromHotar, together, DISAGREE } from "../../gazetteer/hotarImport.js";

// "Check Hotar for news": which places filled from Hotar have something new there, and which others Hotar knows. Only on the researcher's click, and it
// changes nothing you see: a place whose entry has a new id in Hotar is tied to it, and each place opens with its Fill history, where the changes are seen and confirmed.
// "Update all" does that for the places with nothing to choose, after a summary; the others stay in the list. Years on which the
// sources disagree do not hold a place back: they stay empty, and the place is named under a line to unfold until they are chosen.
const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const PAGE = 20;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const when = (p) => (p.from === p.to && p.from ? p.from : `${p.from ?? "…"} – ${p.to ?? "…"}`);
const says = (list) => `${list.slice(0, 3).map((p) => `${when(p)} ${p.name}`).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;

/** @param {{ library, hotar, version: number, act: (label, fn) => void, onOpen: (placeId: string) => void, Name: React.ComponentType }} props  Name: shows a place by its id */
export default function HotarNews({ library, hotar, version, act, onOpen, Name }) {
  const [any, setAny] = useState(null);          // is a village tied to Hotar? null: there is none in the list, or not known yet
  const [state, setState] = useState(null);      // { progress } | { error } | { checked, news, kept }
  const [shown, setShown] = useState(PAGE), [openShown, setOpenShown] = useState(PAGE);
  const [asking, setAsking] = useState(false);   // the summary of Update all is open
  const [back, setBack] = useState(false);       // take back at all of them what Hotar no longer says: only when chosen in the summary
  const [filling, setFilling] = useState("");    // its progress
  const [undo, setUndo] = useState(null);        // the last Update all, to take back: { places, changes }
  const run = useRef(0), halt = useRef(false);
  useEffect(() => () => { run.current = -1; halt.current = true; }, []);
  useEffect(() => { let alive = true; library.places.listPlaces().then((l) => { const mine = l.filter((p) => p.kind === "settlement" && !p.mergedInto); if (alive) setAny(mine.length ? mine.some((p) => p.hotarId) : null); }); return () => { alive = false; }; }, [library, version]);
  const check = async (ids = null) => {
    const mine = ++run.current, stopped = () => run.current !== mine;
    if (!ids) { setShown(PAGE); setOpenShown(PAGE); setState({ progress: "Reading Hotar (about 4 MB, once)…" }); }
    try {
      const reader = await hotar.load();
      if (stopped()) return;
      const ties = await followHotar({ library, reader });
      if (stopped()) return;
      const found = await hotarNews({ library, reader, ids, stopped, onProgress: (n, of) => !ids && !stopped() && setState({ progress: `Checking ${n + 1} of ${of}…` }) });
      if (!stopped()) setState((s) => ({ ...found, doubled: ties.doubled, followed: ids ? s.followed : ties.followed, checked: ids ? s.checked : found.checked, unknown: ids ? s.unknown : found.unknown }));
    } catch (e) { if (!stopped()) setState({ error: e.message }); }
  };
  // after a change of the list, the places named here are looked at again: one that was filled goes away
  const named = () => [...state.news, ...state.kept, ...state.open, ...state.gone, ...state.unsure, ...state.doubled].map((x) => x.placeId);
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    if (state?.news) check(named());
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (any === null) return null;
  const close = () => { run.current++; setAsking(false); setUndo(null); setState(null); };
  const sure = (state?.news ?? []).filter((x) => together(x.choices)), gone = (state?.news ?? []).filter((x) => !together(x.choices) && together(x.choices, true));
  const ready = back ? [...sure, ...gone] : sure, total = (key) => new Set(ready.flatMap((x) => x[key])).size;
  const fresh = ready.filter((x) => x.fresh).length, disputed = ready.filter((x) => x.disputed.length).length;
  const updateAll = () => {
    halt.current = false; setAsking(false); setBack(false); setUndo(null); setFilling("Starting…");
    act("Updating from Hotar", async () => {
      try {
        const r = await updateFromHotar({ library, reader: await hotar.load(), ids: ready.map((x) => x.placeId), back, stopped: () => halt.current, onProgress: (n, of) => setFilling(`Updating ${n + 1} of ${of}…`) });
        await check(named());                       // the list shows what is left before the update counts as done
        if (r.undo.length) setUndo({ places: r.updated.length, changes: r.undo });
        const rest = ready.length - r.updated.length - r.left;
        return `From Hotar: ${count(r.updated.length, "place")} updated, ${count(r.added, "period")} and ${count(r.names, "name")} added${r.changed ? `, ${r.changed} changed to fit` : ""}${r.back ? `, ${r.back} taken back` : ""}.${rest ? ` Stopped: ${count(rest, "place")} not updated.` : ""}${r.left ? ` ${count(r.left, "place")} left for you to open.` : ""}${r.open ? ` At ${count(r.open, "place")} the sources disagree on some years: these stay empty for you to choose.` : ""}${r.failed.length ? ` Not added (${r.failed.length}): ${r.failed.join("; ")}.` : ""}`;
      } finally { setFilling(""); }
    });
  };
  const takeBack = () => act("Undoing the update from Hotar", async () => {
    const { places, changes } = undo;
    setUndo(null);
    await library.places.undoChanges(changes);
    await check();
    return `Undone: ${count(places, "place")} ${places === 1 ? "is" : "are"} as before the update.`;
  });
  const row = (x, text) => (
    <div key={x.placeId} data-testid="hotar-news-row" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
      <button style={mini} onClick={() => onOpen(x.placeId)}>Open</button>
      <span style={{ color: C.ink }}><Name library={library} id={x.placeId} version={version} /></span><span>{text}</span>
    </div>
  );
  if (!state) return <div style={{ marginBottom: 6 }}><button style={mini} title="Which of your villages and towns Hotar has something for. Nothing you see is changed until you confirm." onClick={() => check()}>Check Hotar for news</button>{!any && <span data-testid="hotar-hint" style={{ ...small, marginLeft: 8 }}>None of these places has its history from Hotar yet: this looks which ones Hotar knows.</span>}</div>;
  return (
    <div data-testid="hotar-news" style={{ ...small, border: `1px dashed ${C.rule}`, borderRadius: 4, padding: 8, margin: "0 0 8px" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
        <strong style={{ color: C.ink }}>News from Hotar</strong>
        <span role="status" style={{ flex: 1 }}>{state.progress ?? (state.error ? "" : state.news.length ? `${count(state.news.length, "place has", "places have")} something new, of ${state.checked} checked. Open one to see it and confirm${sure.length + gone.length > 1 ? ", or update together those with nothing to choose" : ""}.` : `Nothing new to add: ${count(state.checked, "place")} checked.`)}</span>
        <button style={mini} disabled={!!filling} onClick={close}>{state.progress ? "Stop" : "Close"}</button>
      </div>
      {state.error && <div role="alert">{state.error} Nothing was changed.</div>}
      {filling ? <div style={{ display: "flex", gap: 8, alignItems: "baseline", margin: "4px 0" }}><span role="status">{filling}</span><button style={mini} onClick={() => { halt.current = true; }}>Stop</button></div>
        : sure.length + gone.length > 1 && !asking && <button style={{ ...mini, margin: "4px 0" }} onClick={() => { setBack(false); setAsking(true); }}>Update all…</button>}
      {undo && !filling && <div style={{ margin: "4px 0" }}>{count(undo.places, "place")} updated. <button style={mini} onClick={takeBack}>Undo the update</button></div>}
      {asking && !filling && sure.length + gone.length > 0 && (
        <div data-testid="hotar-update-all" role="group" aria-label="Update all from Hotar" style={{ border: `1px solid ${C.rule}`, borderRadius: 4, padding: 8, margin: "4px 0" }}>
          {ready.length ? <div style={{ color: C.ink }}>Update {count(ready.length, "place")}{fresh ? `, ${fresh === ready.length ? "all" : fresh} for the first time` : ""}: add up to {count(total("adds"), "period")} and {count(ready.reduce((n, x) => n + x.names, 0), "name")}, with their sources.</div> : <div style={{ color: C.ink }}>Each place with news has something to choose. What Hotar no longer says can be taken back for all of them together:</div>}
          {total("cuts") > 0 && <div>{count(total("cuts"), "longer period")} that came from Hotar before {total("cuts") === 1 ? "makes" : "make"} room for the more exact ones. No year is lost.</div>}
          {total("dated") > 0 && <div>{count(total("dated"), "parent")} of today without years, as Wikidata gives them, {total("dated") === 1 ? "gets" : "get"} the years that Hotar has for {total("dated") === 1 ? "it" : "them"}.</div>}
          {disputed > 0 && <div>At {count(disputed, "place")} the sources disagree on some years: these stay empty, for you to choose later. The other years are filled.</div>}
          <div>Periods and names that you added yourself with their years are not changed.{state.news.length > ready.length ? ` ${count(state.news.length - ready.length, "place")} with something to choose ${state.news.length - ready.length === 1 ? "stays" : "stay"} in the list, for you to open.` : ""}</div>
          {gone.length > 0 && (
            <div data-testid="hotar-back-all" style={{ margin: "4px 0" }}>
              <label style={{ color: C.ink }}><input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} /> Also take back what Hotar no longer says, at {count(gone.length, "place")}</label>
              <details>
                <summary>What would be taken back</summary>
                {gone.map((x) => <div key={x.placeId}><Name library={library} id={x.placeId} version={version} />: {x.back.map((b) => (b.from || b.to ? `${b.name} (${when(b)})` : b.name)).join(", ")}</div>)}
              </details>
              <div>These came from Hotar, which has corrected them. To keep one of them, leave this off and open the place.</div>
            </div>
          )}
          <div>You can undo it right after, until you close these news or leave the Place list.</div>
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}><button style={btnStyle(ready.length > 0)} disabled={!ready.length} onClick={updateAll}>Update {count(ready.length, "place")}</button><button style={mini} onClick={() => setAsking(false)}>Cancel</button></div>
        </div>
      )}
      {(state.news ?? []).slice(0, shown).map((x) => row(x, [
        x.fresh ? "not filled yet" : null,
        x.periods.length ? says(x.periods) : null,
        x.parents > x.periods.length ? `${count(x.parents - x.periods.length, "period")} for the units above it` : null,
        x.names ? count(x.names, "name") : null,
        x.rename ? `today's name is ${x.rename}` : null,
        x.back.length ? `Hotar no longer says ${x.back.slice(0, 3).map((b) => (b.from || b.to ? `${b.name} (${when(b)})` : b.name)).join(", ")}${x.back.length > 3 ? ` and ${x.back.length - 3} more` : ""}` : null,
        x.disputed.length ? `the sources disagree on ${says(x.disputed)}` : null,
        x.choices.some((c) => c !== DISAGREE) ? `to choose: ${x.choices.filter((c) => c !== DISAGREE).join(", and ")}` : null].filter(Boolean).join("; ")))}
      {(state.news?.length ?? 0) > shown && <button style={mini} onClick={() => setShown(shown + PAGE)}>Show more ({state.news.length - shown})</button>}
      {state.open?.length > 0 && (
        <details data-testid="hotar-open" style={{ marginTop: 6 }}>
          <summary>{count(state.open.length, "place")} with years on which the sources disagree: open to choose, or leave them empty</summary>
          {state.open.slice(0, openShown).map((x) => row(x, says(x.disputed)))}
          {state.open.length > openShown && <button style={mini} onClick={() => setOpenShown(openShown + PAGE)}>Show more ({state.open.length - openShown})</button>}
        </details>
      )}
      {state.followed > 0 && <div>{count(state.followed, "place")} followed to {state.followed === 1 ? "its" : "their"} new entry in Hotar. Nothing else about {state.followed === 1 ? "it" : "them"} was changed.</div>}
      {state.doubled?.length > 0 && (
        <details style={{ marginTop: 6 }}>
          <summary>{count(state.doubled.length, "place")} that Hotar now counts as the same as another one of your list: merge them if you agree</summary>
          {state.doubled.map((x) => row(x, <>the same entry as <Name library={library} id={x.otherId} version={version} /></>))}
        </details>
      )}
      {state.unsure?.length > 0 && (
        <details style={{ marginTop: 6 }}>
          <summary>{count(state.unsure.length, "place")} not filled yet that Hotar has by name only: open to say which one it is</summary>
          {state.unsure.map((x) => row(x, ""))}
        </details>
      )}
      {state.unknown > 0 && <div>{count(state.unknown, "place")} that Hotar does not have.</div>}
      {state.gone?.length > 0 && (
        <details style={{ marginTop: 6 }}>
          <summary>{count(state.gone.length, "place")} whose entry Hotar no longer has: open to choose another one, or leave them as they are</summary>
          {state.gone.map((x) => row(x, x.into?.length ? `later merged into ${x.into.join(" or ")}` : ""))}
        </details>
      )}
      {state.kept?.length > 0 && (
        <details style={{ marginTop: 6 }}>
          <summary>{count(state.kept.length, "place")} where your list keeps something else for the same years</summary>
          {state.kept.map((x) => row(x, `Hotar has ${says(x.periods)}`))}
        </details>
      )}
    </div>
  );
}
