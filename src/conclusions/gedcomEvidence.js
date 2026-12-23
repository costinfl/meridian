/*
 * The evidence behind a GEDCOM export (GEDCOM export with sources, 2026-12-19): for each exported fact, the confirmed
 * values it was read from; for each person, the records accepted for them in Matches; the library sources and the
 * pages cited. Read only: nothing is decided or changed (I6), nothing is written (I1). Confirmed values and accepted
 * links only: a proposed value, or a candidate, waiting or rejected link, never goes out.
 *
 * Returns plain data for exportGedcom (src/gedcom.js):
 *   { sources: [{ id, title, repository, reference, citation }],
 *     factCitations: { "<personId>#birth" | "<personId>#<event|period|group>:<id>": [citation] },
 *     linkedRecords: { personId: [{ recordId, kind, event (FuzzyDate), years, place, linkedPersonIds, citation }] },
 *     images: [{ key, pageId, regionId, box, title }] }
 *   citation: { sourceId, page, text, pageId, recordId, imageKey }
 * A fact goes out when it is verified or has confirmed evidence behind it (PR #52 review, a). An image is the
 * record's box cut from its page, not the whole page: the citation's PAGE names the page (PR #52 review, b).
 */
import { factEvidence } from "./factEvidence.js";
import { currentLinks } from "./personaLinks.js";
import { COUPLE_FACTS, coupleFactId, coupleFactOf } from "../models/families.js";
import { HIDDEN_PROPERTIES, isWithdrawn } from "../evidence/withdrawal.js";
import { snapshotReader } from "../evidence/snapshotReader.js";

const KIND_LABEL = { baptism: "baptism", birth: "birth", marriage: "marriage", death: "death", burial: "burial", census: "census" };

