// Names written small: what the medallions and the person page show without a portrait.

export const initialsOf = (name) => { const w = (name ?? "").replace(/\(.*?\)/g, " ").split(/\s+/).filter((x) => /^\p{L}/u.test(x) && !/^\p{L}\.?$/u.test(x)); return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() || "?"; };


const plain = (name) => (name ?? "").replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
/** The surname somebody was born with, as far as the name says: "Maria Hariton (b. Văleanu)" → Văleanu; "Ion" → null. */
export function surnameOf(name) {
  const born = /\((?:b|n|née|născută?)\.?\s+([^)]+)\)/iu.exec(name ?? "")?.[1]?.trim();
  if (born) return born;
  const w = plain(name).split(" ").filter((x) => /^\p{L}/u.test(x));
  return w.length > 1 ? w[w.length - 1] : null;
}
/** The name without the surname: "Stoian Hariton" → Stoian. */
export function givenOf(name) { const w = plain(name).split(" "); return (w.length > 1 ? w.slice(0, -1) : w).join(" "); }
