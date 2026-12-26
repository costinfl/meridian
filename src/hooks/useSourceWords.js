import { useEffect, useState } from "react";
import { createSource } from "../models/project.js";

/**
 * When a project is opened: what other projects corrected in the works its sources are linked to (one list of
 * sources, 2026-12-26). Only what is newer than the two last agreed; anything else is shown on the Sources page.
 */
export function useSourceWords({ project, storage, enabled, onChange }) {
  const id = project?.id;
  useEffect(() => {
    if (!enabled || !storage?.dbGet || !(project?.sources ?? []).some((s) => s.librarySourceId)) return undefined;
    let alive = true;
    (async () => {
      const [{ createEvidenceLibrary }, { takeOver, worksOf }] = await Promise.all([import("../evidence/index.js"), import("../conclusions/sourceWords.js")]);
      const works = await worksOf(createEvidenceLibrary(storage), project);
      if (alive && takeOver(project, works).project !== project) onChange((prev) => (prev.id === id ? takeOver(prev, works).project : prev));
    })().catch((e) => console.warn("Meridian: sources", e));
    return () => { alive = false; };
  }, [id, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
}

const NONE = [];
/** While a fact is edited: the works this project uses only through its records, ready to cite as sources of the project. */
export function useWorksToCite({ project, storage, enabled }) {
  const [works, setWorks] = useState(NONE);
  useEffect(() => {
    if (!enabled || !storage?.dbGet) { setWorks(NONE); return undefined; }
    let alive = true;
    (async () => {
      const [{ createEvidenceLibrary }, { sourceRows, sourceOfWork }] = await Promise.all([import("../evidence/index.js"), import("../conclusions/sourceList.js")]);
      const library = createEvidenceLibrary(storage), [snapshot, repos] = await Promise.all([library.searchIndex.snapshot(), library.repositories.list()]);
      if (alive) setWorks(sourceRows(project, snapshot, new Map(repos.map((r) => [r.id, r.name]))).filter((r) => !r.source && r.mine).map((r) => sourceOfWork(r, createSource)));
    })().catch((e) => console.warn("Meridian: works to cite", e));
    return () => { alive = false; };
  }, [enabled, storage]); // eslint-disable-line react-hooks/exhaustive-deps
  return works;
}
