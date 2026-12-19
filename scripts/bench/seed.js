// Large-library benchmark (2026-12-19): a deterministic test library of realistic size, written through the library's
// own write paths (pages, OCR text layers, extractions through writeRecords, decisions), and a project on top of it.
// The population model follows scripts/resolve-benchmark.mjs: couples over generations, records written from them
// with the spelling of real registers (Ion / Ioan / Iohannes, Hariton / Haritonu, a mother without her surname).
// At scale 1: about 1,000 pages, 5,000 records, 15,000 record people, 40,000 assertions (half confirmed), name variant
// pairs, and a tree of 500 people with 1,500 accepted links, 500 waiting matches and 300 facts with evidence.
// Nothing here is used by the app; it is run by scripts/bench/run.mjs (Node) and scripts/bench/browser.mjs.
import { createEvidenceLibrary, toEvidence, writeRecords } from "../../src/evidence/index.js";
import { createProject } from "../../src/models/project.js";
import { buildFamilies } from "../../src/models/families.js";
import { addLink, decideLink } from "../../src/conclusions/personaLinks.js";
import { attachToProject } from "../../src/conclusions/factEvidence.js";

const SUR = ["Hariton","Popescu","Ionescu","Dumitrescu","Stan","Marin","Văleanu","Băltăceanu","Cristescu","Drăgoiescu","Georgescu","Constantinescu","Radu","Neagu","Tudor","Dinu","Ene","Matei","Preda","Mihai","Stoica","Barbu","Nistor","Lazăr","Oprea","Toma","Vasilescu","Florea","Sandu","Petrescu","Moldovan","Ilie","Gheorghiu","Manole","Diaconu","Popa","Rusu","Munteanu","Zamfir","Cojocaru"];
const GM = ["Ion","Gheorghe","Dumitru","Vasile","Constantin","Nicolae","Petre","Mihai","Alexandru","Ilie","Stan","Radu","Toma","Matei","Costache","Iordache","Grigore","Anghel","Tudor","Marin"];
const GF = ["Maria","Ana","Elena","Ioana","Floarea","Stanca","Rada","Safta","Zoița","Smaranda","Ecaterina","Paraschiva","Niculina","Despina","Tudora","Marița","Anica","Joița","Sultana","Ilinca"];
const VARIANT = { Ion: ["Ioan", "Iohannes"], Gheorghe: ["Gheorghie", "Georgie"], Dumitru: ["Dumitrache", "Demetrius"], Vasile: ["Vasilie"], Constantin: ["Constandin", "Costandin"], Nicolae: ["Neculae", "Nicolai"], Petre: ["Petru"], Elena: ["Ileana"], Maria: ["Mariia"], Ecaterina: ["Catrina"] };
const VILLAGES = ["Săhăteni","Ploiești","Mizil","Urlați","Vălenii de Munte","Buzău","Tohani","Gura Vadului","Ceptura","Fântânele","Pietroasele","Merei"];
const WORK = ["plugar","preot","învățător","cârciumar","fierar","morar","negustor","primar","dascăl","cizmar","croitor","moașă"];
const MONTHS = ["Ianuarie","Februarie","Martie","Aprilie","Mai","Iunie","Iulie","August","Septembrie","Octombrie","Noiembrie","Decembrie"];
const FILLER = ["s-a","înfățișat","înaintea","noastră","ofițer","al","stării","civile","comuna","județul","martori","care","au","subsemnat","după","citire","actul","de","față","și","în","fiind","locuitor","din","declarând","că","la","orele","dimineața","seara","noi","preotul","paroh"];
export const RECORDS_PER_PAGE = 5;

/** A seeded random source (the same seed gives the same library). */
export function seededRandom(seed) {
  let s = seed >>> 0 || 7;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  return { rnd, pick: (a) => a[Math.floor(rnd() * a.length)] };
}

