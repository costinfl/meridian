import Ajv from "ajv";
import schema from "./findings-v1.schema.json";
import { EXTRACTION_SCHEMA, SCHEMA_VERSION, validateExtraction } from "./contract.js";

// Findings v1 (ADR-0010, 2026-12-30): what an outside research agent returns for a research task, and how it is
// checked. The answer comes from outside, so it is limited in size, a field that is not in the format is refused, and
// only http(s) addresses pass (I9). The record of a finding is one of the extraction contract, without the box. Pure.

export const FINDINGS_FORMAT = "meridian-findings-1";
export const ANSWER_LIMIT = 5e6;   // characters
const { box, ...definitions } = EXTRACTION_SCHEMA.definitions;   // eslint-disable-line no-unused-vars
const { box: _box, ...recordFields } = definitions.record.properties;   // eslint-disable-line no-unused-vars
/** One schema with nothing to look up elsewhere, as the task text gives it. */
export const FINDINGS_SCHEMA = { ...schema, definitions: { ...schema.definitions, ...definitions, record: { ...definitions.record, properties: recordFields } } };

/** An answer with invented content, for the task text. */
export const EXAMPLE_ANSWER = {
  format: FINDINGS_FORMAT, taskId: "",
  findings: [{
    goals: ["G1"],
    source: { title: "Registrul stării civile, născuți, comuna Exemplu, 1871", url: "https://archive.example.org/registers/123/page/45", kind: "civil-register", archive: "Example County Archives", reference: "fond 12, file 3/1871", page: "45" },
    quote: "Ion, fiul lui Vasile Exemplu, plugar, și al Mariei, născut la 3 martie 1871",
    translation: "Ion, son of Vasile Exemplu, ploughman, and of Maria, born on 3 March 1871",
    subject: "p1",
    why: "Same village, and the parents have the names the tree gives.",
    against: "The tree has 1870 as the year of birth, without a source.",
    record: {
      kind: "birth", eventDate: { asWritten: "3 martie 1871", year: 1871, month: 3, day: 3 }, eventPlace: "Exemplu",
      personas: [{ key: "p1", nameAsWritten: "Ion", role: "child", sex: "male" }, { key: "p2", nameAsWritten: "Vasile Exemplu", role: "father", occupation: "plugar" }, { key: "p3", nameAsWritten: "Maria", role: "mother" }],
      relations: [{ subject: "p1", property: "childOf", object: "p2", asWritten: "fiul lui" }, { subject: "p1", property: "childOf", object: "p3" }],
    },
  }],
  background: [{ goals: ["G2"], title: "Cholera in the county", text: "The village lost a tenth of its people.", yearFrom: 1873, yearTo: 1873, place: "Exemplu", source: { title: "Monografia comunei Exemplu", url: "https://library.example.org/book/9" } }],
  searches: [{ goals: ["G1"], where: "Example County Archives, online catalogue", url: "https://archive.example.org/", lookedFor: "baptisms of Exemplu", yearFrom: 1868, yearTo: 1874, result: "found" }],
  notes: "",
};

/* ---------- the errors in words ---------- */

const PART = { findings: "Finding", background: "Background", searches: "Search", personas: "person", relations: "relation" };
/** "/findings/0/source/url" → "Finding 1, source, url" */
function placeOf(path) {
  const out = [], parts = String(path ?? "").split("/").filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    if (PART[parts[i]] && /^\d+$/.test(parts[i + 1] ?? "")) { out.push(`${PART[parts[i]]} ${Number(parts[i + 1]) + 1}`); i++; } else out.push(parts[i]);
  }
  return out.join(", ");
}
function sayError(e, at = "") {
  const where = placeOf(`${at}${e.instancePath}`), p = e.params ?? {};
  const what = e.keyword === "required" ? `“${p.missingProperty}” is missing`
    : e.keyword === "additionalProperties" ? `“${String(p.additionalProperty).slice(0, 60)}” is not part of the format`
    : e.keyword === "enum" ? `must be one of: ${p.allowedValues.join(", ")}`
    : e.keyword === "const" ? `must be ${JSON.stringify(p.allowedValue)}`
    : e.keyword === "pattern" ? (/^\^https/.test(p.pattern) ? "is not a web address (http or https)" : "is not written as the format asks")
    : e.keyword === "maxLength" ? `is longer than ${p.limit} characters` : e.keyword === "minLength" ? "is empty"
    : e.keyword === "maxItems" ? `has more than ${p.limit} entries` : e.keyword === "type" ? `must be ${p.type === "integer" ? "a whole number" : p.type === "object" ? "an object" : p.type === "array" ? "a list" : `a ${p.type}`}` : e.message;
  return `${where ? `${where}: ` : ""}${what}`;
}

