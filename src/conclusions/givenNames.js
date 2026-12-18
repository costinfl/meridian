// Your own given names (PR #46 review, a): names the built-in lists lack, with their sex, for reading the sex of an
// Archives index row (src/resolve/givenNames.js). Kept as a setting on this device, like the GeoNames account.
export const GIVEN_NAMES_SETTING = "ownGivenNames";
const SEXES = ["M", "F"];
const clean = (name) => String(name ?? "").trim().replace(/\s+/g, " ");
const fold = (s) => clean(s).normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();

/** [{ name, sex: "M" | "F" }], sorted by name. */
export async function getOwnGivenNames(storage) {
  try {
    const v = await storage?.getSetting?.(GIVEN_NAMES_SETTING);
    return Array.isArray(v) ? v.filter((x) => x && clean(x.name) && SEXES.includes(x.sex)) : [];
  } catch { return []; }
}

/** Add or change a name (one word; a second entry for the same name replaces the first). */
export async function addOwnGivenName(storage, { name, sex }) {
  const n = clean(name);
  if (!n || /\s/.test(n)) throw new Error("Enter one given name (one word).");
  if (!SEXES.includes(sex)) throw new Error("Choose man or woman.");
  const list = (await getOwnGivenNames(storage)).filter((x) => fold(x.name) !== fold(n));
  list.push({ name: n, sex });
  list.sort((a, b) => a.name.localeCompare(b.name));
  await storage.putSetting(GIVEN_NAMES_SETTING, list);
  return list;
}

export async function removeOwnGivenName(storage, name) {
  const list = (await getOwnGivenNames(storage)).filter((x) => fold(x.name) !== fold(name));
  await storage.putSetting(GIVEN_NAMES_SETTING, list);
  return list;
}
