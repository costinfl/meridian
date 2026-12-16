import { useEffect, useState } from "react";
import { personRecordsFor } from "../conclusions/personRecords.js";

// Records on the person lanes (reviewer's choices, 2026-12-16): read from the evidence library, which is loaded only
// when needed; read again when the persona links or the people's facts change, and when refreshKey changes (App
// passes its page, so coming back from Evidence shows what was linked or attached there).
const EMPTY = {};
export function usePersonRecords({ project, people, storage, enabled = false, refreshKey = null }) {
  const [out, setOut] = useState(EMPTY);
  const ids = people.filter(Boolean).map((p) => p.id);
  const links = project?.personaLinks;
  // what "used" depends on: the facts' assertion ids of the people on the board
  const factsKey = JSON.stringify(people.filter(Boolean).map((p) => [p.id, p.birth?.assertionIds, p.death?.assertionIds,
    ...[...(p.events ?? []), ...(p.periods ?? []), ...(p.groups ?? [])].map((f) => [f.label, f.assertionIds])]));
  useEffect(() => {
    if (!enabled || !storage?.dbGet || !(links ?? []).length || !ids.length) { setOut((o) => (o === EMPTY ? o : EMPTY)); return undefined; }
    let alive = true;
    (async () => {
      const { createEvidenceLibrary } = await import("../evidence/index.js");
      const snap = await createEvidenceLibrary(storage).searchIndex.snapshot();
      if (alive) setOut(personRecordsFor(snap, project, ids));
    })().catch((e) => console.warn("Meridian: person records", e));
    return () => { alive = false; };
  }, [enabled, links, factsKey, ids.join(","), refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}
