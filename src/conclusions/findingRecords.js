// What a research agent found, saved (ADR-0010, 2026-12-30). A finding fits the evidence model as an Archives index
// entry does (indexRecords.js):
//   source      by its address, or by its title, archive and reference; else a new one
//   copy        the finding as the agent wrote it, a small text file; opened later it reads as a page of text
//   page        one page, its whole-page region and its text: the quote, why, what speaks against it
//   record      the agent's record, every value PROPOSED (agent `import`) until the researcher confirms it (I2, I6)
//   link        to the person, a CANDIDATE, accepted in Matches, never here
// Background becomes context events of the project, searches go into the research log. A finding, a background event or
// a search saved before is not saved again. The agent's words are not proof, and nothing here says they are.

import { writeRecords, toEvidence, sha256Hex, SCHEMA_VERSION } from "../evidence/index.js";
import { savedRecordOf } from "./indexRecords.js";
import { addLink, currentLinkFor } from "./personaLinks.js";
import { AGENT_ORIGIN, researchOf, saveSearch, tasksOf } from "./researchLog.js";

export const FINDING_MIME = "text/vnd.meridian.finding";
export const AGENT_LINK_METHOD = "research-agent";   // = AGENT_METHOD in matching.js (Matches lists these candidates)
export const isFindingCopy = (copy) => copy?.mimeType === FINDING_MIME;

const bytesOf = (s) => new TextEncoder().encode(s);
const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const day = (iso) => String(iso).slice(0, 10);

/** The same words of the same page, read as the same kind of record about the same people, are one finding. */
async function fileNameOf(f) {
  const key = JSON.stringify([f.source.url, flat(f.quote).toLowerCase(), f.record.kind, f.record.personas.map((p) => flat(p.nameAsWritten).toLowerCase()).sort()]);
  return `finding-${(await sha256Hex(bytesOf(key))).slice(0, 16)}.txt`;
}

/** The finding as a page of text. */
export function findingText(f) {
  const s = f.source, part = (word, v) => (flat(v) ? ["", `${word}:`, String(v).trim()] : []);
  return ["Written by a research agent, not checked.", ...part("Quoted", f.quote), ...part("Translation", f.translation), ...part("Why it may be the person", f.why), ...part("What speaks against it", f.against),
    ...part("Source", [s.title, s.archive, s.reference, s.page && `page ${s.page}`, s.date].filter(Boolean).join(", ")), s.url].join("\n");
}

async function sourceFor(library, s) {
  const all = (await library.sources.list()).filter((x) => !x.joinedIntoId), held = flat(s.archive) || flat(s.reference);
  const cite = [s.title, s.archive, s.reference].map(flat).filter(Boolean).join(", ");
  const found = all.find((x) => x.url && x.url === s.url) ?? (held ? all.find((x) => flat(x.title) === flat(s.title) && flat(x.citation) === cite) : null);
  if (found) return found;
  const repository = flat(s.archive) ? (await library.repositories.findByName(flat(s.archive))) ?? await library.repositories.create({ name: flat(s.archive), kind: "online" }) : null;
  return library.sources.create({ kind: s.kind ?? "web", title: flat(s.title), url: s.url, repositoryId: repository?.id ?? null, dateText: flat(s.date), callNumber: { file: flat(s.reference) }, citation: cite });
}

/** Which of these findings are saved already: Map finding → savedRecordOf(…) (read-only). */
export async function savedFindings(library, findings) {
  const copies = new Map((await library.copies.listCurrent()).filter(isFindingCopy).map((c) => [c.fileName, c])), out = new Map();
  for (const f of findings) { const c = copies.get(await fileNameOf(f)); if (c) out.set(f, await savedRecordOf(library, c)); }
  return out;
}

/**
 * USER ACTION: save findings as records whose values are proposed.
 * @returns {Promise<{ finding, already, copyId, pageId, regionId, recordId, personaId }[]>}  personaId: the person of the task, or null
 */
export async function saveFindings({ library, storage, findings, taskId = "", at = new Date().toISOString() }) {
  const out = [], before = await savedFindings(library, findings), now = new Map();
  for (const finding of findings) {
    const fileName = await fileNameOf(finding), was = before.get(finding) ?? now.get(fileName);
    if (was) { out.push({ finding, already: true, copyId: was.copy.id, pageId: was.pageId, regionId: was.regionId, recordId: was.record?.id ?? null, personaId: await personaIn(library, was.record?.id, finding) }); continue; }
    const source = await sourceFor(library, finding.source), text = findingText(finding), blobKey = `finding_${fileName}`;
    await storage.saveBlob(blobKey, new Blob([text], { type: FINDING_MIME }));
    const { copy } = await library.copies.registerFile(bytesOf(text), { sourceId: source.id, fileName, label: "", mimeType: FINDING_MIME, pageCount: 1, storage: { mode: "blob", blobKey }, accessUrl: finding.source.url, accessedAt: at });
    const { page, wholePageRegion } = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, label: flat(finding.source.page), width: 595, height: 842 });
    const run = await library.runs.startRun({ processor: "import", processorVersion: "research-agent-1", parameters: { taskId, url: finding.source.url } });
    try {
      await library.textLayers.add({ regionId: wholePageRegion.id, runId: run.id, originalText: text });
      const { at: _at, ...plainFinding } = finding, records = toEvidence({ schemaVersion: SCHEMA_VERSION, records: [plainFinding.record] });   // eslint-disable-line no-unused-vars
      const { written } = await writeRecords({ library, runId: run.id, regionId: wholePageRegion.id, records, addAssertion: (input) => library.assertions.propose(input) });
      await library.runs.finishRun(run.id, "succeeded");
      const i = finding.record.personas.findIndex((p) => p.key === finding.subject), w = written[0];
      out.push({ finding, already: false, copyId: copy.id, pageId: page.id, regionId: wholePageRegion.id, recordId: w.record.id, personaId: w.personas[i]?.id ?? null });
      now.set(fileName, { copy, pageId: page.id, regionId: wholePageRegion.id, record: w.record });
    } catch (e) {
      await library.runs.finishRun(run.id, "failed").catch(() => {});
      throw e;
    }
  }
  return out;
}

