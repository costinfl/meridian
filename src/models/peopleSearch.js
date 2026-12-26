// Finding a person by typing (feature review, round 1): part of a name, accents ignored, or a year of birth or death.
import { displayName } from "./project.js";

export const plain = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();

/** The people who fit every word typed (all of them when nothing is), by name. */
export function searchPeople(people, query = "") {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const fits = (p) => {
    const name = plain(`${displayName(p)} ${p.name ?? ""}`), years = [p.birth?.year, p.death?.year].filter((y) => y != null).map(String);
    return words.every((w) => name.includes(w) || (/^\d+$/.test(w) && years.some((y) => y.startsWith(w))));
  };
  return (people ?? []).filter(fits).sort((a, b) => displayName(a).localeCompare(displayName(b)) || (a.birth?.year ?? 0) - (b.birth?.year ?? 0));
}
