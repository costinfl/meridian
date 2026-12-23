import React, { useState } from "react";
import { C, btnStyle } from "../theme.js";
import { factChoicesFor, allFactsOf } from "../conclusions/personRecords.js";
import { displayName } from "../models/project.js";

const note = { font: "italic 500 11px Archivo, sans-serif" };
const small = { ...btnStyle(false), padding: "1px 6px", fontSize: 11 };

/** What a record is to the person's facts, in words: "evidence for: Birth · contradicts: Death". */
export function usedWords(r) {
  const against = r.contradicts ?? [], so = (r.used ?? []).filter((l) => !against.includes(l));
  return [so.length && `evidence for: ${so.join(", ")}`, against.length && `contradicts: ${against.join(", ")}`].filter(Boolean).join(" · ") || "not used yet";
}

/**
 * One record in a list (the records modal of the lanes, and the Records of the person page): kind, date,
 * role, names, where it counts, what it is evidence for. In research mode a record of a person not used yet offers
 * "Use for a fact…" (PR #34 review, a): the choice opens that fact's editor with the record's name to search.
 * @param {{ r, person?, year?, research?, showYear?, onOpenPage?: (open) => void, onUseFact?: (fact, query) => void }} props
 */
// onDetach(usedFact) / onUndoDetach(usedFact): "Detach from Birth" in research mode, with Undo (PR #36)
// personOf(personaId) → { id, name } | null and onOpenPerson(id): the people of the record accepted for someone in the
// tree are links to their page (place lists; PR #37 review, b)
export default function RecordRow({ r, person = null, year = null, research = false, showYear = false, onOpenPage = null, onUseFact = null, onDetach = null, onUndoDetach = null,
  personOf = null, onOpenPerson = null, onAddFact = null, onAddRelative = null, onLinkSame = null }) {
  const [choosing, setChoosing] = useState(false);
  const [detached, setDetached] = useState(null);   // { uf } just detached, or { error }
  // "Add Birth from this record" (reviewer's choices, 2026-12-16): onAddFact(entry) → { text, undo }
  const [added, setAdded] = useState(null);
  const offer = research && person && onAddFact && !r.waiting && !added ? r.addOffer : null;
  const doAdd = async () => { try { setAdded(await onAddFact(r)); } catch (e) { setAdded({ error: `Not added: ${e.message}` }); } };
  const doUndoAdd = () => { try { added.undo(); setAdded({ text: "Undone. The record's values stay confirmed.", done: true }); } catch (e) { setAdded({ error: e.message }); } };
  // relatives from a record (reviewer's choices, 2026-12-17): onAddRelative(entry, offer) → { text, undo }
  const [relDone, setRelDone] = useState({});   // offer key → { text, undo, done } or { error }
  const relOffers = research && person && onAddRelative && !r.waiting ? (r.relativeOffers ?? []).filter((o) => !relDone[o.key]?.undo || relDone[o.key].done) : [];
  const doAddRelative = async (o) => { let res; try { res = await onAddRelative(r, o); } catch (e) { res = { error: `Not added: ${e.message}` }; } setRelDone((d) => ({ ...d, [o.key]: res })); };
  // the record's bride is the wife already on the timeline (PR #39 review, a): onLinkSame(entry, note, sameAs) → { text, undo }
  const doLinkSame = async (n, to) => { let res; try { res = await onLinkSame(r, n, to); } catch (e) { res = { error: `Not linked: ${e.message}` }; } setRelDone((d) => ({ ...d, [n.key]: res })); };
  const doUndoRelative = (k) => { const x = relDone[k]; try { x.undo(); setRelDone((d) => ({ ...d, [k]: { text: x.undoneText ?? "Undone.", done: true } })); } catch (e) { setRelDone((d) => ({ ...d, [k]: { error: e.message } })); } };
  const detachable = research && person && onDetach && !r.waiting ? (r.usedFacts ?? []).filter((uf) => uf.assertionIds?.length) : [];
  const doDetach = async (uf) => { try { await onDetach(uf); setDetached({ uf }); } catch (e) { setDetached({ error: `Not detached: ${e.message}` }); } };
  const doUndo = async () => { const { uf } = detached; setDetached(null); try { await onUndoDetach(uf); } catch (e) { setDetached({ error: `Not attached: ${e.message}` }); } };
  const canUse = research && person && onUseFact && !r.waiting && r.used?.length === 0;
  return (
    <div data-testid="records-row" style={{ display: "flex", alignItems: "flex-start", gap: 10, borderBottom: `1px solid ${C.rule}`, paddingBottom: 6 }}>
      {showYear && <div style={{ width: 34, flexShrink: 0, font: "500 11px 'IBM Plex Mono', monospace", color: C.inkSoft, paddingTop: 1 }}>{r.year ?? "—"}</div>}
      <div style={{ flex: 1, font: "500 12px Archivo, sans-serif", color: C.ink }}>
        <div><b style={{ textTransform: "capitalize" }}>{r.kind}</b> · {r.when}{r.role ? ` · as ${r.role}` : ""}</div>
        {personOf && onOpenPerson && r.personas ? (() => {
          const who = (p, label) => {
            const to = personOf(p.id);
            return to ? <button key={p.id} data-testid="records-person" onClick={() => onOpenPerson(to.id)} title={`Accepted for ${to.name}: open their family panel`}
              style={{ border: "none", background: "none", padding: 0, font: "inherit", color: C.slate, textDecoration: "underline", cursor: "pointer" }}>{label}</button> : <span key={p.id}>{label}</span>;
          };
          const join = (xs) => xs.flatMap((x, i) => (i ? [", ", x] : [x]));
          const main = r.personas.filter((p) => p.principal), rest = r.personas.filter((p) => !p.principal);
          return <>
            {main.length > 0 && <div style={{ color: C.inkSoft }}>{join(main.map((p) => who(p, p.name)))}</div>}
            {rest.length > 0 && <div data-testid="records-others" style={{ color: C.inkSoft, fontSize: 11 }}>also in it: {join(rest.map((p) => who(p, `${p.name}${p.role ? ` (${p.role})` : ""}`)))}</div>}
          </>;
        })() : <>
          {r.names?.length > 0 && <div style={{ color: C.inkSoft }}>{r.names.join(", ")}</div>}
          {r.others?.length > 0 && <div data-testid="records-others" style={{ color: C.inkSoft, fontSize: 11 }}>also in it: {r.others.join(", ")}</div>}
        </>}
        {r.residents?.length > 0 && <div style={{ color: C.inkSoft }}>lived here: {r.residents.join(", ")}</div>}
        {r.confirmed === false && <div style={{ ...note, color: C.focus }}>place not yet confirmed</div>}
        {r.fromIndex && <div data-testid="records-index" style={{ ...note, color: C.inkSoft }}>from the Archives index · {r.scan ? `scan: ${r.scan}` : "no scan yet: its values are the index's, not the register's"}</div>}
        {r.boxCorrected && (
          <div data-testid="records-box-corrected" style={{ ...note, color: C.inkSoft, display: "flex", gap: 6, alignItems: "center" }}>
            <span>box corrected on the page since it was read</span>
            {r.open && onOpenPage && <button style={small} onClick={() => onOpenPage(r.open)}>See it on the page</button>}
          </div>
        )}
        {r.waiting ? <div data-testid="records-used" style={{ ...note, color: C.inkSoft }}>waiting in Matches: not accepted for this person yet</div>
          : r.used && <div data-testid="records-used" style={{ ...note, color: r.used.length ? C.slate : C.focus }}>{usedWords(r)}</div>}
        {research && !r.waiting && r.relativesPresent?.length > 0 && <div data-testid="records-relatives" style={{ ...note, color: C.slate }}>relations it shows: {r.relativesPresent.join(", ")}</div>}
        {research && person && !r.waiting && (r.relativeNotes ?? []).filter((n) => !relDone[n.key]?.undo || relDone[n.key].done).map((n) => (
          <div key={n.key} data-testid="records-conflict" style={{ ...note, color: C.inkSoft, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span>{n.text}</span>
            {n.kind === "spouse-known" && onLinkSame && n.sameAs.map((to) => (
              <button key={to.personId} style={small} onClick={() => doLinkSame(n, to)}
                title={`Links ${n.otherName} in this record to ${to.name}, already on the timeline`}>Same person as {to.name}</button>
            ))}
          </div>
        ))}
        {!r.waiting && r.onceUsed?.length > 0 && <div data-testid="records-once" style={{ ...note, color: C.inkSoft }}>once evidence for: {r.onceUsed.join(", ")} (detached)</div>}
        {detachable.length > 0 && !detached?.uf && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
            {detachable.map((uf) => (
              <button key={`${uf.kind}:${uf.factId}`} style={small} title="Take this record off the fact: the fact's own values stay; the fact's editor keeps it under Detached earlier"
                onClick={() => doDetach(uf)}>Detach from {uf.label}</button>
            ))}
          </div>
        )}
        {detached && (
          <div role="status" data-testid="records-detached" style={{ ...note, color: detached.error ? C.focus : C.ink, display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
            <span>{detached.error ?? `Detached from ${detached.uf.label}. The fact's own values are unchanged.`}</span>
            {detached.uf && onUndoDetach && <button style={small} onClick={doUndo}>Undo</button>}
          </div>
        )}
        {offer && (
          <button style={{ ...small, marginTop: 4, alignSelf: "flex-start" }} onClick={doAdd}
            title={`Adds ${offer.label} (${offer.year}${offer.place ? `, ${offer.place}` : ""}) to ${displayName(person)}, with this record's date and place as its evidence${offer.needsConfirm ? "; confirms them too" : ""}`}>
            {offer.needsConfirm ? `Confirm and add ${offer.label}` : `Add ${offer.label} from this record`}</button>
        )}
        {added && (
          <div role="status" data-testid="records-added" style={{ ...note, color: added.error ? C.focus : C.ink, display: "flex", gap: 6, alignItems: "center", marginTop: 4, flexWrap: "wrap" }}>
            <span>{added.error ?? added.text}</span>
            {added.undo && !added.done && <button style={small} onClick={doUndoAdd}>Undo</button>}
          </div>
        )}
        {relOffers.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
            {relOffers.map((o) => (
              <button key={o.key} style={small} data-testid="records-add-relative" onClick={() => doAddRelative(o)}
                title={`${o.newPerson ? `Creates ${o.otherName} from the record, links them, and adds` : "Adds"} them as ${displayName(person)}'s ${o.word}${o.needsConfirm ? "; confirms the relation the record states" : ""}`}>{o.label}</button>
            ))}
          </div>
        )}
        {Object.entries(relDone).map(([k, x]) => (
          <div key={k} role="status" data-testid="records-relative" style={{ ...note, color: x.error ? C.focus : C.ink, display: "flex", gap: 6, alignItems: "center", marginTop: 4, flexWrap: "wrap" }}>
            <span>{x.error ?? x.text}</span>
            {x.undo && !x.done && <button style={small} onClick={() => doUndoRelative(k)}>Undo</button>}
          </div>
        ))}
        {canUse && (choosing ? (
          <div data-testid="fact-choices" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
            {factChoicesFor(person, r, year ?? r.year).map((f, k) => (
              <button key={k} style={{ ...small, fontWeight: f.suggested ? 700 : 500 }} title={f.suggested ? "The likely fact for this record" : undefined}
                onClick={() => onUseFact(f, r.names?.[0] ?? displayName(person))}>{f.label}</button>
            ))}
            {!allFactsOf(person).length && <span style={{ font: "500 11px Archivo, sans-serif", color: C.inkSoft }}>This person has no facts yet: add one on the lane first.</span>}
          </div>
        ) : (
          <button style={{ ...small, marginTop: 4 }} onClick={() => setChoosing(true)}
            title="Choose the fact this record is evidence for: its editor opens with the record's values to attach">Use for a fact…</button>
        ))}
      </div>
      {r.open && onOpenPage && <button style={btnStyle(false)} onClick={() => onOpenPage(r.open)}>Open the page</button>}
    </div>
  );
}
