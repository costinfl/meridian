// Reading the Arhivele Naționale name indexes (IDX) through Stare Civilă IDX Finder (reviewer's decision, 2026-12-17;
// docs/adr/0008-archives-indexes-via-idx-finder.md). IDX Finder publishes its index as static files on the same site as Meridian
// (www.costinfl.dev, CORS open), so Meridian reads them in the browser: no backend and no request to the Archives.
// The data is the National Archives of Romania's, under CC BY-NC-ND 4.0: values are passed on exactly as printed;
// the normalised forms below are only for searching, sorting and filtering.
//
// Read-only and automated: nothing here is saved or decided (saving is conclusions/indexRecords.js, a user action).
// The blocks between BEGIN/END markers are copied verbatim from IDX Finder's site/index.html (commit d893a15) and
// checked against its own fixtures (src/tests/fixtures/idx/), so search keys and derived values agree with it.

export const IDX_SITE = "https://www.costinfl.dev/stare-civila-idx-finder/";
export const ARCHIVES_SITE = "https://descopera.arhivelenationale.ro";
export const ATTRIBUTION = "© Arhivele Naționale ale României — descopera.arhivelenationale.ro · CC BY-NC-ND 4.0";
export const recordUrl = (registerId) => `${ARCHIVES_SITE}/cota/?cid=${registerId}`;
const VIEWER = "/wp-content/themes/anr-theme/libs/pdfjs/web/viewer.html";
const MAX_DOWNLOAD = 30e6, MAX_REGISTERS = 40;

export const fold = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const words = (s) => fold(s).match(/[a-z]+/g) || [];

// BEGIN variantKey — keep identical to names_export.variant_key (tests/variants.json)
const VARIANT_RULES = [["x", "cs"], ["cs", "ci"], ["sz", "s"], ["zs", "j"], ["gy", "g"], ["ny", "n"], ["ly", "l"],
  ["ph", "f"], ["th", "t"], ["ck", "c"], ["k", "c"], ["q", "c"], ["w", "v"], ["y", "i"], ["ioa", "io"]];
function variantKey(word) {
  for (const [from, to] of VARIANT_RULES) word = word.split(from).join(to);
  return word.replace(/(.)\1+/g, "$1");
}
// END variantKey

// BEGIN derived — keep identical to normalize_date / event_code in names_export.py (tests/derived.json)
function normalizeDate(date, year) {
  date = String(date).trim();
  if (/^\d{4}(-\d\d){0,2}$/.test(date)) return date;
  let m = /^(\d\d)[-./]?(\d\d)[-./]?(\d{4})$/.exec(date);
  if (m) {
    const [, day, month, yyyy] = m;
    return [yyyy, ...(month !== "00" ? [month] : []), ...(month !== "00" && day !== "00" ? [day] : [])].join("-");
  }
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(date);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(year || "");
  return m ? m[1] : "";
}
const EVENT_WORDS = [["b", ["nast", "nasc", "nat", "botez"]], ["m", ["casat", "cunun", "matrim"]], ["d", ["dec", "mort", "inmor", "ingrop"]]];
const EVENT_LETTER = { b: "n", m: "c", d: "d" }, ACT_PREFIX = { n: "b", c: "m", d: "d", m: "d" };
const TITLE_WORDS = [["b", ["nascut", "naster"]], ["m", ["casator", "cununa"]], ["d", ["decedat", "decese", "morti"]]];
function eventCode(event, act, title) {
  const folded = fold(event).trim();
  for (const [code, stems] of EVENT_WORDS)
    if (stems.some(s => folded.startsWith(s)) || folded === code || folded === EVENT_LETTER[code]) return code;
  const m = /^\s*([NCDMncdm])\s*-/.exec(act);
  if (m) return ACT_PREFIX[m[1].toLowerCase()];
  const t = fold(title);
  const found = TITLE_WORDS.filter(([, stems]) => stems.some(s => t.includes(s))).map(([code]) => code);
  return found.length === 1 ? found[0] : "";
}
// END derived

