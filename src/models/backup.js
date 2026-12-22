// The backup reminder (feature review, round 1, 2026-12-22): a project that has changed and whose last bundle is over
// 14 days old, or that never had one, asks for a backup. Kept per project, on this device: { changedAt, exportedAt }.
// What is only shown (who, where, how) is no change, nor is a place the context lanes linked by themselves. Pure.

export const BACKUP_DAYS = 14;
export const backupKey = (projectId) => `backup:${projectId}`;

const VIEW = new Set(["view", "focusPersonId", "relativeIds", "ctxOn", "ctxFilters", "ctxLaneHeights", "ctxSource", "ctxNotablePeople", "evidenceOff", "contextPlaces", "placeLinks", "placeLinkAuto"]);
const chosenLinks = (s) => JSON.stringify(Object.entries(s?.placeLinks ?? {}).filter(([k, v]) => v !== "none" && !s.placeLinkAuto?.[k]).sort());

/** Did the work in the project change (not just what is on the screen)? */
export function workChanged(a, b) {
  if (a === b) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (k !== "updatedAt" && k !== "settings" && a[k] !== b[k]) return true;
  const sa = a.settings ?? {}, sb = b.settings ?? {};
  if (sa === sb) return false;
  for (const k of new Set([...Object.keys(sa), ...Object.keys(sb)])) if (!VIEW.has(k) && sa[k] !== sb[k]) return true;
  return sa.placeLinks !== sb.placeLinks || sa.placeLinkAuto !== sb.placeLinkAuto ? chosenLinks(sa) !== chosenLinks(sb) : false;
}

export function backupDue({ changedAt = null, exportedAt = null } = {}, now = new Date()) {
  if (!changedAt || (exportedAt && exportedAt >= changedAt)) return false;
  return !exportedAt || now - new Date(exportedAt) > BACKUP_DAYS * 86400000;
}