/** The synthetic population and the records written from it (plain data, no storage). */
export function population({ scale = 1, seed = 7 } = {}) {
  const { rnd, pick } = seededRandom(seed);
  const people = [], P = new Map();
  let pid = 0;
  const mk = (sex, sur, by, father = null, mother = null) => {
    const p = { id: "q" + pid++, sex, given: sex === "M" ? pick(GM) : pick(GF), sur, by, dy: by + 25 + Math.floor(rnd() * 55), father, mother, spouse: null, kids: [],
      village: father ? P.get(father).village : pick(VILLAGES), work: pick(WORK) };
    people.push(p); P.set(p.id, p); return p;
  };
  let gen = [];
  for (let i = 0; i < Math.max(1, Math.round(17 * scale)); i++) { const h = mk("M", pick(SUR), 1740 + Math.floor(rnd() * 30)); const w = mk("F", pick(SUR), h.by + Math.floor(rnd() * 8)); h.spouse = w.id; w.spouse = h.id; gen.push([h, w]); }
  for (let g = 0; g < 4; g++) {
    const next = [];
    for (const [h, w] of gen) {
      const n = 2 + Math.floor(rnd() * 4);
      for (let k = 0; k < n; k++) {
        const by = Math.max(h.by, w.by) + 20 + k * 2 + Math.floor(rnd() * 2);
        if (by > Math.min(h.dy, w.dy) || by > w.by + 45) break;
        const c = mk(rnd() < 0.5 ? "M" : "F", h.sur, by, h.id, w.id); h.kids.push(c.id); w.kids.push(c.id);
        if (c.dy - c.by > 22 && rnd() < 0.8) {
          const sp = mk(c.sex === "M" ? "F" : "M", pick(SUR), c.by + Math.floor(rnd() * 8) - 4);
          sp.dy = Math.max(sp.dy, c.by + 30); c.spouse = sp.id; sp.spouse = c.id;
          next.push(c.sex === "M" ? [c, sp] : [sp, c]);
        }
      }
    }
    gen = next;
  }
  const noisy = (given, sur) => {
    let g = given, n = sur;
    if (VARIANT[g] && rnd() < 0.15) g = pick(VARIANT[g]);
    if (n && rnd() < 0.15) n = n.endsWith("u") ? n.slice(0, -1) : n + "u";
    if (n && rnd() < 0.05) { const i = 1 + Math.floor(rnd() * (n.length - 2)); n = n.slice(0, i) + n[i + 1] + n[i] + n.slice(i + 2); }
    return [g, n];
  };
  const records = [];
  const ageAt = (p, y) => Math.max(0, y - p.by + (rnd() < 0.3 ? (rnd() < 0.5 ? -1 : 1) : 0));
  const record = (kind, year, ps, village) => {
    const personas = [];
    for (const [role, person, opts = {}] of ps) {
      if (!person) continue;
      const [g, n] = noisy(person.given, opts.noSurname ? "" : opts.surname ?? person.sur);
      const detail = rnd() < 0.5;
      personas.push({ role, truth: person.id, nameAsWritten: `${g}${n ? " " + n : ""}`, sex: person.sex === "M" ? "male" : "female", age: opts.age,
        residence: detail ? person.village : "", occupation: detail && rnd() < 0.6 && opts.age != null ? person.work : "" });
    }
    records.push({ kind, year, month: 1 + Math.floor(rnd() * 12), day: 1 + Math.floor(rnd() * 28), village, personas });
  };
  for (const p of people) {
    const f = P.get(p.father), m = P.get(p.mother), sp = P.get(p.spouse);
    if (f && rnd() < 0.85) { const gp = pick(people); record("baptism", p.by, [["child", p, { noSurname: rnd() < 0.7 }], ["father", f], ["mother", m, { noSurname: rnd() < 0.6, surname: f.sur }], ["godparent", gp.by < p.by - 16 ? gp : null]], p.village); }
    if (sp && p.sex === "M" && rnd() < 0.75) { const y = Math.max(p.by, sp.by) + 20 + Math.floor(rnd() * 5); if (y < Math.min(p.dy, sp.dy)) { const wit = pick(people); record("marriage", y, [["groom", p, { age: ageAt(p, y) }], ["bride", sp, { age: ageAt(sp, y) }], ["witness", wit.by < y - 18 && wit.dy > y ? wit : null]], sp.village); } }
    if (p.dy < 1910 && rnd() < 0.7) { const kid = p.kids.map((k) => P.get(k)).find((k) => k.dy > p.dy && p.dy - k.by > 18); record("death", p.dy, [["deceased", p, { age: ageAt(p, p.dy), surname: p.sex === "F" && sp ? sp.sur : p.sur }], ["informant", kid ?? null, { age: kid ? ageAt(kid, p.dy) : null }]], p.village); }
  }
  // a few censuses (1838): households of the people alive then
  const alive = people.filter((p) => p.by <= 1838 && p.dy > 1838 && (p.sex === "M" ? p.spouse : !p.spouse) && p.by < 1818);
  for (const head of alive.slice(0, Math.round(60 * scale))) {
    const wife = P.get(head.spouse), kids = head.kids.map((k) => P.get(k)).filter((k) => k.by <= 1838 && k.dy > 1838);
    record("census", 1838, [["head", head, { age: ageAt(head, 1838) }], ["spouse", wife?.dy > 1838 ? wife : null, { age: wife ? ageAt(wife, 1838) : null, noSurname: true }], ...kids.map((k) => ["member", k, { age: ageAt(k, 1838), noSurname: true }])], head.village);
  }
  return { people, byId: P, records, rnd, pick };
}

