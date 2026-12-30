/*
 * The research log (feature review, round 2; plan of 2026-12-26): where the researcher looked, what for, and what came
 * of it, also when nothing did. `project.research = { questions, searches }`, made by the first entry; working notes,
 * so an edit replaces what was there (the evidence library stays append-only, I1).
 *   question: { id, text, personIds, status: "open"|"answered", answer, answeredAt, createdAt }
 *   search:   { id, questionId, personIds, where, sourceId, lookedFor, yearFrom, yearTo, result, lookedAt, note, origin, createdAt }
 *   task:     { id, personId, goals: [{ key, text, questionId }], createdAt, readAt } in `tasks`, made when a research task
 *             for an agent leaves the app (researchTask.js); a search the agent reports has origin "research-agent"
 * One search can serve several people and stands once. Days are the researcher's own ("2026-12-26"). A conclusion may
 * name searches it rests on (proofNotes `searchIds`); one no longer in the log is passed over, and counts again when an
 * Undo brings it back. All pure; each write is a USER ACTION, and nothing here decides a result or an answer (I6).
 */
import { coupleRef } from "../models/coupleFacts.js";
import { plain } from "../models/peopleSearch.js";

export const RESULTS = ["todo", "found", "nothing", "unclear"];
export const RESULT_WORDS = { todo: "Still to look", found: "Found", nothing: "Nothing found", unclear: "Unclear" };

const NONE = { questions: [], searches: [] };
export const researchOf = (project) => ({ ...NONE, ...(project?.research ?? {}) });
const put = (project, key, list) => ({ ...project, research: { ...researchOf(project), [key]: list } });
const words = (v) => String(v ?? "").trim();
const ids = (project, list) => { const known = new Set((project.people ?? []).map((p) => p.id)); return [...new Set(list ?? [])].filter((id) => known.has(id)); };

