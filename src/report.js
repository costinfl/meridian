/*
 * What a printable report says (feature review, item 9; plan of 2026-12-26): one person, or a family line, as plain
 * data for reportHtml.js. Facts, notes and conclusions are the researcher's own words; nothing is concluded or worded
 * here (I6), and nothing in the project changes. The evidence is that of the GEDCOM export (gedcomEvidence: confirmed
 * values and accepted records), a fact counts as verified by the same rule, and living people are withheld by the same
 * module (gedcomLiving.js) before anything else is read. Pure.
 */
import { livingRecords, withholdLiving } from "./gedcomLiving.js";
import { livingPeople } from "./models/living.js";
import { citationsOf, displayName } from "./models/project.js";
import { factsInOrder } from "./models/personFacts.js";
import { formatFactDate } from "./models/factDate.js";
import { COUPLE_FACTS, coupleFactId, coupleFactOf } from "./models/families.js";
import { referenceOf } from "./models/sources.js";
import { portraitOf } from "./models/portrait.js";
import { kinshipLabel, parentLinks } from "./graph/kinship.js";
import { factRefOf } from "./conclusions/attachedEvidence.js";
import { conclusionOf } from "./conclusions/proofNotes.js";
import { claimText, parentRef } from "./conclusions/conflicts.js";
import { isWeakFact } from "./conclusions/weakCitations.js";
import { inOrder, isDone, researchOf } from "./conclusions/researchLog.js";

export const REPORT_LIMIT = 300;
export const SCOPES = ["person", "ancestors", "descendants"];
const words = (v) => String(v ?? "").trim();

/** Who is in it, the nearest generations first, each once: [{ id, generation }]; `left`: how many did not fit. */
export function reportPeople(people, rootId, { scope = "person", generations = 4, limit = REPORT_LIMIT } = {}) {
  const byId = new Map(people.map((p) => [p.id, p]));
  if (!byId.has(rootId)) return { list: [], left: 0 };
  const children = new Map();
  if (scope === "descendants") for (const p of people) for (const { id } of parentLinks(p)) children.set(id, [...(children.get(id) ?? []), p]);
  for (const l of children.values()) l.sort((a, b) => (a.birth?.year ?? 9999) - (b.birth?.year ?? 9999));   // the order entered, when a year is not known
  const next = (id) => (scope === "ancestors" ? parentLinks(byId.get(id)).map((x) => x.id) : scope === "descendants" ? (children.get(id) ?? []).map((c) => c.id) : []);
  const seen = new Set([rootId]), all = [{ id: rootId, generation: 0 }];
  for (let i = 0; i < all.length; i++) {   // `seen` ends a loop in the data
    if (all[i].generation >= generations) continue;
    for (const id of next(all[i].id)) if (byId.has(id) && !seen.has(id)) { seen.add(id); all.push({ id, generation: all[i].generation + 1 }); }
  }
  // a withheld person leads on to others but has nothing of their own to print
  const list = all.filter((x) => !byId.get(x.id).withheld);
  return { list: list.slice(0, limit), left: Math.max(0, list.length - limit) };
}

const agrees = (fact, r) => fact?.year && r.years && fact.year >= r.years[0] - 1 && fact.year <= r.years[1] + 1;

/**
 * @param project  the project; `evidence`: gedcomEvidence(…) or null
 * @param options  { rootId, scope, generations, living: "living"|"omit"|"full", unverified, research, title, by, day,
 *   conflicts: openConflicts(…), disputed: say them under their facts and parents (PR #68 review, a);
 *   named: living people named all the same (a research task asks for each, 2026-12-30) }
 * @returns {{ title, by, day, people, notes, images, left, withheld, conflicts, unmarked, rootWithheld }}
 *   people: [{ no, id, name, relation, life, portrait, parents, unions, facts, records, questions, searches, chart }]
 *   notes: [{ n, title, details, text }], in reading order; images: [{ image, notes: [n] }]; withheld: how many living;
 *   conflicts: how many facts and parents are not settled; a fact's and a parent's `disputes`: [{ kind, says, source, refs }];
 *   unmarked: { unverified, disputed }: years of such facts stand beside names, where there is no room to say so
 */