const sentence = (r, pick) => {
  const day = `${r.day} ${MONTHS[r.month - 1]} ${r.year}`, names = r.personas.map((p) => `${p.nameAsWritten}${p.age != null ? ` de ${p.age} ani` : ""}${p.residence ? ` din ${p.residence}` : ""}`);
  const head = { baptism: "Botez.", marriage: "Cununie.", death: "Deces.", census: "Catagrafie." }[r.kind];
  const filler = Array.from({ length: 30 - names.join(" ").split(" ").length }, () => pick(FILLER)).join(" ");
  return `${head} Anul ${day}, în ${r.village}. ${names.join(", ")}. ${filler}`;
};
const hex64 = (n) => n.toString(16).padStart(8, "0").repeat(8);

/**
 * Write the library. Returns the plain population plus what the project needs: per record the stored record, its
 * personas (in the population's order) and their assertions. `onProgress(done, total)` is called every page.
 */
export async function seedLibrary(storage, { scale = 1, seed = 7, onProgress = () => {} } = {}) {
  const library = createEvidenceLibrary(storage);
  const pop = population({ scale, seed });
  const { rnd, pick, records } = pop;
  // registers: per kind, the villages in three groups (12 parish/civil registers, and the census)
  const groupOf = (v) => Math.floor(VILLAGES.indexOf(v) / 4);
  const registers = new Map();
  for (const r of records) {
    const key = r.kind === "census" ? "census" : `${r.kind}:${groupOf(r.village)}`;
    if (!registers.has(key)) registers.set(key, []);
    registers.get(key).push(r);
  }
  const written = [];
  let pages = 0, copyN = 0;
  const totalPages = [...registers.values()].reduce((n, l) => n + Math.ceil(l.length / RECORDS_PER_PAGE), 0);
  for (const [key, list] of [...registers.entries()].sort()) {
    list.sort((a, b) => a.year - b.year || a.month - b.month || a.day - b.day);
    const [kind, g] = key.split(":");
    const title = kind === "census" ? "Catagrafia 1838" : `Registrul de ${{ baptism: "botezuri", marriage: "cununii", death: "decese" }[kind]}, ${VILLAGES.slice(g * 4, g * 4 + 4).join(", ")}`;
    const src = await library.sources.create({ title, kind: kind === "census" ? "census" : "parish-register" });
    const ocr = await library.runs.startRun({ processor: "tesseract" });
    const llm = await library.runs.startRun({ processor: "llm-extraction" });
    for (let i = 0; i < list.length; i += RECORDS_PER_PAGE) {
      const chunk = list.slice(i, i + RECORDS_PER_PAGE);
      const n = copyN++;
      const { copy } = await library.copies.register({ sha256: hex64(n + 1), sourceId: src.id, fileName: `scan-${String(n).padStart(4, "0")}.jpg`, mimeType: "image/jpeg", pageCount: 1, storage: { mode: "blob", blobKey: `bench-scan-${n}` } });
      const page = await library.pages.addPage({ copyId: copy.id, pageIndex: 0, label: `f. ${1 + i / RECORDS_PER_PAGE}`, width: 1200, height: 1700 });
      await library.textLayers.add({ regionId: page.wholePageRegion.id, runId: ocr.id, originalText: chunk.map((r) => sentence(r, pick)).join("\n"), confidence: 0.8 });
      const extraction = { schemaVersion: "1", records: chunk.map((r, j) => ({
        kind: r.kind, box: { x0: 0.05, y0: 0.02 + j * 0.19, x1: 0.95, y1: 0.19 + j * 0.19 },
        eventDate: { asWritten: `${r.day} ${MONTHS[r.month - 1]} ${r.year}`, year: r.year, month: r.month, day: r.day }, eventPlace: r.village,
        personas: r.personas.map((p, k) => ({ key: "k" + k, nameAsWritten: p.nameAsWritten, role: p.role, sex: p.sex,
          ...(p.age != null ? { age: { asWritten: `${p.age} ani`, value: p.age } } : {}), ...(p.residence ? { residence: p.residence } : {}), ...(p.occupation ? { occupation: p.occupation } : {}) })),
        confidence: 0.7,
      })) };
      const out = await writeRecords({ library, runId: llm.id, regionId: page.wholePageRegion.id, records: toEvidence(extraction), addAssertion: (a) => library.assertions.propose(a) });
      for (let j = 0; j < chunk.length; j++) {
        const w = out.written[j];
        // half the records reviewed: their assertions confirmed (a user action, as Review does)
        const reviewed = rnd() < 0.5;
        if (reviewed) for (const a of w.assertions) await library.assertions.confirmAssertion(a.id, { decidedBy: "bench" });
        written.push({ data: chunk[j], record: w.record, personas: w.personas, assertions: w.assertions, reviewed, pageId: page.id });
      }
      onProgress(++pages, totalPages);
    }
  }
  // name variant pairs: the spellings the registers use
  let pairs = 0;
  for (const [canonical, list] of Object.entries(VARIANT)) for (const variant of list) { await library.nameVariants.add({ canonical, variant, kind: "given" }); pairs++; }
  for (const s of SUR) { await library.nameVariants.add({ canonical: s, variant: s.endsWith("u") ? s.slice(0, -1) : s + "u", kind: "surname" }); pairs++; }
  return { library, pop, written, counts: { sources: registers.size, pages, records: written.length, personas: written.reduce((n, w) => n + w.personas.length, 0), assertions: written.reduce((n, w) => n + w.assertions.length, 0), nameVariants: pairs } };
}

