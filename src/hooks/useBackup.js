import { useCallback, useEffect, useRef, useState } from "react";
import { backupDue, backupKey, workChanged } from "../models/backup.js";

/** The backup reminder of the open project (models/backup.js): { due, exportedAt, exported(at) }. */
export function useBackup(storage, project) {
  const [state, setState] = useState(null);   // { id, changedAt, exportedAt }; null until read
  const prev = useRef(null), early = useRef(null);
  const id = project?.id;
  const save = useCallback((s) => { storage?.putSetting?.(backupKey(s.id), { changedAt: s.changedAt, exportedAt: s.exportedAt })?.catch?.(() => {}); return s; }, [storage]);
  useEffect(() => {
    let alive = true;
    setState(null); early.current = null;
    if (id) Promise.resolve(storage?.getSetting?.(backupKey(id))).catch(() => null).then((v) => {
      if (!alive) return;
      const s = { id, changedAt: v?.changedAt ?? null, exportedAt: v?.exportedAt ?? null };
      setState(early.current ? save({ ...s, changedAt: early.current }) : s);
    });
    return () => { alive = false; };
  }, [storage, id, save]);
  useEffect(() => {
    const was = prev.current;
    prev.current = project;
    // the same updatedAt: the project was opened again, not changed
    if (!was || !project || was.id !== project.id || was.updatedAt === project.updatedAt || !workChanged(was, project)) return;
    const at = project.updatedAt ?? new Date().toISOString();
    if (!state) { early.current = at; return; }
    if (state.id === project.id && (!state.changedAt || (state.exportedAt && state.changedAt <= state.exportedAt))) setState(save({ ...state, changedAt: at }));   // the first change since the last bundle is enough
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps
  const exported = useCallback((at) => setState((s) => (s ? save({ ...s, exportedAt: at }) : s)), [save]);
  return { due: !!state && state.id === id && backupDue(state), exportedAt: state?.exportedAt ?? null, exported };
}
