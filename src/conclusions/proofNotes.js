/*
 * Written conclusions (feature review, round 2, 2026-12-23): why the researcher decided as they did, on a fact or a
 * family tie. They stay in project.proofNotes. A new wording adds an entry with `supersedesId` (I1); Remove marks the
 * entry `removedAt` and keeps it readable among the earlier wordings. All pure; each write is a USER ACTION.
 *   subject: { kind: "fact", id: factRefOf(…) } | { kind: "family", id } | { kind: "parent", id: "<childId>><parentId>" }
 */
import { addProofNote } from "./conclusions.js";

const about = (n, s) => (n.subjects ?? []).some((x) => x.kind === s.kind && x.id === s.id);

/** { current: note|null, earlier: [note, newest first] } for one subject. */
export function conclusionOf(project, subject) {
  const all = (project?.proofNotes ?? []).filter((n) => about(n, subject));
  const replaced = new Set(all.map((n) => n.supersedesId).filter(Boolean));
  const live = all.filter((n) => !n.removedAt && !replaced.has(n.id));
  const current = live[live.length - 1] ?? null;
  return { current, earlier: all.filter((n) => n !== current).reverse() };
}

/** Write or reword. The same words again change nothing. `origin`: "gedcom" when it was read from a file; `searchIds`: the
 *  searches of the research log it rests on (not given: as before). */
export function writeConclusion(project, subject, text, { origin = null, searchIds = null } = {}) {
  const { current } = conclusionOf(project, subject), said = String(text ?? "").trim();
  if (!said) throw new Error("Write why you decided this way.");
  const rests = searchIds ?? current?.searchIds ?? [], had = current?.searchIds ?? [];
  if (current?.text === said && rests.length === had.length && rests.every((id) => had.includes(id))) return project;
  const { project: next, item } = addProofNote(project, { subjects: [subject], text: said });
  const more = { ...(current ? { supersedesId: current.id } : {}), ...(origin ? { origin } : {}), ...(rests.length ? { searchIds: [...rests] } : {}) };
  return Object.keys(more).length ? { ...next, proofNotes: next.proofNotes.map((n) => (n.id === item.id ? { ...n, ...more } : n)) } : next;
}

export function removeConclusion(project, subject, at = new Date().toISOString()) {
  const { current } = conclusionOf(project, subject);
  return current ? { ...project, proofNotes: project.proofNotes.map((n) => (n.id === current.id ? { ...n, removedAt: at } : n)) } : project;
}

/** Back to how the conclusion was: `before` is project.proofNotes as it was, for this subject only. */
export function restoreConclusion(project, subject, before) {
  const mine = (before ?? []).filter((n) => about(n, subject));
  return { ...project, proofNotes: [...(project.proofNotes ?? []).filter((n) => !about(n, subject)), ...mine] };
}

/** The current conclusions by subject: Map "kind|id" → text (for the GEDCOM export). */
export function currentConclusions(project) {
  const out = new Map();
  for (const n of project?.proofNotes ?? []) for (const s of n.subjects ?? []) {
    const key = `${s.kind}|${s.id}`;
    if (!out.has(key)) out.set(key, conclusionOf(project, s).current?.text ?? null);
  }
  for (const [k, v] of out) if (!v) out.delete(k);
  return out;
}
