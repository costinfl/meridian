import { createEvent, createPeriod, createGroup, createSource } from "./models/project.js";
import { createFamily, derivePeopleFromFamilies } from "./models/families.js";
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
 * month and calendar; ABT, BEF, AFT, EST, CAL and BET … AND … keep that first date with its qualifier (and yearTo);
 * anything else (FROM … TO, phrases) keeps the year only, as before.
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
  const q = text.match(/^(ABT|BEF|AFT|EST|CAL)\.? (.+)$/i);
  if (q) {
    const a = exactGedcomParse(q[2]);
    return a.year != null ? { ...a, qualifier: QUALIFIER_OF[q[1].toUpperCase()] } : yearOnly(text);
  }
  return exactGedcomParse(text);
}

function exactGedcomParse(text) {
  const m = text.match(/^(?:@#D(JULIAN|GREGORIAN)@\s*)?(?:(\d{1,2})\s+)?(?:([A-Za-z]{3})\s+)?(\d{3,4})$/);
  if (m) {
    const month = m[3] ? GED_MONTHS.indexOf(m[3].toUpperCase()) + 1 : 0;
    if (m[3] && !month) return yearOnly(text);
    if (m[2] && !month) return yearOnly(text);
    if (!month) return { year: +m[4] };
    const r = checkFactDate({ year: +m[4], month, day: m[2] ? +m[2] : null, calendar: m[1] === "JULIAN" ? "julian" : m[1] === "GREGORIAN" ? "gregorian" : null });
    return r.ok ? Object.fromEntries(Object.entries(factDateFields(r.value)).filter(([, v]) => v !== undefined)) : { year: +m[4] };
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

export function exportGedcom(people, { sources = [], version = "5.5.1", evidence = null, media = null } = {}) {
  const v7 = version === "7.0";
  const L = v7 ? ["0 HEAD", "1 GEDC", "2 VERS 7.0", "1 SOUR MERIDIAN"] : ["0 HEAD", "1 SOUR MERIDIAN", "1 GEDC", "2 VERS 5.5.1", "2 FORM LINEAGE-LINKED", "1 CHAR UTF-8"];
  const text = (level, tag, value) => (v7 ? pushText7(L, level, tag, value) : pushText(L, level, tag, value));
  const date = (fact) => dateFor(gedcomDate(fact), v7);
  // a cross-reference id: 7.0 allows letters, digits and _ only
  const xref = (id) => (v7 ? String(id).toUpperCase().replace(/[^A-Z0-9_]/g, "_") : String(id).toUpperCase());
  const sourceById = Object.fromEntries(sources.map((s) => [s.id, s]));

  // xref for every verified source (records emitted only if actually cited)
  const srcXref = new Map();
  let sn = 0;
  sources.forEach((s) => { if (s.verified) srcXref.set(s.id, `S${++sn}`); });
  const usedSources = new Set();
  // the evidence layer's sources, records and pages (GEDCOM export with sources, 2026-12-19): confirmed only
  const libSources = new Map((evidence?.sources ?? []).map((s) => [s.id, s]));
  const libXref = new Map();
  const repoXref = new Map();
  const objXref = new Map();   // 7.0: one OBJE record per record image

  const famKey = (f, m) => `${f || ""}|${m || ""}`;
  const fams = new Map();
  people.forEach((p) => {
    if (p.fatherId || p.motherId) {
      const k = famKey(p.fatherId, p.motherId);
      if (!fams.has(k)) fams.set(k, { husb: p.fatherId, wife: p.motherId, chil: [] });
      fams.get(k).chil.push(p.id);
    }
  });
  people.forEach((p) => (p.spouseIds || []).forEach((s) => {
    const a = p.sex === "F" ? s : p.id, b = p.sex === "F" ? p.id : s;
    const k = famKey(a, b);
    if (!fams.has(k)) fams.set(k, { husb: a, wife: b, chil: [] });
  }));
  const famIds = new Map([...fams.keys()].map((k, i) => [k, `F${i + 1}`]));

  // cite a source under the current item, if both item and source are verified
  const cite = (sourceId) => {
    if (sourceId && srcXref.has(sourceId)) {
      usedSources.add(sourceId);
      L.push(`2 SOUR @${srcXref.get(sourceId)}@`);
    }
  };
  // cite a record of the library: where it is in the source, the words as written, the page image
  const citeRecord = (level, c) => {
    if (!libSources.has(c.sourceId)) return;
    if (!libXref.has(c.sourceId)) libXref.set(c.sourceId, `S${sn + libXref.size + 1}`);
    L.push(`${level} SOUR @${libXref.get(c.sourceId)}@`);
    if (c.page) text(level + 1, "PAGE", c.page);
    if (c.text) { L.push(`${level + 1} DATA`); text(level + 2, "TEXT", c.text); }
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
  const out = (f, ref) => !!f?.verified || !!factCitations[ref]?.length;
  const linksOf = (p) => (evidence?.linkedRecords?.[p.id] ?? []);
  const agrees = (fact, r) => fact?.year && r.years && fact.year >= r.years[0] - 1 && fact.year <= r.years[1] + 1;
  const onFact = (p, kind) => linksOf(p).filter((r) => r.kind === kind && agrees(p[kind], r) && !citedRecords.get(p.id)?.has(r.recordId));
  const famMarriages = new Map();   // family key -> [linked marriage records of the couple]

  people.forEach((p) => {
    const parts = p.name.replace(/\s*\(b\..*\)$/, "").trim().split(" ");
    const surname = parts.pop() || "";
    L.push(`0 @${xref(p.id)}@ INDI`, `1 NAME ${parts.join(" ")} /${surname}/`, `1 SEX ${p.sex || "U"}`);

    const done = new Set();
    if (p.birth?.year && out(p.birth, `${p.id}#birth`)) {
      L.push("1 BIRT", `2 DATE ${date(p.birth)}`); if (p.birth.place) L.push(`2 PLAC ${p.birth.place}`);
      citeFact(p, `${p.id}#birth`);
      for (const r of onFact(p, "birth")) { citeRecord(2, r.citation); done.add(r.recordId); }
    }
    if (p.death?.year && out(p.death, `${p.id}#death`)) {
      L.push("1 DEAT", `2 DATE ${date(p.death)}`); if (p.death.place) L.push(`2 PLAC ${p.death.place}`);
      citeFact(p, `${p.id}#death`);
      for (const r of onFact(p, "death")) { citeRecord(2, r.citation); done.add(r.recordId); }
    }

    // roles / occupations → OCCU with a date range
    (p.periods || []).filter((r) => out(r, `${p.id}#period:${r.id}`)).forEach((r) => {
      // each end with its day, month and calendar when known (reviewer decision, 2026-12-16)
      L.push(`1 OCCU ${r.label}`, `2 DATE FROM ${date(rangeEnd(r, "start"))} TO ${date(rangeEnd(r, "end"))}`);
      if (r.place) L.push(`2 PLAC ${r.place}`);
      if (r.note) text(2, "NOTE", r.note);
      cite(r.sourceId);
      citeFact(p, `${p.id}#period:${r.id}`);
    });

    // events → generic EVEN + TYPE
    (p.events || []).filter((e) => out(e, `${p.id}#event:${e.id}`)).forEach((e) => {
      L.push(`1 EVEN ${e.label}`, `2 TYPE ${e.type || "note"}`, `2 DATE ${date(e)}`);
      if (e.place) L.push(`2 PLAC ${e.place}`);
      if (e.note) text(2, "NOTE", e.note);
      cite(e.sourceId);
      citeFact(p, `${p.id}#event:${e.id}`);
    });

    // event-group bands → standard NOTE (no standard tag exists)
    (p.groups || []).filter((g) => out(g, `${p.id}#group:${g.id}`)).forEach((g) => {
      // years in brackets, as before (the import reads them back); a day or month is added to the note text
      const exact = [g.startMonth, g.endMonth].some((m) => m != null) ? formatRange(g) : "";
      text(1, "NOTE", `${g.label} (${g.start}–${g.end})${exact ? ". " + exact : ""}${g.note ? ". " + g.note : ""}`);
      cite(g.sourceId);
      citeFact(p, `${p.id}#group:${g.id}`);
    });

    // the person's other linked records, each as its own event (BAPM, BURI, CENS…; a marriage on the couple's FAM)
    for (const r of linksOf(p)) {
      if (done.has(r.recordId) || citedRecords.get(p.id)?.has(r.recordId)) continue;
      done.add(r.recordId);
      if (r.kind === "marriage") {
        const spouse = (r.linkedPersonIds ?? []).find((id) => id !== p.id && fams.has(p.sex === "F" ? famKey(id, p.id) : famKey(p.id, id)));
        if (spouse) {
          const k = p.sex === "F" ? famKey(spouse, p.id) : famKey(p.id, spouse);
          if (!famMarriages.has(k)) famMarriages.set(k, []);
          if (!famMarriages.get(k).some((x) => x.recordId === r.recordId)) famMarriages.get(k).push(r);
          continue;
        }
      }
      const tag = RECORD_TAG[r.kind];
      L.push(tag ? `1 ${tag}` : "1 EVEN");
      if (!tag || r.kind === "marriage") L.push(`2 TYPE ${r.kind === "marriage" ? "Marriage" : r.kindLabel || r.kind || "record"}`);
      const d = fuzzyGedcomDate(r.event);
      if (d) L.push(`2 DATE ${dateFor(d, v7)}`);
      if (r.place) L.push(`2 PLAC ${r.place}`);
      citeRecord(2, r.citation);
    }

    const k = famKey(p.fatherId, p.motherId);
    if ((p.fatherId || p.motherId) && famIds.has(k)) L.push(`1 FAMC @${famIds.get(k)}@`);
    fams.forEach((f, kk) => { if (f.husb === p.id || f.wife === p.id) L.push(`1 FAMS @${famIds.get(kk)}@`); });
  });

  fams.forEach((f, k) => {
    L.push(`0 @${famIds.get(k)}@ FAM`);
    if (f.husb) L.push(`1 HUSB @${xref(f.husb)}@`);
    if (f.wife) L.push(`1 WIFE @${xref(f.wife)}@`);
    f.chil.forEach((c) => L.push(`1 CHIL @${xref(c)}@`));
    for (const r of famMarriages.get(k) ?? []) {
      L.push("1 MARR");
      const d = fuzzyGedcomDate(r.event);
      if (d) L.push(`2 DATE ${dateFor(d, v7)}`);
      if (r.place) L.push(`2 PLAC ${r.place}`);
      citeRecord(2, r.citation);
    }
  });

  // source records for the verified sources actually cited above
  usedSources.forEach((id) => {
    const s = sourceById[id];
    if (!s) return;
    L.push(`0 @${srcXref.get(id)}@ SOUR`);
    if (s.title) text(1, "TITL", s.title);
    if (s.repository) text(1, "PUBL", s.repository);
    if (s.citation) text(1, "TEXT", s.citation); // APA7 reference
  });
  // the library's sources cited by records: title, repository (PUBL in 5.5.1, a REPO record in 7.0), reference
  libXref.forEach((x, id) => {
    const s = libSources.get(id);
    L.push(`0 @${x}@ SOUR`);
    text(1, "TITL", s.title || "Untitled source");
    if (s.repository && v7) {
      if (!repoXref.has(s.repository)) repoXref.set(s.repository, `R${repoXref.size + 1}`);
      L.push(`1 REPO @${repoXref.get(s.repository)}@`);
      if (s.reference) L.push(`2 CALN ${s.reference}`);
    } else if (s.repository) text(1, "PUBL", s.repository);
    if (s.citation) text(1, "TEXT", s.citation);
    if (s.reference && !v7) text(1, "NOTE", `Reference: ${s.reference}`);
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

export function parseGedcom(text) {
  const people = [];
  let inHead = false, headSource = "";
  const sourceRecords = {}; // xref -> createSource() object
  let cur = null;    // current INDI person
  let sub = null;    // current level-1 substructure { tag, ... }
  let curSrc = null; // current level-0 SOUR record
  let last = null;   // { obj, key } target for CONC/CONT continuation
  const famRecords = []; // level-0 FAM records: { husb, wife, chil: [], marrDate, marrPlace }
  let curFam = null;
  let famSub = null;   // the level-1 tag inside a FAM (MARR)
  const ref = (v) => String(v).replace(/@/g, "").trim();

  const flushSub = () => {
    if (cur && sub) {
      if (sub.tag === "OCCU") {
        const r = createPeriod({ start: sub.start ?? sub.year, end: sub.end ?? sub.year, ...(sub.range ?? {}), label: sub.label || "", note: sub.note || "", place: sub.place || "" });
        r._srcXref = sub.srcXref; cur.periods.push(r);
      } else if (sub.tag === "EVEN") {
        const e = createEvent({ ...(sub.date ?? {}), year: sub.year, label: sub.label || "", type: sub.type || "note", note: sub.note || "", place: sub.place || "" });
        e._srcXref = sub.srcXref; cur.events.push(e);
      } else if (sub.tag === "NOTE") {
        const m = String(sub.text || "").match(/^(.*?)\s*\((\d{3,4})\s*[–-]\s*(\d{3,4})\)\s*\.?\s*(.*)$/);
        if (m) cur.groups.push(createGroup({ start: +m[2], end: +m[3], label: m[1].trim(), note: m[4].trim() }));
      }
    }
    sub = null;
  };

  text.split(/\r?\n/).forEach((line) => {
    const m = line.match(/^(\d+)\s+(@[^@]+@\s+)?(\S+)(\s+(.*))?$/);
    if (!m) return;
    const lvl = +m[1], xref = m[2]?.trim().replace(/@/g, ""), tag = m[3], val = m[5] || "";

    if (lvl === 0) {
      flushSub();
      if (cur) { people.push(cur); cur = null; }
      curSrc = null; last = null; curFam = null; famSub = null;
      inHead = tag === "HEAD";
      if (tag === "FAM") {
        curFam = { husb: null, wife: null, chil: [], marrDate: null, marrPlace: "" };
        famRecords.push(curFam);
      } else if (tag === "INDI") {
        cur = { _xref: xref || String(people.length), id: null, name: "Unnamed", sex: "U", birth: {}, death: {}, events: [], periods: [], groups: [], media: [], spouseIds: [] };
      } else if (tag === "SOUR" && xref) {
        curSrc = createSource({ title: "Untitled source" });
        sourceRecords[xref] = curSrc;
      }
      return;
    }

    if (inHead) { if (lvl === 1 && tag === "SOUR") headSource = val.trim(); return; }

    // ---- inside a FAM record: partners, children, marriage ----
    if (curFam) {
      if (lvl === 1) {
        famSub = tag;
        if (tag === "HUSB") curFam.husb = ref(val);
        else if (tag === "WIFE") curFam.wife = ref(val);
        else if (tag === "CHIL") curFam.chil.push(ref(val));
      } else if (lvl === 2 && famSub === "MARR") {
        if (tag === "DATE") curFam.marrDate = val.trim() || null;
        else if (tag === "PLAC") curFam.marrPlace = val.trim();
      }
      return;
    }

    // ---- inside a SOUR record ----
    if (curSrc) {
      if (tag === "TITL") { curSrc.title = val; last = { obj: curSrc, key: "title" }; }
      else if (tag === "PUBL") { curSrc.repository = val; last = { obj: curSrc, key: "repository" }; }
      else if (tag === "TEXT") { curSrc.citation = val; last = { obj: curSrc, key: "citation" }; }
      else if (tag === "CONT" && last) { last.obj[last.key] = (last.obj[last.key] || "") + "\n" + val; }
      else if (tag === "CONC" && last) { last.obj[last.key] = (last.obj[last.key] || "") + val; }
      return;
    }

    if (!cur) return;

    if (lvl === 1) {
      flushSub();
      last = null;
      if (tag === "NAME") { cur.name = val.replace(/\//g, "").trim() || cur.name; }
      else if (tag === "SEX") { cur.sex = val.trim() || cur.sex; }
      else if (tag === "BIRT") sub = { tag: "BIRT" };
      else if (tag === "DEAT") sub = { tag: "DEAT" };
      else if (tag === "OCCU") sub = { tag: "OCCU", label: val };
      else if (tag === "EVEN") sub = { tag: "EVEN", label: val };
      else if (tag === "NOTE") { sub = { tag: "NOTE", text: val }; last = { obj: sub, key: "text" }; }
      // FAMC / FAMS are ignored here: relationships are read from the FAM records (HUSB / WIFE / CHIL)
      return;
    }

    if (lvl >= 2 && sub) {
      if (tag === "DATE") {
        if (sub.tag === "BIRT" || sub.tag === "DEAT") {
          const d = parseGedcomDate(val);
          if (d.year) Object.assign(cur[sub.tag === "BIRT" ? "birth" : "death"], d);
        } else if (sub.tag === "OCCU") {
          // FROM <date> TO <date>, each side read like a birth date (day, month, calendar kept)
          const both = val.match(/FROM\s+(.+?)\s+TO\s+(.+)$/i);
          const a = both && parseGedcomDate(both[1]), b = both && parseGedcomDate(both[2]);
          const range = val.match(/FROM\s+(\d{3,4}).*?TO\s+(\d{3,4})/i);
          if (a?.year && b?.year) {
            sub.start = a.year; sub.end = b.year;
            sub.range = Object.fromEntries(Object.entries({ ...rangeEndFields("start", a), ...rangeEndFields("end", b) }).filter(([k, v]) => v !== undefined && k !== "start" && k !== "end"));
          } else if (range) { sub.start = +range[1]; sub.end = +range[2]; }
          else { const y = val.match(/\d{3,4}/); if (y) { sub.start = +y[0]; sub.end = +y[0]; } }
        } else if (sub.tag === "EVEN") {
          const d = parseGedcomDate(val);
          if (d.year) { sub.year = d.year; sub.date = d; }
        }
      } else if (tag === "PLAC") {
        if (sub.tag === "BIRT" || sub.tag === "DEAT") cur[sub.tag === "BIRT" ? "birth" : "death"].place = val;
        else if (sub.tag === "OCCU" || sub.tag === "EVEN") sub.place = val.trim();
      } else if (tag === "TYPE" && sub.tag === "EVEN") { sub.type = val.trim(); }
      else if (tag === "NOTE") { sub.note = val; last = { obj: sub, key: "note" }; }
      else if (tag === "SOUR") { sub.srcXref = val.replace(/@/g, "").trim(); }
      else if (tag === "CONT" && last) { last.obj[last.key] = (last.obj[last.key] || "") + "\n" + val; }
      else if (tag === "CONC" && last) { last.obj[last.key] = (last.obj[last.key] || "") + val; }
      return;
    }
  });
  flushSub();
  if (cur) people.push(cur);

  // resolve source citations (xref -> source.id) and collect referenced sources
  const usedSources = new Set();
  people.forEach((p) => {
    [...(p.events || []), ...(p.periods || []), ...(p.groups || [])].forEach((it) => {
      if (it._srcXref && sourceRecords[it._srcXref]) {
        it.sourceId = sourceRecords[it._srcXref].id;
        usedSources.add(sourceRecords[it._srcXref]);
      }
      delete it._srcXref;
    });
  });
  const sources = [...new Set([...Object.values(sourceRecords), ...usedSources])];

  // keep genuine individuals (a real name or any dated fact)
  const keep = people.filter((p) => (p.name && p.name !== "Unnamed") || p.birth?.year || p.death?.year || p.events.length || p.periods.length);

  // ids from the xref and the file (importId); families use the same ids
  const idOf = new Map();
  for (const p of keep) { p.id = importId(p._xref, p, headSource); idOf.set(p._xref, p.id); }
  people.forEach((p) => delete p._xref);

  // families (FAM): HUSB fills partner1 (the father slot), WIFE partner2, as in the export; people not kept are left out
  const pid = (xref) => (xref && idOf.get(xref)) || null;
  const families = [];
  for (const f of famRecords) {
    const partner1Id = pid(f.husb), partner2Id = pid(f.wife);
    const children = [...new Set(f.chil.map(pid).filter(Boolean))];
    if (!children.length && !(partner1Id && partner2Id)) continue;         // nothing to relate
    families.push(createFamily({ partner1Id, partner2Id, children, marriage: { date: f.marrDate, placeText: f.marrPlace }, rationale: "Imported from GEDCOM" }));
  }
  // the legacy fields, consistent with the families (normalizeProject derives them again from families)
  const byId = new Map(keep.map((p) => [p.id, p]));
  for (const f of families) {
    for (const c of f.children) {
      const child = byId.get(c.personId);
      if (child && !child.fatherId && !child.motherId) { child.fatherId = f.partner1Id; child.motherId = f.partner2Id; }
    }
    if (f.partner1Id && f.partner2Id) {
      const a = byId.get(f.partner1Id), b = byId.get(f.partner2Id);
      if (!a.spouseIds.includes(b.id)) a.spouseIds.push(b.id);
      if (!b.spouseIds.includes(a.id)) b.spouseIds.push(a.id);
    }
  }
  return { people: keep, sources, families };
}

/**
 * Add a parsed GEDCOM ({ people, families }) to a project. People already in the project (same id) are kept as
 * they are. A person imported before ids included the file ("imp_I1", see importId) is the same person when the
 * name, birth and death years match, or when most people of the file that meet such an id match (the same file,
 * some of them edited since); their families then use that id. Other people with a colliding old id are new; a family whose two partners match an existing family gains the missing children; other families are
 * added. Re-importing the same file therefore adds missing families without duplicating anyone. Parents and
 * spouses on people are then derived from the families, as normalizeProject does.
 * Returns { project, addedPeople, addedFamilies, updatedFamilies }.
 */
export function mergeGedcomImport(project, { people: imp = [], families: impFams = [] }) {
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
  const same = (f, g) => (f.partner1Id ?? null) === (g.partner1Id ?? null) && (f.partner2Id ?? null) === (g.partner2Id ?? null);
  for (const g of impFams) {
    // a couple matches an existing family; a single parent only matches when they share a child
    const i = families.findIndex((f) => same(f, g) && ((g.partner1Id && g.partner2Id) || f.children.some((c) => g.children.some((d) => d.personId === c.personId))));
    if (i < 0) {
      // a child already placed in another family keeps those parents (never two sets)
      const placed = new Set(families.flatMap((f) => f.children.map((c) => c.personId)));
      const children = g.children.filter((c) => !placed.has(c.personId));
      if (!children.length && !(g.partner1Id && g.partner2Id)) continue;
      families.push({ ...g, children: children.map((c, k) => ({ personId: c.personId, order: k })) });
      addedFamilies++;
      continue;
    }
    const f = families[i];
    const placed = new Set(families.flatMap((x) => x.children.map((c) => c.personId)));
    const extra = g.children.filter((c) => !placed.has(c.personId));
    if (extra.length) {
      families[i] = { ...f, children: [...f.children, ...extra.map((c, k) => ({ personId: c.personId, order: f.children.length + k }))] };
      updatedFamilies++;
    }
  }
  const people = derivePeopleFromFamilies([...(project.people ?? []), ...newPeople], families);
  return { project: { ...project, people, families }, addedPeople: newPeople.length, addedFamilies, updatedFamilies };
}
