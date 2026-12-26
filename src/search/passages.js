import { fromJdn } from "../evidence/domain/fuzzyDate.js";
import { prepare, currentLayer } from "./documents.js";

// Passages for search by meaning (semantic search, 2026-12-18): the short pieces of text that are embedded.
// Built from the same library snapshot as the word index, so they see exactly the live text (rejected and superseded
// values and withdrawn records left out), plus the project's own notes and sources, which the page sends along
// (search does not import the project model). A passage is { id, kind, text, hash, ... what to open }.
//
// Vectors are stored by the hash of the text alone (content-addressed): a passage that did not change keeps its
// vector, and any run embeds only texts it has never seen, so an update gives the same vectors as a full rebuild (I7).

export const CHUNK_WORDS = 60;
export const OVERLAP_WORDS = 10;
const MAX_TEXT = 20000;   // a very long pasted text is read up to here

/** A short stable hash of a text (FNV-1a, two lanes): 16 hex characters. */
export function hashText(text) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

/**
 * A text cut into passages of about `words` words, on line boundaries where it can (a long line is cut by words),
 * each starting with the last `overlap` words of the one before. Whitespace inside a passage is one space.
 */
export function chunkText(text, { words = CHUNK_WORDS, overlap = OVERLAP_WORDS } = {}) {
  const pieces = [];
  for (const line of String(text ?? "").slice(0, MAX_TEXT).split(/\n+/)) {
    const ws = line.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < ws.length; i += words) pieces.push(ws.slice(i, i + words));
  }
  const out = [];
  let cur = [], fresh = 0;
  for (const piece of pieces) {
    if (fresh && cur.length + piece.length > words) { out.push(cur.join(" ")); cur = cur.slice(-overlap); fresh = 0; }
    cur.push(...piece);
    fresh += piece.length;
  }
  if (fresh) out.push(cur.join(" "));
  return out;
}

const yearOfDay = (d) => (Number.isInteger(d) ? fromJdn(d, "gregorian").year : null);
const dateWords = (event) => {
  if (!event) return "";
  if (event.asWritten) return event.asWritten;
  const a = yearOfDay(event.earliestDay), b = yearOfDay(event.latestDay);
  return a == null ? "" : a === b ? String(a) : `${a}–${b}`;
};
const HIDDEN_IN_SENTENCE = new Set(["name", "role", "sex"]);
const words = (s) => String(s ?? "").replace(/_/g, " ");
const add = (out, p) => { const text = p.text.trim(); if (text) out.push({ ...p, text, hash: hashText(text) }); };

/** The passages of a library snapshot (library.searchIndex.snapshot()): page text, records, sources. */
export function libraryPassages(snapshot) {
  const ctx = prepare(snapshot);
  const out = [];
  // page text: the current transcription and the current modern reading of each live region
  for (const region of [...snapshot.regions].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (ctx.supersededRegions.has(region.id)) continue;   // a corrected box is read through its newest version
    const layers = ctx.layersByRegion.get(region.id) ?? [];
    for (const kind of ["transcription", "reading"]) {
      const layer = currentLayer(layers, kind);
      chunkText(layer?.originalText).forEach((text, i) => add(out, { id: `t:${region.id}:${kind[0]}${i}`, kind: "text", regionId: region.id, text }));
    }
  }
  // records: one sentence each, from the record's kind, date, people and the values read about them
  const live = new Map();
  for (const list of ctx.assertionsByRegion.values()) for (const a of list) live.set(a.id, a);
  const bySubject = new Map();
  for (const a of live.values()) { if (!bySubject.has(a.subjectId)) bySubject.set(a.subjectId, []); bySubject.get(a.subjectId).push(a); }
  const valuesOf = (id) => (bySubject.get(id) ?? []).filter((a) => !HIDDEN_IN_SENTENCE.has(a.property) && a.originalValue).map((a) => `${words(a.property)}: ${a.originalValue}`);
  for (const rec of [...snapshot.records].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const people = (ctx.personasByRecord.get(rec.id) ?? []).slice().sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((p) => [`${words(p.role)}: ${p.nameAsWritten}`, ...valuesOf(p.id)].join(", "));
    const head = [rec.kind === "other" ? "Record" : rec.kind[0].toUpperCase() + rec.kind.slice(1), dateWords(rec.event)].filter(Boolean).join(", ");
    const text = [head, ...people, ...valuesOf(rec.id)].join("; ");
    add(out, { id: `r:${rec.id}`, kind: "record", recordId: rec.id, regionId: rec.regionIds[0], text: text.slice(0, 2000) });
  }
  // library sources: what they are and where they come from
  for (const s of snapshot.sources.filter((x) => !x.joinedIntoId).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const call = s.callNumber ? Object.values(s.callNumber).filter(Boolean).join(" / ") : "";
    const text = [s.title, words(s.kind), s.issuingAuthority, s.placeText, s.dateText, call, s.citation].filter(Boolean).join(". ");
    add(out, { id: `s:${s.id}`, kind: "source", sourceId: s.id, sourceTitle: s.title, sourceKind: s.kind, text });
  }
  return out;
}

