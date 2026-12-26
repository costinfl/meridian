// Which units a place belonged to on a day. Pure, no imports: used by the site and copied by Meridian.
// The rules are in docs/data-format.md; tests/fixtures/salciile.json is the shared fixture.

export const LEVELS = ["village", "commune", "district", "county", "region", "state"];
const ABOUT_YEARS = 2;   // "1844~" = 1842..1846, as Meridian's ABOUT_SPAN_YEARS

const pad = (n, w) => String(n).padStart(w, "0");
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function period(text) {
  const m = /^(\d{4})(?:-(\d\d)(?:-(\d\d))?)?$/.exec(text);
  if (!m) throw new Error(`not a date: ${text}`);
  const [, y, mo, d] = m;
  if (mo && (+mo < 1 || +mo > 12)) throw new Error(`not a date: ${text}`);
  if (d && (+d < 1 || +d > lastDay(+y, +mo))) throw new Error(`not a date: ${text}`);
  return [`${y}-${mo ?? "01"}-${d ?? "01"}`, `${y}-${mo ?? "12"}-${d ?? pad(lastDay(+y, +(mo ?? 12)), 2)}`];
}

/** A written date → the first and last day on which the change can have happened. */
export function changeRange(text) {
  if (text.includes("..")) {
    const [a, b] = text.split("..");
    const range = [period(a)[0], period(b)[1]];
    if (range[0] > range[1]) throw new Error(`range ends before it starts: ${text}`);
    return range;
  }
  if (text.endsWith("~")) {
    const y = /^(\d{4})~$/.exec(text)?.[1];
    if (!y) throw new Error(`"~" needs a year: ${text}`);
    return [`${pad(+y - ABOUT_YEARS, 4)}-01-01`, `${pad(+y + ABOUT_YEARS, 4)}-12-31`];
  }
  return period(text);
}

/** "certain", "possible" or null: does the claim hold on this day (YYYY-MM-DD)? `to` is the day of the change. */
export function holds(claim, day) {
  const [start0, start1] = claim.from ? changeRange(claim.from) : ["", ""];
  const [end0, end1] = claim.to ? changeRange(claim.to) : ["9999-99", "9999-99"];
  // an exact end is the first day out of force; an uncertain end may still fall on its last possible day
  if (day < start0 || (end0 === end1 ? day >= end1 : day > end1)) return null;
  return day >= start1 && day < end0 ? "certain" : "possible";
}

const indexes = new WeakMap();
/** Entities by id and claims by child, made once per data set. A data set is not changed after its first use. */
function indexOf(data) {
  let index = indexes.get(data);
  if (!index) {
    index = { entity: new Map(data.entities.map((e) => [e.id, e])), byChild: new Map() };
    for (const claim of data.claims) {
      const list = index.byChild.get(claim.child);
      if (list) list.push(claim); else index.byChild.set(claim.child, [claim]);
    }
    indexes.set(data, index);
  }
  return index;
}

/**
 * The units above a place on a day, by level: { commune: [{ id, certain, preferred, src }], … }.
 * A level that is absent is a gap in the data.
 */
export function unitsOn(data, placeId, day) {
  const { entity, byChild } = indexOf(data);
  const found = new Map();
  const walk = (id, certain, path) => {
    for (const claim of byChild.get(id) ?? []) {
      if (path.includes(claim.parent)) continue;
      const how = holds(claim, day);
      if (!how) continue;
      const sure = certain && how === "certain";
      const old = found.get(claim.parent);
      found.set(claim.parent, {
        id: claim.parent, certain: sure || !!old?.certain, preferred: !!claim.preferred || !!old?.preferred,
        src: [...new Set([...(old?.src ?? []), ...claim.src])],
      });
      walk(claim.parent, sure, [...path, claim.parent]);
    }
  };
  walk(placeId, true, [placeId]);
  const out = {};
  for (const l of LEVELS) {
    const units = [...found.values()].filter((u) => entity.get(u.id)?.level === l);
    if (units.length) out[l] = units.sort((a, b) => b.preferred - a.preferred || b.certain - a.certain || a.id.localeCompare(b.id));
  }
  return out;
}

const toTime = (day) => Date.parse(`${day}T00:00:00Z`);
/** The day closest to `day` on which the claim holds or may hold, and how many days away it is. */
function closest(claim, day) {
  if (holds(claim, day)) return { day, away: 0 };
  const start = claim.from ? changeRange(claim.from)[0] : null;
  if (start && day < start) return { day: start, away: (toTime(start) - toTime(day)) / 864e5 };
  const [end0, end1] = changeRange(claim.to);
  const last = end0 === end1 ? new Date(toTime(end1) - 864e5).toISOString().slice(0, 10) : end1;
  return { day: last, away: (toTime(day) - toTime(last)) / 864e5 };
}

/**
 * For the levels that are a gap on this day: what the sources say for the closest other date, at most `years` away.
 * { commune: [{ id, day, span, src }], … }. This is not an answer for `day`, and must be shown as another date's.
 * One claim may hold in 1904 (village in commune) and the next in 1902 (commune in plasă): `span` is the first and last of
 * these days, `day` the one farthest from the day asked, and `src` has the sources of every step.
 */
