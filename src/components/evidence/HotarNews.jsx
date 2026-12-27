import React, { useEffect, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { followHotar, hotarNews } from "../../gazetteer/hotarImport.js";

// "Check Hotar for news": which places filled from Hotar have something new there. Only on the researcher's click, and it
// changes nothing you see: a place whose entry has a new id in Hotar is tied to it, and each place opens with its Fill history, where the changes are seen and confirmed.
const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const PAGE = 20;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const when = (p) => (p.from === p.to && p.from ? p.from : `${p.from ?? "…"} – ${p.to ?? "…"}`);
const says = (list) => `${list.slice(0, 3).map((p) => `${when(p)} ${p.name}`).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;

/** @param {{ library, hotar, version: number, onOpen: (placeId: string) => void, Name: React.ComponentType }} props  Name: shows a place by its id */
export default function HotarNews({ library, hotar, version, onOpen, Name }) {
  const [any, setAny] = useState(false);         // is a place tied to Hotar?
  const [state, setState] = useState(null);      // { progress } | { error } | { checked, news, kept }
  const [shown, setShown] = useState(PAGE);
  const run = useRef(0);
  useEffect(() => () => { run.current = -1; }, []);
  useEffect(() => { let alive = true; library.places.listPlaces().then((l) => alive && setAny(l.some((p) => p.hotarId && p.kind === "settlement" && !p.mergedInto))); return () => { alive = false; }; }, [library, version]);
  const check = async (ids = null) => {
    const mine = ++run.current, stopped = () => run.current !== mine;
    if (!ids) { setShown(PAGE); setState({ progress: "Reading Hotar (about 2 MB, once)…" }); }
    try {
      const reader = await hotar.load();
      if (stopped()) return;
      const ties = await followHotar({ library, reader });
      if (stopped()) return;
      const found = await hotarNews({ library, reader, ids, stopped, onProgress: (n, of) => !ids && !stopped() && setState({ progress: `Checking ${n + 1} of ${of}…` }) });
      if (!stopped()) setState((s) => ({ ...found, doubled: ties.doubled, followed: ids ? s.followed : ties.followed, checked: ids ? s.checked : found.checked }));
    } catch (e) { if (!stopped()) setState({ error: e.message }); }
  };
  // after a change of the list, the places named here are looked at again: one that was filled goes away
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    if (state?.news) check([...state.news, ...state.kept, ...state.gone, ...state.doubled].map((x) => x.placeId));
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!any) return null;
  const close = () => { run.current++; setState(null); };
  const row = (x, text) => (
    <div key={x.placeId} data-testid="hotar-news-row" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
      <button style={mini} onClick={() => onOpen(x.placeId)}>Open</button>
      <span style={{ color: C.ink }}><Name library={library} id={x.placeId} version={version} /></span><span>{text}</span>
    </div>
  );
  if (!state) return <div style={{ marginBottom: 6 }}><button style={mini} title="Which of your places filled from Hotar have something new there. You confirm each change." onClick={() => check()}>Check Hotar for news</button></div>;
  return (
    <div data-testid="hotar-news" style={{ ...small, border: `1px dashed ${C.rule}`, borderRadius: 4, padding: 8, margin: "0 0 8px" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
        <strong style={{ color: C.ink }}>News from Hotar</strong>
        <span role="status" style={{ flex: 1 }}>{state.progress ?? (state.error ? "" : state.news.length ? `${count(state.news.length, "place has", "places have")} something new, of ${state.checked} checked. Open one to see it and confirm.` : `Nothing new to add: ${count(state.checked, "place")} checked.`)}</span>
        <button style={mini} onClick={close}>{state.progress ? "Stop" : "Close"}</button>
      </div>
      {state.error && <div role="alert">{state.error} Nothing was changed.</div>}
      {(state.news ?? []).slice(0, shown).map((x) => row(x, [
        x.periods.length ? says(x.periods) : null,
        x.parents > x.periods.length ? `${count(x.parents - x.periods.length, "period")} for the units above it` : null,
        x.names ? count(x.names, "name") : null,
        x.rename ? `today's name is ${x.rename}` : null].filter(Boolean).join("; ")))}
      {(state.news?.length ?? 0) > shown && <button style={mini} onClick={() => setShown(shown + PAGE)}>Show more ({state.news.length - shown})</button>}
      {state.followed > 0 && <div>{count(state.followed, "place")} followed to {state.followed === 1 ? "its" : "their"} new entry in Hotar. Nothing else about {state.followed === 1 ? "it" : "them"} was changed.</div>}
      {state.doubled?.length > 0 && (
        <details style={{ marginTop: 6 }}>
          <summary>{count(state.doubled.length, "place")} that Hotar now counts as the same as another one of your list: merge them if you agree</summary>
          {state.doubled.map((x) => row(x, <>the same entry as <Name library={library} id={x.otherId} version={version} /></>))}
        </details>
      )}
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
