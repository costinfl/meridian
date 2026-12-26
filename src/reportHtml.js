/* A report (report.js) as one HTML page to print or to keep: no scripts, nothing loaded from elsewhere, pictures inside
   it, every typed word shown as text. Pure. */
import { esc } from "./conclusions/researchSheet.js";
import { RESULT_WORDS, countWords, yearsOf } from "./conclusions/researchLog.js";

const CSS = `
@page { size: A4; margin: 18mm 17mm 20mm; @bottom-center { content: counter(page); font: 9pt Georgia, serif; color: #55615b; } }
* { box-sizing: border-box; }
body { font: 15px/1.5 Georgia, "Times New Roman", serif; color: #1e2b26; background: #fff; max-width: 46em; margin: 0 auto; padding: 1.4em; overflow-wrap: anywhere; }
h1 { font-size: 1.9em; line-height: 1.2; margin: 0 0 .2em; } h2 { font-size: 1.35em; line-height: 1.25; margin: 0; } h3 { font-size: 1em; margin: 1.2em 0 .3em; border-bottom: 1px solid #b9c1ba; }
h1, h2, h3 { break-after: avoid; } p { margin: .2em 0; } a { color: inherit; text-decoration: none; }
.soft { color: #55615b; } .words { white-space: pre-wrap; } .toc { margin: 1.4em 0; padding: 0; list-style: none; columns: 2; column-gap: 2em; } .toc li { break-inside: avoid; }
.person { border-top: 2px solid #1e2b26; margin-top: 2em; padding-top: .9em; } .head { display: flex; gap: 1em; align-items: flex-start; break-inside: avoid; break-after: avoid; } .head > div { flex: 1; min-width: 0; }
.head img { width: 92px; height: 92px; border-radius: 50%; } .chart { display: block; width: 100%; height: auto; margin: 1em 0 .4em; break-inside: avoid; }
.fact { display: grid; grid-template-columns: 9.5em minmax(0, 1fr); gap: 0 1em; padding: .35em 0; break-inside: avoid; } .state { font-style: italic; color: #55615b; }
.why { border-left: 2px solid #8a948f; padding-left: .7em; margin: .3em 0; } sup { font-size: .72em; line-height: 0; } ul, ol { margin: .2em 0; padding-left: 1.4em; } li { break-inside: avoid; }
.notes li { margin: .35em 0; } figure { margin: 1.2em 0; break-inside: avoid; } figure img { display: block; max-width: 100%; max-height: 215mm; border: 1px solid #b9c1ba; } figcaption { font-size: .9em; }
.end { margin-top: 2em; font-size: .9em; }
@media (max-width: 520px) { .fact { grid-template-columns: minmax(0, 1fr); } .toc { columns: 1; } }
@media print { .paged .person { break-before: page; } body { font-size: 10.5pt; max-width: none; padding: 0; } .head img { width: 26mm; height: 26mm; } }
`;

const words = (s) => `<span class="words">${esc(s)}</span>`;
const seeNo = (p) => (p.no ? ` <a class="soft" href="#p${p.no}">(${p.no})</a>` : "");
const named = (p) => `${esc(p.name)}${p.life ? `, ${esc(p.life)}` : ""}${seeNo(p)}`;
const refs = (list) => list.map((r) => `<sup><a href="#n${r.n}">[${r.n}]</a></sup>`).join("");
const against = (list) => { const n = list.filter((r) => r.contradicts).map((r) => r.n); return n.length ? `<p class="state">${n.length === 1 ? `Note ${n[0]} contradicts this fact.` : `Notes ${n.join(", ")} contradict this fact.`}</p>` : ""; };
// records that disagree and are not settled: "Not settled: a baptism record says 2 May 1851. [3]"
const disputes = (list) => list.map((d) => `<p class="state">Not settled: ${/^[aeiou]/i.test(d.kind || "") ? "an" : "a"} ${d.kind && d.kind !== "other" ? `${esc(d.kind)} ` : ""}record ${d.says ? (/^names /.test(d.says) ? esc(d.says) : `says ${esc(d.says)}`) : "disagrees"}${d.source ? ` (${esc(d.source)})` : ""}.${refs(d.refs)}</p>`).join("");
const search = (s) => `${esc([s.where, yearsOf(s)].filter(Boolean).join(", "))}${s.lookedFor ? `; for: ${esc(s.lookedFor)}` : ""}. <em>${esc(RESULT_WORDS[s.result])}</em>, ${esc(s.lookedAt)}.${s.note ? ` ${words(s.note)}` : ""}`;
const searches = (list) => (list.length ? `<ul>${list.map((s) => `<li>${search(s)}</li>`).join("")}</ul>` : "");
const conclusion = (c) => (c ? `<div class="why"><p><strong>Conclusion.</strong> ${words(c.text)}</p>${c.searches.length ? `<p class="soft">Rests on ${countWords(c.searches)}:</p>${searches(c.searches)}` : ""}</div>` : "");

