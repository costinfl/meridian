// Place links (gazetteer G2): a place as written ("Craiova", "com. Săhăteni") is linked to a gazetteer place by a
// user assertion that supersedes the place assertion, with the same original text and `normalizedValue: { placeId }`.
// Readers (graph, search, matching) take a record's or persona's place from here.

export const PLACE_PROPERTIES = ["event.place", "birth.place", "death.place", "residence"];
export const isPlaceProperty = (property) => PLACE_PROPERTIES.includes(property);
/** The gazetteer place an assertion is linked to, or null. */
export const linkedPlaceId = (a) => (a && isPlaceProperty(a.property) && typeof a.normalizedValue?.placeId === "string" ? a.normalizedValue.placeId : null);

// words before a place name in registers and addresses, dropped when looking a name up ("com. Săhăteni", "Județul Dolj")
export const PLACE_KIND_WORDS = ["com", "comuna", "jud", "judetul", "judet", "oras", "orasul", "municipiul", "mun", "satul", "sat", "targul", "targ", "parohia", "plasa", "plaiul", "catunul", "catun", "cartierul", "mahalaua"];
const PLACE_WORDS = new RegExp(`^(${PLACE_KIND_WORDS.join("|")})\\s+`);
/** A folded place key without its leading kind words ("judetul dolj" → "dolj"); twice, for "com. sat X". */
export const placeNameCore = (key) => { let k = String(key ?? ""); for (let i = 0; i < 2; i++) k = k.replace(PLACE_WORDS, ""); return k.trim(); };
