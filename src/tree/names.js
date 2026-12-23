// Names written small: what the medallions and the person page show without a portrait.

export const initialsOf = (name) => { const w = (name ?? "").replace(/\(.*?\)/g, " ").split(/\s+/).filter((x) => /^\p{L}/u.test(x) && !/^\p{L}\.?$/u.test(x)); return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() || "?"; };