let checks = null;
function compiled() {
  if (!checks) {
    const ajv = new Ajv({ allErrors: true, strict: false }), part = (ref) => ajv.compile({ definitions: FINDINGS_SCHEMA.definitions, $ref: `#/definitions/${ref}` });
    // the answer as a whole, its lists not looked into: one bad entry does not cost the others
    const loose = (l) => ({ type: "array", maxItems: l.maxItems }), { findings, background, searches, ...rest } = FINDINGS_SCHEMA.properties;
    checks = {
      whole: ajv.compile({ type: "object", additionalProperties: false, required: FINDINGS_SCHEMA.required, properties: { ...rest, findings: loose(findings), background: loose(background), searches: loose(searches) } }),
      findings: part("finding"), background: part("backgroundItem"), searches: part("search"),
    };
  }
  return checks;
}

/** The JSON object in what was pasted: the text itself, a ```json block, or from the first { to the last }. */
function objectIn(text) {
  const s = String(text ?? "").replace(/^\uFEFF/, "").trim(), tries = [s, ...[...s.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1]).reverse()];
  const from = s.indexOf("{"), to = s.lastIndexOf("}");
  if (from >= 0 && to > from) tries.push(s.slice(from, to + 1));
  for (const t of tries) { try { const v = JSON.parse(t); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch { /* the next one */ } }
  return null;
}

/**
 * Read an agent's answer. Returns { ok, answer, errors }:
 *   ok false: nothing can be read, `errors` says why
 *   ok true:  `answer` has the entries that fit the format, each with `at` (its place in the answer); `errors` are of
 *             the entries set aside
 */
export function readAnswer(text, { maxYear = new Date().getFullYear() } = {}) {
  const no = (...errors) => ({ ok: false, answer: null, errors });
  if (String(text ?? "").length > ANSWER_LIMIT) return no("The answer is too long to be read (more than 5 MB).");
  if (!String(text ?? "").trim()) return no("There is nothing in it.");
  const value = objectIn(text);
  if (!value) return no("No JSON was found in it, or it is cut off or not well formed.");
  const c = compiled();
  if (!c.whole(value)) return no(...c.whole.errors.map((e) => sayError(e)));
  const errors = [], keep = (key, more = () => []) => (value[key] ?? []).flatMap((x, i) => {
    const at = `/${key}/${i}`, bad = c[key](x) ? more(x, at) : c[key].errors.map((e) => sayError(e, at));
    if (bad.length) { errors.push(...bad); return []; }
    return [{ ...x, at: i }];
  });
  const years = (x, at) => (x.yearTo != null && x.yearFrom != null && x.yearTo < x.yearFrom ? [`${placeOf(at)}: the last year is before the first one`] : []);
  const findings = keep("findings", (f, at) => {
    const v = validateExtraction({ schemaVersion: SCHEMA_VERSION, records: [f.record] }, { maxYear });
    const out = v.errors.map((e) => { const m = /^\/records\/0(\S*?):? (.*)$/.exec(e); return m ? `${placeOf(`${at}/record${m[1]}`)}: ${m[2]}` : `${placeOf(at)}: ${e}`; });
    if (!f.record.personas.length) out.push(`${placeOf(at)}: the record names nobody`);
    if (f.subject && !f.record.personas.some((p) => p.key === f.subject)) out.push(`${placeOf(at)}: nobody in the record has the key “${f.subject}” given as its subject`);
    return out;
  });
  return { ok: true, errors, answer: { taskId: value.taskId, findings, background: keep("background", years), searches: keep("searches", years), notes: String(value.notes ?? "").trim() } };
}

/** What to send back to the agent when its answer does not fit. */
export const askAgain = (errors, taskId = "") => ["Your answer does not fit the format of the research task. Please correct this and send the whole JSON object again, without anything else:", "", ...errors.slice(0, 40).map((e) => `- ${e}`), ...(errors.length > 40 ? [`- and ${errors.length - 40} more of the same kind`] : []), ...(taskId ? ["", `The task number is ${taskId}.`] : [])].join("\n");