/* ---------- the family chart ---------- */
const W = 680, BW = 156, BH = 44, GAP = 34;
function lines(name) {   // a name on one line or two
  if (name.length <= 21) return [name];
  const born = name.match(/^(.+?)\s+(\(.+\))$/), cut = (s) => (s.length > 23 ? `${s.slice(0, 22)}…` : s);   // a maiden name is not split
  if (born) return [cut(born[1]), cut(born[2])];
  const parts = name.split(/\s+/); let first = parts.shift().slice(0, 21);
  while (parts.length && `${first} ${parts[0]}`.length <= 21) first += ` ${parts.shift()}`;
  const rest = parts.join(" ");
  return rest ? [first, rest.length > 21 ? `${rest.slice(0, 20)}…` : rest] : [first];
}
function box(p, cx, y, self = false) {
  const l = lines(p.name), all = p.life ? [...l, p.life] : l, step = 13, top = y + BH / 2 - ((all.length - 1) * step) / 2 + 4;
  return `<rect x="${cx - BW / 2}" y="${y}" width="${BW}" height="${BH}" rx="3" fill="${self ? "#e8eae1" : "#fff"}" stroke="#1e2b26" stroke-width="${self ? 1.6 : 0.8}"/>${all.map((t, i) => `<text x="${cx}" y="${top + i * step}" text-anchor="middle" font-size="${i >= l.length ? 10 : 11.5}"${i >= l.length ? ' fill="#55615b"' : ""}>${esc(t)}</text>`).join("")}`;
}
/** Grandparents, parents, the person with their partners, children. Empty when there is nobody but the person. */
export function familyChart(p) {
  const { grandparents, parents, partners, children } = p.chart, at4 = [85, 255, 425, 595], at2 = [170, 510], mid = W / 2;
  if (![...grandparents, ...parents, ...partners, ...children].some(Boolean)) return "";
  const boxes = [], paths = []; let y = 1;
  const line = (d) => paths.push(`M${d}`);
  if (grandparents.some(Boolean)) {
    grandparents.forEach((g, i) => { if (!g) return; boxes.push(box(g, at4[i], y)); line(`${at4[i]} ${y + BH}V${y + BH + GAP / 2}H${at2[i >> 1]}V${y + BH + GAP}`); });
    y += BH + GAP;
  }
  if (parents.some(Boolean)) {
    parents.forEach((g, i) => { if (!g) return; boxes.push(box(g, at2[i], y)); line(`${at2[i]} ${y + BH}V${y + BH + GAP / 2}H${mid}V${y + BH + GAP}`); });
    y += BH + GAP;
  }
  boxes.push(box(p, mid, y, true));
  partners.slice(0, 2).forEach((g, i) => { const cx = i ? 130 : 550; boxes.push(box(g, cx, y)); line(`${i ? cx + BW / 2 : mid + BW / 2} ${y + BH / 2}H${i ? mid - BW / 2 : cx - BW / 2}`); });
  y += BH;
  if (partners.length > 2) boxes.push(`<text x="${W - 2}" y="${y + 13}" text-anchor="end" font-size="10" fill="#55615b">and ${partners.length - 2} more partner${partners.length > 3 ? "s" : ""}</text>`);
  // children four to a row: the line from above passes between the second and the third
  for (let i = 0; i < children.length; i += 4) {
    const row = children.slice(i, i + 4), xs = row.map((_, k) => mid + (k - (row.length - 1) / 2) * 170), bus = y + GAP / 2;
    line(`${mid} ${i ? y - BH - GAP / 2 : y}V${bus}`);
    xs.forEach((x) => line(`${mid} ${bus}H${x}V${y + GAP}`));
    row.forEach((c, k) => boxes.push(box(c, xs[k], y + GAP)));
    y += GAP + BH;
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${y + 2}" role="img" aria-label="${esc(`Family of ${p.name}`)}" font-family="Georgia, serif" fill="#1e2b26"><path d="${paths.join("")}" fill="none" stroke="#55615b" stroke-width="1"/>${boxes.join("")}</svg>`;
}

/* ---------- the page ---------- */
function section(p, { chart, pictures }) {
  const photo = pictures.get(`portrait|${p.id}`), parts = [];
  const add = (title, body) => { if (body) parts.push(`<h3>${title}</h3>${body}`); };
  const family = [
    ...p.parents.map((x) => `<p><span class="soft">${esc(x.role[0].toUpperCase() + x.role.slice(1))}:</span> ${named(x)}</p>${disputes(x.disputes)}${conclusion(x.conclusion)}`),
    ...p.unions.map((u) => `<p><span class="soft">Partner:</span> ${u.partner ? named(u.partner) : "not named here"}${u.said.length ? `; ${esc(u.said.join("; "))}` : ""}</p>${conclusion(u.conclusion)}${u.children.length ? `<ul>${u.children.map((c) => `<li>${named(c)}${c.adopted ? ", adopted" : ""}</li>`).join("")}</ul>` : ""}`),
  ].join("");
  add("Family", family);
  add("Facts", p.facts.map((f) => `<div class="fact"><div class="soft">${esc(f.when || "no date")}</div><div><p><strong>${esc(f.label)}</strong>${f.place ? `, ${esc(f.place)}` : ""}${refs(f.refs)}${f.state ? ` <span class="state">(${esc(f.state)})</span>` : ""}</p>${f.note ? `<p>${words(f.note)}</p>` : ""}${against(f.refs.filter((r) => !f.disputes.some((d) => d.refs.some((x) => x.n === r.n))))}${disputes(f.disputes)}${conclusion(f.conclusion)}</div></div>`).join(""));
  add("Other records", p.records.length ? `<ul>${p.records.map((r) => `<li>${esc(r.kind[0].toUpperCase() + r.kind.slice(1))}: ${words(r.text)}${refs(r.refs)}</li>`).join("")}</ul>` : "");
  add("Research", [...p.questions.map((q) => `<p><strong>${words(q.text)}</strong> ${q.status === "answered" ? words(q.answer) : '<span class="state">Open.</span>'}</p>${searches(q.searches)}`), searches(p.searches)].join(""));
  return `<section class="person" id="p${p.no}"><div class="head"><div><h2>${p.no}. ${esc(p.name)}</h2>${p.life || p.relation ? `<p class="soft">${esc([p.life, p.relation].filter(Boolean).join(" · "))}</p>` : ""}</div>${photo ? `<img src="${esc(photo)}" alt="${esc(`Portrait of ${p.name}`)}">` : ""}</div>
${chart ? familyChart(p) : ""}${parts.join("\n")}${parts.length ? "" : '<p class="soft">Nothing more is recorded.</p>'}</section>`;
}

/**
 * @param report  buildReport(…)
 * @param {{ chart?: boolean, images?: boolean, paged?: boolean, pictures?: Map }} options  pictures: "portrait|<id>" and "image|<key>" → a data: address;
 *   paged: on paper, each person on a new page (PR #68 review, b)
 */
export function reportHtml(report, { chart = true, images = false, paged = false, pictures = new Map() } = {}) {
  const { people, notes } = report, shown = images ? report.images.filter((x) => pictures.has(`image|${x.image.key}`)) : [];
  const unverified = people.some((p) => p.facts.some((f) => f.state === "not verified"));
  const unsettled = people.some((p) => [...p.facts, ...p.parents].some((x) => x.disputes.length)), loose = [report.unmarked.unverified && "not verified", report.unmarked.disputed && "not settled"].filter(Boolean);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(report.title)}</title>
<style>${CSS}</style></head><body${paged && people.length > 1 ? ' class="paged"' : ""}>
<h1>${esc(report.title)}</h1><p class="soft">${esc([report.by && `Prepared by ${report.by}`, report.day].filter(Boolean).join(" · "))}</p>
${people.length > 1 ? `<ol class="toc">${people.map((p) => `<li><a href="#p${p.no}">${p.no}. ${esc(p.name)}</a>${p.life ? ` <span class="soft">${esc(p.life)}</span>` : ""}</li>`).join("")}</ol>` : ""}
${people.map((p) => section(p, { chart, pictures })).join("\n")}
${notes.length ? `<section class="person"><h2>Source notes</h2><ol class="notes">${notes.map((n) => `<li id="n${n.n}"><strong>${esc(n.title)}</strong>${n.details.length ? `. ${esc(n.details.join(". "))}` : ""}${n.text ? `: “${words(n.text)}”` : ""}</li>`).join("")}</ol></section>` : ""}
<div class="end soft">${unverified ? "<p>“Not verified”: the researcher has not confirmed this fact against a source yet.</p>" : ""}${unsettled ? "<p>“Not settled”: a record disagrees with the fact or the family tie above it, and the researcher has not decided between them yet.</p>" : ""}${loose.length ? `<p>The years beside names, also in the family charts, can come from facts that are ${loose.join(" or ")}.</p>` : ""}${report.withheld ? "<p>Details of living people are left out.</p>" : ""}${report.left ? `<p>The report stops at ${people.length} people; ${report.left} more ${report.left === 1 ? "is" : "are"} not in it.</p>` : ""}</div>
${shown.length ? `<section class="person"><h2>Images of the records</h2>${shown.map((x) => `<figure><img src="${esc(pictures.get(`image|${x.image.key}`))}" alt="${esc(x.image.title)}"><figcaption>${x.notes.length === 1 ? "Note" : "Notes"} ${x.notes.map((n) => `<a href="#n${n}">${n}</a>`).join(", ")}: ${esc(x.image.title)}</figcaption></figure>`).join("")}</section>` : ""}
</body></html>
`;
}
