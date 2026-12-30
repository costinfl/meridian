import React, { useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { createHotar, hotarUrl, mayHaveJoined } from "../../atlas/hotarIndex.js";
import { planHotarHistory, resolveHotarPlan, applyHotarHistory, choiceOf, actionOf, nameActionOf } from "../../gazetteer/hotarImport.js";

// Fill history (ADR-0009): what Hotar knows about a place of the list, beside what the list has. The researcher sees the
// parents to add and those to change or remove, chooses where Hotar's sources disagree, and confirms; nothing is written
// before that.
const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const h4 = { font: "700 12px Archivo, sans-serif", color: C.ink, margin: "8px 0 2px" };
const input = { font: "500 11.5px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "1px 4px" };

let shared = null;   // one per page: the files are read once
// (under the test runner there is no network: tests pass their own stand-in)
export const hotarFor = () => (shared ??= createHotar(import.meta.env?.VITEST ? { fetchFn: () => Promise.reject(new Error("no network in tests")) } : {}));

const period = (r) => (r.from === r.to && r.from ? r.from : `${r.from ?? "…"} – ${r.to ?? "…"}`);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const Joined = ({ to }) => (
  <div data-testid="hotar-joined" style={small}>
    Later part of <strong style={{ color: C.ink }}>{to.name}</strong>{to.where ? ` (${to.where})` : ""}{to.year ? `: joined it in ${to.year}` : to.source ? "; the year is not given" : ""}. From Hotar{to.source ? `: ${to.source}` : ""}.{" "}
    <a href={hotarUrl(to.id)} target="_blank" rel="noreferrer" style={{ color: C.slate }}>Open {to.name} in Hotar</a>
  </div>
);
/** The villages that later joined this one. Those in your list can be opened there. */
function JoinedBy({ list, name, mine, onOpen, onClose }) {
  return (
    <div data-testid="hotar-joined-by" style={small}>
      {list.length ? <><strong style={{ color: C.ink }}>{count(list.length, "village")} later joined {name}</strong>, as Hotar has it:{" "}</> : <>Hotar has no village that later joined {name}.{" "}</>}
      <button style={mini} onClick={onClose}>Hide</button>
      <ul style={{ margin: "2px 0 0", paddingLeft: 16 }}>
        {list.map((v) => (
          <li key={v.id}>
            <a href={hotarUrl(v.id, v.day)} target="_blank" rel="noreferrer" style={{ color: C.slate }}>{v.name}</a>
            {v.year ? `, in ${v.year}` : ", year not given"}{v.source ? ` (${v.source})` : ""}{v.day ? `; in ${v.day.slice(0, 4)}: ${v.where}` : ""}
            {mine.has(v.id) && <>{" "}<button style={mini} aria-label={`Open ${v.name} in your list`} onClick={() => onOpen(mine.get(v.id))}>In your list</button></>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The village that a place of the list later joined, as Hotar has it; for any other village a button for those that joined it.
 * Only shown. The first says nothing when Hotar cannot be read; the button reads Hotar only when it is pressed.
 */
export function JoinedNote({ library, place, name, hotar, onOpen }) {
  const [to, setTo] = useState(null), [by, setBy] = useState(null), [state, setState] = useState(""), id = place.hotarId;
  useEffect(() => {
    setTo(null); setBy(null); setState("");
    if (!hotar || !mayHaveJoined(id)) return undefined;                // nothing is read for a village of today
    let alive = true;
    hotar.load().then((r) => alive && setTo(r.joined(id))).catch(() => {});
    return () => { alive = false; };
  }, [hotar, id]);
  if (to) return <Joined to={to} />;
  if (!hotar || !id || place.kind !== "settlement") return null;
  const list = async () => {
    setState("Reading Hotar (about 4 MB, once)…");
    try {
      const r = await hotar.load(), places = await library.places.listPlaces();
      const mine = new Map(places.filter((p) => p.hotarId && !p.mergedInto && p.id !== place.id).map((p) => [r.get(p.hotarId)?.id, p.id]));
      setBy({ list: r.joinedBy(id), mine }); setState("");
    } catch (e) { setState(e.message); }
  };
  if (by) return <JoinedBy {...by} name={name} onOpen={onOpen} onClose={() => setBy(null)} />;
  return <div style={{ ...small, marginTop: 4 }}><button style={mini} disabled={state.endsWith("…")} title="Old villages that are part of this one today, from Hotar; only shown" onClick={list}>Villages that joined it</button>{state && <span role="status"> {state}</span>}</div>;
}

export default function HotarHistory({ library, place, names, hotar, when = null, act, onClose }) {
  const [reader, setReader] = useState(null);
  const [match, setMatch] = useState(null);
  const [picked, setPicked] = useState(null);      // Hotar's id
  const [plan, setPlan] = useState(null);
  const [choices, setChoices] = useState({});
  const [actions, setActions] = useState({});
  const [picks, setPicks] = useState({});          // the possible periods taken over: { [key]: { from, to } }
  const [all, setAll] = useState(false);           // also the periods your list has already
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    hotar.load().then((r) => {
      if (!alive) return;
      const m = r.match({ hotarId: place.hotarId, wikidataId: place.wikidataId, kind: place.kind, names: names.map((n) => n.name), coordinates: place.coordinates });
      setReader(r); setMatch(m); if (m.sure) setPicked(m.found[0].id);
    }).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!reader || !picked) return undefined;
    let alive = true;
    planHotarHistory({ library, reader, placeId: place.id, hotarId: picked }).then((p) => { if (alive) { setPlan(p); setChoices({}); setActions({}); setPicks({}); } }).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [reader, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const todo = useMemo(() => (plan ? resolveHotarPlan(plan, choices, actions, picks) : null), [plan, choices, actions, picks]);
  const shown = useMemo(() => {
    if (!todo) return [];
    const added = new Set(todo.add.map((x) => x.row.key)), empty = new Set(todo.empty.map((r) => r.key)), covered = new Set(todo.covered.map((r) => r.key)), blocked = new Map(todo.blocked.map((b) => [b.row.key, b.by]));
    const state = (r) => (added.has(r.key) ? "add" : empty.has(r.key) ? "empty" : covered.has(r.key) ? "covered" : blocked.has(r.key) ? "blocked" : null);
    const groups = new Map();
    for (const row of plan.rows) { const s = state(row); if (s && (all || s !== "covered")) groups.set(row.child, [...(groups.get(row.child) ?? []), { row, state: s, by: blocked.get(row.key) }]); }
    // the units over a possible period that was taken over
    for (const [list, s] of [[todo.add.map((x) => x.row), "add"], [todo.empty, "empty"]]) for (const row of list) if (row.chosen && row.child !== plan.hotarId) groups.set(row.child, [...(groups.get(row.child) ?? []), { row, state: s }]);
    return [...groups.values()];
  }, [plan, todo, all]);
  const back = todo ? todo.back.length + todo.dropped.length : 0, held = todo ? todo.held.edges.length + todo.held.names.length : 0;
  const changes = todo ? todo.change.length + todo.split.length : 0;
  const questions = plan?.existing.filter((x) => x.ask && !x.stale) ?? [], stale = plan?.existing.filter((x) => x.stale) ?? [];
  const found = match?.found ?? [], one = picked && reader ? reader.describe(reader.get(picked)) : null;
  const apply = () => { setBusy(true); act("Filling the history from Hotar", async () => {
    const r = await applyHotarHistory({ library, reader, plan, choices, actions, picks });
    onClose();
    return `From Hotar: ${count(r.added, "parent")} added, ${r.changed} changed, ${r.removed} removed, ${count(r.names, "name")} added${r.back ? `, ${r.back} taken back` : ""}.${r.renamed ? ` Main name: ${r.renamed}.` : ""}${r.failed.length ? ` Not added (${r.failed.length}): ${r.failed.join("; ")}.` : ""}`;
  }); };
  return (
    <div data-testid="hotar-history" style={{ ...small, border: `1px dashed ${C.rule}`, borderRadius: 4, padding: 8, margin: "8px 0" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <strong style={{ color: C.ink }}>History from Hotar</strong>
        {one && <span>{one.name}{one.where ? ` — ${one.where}` : ""}</span>}
        {one && <a href={hotarUrl(one.id, when)} target="_blank" rel="noreferrer" style={{ color: C.slate }}>Open in Hotar{when ? ` at ${when}` : ""}</a>}
        <span style={{ flex: 1 }} />
        <button style={mini} onClick={onClose}>Cancel</button>
      </div>
      {error ? <div role="alert">{error} Nothing was changed.</div> : !match ? <div>Reading Hotar (about 4 MB, once)…</div> : null}
      {one && one.id !== place.hotarId && reader.joined(one.id) && <Joined to={reader.joined(one.id)} />}
      {match && !picked && (found.length ? (
        <div>
          {match.absorbed ? <>Hotar counts this village as part of another one, into which it was later merged. Choosing it gives your place that village’s history and name of today; to keep them apart, leave it with Cancel.</> : <>{place.hotarId && !reader.get(place.hotarId) ? "Hotar no longer has the entry this place was tied to. " : ""}Which one is it?</>}
          {found.map((f) => <div key={f.id} style={{ display: "flex", gap: 6, alignItems: "baseline" }}><button style={mini} onClick={() => setPicked(f.id)}>This one</button><span style={{ color: C.ink }}>{f.name}</span><span>{f.where || f.id}</span></div>)}
        </div>
      ) : <div>Hotar has no place with these names here. It covers villages and towns of the historical Romanian territories.</div>)}
      {plan && (
        <>
          {stale.length + plan.dropped.length > 0 && (
            <div data-testid="hotar-stale">
              <div style={h4}>Hotar no longer says this</div>
              <div>Your list has it from Hotar, which has corrected its data since. What you added yourself is never named here.</div>
              {[...stale.map((x) => ({ id: x.edge.id, action: actionOf(x, actions), text: `${x.childName} under ${x.parentName}, ${x.stale.map((s) => period({ from: s.validFrom, to: s.validTo })).join(", ")}` })), ...plan.dropped.map((n) => ({ id: n.id, action: nameActionOf(n, actions), text: `the name ${n.name}` }))].map((x) => (
                <div key={x.id}>
                  <span style={{ color: C.ink }}>{x.text}</span>:{" "}
                  <select aria-label={`No longer in Hotar: ${x.text}`} value={x.action} onChange={(e) => setActions({ ...actions, [x.id]: e.target.value })} style={input}>
                    <option value="back">take it back</option>
                    <option value="hold">keep it, and do not ask again</option>
                  </select>
                </div>
              ))}
            </div>
          )}
          {questions.length > 0 && <div style={h4}>Already in your list, for the same time</div>}
          {questions.map((x) => (
            <div key={x.edge.id} data-testid="hotar-existing">
              <span style={{ color: C.ink }}>{x.childName}</span> under {x.parentName}, {x.edge.validFrom || x.edge.validTo ? period({ from: x.edge.validFrom, to: x.edge.validTo }) : "always"}:{" "}
              <select aria-label={`${x.childName} under ${x.parentName}`} value={actionOf(x, actions)} onChange={(e) => setActions({ ...actions, [x.edge.id]: e.target.value })} style={input}>
                <option value="keep">keep it as it is</option>
                {x.yields && <option value="yield">make room for Hotar's periods</option>}
                {x.start && <option value="start">let it begin in {x.start}</option>}
                <option value="remove">remove it</option>
              </select>
            </div>
          ))}
          {shown.map((list) => (
            <div key={list[0].row.child}>
              <div style={h4}>{list[0].row.childName} belongs to</div>
              {list.map(({ row, state, by }) => (
                <div key={row.key} data-testid="hotar-row" data-state={state} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline", opacity: state === "covered" || state === "blocked" ? 0.6 : 1 }}>
                  <span style={{ minWidth: 150 }}>{row.today ? "today" : period(row)}</span>
                  {row.options.length === 1 ? <span style={{ color: C.ink }}>{row.options[0].name}</span> : (
                    <select aria-label={`${row.childName}, ${period(row)}`} value={choiceOf(row, choices)} onChange={(e) => setChoices({ ...choices, [row.of ?? row.key]: e.target.value })} style={input}>
                      <option value="">the sources disagree: leave empty</option>
                      {row.options.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.titles.join("; ")})</option>)}
                    </select>
                  )}
                  {row.options.length === 1 && <span>{row.options[0].titles.join("; ")}</span>}
                  {state === "covered" && <span>· already in your list</span>}
                  {state === "blocked" && <span>· left out: your list has {by} then</span>}
                </div>
              ))}
            </div>
          ))}
          {plan.possible.length > 0 && (
            <div data-testid="hotar-possible">
              <div style={h4}>Possible</div>
              <div>Hotar's sources do not say when these changes were: {one.name} belonged to each for some of the time shown, perhaps not all of it. They are not added unless you choose the years.</div>
              {plan.possible.map((p) => {
                const pick = picks[p.key], result = todo.picked[p.key], put = (more) => setPicks({ ...picks, [p.key]: { ...pick, ...more } });
                return (
                  <div key={p.key} data-testid="hotar-possible-row" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
                    <span style={{ minWidth: 150 }}>within {period(p)}</span><span style={{ color: C.ink }}>{p.name}</span><span>{p.titles.join("; ")}</span>
                    {!pick ? <button style={mini} aria-label={`Add ${p.name}, within ${period(p)}`} onClick={() => setPicks({ ...picks, [p.key]: { from: p.began ? p.from ?? "" : "", to: p.ended ? p.to ?? "" : "" } })}>Add…</button> : (
                      <div style={{ flexBasis: "100%", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "baseline", paddingLeft: 12 }}>
                        <label>from <input aria-label={`${p.name}: first year`} value={pick.from} placeholder={p.from ?? ""} onChange={(e) => put({ from: e.target.value })} style={{ ...input, width: 86 }} /></label>
                        <label>until <input aria-label={`${p.name}: last year`} value={pick.to} placeholder={p.to ?? ""} onChange={(e) => put({ to: e.target.value })} style={{ ...input, width: 86 }} /></label>
                        <button style={mini} onClick={() => setPicks(Object.fromEntries(Object.entries(picks).filter(([k]) => k !== p.key)))}>Do not add</button>
                        <span role="status">{result?.error ?? (result?.parts.length ? `Will be added: ${result.parts.map(period).join(", ")}.${result.by.length ? ` The rest is taken by ${result.by.join(", ")}.` : ""}` : `Nothing to add: these years are taken by ${result?.by.join(", ")}.`)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {plan.rename && <div data-testid="hotar-rename" style={{ marginTop: 8 }}>Main name: <span style={{ color: C.ink }}>{plan.rename.name}</span>, as today. {plan.rename.from.name} stays as an older name.</div>}
          {todo.covered.length > 0 && <button style={{ ...mini, marginTop: 8 }} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide what your list has already" : `${count(todo.covered.length, "period")} already in your list: show`}</button>}
          <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button style={btnStyle(true)} disabled={busy || Object.values(todo.picked).some((r) => r.error) || !(todo.add.length || changes || todo.remove.length || plan.names.length || plan.rename || plan.seen.length || back || held)} onClick={apply}>
              Add {count(todo.add.length, "parent")}{changes ? `, change ${changes}` : ""}{todo.remove.length ? `, remove ${todo.remove.length}` : ""}{back ? `, take back ${back}` : ""}{held ? `, keep ${held}` : ""}{plan.names.length ? `, add ${count(plan.names.length, "name")}` : ""}{plan.rename ? ", correct the main name" : ""}{plan.seen.length ? `, note when ${count(plan.seen.length, "name")} ${plan.seen.length === 1 ? "was" : "were"} seen` : ""}
            </button>
            <span>A period without a source stays empty. Each source and its licence are kept with what you add.</span>
          </div>
        </>
      )}
    </div>
  );
}
