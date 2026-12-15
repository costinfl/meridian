// Place links (gazetteer G2): a place as written ("Craiova", "com. Săhăteni") is linked to a gazetteer place by a
// user assertion that supersedes the place assertion, with the same original text and `normalizedValue: { placeId }`.
// Readers (graph, search, matching) take a record's or persona's place from here.

export const PLACE_PROPERTIES = ["event.place", "birth.place", "death.place", "residence"];
export const isPlaceProperty = (property) => PLACE_PROPERTIES.includes(property);
/** The gazetteer place an assertion is linked to, or null. */
export const linkedPlaceId = (a) => (a && isPlaceProperty(a.property) && typeof a.normalizedValue?.placeId === "string" ? a.normalizedValue.placeId : null);