// BEGIN pages — keep identical to image_page in names_export.py (tests/pages.json)
function imagePage(starts, image) {
  let best = -1;
  starts.forEach(([, start], i) => { if (start !== null && start <= image) best = i; });
  if (best < 0) return null;
  if (best + 1 < starts.length) {
    const following = starts[best + 1][1];
    if (following === null || image >= following) return null;
  }
  return [best, image - starts[best][1] + 1];
}
// END pages

export { variantKey, normalizeDate, eventCode, imagePage };

const EVENT_STEMS = { b: ["nast", "nasc", "nascu"], m: ["casat", "cunun", "matrim"], d: ["dece", "mort", "inmor", "ingrop"] };
const EXTRA_EVENTS = ["rectific", "transcri", "proces verbal", "proces-verbal", "logodn", "divort", "botez", "confirm", "adopti", "vaccin", "extract", "extras"];
/** The entry's event as IDX Finder files it: b / m / d, "o" for another event, "" when unknown. */
export function eventKindOf(event, derivedCode) {
  if (!event) return derivedCode || "";
  const raw = fold(event).trim();
  if (EXTRA_EVENTS.some((stem) => raw.includes(stem))) return "o";
  const ws = raw.match(/[a-z]+/g) || [];
  const main = Object.entries(EVENT_STEMS).find(([, stems]) => ws.some((w) => stems.some((st) => w.startsWith(st))));
  return main ? main[0] : "o";
}

export function yearsOf(text) {
  const ys = (String(text ?? "").match(/\b(1[4-9]\d\d|20\d\d)\b/g) || []).map(Number);
  return ys.length ? [Math.min(...ys), Math.max(...ys)] : [null, null];
}

export function matchesWords(text, keys) {
  const partKeys = words(text).map(variantKey);
  return keys.every((k) => partKeys.some((pk) => pk.startsWith(k)));
}

/** The shard keys that may hold words with this key (IDX Finder's shardsFor). */
export function shardsFor(keys, key) {
  return keys.filter((k) => {
    const exact = k.endsWith("_"), p = exact ? k.slice(0, -1) : k;
    return p.startsWith(key) || (!exact && key.startsWith(p));
  });
}

export class IdxError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }   // kind: short | tooCommon | unreachable | noIndex
}

