// GeoNames for the gazetteer (G1): small villages that Wikidata lacks. Needs the researcher's own free GeoNames user
// name (Settings & tools; the shared "demo" account is used up). Sends place names and GeoNames ids only. Answers are
// cached on this device like Wikidata's; calls are spaced out.

export const GEONAMES_URL = "https://secure.geonames.org";
export const TTL_DAYS = 30;
export class GeoNamesError extends Error {}

// GeoNames feature codes to gazetteer kinds
export function kindOfFeature(fcl, fcode) {
  if (fcl === "P") return "settlement";
  if (fcode === "PCLI" || fcode === "PCLH" || fcode === "PCL") return "country";
  if (fcode === "ADM1") return "county";
  if (fcode === "ADM2" || fcode === "ADM3") return "commune";
  if (fcl === "A") return "region";
  return "other";
}

export function createGeoNames({ username, fetchImpl = (...a) => fetch(...a), cache = null, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), gapMs = 600 } = {}) {
  if (!String(username ?? "").trim()) throw new GeoNamesError("Set your GeoNames user name in Settings & tools first.");
  let chain = Promise.resolve(), last = 0;
  const queued = (fn) => {
    const run = chain.then(async () => { const w = last + gapMs - now(); if (w > 0) await sleep(w); try { return await fn(); } finally { last = now(); } });
    chain = run.catch(() => {});
    return run;
  };
  async function get(path, params) {
    const qs = new URLSearchParams({ ...params, username: username.trim() }).toString();
    const res = await fetchImpl(`${GEONAMES_URL}/${path}?${qs}`);
    if (!res.ok) throw new GeoNamesError(`GeoNames answered ${res.status}`);
    const body = await res.json();
    if (body?.status?.message) throw new GeoNamesError(`GeoNames: ${body.status.message}`);
    return body;
  }
  async function cached(key, fn) {
    const hit = cache ? await cache.get(key) : null;
    if (hit && now() - hit.at < TTL_DAYS * 86400000) return hit.value;
    const value = await queued(fn);
    if (cache) await cache.set(key, { at: now(), value });
    return value;
  }
  const shape = (g) => ({
    geonameId: String(g.geonameId), name: g.name, adminName1: g.adminName1 ?? "", countryName: g.countryName ?? "", countryCode: g.countryCode ?? "",
    fcl: g.fcl, fcode: g.fcode, kind: kindOfFeature(g.fcl, g.fcode),
    coordinates: g.lat != null && g.lng != null ? { lat: Number(g.lat), lon: Number(g.lng) } : null,
  });
  return {
    /** Places with this name (settlements and administrative areas), Romania first when `country` is not given. */
    search: (text, { country = "" } = {}) => cached(`gn:search:${country}:${String(text).toLowerCase().trim()}`, async () => {
      const body = await get("searchJSON", { q: text, maxRows: "12", lang: "ro", style: "MEDIUM", ...(country ? { country } : {}) });
      return (body.geonames ?? []).filter((g) => g.fcl === "P" || g.fcl === "A").map(shape)
        .sort((a, b) => (b.countryCode === "RO") - (a.countryCode === "RO"));
    }),
    /** A place with its alternate names and its administrative hierarchy (country first, the place itself last). */
    details: (geonameId) => cached(`gn:details:${geonameId}`, async () => {
      const g = await get("getJSON", { geonameId: String(geonameId), lang: "ro" });
      const h = await get("hierarchyJSON", { geonameId: String(geonameId), lang: "ro" });
      const names = [{ name: g.name, language: "" }];
      for (const a of g.alternateNames ?? []) {
        if (!a.name || a.lang === "link" || a.lang === "post" || a.lang === "iata" || a.lang === "icao" || a.lang === "abbr" || a.lang === "wkdt") continue;
        if (!["ro", "hu", "de", "en", "la", ""].includes(a.lang ?? "")) continue;
        if (!names.some((n) => n.name === a.name && n.language === (a.lang ?? ""))) names.push({ name: a.name, language: a.lang ?? "" });
      }
      const chain = (h.geonames ?? []).filter((x) => x.fcode !== "CONT" && x.fcode !== "AREA" && x.name !== "Earth").map(shape);
      return { ...shape(g), names, hierarchy: chain };
    }),
  };
}

// The GeoNames user name lives on this device only (device settings), like the Transkribus user name.
export const GEONAMES_SETTING = "geonamesUsername";
export const getGeoNamesUsername = async (storage) => { try { return String((await storage?.getSetting?.(GEONAMES_SETTING)) ?? ""); } catch { return ""; } };
export const saveGeoNamesUsername = async (storage, name) => {
  const v = String(name ?? "").trim();
  if (v) await storage.putSetting(GEONAMES_SETTING, v); else await storage.deleteSetting?.(GEONAMES_SETTING);
  return v;
};
