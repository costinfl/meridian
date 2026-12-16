// Records read at a place of the Local lane but not linked to it yet (reviewer's choices, 2026-12-16): without a link
// they don't show on the lane (src/context/recordMarks.js), so the chip says how many wait, and Places opens on them.
// A place text counts for a chip when its core ("com. Săhăteni" → "sahateni") is the core of any name of the chip's
// gazetteer place, and of no other chip's place (ambiguous then). Linking stays the researcher's decision (I6).
import { placeKey } from "./residence.js";
import { placeNameCore } from "../evidence/domain/placeLink.js";
import { searchKey } from "../evidence/domain/normalize.js";

/** The cores of a place's names ("Comuna Săhăteni" → "sahateni"). */
export const nameCores = (names) => [...new Set((names ?? []).map((n) => placeNameCore(searchKey(n.name ?? n))).filter(Boolean))];

/**
 * @param groups  collectPlaceTexts(snapshot, null): [{ key, text, occurrences, skipped }]
 * @param chips   [{ key, placeId, names: [core] }]: the Local chips linked to a gazetteer place
 * @returns {{ [chipKey]: { count, keys: string[], texts: string[], recordIds: string[] } }}  count = distinct records not linked
 */
export function unlinkedFor(groups, chips) {
  const owners = new Map();   // core → chip keys whose place carries that name
  for (const c of chips) for (const core of c.names ?? []) { if (!owners.has(core)) owners.set(core, new Set()); owners.get(core).add(c.key); }
  const out = {};
  for (const g of groups ?? []) {
    if (g.skipped) continue;
    const who = owners.get(placeNameCore(placeKey(g.key)));   // as cleanPlaceText (src/gazetteer/linking.js)
    if (!who || who.size !== 1) continue;
    const records = new Set(g.occurrences.filter((o) => o.kind === "record" && !o.placeId && o.recordId).map((o) => o.recordId));
    if (!records.size) continue;
    const [chip] = who;
    const cur = out[chip] ?? (out[chip] = { count: 0, keys: [], texts: [], records: new Set() });
    for (const r of records) cur.records.add(r);
    cur.keys.push(g.key); cur.texts.push(g.text);
  }
  for (const v of Object.values(out)) { v.count = v.records.size; v.recordIds = [...v.records]; delete v.records; }
  return out;
}