async function gunzipJson(response) {
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

/**
 * The index, read on demand and kept in memory for the session.
 * @param {{ base?: string, fetchFn?: typeof fetch }} [o]  base: the IDX Finder site (ends with "/")
 */
export function createIdxIndex({ base = IDX_SITE, fetchFn = (...a) => globalThis.fetch(...a) } = {}) {
  const cache = new Map();
  const get = (path, kind = "json") => {
    if (!cache.has(path)) {
      const p = (async () => {
        let response;
        for (let attempt = 0; attempt < 2; attempt++) {   // a server error is tried once more
          try { response = await fetchFn(`${base}data/${path}`); } catch (e) { throw new IdxError("unreachable", `The Archives index could not be reached (${e.message}).`); }
          if (response.status < 500) break;
        }
        if (!response.ok) throw new IdxError("unreachable", `The Archives index could not be reached (${path}: HTTP ${response.status}).`);
        return kind === "gz" ? gunzipJson(response) : response.json();
      })();
      p.catch(() => cache.delete(path));   // a failed file is fetched again next time
      cache.set(path, p);
    }
    return cache.get(path);
  };
  const optional = (path) => get(path).catch(() => ({}));

  async function manifest() {
    const m = await get("names/index.json");
    if (!m.keys) m.keys = Object.keys(m.shards ?? {});
    return m;
  }
  let catalogueP = null;
  /** { source, generatedAt, counties: [{ name, prefix }], byId: Map(id → register) }; register = { id, county, call, title, years, y0, y1, level } */
  function catalogue() {
    if (!catalogueP) {
      catalogueP = get("catalogue.json").then((c) => {
        const byId = new Map();
        for (const [ci, id, call, title, years, level] of c.rows) {
          const [y0, y1] = yearsOf(years);
          byId.set(id, { id, county: c.counties[ci]?.name ?? "", prefix: c.counties[ci]?.prefix ?? "", call, title, years, y0, y1, level: c.levels?.[level] ?? "" });
        }
        return { source: c.source || ARCHIVES_SITE, generatedAt: c.generated_at, counties: c.counties.map(({ name, prefix }) => ({ name, prefix })), byId };
      });
      catalogueP.catch(() => { catalogueP = null; });
    }
    return catalogueP;
  }

  /** Rows as stored → entries: { registerId, name, place, event, date, year, act, page, image, sortDate, eventCode, kind, register } */
  async function complete(rows) {
    const [cat, prefixes] = await Promise.all([catalogue(), optional("names/prefixes.json")]);
    return rows.filter((r) => Array.isArray(r) && r.length >= 9).map((r) => {
      const register = cat.byId.get(r[0]) ?? null;
      const prefix = prefixes[r[0]];
      const image = prefix && String(r[8]).startsWith("~") ? prefix + String(r[8]).slice(1) : r[8];
      const code = eventCode(r[3], r[6], register?.title || "");
      return {
        registerId: r[0], name: r[1], place: r[2], event: r[3], date: r[4], year: r[5], act: r[6], page: r[7], image,
        sortDate: normalizeDate(r[4], r[5]), eventCode: code, kind: eventKindOf(r[3], code), register,
      };
    });
  }

  /**
   * Search like IDX Finder's Names tab: every name word (spelling variants merged), the place words, and the filters.
   * Fetches the shards of the rarest name word, or (place only) the registers whose place index has every word.
   * @param {{ name?, place?, county?: string | string[], event?: "b"|"m"|"d"|"", yearFrom?, yearTo?, limit? }} q
   *   county: one county, several (an array, or names joined by "|": a person born in one and died in another)
   * @returns {Promise<{ entries, total, more: number, generatedAt, privacyCutoffYear, downloaded: number }>}
   */
  async function search({ name = "", place = "", county = "", event = "", yearFrom = null, yearTo = null, limit = 500 } = {}) {
    const m = await manifest();
    const min = m.min_token ?? 3;
    const counties = [].concat(county ?? []).flatMap((c) => String(c).split("|")).map((c) => c.trim()).filter(Boolean);
    const inCounty = (name) => !counties.length || counties.includes(name);
    const nameKeys = [...new Set(words(name))].map(variantKey), placeKeys = [...new Set(words(place))].map(variantKey);
    // the settlement's other names (places.json: Ploiești, Ploești; Abrud, Abrudbánya): an entry may be under any
    // (polish, 2026-12-18); each name is a set of words that must all match
    // (an other name counts only in the settlement's own county: old names such as Altenburg or Napoca are shared)
    const { names: altNames, counties: placeCounties } = placeKeys.length ? await settlement(place) : { names: [], counties: new Set() };
    const typed = placeKeys.join(" ");
    const placeSets = [placeKeys, ...altNames.slice(1).map((n) => [...new Set(words(n))].map(variantKey))]
      .filter((ks, i, all) => ks.length && all.findIndex((x) => x.join(" ") === ks.join(" ")) === i);
    const fitsSet = (ks, county) => ks.join(" ") === typed || placeCounties.has(county);
    const inPlace = (text, county) => placeSets.some((ks) => fitsSet(ks, county) && matchesWords(text, ks));
    const usableNames = nameKeys.filter((k) => k.length >= min), usablePlaces = placeKeys.filter((k) => k.length >= min);
    if (!usableNames.length && !usablePlaces.length) throw new IdxError("short", `Type a name or a place of at least ${min} letters.`);
    let rows = [], downloaded = 0, more = 0;
    if (usableNames.length) {
      let best = null;
      for (const k of usableNames) {
        const keys = shardsFor(m.keys, k), bytes = keys.reduce((s, x) => s + (m.shards[x]?.[1] ?? 0), 0);
        if (!best || bytes < best.bytes) best = { k, keys, bytes };
      }
      if (best.bytes > MAX_DOWNLOAD) throw new IdxError("tooCommon", `“${best.k}” is too common to search alone (${(best.bytes / 1e6).toFixed(0)} MB); add another name word.`);
      downloaded = best.bytes;
      rows = (await Promise.all(best.keys.map((k) => get(`names/n/${k}.gz`, "gz")))).flat();
    } else {
      const cat = await catalogue();
      // the registers whose place index has every word of one of the names
      const found = new Set();
      for (const ks of placeSets) {
        let one = null;
        for (const k of ks.filter((x) => x.length >= min)) {
          const prefix = k.slice(0, min), hit = new Set();
          for (const p of Object.keys(m.places ?? {}).filter((p) => p.startsWith(prefix) || prefix.startsWith(p))) {
            const table = await get(`names/p/${p}.gz`, "gz");
            for (const [placeKey, refs] of Object.entries(table)) if (placeKey.startsWith(k)) for (const [rid] of refs) hit.add(rid);
          }
          one = one === null ? hit : new Set([...one].filter((r) => hit.has(r)));
        }
        for (const r of one ?? []) if (fitsSet(ks, cat.byId.get(r)?.county)) found.add(r);
      }
      const fits = (rid) => {
        const reg = cat.byId.get(rid);
        if (!reg) return !counties.length;
        return inCounty(reg.county) && !(yearFrom && reg.y1 && reg.y1 < yearFrom) && !(yearTo && reg.y0 && reg.y0 > yearTo);
      };
      const rids = [...found].filter(fits).sort((a, b) => (cat.byId.get(a)?.y0 ?? 9999) - (cat.byId.get(b)?.y0 ?? 9999) || a - b);
      more = Math.max(0, rids.length - MAX_REGISTERS);
      const first = rids.slice(0, MAX_REGISTERS).filter((r) => m.registers?.[r] != null);
      rows = (await Promise.all(first.map((r) => get(`names/r/${r}.gz`, "gz")))).flat();
    }
    const entries = (await complete(rows)).filter((e) => {
      if (nameKeys.length && !matchesWords(e.name, nameKeys)) return false;
      if (placeKeys.length && !inPlace(e.place, e.register?.county)) return false;
      if (counties.length && !inCounty(e.register?.county)) return false;
      if (event && e.kind !== event) return false;
      const y = Number(String(e.sortDate).slice(0, 4)) || null;
      const [y0, y1] = y ? [y, y] : [e.register?.y0 ?? null, e.register?.y1 ?? null];
      if (yearFrom && y1 && y1 < yearFrom) return false;
      if (yearTo && y0 && y0 > yearTo) return false;
      return true;
    });
    const seen = new Set();
    const unique = entries.filter((e) => { const k = entryKey(e); if (seen.has(k)) return false; seen.add(k); return true; });
    unique.sort((a, b) => (a.sortDate || "9999").localeCompare(b.sortDate || "9999") || a.name.localeCompare(b.name));
    return { entries: unique.slice(0, limit), total: unique.length, more, generatedAt: m.generated_at, privacyCutoffYear: m.privacy_cutoff_year ?? null, downloaded,
      placeNames: altNames.length > 1 ? altNames : [] };
  }

  /**
   * What searching these names would download (before asking): the shards of each name's rarest word, each shard
   * counted once (a shard fetched for one name serves the next). Reads the manifest only.
   * @returns {Promise<{ files: number, bytes: number, searchable: number, skipped: number }>}
   */
  async function estimate(names) {
    const m = await manifest();
    const min = m.min_token ?? 3;
    const keys = new Set();
    let searchable = 0, skipped = 0;
    for (const name of names) {
      let best = null;
      for (const k of [...new Set(words(name))].map(variantKey).filter((x) => x.length >= min)) {
        const ks = shardsFor(m.keys, k), bytes = ks.reduce((s, x) => s + (m.shards[x]?.[1] ?? 0), 0);
        if (!best || bytes < best.bytes) best = { keys: ks, bytes };
      }
      if (!best || best.bytes > MAX_DOWNLOAD) { skipped++; continue; }
      searchable++;
      for (const k of best.keys) keys.add(k);
    }
    return { files: keys.size, bytes: [...keys].reduce((s, k) => s + (m.shards[k]?.[1] ?? 0), 0), searchable, skipped };
  }

  /** The Archives' viewer link for the entry's image (the right scanned batch and page), or null when unknown. */
  async function imageLink(entry) {
    const starts = (await optional("names/batches.json"))[entry.registerId];
    const mm = /_(\d+)\D*$/.exec(entry.image || "");
    const hit = mm && starts ? imagePage(starts, Number(mm[1])) : null;
    if (!hit) return null;
    const [index, page] = hit;
    const file = `${ARCHIVES_SITE}/api/media/file?id=${entry.registerId}&type=fisiere&mediaId=${starts[index][0]}`;
    return `${ARCHIVES_SITE}${VIEWER}?file=${encodeURIComponent(file)}#page=${page}`;
  }

  let placesP = null;
  const placesList = async () => {
    if (!placesP) { placesP = get("places.json"); placesP.catch(() => { placesP = null; }); }
    return (await placesP.catch(() => ({}))).places ?? [];
  };
  /**
   * The names a settlement is known by (places.json, from Wikidata: the Romanian name and those in other languages),
   * for every settlement called `text`; `text` first. Just [text] when none is known or the list cannot be read.
   */
  async function settlement(text) {
    const key = words(text).join(" ");
    const out = [String(text).trim()], counties = new Set();
    if (!key) return { names: out, counties };
    const seen = new Set([key]);
    for (const [, ro, county, other] of await placesList()) {
      const all = [ro, ...Object.values(other ?? {}).flat()].filter(Boolean);
      if (!all.some((n) => words(n).join(" ") === key)) continue;
      if (county) counties.add(county);
      for (const n of all) { const k = words(n).join(" "); if (k && !seen.has(k)) { seen.add(k); out.push(n); } }
    }
    return { names: out, counties };
  }
  const placeNames = async (text) => (await settlement(text)).names;
  /** The county of a settlement named so (IDX Finder's places.json, from Wikidata), when every match agrees; else "". */
  async function countyOfPlace(text) {
    const key = words(text).join(" ");
    if (!key) return "";
    const places = await placesList();
    const counties = new Set();
    for (const [, ro, county, other] of places) if ([ro, ...Object.values(other ?? {}).flat()].some((n) => words(n).join(" ") === key)) counties.add(county);
    return counties.size === 1 ? [...counties][0] : "";
  }

  /**
   * Every row of one register, as entries (part C: saved entries checked against the index); [] when the index has no
   * rows for it now. One file per register (names/r/<id>.gz).
   */
  async function registerRows(registerId) {
    const m = await manifest();
    if (m.registers?.[registerId] == null) return [];
    return complete(await get(`names/r/${registerId}.gz`, "gz"));
  }

  return { manifest, catalogue, search, estimate, imageLink, countyOfPlace, placeNames, registerRows };
}

/** One entry's identity (IDX Finder's de-duplication key). */
export const entryKey = (e) => `${e.registerId}|${e.name}|${e.date}|${e.act}|${e.image}`;

/** The entry as printed, for a citation: "Ion Popa, născut 1866-03-26, Câmpulung, act 12, page 104, image …; register …". */
export function citeEntry(e) {
  const reg = e.register;
  const bits = [e.name, [e.event, e.date || e.year].filter(Boolean).join(" "), e.place, e.act && `act ${e.act}`, e.page && `page ${e.page}`, e.image && `image ${e.image}`].filter(Boolean);
  const where = reg ? `${reg.title || "untitled"}, ${reg.call}, ${reg.county}` : `register ${e.registerId}`;
  return `${bits.join(", ")}. ${where}. ${recordUrl(e.registerId)} (index via Stare Civilă IDX Finder). ${ATTRIBUTION}.`;
}

let shared = null;
/** The session's shared index (the live IDX Finder site). */
export function idxIndex() { return shared ?? (shared = createIdxIndex()); }
