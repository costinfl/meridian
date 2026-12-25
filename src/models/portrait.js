// A person's portrait (feature review, round 2, 2026-12-22): a round frame over a picture of the project's Sources.
// person.portrait = { sourceId, x, y, r }: the centre as parts of the width and height, the radius as a part of the
// shorter side. The picture itself is never changed. Pure.
import { citedBy } from "./sources.js";
import { createSource, displayName } from "./project.js";
import { livingStatuses } from "./living.js";

export const LEAST_R = 0.04;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, or) => (Number.isFinite(v) ? v : or);

/** The frame, kept inside a picture of w × h. */
export function frameIn({ x, y, r } = {}, w, h) {
  const least = Math.min(w, h), rr = clamp(num(r, 0.5), LEAST_R, 0.5), rx = (rr * least) / w, ry = (rr * least) / h;
  return { x: clamp(num(x, 0.5), rx, 1 - rx), y: clamp(num(y, 0.5), ry, 1 - ry), r: rr };
}

/** The square of the picture around the frame, in pixels. */
export function squareOf(frame, w, h) {
  const f = frameIn(frame, w, h), side = 2 * f.r * Math.min(w, h);
  return { left: f.x * w - side / 2, top: f.y * h - side / 2, side };
}

/** Can this source be a portrait: a picture whose file is kept. */
export const isPicture = (s) => s?.type === "image" && !!s.blobKey && !s.fileMissing;

/** The picture and frame of somebody's portrait; null: initials. */
export function portraitOf(sources, person) {
  const p = person?.portrait, source = p?.sourceId ? (sources ?? []).find((s) => s.id === p.sourceId) : null;
  return isPicture(source) ? { source, frame: { x: p.x, y: p.y, r: p.r } } : null;
}

const withPerson = (project, id, fn) => ({ ...project, people: (project.people ?? []).map((p) => (p.id === id ? fn(p) : p)) });

/** USER ACTION. */
export function setPortrait(project, personId, { sourceId, x, y, r }) {
  if (!isPicture((project.sources ?? []).find((s) => s.id === sourceId))) throw new Error("This source has no picture.");
  return withPerson(project, personId, (p) => ({ ...p, portrait: { sourceId, x, y, r } }));
}

/** USER ACTION: initials again; the picture stays in Sources. */
export const removePortrait = (project, personId) => withPerson(project, personId, ({ portrait, ...p }) => p);   // eslint-disable-line no-unused-vars

/**
 * USER ACTION: a stored picture that came with a file as somebody's portrait, whole (its largest round), as a source of
 * the project; one with the same file already in Sources is used. `sourceId`: the id of the new source.
 */
export function usePicture(project, personId, { sourceId, title, blobKey, fileName, mimeType }) {
  const there = (project.sources ?? []).find((s) => isPicture(s) && s.blobKey === blobKey);
  const source = there ?? createSource({ id: sourceId, title, type: "image", blobKey, fileName, mimeType, linkedPersonIds: [personId] });
  return setPortrait(there ? project : { ...project, sources: [...(project.sources ?? []), source] }, personId, { sourceId: source.id, x: 0.5, y: 0.5, r: 0.5 });
}

/** USER ACTION: undo it; the source made for it goes too, unless something else uses it by now. */
export function undoPicture(project, personId, sourceId) {
  const next = removePortrait(project, personId);
  return citedBy(next, sourceId) || portraitsFrom(next, sourceId).length ? next : { ...next, sources: next.sources.filter((s) => s.id !== sourceId) };
}

/** Whose portrait this source is. */
export const portraitsFrom = (project, sourceId) => (project?.people ?? []).filter((p) => p.portrait?.sourceId === sourceId);

/** The living people with a portrait that shows. */
export function livingPortraits(project, opts) {
  const status = livingStatuses(project?.people ?? [], opts);
  return (project?.people ?? []).filter((p) => status.get(p.id)?.living && portraitOf(project.sources, p));
}

/**
 * The project to share without the portraits of living people. Their picture's file goes too, unless it has another
 * use: a fact cites it, it is pinned or used on the timeline, evidence that travels holds it (`evidenceKeys`: blob
 * keys, `evidenceSources`: library sources), or it is the portrait of somebody not living.
 * @returns {{ project, people: object[], removed: object[], kept: { source, why }[] }}  removed, kept: sources
 */
export function withoutLivingPortraits(project, { evidenceKeys = [], evidenceSources = [], ...opts } = {}) {
  const people = livingPortraits(project, opts), ids = new Set(people.map((p) => p.id));
  const next = { ...project, people: project.people.map((p) => { if (!ids.has(p.id)) return p; const { portrait, ...rest } = p; return rest; }) };   // eslint-disable-line no-unused-vars
  const removed = [], kept = [];
  for (const id of new Set(people.map((p) => p.portrait.sourceId))) {
    const source = project.sources.find((s) => s.id === id), other = portraitsFrom(next, id)[0];
    const pinned = (next.people ?? []).some((p) => (p.media ?? []).some((m) => m.sourceId === id)) || [...(next.eras ?? []), ...(next.annotations ?? [])].some((x) => x.sourceId === id);
    const why = citedBy(project, id) ? "a fact cites it" : other ? `it is also the portrait of ${displayName(other)}` : pinned ? "it is used on the timeline"
      : evidenceKeys.includes(source.blobKey) || (source.librarySourceId && evidenceSources.includes(source.librarySourceId)) ? "evidence in the bundle rests on it" : null;
    const twin = project.sources.some((s) => s.id !== id && s.blobKey === source.blobKey && !people.some((p) => p.portrait.sourceId === s.id));
    if (why || twin) kept.push({ source, why: why ?? "another source has the same file" }); else removed.push(source);
  }
  const gone = new Set(removed.map((s) => s.id));
  next.sources = project.sources.map((s) => (gone.has(s.id) ? { ...s, blobKey: null, fileMissing: true } : s));
  return { project: next, people, removed, kept };
}