/** Where on the page a citation points, for PAGE: "file name, f. 23v" or "file name, page 32". */
export function pageText(copy, page) {
  const label = String(page?.label ?? "").trim();
  const where = label ? (/^\d/.test(label) ? `page ${label}` : label) : page ? `page ${page.pageIndex + 1}` : "";
  return [copy?.fileName, where].filter(Boolean).join(", ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A record's date for the citation text: "20 Feb 1877 (Julian)", "Feb 1877", "1877", "1849–1851". */
export function readableDate(ev) {
  if (!ev?.earliest) return "";
  const [y, m, d] = ev.earliest.split("-").map(Number);
  const cal = ev.calendar === "julian" ? " (Julian)" : "";
  if (ev.precision === "day") return `${d} ${MONTHS[m - 1]} ${y}${cal}`;
  if (ev.precision === "month") return `${MONTHS[m - 1]} ${y}${cal}`;
  const y1 = Number(String(ev.latest ?? ev.earliest).slice(0, 4));
  return y1 && y1 !== y ? `${y}–${y1}` : String(y);
}

const reference = (source) => {
  const c = source?.callNumber ?? {};
  return [c.fond && `fond ${c.fond}`, c.inventory && `inventory ${c.inventory}`, c.file && `file ${c.file}`].filter(Boolean).join(", ");
};

export async function gedcomEvidence(lib, project) {
  // read once (large-library performance, 2026-12-19): the same reads from one snapshot, not several per record
  const library = lib.searchIndex ? snapshotReader(await lib.searchIndex.snapshot({ includeWithdrawn: true }), { repositories: lib.repositories }) : lib;
  const sources = new Map(), images = new Map();
  const repoName = new Map();
  const noteSource = async (source) => {
    if (!source || sources.has(source.id)) return;
    let repository = "";
    if (source.repositoryId) {
      if (!repoName.has(source.repositoryId)) repoName.set(source.repositoryId, (await library.repositories?.get?.(source.repositoryId).catch(() => null))?.name ?? "");
      repository = repoName.get(source.repositoryId);
    }
    sources.set(source.id, { id: source.id, title: source.title ?? "", repository, reference: reference(source), citation: source.citation ?? "" });
  };
  // the image of a citation: the box it was read in, else the record's box (a value read on the whole page)
  const noteImage = async (region, record, page, copy, source, what) => {
    if (!page) return null;
    let box = region && region.kind !== "page" ? region : null;
    if (!box && record?.regionIds?.[0]) {
      const r = await library.pages.currentRegion(record.regionIds[0]).catch(() => null);
      if (r && r.kind !== "page" && r.pageId === page.id) box = r;
    }
    const key = box?.id ?? `page:${page.id}`;
    if (!images.has(key)) images.set(key, { key, pageId: page.id, regionId: box?.id ?? null, box: box?.box ?? { x0: 0, y0: 0, x1: 1, y1: 1 }, title: [source?.title, pageText(copy, page), what].filter(Boolean).join(", ") });
    return key;
  };
  const withdrawn = new Map();
  const gone = async (recordId) => {
    if (!recordId) return false;
    if (!withdrawn.has(recordId)) withdrawn.set(recordId, await (library.isWithdrawn ? library.isWithdrawn(recordId) : isWithdrawn(library, recordId)).catch(() => false));
    return withdrawn.get(recordId);
  };

  // the facts and their confirmed values (a fact with confirmed evidence goes out even when not ticked Verified)
  const factCitations = {};
  const against = new Set((project.conclusionEvidence ?? []).filter((e) => e.stance === "contradicts" && !e.detachedAt).map((e) => `${e.conclusion?.id}|${e.assertionId}`));   // cited, said to contradict
  const couples = (project.families ?? []).flatMap((f) => COUPLE_FACTS.filter((w) => coupleFactOf(f, w)).map((w) => [coupleFactId(f.id, w), f[w]]));   // once for both partners
  for (const p of [...(project.people ?? []), null]) {
    const facts = !p ? couples : [
      ...(p.birth?.year ? [[`${p.id}#birth`, p.birth]] : []),
      ...(p.death?.year ? [[`${p.id}#death`, p.death]] : []),
      ...(p.periods ?? []).map((f) => [`${p.id}#period:${f.id}`, f]),
      ...(p.events ?? []).filter((f) => !f.familyId).map((f) => [`${p.id}#event:${f.id}`, f]),
      ...(p.groups ?? []).map((f) => [`${p.id}#group:${f.id}`, f]),
    ];
    for (const [ref, fact] of facts) {
      if (!fact.assertionIds?.length) continue;
      const out = [];
      for (const ev of await factEvidence(library, fact)) {
        const a = ev.assertion;
        if (a.status !== "confirmed" || HIDDEN_PROPERTIES.includes(a.property) || !ev.source) continue;
        if (await gone(ev.record?.id)) continue;
        await noteSource(ev.source);
        const imageKey = await noteImage(ev.region, ev.record, ev.page, ev.copy, ev.source, ev.record?.kind ? `${ev.record.kind} record` : "");
        const who = ev.persona?.nameAsWritten ? `${ev.persona.nameAsWritten}: ` : "";
        out.push({ ...(against.has(`${ref}|${a.id}`) ? { contradicts: true } : {}), sourceId: ev.source.id, page: pageText(ev.copy, ev.page), pageOnly: pageText(null, ev.page), text: `${who}${a.originalValue ?? ""}`.trim(), pageId: ev.page?.id ?? null, recordId: ev.record?.id ?? null, imageKey });
      }
      if (out.length) factCitations[ref] = out;
    }
  }

  // the records accepted for each person in Matches
  const people = new Set((project.people ?? []).map((p) => p.id));
  const accepted = currentLinks(project).filter((l) => l.status === "accepted" && people.has(l.personId));
  const personsOfRecord = new Map();
  const linkedRecords = {};
  for (const l of accepted) {
    const persona = await library.records.getPersona(l.personaId).catch(() => null);
    const record = persona ? await library.records.getRecord(persona.recordId).catch(() => null) : null;
    if (!record || (await gone(record.id))) continue;
    const region = record.regionIds?.[0] ? await library.pages.currentRegion(record.regionIds[0]).catch(() => null) : null;
    const page = region ? await library.pages.getPage(region.pageId).catch(() => null) : null;
    const copy = page ? await library.copies.get(page.copyId).catch(() => null) : null;
    const source = copy?.sourceId ? await library.sources.get(copy.sourceId).catch(() => null) : null;
    if (!source) continue;
    await noteSource(source);
    const imageKey = await noteImage(region, record, page, copy, source, record.kind ? `${record.kind} record` : "");
    const recA = (await library.assertions.listCurrentBySubject(record.id)).filter((a) => a.status === "confirmed");
    const ev = record.event ?? recA.find((a) => a.property === "event.date" && a.normalizedValue?.earliest)?.normalizedValue ?? null;
    const place = recA.find((a) => a.property === "event.place")?.originalValue ?? "";
    const years = ev?.earliest && ev?.latest ? [Number(ev.earliest.slice(0, 4)), Number(ev.latest.slice(0, 4))] : null;
    const when = ev?.asWritten || readableDate(ev);
    const kind = record.kind ?? "";
    if (!personsOfRecord.has(record.id)) personsOfRecord.set(record.id, new Set());
    personsOfRecord.get(record.id).add(l.personId);
    (linkedRecords[l.personId] ??= []).push({
      recordId: record.id, kind, kindLabel: KIND_LABEL[kind] ?? kind, event: ev, years, place,
      citation: { sourceId: source.id, page: pageText(copy, page), pageOnly: pageText(null, page), text: [`${persona.nameAsWritten}, ${persona.role}`, [kind, when].filter(Boolean).join(" "), place].filter(Boolean).join(" · "), pageId: page?.id ?? null, recordId: record.id, imageKey },
    });
  }
  // who else of the tree is linked to the same record (a marriage goes on the couple's family)
  for (const list of Object.values(linkedRecords)) for (const r of list) r.linkedPersonIds = [...(personsOfRecord.get(r.recordId) ?? [])];
  for (const list of Object.values(linkedRecords)) list.sort((a, b) => (a.years?.[0] ?? 0) - (b.years?.[0] ?? 0) || (a.recordId < b.recordId ? -1 : 1));

  return { sources: [...sources.values()], factCitations, linkedRecords, images: [...images.values()] };
}

/** How many facts have a confirmed record that supports them (one that only contradicts is not evidence for it). */
export const supportedFacts = (evidence) => Object.values(evidence?.factCitations ?? {}).filter((l) => l.some((c) => !c.contradicts)).length;

/** What an export will carry, for the dialog: { people, facts, records, images }. */
export function gedcomEvidenceCounts(project, evidence) {
  return {
    people: (project.people ?? []).length,
    facts: supportedFacts(evidence),
    records: Object.values(evidence?.linkedRecords ?? {}).reduce((n, l) => n + l.length, 0),
    images: (evidence?.images ?? []).length,
  };
}
