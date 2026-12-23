import { useEffect, useState } from "react";
import { snapshotTokenOf } from "../evidence/repositories/searchIndexStore.js";
import { weighIndex, placeAncestorsFor } from "../conclusions/conflicts.js";

// What the conflict checks read (feature review, round 2, 2026-12-23): the confirmed values, indexed once per read of
// the library, and the places above the linked ones. Read again when the project's links or evidence change; the
// comparison itself (weighPerson, openConflicts) is pure and made by who shows it.
const kept = new WeakMap();   // a library read → its index

export async function readWeighing(library, project) {
  const snap = await library.searchIndex.snapshot(), token = snapshotTokenOf(snap);
  const idx = (token && kept.get(token)) || weighIndex(snap);
  if (token) kept.set(token, idx);
  return { idx, ancestors: await placeAncestorsFor(library, idx, project) };
}

/** { idx, ancestors } or null while it is read, or without the evidence layer. */
export function useWeighing(library, project, refreshKey = null) {
  const [out, setOut] = useState(null);
  useEffect(() => {
    if (!library || !project) { setOut(null); return undefined; }
    let alive = true;
    readWeighing(library, project).then((w) => { if (alive) setOut(w); }).catch((e) => console.warn("Meridian: conflicts", e));
    return () => { alive = false; };
  }, [library, project?.personaLinks, project?.conclusionEvidence, project?.settings?.placeLinks, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}
