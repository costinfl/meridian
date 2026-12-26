/* The list to take to an archive (research log, 2026-12-26): the open questions and the places still to look, as one
   HTML page of its own: no scripts, nothing loaded from elsewhere, so it opens on a phone without internet. Pure. */
import { researchOf, toLookByPlace, yearsOf } from "./researchLog.js";

/** Typed words as text in HTML. */
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** `personId`: only theirs. `nameOf(id)`: a person's name. Returns { html, questions, places }. */
export function researchSheet(project, { day, nameOf, personId = null }) {
  const about = (x) => !personId || x.personIds.includes(personId), { questions, searches } = researchOf(project);
  const open = questions.filter((q) => q.status === "open" && about(q)), asked = new Set(open.map((q) => q.id));
  const byPlace = toLookByPlace(searches.filter((s) => about(s) || asked.has(s.questionId))), questionOf = new Map(questions.map((q) => [q.id, q.text]));
  const names = (x) => esc(x.personIds.map(nameOf).join(", "));
  const title = `Research list${personId ? `: ${nameOf(personId)}` : `: ${project.name ?? ""}`}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>
body { font: 15px/1.5 Georgia, serif; color: #1e2b26; max-width: 46em; margin: 0 auto; padding: 1.2em; }
h1 { font-size: 1.5em; margin: 0; } h2 { font-size: 1.2em; border-bottom: 1px solid #1e2b26; margin: 1.6em 0 .5em; } h3 { font-size: 1.05em; margin: 1.1em 0 .2em; }
p { margin: .2em 0; } .who { color: #55615b; font-size: .92em; } .row { break-inside: avoid; margin: .6em 0 1em; padding-left: 1.7em; position: relative; }
.row::before { content: ""; position: absolute; left: 0; top: .28em; width: .85em; height: .85em; border: 1px solid #1e2b26; }
.write { border-bottom: 1px dotted #8a948f; height: 1.7em; } .words { white-space: pre-wrap; overflow-wrap: anywhere; } h3 { break-after: avoid; }
</style></head><body>
<h1>${esc(title)}</h1><p class="who">${esc(day)}</p>
<h2>Still to look</h2>
${byPlace.map((g) => `<section><h3>${esc(g.where)}</h3>
${g.searches.map((s) => `<div class="row"><p class="words"><strong>${esc([s.lookedFor, yearsOf(s)].filter(Boolean).join(", ") || "Look here")}</strong></p>${s.personIds.length ? `<p class="who">${names(s)}</p>` : ""}${questionOf.has(s.questionId) ? `<p class="who words">For: ${esc(questionOf.get(s.questionId))}</p>` : ""}${s.note ? `<p class="words">${esc(s.note)}</p>` : ""}<div class="write"></div><div class="write"></div></div>`).join("\n")}</section>`).join("\n") || "<p>Nothing is waiting.</p>"}
<h2>Open questions</h2>
${open.map((q) => `<div class="row"><p class="words"><strong>${esc(q.text)}</strong></p>${q.personIds.length ? `<p class="who">${names(q)}</p>` : ""}<div class="write"></div></div>`).join("\n") || "<p>No question is open.</p>"}
</body></html>
`;
  return { html, questions: open.length, places: byPlace.length };
}