async function personaIn(library, recordId, finding) {
  const wanted = finding.record.personas.find((p) => p.key === finding.subject);
  if (!recordId || !wanted) return null;
  return (await library.records.personasOf(recordId)).find((p) => p.nameAsWritten === wanted.nameAsWritten.trim() && p.role === wanted.role)?.id ?? null;
}

/** The background event of the project that says the same already, or null. */
export const savedBackground = (project, b) => (project.contextEvents ?? []).find((e) => e.sourceUrl === b.source.url && e.label === flat(b.title) && e.year === b.yearFrom) ?? null;
/** The agent's search in the log already, or null. */
export const savedAgentSearch = (project, personId, s) => researchOf(project).searches.find((x) => x.origin === AGENT_ORIGIN && x.personIds.includes(personId) && x.where === s.where.trim() && x.lookedFor === s.lookedFor.trim() && (x.yearFrom ?? null) === (s.yearFrom ?? null) && (x.yearTo ?? null) === (s.yearTo ?? null)) ?? null;

/**
 * USER ACTION, pure: what an answer changes in the project: the candidate links of saved findings, background as
 * context events, searches in the log under their question (never answered here, I6), and the task as read.
 * `ids`: ids for what is new, so that applying it again to a newer project gives the same.
 * @returns {{ project, linked, events: ids, searches: ids }}
 */
export function applyAnswer(project, { task, saved = [], background = [], searches = [], at = new Date().toISOString(), ids = [] }) {
  const personId = task.personId, left = [...ids], newId = () => left.shift() ?? crypto.randomUUID();
  if (!(project.people ?? []).some((p) => p.id === personId)) throw new Error("The person of this task is no longer in the project.");
  let next = project, linked = 0;
  for (const s of saved) {
    if (!s.personaId || currentLinkFor(next, personId, s.personaId)) continue;
    next = addLink(next, { personId, personaId: s.personaId, method: AGENT_LINK_METHOD, rationale: `Found by a research agent: ${flat(s.finding.why)}${flat(s.finding.against) ? ` Against it: ${flat(s.finding.against)}` : ""}` }).project;
    linked += 1;
  }
  const events = [], added = [];
  for (const b of background) {
    const id = newId();
    if (savedBackground(next, b)) continue;
    const note = [b.place && flat(b.place), b.text?.trim(), b.quote?.trim() && `“${b.quote.trim()}”`, `Source: ${flat(b.source.title)}, ${b.source.url} (found by a research agent, not checked)`].filter(Boolean).join("\n");
    next = { ...next, contextEvents: [...(next.contextEvents ?? []), { id, lane: b.scope ?? "local", chip: b.scope === "global" ? "world" : null, label: flat(b.title), note, year: b.yearFrom, end: b.yearTo != null && b.yearTo > b.yearFrom ? b.yearTo : null, sourceUrl: b.source.url }] };
    events.push(id);
  }
  const questionOf = new Map((task.goals ?? []).map((g) => [g.key, g.questionId]));
  for (const s of searches) {
    const id = newId();
    if (savedAgentSearch(next, personId, s)) continue;
    next = saveSearch(next, { id, where: s.where, lookedFor: s.lookedFor, yearFrom: s.yearFrom ?? null, yearTo: s.yearTo ?? null, result: s.result, note: [s.note?.trim(), s.url].filter(Boolean).join("\n"),
      personIds: [personId], questionId: (s.goals ?? []).map((g) => questionOf.get(g)).find(Boolean) ?? null, sourceId: null, lookedAt: day(at), origin: AGENT_ORIGIN }, new Date(at));
    added.push(id);
  }
  next = { ...next, research: { ...researchOf(next), tasks: tasksOf(next).map((t) => (t.id === task.id ? { ...t, readAt: at } : t)) } };
  return { project: next, linked, events, searches: added };
}

/** Undo for the background and the searches of an answer; saved records are withdrawn in To review. */
export function undoAnswer(project, { events, searches }) {
  const log = researchOf(project);
  return { ...project, contextEvents: (project.contextEvents ?? []).filter((e) => !events.includes(e.id)), research: { ...log, searches: log.searches.filter((s) => !searches.includes(s.id)) } };
}
