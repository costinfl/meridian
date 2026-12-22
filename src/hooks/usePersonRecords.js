import { useEffect, useState } from "react";
import { parentLinks } from "../graph/kinship.js";
import { personRecordsFor } from "../conclusions/personRecords.js";

// Records on the person lanes (reviewer's choices, 2026-12-16): read from the evidence library, which is loaded only
// when needed; read again when the persona links or the people's facts change, and when refreshKey changes (App
// passes its page, so coming back from Evidence shows what was linked or attached there).
// returns { [personId]: { marks, waitingMarks, list, waitingList, undated, count } }; `ready` (non-enumerable) is false
// while the library is being read
const EMPTY = {};
const withReady = (map, ready) => Object.defineProperty({ ...map }, "ready", { value: ready, enumerable: false });
export function usePersonRecords({ project, people, storage, enabled = false, refreshKey = null }) {
  const [out, setOut] = useState(() => withReady(EMPTY, true));
  const ids = people.filter(Boolean).map((p) => p.id);
  const links = project?.personaLinks;
  // what "used" depends on: the facts' assertion ids of the people on the board
  const factsKey = JSON.stringify(people.filter(Boolean).map((p) => [p.id, p.birth?.assertionIds, p.death?.assertionIds, p.spouseIds, parentLinks(p),
    ...[...(p.events ?? []), ...(p.periods ?? []), ...(p.groups ?? [])].map((f) => [f.label, f.assertionIds])]));
  useEffect(() => {
    if (!enabled || !storage?.dbGet || !(links ?? []).length || !ids.length) { setOut((o) => (o.ready && !Object.keys(o).length ? o : withReady(EMPTY, true))); return undefined; }
    let alive = true;
    setOut((o) => (o.ready ? withReady(o, false) : o));
    (async () => {
      const { createEvidenceLibrary } = await import("../evidence/index.js");
      const snap = await createEvidenceLibrary(storage).searchIndex.snapshot();
      if (alive) setOut(withReady(personRecordsFor(snap, project, ids), true));
    })().catch((e) => console.warn("Meridian: person records", e));
    return () => { alive = false; };
  }, [enabled, links, factsKey, ids.join(","), refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}
