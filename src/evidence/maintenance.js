// One-time maintenance of derived data in the library (never of evidence values, I1).
// Key version 2 (2026-12-15): folded keys read Romanian Cyrillic and the transitional alphabet as Latin, so stored
// keys of names written that way (persona names, place names, name variants) are computed again once per device.
// The search index has its own schema version and is rebuilt by the indexer.
export const KEY_VERSION = 2;
const SETTING = "evidenceKeyVersion";

/** @returns {Promise<null | { personas, placeNames, variants }>} null when already done */
export async function refreshKeys(library, settings) {
  let done = 0;
  try { done = Number((await settings?.getSetting?.(SETTING)) ?? 0); } catch { /* no settings: run */ }
  if (done >= KEY_VERSION) return null;
  const out = { personas: await library.records.rekeyPersonas(), placeNames: await library.places.rekeyNames(), variants: await library.nameVariants.rekey() };
  try { await settings?.putSetting?.(SETTING, KEY_VERSION); } catch { /* tried again next time */ }
  return out;
}