const KIND_WORDS = { event: "event", period: "role", group: "group", annotation: "note", era: "era", birth: "birth", death: "death", source: "source", proof: "proof note" };

// how a conclusion names a fact (conclusions/attachedEvidence.js factRefOf); a couple's fact by its own id
const factRef = (personId, { kind, item }) => (kind === "birth" || kind === "death" ? `${personId}#${kind}` : item.familyId ? item.id : `${personId}#${kind}:${item.id}`);
/** The conclusions as they stand: not the earlier wordings, nor the removed ones (conclusions/proofNotes.js). */
function currentNotes(project) {
  const all = project?.proofNotes ?? [], replaced = new Set(all.map((n) => n.supersedesId).filter(Boolean));
  return all.filter((n) => !n.removedAt && !replaced.has(n.id));
}

/**
 * The passages of a project (plain data, sent by the page): notes on people's facts, events, roles and groups,
 * accolades and eras, proof notes, and the project's sources. Only items with a note (or a source's text) are taken:
 * a bare label is already on the timeline. Each passage carries `open` (what Search opens) and `year` when known.
 */
export function projectPassages(project) {
  const out = [];
  const factOwner = new Map(), couples = new Set();
  for (const p of project?.people ?? []) {
    const facts = [
      ...["birth", "death"].map((k) => (p[k] ? { kind: k, item: p[k], label: `${k === "birth" ? "Birth" : "Death"} of ${p.name}` } : null)).filter(Boolean),
      ...(p.events ?? []).map((item) => ({ kind: "event", item, label: item.label })),
      ...(p.periods ?? []).map((item) => ({ kind: "period", item, label: item.label })),
      ...(p.groups ?? []).map((item) => ({ kind: "group", item, label: item.label })),
    ];
    for (const f of facts) {
      if (f.item.id) factOwner.set(f.item.id, { person: p, fact: f });
      factOwner.set(factRef(p.id, f), { person: p, fact: f });
      if (!String(f.item.note ?? "").trim()) continue;
      if (f.item.familyId) { if (couples.has(f.item.id)) continue; couples.add(f.item.id); }   // a couple's marriage: once
      const year = f.item.year ?? f.item.start ?? null;
      chunkText([`${p.name}: ${f.label ?? ""}`, f.item.place, f.item.note].filter(Boolean).join(". ")).forEach((text, i) => add(out, {
        id: `n:${f.kind}:${p.id}:${f.item.id ?? f.kind}:${i}`, kind: "note", noteKind: f.kind, label: `${p.name} · ${f.label || KIND_WORDS[f.kind]}`, year, text,
        open: { kind: f.kind, personId: p.id, itemId: f.item.id ?? null },
      }));
    }
  }
  for (const a of project?.annotations ?? []) if (String(a.note ?? "").trim()) chunkText([a.title, a.note].filter(Boolean).join(". ")).forEach((text, i) => add(out, {
    id: `n:annotation:${a.id}:${i}`, kind: "note", noteKind: "annotation", label: a.title || "Note", year: a.start ?? null, text, open: { kind: "annotation", itemId: a.id, laneKey: a.laneKey },
  }));
  for (const e of project?.eras ?? []) if (String(e.note ?? "").trim()) chunkText([e.label, e.note].filter(Boolean).join(". ")).forEach((text, i) => add(out, {
    id: `n:era:${e.id}:${i}`, kind: "note", noteKind: "era", label: e.label || "Era", year: e.start ?? null, text, open: { kind: "era", itemId: e.id },
  }));
  const people = new Map((project?.people ?? []).map((p) => [p.id, p])), families = new Map((project?.families ?? []).map((f) => [f.id, f]));
  // a conclusion on a family tie: { child, parent } or a couple; it opens the page of the first
  const tieOf = (s) => {
    const [a, b] = s.kind === "parent" ? String(s.id).split(">") : s.kind === "family" ? [families.get(s.id)?.partner1Id, families.get(s.id)?.partner2Id] : [];
    return people.has(a) && people.has(b) ? { a: people.get(a), b: people.get(b), word: s.kind === "parent" ? "parent" : "couple" } : null;
  };
  for (const n of currentNotes(project)) {
    const subject = (n.subjects ?? []).map((s) => factOwner.get(s.id)).find(Boolean), tie = subject ? null : (n.subjects ?? []).map(tieOf).find(Boolean);
    if (tie) {
      chunkText(n.text).forEach((text, i) => add(out, { id: `n:proof:${n.id}:${i}`, kind: "note", noteKind: "proof", year: null, text,
        label: tie.word === "parent" ? `Conclusion · ${tie.b.name} as parent of ${tie.a.name}` : `Conclusion · ${tie.a.name} and ${tie.b.name}`, open: { kind: "person", personId: tie.a.id } }));
      continue;
    }
    chunkText(n.text).forEach((text, i) => add(out, {
      id: `n:proof:${n.id}:${i}`, kind: "note", noteKind: "proof", label: subject ? `Conclusion · ${subject.person.name}` : "Conclusion", year: null, text,
      open: subject ? { kind: "person", personId: subject.person.id, ref: factRef(subject.person.id, subject.fact) } : null,   // it is written on their page
    }));
  }
  for (const s of project?.sources ?? []) {
    const head = [s.title, s.date, s.repository, s.description, s.citation].filter((x) => String(x ?? "").trim()).join(". ");
    chunkText([head, typeof s.text === "string" ? s.text : ""].filter(Boolean).join("\n")).forEach((text, i) => add(out, {
      id: `n:source:${s.id}:${i}`, kind: "note", noteKind: "source", label: s.title || "Source", year: null, text, open: { kind: "source", sourceId: s.id },
    }));
  }
  return out;
}

