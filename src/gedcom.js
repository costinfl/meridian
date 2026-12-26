import { createEvent, createPeriod, createGroup, createSource, citationsOf } from "./models/project.js";
import { isWeakFact } from "./conclusions/weakCitations.js";
import { adoptedByIn, createFamily, derivePeopleFromFamilies, COUPLE_FACTS, coupleFactId, coupleFactOf } from "./models/families.js";
import { joinOffer } from "./models/coupleFacts.js";
import { referenceOf } from "./models/sources.js";
import { parentLinks } from "./graph/kinship.js";
import { factRefOf } from "./conclusions/attachedEvidence.js";
import { conclusionOf, writeConclusion } from "./conclusions/proofNotes.js";
import { factDateOf, checkFactDate, factDateFields, rangeEnd, rangeEndFields, formatRange, qualifierOf } from "./models/factDate.js";
import { likelyCalendar } from "./evidence/domain/calendar.js";

const GED_MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/**
 * A fact's date as a GEDCOM DATE value: "1850", "MAR 1850", "12 MAR 1850", "@#DJULIAN@ 12 MAR 1850". A Julian date
 * always says so (other programs read a plain date as Gregorian); a Gregorian date says so where Meridian would
 * guess Julian on import (before the 1919 switch), so Meridian's own files read back unchanged.
 */
export function gedcomDate(fact) {
  const q = qualifierOf(fact), body = exactGedcomDate(fact);
  if (!q) return body;
  return q.qualifier === "between" ? `BET ${body} AND ${q.yearTo}` : `${GED_QUALIFIER[q.qualifier]} ${body}`;
}
const GED_QUALIFIER = { about: "ABT", before: "BEF", after: "AFT", estimated: "EST", calculated: "CAL" };
const QUALIFIER_OF = { ABT: "about", BEF: "before", AFT: "after", EST: "estimated", CAL: "calculated" };

function exactGedcomDate(fact) {
  const d = factDateOf(fact);
  if (!d.month) return String(d.year);
  const body = `${d.day ? d.day + " " : ""}${GED_MONTHS[d.month - 1]} ${d.year}`;
  if (d.calendar === "julian") return `@#DJULIAN@ ${body}`;
  return likelyCalendar(d.year, d.month, d.day) === "julian" ? `@#DGREGORIAN@ ${body}` : body;
}

/**
 * Read a GEDCOM DATE value. A plain "[@#DJULIAN@|@#DGREGORIAN@] [day] [MON] year" keeps its day,
 * month and calendar (7.0 names the calendar: JULIAN 2 MAY 1850); ABT, BEF, AFT, EST, CAL and BET … AND … keep that
 * first date with its qualifier (and yearTo); FROM … TO keeps its first date;
 * anything else (phrases) keeps the year only, as before.
 * Without an escape the calendar is guessed as the editor does (PR #23 review, a): Julian before the 1919 switch,
 * Gregorian after, since other programs often leave Julian dates unmarked. An impossible day keeps the year only.
 */
export function parseGedcomDate(val) {
  const text = String(val ?? "").trim().replace(/\s+/g, " ");
  // ABT / BEF / AFT / EST / CAL and BET … AND … (small fixes round, F4): the first date as below, with its qualifier
  const between = text.match(/^BET (.+) AND (.+)$/i);
  if (between) {
    const a = exactGedcomParse(between[1]), b = exactGedcomParse(between[2]);
    if (a.year != null && b.year != null && b.year >= a.year) return { ...a, qualifier: "between", yearTo: b.year };
    return a.year != null ? a : yearOnly(text);
  }
  // FROM … TO … on a single fact: its first date (a span, not an uncertain date: F4), with day, month and calendar
  const fromTo = text.match(/^FROM (.+?)(?: TO .+)?$/i) ?? text.match(/^TO (.+)$/i);
  if (fromTo) { const a = exactGedcomParse(fromTo[1]); return a.year != null ? a : yearOnly(text); }
  const q = text.match(/^(ABT|BEF|AFT|EST|CAL)\.? (.+)$/i);
  if (q) {
    const a = exactGedcomParse(q[2]);
    return a.year != null ? { ...a, qualifier: QUALIFIER_OF[q[1].toUpperCase()] } : yearOnly(text);
  }
  return exactGedcomParse(text);
}