/**
 * The project: a tree of `treeSize` people from the population (whole families where possible), accepted links for
 * `accepted` record people, waiting matches for `candidates` more, and `withEvidence` births with their baptism attached.
 */
export function seedProject({ pop, written }, { treeSize = 500, accepted = 1500, candidates = 500, withEvidence = 300 } = {}) {
  const { people, byId, rnd } = pop;
  // the tree: descendants of the first founders, breadth first, so families are whole
  const inTree = new Set(), queue = people.filter((p) => !p.father && p.spouse && p.sex === "M").map((p) => p.id);
  while (queue.length && inTree.size < treeSize) {
    const id = queue.shift(); if (inTree.has(id)) continue;
    inTree.add(id); const p = byId.get(id);
    if (p.spouse && inTree.size < treeSize) inTree.add(p.spouse);
    queue.push(...p.kids);
  }
  const tree = people.filter((p) => inTree.has(p.id)).map((p) => ({ id: p.id, name: `${p.given} ${p.sur}`, sex: p.sex,
    birth: rnd() < 0.85 ? { year: p.by, place: p.village } : {}, death: p.dy < 1910 && rnd() < 0.6 ? { year: p.dy } : {},
    events: [], periods: rnd() < 0.3 ? [{ id: "w" + p.id, start: p.by + 20, end: Math.min(p.dy, p.by + 60), label: p.work }] : [], groups: [], media: [],
    fatherId: inTree.has(p.father) ? p.father : null, motherId: inTree.has(p.mother) ? p.mother : null, spouseIds: inTree.has(p.spouse) ? [p.spouse] : [] }));
  let project = createProject("Benchmark family", { people: tree });
  project = { ...project, families: buildFamilies(tree) };
  // links: record people whose person is in the tree; the first `accepted` accepted, the next `candidates` waiting
  const linkable = [];
  for (const w of written) w.data.personas.forEach((p, k) => { if (inTree.has(p.truth)) linkable.push({ w, k, personId: p.truth }); });
  const links = [];
  for (const [i, x] of linkable.slice(0, accepted + candidates).entries()) {
    const r = addLink(project, { personId: x.personId, personaId: x.w.personas[x.k].id, method: "entity-resolution", score: 0.9 });
    project = r.project;
    if (i < accepted) links.push(r.link);
  }
  // decide all accepted links in one pass (decideLink per link is what the user does; here only the result matters)
  for (const link of links) project = decideLink(project, link.id, "accepted", { decidedBy: "bench" }).project;
  // facts with evidence: births of tree people whose baptism was reviewed (its event date confirmed)
  let attached = 0;
  for (const w of written) {
    if (attached >= withEvidence) break;
    if (w.data.kind !== "baptism" || !w.reviewed) continue;
    const child = w.data.personas.find((p) => p.role === "child"), person = project.people.find((p) => p.id === child?.truth);
    if (!person?.birth?.year) continue;
    const date = w.assertions.find((a) => a.subjectId === w.record.id && a.property === "event.date");
    if (!date) continue;
    project = attachToProject(project, { personId: person.id, kind: "birth", assertionId: date.id });
    attached++;
  }
  // a person with many records, for the timeline
  return { project, counts: { tree: tree.length, families: project.families.length, accepted: links.length, candidates: Math.max(0, Math.min(candidates, linkable.length - accepted)), withEvidence: attached } };
}