/** The day it is where the researcher is, "YYYY-MM-DD". */
export function today(now = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function year(v, what) {
  if (v == null || words(v) === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw new Error(`The ${what} year must be a year, like 1850.`);
  return n;
}
function day(v) {
  const s = words(v);
  if (!s) return null;
  if (!/^\d{4}-\d\d-\d\d$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error("The day you looked must be a date, like 2026-12-26.");
  return s;
}

function questionFrom(project, was, now) {
  const text = words(was.text), answered = was.status === "answered", answer = words(was.answer);   // kept when opened again, to start from
  if (!text) throw new Error("Write the question.");
  if (answered && !answer) throw new Error("Write the answer, or leave the question open.");
  return { ...was, text, personIds: ids(project, was.personIds), status: answered ? "answered" : "open", answer, answeredAt: answered ? was.answeredAt ?? today(now) : null };
}

function searchFrom(project, was, now) {
  const where = words(was.where);
  if (!where) throw new Error("Say where you looked, or mean to look.");
  if (!RESULTS.includes(was.result)) throw new Error("Choose what came of it.");
  const yearFrom = year(was.yearFrom, "first"), yearTo = year(was.yearTo, "last");
  if (yearFrom != null && yearTo != null && yearFrom > yearTo) throw new Error("The first year is after the last one.");
  return { ...was, where, lookedFor: words(was.lookedFor), note: words(was.note), yearFrom, yearTo, personIds: ids(project, was.personIds),
    questionId: researchOf(project).questions.some((q) => q.id === was.questionId) ? was.questionId : null,
    sourceId: (project.sources ?? []).some((s) => s.id === was.sourceId) ? was.sourceId : null,
    lookedAt: was.result === "todo" ? null : day(was.lookedAt) ?? today(now), origin: was.origin ?? null };
}

const saver = (key, from) => (project, fields, now = new Date()) => {
  const list = researchOf(project)[key], was = list.find((x) => x.id === fields.id);
  const item = from(project, { createdAt: now.toISOString(), ...was, ...fields, id: fields.id ?? crypto.randomUUID() }, now);
  return put(project, key, was ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);
};
/** Add a question or a search, or change the one with `fields.id` (what is not given stays). Throws, in words. */
export const saveQuestion = saver("questions", questionFrom);
export const saveSearch = saver("searches", searchFrom);

/** The question goes; its searches stay, on their own. */
export function removeQuestion(project, id) {
  const { questions, searches } = researchOf(project);
  return { ...project, research: { ...project.research, questions: questions.filter((q) => q.id !== id), searches: searches.map((s) => (s.questionId === id ? { ...s, questionId: null } : s)) } };
}
export const removeSearch = (project, id) => put(project, "searches", researchOf(project).searches.filter((s) => s.id !== id));

/** Undo for one entry: as it was in `before` (project.research then), or gone if it was not there; the others stay. */
export function restoreEntry(project, key, id, before) {
  const old = { ...NONE, ...(before ?? {}) }, was = old[key].find((x) => x.id === id), list = researchOf(project)[key];
  if (!was) return key === "questions" ? removeQuestion(project, id) : removeSearch(project, id);
  const at = old[key].indexOf(was);
  let next = put(project, key, list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? was : x)) : [...list.slice(0, at), was, ...list.slice(at)]);
  if (key === "questions") {   // its searches go back under it
    const mine = new Set(old.searches.filter((s) => s.questionId === id).map((s) => s.id));
    next = put(next, "searches", researchOf(next).searches.map((s) => (mine.has(s.id) && s.questionId == null ? { ...s, questionId: id } : s)));
  }
  return next;
}

/* ---------- tasks for a research agent ---------- */

export const AGENT_ORIGIN = "research-agent";
export const tasksOf = (project) => project?.research?.tasks ?? [];
/** A task that left the app, or the same one with other goals. */
export const saveTask = (project, task) => put(project, "tasks", [...tasksOf(project).filter((t) => t.id !== task.id), { readAt: null, ...task }]);

/** A person deleted: they leave their entries; an entry about nobody else goes, and a question's searches stay. */
export function researchWithout(project, personId) {
  if (!project.research) return project;
  const { questions, searches } = researchOf(project);
  const left = (list) => list.map((x) => (x.personIds.includes(personId) ? { ...x, personIds: x.personIds.filter((id) => id !== personId), gone: x.personIds.length === 1 } : x)).filter((x) => !x.gone).map(({ gone, ...x }) => x);
  const kept = left(questions), has = new Set(kept.map((q) => q.id));
  return { ...project, research: { ...project.research, questions: kept, searches: left(searches).map((s) => (s.questionId && !has.has(s.questionId) ? { ...s, questionId: null } : s)),
    ...(project.research.tasks ? { tasks: project.research.tasks.filter((t) => t.personId !== personId) } : {}) } };
}

/** What a person's page shows: their questions, each with all its searches, and their other searches. */
export function researchOfPerson(project, personId) {
  const { questions, searches } = researchOf(project), mine = (x) => x.personIds.includes(personId);
  const own = questions.filter(mine), under = new Set(own.map((q) => q.id));
  return { questions: own, searches: searches.filter((s) => under.has(s.questionId) || mine(s)) };
}

const newestFirst = (a, b) => (b.lookedAt ?? "").localeCompare(a.lookedAt ?? "") || (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
export const isDone = (s) => s.result !== "todo";
/** Still to look first, then what was done, the newest first. */
export const inOrder = (searches) => [...searches.filter((s) => !isDone(s)), ...searches.filter(isDone).sort(newestFirst)];

/** The places still to look: [{ where, searches }], one visit for everybody; by name. */
export function toLookByPlace(searches) {
  const groups = new Map();
  for (const s of searches) if (!isDone(s)) {
    const key = s.where.toLocaleLowerCase();
    if (!groups.has(key)) groups.set(key, { where: s.where, searches: [] });
    groups.get(key).searches.push(s);
  }
  return [...groups.values()].sort((a, b) => a.where.localeCompare(b.where)).map((g) => ({ ...g, searches: g.searches.sort((a, b) => (a.yearFrom ?? 9999) - (b.yearFrom ?? 9999)) }));
}

export function yearsOf({ yearFrom: a, yearTo: b }, dash = "–") {
  if (a != null && b != null) return a === b ? String(a) : `${a}${dash}${b}`;
  return a != null ? `from ${a}` : b != null ? `up to ${b}` : "";
}

/**
 * Entries already in the log for the same place, somebody of the same people, and years that overlap (PR #66 review,
 * b), the newest first; places still to look last. Years not given reach as far as there are any. Only pointed out.
 */
export function earlierLike(project, { id = null, where, sourceId = null, personIds = [], yearFrom, yearTo }) {
  const key = (s) => plain(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim(), place = key(where), who = new Set(personIds);
  if (!place || !who.size) return [];
  const span = (a, b) => [a, b].map((v, i) => { const s = words(v); return s && Number.isInteger(Number(s)) ? Number(s) : i ? Infinity : -Infinity; });
  const [from, to] = span(yearFrom, yearTo);
  const like = researchOf(project).searches.filter((s) => {
    const [a, b] = span(s.yearFrom, s.yearTo);
    return s.id !== id && (key(s.where) === place || (sourceId && s.sourceId === sourceId)) && s.personIds.some((p) => who.has(p)) && a <= to && from <= b;
  });
  return inOrder(like).sort((a, b) => isDone(b) - isDone(a));
}

/** The people a conclusion is about: of a fact, a couple's fact, a parent and child, a couple. */
export function peopleOfSubject(project, subject) {
  const couple = (id) => { const f = (project?.families ?? []).find((x) => x.id === id); return f ? [f.partner1Id, f.partner2Id].filter(Boolean) : []; };
  const id = String(subject?.id ?? "");
  if (subject?.kind === "family") return couple(id);
  if (subject?.kind === "parent") return id.split(">");
  const own = coupleRef(id);
  return own ? couple(own.familyId) : [id.split("#")[0]];
}

/** The finished searches a conclusion on `subject` could rest on, the newest first. */
export function searchesFor(project, subject) {
  const who = new Set(peopleOfSubject(project, subject));
  return researchOf(project).searches.filter((s) => isDone(s) && s.personIds.some((id) => who.has(id))).sort(newestFirst);
}

/** "3 searches, 2 of them found nothing" */
export function countWords(searches) {
  const n = searches.length, none = searches.filter((s) => s.result === "nothing").length;
  if (n === 1) return none ? "1 search, which found nothing" : "1 search";
  return `${n} searches${!none ? "" : none === n ? ", all of which found nothing" : `, ${none} of them found nothing`}`;
}

/** The conclusions as they stand that rest on a search. */
export function conclusionsOn(project, searchId) {
  const all = project?.proofNotes ?? [], replaced = new Set(all.map((n) => n.supersedesId).filter(Boolean));
  return all.filter((n) => !n.removedAt && !replaced.has(n.id) && n.searchIds?.includes(searchId));
}

/**
 * The log for a GEDCOM export: Map personId → [note], questions first, finished searches only. An entry with somebody
 * in `livingIds` is left out for everybody (its words may name them); `left`: how many.
 */
export function researchNotes(project, livingIds = []) {
  const { questions, searches } = researchOf(project), living = new Set(livingIds), notes = new Map(), end = (s) => (/[.!?…]$/.test(s) ? s : `${s}.`);
  let written = 0, left = 0;
  const write = (x, text) => {
    if (!x.personIds.length) return;
    if (x.personIds.some((id) => living.has(id))) { left++; return; }
    written++;
    for (const id of x.personIds) notes.set(id, [...(notes.get(id) ?? []), text]);
  };
  for (const q of questions) write(q, `Research question: ${end(q.text)} ${q.status === "answered" ? `Answered ${q.answeredAt}: ${q.answer}` : "Open."}`);
  for (const s of searches.filter(isDone).sort((a, b) => newestFirst(b, a))) {
    write(s, [`Research log ${s.lookedAt}: ${end([s.where, yearsOf(s, " to ")].filter(Boolean).join(", "))}`, s.lookedFor && `Looked for: ${end(s.lookedFor)}`, `${RESULT_WORDS[s.result]}.`, s.note].filter(Boolean).join(" "));
  }
  return { notes, written, left };
}
