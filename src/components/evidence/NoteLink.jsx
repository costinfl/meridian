import React, { useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { isAnnotationRegion, suggestEntries, suggestSubject, recordLabel, linkNote, unlinkNote, recordsOfPage } from "../../evidence/index.js";
import LatinHint from "./LatinHint.jsx";

// Stamps and margin notes on the Records tab (reviewer decisions, 2026-12-15): a note record shows which entry it is
// on and who it is about. Meridian suggests the entry (the one around or nearest to the note) and the person (by role
// and name); nothing is linked until you press Link. An entry lists the notes on it.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const select = { font: "400 11.5px Archivo, sans-serif", maxWidth: 280 };
const strip = { ...small, color: C.ink, margin: "6px 0 2px", padding: "5px 8px", background: C.paper, border: `1px dashed ${C.rule}`, borderRadius: 3, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" };

/** Entries of the whole copy (for "Other entry…"), this page first: [{ item, pageLabel }]. */
async function entriesOfCopy(library, page) {
  const pages = (await library.pages.listPages(page.copyId)).sort((a, b) => (a.id === page.id ? -1 : b.id === page.id ? 1 : a.pageIndex - b.pageIndex));
  const out = [];
  for (const p of pages) for (const item of await recordsOfPage(library, p.id)) {
    if (!isAnnotationRegion(item.region)) out.push({ item, pageLabel: p.label || `page ${p.pageIndex + 1}` });
  }
  return out;
}

/**
 * @param {{ library, page, item, items: object[], links: { entryOf: Map, notesOf: Map, subjectOf: Map }, onSelectRegion, onDone: (msg) => void }} props
 */
export default function NoteLink({ library, page, item, items, links, onSelectRegion, onDone }) {
  const isNote = isAnnotationRegion(item.region);
  const linkedTo = links.entryOf.get(item.record.id) ?? null;
  const [editing, setEditing] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [others, setOthers] = useState(null);         // entries of the copy, when "Other entry…" is open
  const [entryId, setEntryId] = useState(null);
  const [picked, setPicked] = useState(null);         // the person you chose; null = the suggested one, "" = nobody
  const [linkedEntry, setLinkedEntry] = useState(null); // { record, personas } of the linked entry (any page)
  const suggestions = useMemo(() => (isNote ? suggestEntries(item, items) : []), [isNote, item, items]);
  const notePersonas = item.personas.map((p) => p.persona);

  const choices = others ?? suggestions.map((s) => ({ item: s.item, why: s.why }));
  const chosen = choices.find((c) => c.item.record.id === entryId) ?? choices[0] ?? null;
  const entryPersonas = chosen ? chosen.item.personas.map((p) => p.persona) : [];
  const proposal = useMemo(() => suggestSubject(notePersonas, entryPersonas), [chosen?.item.record.id, item]);   // eslint-disable-line react-hooks/exhaustive-deps
  const entryPersonaId = picked ?? proposal.entryPersonaId ?? "";

  useEffect(() => {
    let off = false;
    if (!linkedTo) { setLinkedEntry(null); return undefined; }
    const here = items.find((i) => i.record.id === linkedTo);
    if (here) setLinkedEntry({ record: here.record, personas: here.personas.map((p) => p.persona), regionId: here.regionId });
    else Promise.all([library.records.getRecord(linkedTo), library.records.personasOf(linkedTo)]).then(([record, personas]) => { if (!off && record) setLinkedEntry({ record, personas, regionId: null }); });
    return () => { off = true; };
  }, [library, linkedTo, items]);

  if (!isNote) {
    const notes = (links.notesOf.get(item.record.id) ?? []);
    if (!notes.length) return null;
    const here = notes.map((id) => items.find((i) => i.record.id === id)).filter(Boolean);
    return (
      <div data-testid="entry-notes" style={strip}>
        <span>Notes on this entry:</span>
        {here.map((n) => (
          <span key={n.record.id} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
            <strong>{recordLabel(n.record, n.personas.map((p) => p.persona))}</strong>
            {n.region && <button style={mini} onClick={() => onSelectRegion(n.regionId)}>Show</button>}
          </span>
        ))}
        {notes.length > here.length && <span>{here.length ? "and " : ""}{notes.length - here.length} on other pages</span>}
      </div>
    );
  }

  const linkNow = async () => {
    try {
      await linkNote({ library, noteRecordId: item.record.id, entryRecordId: chosen.item.record.id,
        notePersonaId: entryPersonaId ? proposal.notePersonaId : null, entryPersonaId: entryPersonaId || null });
      setEditing(false); setOthers(null); setPicked(null);
      onDone(`Linked: this note is on ${recordLabel(chosen.item.record, entryPersonas)}.`, { linked: true });
    } catch (e) { onDone(`Not linked: ${e.message}`); }
  };
  const unlink = async () => {
    try { await unlinkNote({ library, noteRecordId: item.record.id }); onDone("Unlinked: the note is no longer on that entry (the earlier link is kept in its history)."); }
    catch (e) { onDone(`Not unlinked: ${e.message}`); }
  };

  if (linkedTo && !editing) {
    const about = linkedEntry?.personas.find((p) => p.id === [...links.subjectOf].find(([k]) => notePersonas.some((n) => n.id === k))?.[1]);
    return (
      <div data-testid="note-on" style={strip}>
        <span>Note on: <strong>{linkedEntry ? recordLabel(linkedEntry.record, linkedEntry.personas) : "…"}</strong>{about && <> · about <strong>{about.nameAsWritten}</strong><LatinHint text={about.nameAsWritten} /> ({about.role})</>}</span>
        {linkedEntry?.regionId && <button style={mini} onClick={() => onSelectRegion(linkedEntry.regionId)}>Show entry</button>}
        <button style={mini} onClick={() => setEditing(true)}>Change</button>
        <button style={mini} onClick={unlink}>Unlink</button>
      </div>
    );
  }
  if (hidden && !editing) return <div style={small}><button style={mini} onClick={() => setHidden(false)}>Link this note to its entry…</button></div>;

  const pickOther = async () => setOthers(await entriesOfCopy(library, page));
  return (
    <div data-testid="note-suggestion" style={strip}>
      {!chosen ? (
        <span>No entry on this page to link this note to.</span>
      ) : (
        <>
          <span>On the entry:</span>
          <select aria-label="Entry this note is on" style={select} value={chosen.item.record.id} onChange={(e) => { setEntryId(e.target.value); setPicked(null); }}>
            {choices.map((c) => <option key={c.item.record.id} value={c.item.record.id}>{recordLabel(c.item.record, c.item.personas.map((p) => p.persona))}{c.why ? ` (${c.why})` : c.pageLabel ? ` (${c.pageLabel})` : ""}</option>)}
          </select>
          {entryPersonas.length > 0 && proposal.notePersonaId && (
            <>
              <span>· {notePersonas.find((p) => p.id === proposal.notePersonaId)?.nameAsWritten} is</span>
              <select aria-label="Who the note is about" style={select} value={entryPersonaId} onChange={(e) => setPicked(e.target.value)}>
                {entryPersonas.map((p) => <option key={p.id} value={p.id}>{p.nameAsWritten} ({p.role})</option>)}
                <option value="">nobody of the entry</option>
              </select>
            </>
          )}
          <button style={{ ...mini, ...btnStyle(true), padding: "2px 8px", fontSize: 11 }} onClick={linkNow}>Link</button>
        </>
      )}
      {!others && <button style={mini} onClick={pickOther}>Other entry…</button>}
      {editing ? <button style={mini} onClick={() => { setEditing(false); setOthers(null); }}>Cancel</button> : <button style={mini} onClick={() => setHidden(true)}>Not now</button>}
    </div>
  );
}