function exactGedcomParse(text) {
  // the calendar as 5.5.1 escapes it (@#DJULIAN@) or as 7.0 names it (JULIAN)
  const m = text.match(/^(?:(?:@#D(JULIAN|GREGORIAN)@|(?:(JULIAN|GREGORIAN)(?=\s)))\s*)?(?:(\d{1,2})\s+)?(?:([A-Za-z]{3})\s+)?(\d{3,4})$/i);
  if (m) {
    const cal = (m[1] ?? m[2] ?? "").toUpperCase(), day = m[3], mon = m[4], year = +m[5];
    const month = mon ? GED_MONTHS.indexOf(mon.toUpperCase()) + 1 : 0;
    if (mon && !month) return yearOnly(text);
    if (day && !month) return yearOnly(text);
    if (!month) return { year };
    const r = checkFactDate({ year, month, day: day ? +day : null, calendar: cal === "JULIAN" ? "julian" : cal === "GREGORIAN" ? "gregorian" : null });
    return r.ok ? Object.fromEntries(Object.entries(factDateFields(r.value)).filter(([, v]) => v !== undefined)) : { year };
  }
  return yearOnly(text);
}
const yearOnly = (text) => { const y = text.match(/\d{3,4}/); return y ? { year: +y[0] } : {}; };


/* ============================================================
   GEDCOM 5.5.1 — standard, verified-only export + import.

   Export writes the family skeleton (INDI name/sex + FAM links) for every
   person, but includes a *fact* (birth, death, event, role, group, source
   citation) only when it is explicitly marked `verified`. Non-standard
   constructs (event-group bands, and project-level eras/brackets) either map
   to standard NOTE lines or are omitted — never custom `_` tags.
   ============================================================ */

const MAX_LINE = 200; // conservative value length before CONC wrapping

// Emit a possibly long / multi-line value using CONT (newlines) and CONC (length).
function pushText(L, level, tag, value) {
  const paras = String(value ?? "").split(/\r?\n/);
  paras.forEach((para, pi) => {
    let start = 0, firstChunk = true;
    do {
      const chunk = para.slice(start, start + MAX_LINE);
      start += MAX_LINE;
      if (pi === 0 && firstChunk) L.push(`${level} ${tag} ${chunk}`);
      else if (firstChunk) L.push(`${level + 1} CONT ${chunk}`);
      else L.push(`${level + 1} CONC ${chunk}`);
      firstChunk = false;
    } while (start < para.length);
    if (para.length === 0 && pi > 0) L.push(`${level + 1} CONT`);
  });
}

/**
 * `families`: the project's, for the marriage and divorce of each couple (MARR and DIV on their FAM; feature review,
 * round 1). Without them a couple's derived events go out as events, so nothing is lost silently.
 * `research`: Map personId → notes of the research log (researchNotes), when chosen.
 */
export function exportGedcom(people, { families = [], sources = [], version = "5.5.1", evidence = null, media = null, conclusions = null, research = null } = {}) {
  const v7 = version === "7.0";
  const L = v7 ? ["0 HEAD", "1 GEDC", "2 VERS 7.0", "1 SOUR MERIDIAN"] : ["0 HEAD", "1 SOUR MERIDIAN", "1 GEDC", "2 VERS 5.5.1", "2 FORM LINEAGE-LINKED", "1 CHAR UTF-8"];
  const text = (level, tag, value) => (v7 ? pushText7(L, level, tag, value) : pushText(L, level, tag, value));
  const date = (fact) => dateFor(gedcomDate(fact), v7);
  // a cross-reference id: 7.0 allows letters, digits and _ only
  const xref = (id) => (v7 ? String(id).toUpperCase().replace(/[^A-Z0-9_]/g, "_") : String(id).toUpperCase());
  const sourceById = Object.fromEntries(sources.map((s) => [s.id, s]));

  // the couples' marriages and divorces, on their FAM and not on each partner
  const coupleFacts = families.flatMap((f) => COUPLE_FACTS.map((which) => ({ which, f, ref: coupleFactId(f.id, which), fact: coupleFactOf(f, which) })).filter((x) => x.fact));
  const onFamily = new Set(coupleFacts.map((x) => x.ref));

  // a weak fact checked with no better source is exported even when unverified, with its sources (PR #56 review, a):
  // the check is the researcher's decision about it
  const checkedWeak = (f) => !!f?.weakChecked && isWeakFact(f);

  // xref for every source: a fact that goes out takes its sources with it, whether or not the source is marked Verified
  // (feature review, round 1; ADR-0003 note). Records are written only for the sources actually cited.
  const srcXref = new Map();
  let sn = 0;
  sources.forEach((s) => { srcXref.set(s.id, `S${++sn}`); });
  const usedSources = new Set();
  // the evidence layer's sources, records and pages (GEDCOM export with sources, 2026-12-19): confirmed only
  const libSources = new Map((evidence?.sources ?? []).map((s) => [s.id, s]));
  const libXref = new Map();
  // a source of the project linked to a work, and the work its records cite: one SOUR record (one list of sources, 2026-12-26)
  const asProject = new Map();
  for (const s of sources) if (s.librarySourceId && libSources.has(s.librarySourceId) && !asProject.has(s.librarySourceId)) asProject.set(s.librarySourceId, s.id);
  const bare = (c) => !c.page && !c.text && !c.contradicts && !c.quality && c.quality !== 0;
  const repoXref = new Map();
  const objXref = new Map();   // 7.0: one OBJE record per record image

  const byId = new Map(people.map((p) => [p.id, p]));
  const famKey = (f, m) => `${f || ""}|${m || ""}`;
  const fams = new Map();
  // a child's sets of parents: by birth, and the adoptive ones when both are known
  const parentSets = (p) => [p, adoptedByIn(p.adoptiveParents) ? p.adoptiveParents : null].filter((x) => x && (x.fatherId || x.motherId));
  people.forEach((p) => parentSets(p).forEach((x) => {
    const k = famKey(x.fatherId, x.motherId);
    if (!fams.has(k)) fams.set(k, { husb: x.fatherId, wife: x.motherId, chil: [] });
    if (!fams.get(k).chil.includes(p.id)) fams.get(k).chil.push(p.id);
  }));
  people.forEach((p) => (p.spouseIds || []).forEach((s) => {
    const a = p.sex === "F" ? s : p.id, b = p.sex === "F" ? p.id : s;
    const k = famKey(a, b);
    if (!fams.has(k) && !fams.has(famKey(b, a))) fams.set(k, { husb: a, wife: b, chil: [] });
  }));
  // a family of one known partner with a marriage of its own and no children listed any more
  for (const { f } of coupleFacts) if (![famKey(f.partner1Id, f.partner2Id), famKey(f.partner2Id, f.partner1Id)].some((k) => fams.has(k))) fams.set(famKey(f.partner1Id, f.partner2Id), { husb: f.partner1Id, wife: f.partner2Id, chil: [] });
  const famKeyOf = (a, b) => (fams.has(famKey(a, b)) ? famKey(a, b) : fams.has(famKey(b, a)) ? famKey(b, a) : null);
  const famIds = new Map([...fams.keys()].map((k, i) => [k, `F${i + 1}`]));

  // cite a source under the current item
  // with where in it and what it says, when the fact carries them (GEDCOM 7.0 import, 2026-12-19); every citation
  // a weak fact checked with no better source (PR #56 review, b): a NOTE on its first citation written, read back
  const citeAll = (fact, records = []) => {
    let noted = !fact?.weakChecked;
    // naming the source alone adds nothing to a record of the same work on the same fact
    for (const c of citationsOf(fact).filter((x) => !(bare(x) && records.some((r) => asProject.get(r.sourceId) === x.sourceId)))) if (cite(c.sourceId, c) && c.contradicts) L.push(`3 NOTE ${CONTRADICTS_NOTE}`); else if (!noted && srcXref.has(c.sourceId)) { L.push(`3 NOTE ${WEAK_CHECKED_NOTE}`); noted = true; }
  };
  const cite = (sourceId, citation = null) => {
    if (sourceId && srcXref.has(sourceId)) {
      usedSources.add(sourceId);
      L.push(`2 SOUR @${srcXref.get(sourceId)}@`);
      if (citation?.page) text(3, "PAGE", citation.page);
      if (citation?.text) { L.push("3 DATA"); text(4, "TEXT", citation.text); }
      if (Number.isInteger(citation?.quality) && citation.quality >= 0 && citation.quality <= 3) L.push(`3 QUAY ${citation.quality}`);
      return true;
    }
    return false;
  };
  // cite a record of the library: where it is in the source, the words as written, the page image
  const citeRecord = (level, c) => {
    if (!libSources.has(c.sourceId)) return;
    const own = asProject.get(c.sourceId);
    if (own) usedSources.add(own); else if (!libXref.has(c.sourceId)) libXref.set(c.sourceId, `S${sn + libXref.size + 1}`);
    L.push(`${level} SOUR @${own ? srcXref.get(own) : libXref.get(c.sourceId)}@`);
    if (c.page) text(level + 1, "PAGE", c.page);
    if (c.text) { L.push(`${level + 1} DATA`); text(level + 2, "TEXT", c.text); }
    if (c.contradicts) L.push(`${level + 1} NOTE ${CONTRADICTS_NOTE}`);
    const file = c.imageKey ? media?.get(c.imageKey) : null;
    if (file) {
      if (v7) {
        if (!objXref.has(c.imageKey)) objXref.set(c.imageKey, { id: `O${objXref.size + 1}`, ...file });
        L.push(`${level + 1} OBJE @${objXref.get(c.imageKey).id}@`);
      } else {
        L.push(`${level + 1} OBJE`, `${level + 2} FILE ${file.path}`, `${level + 3} FORM ${file.format}`);
        if (file.title) text(level + 2, "TITL", file.title);
      }
    }
  };
  // the researcher's conclusion on a fact (conflicts, 2026-12-23): Map "fact|<ref>" | "parent|<child>><parent>" | "family|<id>" -> text
  const concluded = (ref) => { const said = conclusions?.get(`fact|${ref}`); if (said) text(2, "NOTE", `${CONCLUSION}${said}`); };
  const factCitations = evidence?.factCitations ?? {};
  const citedRecords = new Map();   // personId -> Set(recordId) already cited by a fact
  const citeFact = (p, ref) => {
    for (const c of factCitations[ref] ?? []) {
      citeRecord(2, c);
      if (c.recordId) { if (!citedRecords.has(p.id)) citedRecords.set(p.id, new Set()); citedRecords.get(p.id).add(c.recordId); }
    }
  };
  // a linked record (an accepted Matches link) of the same event as a fact whose date agrees is cited on that fact
  // a fact goes out when verified, or when confirmed evidence stands behind it (PR #52 review, a)
  const out = (f, ref) => !!f?.verified || !!factCitations[ref]?.some((c) => !c.contradicts) ||   // a record that only contradicts it does not prove it
    checkedWeak(f);
  const linksOf = (p) => (evidence?.linkedRecords?.[p.id] ?? []);
  const agrees = (fact, r) => fact?.year && r.years && fact.year >= r.years[0] - 1 && fact.year <= r.years[1] + 1;
  const onFact = (p, kind) => linksOf(p).filter((r) => r.kind === kind && agrees(p[kind], r) && !citedRecords.get(p.id)?.has(r.recordId));
  // the couples' facts that go out, by family; the records they cite are not written again as the partners' own
  const famFacts = new Map();
  for (const x of coupleFacts) {
    if (!out(x.fact, x.ref)) continue;
    const k = famKeyOf(x.f.partner1Id, x.f.partner2Id);
    famFacts.set(k, [...(famFacts.get(k) ?? []), x]);
    for (const c of factCitations[x.ref] ?? []) if (c.recordId) for (const id of [x.f.partner1Id, x.f.partner2Id]) if (id) { if (!citedRecords.has(id)) citedRecords.set(id, new Set()); citedRecords.get(id).add(c.recordId); }
  }
  const famMarriages = new Map();   // family key -> [linked marriage records of the couple]

  people.forEach((p) => {
    const parts = p.name.replace(/\s*\(b\..*\)$/, "").trim().split(" ");
    const surname = parts.pop() || "";
    if (p.withheld) L.push(`0 @${xref(p.id)}@ INDI`, `1 NAME ${p.name}`);   // a living person: nothing but the links (gedcomLiving.js)
    else L.push(`0 @${xref(p.id)}@ INDI`, `1 NAME ${parts.join(" ")} /${surname}/`, `1 SEX ${p.sex || "U"}`);

    const done = new Set();
    if (p.birth?.year && out(p.birth, `${p.id}#birth`)) {
      L.push("1 BIRT", `2 DATE ${date(p.birth)}`); if (p.birth.place) L.push(`2 PLAC ${p.birth.place}`);
      concluded(`${p.id}#birth`);
      citeAll(p.birth, factCitations[`${p.id}#birth`]);
      citeFact(p, `${p.id}#birth`);
      for (const r of onFact(p, "birth")) { citeRecord(2, r.citation); done.add(r.recordId); }
    }
    if (p.death?.year && out(p.death, `${p.id}#death`)) {
      L.push("1 DEAT", `2 DATE ${date(p.death)}`); if (p.death.place) L.push(`2 PLAC ${p.death.place}`);
      concluded(`${p.id}#death`);
      citeAll(p.death, factCitations[`${p.id}#death`]);
      citeFact(p, `${p.id}#death`);
      for (const r of onFact(p, "death")) { citeRecord(2, r.citation); done.add(r.recordId); }
    }

    // roles / occupations → OCCU with a date range
    (p.periods || []).filter((r) => out(r, `${p.id}#period:${r.id}`)).forEach((r) => {
      // each end with its day, month and calendar when known (reviewer decision, 2026-12-16)
      L.push(`1 OCCU ${r.label}`, `2 DATE FROM ${date(rangeEnd(r, "start"))} TO ${date(rangeEnd(r, "end"))}`);
      if (r.place) L.push(`2 PLAC ${r.place}`);
      if (r.note) text(2, "NOTE", r.note);
      concluded(`${p.id}#period:${r.id}`);
      citeAll(r, factCitations[`${p.id}#period:${r.id}`]);
      citeFact(p, `${p.id}#period:${r.id}`);
    });

    // events → generic EVEN + TYPE
    (p.events || []).filter((e) => !onFamily.has(e.id) && out(e, `${p.id}#event:${e.id}`)).forEach((e) => {
      L.push(`1 EVEN ${e.label}`, `2 TYPE ${e.type || "note"}`, `2 DATE ${date(e)}`);
      if (e.place) L.push(`2 PLAC ${e.place}`);
      if (e.note) text(2, "NOTE", e.note);
      concluded(`${p.id}#event:${e.id}`);
      citeAll(e, factCitations[`${p.id}#event:${e.id}`]);
      citeFact(p, `${p.id}#event:${e.id}`);
    });

    // event-group bands → standard NOTE (no standard tag exists)
    (p.groups || []).filter((g) => out(g, `${p.id}#group:${g.id}`)).forEach((g) => {
      // years in brackets, as before (the import reads them back); a day or month is added to the note text
      const exact = [g.startMonth, g.endMonth].some((m) => m != null) ? formatRange(g) : "";
      text(1, "NOTE", `${g.label} (${g.start}–${g.end})${exact ? ". " + exact : ""}${g.note ? ". " + g.note : ""}${conclusions?.get(`fact|${p.id}#group:${g.id}`) ? `. ${CONCLUSION}${conclusions.get(`fact|${p.id}#group:${g.id}`)}` : ""}`);
      citeAll(g, factCitations[`${p.id}#group:${g.id}`]);
      citeFact(p, `${p.id}#group:${g.id}`);
    });

    // the person's other linked records, each as its own event (BAPM, BURI, CENS…; a marriage on the couple's FAM)
    for (const r of linksOf(p)) {
      if (done.has(r.recordId) || citedRecords.get(p.id)?.has(r.recordId)) continue;
      done.add(r.recordId);
      if (r.kind === "marriage") {
        const spouse = (r.linkedPersonIds ?? []).find((id) => id !== p.id && famKeyOf(p.id, id));
        if (spouse) {
          const k = famKeyOf(p.id, spouse);
          if (!famMarriages.has(k)) famMarriages.set(k, []);
          if (!famMarriages.get(k).some((x) => x.recordId === r.recordId)) famMarriages.get(k).push(r);
          continue;
        }
      }
      if (r.shared) continue;   // also about somebody living who is not written out (gedcomLiving.js)
      const tag = RECORD_TAG[r.kind];
      L.push(tag ? `1 ${tag}` : "1 EVEN");
      if (!tag || r.kind === "marriage") L.push(`2 TYPE ${r.kind === "marriage" ? "Marriage" : r.kindLabel || r.kind || "record"}`);
      const d = fuzzyGedcomDate(r.event);
      if (d) L.push(`2 DATE ${dateFor(d, v7)}`);
      if (r.place) L.push(`2 PLAC ${r.place}`);
      citeRecord(2, r.citation);
    }

    // the portrait, cut as it is framed (PR #65 review, b); its title is the name, so it is read back as theirs
    const photo = media?.get(`portrait|${p.id}`);
    if (photo && !p.withheld) {
      if (v7) { const key = `portrait|${p.id}`; objXref.set(key, { id: `O${objXref.size + 1}`, ...photo, title: plainName(p.name) }); L.push(`1 OBJE @${objXref.get(key).id}@`); }
      else { L.push("1 OBJE", `2 FILE ${photo.path}`, `3 FORM ${photo.format}`); text(2, "TITL", plainName(p.name)); }
    }

    for (const note of research?.get(p.id) ?? []) text(1, "NOTE", note);   // the research log, when chosen (researchLog.js)

    const sets = parentSets(p);
    for (const set of sets) {
      const k = famKey(set.fatherId, set.motherId);
      if (!famIds.has(k)) continue;
      // adopted by every parent in the family: PEDI; by one of them: the ADOP event, which can say which
      const by = adoptedByIn(set), all = by && (by === "both" || !set.fatherId || !set.motherId);
      if (by && !all) L.push(v7 ? "1 ADOP Y" : "1 ADOP", `2 FAMC @${famIds.get(k)}@`, `3 ADOP ${by === "father" ? "HUSB" : "WIFE"}`);
      L.push(`1 FAMC @${famIds.get(k)}@`);
      if (all) L.push(`2 PEDI ${v7 ? "ADOPTED" : "adopted"}`);
      else if (!by && sets.length > 1) L.push(`2 PEDI ${v7 ? "BIRTH" : "birth"}`);   // said only beside an adoption
    }
    fams.forEach((f, kk) => { if (f.husb === p.id || f.wife === p.id) L.push(`1 FAMS @${famIds.get(kk)}@`); });
  });

  fams.forEach((f, k) => {
    L.push(`0 @${famIds.get(k)}@ FAM`);
    if (f.husb) L.push(`1 HUSB @${xref(f.husb)}@`);
    if (f.wife) L.push(`1 WIFE @${xref(f.wife)}@`);
    f.chil.forEach((c) => L.push(`1 CHIL @${xref(c)}@`));
    // conclusions on the ties of this family; not on one with a living person who is not written out
    if (conclusions?.size) {
      const named = (id) => { const p = byId.get(id); return p && !p.withheld ? p.name : null; };
      // two children of one name: which one is said, so that the note can be read back
      const kid = (id) => { const n = named(id); return n && f.chil.some((o) => o !== id && plainName(named(o)) === plainName(n)) ? `${n}${nthChild(f.chil.indexOf(id))}` : n; };
      for (const c of f.chil) for (const [parent, role] of [[f.husb, "father"], [f.wife, "mother"]]) {
        const said = conclusions.get(`parent|${c}>${parent}`);
        if (said && named(c) && named(parent)) text(1, "NOTE", `${CONCLUSION.trim().slice(0, -1)} on ${named(parent)} as ${role} of ${kid(c)}: ${said}`);
      }
      const couple = families.find((x) => famKeyOf(x.partner1Id, x.partner2Id) === k && x.partner1Id && x.partner2Id), said = couple && conclusions.get(`family|${couple.id}`);
      if (said && named(couple.partner1Id) && named(couple.partner2Id)) text(1, "NOTE", `${CONCLUSION.trim().slice(0, -1)} on ${named(couple.partner1Id)} and ${named(couple.partner2Id)}: ${said}`);
    }
    const recordsLeft = [...(famMarriages.get(k) ?? [])];
    for (const { which, fact, ref } of famFacts.get(k) ?? []) {
      const tag = which === "divorce" ? "DIV" : "MARR";
      const dated = Number.isInteger(fact.year);
      L.push(dated || fact.place ? `1 ${tag}` : `1 ${tag} Y`);   // Y: it happened, date and place not known
      if (dated) L.push(`2 DATE ${date(fact)}`);
      if (fact.place) L.push(`2 PLAC ${fact.place}`);
      if (fact.note) text(2, "NOTE", fact.note);
      concluded(ref);
      citeAll(fact, factCitations[ref]);
      for (const c of factCitations[ref] ?? []) citeRecord(2, c);
      // an accepted marriage record that agrees is cited here, not written as a second marriage
      if (which === "marriage") for (const r of [...recordsLeft]) if (!dated || agrees(fact, r)) { citeRecord(2, r.citation); recordsLeft.splice(recordsLeft.indexOf(r), 1); }
    }
    for (const r of recordsLeft) {
      if (r.shared) continue;
      L.push("1 MARR");
      const d = fuzzyGedcomDate(r.event);
      if (d) L.push(`2 DATE ${dateFor(d, v7)}`);
      if (r.place) L.push(`2 PLAC ${r.place}`);
      citeRecord(2, r.citation);
    }
  });

  // where a source is kept: PUBL, or in 7.0 with an archive reference (or for a work of the library) a REPO record
  const kept = (repository, reference, record) => {
    if (repository && v7 && record) {
      if (!repoXref.has(repository)) repoXref.set(repository, `R${repoXref.size + 1}`);
      L.push(`1 REPO @${repoXref.get(repository)}@`);
      if (reference) L.push(`2 CALN ${reference}`);
      return true;
    }
    if (repository) text(1, "PUBL", repository);
    return false;
  };
  // source records for the sources actually cited above
  usedSources.forEach((id) => {
    const s = sourceById[id];
    if (!s) return;
    L.push(`0 @${srcXref.get(id)}@ SOUR`);
    if (s.title) text(1, "TITL", s.title);
    const work = asProject.get(s.librarySourceId) === id ? libSources.get(s.librarySourceId) : null, reference = referenceOf(s.callNumber) || work?.reference || "";
    const said = kept(s.repository || work?.repository, reference, !!reference), citation = s.citation || work?.citation;
    if (citation) text(1, "TEXT", citation); // APA7 reference
    if (reference && !said) text(1, "NOTE", `Reference: ${reference}`);
  });
  // the library's sources cited by records: title, repository (PUBL in 5.5.1, a REPO record in 7.0), reference
  libXref.forEach((x, id) => {
    const s = libSources.get(id);
    L.push(`0 @${x}@ SOUR`);
    text(1, "TITL", s.title || "Untitled source");
    const said = kept(s.repository, s.reference, true);
    if (s.citation) text(1, "TEXT", s.citation);
    if (s.reference && !said) text(1, "NOTE", `Reference: ${s.reference}`);
  });
  repoXref.forEach((x, name) => { L.push(`0 @${x}@ REPO`); text(1, "NAME", name); });
  objXref.forEach((o) => {
    L.push(`0 @${o.id}@ OBJE`, `1 FILE ${o.path}`, `2 FORM ${o.mime}`);
    if (o.title) text(2, "TITL", o.title);
  });

  L.push("0 TRLR");
  return L.join("\n");
}

// GEDCOM event tags for record kinds (a linked record that is not already a fact's evidence)
const RECORD_TAG = { baptism: "BAPM", birth: "BIRT", death: "DEAT", burial: "BURI", census: "CENS", marriage: null };

/** A 5.5.1 DATE value as 7.0 writes it: calendars without the escape (JULIAN 2 MAY 1850). */
function dateFor(value, v7) {
  return v7 ? String(value).replace(/@#DJULIAN@ /g, "JULIAN ").replace(/@#DGREGORIAN@ /g, "GREGORIAN ") : value;
}

/**
 * A record's date (an evidence FuzzyDate: earliest/latest ISO days, calendar, precision) as a GEDCOM 5.5.1 DATE value:
 * "2 MAY 1850", "MAY 1850", "1850", "ABT 1850", "BEF 1850", "AFT 1850", or "BET 1849 AND 1851".
 */
export function fuzzyGedcomDate(ev) {
  if (!ev) return "";
  const part = (iso, prec) => {
    const [y, m, d] = String(iso).split("-").map(Number);
    const esc = ev.calendar === "julian" ? "@#DJULIAN@ " : "";
    if (prec === "day" && d) return `${esc}${d} ${GED_MONTHS[m - 1]} ${y}`;
    if (prec === "month" && m) return `${esc}${GED_MONTHS[m - 1]} ${y}`;
    return String(y);
  };
  const year = (iso) => Number(String(iso).split("-")[0]);
  if (ev.precision === "before" && ev.latest) return `BEF ${year(ev.latest) + (String(ev.latest).endsWith("-12-31") ? 1 : 0)}`;
  if (ev.precision === "after" && ev.earliest) return `AFT ${year(ev.earliest) - (String(ev.earliest).endsWith("-01-01") ? 1 : 0)}`;
  if (!ev.earliest || !ev.latest) return "";
  if (ev.precision === "about") return `ABT ${Math.round((year(ev.earliest) + year(ev.latest)) / 2)}`;
  if (ev.precision === "day" || ev.precision === "month") return part(ev.earliest, ev.precision);
  return year(ev.earliest) === year(ev.latest) ? String(year(ev.earliest)) : `BET ${year(ev.earliest)} AND ${year(ev.latest)}`;
}

// 7.0: long text is one line (CONC is gone), a new line is CONT
function pushText7(L, level, tag, value) {
  String(value ?? "").split(/\r?\n/).forEach((para, i) => L.push(i === 0 ? `${level} ${tag}${para ? " " + para : ""}` : `${level + 1} CONT${para ? " " + para : ""}`));
}

/** A short stable hash (FNV-1a, 32 bits, base 36) of a string. */
function shortHash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
const normName = (n) => String(n ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
const dateKey = (d) => [d?.year, d?.month, d?.day].map((x) => x ?? "").join("-");

/**
 * The id of an imported person: "imp_" + xref + "_" + a hash of the source program (HEAD SOUR) and the person's own
 * name, birth and death dates. The same file read again gives the same ids; another file whose xrefs overlap (most
 * programs number them I1, I2, …) gives different ones, so its people are not taken for those already here.
 * Files imported before this change gave "imp_" + xref; mergeGedcomImport matches those (legacyImportId).
 */
function importId(xref, person, headSource) {
  const key = [headSource, normName(person.name), dateKey(person.birth), dateKey(person.death)].join("|");
  return `imp_${xref}_${shortHash(key)}`;
}
/** The id the same imported person had before ids included the file ("imp_I1"), or null. */
export function legacyImportId(id) {
  const m = /^imp_(.+)_[0-9a-z]+$/.exec(String(id ?? ""));
  return m ? "imp_" + m[1] : null;
}

/*
 * Read a GEDCOM file, 5.5.1 or 7.0 (GEDCOM 7.0 import, 2026-12-19). The version comes from HEAD.GEDC.VERS; without
 * it the file is read as 5.5.1. The lines are first read into a tree (CONC and CONT joined into their line's value),
 * then the records are read from it:
 *   INDI  name, sex, birth and death (with their source citation), OCCU as periods, EVEN and the standard events
 *         (BAPM, CHR, BURI, CENS, RESI, …) as timeline events, NOTE "label (start–end)" as event groups
 *   FAM   partners, children, the marriage; SOUR (title, PUBL or a REPO record's name, TEXT); SNOTE and NOTE records
 *         resolved into the notes that point to them
 * A fact keeps its citations, `citations: [{ sourceId, page, text, quality?, mediaFiles? }]` (PAGE, DATA.TEXT, QUAY,
 * the files of its OBJE), the first one's source as its `sourceId`; so does a family's marriage, which is also a
 * Marriage event of each partner. `ownMedia`: [{ path, label }], the pictures of people and families (their OBJE). What is not read is counted in `skipped` (tags, records, events
 * without a date) for the summary after the import.
 * `ownMedia` of a person has their `personId`. `conclusions`: [{ on, text }], the researcher's, in Meridian's words.
 * Returns { version, people, sources, families, skipped, ownMedia, conclusions }.
 */
export function parseGedcom(text) {
  const root = gedcomTree(text);
  const head = root.find((n) => n.tag === "HEAD");
  const version = String(child(child(head, "GEDC"), "VERS")?.value ?? "").trim() || "5.5.1";
  const v7 = /^7/.test(version);
  const ref = (v) => { const m = String(v ?? "").trim().match(/^@([^@]+)@$/); return m && m[1] !== "VOID" ? m[1] : null; };
  const records = (tag) => root.filter((n) => n.tag === tag);
  const byXref = new Map(root.filter((n) => n.xref).map((n) => [n.xref, n]));
  const skipped = { tags: {}, records: {}, undated: 0, media: 0, parents: 0 };

  // notes: a pointer to a NOTE (5.5.1) or SNOTE (7.0) record gives that record's text
  const noteText = (n) => {
    use(n);
    const to = ref(n.value);
    if (!to) return n.value;
    const rec = byXref.get(to);
    if (!rec) return "";
    use(rec); return rec.value;
  };
  const notesOf = (n) => n.children.filter((c) => (c.tag === "NOTE" || c.tag === "SNOTE") && !c.concludes).map(noteText).filter(Boolean).join("\n");
  // conclusions, by the words Meridian writes them with, also when another program saved the file since (PR #63 review, a;
  // PR #65 review, a), in place or as a note record: `on` a fact { personId, kind, id }, a couple's fact
  // { familyId, which }, a parent { childId, parentId } or a couple { familyId }
  const conclusions = [];
  const isNote = (c) => c.tag === "NOTE" || c.tag === "SNOTE", noteSays = (c) => { const to = ref(c.value); return String((to ? byXref.get(to)?.value : c.value) ?? ""); };
  const concludedOn = (n) => {
    const said = n.children.filter((c) => isNote(c) && noteSays(c).startsWith(CONCLUSION)).pop();   // written after the fact's own note
    const text = said && noteSays(said).slice(CONCLUSION.length).trim();
    if (!text) return null;
    noteText(said); said.concludes = true;
    return text;
  };
  const conclude = (on, text) => { if (text) conclusions.push({ on, text }); };

  // repositories (REPO records): their name
  const repoName = (xref) => { const r = byXref.get(xref); if (!r) return ""; use(r); return use(child(r, "NAME"))?.value ?? ""; };

  // sources
  const sourceRecords = {};
  for (const s of records("SOUR")) {
    if (!s.xref) continue;
    use(s);
    const src = createSource({ title: use(child(s, "TITL"))?.value || "Untitled source" });
    const publ = use(child(s, "PUBL"))?.value;
    const repo = use(child(s, "REPO"));
    const repoXref = repo && ref(repo.value);
    src.repository = publ || (repoXref ? repoName(repoXref) : "") || "";
    const caln = repo && use(child(repo, "CALN"))?.value;
    const textNode = use(child(s, "TEXT"));
    if (textNode) src.citation = textNode.value;
    const notes = notesOf(s);
    const reference = caln || (notes.match(/^Reference: (.+)$/m)?.[1] ?? "");
    // written by Meridian it goes back into its fields; any other archive's way of writing it stays as it is
    const parts = /^(?:fond ([^,]+))?(?:(?:^|, )inventory ([^,]+))?(?:(?:^|, )file ([^,]+))?$/.exec(reference);
    if (reference && parts) src.callNumber = { fond: parts[1] ?? "", inventory: parts[2] ?? "", file: parts[3] ?? "" };
    else if (reference) src.description = `Reference: ${reference}`;
    sourceRecords[s.xref] = src;
  }

  // a fact's citations, each with where and what (PAGE, DATA.TEXT) and the media files it shows (OBJE); the first gives
  // the fact its source (PR #54 review, a: every citation is kept)
  // the files of an OBJE (a pointer to an OBJE record, or written in place), with the title it gives them
  const objeFiles = (o) => {
    use(o);
    const to = ref(o.value), rec = to ? byXref.get(to) : o;
    if (!rec) return [];
    use(rec);
    const recTitle = use(child(rec, "TITL"))?.value?.trim() ?? "";
    return rec.children.filter((f) => f.tag === "FILE").map((f) => { use(f); use(child(f, "FORM")); return { path: f.value.trim(), title: use(child(f, "TITL"))?.value?.trim() || recTitle }; }).filter((f) => f.path);
  };
  const mediaOf = (c) => c.children.filter((o) => o.tag === "OBJE").flatMap((o) => objeFiles(o).map((f) => f.path));
  // a person's or a family's own pictures (an OBJE on the INDI or FAM, not shown by a citation; PR #56 review, b)
  const ownMedia = [];
  const ownMediaOf = (n, who, person = null) => { for (const f of objeFiles(n)) ownMedia.push({ path: f.path, label: f.title || who, ...(person ? { person } : {}) }); };
  const citeOn = (fact, node) => {
    const list = [];
    for (const c of node.children.filter((x) => x.tag === "SOUR")) {
      const to = ref(c.value);
      if (!to || !sourceRecords[to]) continue;   // a source written out in place (no record): not read, counted
      use(c);
      const page = use(child(c, "PAGE"))?.value ?? "";
      const data = use(child(c, "DATA"));
      const says = use(child(data, "TEXT"))?.value ?? use(child(c, "TEXT"))?.value ?? "";
      const media = mediaOf(c);
      // QUAY: how far the citation can be trusted, 0 (unreliable) to 3 (direct evidence); PR #56 review, a
      const against = c.children.find((x) => x.tag === "NOTE" && x.value.trim() === CONTRADICTS_NOTE);
      if (against) use(against);
      const quay = use(child(c, "QUAY"))?.value?.trim();
      list.push({ sourceId: sourceRecords[to].id, page, text: says, ...(/^[0-3]$/.test(quay ?? "") ? { quality: +quay } : {}), ...(against ? { contradicts: true } : {}), ...(media.length ? { mediaFiles: media } : {}) });
    }
    if (list.length) { fact.sourceId = list.find((c) => !c.contradicts)?.sourceId ?? null; fact.citations = list; }   // one that contradicts is not its source
    // Meridian's "checked: no better source exists" (a NOTE on a citation)
    for (const c of node.children.filter((x) => x.tag === "SOUR" && x.used)) for (const n of c.children.filter((x) => x.tag === "NOTE" && x.value.trim() === WEAK_CHECKED_NOTE)) { use(n); fact.weakChecked = true; }
  };

  const people = [];
  const adoptions = new Map(), pediAdopted = new Set();   // "<child xref>|<family xref>" -> "father" | "mother" | "both"; PEDI says it for the family, the event may say by whom
  const adopted = (kid, fam, by) => { const k = `${kid}|${fam}`, was = adoptions.get(k); adoptions.set(k, !was || was === by ? by : "both"); };
  for (const indi of records("INDI")) {
    use(indi);
    const p = { _xref: indi.xref || String(people.length), id: null, name: "Unnamed", sex: "U", birth: {}, death: {}, events: [], periods: [], groups: [], media: [], spouseIds: [] };
    let named = false;
    for (const n of indi.children) {
      const tag = n.tag;
      if (tag === "NAME") {
        use(n); n.children.filter((c) => NAME_PARTS.has(c.tag)).forEach(use);
        if (named) continue;   // the first name is the person's name; other names (married, aliases) are not read
        const parts = n.value ? n.value.replace(/\//g, " ") : [use(child(n, "GIVN"))?.value, use(child(n, "SURN"))?.value].filter(Boolean).join(" ");
        const name = parts.replace(/\s+/g, " ").trim();
        if (name) { p.name = name; named = true; }
      } else if (tag === "SEX") { use(n); p.sex = n.value.trim() || p.sex; }
      else if (tag === "BIRT" || tag === "DEAT") {
        use(n);
        const fact = p[tag === "BIRT" ? "birth" : "death"];
        const d = parseGedcomDate(use(child(n, "DATE"))?.value);
        if (d.year) Object.assign(fact, d);
        const place = use(child(n, "PLAC"))?.value;
        if (place) fact.place = place;
        conclude({ person: p, kind: tag === "BIRT" ? "birth" : "death" }, concludedOn(n));
        citeOn(fact, n);
      } else if (tag === "OCCU") {
        use(n);
        const r = { label: n.value };
        const dv = use(child(n, "DATE"))?.value ?? "";
        // FROM <date> TO <date>, each side read like a birth date (day, month, calendar kept)
        const both = dv.match(/FROM\s+(.+?)\s+TO\s+(.+)$/i);
        const a = both && parseGedcomDate(both[1]), b = both && parseGedcomDate(both[2]);
        const range = dv.match(/FROM\s+\D*?(\d{3,4}).*?TO\s+\D*?(\d{3,4})/i);
        if (a?.year && b?.year) {
          r.start = a.year; r.end = b.year;
          r.range = Object.fromEntries(Object.entries({ ...rangeEndFields("start", a), ...rangeEndFields("end", b) }).filter(([k, v]) => v !== undefined && k !== "start" && k !== "end"));
        } else if (range) { r.start = +range[1]; r.end = +range[2]; }
        else { const y = dv.match(/\d{3,4}/); if (y) { r.start = +y[0]; r.end = +y[0]; } }
        const said = concludedOn(n);
        const period = createPeriod({ start: r.start, end: r.end, ...(r.range ?? {}), label: r.label || "", note: notesOf(n), place: use(child(n, "PLAC"))?.value?.trim() || "" });
        citeOn(period, n);
        p.periods.push(period);
        conclude({ person: p, kind: "period", id: period.id }, said);
      } else if (tag === "EVEN" || STANDARD_EVENTS[tag]) {
        use(n);
        const std = STANDARD_EVENTS[tag];
        const typeVal = use(child(n, "TYPE"))?.value?.trim() ?? "";
        const d = parseGedcomDate(use(child(n, "DATE"))?.value);
        // whose adoption it was: said on the event (GEDCOM: ADOP.FAMC.ADOP), the parents' link otherwise as usual
        const adoptFam = tag === "ADOP" ? child(n, "FAMC") : null;
        if (adoptFam && ref(adoptFam.value)) {
          use(adoptFam);
          const who = String(use(child(adoptFam, "ADOP"))?.value ?? "").trim().toUpperCase();
          adopted(indi.xref, ref(adoptFam.value), who === "HUSB" ? "father" : who === "WIFE" ? "mother" : "both");
          if (!d.year && !child(n, "DATE") && !child(n, "PLAC") && !child(n, "NOTE") && !child(n, "SOUR")) continue;   // only says who adopted
        }
        if (std && !d.year) { skipped.undated++; useAll(n); continue; }   // needs a year to sit on the timeline; counted once
        const label = tag === "EVEN" ? (n.value || typeVal) : `${std.label}${n.value ? `: ${n.value}` : ""}`;
        const said = concludedOn(n);
        const e = createEvent({ ...d, year: d.year, label, type: tag === "EVEN" ? (typeVal || "note") : std.type, note: notesOf(n), place: use(child(n, "PLAC"))?.value?.trim() || "" });
        citeOn(e, n);
        p.events.push(e);
        conclude({ person: p, kind: "event", id: e.id }, said);
      } else if (tag === "NOTE" || tag === "SNOTE") {
        const t = String(noteText(n) || "");
        const m = !/^Research (question|log \d{4}-\d\d-\d\d): /.test(t) && t.match(/^(.*?)\s*\((\d{3,4})\s*[–-]\s*(\d{3,4})\)\s*\.?\s*(.*)$/s);
        if (m) {
          const said = m[4].match(/^(?:([\s\S]*)\. )?Conclusion: ([\s\S]+)$/);   // written at the end of the band's note
          const g = createGroup({ start: +m[2], end: +m[3], label: m[1].trim(), note: (said ? said[1] ?? "" : m[4]).trim() });
          p.groups.push(g);
          conclude({ person: p, kind: "group", id: g.id }, said?.[2].trim());
        }
        else n.used = false;   // a note that is not an event band: not read (counted)
      } else if (tag === "FAMC") {
        use(n);
        const pedi = child(n, "PEDI");
        if (/^adopted$/i.test(pedi?.value?.trim() ?? "") && ref(n.value)) { use(pedi); pediAdopted.add(`${indi.xref}|${ref(n.value)}`); }
        else if (/^birth$/i.test(pedi?.value?.trim() ?? "")) use(pedi);
      } else if (tag === "FAMS") use(n);   // relationships are read from the FAM records
      else if (tag === "OBJE") ownMediaOf(n, p.name, p);
    }
    people.push(p);
  }

  // keep genuine individuals (a real name or any dated fact)
  const keep = people.filter((p) => (p.name && p.name !== "Unnamed") || p.birth?.year || p.death?.year || p.events.length || p.periods.length);
  const sources = Object.values(sourceRecords);

  // ids from the xref and the file (importId); families use the same ids
  const headSource = String(child(head, "SOUR")?.value ?? "").trim();
  const idOf = new Map();
  for (const p of keep) { p.id = importId(p._xref, p, headSource); idOf.set(p._xref, p.id); }
  people.forEach((p) => delete p._xref);

  // families (FAM): HUSB fills partner1 (the father slot), WIFE partner2, as in the export; people not kept are left out
  const pid = (v) => { const x = ref(v); return (x && idOf.get(x)) || null; };
  const families = [];
  for (const fam of records("FAM")) {
    use(fam);
    const husb = use(child(fam, "HUSB")), wife = use(child(fam, "WIFE"));
    const adoptedKids = new Map();
    const listed = fam.children.filter((c) => c.tag === "CHIL").map((c) => {
      use(c);
      // some programs say it per parent on the family's child line
      for (const [t, by] of [["_FREL", "father"], ["_MREL", "mother"]]) if (/^adopted$/i.test(child(c, t)?.value?.trim() ?? "")) { use(child(c, t)); adopted(ref(c.value), fam.xref, by); }
      const id = pid(c.value);
      const k = `${ref(c.value)}|${fam.xref}`, by = adoptions.get(k) ?? (pediAdopted.has(k) ? "both" : null);
      if (id && by) adoptedKids.set(id, by);
      return id;
    }), chil = listed.filter(Boolean);
    const partner1Id = pid(husb?.value), partner2Id = pid(wife?.value);
    const children = [...new Set(chil)].map((id, order) => ({ personId: id, order, ...(adoptedKids.has(id) ? { adoptedBy: adoptedKids.get(id) } : {}) }));
    if (!children.length && !(partner1Id && partner2Id)) continue;         // nothing to relate
    // the couple's marriage and divorce, with their citations, like a person's facts (PR #56 review, a; stored on the
    // couple since the feature review, round 1). A second MARR (a religious one after the civil) is kept in the note.
    const said = {};   // the conclusions on the marriage and the divorce
    const coupleFact = (tag) => {
      const [n, ...more] = fam.children.filter((c) => c.tag === tag);
      if (!n) return null;
      use(n);
      said[tag] = concludedOn(n);
      const when = use(child(n, "DATE"))?.value?.trim() ?? "", d = parseGedcomDate(when);
      const fact = { ...d, year: d.year ?? null, place: use(child(n, "PLAC"))?.value?.trim() || "", note: [notesOf(n), when && !d.year ? `Date as written: ${when}` : ""].filter(Boolean).join("\n"),
        color: null, sourceId: null, verified: false, assertionIds: [], preferredAssertionId: null };
      citeOn(fact, n);
      for (const m of more) {
        const also = [use(child(m, "TYPE"))?.value, use(child(m, "DATE"))?.value, use(child(m, "PLAC"))?.value].map((x) => x?.trim()).filter(Boolean).join(", ");
        if (!also) continue;
        use(m);
        fact.note = [fact.note, `Also recorded: ${also}`].filter(Boolean).join("\n");
        const own = {}; citeOn(own, m);
        if (own.citations) { fact.citations = [...(fact.citations ?? []), ...own.citations]; fact.sourceId ??= fact.citations[0].sourceId; }
      }
      return fact;
    };
    const marriage = coupleFact("MARR"), divorce = coupleFact("DIV");
    const nameOf = (id) => people.find((x) => x.id === id)?.name;
    const couple = [nameOf(partner1Id), nameOf(partner2Id)].filter(Boolean).join(" and ");
    for (const o of fam.children.filter((c) => c.tag === "OBJE")) ownMediaOf(o, couple ? `Family of ${couple}` : "Family");
    const family = createFamily({ partner1Id, partner2Id, children, marriage, divorce, rationale: "Imported from GEDCOM" });
    families.push(family);
    conclude({ familyId: family.id, which: "marriage" }, said.MARR);
    conclude({ familyId: family.id, which: "divorce" }, said.DIV);
    tieConclusions(fam.children.filter(isNote).map((node) => ({ node, value: noteSays(node) })), { ...family, listed }, nameOf).forEach(({ note, on, text }) => { noteText(note.node); conclude(on, text); });
  }
  // a child in several families: one by birth and one adoptive can be kept (mergeGedcomImport); the others are counted
  const listed = new Map();
  for (const f of families) for (const c of f.children) { const k = `${c.personId}|${c.adoptedBy ? "a" : "b"}`; listed.set(k, (listed.get(k) ?? 0) + 1); }
  skipped.parents = new Set([...listed].filter(([, n]) => n > 1).map(([k]) => k.slice(0, -2))).size;
  // the legacy fields, consistent with the families (normalizeProject derives them again from families)
  const byId = new Map(keep.map((p) => [p.id, p]));
  for (const f of families) {
    for (const c of f.children) {
      const kid = byId.get(c.personId);
      if (kid && !kid.fatherId && !kid.motherId) { kid.fatherId = f.partner1Id; kid.motherId = f.partner2Id; }
    }
    if (f.partner1Id && f.partner2Id) {
      const a = byId.get(f.partner1Id), b = byId.get(f.partner2Id);
      if (!a.spouseIds.includes(b.id)) a.spouseIds.push(b.id);
      if (!b.spouseIds.includes(a.id)) b.spouseIds.push(a.id);
    }
  }
  // what was not read: records, and tags inside the records that were
  const QUIET = new Set(["HEAD", "TRLR"]);
  for (const n of root) {
    if (QUIET.has(n.tag)) continue;
    if (!n.used) { skipped.records[n.tag] = (skipped.records[n.tag] ?? 0) + 1; continue; }
    const walk = (x) => { for (const c of x.children) { if (!c.used) skipped.tags[c.tag] = (skipped.tags[c.tag] ?? 0) + 1; else walk(c); } };
    walk(n);
  }
  // own pictures of the people and families kept (their files, for a GEDZIP)
  const kept = new Set(keep.map((p) => p.id));
  for (const m of ownMedia) if (m.person) { if (kept.has(m.person.id)) m.personId = m.person.id; delete m.person; }
  for (const c of conclusions) if (c.on.person) { const { person, ...on } = c.on; c.on = { ...on, personId: person.id }; }
  return { version: v7 ? "7.0" : version, people: derivePeopleFromFamilies(keep, families), sources, families, skipped, ownMedia,
    conclusions: conclusions.filter((c) => !("personId" in c.on) || kept.has(c.on.personId)) };
}

// How a conclusion on a parent or a couple is written on their family; names without "(b. …)", which NAME does not carry
const plainName = (name) => String(name ?? "").replace(/\s*\(b\.[^)]*\)/g, "").replace(/\s+/g, " ").trim();
const nthChild = (i) => `, child ${i + 1} of the family`;

/** The family's notes that are Meridian's conclusions on its ties; one that fits several children is left unread. */
function tieConclusions(notes, { id: familyId, partner1Id, partner2Id, listed }, nameOf) {
  const out = [], both = [partner1Id, partner2Id], start = `${CONCLUSION.trim().slice(0, -1)} on `, N = (id) => (id ? plainName(nameOf(id)) : "");
  const ties = listed.flatMap((c, i) => both.flatMap((parentId, k) => (c && parentId ? ["", nthChild(i)].map((nth) => ({ on: { childId: c, parentId }, head: `${start}${N(parentId)} as ${k ? "mother" : "father"} of ${N(c)}${nth}: ` })) : [])));
  if (partner1Id && partner2Id) for (const [a, b] of [both, [...both].reverse()]) ties.push({ on: { familyId }, head: `${start}${N(a)} and ${N(b)}: ` });
  for (const note of notes) {
    if (!note.value.startsWith(start)) continue;
    // names lose "(b. …)" in the part before the text only: the text stays as written
    const fits = new Map();
    for (const t of ties) for (let at = note.value.indexOf(": "); at > 0; at = note.value.indexOf(": ", at + 1)) {
      const said = plainName(note.value.slice(0, at)); if (said.length > t.head.length) break;
      if (`${said}: ` === t.head) { fits.set(JSON.stringify(t.on), { note, on: t.on, text: note.value.slice(at + 2).trim() }); break; }
    }
    if (fits.size === 1) { const [f] = fits.values(); if (f.text) out.push(f); }
  }
  return out;
}

/** A record cited on a fact that it contradicts, and the researcher's conclusion (conflicts, 2026-12-23). */
export const CONTRADICTS_NOTE = "Contradicts this fact";
export const CONCLUSION = "Conclusion: ";

/** The note a citation carries when its fact was checked and no better source exists (Meridian; PR #56 review, b). */
export const WEAK_CHECKED_NOTE = "Meridian: checked, no better source exists";

// the parts of a name: the NAME line itself is read
const NAME_PARTS = new Set(["GIVN", "SURN", "NPFX", "NSFX", "SPFX", "NICK", "TYPE"]);

// standard individual events read as timeline events (the type is one of the event kinds of the timeline)
const STANDARD_EVENTS = {
  BAPM: { label: "Baptism", type: "birth" }, CHR: { label: "Baptism", type: "birth" }, BURI: { label: "Burial", type: "death-note" },
  CREM: { label: "Cremation", type: "death-note" }, CENS: { label: "Census", type: "note" }, RESI: { label: "Residence", type: "note" },
  EMIG: { label: "Emigration", type: "note" }, IMMI: { label: "Immigration", type: "note" }, NATU: { label: "Naturalisation", type: "note" },
  CONF: { label: "Confirmation", type: "note" }, FCOM: { label: "First communion", type: "note" }, ORDN: { label: "Ordination", type: "office" },
  GRAD: { label: "Graduation", type: "note" }, RETI: { label: "Retirement", type: "note" }, EDUC: { label: "Education", type: "note" },
  RELI: { label: "Religion", type: "note" }, PROP: { label: "Property", type: "property" }, TITL: { label: "Title", type: "office" },
  WILL: { label: "Will", type: "property" }, PROB: { label: "Probate", type: "property" }, ADOP: { label: "Adoption", type: "adoption" },
};

/**
 * The lines of a GEDCOM file as a tree: [{ level, xref, tag, value, children }] for the level-0 records. CONT adds a
 * new line to its line's value, CONC (5.5.1) continues it; a leading "@@" stands for "@". A byte-order mark and
 * blank or broken lines are skipped.
 */
export function gedcomTree(text) {
  const root = [], stack = [];
  for (const raw of String(text ?? "").replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const m = raw.match(/^\s*(\d+)\s+(?:(@[^@\s]+@)\s+)?(\S+)(?:\s(.*))?$/);
    if (!m) continue;
    const level = +m[1], tag = m[3];
    let value = tag === "CONC" || tag === "CONT" ? (m[4] ?? "") : (m[4] ?? "").trimStart();
    if (value.startsWith("@@")) value = value.slice(1);
    if (tag === "CONT" || tag === "CONC") {
      const parent = stack[level - 1];
      if (parent) parent.value += (tag === "CONT" ? "\n" : "") + value;
      continue;
    }
    const node = { level, xref: m[2] ? m[2].slice(1, -1) : null, tag, value, children: [] };
    stack.length = level;
    if (level === 0) root.push(node);
    else if (stack[level - 1]) stack[level - 1].children.push(node);
    else continue;
    stack[level] = node;
  }
  return root;
}
const child = (n, tag) => n?.children.find((c) => c.tag === tag) ?? null;
const use = (n) => { if (n) n.used = true; return n; };
const useAll = (n) => { use(n); n.children.forEach(useAll); };

/**
 * Add a parsed GEDCOM ({ people, families }) to a project. People already in the project (same id) are kept as
 * they are. A person imported before ids included the file ("imp_I1", see importId) is the same person when the
 * name, birth and death years match, or when most people of the file that meet such an id match (the same file,
 * some of them edited since); their families then use that id. Other people with a colliding old id are new; a family whose two partners match an existing family gains the missing children; other families are
 * added. Re-importing the same file therefore adds missing families without duplicating anyone. Parents and
 * spouses on people are then derived from the families, as normalizeProject does.
 * Conclusions go on the facts this import adds, and on parents and couples that never had one
 * here: what the project says stays (I1, I6).
 * Returns { project, addedPeople, addedFamilies, updatedFamilies, addedConclusions, idHere(id) }.
 */
export function mergeGedcomImport(project, { people: imp = [], families: impFams = [], conclusions = [] }) {
  const existing = new Map((project.people ?? []).map((p) => [p.id, p]));
  // people of a file imported before (old "imp_" + xref ids)
  const yearsMatch = (a, b) => normName(a.name) === normName(b.name) && (a.birth?.year ?? null) === (b.birth?.year ?? null) && (a.death?.year ?? null) === (b.death?.year ?? null);
  const legacy = imp.filter((p) => !existing.has(p.id)).map((p) => ({ p, old: existing.get(legacyImportId(p.id)) })).filter((x) => x.old);
  const matching = legacy.filter((x) => yearsMatch(x.p, x.old)).length;
  const sameFile = matching * 2 > legacy.length;
  const remap = new Map(legacy.filter((x) => sameFile || yearsMatch(x.p, x.old)).map((x) => [x.p.id, x.old.id]));
  if (remap.size) {
    const m = (id) => (id && remap.get(id)) || id;
    imp = imp.map((p) => ({ ...p, id: m(p.id), fatherId: m(p.fatherId), motherId: m(p.motherId), spouseIds: (p.spouseIds ?? []).map(m) }));
    impFams = impFams.map((f) => ({ ...f, partner1Id: m(f.partner1Id), partner2Id: m(f.partner2Id), children: f.children.map((c) => ({ ...c, personId: m(c.personId) })) }));
  }
  const existingIds = new Set(existing.keys());
  const newPeople = imp.filter((p) => !existingIds.has(p.id));
  let families = [...(project.families ?? [])];
  let addedFamilies = 0, updatedFamilies = 0;
  const familyHere = new Map(), factsAdded = new Set();   // the file's families here; the couples' facts added
  const same = (f, g) => (f.partner1Id ?? null) === (g.partner1Id ?? null) && (f.partner2Id ?? null) === (g.partner2Id ?? null);
  // a child keeps the parents they have: one family by birth and one adoptive (marked in the file), never two of a kind
  const unplaced = (into = null) => {
    const placed = new Set(families.flatMap((f) => f.children.map((c) => `${c.personId}|${!!c.adoptedBy}`)));
    return (c) => !placed.has(`${c.personId}|${!!c.adoptedBy}`) && !into?.children.some((x) => x.personId === c.personId);
  };
  for (const g of impFams) {
    // a couple matches an existing family; a single parent only matches when they share a child
    const i = families.findIndex((f) => same(f, g) && ((g.partner1Id && g.partner2Id) || f.children.some((c) => g.children.some((d) => d.personId === c.personId))));
    if (i < 0) {
      const children = g.children.filter(unplaced());
      if (!children.length && !(g.partner1Id && g.partner2Id)) continue;
      families.push({ ...g, children: children.map((c, k) => ({ ...c, order: k })) });
      addedFamilies++;
      familyHere.set(g.id, g.id);
      COUPLE_FACTS.forEach((w) => factsAdded.add(coupleFactId(g.id, w)));
      continue;
    }
    let f = families[i];
    familyHere.set(g.id, f.id);
    // the file's marriage or divorce, when the couple has none here (nor separate events waiting to be joined)
    const adds = COUPLE_FACTS.filter((w) => coupleFactOf(g, w) && !coupleFactOf(f, w) && !joinOffer({ ...project, families }, f.id, w));
    adds.forEach((w) => factsAdded.add(coupleFactId(f.id, w)));
    if (adds.length) f = families[i] = { ...f, ...Object.fromEntries(adds.map((w) => [w, g[w]])) };
    const extra = g.children.filter(unplaced(f));
    if (extra.length) {
      families[i] = { ...f, children: [...f.children, ...extra.map((c, k) => ({ ...c, order: f.children.length + k }))] };
    }
    if (extra.length || adds.length) updatedFamilies++;
  }
  const people = derivePeopleFromFamilies([...(project.people ?? []), ...newPeople], families);
  const idHere = (id) => remap.get(id) ?? id, isNew = new Set(newPeople.map((p) => p.id)), parentsOf = new Map(people.map((p) => [p.id, parentLinks(p).map((l) => l.id)]));
  let next = { ...project, people, families }, addedConclusions = 0;
  for (const { on, text } of conclusions) {
    let subject = null;
    if (on.kind) { if (isNew.has(idHere(on.personId))) subject = { kind: "fact", id: factRefOf(on.personId, on.kind, on.id ?? null) }; }
    else if (on.which) { const id = familyHere.has(on.familyId) && coupleFactId(familyHere.get(on.familyId), on.which); if (factsAdded.has(id)) subject = { kind: "fact", id }; }
    else if (on.childId) { const c = idHere(on.childId), p = idHere(on.parentId); if (parentsOf.get(c)?.includes(p)) subject = { kind: "parent", id: `${c}>${p}` }; }
    else if (familyHere.has(on.familyId)) subject = { kind: "family", id: familyHere.get(on.familyId) };
    const was = subject && conclusionOf(next, subject);
    if (!subject || was.current || was.earlier.length) continue;
    next = writeConclusion(next, subject, text, { origin: "gedcom" });
    addedConclusions++;
  }
  return { project: next, addedPeople: newPeople.length, addedFamilies, updatedFamilies, addedConclusions, idHere };
}