export function nearestTo(data, placeId, day, years = 25) {
  const { entity, byChild } = indexOf(data);
  const known = unitsOn(data, placeId, day), best = {};
  const walk = (id, far, path) => {
    for (const claim of byChild.get(id) ?? []) {
      if (path.includes(claim.parent)) continue;
      const here = closest(claim, day);
      const now = {
        ...(here.away > far.away ? here : { day: far.day, away: far.away }), src: [...new Set([...far.src, ...claim.src])],
        span: far.span ? [here.day < far.span[0] ? here.day : far.span[0], here.day > far.span[1] ? here.day : far.span[1]] : [here.day, here.day],
      };
      if (now.away > years * 365.25) continue;
      const level = entity.get(claim.parent)?.level;
      if (level && !known[level]) {
        const old = best[level];
        if (!old || now.away < old[0].away) best[level] = [{ id: claim.parent, ...now }];
        else if (now.away === old[0].away && !old.some((u) => u.id === claim.parent)) old.push({ id: claim.parent, ...now });
      }
      walk(claim.parent, now, [...path, claim.parent]);
    }
  };
  walk(placeId, { day, away: 0, src: [] }, [placeId]);
  const out = {};
  for (const l of LEVELS) if (best[l]) out[l] = best[l].map(({ id, day: on, span, src }) => ({ id, day: on, span, src }));
  return out;
}

const RANK = ["siruta", "cuatm", "katottg", "ekatte", "h", "rohgis", "dict"];
const rank = (id) => { const i = RANK.indexOf(id.split(":")[0]); return i < 0 ? RANK.length : i; };

/**
 * One data set from the files of several sources. `same` is a list of [id, id] pairs that are the same place or unit;
 * a pair that names an id of a missing source is ignored, so any source can be left out.
 * `alias` maps each replaced id to the id that is kept (official codes first).
 */
export function join(files, same = []) {
  const present = new Set(files.flatMap((f) => f.entities.map((e) => e.id)));
  const alias = new Map();
  const root = (id) => { while (alias.has(id)) id = alias.get(id); return id; };
  for (const [a, b] of same) {
    if (!present.has(a) || !present.has(b)) continue;
    const [x, y] = [root(a), root(b)].sort((p, q) => rank(p) - rank(q) || (p < q ? -1 : 1));
    if (x !== y) alias.set(y, x);
  }
  const entities = new Map(), claims = new Map(), sources = {};
  for (const file of files) {
    for (const [id, s] of Object.entries(file.sources)) if (!sources[id] || (s.licence && !sources[id].licence)) sources[id] = s;   // the file that has the data has the licence
    const from = Object.keys(file.sources);
    for (const e of file.entities) {
      const id = root(e.id);
      let kept = entities.get(id);
      if (!kept) entities.set(id, kept = { ...e, id, names: [], xref: {} });
      for (const k of ["coord", "code"]) if (!kept[k] && e[k]) kept[k] = e[k];
      Object.assign(kept.xref, e.xref);
      for (const n of e.names) {
        const old = kept.names.find((o) => o.name === n.name && o.lang === n.lang && o.from === n.from && o.to === n.to);
        const src = n.src ?? from;
        if (old) old.src = [...new Set([...old.src, ...src])]; else kept.names.push({ ...n, src });
      }
    }
  }
  for (const file of files) {
    for (const c of file.claims) for (const one of [c.child].flat()) {
      const claim = { ...c, child: root(one), parent: root(c.parent) };
      if (claim.child === claim.parent || !entities.has(claim.child) || !entities.has(claim.parent)) continue;   // its other end is in a file that was left out
      const key = [claim.child, claim.parent, claim.from, claim.to].join(" ");
      const old = claims.get(key);
      if (!old) claims.set(key, claim);
      else {
        old.src = [...new Set([...old.src, ...claim.src])];
        if (claim.note && claim.note !== old.note) old.note = old.note ? `${old.note} ${claim.note}` : claim.note;
        if (claim.preferred) old.preferred = true;
      }
    }
  }
  return { format: 1, sources, entities: [...entities.values()], claims: [...claims.values()], alias: new Map([...alias.keys()].map((id) => [id, root(id)])) };
}

/** Problems in a data set, as sentences; [] when it is sound. */
export function check(data) {
  const out = [], byId = new Map();
  for (const e of data.entities) {
    if (byId.has(e.id)) out.push(`${e.id}: used twice`);
    if (!LEVELS.includes(e.level)) out.push(`${e.id}: unknown level ${e.level}`);
    if (!e.names?.length && !e.code) out.push(`${e.id}: no name`);
    byId.set(e.id, e);
  }
  data.claims.forEach((c, i) => {
    const at = `claim ${i} (${c.child} in ${c.parent})`;
    const child = byId.get(c.child), parent = byId.get(c.parent);
    if (!child || !parent) out.push(`${at}: unknown entity`);
    else if (LEVELS.indexOf(parent.level) <= LEVELS.indexOf(child.level)) out.push(`${at}: the parent is not at a higher level`);
    if (!c.src?.length) out.push(`${at}: no source`);
    for (const s of c.src ?? []) if (!data.sources[s]) out.push(`${at}: unknown source ${s}`);
    if (c.preferred && !c.note) out.push(`${at}: preferred without a reason`);
    try {
      const a = c.from && changeRange(c.from), b = c.to && changeRange(c.to);
      if (a && b && a[0] > b[1]) out.push(`${at}: ends before it starts`);
    } catch (e) { out.push(`${at}: ${e.message}`); }
  });
  return out;
}