export function buildReport(project, evidence, { rootId, scope = "person", generations = 4, living = "living", unverified = true, research = false, title = "", by = "", day = "", conflicts = [], disputed = true, named = [] }) {
  const alive = livingPeople(project.people).map((p) => p.id).filter((id) => !named.includes(id)), hidden = new Set(living === "full" ? [] : alive);
  const kept = withholdLiving({ people: project.people, families: project.families ?? [], evidence }, alive, living);
  const view = { ...project, people: kept.people, families: kept.families }, proof = kept.evidence;
  const empty = { title, by, day, people: [], notes: [], images: [], left: 0, withheld: 0, conflicts: 0, unmarked: {}, rootWithheld: hidden.has(rootId) };
  if (empty.rootWithheld) return empty;
  const byId = Object.fromEntries(view.people.map((p) => [p.id, p])), { list, left } = reportPeople(view.people, rootId, { scope, generations });
  if (!list.length) return empty;
  const numberOf = new Map(list.map((x, i) => [x.id, i + 1]));

  const cited = proof?.factCitations ?? {};
  const proven = (f, ref) => !!f?.verified || !!cited[ref]?.some((c) => !c.contradicts);
  const state = (f, ref) => (proven(f, ref) ? "" : f?.weakChecked && isWeakFact(f) ? "weak source, checked: no better one was found" : "not verified");
  const shown = (f, ref) => unverified || state(f, ref) !== "not verified";

  // what is not settled, by fact and by parent; a record about a living person too says only that it disagrees
  const openFacts = new Map(), openParents = new Map(), secret = proof && hidden.size ? livingRecords(evidence, hidden, project.families ?? []).records : new Set();
  for (const x of proof ? conflicts : []) {
    for (const f of x.facts) openFacts.set(f.ref, f.rows.filter((r) => r.state === "open").map((r) => ({ ...r, says: (r.conflict ? r.claims.filter((c) => c.conflict) : r.claims).map(claimText).join(", ") })));
    for (const t of x.parents) openParents.set(t.ref.id, [...(openParents.get(t.ref.id) ?? []), { ...t, says: t.otherName ? `names ${t.otherName} as the ${t.slot}` : "" }]);
  }
  const counted = new Set();   // a couple's marriage: once
  const disputesOf = (key, rows, citations) => {
    if (!rows?.length) return [];
    counted.add(key);
    return !disputed ? [] : rows.map((r) => {
      const c = citations.find((x) => x.recordId === r.recordId), shut = secret.has(r.recordId);
      return { kind: r.kind, says: shut ? "" : r.says, source: c || shut ? "" : [r.source, r.page && `page ${r.page}`].filter(Boolean).join(", "), refs: c ? refsOf([{ source: librarySources.get(c.sourceId), c }]) : [] };
    });
  };

  // the source notes: one number for one citation, in the order they are met
  const notes = [], numbers = new Map(), images = new Map();
  const projectSources = new Map((project.sources ?? []).map((s) => [s.id, { ...s, reference: referenceOf(s.callNumber) }])), librarySources = new Map((proof?.sources ?? []).map((s) => [s.id, s]));
  // a source of the project and the work it is linked to read the same, so the work is named one way (one list of sources, 2026-12-26)
  for (const [id, s] of projectSources) {
    const work = s.librarySourceId ? librarySources.get(s.librarySourceId) : null;
    if (!work || work.own) continue;
    const both = { ...s, own: true, ...Object.fromEntries(["title", "repository", "reference", "citation"].map((k) => [k, s[k] || work[k] || ""])) };
    projectSources.set(id, both); librarySources.set(s.librarySourceId, both);
  }
  const imageOf = new Map((proof?.images ?? []).map((i) => [i.key, i]));
  const note = (source, c) => {
    const details = [source.date, source.repository, source.reference, c.page, source.citation, source.url].map(words).filter(Boolean), said = words(c.text);
    const key = JSON.stringify([words(source.title), details, said]);
    if (!numbers.has(key)) { numbers.set(key, notes.length + 1); notes.push({ n: notes.length + 1, title: words(source.title) || "Untitled source", details, text: said }); }
    const n = numbers.get(key);
    if (c.imageKey && imageOf.has(c.imageKey)) { if (!images.has(c.imageKey)) images.set(c.imageKey, { image: imageOf.get(c.imageKey), notes: [] }); const l = images.get(c.imageKey).notes; if (!l.includes(n)) l.push(n); }
    return n;
  };
  const refsOf = (list) => {
    const out = [];
    for (const { source, c } of list) { if (!source) continue; const n = note(source, c), was = out.find((x) => x.n === n); if (was) was.contradicts &&= !!c.contradicts; else out.push({ n, contradicts: !!c.contradicts }); }
    return out;
  };

  // conclusions, with the searches they rest on; one about a living person is not among them (its searches name them)
  const free = (x) => !x.personIds.some((id) => hidden.has(id));
  const log = researchOf(project), searchOf = new Map(log.searches.filter(free).map((s) => [s.id, s]));
  const concluded = (subject) => {
    const { current } = conclusionOf(project, subject);
    return current ? { text: current.text, searches: (current.searchIds ?? []).map((id) => searchOf.get(id)).filter(Boolean) } : null;
  };

  const unmarked = { unverified: false, disputed: false };
  const lifeOf = (p) => {
    if (!p || p.withheld) return "";
    const [b, d] = ["birth", "death"].map((k) => {
      if (!p[k]?.year || !shown(p[k], `${p.id}#${k}`)) return null;
      if (state(p[k], `${p.id}#${k}`)) unmarked.unverified = true;
      if (disputed && openFacts.has(`${p.id}#${k}`)) unmarked.disputed = true;
      return p[k].year;
    });
    return b && d ? `${b}–${d}` : b ? `b. ${b}` : d ? `d. ${d}` : "";
  };
  const person = (id) => { const p = byId[id]; return { id, name: displayName(p) || "Unnamed", life: lifeOf(p), no: numberOf.get(id) ?? null }; };
  const parentsOf = (p) => parentLinks(p).filter((x) => byId[x.id]);

  const people = list.map(({ id }) => {
    const p = byId[id], usedRecords = new Set(), linked = proof?.linkedRecords?.[id] ?? [];
    // the family is read before the facts, so its notes come first
    const parents = parentsOf(p).map(({ id: x, role, adoptive }) => ({ ...person(x), role: adoptive ? `adoptive ${role}` : role, conclusion: byId[x].withheld ? null : concluded(parentRef(id, x)), disputes: disputesOf(parentRef(id, x).id, openParents.get(parentRef(id, x).id), linked.map((r) => r.citation)) }));
    const factRow = (f) => {
      const ref = factRefOf(id, f.kind, f.item.id), own = cited[ref] ?? [];
      own.forEach((c) => c.recordId && usedRecords.add(c.recordId));
      // a source of the project that says no more than a record of the same library source, cited on the same fact, is that record's
      const typed = citationsOf(f.item).map((c) => ({ source: projectSources.get(c.sourceId), c })).filter(({ source, c }) => !(source?.librarySourceId && !words(c.page) && !words(c.text) && own.some((o) => o.sourceId === source.librarySourceId)));
      const kind = f.item.familyId ? f.item.type : f.kind;
      const same = linked.filter((r) => r.kind === kind && ["birth", "death", "marriage"].includes(kind) && agrees(f.item, r) && !usedRecords.has(r.recordId) && !openFacts.get(ref)?.some((x) => x.recordId === r.recordId) && (kind !== "marriage" || !f.item.spouseId || r.linkedPersonIds.includes(f.item.spouseId)));
      same.forEach((r) => usedRecords.add(r.recordId));
      const refs = refsOf([...typed, ...own.map((c) => ({ source: librarySources.get(c.sourceId), c })), ...same.map((r) => ({ source: librarySources.get(r.citation.sourceId), c: r.citation }))]);
      return { ref, when: f.when, label: f.label, place: words(f.item.place), note: words(f.item.note), state: state(f.item, ref), conclusion: concluded({ kind: "fact", id: ref }),
        refs, disputes: disputesOf(ref, openFacts.get(ref), [...own, ...linked.map((r) => r.citation)]) };
    };
    const facts = factsInOrder(view, id).filter((f) => shown(f.item, factRefOf(id, f.kind, f.item.id))).map(factRow);
    const records = linked.filter((r) => !usedRecords.has(r.recordId)).map((r) => ({ kind: r.kindLabel || "record", text: r.citation.text, refs: refsOf([{ source: librarySources.get(r.citation.sourceId), c: r.citation }]) }));

    const unions = view.families.filter((f) => f.partner1Id === id || f.partner2Id === id).map((f) => {
      const other = f.partner1Id === id ? f.partner2Id : f.partner1Id, known = !!byId[other];
      const said = COUPLE_FACTS.map((which) => ({ which, fact: coupleFactOf(f, which) })).filter(({ which, fact }) => fact && shown(fact, coupleFactId(f.id, which)))
        .map(({ which, fact }) => [which === "marriage" ? "married" : "divorced", formatFactDate(fact), words(fact.place) && `in ${words(fact.place)}`, state(fact, coupleFactId(f.id, which)) && `(${state(fact, coupleFactId(f.id, which))})`].filter(Boolean).join(" "));
      const children = f.children.filter((c) => byId[c.personId]).map((c) => ({ ...person(c.personId), adopted: !!parentLinks(byId[c.personId]).find((x) => x.id === id)?.adoptive, year: byId[c.personId].birth?.year ?? 9999 }));
      return { partner: known ? person(other) : null, said, children: children.sort((a, b) => a.year - b.year), year: f.marriage?.year ?? 9999, conclusion: known && !byId[other].withheld ? concluded({ kind: "family", id: f.id }) : null };
    }).filter((u) => u.partner || u.children.length).sort((a, b) => a.year - b.year);

    // the chart: the parents by birth when known, else the adoptive ones
    const two = (x) => { const l = x ? parentsOf(x) : [], of = (role) => l.find((y) => y.role === role)?.id ?? null; return [of("father"), of("mother")]; };
    const [father, mother] = two(p), box = (x) => (x ? person(x) : null);
    const chart = { parents: [box(father), box(mother)], grandparents: [...two(byId[father]), ...two(byId[mother])].map(box), partners: unions.map((u) => u.partner).filter(Boolean),
      children: [...new Map(unions.flatMap((u) => u.children).map((c) => [c.id, c])).values()] };

    const mine = (x) => x.personIds.includes(id) && free(x);
    const questions = research ? log.questions.filter(mine) : [], asked = new Set(questions.map((q) => q.id));
    const done = research ? inOrder([...searchOf.values()].filter((s) => isDone(s) && (asked.has(s.questionId) || mine(s)))) : [];
    return { id, no: numberOf.get(id), name: displayName(p) || "Unnamed", life: lifeOf(p), relation: id === rootId ? "" : kinshipLabel(byId, byId[rootId], p), portrait: portraitOf(project.sources, p),
      parents, unions, facts, records, chart,
      questions: questions.map((q) => ({ ...q, searches: done.filter((s) => s.questionId === q.id) })), searches: done.filter((s) => !asked.has(s.questionId)) };
  });
  // the living people it does not name: those it would have reached, and the closest family of those in it
  const near = new Set();
  if (hidden.size) {
    for (const { id } of reportPeople(project.people, rootId, { scope, generations, limit: Infinity }).list) near.add(id);
    for (const p of project.people) for (const x of [...parentLinks(p).map((l) => l.id), ...(p.spouseIds ?? [])]) { if (numberOf.has(p.id)) near.add(x); if (numberOf.has(x)) near.add(p.id); }
  }
  const withheld = [...near].filter((id) => hidden.has(id)).length;
  return { title, by, day, people, notes, images: [...images.values()], left, withheld, conflicts: counted.size, unmarked, rootWithheld: false };
}

/** The title filled in for a new report. */
export function reportTitle(name, scope) {
  return scope === "ancestors" ? `The ancestors of ${name}` : scope === "descendants" ? `The descendants of ${name}` : name;
}