// ---- meaning as a reason in Matches (PR #50 review, b) ----
// Only values that carry meaning: what someone did, their title, religion, notes (a cause of death is a note).
// Names, roles, dates, ages and places are compared by Matches itself, and in a sentence they would drown the rest.
const NOT_MEANING = /^(name|role|sex|age|statedAge|houseNumber|relation|residence)$|date$|Date$|place$|Place$/;

/**
 * For each record person with values that carry meaning, those values, each on its own ("occupation: profesoru",
 * "informantFor: nepotu mortei"). Map personaId -> [text]. Without the record's kind, date and role: with the real
 * model a "Death, 1866" made any death note agree with every person of a death record (0.39 for an informant), and
 * one value beside another dilutes it, so each is compared alone.
 */
export function personaSentences(snapshot) {
  const ctx = prepare(snapshot);
  const bySubject = new Map();
  for (const list of ctx.assertionsByRegion.values()) for (const a of list) {
    if (NOT_MEANING.test(a.property) || !a.originalValue) continue;
    if (!bySubject.has(a.subjectId)) bySubject.set(a.subjectId, new Map());
    bySubject.get(a.subjectId).set(a.id, `${words(a.property.replace(/^x-/, ""))}: ${a.originalValue}`);
  }
  const out = new Map();
  for (const p of snapshot.personas) {
    const own = [...new Set(bySubject.get(p.id)?.values() ?? [])].sort().map((t) => t.slice(0, 500));
    if (own.length && ctx.recordById.has(p.recordId)) out.set(p.id, own);
  }
  return out;
}

/** What a person of the tree is said to be in your notes: fact notes, roles and occupations, brackets, proof notes. */
export function personNoteTexts(project, personId) {
  const p = (project?.people ?? []).find((x) => x.id === personId);
  if (!p) return [];
  const out = [];
  const facts = [...["birth", "death"].map((k) => p[k]).filter(Boolean), ...(p.events ?? []), ...(p.groups ?? [])];
  for (const f of facts) if (String(f.note ?? "").trim()) out.push([f.label, f.note].filter(Boolean).join(". "));
  for (const r of p.periods ?? []) if (String(r.label ?? "").trim() || String(r.note ?? "").trim()) out.push([r.label, r.note].filter(Boolean).join(". "));   // a role or occupation says what they did, even without a note
  for (const a of project.annotations ?? []) if (a.laneKey === `p:${personId}` && String(a.note ?? "").trim()) out.push([a.title, a.note].filter(Boolean).join(". "));
  const factIds = new Set([...facts, ...(p.periods ?? [])].map((f) => f.id).filter(Boolean));
  for (const [kind, list] of [["birth", [p.birth]], ["death", [p.death]], ["event", p.events], ["group", p.groups], ["period", p.periods]]) for (const item of list ?? []) if (item) factIds.add(factRef(p.id, { kind, item }));
  for (const n of currentNotes(project)) if ((n.subjects ?? []).some((s) => factIds.has(s.id))) out.push(n.text);
  return [...new Set(out.map((t) => t.trim()).filter(Boolean))];
}
