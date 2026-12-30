import React, { useState, useRef, useEffect, useMemo, useCallback, Suspense, lazy } from "react";
import { C, hexA, clamp, btnStyle, EVENT_TYPES, eventType, verifiedTick, verifiedBorderStyle, verifiedMarker, VERIFIED_MARK, factRing } from "./theme.js";
import { ringOf, ringLine, weakCitationFacts } from "./conclusions/weakCitations.js";
import { SAMPLE_PEOPLE, SAMPLE_ANNOTATIONS, SAMPLE_ERAS } from "./sampleData.js";
import { LANES } from "./context/lanes.js";
import { useContextLanes } from "./hooks/useContextLanes.js";
import { usePersonRecords } from "./hooks/usePersonRecords.js";
import RecordRow, { usedWords } from "./components/RecordRow.jsx";
import { currentConclusions } from "./conclusions/proofNotes.js";
import { contradictingIds, detachFromProject, detachableIds, detachedEvidenceOf, factOf } from "./conclusions/attachedEvidence.js";
import { ROW, laneLayout, clampHeight } from "./context/laneLayout.js";
import PlacesPanel from "./components/PlacesPanel.jsx";
import PlaceRecords from "./components/PlaceRecords.jsx";
import { currentLinks } from "./conclusions/personaLinks.js";
import { createEvent, createPeriod, createGroup, createAnnotation, createEra, createMediaPin, displayName } from "./models/project.js";
import { mergeGedcomImport } from "./gedcom.js";
import { readGedcomFile, dedupeSources, leftOutLine, isGedcomZip, dropMediaFiles, factsOf, missingMediaCount } from "./gedcomImport.js";
import { formatFactDate, boardYearOf, ageAt, boardStartOf, boardEndOf, formatRange, boardQualifiedSpan } from "./models/factDate.js";
import { layoutEraLabels, ERA_ROW_H } from "./eraLabels.js";
import { deletePerson, sameButView } from "./conclusions/deletePerson.js";
import { createPerson, updatePersonBasics } from "./models/personEdit.js";
import { coupleRef, coupleEvent, couplesToJoin, patchFact, removeFact, setCoupleFact } from "./models/coupleFacts.js";
import { coupleFactId, parentLinks, setAdoptive } from "./models/families.js";
import { evidenceInBundle, exportProjectZip, importProjectBundle } from "./share.js";
import { storage } from "./storage/StorageService.js";
import { useProject } from "./hooks/useProject.js";
import { Modal } from "./components/Modal.jsx";
import { ItemModal } from "./components/ItemModal.jsx";
import GedcomExport, { exportRecordImage } from "./components/GedcomExport.jsx";
import { ProjectManager } from "./components/ProjectManager.jsx";
import { isEvidenceEnabled } from "./evidenceFlag.js";
import { requestPersistence } from "./storage/persistence.js";
import { treeCheck, setTreeChecked } from "./models/treeCheck.js";
import { livingPortraits, withoutLivingPortraits } from "./models/portrait.js";
import ShareBundle from "./components/ShareBundle.jsx";
import ImportPortraits from "./components/ImportPortraits.jsx";
import { exportPortrait } from "./hooks/usePortraits.js";
import { portraitOffers } from "./gedcomPortraits.js";
import { useSourceWords, useWorksToCite } from "./hooks/useSourceWords.js";
import { useBackup } from "./hooks/useBackup.js";
import TreeCheck from "./components/TreeCheck.jsx";
import PeoplePicker from "./components/PeoplePicker.jsx";
import { kinshipLabel } from "./graph/kinship.js";

// Evidence UI is code-split: nothing is downloaded unless the flag is on and the panel is opened.
const EvidencePage = lazy(() => import("./components/evidence/EvidencePage.jsx"));
const SourcesPage = lazy(() => import("./components/SourcesPage.jsx"));   // the one list of sources
const PersonPage = lazy(() => import("./components/PersonPage.jsx"));   // with its parts, when somebody's page is opened
const ReportWindow = lazy(() => import("./components/ReportWindow.jsx"));
const TreePage = lazy(() => import("./components/TreePage.jsx"));   // with the 3D library, only when opened
const PERSON_HASH = "#person=";
const personOfHash = () => { const h = typeof window === "undefined" ? "" : window.location.hash; if (!h.startsWith(PERSON_HASH)) return null; try { return decodeURIComponent(h.slice(PERSON_HASH.length)) || null; } catch { return null; } };
const pageOfHash = () => (typeof window === "undefined" ? "timeline" : personOfHash() ? "person" : { "#evidence": "evidence", "#tree": "tree", "#sources": "sources" }[window.location.hash] ?? "timeline");
// where the person page was opened from: kept with the page's entry in the browser's history, so a reload knows it too
const cameFromOf = () => (typeof window === "undefined" ? null : window.history.state?.cameFrom) ?? { page: "timeline" };

/* Stop a click on an interactive timeline item from starting a board pan/drag. */
const stopPD = (e) => e.stopPropagation();
const ARR_KEY = { event: "events", period: "periods", group: "groups", media: "media" };

/* ============================================================
   MERIDIAN — a family time atlas
   Three areas of synchronized, zoomable swimlanes:
   · CONTEXT (top): local / national / global history
   · FOCUS (middle): the person under study, with the time axis
   · COMPARE (bottom): relatives laid against the same years
   Features: point events, period bars, named groupings,
   research braces (accolades), age crosshair, GEDCOM in/out,
   project organization with multi-media sources.
   ============================================================ */

const HEADER_W = 216;
const AXIS_H = 32;
const FOCUS_H = 152;
const REL_H = 116;
const LIFE_TAIL = 44;

/* ---------------- small helpers ---------------- */

// A range's place on the board (models/factDate.js): x0 at the start of its start day or month, x1 at the end of its
// end day or month; a year alone keeps its old place (reviewer decision, 2026-12-16)
const onBoard = (it) => ({ ...it, x0: boardStartOf(it), x1: boardEndOf(it) });

function packRows(items, gapYears = 1) {
  const rows = [];
  const placed = [];
  [...items].map(onBoard).sort((a, b) => a.x0 - b.x0).forEach((it) => {
    let r = rows.findIndex((end) => end + gapYears <= it.x0);
    if (r === -1) { r = rows.length; rows.push(it.x1); }
    else rows[r] = it.x1;
    placed.push({ ...it, row: r });
  });
  return { placed, rowCount: rows.length };
}

function bracePath(w, h) {
  const m = w / 2, r = Math.min(14, w / 4), ym = h * 0.55;
  return `M0,${h} Q0,${ym} ${r},${ym} L${Math.max(r, m - r)},${ym} Q${m},${ym} ${m},0 Q${m},${ym} ${Math.min(w - r, m + r)},${ym} L${w - r},${ym} Q${w},${ym} ${w},${h}`;
}

function pickStep(ppy) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  for (const s of steps) if (s * ppy >= 76) return s;
  return 500;
}

/* ---------------- lane sub-components ---------------- */

// whether facts without a source get their grey ring (the Legend's switch, PR #56 review, 2026-12-20; on by default)
const NoSourceRing = React.createContext(true);
function useRing() {
  const show = React.useContext(NoSourceRing);
  const of = (f) => { const r = ringOf(f); return r === "none" && !show ? null : r; };
  return { of, line: (f) => (of(f) ? ringLine(f) : "") };
}

function PeriodBar({ p, x, ppy, color, top, onOpen }) {
  const ring = useRing();
  const w = Math.max(2, (p.x1 - p.x0) * ppy);
  const c = p.color || color;
  return (
    <div data-testid="period-bar" onPointerDown={stopPD} onClick={onOpen} title={`${p.label} · ${formatRange(p)}${verifiedTick(p.verified, "suffix")}${p.verified ? " verified" : ""}${ring.line(p) ? ` · ${ring.line(p)}` : ""}`} data-ring={ring.of(p) || undefined} style={{
      ...factRing(ring.of(p)),
      position: "absolute", left: x(p.x0), top, width: w, height: 13, cursor: "pointer",
      background: hexA(c, 0.16), border: `1px ${verifiedBorderStyle(p.verified)} ${hexA(c, 0.6)}`, borderRadius: 3,
      font: "600 9.5px Archivo, sans-serif", color: C.ink, lineHeight: "12px",
      padding: "0 5px", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis",
    }}>{w > 44 ? `${verifiedTick(p.verified)}${p.label}` : ""}</div>
  );
}

/*
 * A qualified date's span behind its marker (PR #48 review, a): about / estimated / calculated, a whisker of ±5 years
 * with end ticks; between, a faint bar over its years; before and after, a tail fading away from the date.
 */
function DateSpan({ fact, x, cy, color }) {
  const span = boardQualifiedSpan(fact);
  if (!span) return null;
  const left = x(span.from), width = Math.max(2, x(span.to) - left);
  const base = { position: "absolute", left, width, zIndex: 2, pointerEvents: "none" };
  if (span.kind === "about") {
    return (
      <div data-testid="date-span" data-kind="about" style={{ ...base, top: cy - 4, height: 8, borderLeft: `1.5px solid ${hexA(color, 0.7)}`, borderRight: `1.5px solid ${hexA(color, 0.7)}` }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 3.25, height: 1.5, background: hexA(color, 0.7) }} />
      </div>
    );
  }
  const fill = span.kind === "between" ? hexA(color, 0.3)
    : `linear-gradient(${span.kind === "before" ? 270 : 90}deg, ${hexA(color, 0.55)}, ${hexA(color, 0)})`;
  return <div data-testid="date-span" data-kind={span.kind} style={{ ...base, top: cy - 4, height: 8, borderRadius: 4, background: fill }} />;
}

// an evidence line for the hover of a fact resting on Archives index entries only (part C)
const INDEX_ONLY_LINE = "Evidence: an Archives index entry only (not the register itself)";
function EventDot({ e, x, color, cy, showLabel, labelRow, onHover, onLeave, onOpen, indexOnly = false }) {
  const ring = useRing();
  const px = x(boardYearOf(e));
  const et = eventType(e.type);
  const c = e.color || et.color || color;
  return (
    <React.Fragment>
      <DateSpan fact={e} x={x} cy={cy - 10} color={c} />
      <div onPointerDown={stopPD} onClick={onOpen} onMouseEnter={(ev) => onHover(ev, [`${et.icon} ${e.label}${verifiedTick(e.verified, "suffix")}`, `${formatFactDate(e)} · ${et.label}`, ...(indexOnly ? [INDEX_ONLY_LINE] : []), ...(ring.line(e) ? [ring.line(e)] : [])])} onMouseLeave={onLeave}
        data-testid="event-dot" data-ring={ring.of(e) || undefined}
        style={{ position: "absolute", left: px - 5, top: cy - 5, width: 10, height: 10, transform: "rotate(45deg)", zIndex: 3, cursor: "pointer", ...verifiedMarker(e.verified, c, { width: 1.8, fill: true, borderAlpha: 0.6 }), ...factRing(ring.of(e)) }} />
      {showLabel && (
        <div style={{ position: "absolute", left: px + 6, top: cy + 7 + labelRow * 13, font: "500 9.5px Archivo, sans-serif", color: C.inkSoft, whiteSpace: "nowrap", zIndex: 2 }}>
          <span style={{ font: "500 9px 'IBM Plex Mono', monospace", color: c, marginRight: 3 }}>{e.year}</span>{e.label}
        </div>
      )}
    </React.Fragment>
  );
}

function MediaPin({ m, x, source, storage, onOpen }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let dead = false, made = null;
    if (source?.blobKey && storage) {
      storage.loadBlob(source.blobKey).then((blob) => {
        if (!dead && blob && (source.type === "image" || blob.type?.startsWith("image/"))) {
          made = URL.createObjectURL(blob); setUrl(made);
        }
      }).catch(() => {});
    }
    return () => { dead = true; if (made) URL.revokeObjectURL(made); };
  }, [source, storage]);
  return (
    <div onPointerDown={stopPD} onClick={onOpen} title={source?.title || m.label || "Media"}
      style={{ position: "absolute", left: x(m.year) - 9, top: 4, width: 18, height: 18, borderRadius: 3, overflow: "hidden", zIndex: 4, cursor: "pointer",
        border: `1.5px solid ${m.color || C.slate}`, background: C.paperHi, display: "flex", alignItems: "center", justifyContent: "center", font: "11px" }}>
      {url ? <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : "❏"}
    </div>
  );
}

function Brace({ a, x, ppy, research, onOpen, onDelete }) {
  const w = Math.max(18, (a.end - a.start) * ppy);
  const c = a.color || C.focus;
  return (
    <div style={{ position: "absolute", left: x(a.start), top: 3, width: w, zIndex: 6 }}>
      <div onPointerDown={stopPD} onClick={onOpen} title={a.note} style={{ font: "italic 500 10px Fraunces, Georgia, serif", color: c, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: Math.max(w, 220), marginBottom: 1, cursor: "pointer" }}>
        ❧ {a.title || a.note}
        {research && (
          <span onPointerDown={stopPD} onClick={(e) => { e.stopPropagation(); onDelete(); }} title="Remove bracket" style={{ cursor: "pointer", marginLeft: 5, color: C.inkSoft, fontStyle: "normal" }}>×</span>
        )}
      </div>
      <svg width={w} height={11} style={{ display: "block", overflow: "visible" }}>
        <path d={bracePath(w, 11)} fill="none" stroke={c} strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function PersonLane({ person, color, height, x, ppy, viewRange, crosshairYear, annotations, sourcesById, storage, research, onOpenItem, onDeleteAnn, onHover, onLeave, records = null, onOpenRecords }) {
  const ring = useRing();
  // records waiting in Matches show only in research mode (review answer b on PR #34)
  const waiting = research ? records?.waitingMarks ?? [] : [];
  const braceZone = 30;
  const lifeY = height - 46;
  const { placed } = useMemo(() => packRows(person.periods || []), [person]);
  const visible = (s, e) => e >= viewRange[0] && s <= viewRange[1];
  const showLabels = ppy >= 4.5;
  // facts with a day or month sit at their date within the year (PR #23 review, b); year-only facts at its start
  const birthAt = person.birth?.year ? boardYearOf(person.birth) : null;
  const lifeEnd = person.death?.year ? boardYearOf(person.death) : new Date().getFullYear();
  const events = useMemo(() => [...(person.events || [])].sort((a, b) => boardYearOf(a) - boardYearOf(b)), [person]);
  const laneKey = "p:" + person.id;
  const open = (kind, item) => onOpenItem({ kind, item, laneKey, laneId: person.id });
  const indexOnly = new Set((records?.indexOnly ?? []).map((f) => f.key));
  const idxLine = (key) => (indexOnly.has(key) ? [INDEX_ONLY_LINE] : []);

  return (
    <React.Fragment>
      {(person.groups || []).map(onBoard).filter((g) => visible(g.x0, g.x1)).map((g) => {
        const gc = g.color || color;
        return (
          <div key={g.id} data-testid="group-band" style={{
            position: "absolute", left: x(g.x0), top: braceZone - 4, width: Math.max(4, (g.x1 - g.x0) * ppy),
            height: height - braceZone - 6, border: `1px dashed ${hexA(gc, 0.5)}`, background: hexA(gc, 0.05), borderRadius: 4, zIndex: 0,
          }}>
            <span onPointerDown={stopPD} onClick={() => open("group", g)} title={`${g.label} · ${formatRange(g)}${ring.line(g) ? ` · ${ring.line(g)}` : ""}`} data-ring={ring.of(g) || undefined} style={{ ...factRing(ring.of(g)), position: "absolute", top: -1, left: 6, font: "700 8.5px Archivo, sans-serif", letterSpacing: ".08em", textTransform: "uppercase", color: hexA(gc, 0.95), background: C.paper, padding: "0 4px", transform: "translateY(-55%)", cursor: "pointer", pointerEvents: "auto" }}>{verifiedTick(g.verified)}{g.label}</span>
          </div>
        );
      })}

      {person.birth?.year && visible(person.birth.year, lifeEnd) && (
        <div title={`${displayName(person)} · ${person.birth.year}–${person.death?.year || "…"}`} style={{
          position: "absolute", left: x(birthAt), top: lifeY, width: Math.max(2, (lifeEnd - birthAt) * ppy), height: 6,
          borderRadius: person.death?.year ? 3 : "3px 0 0 3px", zIndex: 1, background: hexA(color, 0.75),
        }} />
      )}
      {!person.death?.year && person.birth?.year && visible(person.birth.year, lifeEnd) && (
        <div style={{
          position: "absolute", left: x(lifeEnd), top: lifeY, width: LIFE_TAIL, height: 6, borderRadius: "0 3px 3px 0", zIndex: 1,
          background: `linear-gradient(90deg, ${hexA(color, 0.75)}, ${hexA(color, 0)})`,
        }} />
      )}
      {person.birth?.year && <DateSpan fact={person.birth} x={x} cy={lifeY + 13} color={color} />}
      {person.death?.year && <DateSpan fact={person.death} x={x} cy={lifeY + 13} color={color} />}
      {person.birth?.year && (
        <div onPointerDown={stopPD} onClick={() => open("birth", person.birth)} onMouseEnter={(ev) => onHover(ev, [`Born ${formatFactDate(person.birth)}${verifiedTick(person.birth.verified, "suffix")}`, person.birth.place || "", ...idxLine("birth"), ...(ring.line(person.birth) ? [ring.line(person.birth)] : [])])} data-ring={ring.of(person.birth) || undefined} onMouseLeave={onLeave}
          style={{ position: "absolute", left: x(birthAt) - 5, top: lifeY - 2.5, width: 10, height: 10, borderRadius: "50%", zIndex: 3, cursor: "pointer", ...verifiedMarker(person.birth.verified, color, { width: 2 }), ...factRing(ring.of(person.birth)) }} />
      )}
      {person.death?.year && (
        <div onPointerDown={stopPD} onClick={() => open("death", person.death)} onMouseEnter={(ev) => onHover(ev, [`Died ${formatFactDate(person.death)}${verifiedTick(person.death.verified, "suffix")}`, person.death.place || "", ...idxLine("death"), ...(ring.line(person.death) ? [ring.line(person.death)] : [])])} data-ring={ring.of(person.death) || undefined} onMouseLeave={onLeave}
          style={{ position: "absolute", left: x(lifeEnd) - 4, top: lifeY - 2, width: 9, height: 9, zIndex: 3, cursor: "pointer", ...verifiedMarker(person.death.verified, color, { width: 1.5, fill: true }), ...factRing(ring.of(person.death)) }} />
      )}

      {placed.filter((p) => visible(p.x0, p.x1)).map((p) => (
        <PeriodBar key={p.id} p={p} x={x} ppy={ppy} color={color} top={braceZone + 4 + p.row * 17} onOpen={() => open("period", p)} />
      ))}

      {events.filter((e) => visible(e.year, e.year)).map((e, i) => (
        <EventDot key={e.id} e={e} x={x} color={color} cy={lifeY + 3} showLabel={showLabels} labelRow={i % 2} onHover={onHover} onLeave={onLeave} onOpen={() => open("event", e)} indexOnly={indexOnly.has(e.id)} />
      ))}

      {/* the records linked to this person (src/conclusions/personRecords.js): solid when each is evidence for a fact */}
      {(records?.marks ?? []).filter((m) => visible(m.year, m.year)).map((m) => (
        <div key={m.id} data-testid="person-record" role="button" aria-label={`${m.records.length} record${m.records.length === 1 ? "" : "s"} of ${displayName(person)} in ${m.year}${m.used ? "" : ", not all used yet"}`}
          onPointerDown={stopPD} onMouseEnter={(ev) => onHover(ev, personRecordsHover(m))} onMouseLeave={onLeave}
          onClick={(ev) => { ev.stopPropagation(); onLeave(); onOpenRecords?.(m); }}
          style={{ position: "absolute", left: x(m.year) - 3.5, top: lifeY - 13, width: 7, height: 7, boxSizing: "border-box", border: `1.5px solid ${color}`, background: m.used ? color : C.paperHi, zIndex: 3, cursor: "pointer" }} />
      ))}

      {waiting.filter((m) => visible(m.year, m.year)).map((m) => (
        <div key={m.id} data-testid="person-record-waiting" role="button" aria-label={`${m.records.length} record${m.records.length === 1 ? "" : "s"} waiting in Matches for ${displayName(person)} in ${m.year}`}
          onPointerDown={stopPD} onMouseEnter={(ev) => onHover(ev, personRecordsHover(m))} onMouseLeave={onLeave}
          onClick={(ev) => { ev.stopPropagation(); onLeave(); onOpenRecords?.(m); }}
          style={{ position: "absolute", left: x(m.year) - 3.5, top: lifeY - 13 - ((records?.marks ?? []).some((a) => a.year === m.year) ? 9 : 0), width: 7, height: 7, boxSizing: "border-box", border: `1.5px dotted ${color}`, background: "transparent", opacity: 0.6, zIndex: 3, cursor: "pointer" }} />
      ))}

      {(person.media || []).filter((m) => visible(m.year, m.year)).map((m) => (
        <MediaPin key={m.id} m={m} x={x} source={sourcesById[m.sourceId]} storage={storage} onOpen={() => open("media", m)} />
      ))}

      {annotations.filter((a) => visible(a.start, a.end)).map((a) => (
        <Brace key={a.id} a={a} x={x} ppy={ppy} research={research}
          onOpen={() => onOpenItem({ kind: "annotation", item: a, laneKey: a.laneKey, laneId: person.id })}
          onDelete={() => onDeleteAnn(a.id)} />
      ))}

      {crosshairYear != null && birthAt != null && crosshairYear >= birthAt && crosshairYear <= lifeEnd && (
        <div style={{ position: "absolute", left: x(crosshairYear) + 7, top: lifeY - 22, background: C.ink, color: C.paperHi, font: "500 10px 'IBM Plex Mono', monospace", padding: "1px 5px", borderRadius: 2, zIndex: 8, pointerEvents: "none" }}>
          {ageAt(person.birth, crosshairYear)}
        </div>
      )}
    </React.Fragment>
  );
}

// The bottom edge of a context lane: drag to resize (whole rows), ↑/↓ by a row, double-click for automatic.
function LaneResizer({ label, height, auto, onChange, onReset }) {
  const [drag, setDrag] = useState(null);   // { y0, h0, h } while dragging
  const shown = drag?.h ?? height;
  return (
    <div role="separator" aria-orientation="horizontal" aria-label={`Height of the ${label} lane`} aria-valuenow={shown} tabIndex={0}
      data-testid={`ctx-resize-${label.toLowerCase()}`}
      title={`Drag to resize${auto ? "" : " · double-click: automatic height"}`}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture?.(e.pointerId); setDrag({ y0: e.clientY, h0: height, h: height }); }}
      onPointerMove={(e) => { if (drag) setDrag({ ...drag, h: clampHeight(drag.h0 + e.clientY - drag.y0) }); }}
      onPointerUp={(e) => { if (!drag) return; const h = clampHeight(drag.h0 + e.clientY - drag.y0); setDrag(null); if (h !== height || auto) onChange(h); }}
      onDoubleClick={onReset}
      onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); onChange(clampHeight(height + (e.key === "ArrowDown" ? ROW : -ROW))); } }}
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 6, cursor: "row-resize", zIndex: 12, background: drag ? hexA(C.slate, 0.25) : "transparent" }} />
  );
}

function ContextLane({ lane, layout, x, ppy, viewRange, onHover, onLeave, onOpenOwn, onOpenRecords }) {
  const H = layout.height;
  // items come computed from the board (src/context/lanes.js): each with its opacity (there then / not / chip off);
  // your own context events are drawn in the focus colour and open in the editor
  const visible = (s, e) => e >= viewRange[0] && s <= viewRange[1];
  const showLabels = ppy >= 3.4;
  const points = lane.items.filter((i) => !(i.end && i.end > i.year));
  // labels only where they fit: your own events first, then the most notable (Wikidata sitelinks), then the rest;
  // a label that would overlap one already placed is left out (its dot stays, the label shows on hover)
  // your records (src/context/recordMarks.js) come right after your own events
  const isRecords = (e) => e.kind === "records";
  const labelOf = (e) => (isRecords(e) ? `${e.label} · your records` : e.label);
  const labelled = useMemo(() => {
    if (!showLabels) return new Set();
    const order = points.filter((e) => visible(e.year, e.year) && e.opacity > 0.2)
      .sort((a, b) => (b.own ? 1 : 0) - (a.own ? 1 : 0) || (isRecords(b) ? 1 : 0) - (isRecords(a) ? 1 : 0) || (b.opacity - a.opacity) || (b.links ?? (b.source === "builtin" ? 50 : 0)) - (a.links ?? (a.source === "builtin" ? 50 : 0)));
    const taken = [];
    const out = new Set();
    for (const e of order) {
      const x0 = x(e.year) + 6, x1 = x0 + 24 + labelOf(e).length * 4.6;
      if (taken.some(([a, b]) => x0 < b + 6 && a < x1 + 6)) continue;
      taken.push([x0, x1]); out.add(e.id);
    }
    return out;
  }, [points, x, showLabels, viewRange[0], viewRange[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const placed = layout.shown;   // periods in the rows that fit; the others are counted in "+N more"
  const tone = (it) => (it.own ? C.focus : C.slate);
  const open = (it) => (it.own && onOpenOwn ? (e) => { e.stopPropagation(); onOpenOwn(it); } : undefined);
  return (
    <React.Fragment>
      {placed.filter((p) => visible(p.start, p.end)).map((p) => (
        <div key={"p" + p.id} title={`${p.label} · ${p.start}–${p.end}${p.chipLabel ? ` · ${p.chipLabel}` : ""}`} onPointerDown={p.own ? stopPD : undefined} onClick={open(p)} style={{
          position: "absolute", left: x(p.start), top: 6 + p.row * 15, width: Math.max(2, (p.end - p.start) * ppy), height: 12,
          background: hexA(tone(p), 0.18), borderLeft: `2px solid ${tone(p)}`, borderRight: `2px solid ${tone(p)}`,
          font: "600 9px Archivo, sans-serif", color: C.inkSoft, lineHeight: "12px", padding: "0 4px", cursor: p.own ? "pointer" : "default",
          overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", opacity: p.opacity, pointerEvents: p.own ? "auto" : undefined,
        }}>{(p.end - p.start) * ppy > 50 ? p.label : ""}</div>
      ))}
      {points.filter((e) => visible(e.year, e.year)).map((e) => (
        <React.Fragment key={"e" + e.id}>
          {isRecords(e) ? (
            <div data-testid="ctx-records" role="button" aria-label={`${e.label} in ${e.year}, your records`}
              onMouseEnter={(ev) => onHover(ev, recordsHover(e, lane.chips.find((c) => c.key === e.chip)?.label))} onMouseLeave={onLeave}
              onPointerDown={stopPD} onClick={(ev) => { ev.stopPropagation(); onLeave(); onOpenRecords?.(e, lane.chips.find((c) => c.key === e.chip)?.label ?? e.chip); }}
              style={{ position: "absolute", left: x(e.year) - 4, top: H - 18, width: 8, height: 8, boxSizing: "border-box", border: `1.5px solid ${C.ink}`, background: e.proposed ? C.paperHi : C.ink, opacity: e.opacity, zIndex: 3, cursor: "pointer" }} />
          ) : (
          <div data-testid="ctx-event" onMouseEnter={(ev) => onHover(ev, [e.label, String(e.year), e.source === "wikidata" ? "Wikidata" : e.own ? "your event" : ""])} onMouseLeave={onLeave}
            onPointerDown={e.own ? stopPD : undefined} onClick={open(e)}
            style={{ position: "absolute", left: x(e.year) - 3, top: H - 17, width: 6, height: 6, borderRadius: "50%", background: tone(e), opacity: e.opacity, zIndex: 2, cursor: e.own ? "pointer" : "default" }} />
          )}
          {labelled.has(e.id) && (
            <div style={{ position: "absolute", left: x(e.year) + 6, top: H - 21, font: "500 9px Archivo, sans-serif", color: e.own ? C.focus : C.inkSoft, whiteSpace: "nowrap", opacity: e.opacity, pointerEvents: "none" }}>
              <span style={{ font: "500 8.5px 'IBM Plex Mono', monospace", color: tone(e), marginRight: 3 }}>{e.year}</span>{labelOf(e)}
            </div>
          )}
        </React.Fragment>
      ))}
      {layout.hidden.length > 0 && (
        <div data-testid="ctx-more" onMouseEnter={(ev) => onHover(ev, [`${layout.hidden.length} more period${layout.hidden.length === 1 ? "" : "s"} (make the lane taller to see them)`, ...layout.hidden.map((p) => `${p.label} ${p.start}–${p.end}`).slice(0, 12)])} onMouseLeave={onLeave}
          style={{ position: "absolute", right: 6, top: 2, font: "600 9px Archivo, sans-serif", color: C.inkSoft, background: hexA(C.paperHi, 0.9), border: `1px solid ${C.rule}`, borderRadius: 7, padding: "0 5px", lineHeight: "12px", zIndex: 3 }}>
          +{layout.hidden.length} more
        </div>
      )}
      {lane.empty && !lane.items.length && (
        <div style={{ position: "absolute", left: 12, top: 18, font: "italic 500 11px Fraunces, Georgia, serif", color: C.inkSoft, pointerEvents: "none" }}>
          Add birth places, or places on life events and roles, to see their local history here.
        </div>
      )}
    </React.Fragment>
  );
}

// the hover of a person's records mark: each record, their role in it, and what it is evidence for
function personRecordsHover(m) {
  const lines = m.records.slice(0, 8).map((r) => `${r.kind}${r.role ? ` (as ${r.role})` : ""}${r.fromIndex ? " · from the Archives index" : ""} · ${r.waiting ? "waiting in Matches" : usedWords(r)}`);
  if (m.records.length > 8) lines.push(`… and ${m.records.length - 8} more`);
  return [`${m.year} · ${m.records.length} record${m.records.length === 1 ? "" : "s"} ${m.waiting ? "waiting in Matches (not accepted yet)" : "of this person"}`, ...lines, "click to see them (all of this person's records: Show all records…)"];
}

// the hover of a records mark: what, where, how sure, and some names
function recordsHover(e, place) {
  const names = e.records.flatMap((r) => r.names);
  return [
    `${e.label} · ${e.year}`,
    `your records${place ? ` at ${place}` : ""}${e.proposed ? ` · ${e.proposed} not yet confirmed` : ""}`,
    (() => { const n = e.records.filter((r) => r.residents.length).length; return n ? `${n} because someone in ${n === 1 ? "it" : "them"} lived here` : ""; })(),
    names.length ? `${names.slice(0, 8).join(", ")}${names.length > 8 ? `, … and ${names.length - 8} more` : ""}` : "",
    "click to see them",
  ].filter(Boolean);
}

/* ---------------- main app ---------------- */

export default function App() {
  const {
    projectList, project, isDirty, isLoading,
    openProject, createProject, importProject, deleteProject, renameProject,
    addSource, updateSource,
    setPeople, updatePerson, setAnnotations, setEras, setFocusId, setRelativeIds, setView, setCtxOn, setEvidenceUi, updateProject,
  } = useProject(storage);

  // Derive working state from project (fallbacks keep UI stable during load)
  const people = project?.people ?? SAMPLE_PEOPLE;
  const annotations = project?.annotations ?? SAMPLE_ANNOTATIONS;
  const eras = project?.eras ?? SAMPLE_ERAS;
  const focusId = project?.settings?.focusPersonId ?? people[0]?.id ?? "i1";
  const relativeIds = project?.settings?.relativeIds ?? [];
  const view = project?.settings?.view ?? { left: 1842, ppy: 8 };
  const ctxOn = project?.settings?.ctxOn ?? { local: true, national: true, global: true };
  const sources = project?.sources ?? [];

  // UI-only state (not persisted)
  const [research, setResearch] = useState(false);
  const [trackW, setTrackW] = useState(0);
  const [crosshair, setCrosshair] = useState(null);
  const [tooltip, setTooltip] = useState(null);
  const [draft, setDraft] = useState(null);
  const [itemModal, setItemModal] = useState(null);
  const [recordsModal, setRecordsModal] = useState(null);
  const [placeRecordsKey, setPlaceRecordsKey] = useState(null);   // the Local chip whose records are listed (PR #37)   // { place, item }: your records at a place in one year
  const [evidenceOpen, setEvidenceOpen] = useState(null);   // a page to open when the Evidence page next shows
  const [legendOpen, setLegendOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [gedcomOpen, setGedcomOpen] = useState(false);   // Export GEDCOM with sources (2026-12-19)
  const [addRelOpen, setAddRelOpen] = useState(false);
  const [newPersonName, setNewPersonName] = useState("");
  const [toast, setToast] = useState(null);
  // after a person is deleted: { token, name, before, recheck: "running" | { added } | "failed" | null }. The notice
  // stays until something else changes in the project (a pan or zoom does not count) or it is closed (PR #25 review, a)
  const [undoDelete, setUndoDelete] = useState(null);
  const afterDelete = useRef(null);   // the project as the deletion (and its recheck) left it
  const recheckFor = useRef(null);    // the deletion whose recheck may still be applied (not after its Undo)
  const takeAfter = useRef(false);    // the next project rendered is the one the deletion (or its recheck) made
  const [projectManagerOpen, setProjectManagerOpen] = useState(false);
  const sourcesMemory = useRef({});                   // the Sources page as it was left: { project, key, filters }
  // the Evidence, Tree, Sources and person pages are pages beside the timeline, mirrored in the URL hash (#evidence, #tree, #sources, #person=…) so reload and Back work
  const [page, setPage] = useState(pageOfHash);
  const [pagePersonId, setPagePersonId] = useState(personOfHash);
  const [pageFocus, setPageFocus] = useState(null);   // "records": open the person page on its Records
  const [cameFrom, setCameFrom] = useState(cameFromOf);   // { page, check? }: where Back goes; check: to the list of Check the tree
  const treeMemory = useRef({});                      // the tree as it was left: { project, roots, open, picked, asList }
  useEffect(() => {
    const onHash = () => { const to = pageOfHash(); setPage(to); setPagePersonId(personOfHash()); setCameFrom(cameFromOf()); setPageFocus(null); if (to !== "evidence") setEvidenceOpen(null); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const goTo = (next) => {
    if (next === page) return;
    if (next !== "timeline") { window.location.hash = next; if (next !== "evidence") setEvidenceOpen(null); }
    else { window.history.pushState(null, "", window.location.pathname + window.location.search); setEvidenceOpen(null); }
    setPage(next);
  };
  /** Open somebody's page; from one page to a relative's, Back still goes to where the first was opened from. */
  const openPersonPage = (id, { focus = null, check = false } = {}) => {
    const from = page === "person" ? cameFrom : { page, ...(check ? { check } : {}) };
    if (page !== "person" || pagePersonId !== id) window.history.pushState({ cameFrom: from }, "", `${window.location.pathname}${window.location.search}${PERSON_HASH}${encodeURIComponent(id)}`);
    setCameFrom(from); setPagePersonId(id); setPageFocus(focus); setPage("person");
  };
  const leavePersonPage = () => { const { page: to, check } = cameFrom; goTo(to === "evidence" && !evidenceOn ? "timeline" : to); if (check) setTreeOpen(true); };
  const evidenceOn = isEvidenceEnabled(project);
  const onTimeline = page === "timeline" || (page === "evidence" && !evidenceOn);
  useSourceWords({ project, storage, enabled: evidenceOn, onChange: updateProject });
  const worksToCite = useWorksToCite({ project, storage, enabled: evidenceOn && !!itemModal && itemModal.mode !== "view" });
  const latestProject = useRef(project);
  latestProject.current = project;
  useEffect(() => { if (evidenceOn) requestPersistence(); }, [evidenceOn]);
  // records with values still proposed (records to review, PR #42 review, a): counted when the timeline shows
  const [toReview, setToReview] = useState(0);
  // the grey ring on facts without a source: the Legend's switch, for this device (PR #56 review, 2026-12-20)
  const [noSourceRing, setNoSourceRing] = useState(true);
  useEffect(() => {
    let alive = true;
    Promise.resolve(storage?.getSetting?.("noSourceRing")).then((v) => { if (alive && v === false) setNoSourceRing(false); }).catch(() => {});
    return () => { alive = false; };
  }, [storage]);
  // and the facts on weak citations (PR #56 review, b): counted with them
  const weakFacts = useMemo(() => (evidenceOn ? weakCitationFacts(project).length : 0), [evidenceOn, project]);
  // dates that do not fit together (feature review, round 1): counted with them, listed in their own window
  const [treeOpen, setTreeOpen] = useState(false);
  const tree = useMemo(() => treeCheck({ people: project?.people ?? [], treeChecked: project?.treeChecked }), [project?.people, project?.treeChecked]);
  const backup = useBackup(storage, project);
  useEffect(() => {
    if (!evidenceOn || page !== "timeline" || !storage) return undefined;
    let alive = true;
    import("./evidence/index.js").then((m) => m.recordsToReview(m.createEvidenceLibrary(storage))).then((l) => { if (alive) setToReview(l.length); }).catch(() => {});
    return () => { alive = false; };
  }, [evidenceOn, page, storage]);
  // once per device: stored name keys learn Romanian Cyrillic and the transitional alphabet (src/evidence/maintenance.js)
  useEffect(() => {
    if (isLoading || !evidenceOn) return;
    import("./evidence/index.js").then((m) => m.refreshKeys(m.createEvidenceLibrary(storage), storage)).catch((e) => console.warn("Meridian: key refresh", e));
  }, [isLoading, evidenceOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const contentRef = useRef(null);
  // the timeline area as state too: it unmounts while the Evidence page is shown, and sizing / wheel listeners must
  // attach to the element that is actually mounted (a page opened at #evidence used to leave the width at 0)
  const [contentEl, setContentEl] = useState(null);
  const contentRefCb = useCallback((el) => { contentRef.current = el; setContentEl(el); }, []);
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragRef = useRef(null);
  const fileRef = useRef(null);
  const initRef = useRef(false);

  const byId = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p])), [people]);
  const sourcesById = useMemo(() => Object.fromEntries(sources.map((s) => [s.id, s])), [sources]);
  const focus = byId[focusId] || people[0];
  // how each person is related to the focus person (Phase 8 kinship: today's labels kept, precise ones added)
  const kin = useMemo(() => Object.fromEntries(people.map((p) => [p.id, kinshipLabel(byId, focus, p)])), [people, byId, focus]);
  const relatives = relativeIds.map((id) => byId[id]).filter(Boolean);
  // context lanes from the people on the board: their places, the countries at the time, the world (Wikidata, the
  // built-in sample and your own events)
  const ctx = useContextLanes({ project, people: [focus, ...relatives], storage, updateProject, withRecords: evidenceOn, recordsKey: page });
  const personRecords = usePersonRecords({ project, people: [focus, ...relatives], storage, enabled: evidenceOn, refreshKey: page });
  const openPersonRecords = (p) => (m) => setRecordsModal({ title: `Records of ${displayName(p)} · ${m.year}${m.waiting ? " · waiting in Matches" : ""}`, item: m, person: p });
  // "Use for a fact…" (lane lists and the person page): the fact's editor, its evidence search run for the record's name
  // the person page's Records: any person, also off the board
  // persona → the person of the tree it is accepted for (place lists: names link to their page; PR #37 review, b)
  const personOfPersona = useMemo(() => {
    const m = new Map();
    for (const l of currentLinks(project ?? {})) if (l.status === "accepted") { const p = people.find((q) => q.id === l.personId); if (p) m.set(l.personaId, { id: p.id, name: displayName(p) }); }
    return m;
  }, [project?.personaLinks, people]); // eslint-disable-line react-hooks/exhaustive-deps
  const reviewPlaces = (chip) => { setPlacesOpen(false); setEvidenceOpen({ places: chip.unlinked.keys, placesLabel: chip.label }); goTo("evidence"); };
  const pagePerson = page === "person" ? people.find((q) => q.id === pagePersonId) ?? null : null;
  const pageRecords = usePersonRecords({ project, people: [pagePerson], storage, enabled: evidenceOn && !!pagePerson, refreshKey: page });
  const [pageLibrary, setPageLibrary] = useState(null);   // the evidence library for the person page (associates, names)
  useEffect(() => {
    if (page !== "person" || !evidenceOn || !storage?.dbGet) { setPageLibrary(null); return undefined; }
    let alive = true;
    import("./evidence/index.js").then(({ createEvidenceLibrary }) => alive && setPageLibrary(createEvidenceLibrary(storage))).catch((e) => console.warn("Meridian: person page", e));
    return () => { alive = false; };
  }, [page === "person", evidenceOn, storage]); // eslint-disable-line react-hooks/exhaustive-deps
  const notOnBoard = useMemo(() => people.filter((p) => p.id !== focusId && !relativeIds.includes(p.id)), [people, focusId, relativeIds]);
  const memoryOfTree = () => { if (treeMemory.current.project !== project?.id) treeMemory.current = { project: project?.id, current: {} }; return treeMemory.current; };
  const focusOnTimeline = (id) => { if (id !== focusId) { setFocusId(id); setRelativeIds((r) => r.filter((q) => q !== id)); } goTo("timeline"); };
  const useFactOf = (p, f, query) => openItem({ kind: f.kind, item: f.item, laneKey: "p:" + p.id, laneId: p.id, evidenceQuery: query });
  const ctxLanes = ctx.lanes.filter((l) => ctxOn[l.id]);
  // each lane's height: grows with its overlapping periods, or the height you dragged it to (settings.ctxLaneHeights)
  const ctxLayouts = Object.fromEntries(ctxLanes.map((l) => [l.id, laneLayout(l.items.filter((i) => i.end && i.end > i.year).map((i) => ({ ...i, start: i.year })), project?.settings?.ctxLaneHeights?.[l.id] ?? null)]));
  const [placesOpen, setPlacesOpen] = useState(false);
  const setCtxSetting = (key, value) => updateProject((p) => ({ ...p, settings: { ...p.settings, [key]: typeof value === "function" ? value(p.settings?.[key]) : value } }));
  const toggleChip = (laneId, chip) => setCtxSetting("ctxFilters", (f = {}) => ({ ...f, [laneId]: { ...(f[laneId] ?? {}), [chip]: f[laneId]?.[chip] === false } }));
  const ctxScopes = (laneId) => {
    const l = ctx.lanes.find((x) => x.id === laneId);
    return laneId === "global" ? [{ value: "world", label: "World" }] : [...(l?.chips ?? []).map((c) => ({ value: c.key, label: c.label })), { value: "", label: laneId === "local" ? "no particular place" : "no particular country" }];
  };

  const x = (year) => (year - view.left) * view.ppy;
  const yearAt = (px) => view.left + px / view.ppy;
  const viewRange = [view.left, view.left + trackW / view.ppy];
  const focusLife = focus?.birth?.year ? [focus.birth.year, focus.death?.year || 2026] : null;

  /* sizing — whenever the timeline area mounts (first load, or back from the Evidence page) */
  useEffect(() => {
    const el = contentEl;
    if (!el) return;
    setTrackW(el.clientWidth - HEADER_W);
    const ro = new ResizeObserver(() => setTrackW(el.clientWidth - HEADER_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, [contentEl]);

  /* initial view fit — only when ppy is still default (8) */
  useEffect(() => {
    if (trackW > 0 && project && !initRef.current) {
      initRef.current = true;
      if ((project.settings?.view?.ppy ?? 8) === 8) {
        fitRange(1842, 1996);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackW, project]);

  function fitRange(a, b) {
    const w = contentRef.current ? contentRef.current.clientWidth - HEADER_W : trackW;
    if (w <= 0) return;
    const ppy = clamp(w / (b - a), 0.3, 300);
    setView({ left: a, ppy });
  }
  const fitFocus = () => {
    if (!focus?.birth?.year) return;
    const b = focus.birth.year, d = focus.death?.year || 2026, pad = Math.max(6, (d - b) * 0.12);
    fitRange(b - pad, d + pad);
  };
  const fitAll = () => {
    const ys = people.flatMap((p) => [p.birth?.year, p.death?.year]).filter(Boolean);
    if (ys.length === 0) return;
    fitRange(Math.min(...ys) - 8, Math.max(...ys, 1995) + 8);
  };
  const zoomAt = (mx, factor) => {
    const v = viewRef.current;
    const yr = v.left + mx / v.ppy;
    const ppy = clamp(v.ppy * factor, 0.3, 300);
    setView({ left: yr - mx / ppy, ppy });
  };

  /* wheel zoom (native, non-passive) */
  useEffect(() => {
    const el = contentEl;
    if (!el) return;
    const onWheel = (e) => {
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left - HEADER_W;
      if (mx < 0) return;
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        setView((v) => ({ ...v, left: v.left + e.deltaX / v.ppy }));
      } else {
        zoomAt(mx, Math.exp(-e.deltaY * 0.0016));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentEl]);

  /* pointer: pan / research-drag / crosshair */
  const onPointerDown = (e) => {
    const rect = contentRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left - HEADER_W;
    if (mx < 0 || e.button !== 0) return;
    const laneEl = e.target.closest && e.target.closest("[data-lane]");
    if (research && laneEl) {
      dragRef.current = { kind: "ann", laneKey: laneEl.dataset.lane, startYear: yearAt(mx) };
      setDraft({ laneKey: laneEl.dataset.lane, start: yearAt(mx), end: yearAt(mx) });
    } else {
      dragRef.current = { kind: "pan", startX: e.clientX, startLeft: view.left };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    const rect = contentRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left - HEADER_W;
    if (mx >= 0) setCrosshair({ px: mx, year: yearAt(mx) });
    else setCrosshair(null);
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === "pan") {
      setView((v) => ({ ...v, left: d.startLeft - (e.clientX - d.startX) / v.ppy }));
    } else if (d.kind === "ann") {
      setDraft({ laneKey: d.laneKey, start: Math.min(d.startYear, yearAt(mx)), end: Math.max(d.startYear, yearAt(mx)) });
    }
  };
  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.kind === "ann") {
      const laneKey = d.laneKey;
      const laneIsPerson = laneKey.startsWith("p:");
      const laneId = laneIsPerson ? laneKey.slice(2) : null;
      const ctxLane = laneKey.startsWith("ctx:") ? laneKey.slice(4) : null;
      if (draft && draft.end - draft.start > 0.75) {
        const start = Math.round(draft.start), end = Math.round(draft.end);
        if (ctxLane) setItemModal({ mode: "create", kind: "ctxPeriod", altKind: "era", laneKey, laneId: ctxLane, laneIsPerson: false, scopes: ctxScopes(ctxLane), item: { start, end } });
        else setItemModal({ mode: "create", kind: laneIsPerson ? "group" : "era", laneKey, laneId, laneIsPerson, item: { start, end } });
      } else if (ctxLane) {
        const year = Math.round(d.startYear);
        setItemModal({ mode: "create", kind: "ctxEvent", laneKey, laneId: ctxLane, laneIsPerson: false, scopes: ctxScopes(ctxLane), item: { year, start: year, end: year } });
      } else if (laneIsPerson) {
        // a click on empty person-lane space → new point event at that year
        const year = Math.round(d.startYear);
        setItemModal({ mode: "create", kind: "event", laneKey, laneId, laneIsPerson, item: { year, start: year, end: year } });
      }
    }
    setDraft(null);
  };

  // a marriage or divorce stored on the couple: whose it is, for the editor's title
  const coupleOf = (item, isNew = false) => {
    const ref = coupleRef(item?.id), f = ref && (project?.families ?? []).find((x) => x.id === ref.familyId);
    if (!f) return {};
    const names = [f.partner1Id, f.partner2Id].map((id) => people.find((p) => p.id === id)).filter(Boolean).map(displayName).join(" and ");
    return { couple: { which: ref.which, names, isNew } };
  };
  // from the person page, over which the form opens: any fact, to be edited whatever the mode; a new one; the couple's marriage or divorce
  const editFactOf = (personId, { kind, item }) => setItemModal({ kind, mode: "edit", id: item.id, item, laneKey: "p:" + personId, laneId: personId, laneIsPerson: true, ...coupleOf(item) });
  const newFactOf = (personId) => setItemModal({ kind: "event", mode: "create", item: {}, laneKey: "p:" + personId, laneId: personId, laneIsPerson: true });
  const openCoupleFact = (personId, familyId, which) => {
    const stored = coupleEvent(project, familyId, which, personId);
    const item = stored ?? { id: coupleFactId(familyId, which), familyId, type: which, label: "" };
    setItemModal({ kind: "event", mode: "edit", id: item.id, item, laneKey: "p:" + personId, laneId: personId, laneIsPerson: true, ...coupleOf(item, !stored) });
  };
  // from the person page: the adoption as an event of the child, named after who adopted them
  const addAdoption = (personId) => {
    const p = byId[personId]; if (!p) return;
    const by = parentLinks(p).filter((x) => x.adoptive).map((x) => byId[x.id]).filter(Boolean).map(displayName).join(" and ");
    setItemModal({ kind: "event", mode: "create", item: { label: `Adopted by ${by}`, type: "adoption" }, laneKey: "p:" + personId, laneId: personId, laneIsPerson: true });
  };
  const closeItem = () => { if (itemModal?.returnToTree) setTreeOpen(true); setItemModal(null); };

  // from Check the tree: a fact's editor (whatever the mode: it is opened to be corrected) or a family, then back to the list
  const openTreeFact = ({ personId, kind, itemId }) => {
    const person = people.find((p) => p.id === personId);
    const item = kind === "birth" || kind === "death" ? person?.[kind] : (person?.[ARR_KEY[kind]] ?? []).find((x) => x.id === itemId);
    if (!item) return;
    setTreeOpen(false);
    setItemModal({ kind, mode: "edit", id: item.id, item, laneKey: "p:" + personId, laneId: personId, laneIsPerson: true, ...coupleOf(item), returnToTree: true });
  };

  /* open an existing item: read-only in view mode, editable in research mode */
  const openItem = (descriptor) => setItemModal({
    ...descriptor,
    ...coupleOf(descriptor.item),
    mode: research ? "edit" : "view",
    id: descriptor.item?.id,
    laneIsPerson: descriptor.laneKey ? descriptor.laneKey.startsWith("p:") : false,
  });

  /* a note found by meaning in Search (semantic search, 2026-12-18): back to the timeline, with its item open */
  const openNote = (open) => {
    if (!open) return;
    if (open.kind === "source") { sourcesMemory.current = { project: project?.id, key: open.sourceId }; goTo("sources"); return; }
    goTo("timeline");
    if (open.kind === "era") { const e = (project.eras ?? []).find((x) => x.id === open.itemId); if (e) openItem({ kind: "era", item: e, laneKey: null, laneId: null }); return; }
    if (open.kind === "annotation") {
      const a = (project.annotations ?? []).find((x) => x.id === open.itemId);
      if (a) openItem({ kind: "annotation", item: a, laneKey: a.laneKey, laneId: a.laneKey?.startsWith("p:") ? a.laneKey.slice(2) : null });
      return;
    }
    const person = people.find((p) => p.id === open.personId);
    if (!person) return;
    if (open.kind === "person") { openPersonPage(person.id, open.ref ? { focus: { compare: open.ref } } : {}); return; }   // a conclusion: it is on their page
    const item = open.kind === "birth" || open.kind === "death" ? person[open.kind] : (person[ARR_KEY[open.kind]] ?? []).find((x) => x.id === open.itemId);
    if (item) openItem({ kind: open.kind, item, laneKey: "p:" + person.id, laneId: person.id });
  };

  /* A fact that was converted to evidence stays consistent with it: an edit of its content supersedes the old
     assertion, and "verified <=> its assertions are confirmed" is kept. An edit in the item editor is a user
     decision, applied through the assertion functions (loaded lazily). */
  const syncFactEdit = async ({ laneId, kind, id, values }) => {
    const target = { personId: laneId, kind, factId: factIdOf(kind, id) };
    const before = factOf(project, laneId, kind, target.factId).fact;
    if (!before?.preferredAssertionId) return;
    try {
      const [{ createEvidenceLibrary }, { applyFactEdit }] = await Promise.all([import("./evidence/index.js"), import("./conclusions/legacyFacts.js")]);
      const patch = await applyFactEdit({ library: createEvidenceLibrary(storage), kind, personId: laneId, before, after: { ...before, ...values } });
      if (!patch) return;
      updateProject((prev) => patchFact(prev, target, (f) => ({ ...f, ...patch })));
    } catch (err) {
      console.error("Meridian: could not update the evidence for a fact", err);
      flash("The fact was saved, but its evidence could not be updated — see console.");
    }
  };

  /* P6.T5: attach a confirmed assertion to a fact (a user action; the fact's own values do not change) */
  const attachEvidence = async ({ kind, id, laneId, assertionId, stance = null }) => {
    const [{ createEvidenceLibrary }, { attachAssertionToFact, attachToProject }] = await Promise.all([import("./evidence/index.js"), import("./conclusions/factEvidence.js")]);
    const target = { personId: laneId, kind, factId: kind === "birth" || kind === "death" ? null : id, assertionId, stance };
    await attachAssertionToFact({ library: createEvidenceLibrary(storage), project, ...target });   // checks: confirmed, fact exists
    const judged = stance === "contradicts" ? await judge(target) : (p) => p;
    updateProject((prev) => judged(attachToProject(prev, target)));                                   // applied to the latest project
  };
  // the researcher's word on an attached record, from the fact's editor (conflicts, 2026-12-23). It is kept with the
  // two values, so the question comes back when one of them changes
  const judge = async ({ personId, kind, factId, assertionId, stance }) => {
    const [{ createEvidenceLibrary }, { readWeighing }, { sayStance }] = await Promise.all([import("./evidence/index.js"), import("./hooks/useConflicts.js"), import("./conclusions/conflicts.js")]);
    const w = await readWeighing(createEvidenceLibrary(storage), project);
    return (p) => sayStance(w.idx, p, { personId, kind, factId, assertionId, stance }, { ancestors: w.ancestors });
  };
  const stanceEvidence = async ({ kind, id, laneId, assertionId, stance }) => {
    const judged = await judge({ personId: laneId, kind, factId: factIdOf(kind, id), assertionId, stance });
    updateProject((prev) => judged(prev));
  };
  // detach evidence from a fact (PR #36): the entry is kept, marked detached; assertions and the fact's values untouched
  const factIdOf = (kind, id) => (kind === "birth" || kind === "death" ? null : id);
  const detachEvidence = async ({ kind, id, laneId, assertionIds }) => {
    const target = { personId: laneId, kind, factId: factIdOf(kind, id), assertionIds };
    detachFromProject(project, target);   // checks: the fact exists, the ids were attached with Attach
    updateProject((prev) => detachFromProject(prev, target));
  };
  const evidenceProps = (laneQuery) => ({
    onAttach: attachEvidence, onDetach: detachEvidence, onStance: stanceEvidence,
    contradictingFor: ({ kind, id, laneId }) => contradictingIds(project, laneId, kind, factIdOf(kind, id)),
    onOpenRecord: (open) => { setItemModal(null); setEvidenceOpen(open); goTo("evidence"); },
    detachableFor: ({ kind, id, laneId }) => detachableIds(project, laneId, kind, factIdOf(kind, id)),
    detachedFor: ({ kind, id, laneId }) => detachedEvidenceOf(project, laneId, kind, factIdOf(kind, id)),
    ...laneQuery,
  });
  // a record row's "Detach from Birth": the person's fact (usedFacts entry), and Undo puts them back
  // "Add Birth from this record" (reviewer's choices, 2026-12-16): the click confirms the record's proposed date and
  // place, puts the fact on the person and attaches them; Undo takes the fact off again (the values stay confirmed)
  const addFactFromRecord = async (p, r) => {
    const [{ createEvidenceLibrary }, { addRecordFact, applyRecordFact, undoRecordFact }] = await Promise.all([import("./evidence/index.js"), import("./conclusions/recordFacts.js")]);
    const offer = r.addOffer;
    const factId = offer.familyId ? coupleFactId(offer.familyId, offer.kind) : offer.factKind === "event" ? crypto.randomUUID() : null;
    const before = offer.factKind === "event" ? null : people.find((q) => q.id === p.id)?.[offer.factKind] ?? null;
    await addRecordFact({ library: createEvidenceLibrary(storage), project, personId: p.id, recordId: r.recordId, offer });   // checks, confirms
    updateProject((prev) => applyRecordFact(prev, { personId: p.id, recordId: r.recordId, offer, factId }).project);
    const parts = [offer.date?.month ? formatFactDate({ year: offer.year, ...offer.date }, { both: false }) : String(offer.year), offer.place].filter(Boolean).join(", ");
    return { text: `Added ${offer.label}: ${parts}${offer.familyId ? ", for the couple (on both timelines)" : ""}. The record is attached as its evidence.`,
      undo: () => updateProject((prev) => undoRecordFact(prev, { personId: p.id, factKind: offer.factKind, factId, before, assertionIds: offer.assertionIds })) };
  };
  // relatives from a record (reviewer's choices, 2026-12-17): the click confirms the record's stated relation when still
  // proposed, makes the other record person a new person when they are not linked yet, and sets the relation; Undo
  // takes off exactly that (the relation stays confirmed)
  const addRelativeFromRecord = async (p, r, offer) => {
    const [{ createEvidenceLibrary }, { addRecordRelative, applyRecordRelative, undoRecordRelative }] = await Promise.all([import("./evidence/index.js"), import("./conclusions/recordRelatives.js")]);
    const newId = offer.otherPersonId ? null : `p_${crypto.randomUUID().slice(0, 8)}`;
    await addRecordRelative({ library: createEvidenceLibrary(storage), project, personId: p.id, recordId: r.recordId, offer, newId });   // checks, confirms
    let done = null;
    updateProject((prev) => { const out = applyRecordRelative(prev, { personId: p.id, recordId: r.recordId, offer, newId }); done = out.done; return out.project; });
    const who = displayName(p);
    return { text: `Added ${offer.otherName} as ${who}'s ${offer.word}.${offer.otherPersonId ? "" : " New person made from the record and linked to it."}`,
      undoneText: `Undone.${offer.needsConfirm ? " The record's relation stays confirmed." : ""}`,
      undo: () => { if (done) updateProject((prev) => undoRecordRelative(prev, done)); } };
  };
  // the record's bride is the wife already on the timeline (PR #39 review, a): her record person is linked to her
  const linkSameFromRecord = async (n, to) => {
    const { linkRecordPerson, undoRecordLink } = await import("./conclusions/recordRelatives.js");
    linkRecordPerson(project, { personaId: n.otherPersonaId, personId: to.personId });   // checks
    let done = null;
    updateProject((prev) => { const out = linkRecordPerson(prev, { personaId: n.otherPersonaId, personId: to.personId }); done = out.done; return out.project; });
    return { text: `Linked: ${n.otherName} in this record is ${to.name}.`, undo: () => { if (done) updateProject((prev) => undoRecordLink(prev, done)); } };
  };
  const detachUsedFact = (p, uf) => detachEvidence({ kind: uf.kind, id: uf.factId, laneId: p.id, assertionIds: uf.assertionIds });
  const undoUsedFact = async (p, uf) => { for (const assertionId of uf.assertionIds) await attachEvidence({ kind: uf.kind, id: uf.factId, laneId: p.id, assertionId }); };

  const saveItem = ({ kind, mode, id, laneKey, laneId, values }) => {
    // a work cited for the first time becomes a source of the project
    const cited = new Set([values.sourceId, ...(values.citations ?? []).map((c) => c.sourceId)]), fresh = worksToCite.filter((s) => cited.has(s.id));
    if (fresh.length) updateProject((prev) => ({ ...prev, sources: [...prev.sources, ...fresh.filter((s) => !prev.sources.some((x) => x.id === s.id))] }));
    if (mode === "edit" && (kind === "birth" || kind === "death" || ["event", "period", "group"].includes(kind))) {
      syncFactEdit({ laneId, kind, id, values });
    }
    const ref = coupleRef(id);
    if (ref) {
      updateProject((prev) => setCoupleFact(prev, ref.familyId, ref.which, { ...((prev.families ?? []).find((f) => f.id === ref.familyId)?.[ref.which] ?? {}), ...values }));
    } else if (kind === "birth" || kind === "death") {
      updatePerson(laneId, (p) => ({ ...p, [kind]: { ...p[kind], ...values } }));
    } else if (kind === "ctxEvent" || kind === "ctxPeriod") {
      const item = { lane: laneId, chip: values.chip || null, label: values.label, note: values.note ?? "", year: kind === "ctxEvent" ? values.year : values.start, end: kind === "ctxPeriod" ? values.end : null };
      updateProject((p) => ({ ...p, contextEvents: mode === "edit"
        ? (p.contextEvents ?? []).map((x) => (x.id === id ? { ...x, ...item } : x))
        : [...(p.contextEvents ?? []), { id: crypto.randomUUID(), ...item }] }));
    } else if (kind === "era") {
      if (mode === "edit") setEras((es) => es.map((x) => (x.id === id ? { ...x, ...values } : x)));
      else setEras((es) => [...es, createEra(values)]);
    } else if (kind === "annotation") {
      if (mode === "edit") setAnnotations((as) => as.map((x) => (x.id === id ? { ...x, ...values } : x)));
      else setAnnotations((as) => [...as, createAnnotation({ laneKey, ...values })]);
    } else {
      const arrKey = ARR_KEY[kind];
      const factory = { event: createEvent, period: createPeriod, group: createGroup, media: createMediaPin }[kind];
      updatePerson(laneId, (p) => {
        const arr = p[arrKey] ?? [];
        return mode === "edit"
          ? { ...p, [arrKey]: arr.map((x) => (x.id === id ? { ...x, ...values } : x)) }
          : { ...p, [arrKey]: [...arr, factory(values)] };
      });
    }
    closeItem();
  };

  /* delete a person (a user action): the project before is kept for Undo. When record links were freed, Matches is
     rechecked in full at once (local, no cost), so those record people are proposed for others (PR #25 review, b). */
  const removePerson = (personId) => {
    const { summary, project: after } = deletePerson(project, personId, { decidedBy: "user" });   // throws for the last person: shown in the panel
    const before = project;
    const token = crypto.randomUUID();
    const recheck = evidenceOn && summary.linked + summary.proposed > 0;
    updateProject((prev) => (prev === project ? after : deletePerson(prev, personId, { decidedBy: "user" }).project));
    takeAfter.current = true;
    if (page === "person") goTo(cameFrom.page === "evidence" && !evidenceOn ? "timeline" : cameFrom.page);
    recheckFor.current = token;
    setUndoDelete({ token, name: summary.name, before, recheck: recheck ? "running" : null });
    if (recheck) recheckMatches(token, after);
  };
  const recheckMatches = async (token, after) => {
    try {
      const [{ createEvidenceLibrary }, { runMatching }] = await Promise.all([import("./evidence/index.js"), import("./workers/resolveClient.js")]);
      const { apply } = await runMatching({ library: createEvidenceLibrary(storage), project: after, full: true });
      if (recheckFor.current !== token) return;                    // undone meanwhile: not applied
      const untouched = afterDelete.current && sameButView(latestProject.current, afterDelete.current);
      updateProject((latest) => apply(latest).project);
      if (untouched) takeAfter.current = true;                     // the recheck does not close the notice
      setUndoDelete((u) => (u?.token === token ? { ...u, recheck: { added: apply(after).added } } : u));
    } catch (err) {
      console.error("Meridian: could not recheck Matches after a deletion", err);
      setUndoDelete((u) => (u?.token === token ? { ...u, recheck: "failed" } : u));
    }
  };
  const undoRemovePerson = () => {
    if (!undoDelete) return;
    const { before } = undoDelete;
    // the project as it was, keeping where the board is now (a pan or zoom since is not undone)
    updateProject((prev) => ({ ...before, settings: { ...before.settings, view: prev.settings?.view ?? before.settings?.view } }));
    recheckFor.current = null;
    setUndoDelete(null);
  };
  // the notice goes once something else changes in the project
  useEffect(() => {
    if (takeAfter.current) { afterDelete.current = project; takeAfter.current = false; return; }
    if (undoDelete && afterDelete.current && !sameButView(project, afterDelete.current)) setUndoDelete(null);
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps

  const deleteItem = ({ kind, id, laneId }) => {
    if (kind === "ctxEvent" || kind === "ctxPeriod") updateProject((p) => ({ ...p, contextEvents: (p.contextEvents ?? []).filter((x) => x.id !== id) }));
    else if (kind === "era") setEras((es) => es.filter((x) => x.id !== id));
    else if (kind === "annotation") setAnnotations((as) => as.filter((x) => x.id !== id));
    else updateProject((p) => removeFact(p, { personId: laneId, arrayKey: ARR_KEY[kind], factId: id }));
    closeItem();
  };

  const showTip = (e, lines) => setTooltip({ x: e.clientX, y: e.clientY, lines: lines.filter(Boolean) });
  const hideTip = () => setTooltip(null);
  const flash = (msg, ms = 3500) => { setToast(msg); setTimeout(() => setToast((t) => (t === msg ? null : t)), ms); };

  /* export / import */
  const downloadBlob = (blob, filename) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const safeProjectName = (project?.name ?? "family-atlas").replace(/[^a-zA-Z0-9._-]+/g, "-");


  // GEDCOM: a dialog for the version and the page images; with the evidence layer, facts and linked records cite
  // their records (confirmed values and accepted links only)
  // the printable report (2026-12-26): about whom, or null while it is closed
  const [reportOn, setReportOn] = useState(null);
  const loadConflicts = async () => { const [{ readWeighing }, { openConflicts }] = await Promise.all([import("./hooks/useConflicts.js"), import("./conclusions/conflicts.js")]); const w = await readWeighing(await evidenceLibrary(), project); return openConflicts(w.idx, project, { ancestors: w.ancestors }); };
  const doExportGedcom = () => { setExportMenuOpen(false); setGedcomOpen(true); };
  const evidenceLibrary = async () => (await import("./evidence/index.js")).createEvidenceLibrary(storage);
  const loadGedcomEvidence = evidenceOn && storage?.dbTransact
    ? async () => (await import("./conclusions/gedcomEvidence.js")).gedcomEvidence(await evidenceLibrary(), project)
    : null;
  const loadGedcomPortrait = ({ source, frame }) => exportPortrait({ storage, source, frame });
  const loadGedcomImage = async (image) => exportRecordImage({ library: await evidenceLibrary(), storage, image });
  // Back up keeps everything, without a question; a bundle to share asks about portraits of living people (2026-12-22)
  const [sharing, setSharing] = useState(null);   // what leaving them out would do, while the question is open
  const askShare = async () => {
    setExportMenuOpen(false);
    if (!livingPortraits(project).length) { doExportZip(); return; }
    try { setSharing(withoutLivingPortraits(project, await evidenceInBundle(project, storage))); }
    catch (err) { console.error("Meridian: bundle export failed", err); flash("Bundle export failed — see console."); }
  };
  const doExportWithout = async ({ project: less }) => {
    setSharing(null);
    try {
      downloadBlob(await exportProjectZip(less, storage), `${safeProjectName}.shared.meridian.zip`);
      flash("Exported Meridian bundle (.zip) — without the portraits of living people. It is not a backup");
    } catch (err) { console.error("Meridian: bundle export failed", err); flash("Bundle export failed — see console."); }
  };
  const doExportZip = async () => {
    try {
      const at = new Date().toISOString();   // what changes while it is written is not in it
      const blob = await exportProjectZip(project, storage);
      downloadBlob(blob, `${safeProjectName}.meridian.zip`);
      storage.putSetting("lastBundleExportAt", at).catch(() => {});
      backup.exported(at);
      flash("Exported Meridian bundle (.zip) — full fidelity");
    } catch (err) {
      console.error("Meridian: bundle export failed", err);
      flash("Bundle export failed — see console.");
    }
    setExportMenuOpen(false);
  };
  const [offered, setOffered] = useState(null);   // pictures of people in the file just imported (PR #62 review, b)
  const doImportFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      if (f.name.toLowerCase().endsWith(".zip")) {
        if (await isGedcomZip(f)) { flash("This is a GEDCOM zip: unzip it and import the .ged inside it."); e.target.value = ""; return; }
        const { project: proj, evidence } = await importProjectBundle(f, storage);
        await importProject(proj);
        initRef.current = false;
        const sum = (o) => Object.values(o ?? {}).reduce((n, x) => n + x, 0);
        const ev = evidence && !evidence.skipped ? ` Evidence: ${sum(evidence.added)} entries added, ${sum(evidence.skipped)} already in your library.` : "";
        flash(`Imported project "${proj.name}".${ev}`);
      } else {
        // 5.5.1 or 7.0, a .ged or a GEDZIP (GEDCOM 7.0 import, 2026-12-19); a source already in the project is reused
        const { parsed } = dedupeSources(await readGedcomFile(f), project?.sources ?? []);
        // a GEDZIP's images: documents in the evidence library, the citations pointing to their pages (PR #54 review, b)
        let images = null;
        const pictures = { ownMedia: parsed.ownMedia ?? [], media: parsed.media ?? [] };   // before their paths are dropped
        parsed.skipped.missingMedia = missingMediaCount(parsed);
        if (parsed.media?.length && evidenceOn && storage?.dbTransact && parsed.people.length) {
          const { importGedcomMedia, browserImageSize } = await import("./gedcomMedia.js");
          images = await importGedcomMedia({ library: await evidenceLibrary(), storage, parsed, sources: [...(project?.sources ?? []), ...parsed.sources], media: parsed.media, imageSize: browserImageSize });
          parsed.skipped.media = images.notRead;
          parsed.sources = parsed.sources.map((s) => ({ ...s, ...(images.sourcePatches.get(s.id) ?? {}) }));
          for (const s of project?.sources ?? []) if (images.sourcePatches.has(s.id) && !s.librarySourceId) updateSource(s.id, images.sourcePatches.get(s.id));
        } else {
          parsed.skipped.media = parsed.media?.length ?? 0;
          dropMediaFiles(parsed);
        }
        delete parsed.media;
        const { people: imp, sources: impSrc } = parsed;
        if (!imp.length) { flash("No individuals found in that file."); }
        else {
          // people and their families (parents, spouses) together; a re-import adds missing families only
          const counts = mergeGedcomImport(project ?? { people, families: [] }, parsed);
          updateProject((prev) => mergeGedcomImport(prev, parsed).project);
          const offers = storage ? portraitOffers({ ...pictures, project: counts.project, idHere: counts.idHere, blobKeys: images?.blobKeys }) : [];
          if (offers.length) setOffered(offers);
          const had = new Set(tree.open.map((f) => f.id));
          const odd = treeCheck(counts.project).open.filter((f) => !had.has(f.id)).length;
          impSrc.forEach((s) => addSource(s));
          const fams = counts.addedFamilies + counts.updatedFamilies;
          const known = imp.length - counts.addedPeople;
          // the citations that show a page, of the people added (a person already here keeps their facts)
          const here = new Set((project?.people ?? people).map((p) => p.id));
          const shown = factsOf({ people: imp.filter((p) => !here.has(p.id)) }).flatMap((f) => f.citations ?? []).filter((c) => c.copyId).length;
          const left = [counts.addedConclusions ? `${counts.addedConclusions} conclusion${counts.addedConclusions === 1 ? "" : "s"} read back.` : "", images && images.added + images.known ? `Images: ${images.added} added to Documents${images.known ? ` (${images.known} already there)` : ""}${shown ? `, ${shown} shown by citations` : ""}.` : "", odd ? `${odd} date${odd === 1 ? "" : "s"} to check: Check the tree.` : "", leftOutLine(parsed.skipped)].filter(Boolean).join(" ");
          flash(`Imported ${counts.addedPeople} people${known ? ` (${known} already here)` : ""}, ${fams} famil${fams === 1 ? "y" : "ies"}${impSrc.length ? ` and ${impSrc.length} source${impSrc.length === 1 ? "" : "s"}` : ""} — add them from "+ relative".${left ? ` ${left}` : ""}`, left ? 10000 : undefined);
        }
      }
    } catch (err) {
      console.error("Meridian: import failed", err);
      flash("Import failed — is the file a valid GEDCOM or Meridian bundle?");
    }
    e.target.value = "";
  };

  /* ticks */
  const ticks = useMemo(() => {
    if (trackW <= 0) return { major: [], minor: [] };
    const step = pickStep(view.ppy);
    const sub = step / 5;
    const right = view.left + trackW / view.ppy;
    const major = [], minor = [];
    for (let y = Math.floor(view.left / step) * step; y <= right; y += step) major.push(y);
    if (sub * view.ppy >= 13) for (let y = Math.floor(view.left / sub) * sub; y <= right; y += sub) if (y % step !== 0) minor.push(y);
    return { major, minor };
  }, [view, trackW]);

  const ctxAreaH = ctxLanes.reduce((h, l) => h + ctxLayouts[l.id].height, 0);
  // era labels: their own row above the context lanes, when the project has eras
  const eraBands = eras.map(onBoard);
  const eraLabels = layoutEraLabels(eraBands, x, trackW);
  const eraStripH = eras.length ? eraLabels.rows * ERA_ROW_H + 4 : 0;
  const laneFor = (key) => annotations.filter((a) => a.laneKey === key);
  const relColor = (i) => C.rel[i % C.rel.length];

  const nameButton = (p, style) => (
    <button onClick={() => openPersonPage(p.id)} aria-label={`Page of ${displayName(p)}`}
      title={`Their page: facts, family, records${personRecords[p.id]?.count ? ` · ${personRecords[p.id].count} record${personRecords[p.id].count === 1 ? "" : "s"} linked${personRecords[p.id].undated ? ` (${personRecords[p.id].undated} undated)` : ""}` : ""}`}
      style={{ ...style, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>{displayName(p)}</button>
  );

  const promote = (id) => {
    setRelativeIds((r) => [focusId, ...r.filter((q) => q !== id && q !== focusId)]);
    setFocusId(id);
  };

  const headerCell = (children, h, area) => (
    <div style={{ width: HEADER_W, minWidth: HEADER_W, height: h, borderRight: `1.5px solid ${C.ink}`, borderBottom: `1px solid ${C.rule}`, padding: "7px 12px", boxSizing: "border-box", position: "relative", background: C.paper, zIndex: 10 }}>
      {area && <div style={{ font: "700 8px Archivo, sans-serif", letterSpacing: ".18em", color: hexA(C.ink, 0.45), textTransform: "uppercase", marginBottom: 3 }}>{area}</div>}
      {children}
    </div>
  );

  const track = (key, h, children) => (
    <div data-lane={key} style={{ flex: 1, height: h, position: "relative", overflow: "hidden", borderBottom: `1px solid ${C.rule}`, boxSizing: "border-box", cursor: research ? "crosshair" : "grab" }}>
      {draft && draft.laneKey === key && (
        <div style={{ position: "absolute", left: x(draft.start), width: Math.max(1, (draft.end - draft.start) * view.ppy), top: 0, bottom: 0, background: hexA(C.focus, 0.12), borderLeft: `1px dashed ${C.focus}`, borderRight: `1px dashed ${C.focus}`, zIndex: 9, pointerEvents: "none" }} />
      )}
      {children}
    </div>
  );

  /* loading state */
  if (isLoading) {
    return (
      <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.paper, color: C.inkSoft, font: "500 13px Archivo, sans-serif" }}>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,700;1,9..144,500&family=Archivo:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" />
        Loading project…
      </div>
    );
  }

  return (
    <NoSourceRing.Provider value={noSourceRing}>
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", background: C.paper, color: C.ink, fontFamily: "Archivo, system-ui, sans-serif", overflow: "hidden" }}>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,700;1,9..144,500&family=Archivo:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" />

      {/* ------- toolbar ------- */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", borderBottom: `1.5px solid ${C.ink}`, flexWrap: "wrap", background: C.paper }}>

        {/* Brand + project name */}
        <div style={{ marginRight: 6 }}>
          <div style={{ font: "700 19px Fraunces, Georgia, serif", letterSpacing: ".01em", lineHeight: 1 }}>Meridian</div>
          <div style={{ font: "500 9px Archivo, sans-serif", letterSpacing: ".22em", textTransform: "uppercase", color: C.inkSoft }}>family time atlas</div>
        </div>

        <button
          onClick={() => setProjectManagerOpen(true)}
          title="Manage projects"
          style={{
            font: "600 12px Fraunces, Georgia, serif", color: C.ink,
            background: "none", border: `1px solid ${C.rule}`,
            borderRadius: 3, padding: "4px 8px", cursor: "pointer",
            display: "flex", alignItems: "center", gap: 4,
            maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}
        >
          {project?.name ?? "…"}
          {isDirty && <span style={{ color: C.focus, fontSize: 10, flexShrink: 0 }}>●</span>}
        </button>

        <span style={{ width: 1, height: 22, background: C.rule }} />

        <label style={{ font: "600 11px Archivo, sans-serif", color: C.inkSoft }}>Focus</label>
        <PeoplePicker label="Focus person" people={people} current={focus} floating maxHeight={320}
          onPick={(p) => { setFocusId(p.id); setRelativeIds((r) => r.filter((q) => q !== p.id)); }} />

        <button style={btnStyle(false)} onClick={() => setAddRelOpen(true)}>+ relative</button>
        <button style={btnStyle(research)} onClick={() => setResearch((r) => !r)} title="Drag across a lane to add items · click items to edit">
          {research ? "✓ research mode" : "❧ research mode"}
        </button>
        <button data-testid="tree-check-button" style={{ ...btnStyle(treeOpen), ...(tree.open.length && !treeOpen ? { color: C.rel[1], border: `1px solid ${C.rel[1]}` } : {}) }} onClick={() => setTreeOpen(true)}
          title={tree.open.length ? `${tree.open.length} dates that do not fit together, or are unlikely` : "Look for dates that do not fit together: nothing found now"}>Check the tree{tree.open.length ? ` (${tree.open.length})` : ""}</button>
        <button style={btnStyle(legendOpen)} onClick={() => setLegendOpen(true)} title="Event marker legend">Legend</button>

        <span style={{ flex: 1 }} />

        <label style={{ font: "600 11px Archivo, sans-serif", color: C.inkSoft }}>Context source</label>
        <select aria-label="Context source" value={ctx.source} onChange={(e) => setCtxSetting("ctxSource", e.target.value)} title="Where the Local, National and Global history comes from" style={{ font: "600 12px Archivo, sans-serif", background: C.paperHi, color: C.ink, border: `1px solid ${C.ink}`, borderRadius: 3, padding: "4px 6px" }}>
          <option value="wikidata">Wikidata + built-in</option>
          <option value="builtin">Built-in only (offline)</option>
        </select>

        <button style={btnStyle(false)} onClick={() => fileRef.current?.click()} title="Import a Meridian bundle (.zip) or a GEDCOM 5.5.1 or 7.0 file (.ged, .gdz)">Import</button>
        <input ref={fileRef} type="file" accept=".zip,.ged,.gedcom,.gdz,.txt" onChange={doImportFile} style={{ display: "none" }} />

        {backup.due && (
          <button data-testid="backup-reminder" style={{ ...btnStyle(false), color: C.focus, borderColor: C.focus }} onClick={doExportZip}
            title={`${backup.exportedAt ? `This project changed since its last backup, on ${new Date(backup.exportedAt).toLocaleDateString()}` : "This project has no backup yet"}. It is kept in this browser only: click to save the Meridian project (.zip)`}>Back up</button>
        )}
        <div style={{ position: "relative" }}>
          <button style={btnStyle(exportMenuOpen)} onClick={() => setExportMenuOpen((o) => !o)} title="Export this project">Export ▾</button>
          {exportMenuOpen && (
            <>
              <div onClick={() => setExportMenuOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 19 }} />
              <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, zIndex: 20, minWidth: 230,
                background: C.paperHi, border: `1px solid ${C.ink}`, borderRadius: 4, boxShadow: "0 6px 18px rgba(0,0,0,.18)",
                display: "flex", flexDirection: "column", padding: 4, gap: 2 }}>
                <button onClick={askShare} style={{ ...btnStyle(false), border: "none", textAlign: "left", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1, padding: "6px 8px" }}>
                  <span style={{ font: "600 12px Archivo, sans-serif", color: C.ink }}>Meridian project (.zip)</span>
                  <span style={{ font: "400 10.5px Archivo, sans-serif", color: C.inkSoft }}>Everything, incl. media and living people in full</span>
                </button>
                <button onClick={doExportGedcom} style={{ ...btnStyle(false), border: "none", textAlign: "left", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1, padding: "6px 8px" }}>
                  <span style={{ font: "600 12px Archivo, sans-serif", color: C.ink }}>GEDCOM (.ged)</span>
                  <span style={{ font: "400 10.5px Archivo, sans-serif", color: C.inkSoft }}>5.5.1 or 7.0 — verified facts, with their sources</span>
                </button>
                <button disabled={!focus} onClick={() => { setExportMenuOpen(false); setReportOn(page === "person" && people.some((p) => p.id === pagePersonId) ? pagePersonId : focusId); }} style={{ ...btnStyle(false), border: "none", textAlign: "left", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1, padding: "6px 8px" }}>
                  <span style={{ font: "600 12px Archivo, sans-serif", color: C.ink }}>Printable report</span>
                  <span style={{ font: "400 10.5px Archivo, sans-serif", color: C.inkSoft }}>A person or a family line, to read on paper</span>
                </button>
              </div>
            </>
          )}
        </div>

        <button
          style={btnStyle(page === "sources")} aria-pressed={page === "sources"}
          onClick={() => goTo(page === "sources" ? "timeline" : "sources")}
          title={page === "sources" ? "Back to the timeline" : "What your facts and records rest on: registers, letters, pictures, web pages"}
        >
          Sources
        </button>
        <button style={btnStyle(page === "tree")} onClick={() => goTo(page === "tree" ? "timeline" : "tree")} aria-pressed={page === "tree"}
          title={page === "tree" ? "Back to the timeline" : "The family of the focus person as a tree in 3D"}>
          Tree
        </button>
        {evidenceOn && (
          <button style={btnStyle(page === "evidence")} onClick={() => goTo(page === "evidence" ? "timeline" : "evidence")} aria-pressed={page === "evidence"}
            title={page === "evidence" ? "Back to the timeline" : "Evidence: documents, their text, records and facts"}>
            Evidence
          </button>
        )}
        {evidenceOn && page === "timeline" && toReview + weakFacts + tree.open.length > 0 && (
          <button data-testid="to-review-chip" style={{ ...btnStyle(false), color: C.rel[1], borderColor: C.rel[1] }}
            onClick={() => { setEvidenceOpen({ section: "review" }); goTo("evidence"); }}
            title={`Records with values read by the AI or OCR that you have not confirmed or rejected yet (${toReview}), facts on weak citations only (${weakFacts}), and dates of the tree that do not fit together (${tree.open.length})`}>
            {toReview + weakFacts + tree.open.length} to review
          </button>
        )}

        {onTimeline && <>
        <span style={{ width: 1, height: 22, background: C.rule }} />
        <button style={btnStyle(false)} onClick={() => zoomAt(trackW / 2, 1.45)}>+</button>
        <button style={btnStyle(false)} onClick={() => zoomAt(trackW / 2, 1 / 1.45)}>−</button>
        <button style={btnStyle(false)} onClick={fitFocus}>Fit life</button>
        <button style={btnStyle(false)} onClick={fitAll}>All</button>
        </>}
      </div>

      {/* ------- evidence page (replaces the board while shown; the timeline keeps its state) ------- */}
      {evidenceOn && page === "evidence" && (
        <Suspense fallback={<div style={{ flex: 1, padding: 20, font: "500 12px Archivo, sans-serif", color: C.inkSoft }}>Loading…</div>}>
          <EvidencePage storage={storage} project={project} onProjectChange={updateProject} onClose={() => goTo("timeline")} initialOpen={evidenceOpen} onOpenNote={openNote} treeCount={tree.open.length} onOpenPerson={(id, ref) => openPersonPage(id, ref ? { focus: { compare: ref } } : {})} onCheckTree={() => setTreeOpen(true)} onDownload={downloadBlob} />
        </Suspense>
      )}

      {/* ------- board ------- */}
      {page === "tree" && (
        <Suspense fallback={<div style={{ flex: 1, padding: 20, font: "500 12px Archivo, sans-serif", color: C.inkSoft }}>Loading…</div>}>
          <TreePage key={project?.id} people={people} focusId={focusId} busy={!!itemModal} onOpenPerson={(id) => openPersonPage(id)} sources={sources} storage={storage} memory={memoryOfTree()}
            onFocus={focusOnTimeline} onClose={() => goTo("timeline")} />
        </Suspense>
      )}
      {page === "sources" && project && (
        <Suspense fallback={<div style={{ flex: 1, padding: 20, font: "500 12px Archivo, sans-serif", color: C.inkSoft }}>Loading…</div>}>
          <SourcesPage key={project.id} project={project} storage={storage} evidence={evidenceOn} memory={sourcesMemory} onChange={(fn) => updateProject((prev) => fn(prev))} onClose={() => goTo("timeline")}
            onOpenPerson={(id) => openPersonPage(id)} onOpenDocuments={(open) => { setEvidenceOpen(open); goTo("evidence"); }} />
        </Suspense>
      )}
      {page === "person" && project && (
        <Suspense fallback={<div style={{ flex: 1, padding: 20, font: "500 12px Archivo, sans-serif", color: C.inkSoft }}>Loading…</div>}>
          <PersonPage key={`${project.id}:${pagePersonId}`} project={project} personId={pagePersonId} storage={storage} library={pageLibrary} focus={pageFocus} research={research}
            onChange={(fn) => updateProject((prev) => fn(prev))} onOpenPerson={(id) => openPersonPage(id)} onDelete={removePerson}
            onClose={leavePersonPage} backTo={cameFrom.check ? "Check the tree" : { tree: "the tree", sources: "Sources", evidence: evidenceOn ? "Evidence" : "the timeline" }[cameFrom.page] ?? "the timeline"}
            focusId={focusId} onFocus={focusOnTimeline} onReport={setReportOn}
            onShowTree={(id) => { memoryOfTree().current.find = id; goTo("tree"); }}
            records={!evidenceOn ? undefined : !pageRecords.ready && !pageRecords[pagePersonId] ? null : pageRecords[pagePersonId] ?? { list: [], waitingList: [], undated: 0 }}
            onEditFact={(f) => editFactOf(pagePersonId, f)} onNewFact={() => newFactOf(pagePersonId)}
            onOpenPage={evidenceOn ? (open) => { setEvidenceOpen(open); goTo("evidence"); } : null}
            onUseFact={(f, query) => useFactOf(pagePerson, f, query)}
            onDetach={(uf) => detachUsedFact(pagePerson, uf)} onUndoDetach={(uf) => undoUsedFact(pagePerson, uf)}
            onAddFact={(entry) => addFactFromRecord(pagePerson, entry)} onAddRelative={(entry, o) => addRelativeFromRecord(pagePerson, entry, o)} onLinkSame={(entry, n, to) => linkSameFromRecord(n, to)}
            onEditCouple={(familyId, which) => openCoupleFact(pagePersonId, familyId, which)} onAddAdoption={addAdoption}
            agent={{ loadEvidence: loadGedcomEvidence, loadConflicts: loadGedcomEvidence ? loadConflicts : null, onDownload: downloadBlob, onReview: evidenceOn ? () => { setEvidenceOpen({ section: "review" }); goTo("evidence"); } : null }} />
        </Suspense>
      )}
      {onTimeline && <>
      <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", position: "relative" }}>
        <div ref={contentRefCb} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onPointerLeave={() => { setCrosshair(null); }}
          style={{ position: "relative", minHeight: "100%", touchAction: "none", userSelect: "none" }}>

          {/* grid underlay */}
          <div style={{ position: "absolute", top: 0, bottom: 0, left: HEADER_W, right: 0, zIndex: 0, pointerEvents: "none" }}>
            {focusLife && (
              <div style={{ position: "absolute", left: x(focusLife[0]), width: Math.max(0, (focusLife[1] - focusLife[0]) * view.ppy), top: eraStripH, height: ctxAreaH, background: hexA(C.focus, 0.06), borderLeft: `1px solid ${hexA(C.focus, 0.25)}`, borderRight: `1px solid ${hexA(C.focus, 0.25)}` }} />
            )}
            {ticks.minor.map((y) => <div key={"m" + y} style={{ position: "absolute", left: x(y), top: 0, bottom: 0, width: 1, background: C.ruleFaint }} />)}
            {ticks.major.map((y) => <div key={"M" + y} style={{ position: "absolute", left: x(y), top: 0, bottom: 0, width: 1, background: y % 100 === 0 ? hexA(C.ink, 0.35) : C.rule }} />)}

            {/* era bands — full-board shared periods */}
            {eraBands.filter((e) => e.x1 >= viewRange[0] && e.x0 <= viewRange[1]).map((e) => {
              const ec = e.color || C.slate;
              return (
                <div key={e.id} data-testid="era-band" style={{ position: "absolute", left: x(e.x0), width: Math.max(2, (e.x1 - e.x0) * view.ppy), top: 0, bottom: 0, background: hexA(ec, 0.07), borderLeft: `1px solid ${hexA(ec, 0.4)}`, borderRight: `1px solid ${hexA(ec, 0.4)}` }} />
              );
            })}
          </div>

          {/* era labels, in their own row: nothing on a lane covers them */}
          {eras.length > 0 && (
            <div data-testid="era-strip" style={{ display: "flex", position: "relative", zIndex: 1 }}>
              {headerCell(null, eraStripH, "Eras")}
              <div style={{ flex: 1, height: eraStripH, position: "relative", overflow: "hidden", borderBottom: `1px solid ${C.rule}`, boxSizing: "border-box", cursor: "grab" }}>
                {eraLabels.labels.map(({ era: e, left, row }) => {
                  const ec = e.color || C.slate;
                  return (
                    <button key={e.id} data-testid="era-label" onPointerDown={stopPD} onClick={() => openItem({ kind: "era", item: e, laneKey: null, laneId: null })} title={`${e.label} · ${formatRange(e)}`}
                      style={{ position: "absolute", top: 3 + row * ERA_ROW_H, left, height: ERA_ROW_H - 3, font: "700 8.5px Archivo, sans-serif", letterSpacing: ".1em", textTransform: "uppercase", color: C.paperHi, background: hexA(ec, 0.92), border: "none", padding: "0 5px", borderRadius: 2, cursor: "pointer", whiteSpace: "nowrap", lineHeight: `${ERA_ROW_H - 3}px` }}>{e.label}</button>
                  );
                })}
              </div>
            </div>
          )}

          {/* context lanes */}
          {ctxLanes.map((lane, i) => (
            <div key={lane.id} style={{ display: "flex", position: "relative", zIndex: 1 }}>
              {headerCell(
                <React.Fragment>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                    <span style={{ font: "700 13px Fraunces, Georgia, serif" }}>{lane.label}</span>
                    {lane.id === "local" && <button onClick={() => setPlacesOpen(true)} title="Which places these are, and their countries over time" style={{ ...btnStyle(false), padding: "0 5px", fontSize: 9 }}>Places</button>}
                    {ctx.loading && lane.id === "local" && <span data-testid="ctx-progress" style={{ font: "italic 500 9px Archivo, sans-serif", color: C.inkSoft }}>looking up…{ctx.progress?.total ? ` ${ctx.progress.done}/${ctx.progress.total}` : ""}</span>}
                    {!ctx.loading && ctx.error && lane.id === "local" && <span title={ctx.error} style={{ font: "italic 500 9px Archivo, sans-serif", color: C.focus }}>partly offline</span>}
                  </div>
                  {lane.chips.length > 0 ? (
                    <div data-testid={`ctx-chips-${lane.id}`} style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 2, maxHeight: 30, overflow: "hidden" }}>
                      {lane.chips.map((c) => (
                        <button key={c.key} onClick={() => toggleChip(lane.id, c.key)} aria-pressed={c.on}
                          onDoubleClick={lane.id === "local" && evidenceOn ? () => { const d = ctx.placeRecords(c); if (d.list.length + d.unlinkedList.length) setPlaceRecordsKey(c.key); } : undefined}
                          title={`${c.title || c.label}${c.people.length ? ` · ${c.people.join(", ")}` : ""} · ${c.count} item${c.count === 1 ? "" : "s"}${c.undated ? ` · ${c.undated} undated record${c.undated === 1 ? "" : "s"} of yours (no year to place ${c.undated === 1 ? "it" : "them"})` : ""}${c.unlinked ? ` · ${c.unlinked.count} of your records read here ${c.unlinked.count === 1 ? "is" : "are"} not linked (Evidence → Places)` : ""} · click to ${c.on ? "fade" : "show"}${lane.id === "local" && evidenceOn && (c.recordsCount || c.unlinked) ? " · double-click for its records" : ""}`}
                          style={{ font: "600 9px Archivo, sans-serif", padding: "0 5px", borderRadius: 8, cursor: "pointer", lineHeight: "13px",
                            border: `1px solid ${c.on ? C.slate : C.rule}`, background: c.on ? hexA(C.slate, 0.12) : "transparent", color: c.on ? C.ink : C.inkSoft, textDecoration: c.on ? "none" : "line-through" }}>
                          {c.label}
                        </button>
                      ))}
                    </div>
                  ) : <div style={{ font: "500 9.5px Archivo, sans-serif", color: C.inkSoft }}>{lane.id === "global" ? "World" : "no places yet"}</div>}
                </React.Fragment>, ctxLayouts[lane.id].height, i === 0 ? "Context" : null
              )}
              {track("ctx:" + lane.id, ctxLayouts[lane.id].height,
                <ContextLane lane={lane} layout={ctxLayouts[lane.id]} x={x} ppy={view.ppy} viewRange={viewRange} onHover={showTip} onLeave={hideTip}
                  onOpenOwn={(it) => openItem({ kind: it.end && it.end > it.year ? "ctxPeriod" : "ctxEvent", laneKey: "ctx:" + lane.id, laneId: lane.id, scopes: ctxScopes(lane.id),
                    item: { ...it, start: it.year, end: it.end ?? it.year } })}
                  onOpenRecords={(item, place) => setRecordsModal({ item, place })} />
              )}
              <LaneResizer label={lane.label} height={ctxLayouts[lane.id].height} auto={ctxLayouts[lane.id].auto}
                onChange={(h) => setCtxSetting("ctxLaneHeights", (m = {}) => ({ ...m, [lane.id]: h }))}
                onReset={() => setCtxSetting("ctxLaneHeights", (m = {}) => { const n = { ...m }; delete n[lane.id]; return n; })} />
            </div>
          ))}

          {/* axis */}
          <div style={{ display: "flex", position: "relative", zIndex: 1 }}>
            <div style={{ width: HEADER_W, minWidth: HEADER_W, height: AXIS_H, borderRight: `1.5px solid ${C.ink}`, borderTop: `1.5px solid ${C.ink}`, borderBottom: `1.5px solid ${C.ink}`, background: C.ink, color: C.paperHi, font: "700 9px Archivo, sans-serif", letterSpacing: ".2em", textTransform: "uppercase", display: "flex", alignItems: "center", padding: "0 12px", boxSizing: "border-box" }}>
              Years
            </div>
            <div style={{ flex: 1, height: AXIS_H, position: "relative", overflow: "hidden", borderTop: `1.5px solid ${C.ink}`, borderBottom: `1.5px solid ${C.ink}`, background: hexA(C.ink, 0.04), boxSizing: "border-box" }}>
              {ticks.major.map((y) => (
                <div key={y} style={{ position: "absolute", left: x(y) + 4, top: 8, font: `${y % 100 === 0 ? 600 : 400} 11px 'IBM Plex Mono', monospace`, color: C.ink }}>{y}</div>
              ))}
            </div>
          </div>

          {/* focus lane */}
          <div style={{ display: "flex", position: "relative", zIndex: 1, background: hexA(C.focus, 0.035) }}>
            {focus ? (
              <>
                {headerCell(
                  <React.Fragment>
                    <div>{nameButton(focus, { font: "700 14px Fraunces, Georgia, serif", color: C.focus })}</div>
                    <div style={{ font: "500 10px 'IBM Plex Mono', monospace", color: C.inkSoft }}>{focus.birth?.year}–{focus.death?.year || "…"}</div>
                    <div style={{ position: "absolute", bottom: 7, left: 12, font: "700 8.5px Archivo, sans-serif", letterSpacing: ".12em", color: C.paperHi, background: C.focus, padding: "2px 6px", borderRadius: 2 }}>FOCUS</div>
                  </React.Fragment>, FOCUS_H, "Focus"
                )}
                {track("p:" + focus.id, FOCUS_H,
                  <PersonLane person={focus} color={C.focus} height={FOCUS_H} x={x} ppy={view.ppy} viewRange={viewRange}
                    crosshairYear={crosshair?.year} annotations={laneFor("p:" + focus.id)}
                    sourcesById={sourcesById} storage={storage} research={research} onOpenItem={openItem}
                    onDeleteAnn={(id) => setAnnotations((a) => a.filter((q) => q.id !== id))} onHover={showTip} onLeave={hideTip}
                    records={personRecords[focus.id]} onOpenRecords={openPersonRecords(focus)} />
                )}
              </>
            ) : (
              <>
                {headerCell(<div style={{ font: "700 8.5px Archivo, sans-serif", letterSpacing: ".12em", color: C.paperHi, background: C.focus, padding: "2px 6px", borderRadius: 2, display: "inline-block" }}>FOCUS</div>, FOCUS_H, "Focus")}
                <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 20px", font: "italic 500 13px Fraunces, Georgia, serif", color: C.inkSoft, borderBottom: `1px solid ${C.rule}` }}>
                  Import a GEDCOM or add people to start building the timeline.
                </div>
              </>
            )}
          </div>

          {/* compare lanes */}
          {relatives.map((p, i) => (
            <div key={p.id} style={{ display: "flex", position: "relative", zIndex: 1 }}>
              {headerCell(
                <React.Fragment>
                  <div>{nameButton(p, { font: "600 12.5px Fraunces, Georgia, serif", color: relColor(i) })}</div>
                  <div style={{ font: "500 10px 'IBM Plex Mono', monospace", color: C.inkSoft }}>
                    {p.birth?.year}–{p.death?.year || "…"}
                    <span style={{ font: "italic 500 10.5px Fraunces, Georgia, serif", marginLeft: 6 }}>{kin[p.id]}</span>
                  </div>
                  <div style={{ position: "absolute", bottom: 6, left: 12, display: "flex", gap: 6 }}>
                    <button style={{ ...btnStyle(false), padding: "1px 6px", fontSize: 10 }} onClick={() => promote(p.id)} title="Make this person the focus">⌖ focus</button>
                    <button style={{ ...btnStyle(false), padding: "1px 6px", fontSize: 10 }} onClick={() => setRelativeIds((r) => r.filter((q) => q !== p.id))} title="Remove lane">×</button>
                  </div>
                </React.Fragment>, REL_H, i === 0 ? "Compare" : null
              )}
              {track("p:" + p.id, REL_H,
                <PersonLane person={p} color={relColor(i)} height={REL_H} x={x} ppy={view.ppy} viewRange={viewRange}
                  crosshairYear={crosshair?.year} annotations={laneFor("p:" + p.id)}
                  sourcesById={sourcesById} storage={storage} research={research} onOpenItem={openItem}
                  onDeleteAnn={(id) => setAnnotations((a) => a.filter((q) => q.id !== id))} onHover={showTip} onLeave={hideTip}
                  records={personRecords[p.id]} onOpenRecords={openPersonRecords(p)} />
              )}
            </div>
          ))}

          {relatives.length === 0 && (
            <div style={{ display: "flex" }}>
              {headerCell(<div style={{ font: "500 10px Archivo, sans-serif", color: C.inkSoft }}>No comparison lanes</div>, 64, "Compare")}
              <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 16px", font: "italic 500 12px Fraunces, Georgia, serif", color: C.inkSoft, borderBottom: `1px solid ${C.rule}` }}>
                Add a relative to lay their life against {displayName(focus).split(" ")[0]}'s years.
              </div>
            </div>
          )}

          {/* crosshair */}
          {crosshair && (
            <div style={{ position: "absolute", top: 0, bottom: 0, left: HEADER_W, right: 0, zIndex: 20, pointerEvents: "none" }}>
              <div style={{ position: "absolute", left: crosshair.px, top: 0, bottom: 0, width: 1, background: hexA(C.ink, 0.55) }} />
              <div style={{ position: "absolute", left: crosshair.px + 6, top: eraStripH + ctxAreaH + 7, background: C.focus, color: C.paperHi, font: "600 11px 'IBM Plex Mono', monospace", padding: "1px 6px", borderRadius: 2 }}>
                {Math.round(crosshair.year)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* status / hints */}
      <div style={{ borderTop: `1.5px solid ${C.ink}`, padding: "5px 14px", display: "flex", gap: 18, font: "500 10.5px Archivo, sans-serif", color: C.inkSoft, background: C.paper }}>
        <span>scroll · zoom</span><span>drag · pan</span>
        <span>{research ? "research mode: drag a lane to add · click an item to edit" : "click any item for details · hover for the year & ages"}</span>
        <span style={{ flex: 1 }} />
        <label style={{ display: "flex", gap: 10 }}>
          {LANES.map((l) => (
            <span key={l.id} onClick={() => setCtxOn((c) => ({ ...c, [l.id]: !c[l.id] }))}
              style={{ cursor: "pointer", textDecoration: ctxOn[l.id] ? "none" : "line-through", color: ctxOn[l.id] ? C.ink : C.inkSoft }}>
              {l.label.toLowerCase()}
            </span>
          ))}
        </label>
      </div>
      </>}

      {/* tooltip */}
      {tooltip && (
        <div style={{ position: "fixed", left: tooltip.x + 12, top: tooltip.y + 12, zIndex: 200, background: C.ink, color: C.paperHi, padding: "6px 9px", borderRadius: 3, pointerEvents: "none", maxWidth: 260, boxShadow: "0 6px 18px rgba(20,28,24,.3)" }}>
          {tooltip.lines.map((l, i) => (
            <div key={i} style={{ font: i === 0 ? "600 11.5px Archivo, sans-serif" : "400 10.5px 'IBM Plex Mono', monospace", opacity: i === 0 ? 1 : 0.8 }}>{l}</div>
          ))}
        </div>
      )}

      {/* records in one year: at a place (the Local lane's marks) or of a person (their lane's marks) */}
      {recordsModal && (
        <Modal title={recordsModal.title ?? `Your records · ${recordsModal.place} · ${recordsModal.item.year}`} onClose={() => setRecordsModal(null)} width={440}>
          <div data-testid="records-list" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {(() => {
              // a person's list follows the project (a detach shows at once); the Local lane's is as opened
              const p = recordsModal.person, live = p ? personRecords[p.id] : null;
              return (live ? [...(live.marks ?? []), ...(live.waitingMarks ?? [])].find((m) => m.id === recordsModal.item.id) : null) ?? recordsModal.item;
            })().records.map((r) => (
              <RecordRow key={r.recordId} r={r} person={recordsModal.person ?? null} year={recordsModal.item.year} research={research}
                onOpenPage={(open) => { setEvidenceOpen(open); setRecordsModal(null); goTo("evidence"); }}
                onUseFact={(f, query) => { const p = recordsModal.person; setRecordsModal(null); useFactOf(p, f, query); }}
                onDetach={recordsModal.person ? (uf) => detachUsedFact(recordsModal.person, uf) : null}
                onAddFact={recordsModal.person ? (entry) => addFactFromRecord(recordsModal.person, entry) : null}
                onAddRelative={recordsModal.person ? (entry, o) => addRelativeFromRecord(recordsModal.person, entry, o) : null}
                onLinkSame={(entry, n, to) => linkSameFromRecord(n, to)}
                onUndoDetach={recordsModal.person ? (uf) => undoUsedFact(recordsModal.person, uf) : null} />
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            {!recordsModal.person && recordsModal.item.chip && (
              <button style={btnStyle(false)} title="Every record of yours at this place, by date"
                onClick={() => { const key = recordsModal.item.chip; setRecordsModal(null); setPlaceRecordsKey(key); }}>Show all records here…</button>
            )}
            {recordsModal.person && (
              <button style={btnStyle(false)} title="Every record of this person, by date, on their page"
                onClick={() => { const p = recordsModal.person; setRecordsModal(null); openPersonPage(p.id, { focus: "records" }); }}>Show all records…</button>
            )}
            <button style={btnStyle(false)} onClick={() => setRecordsModal(null)}>Close</button>
          </div>
        </Modal>
      )}

      {/* item modal — create / edit / view */}
      {offered && project && <ImportPortraits offers={offered} project={project} storage={storage} onChange={updateProject} onClose={() => setOffered(null)} />}
      {sharing && <ShareBundle plan={sharing} onInclude={() => { setSharing(null); doExportZip(); }} onLeaveOut={() => doExportWithout(sharing)} onClose={() => setSharing(null)} />}
      {gedcomOpen && (
        <GedcomExport people={people} families={project?.families ?? []} toJoin={project ? couplesToJoin(project) : 0} conclusions={project ? currentConclusions(project) : null} project={project}
          onNotLiving={(id) => updateProject((prev) => updatePersonBasics(prev, id, { living: "no" }))} sources={sources} baseName={safeProjectName} loadEvidence={loadGedcomEvidence} loadImage={loadGedcomImage} loadPortrait={loadGedcomPortrait}
          onDownload={downloadBlob} onDone={(msg) => { setGedcomOpen(false); flash(msg); }} onClose={() => setGedcomOpen(false)} />
      )}
      {reportOn && project && (
        <Suspense fallback={null}>
          <ReportWindow key={reportOn} project={project} personId={reportOn} loadEvidence={loadGedcomEvidence} loadConflicts={loadGedcomEvidence ? loadConflicts : null} loadImage={loadGedcomImage} loadPortrait={loadGedcomPortrait}
            onDownload={downloadBlob} onClose={() => setReportOn(null)} />
        </Suspense>
      )}
      {itemModal && (
        <ItemModal
          descriptor={itemModal}
          sources={sources}
          works={worksToCite}
          storage={storage}
          onSave={saveItem}
          onDelete={deleteItem}
          onClose={closeItem}
          evidence={evidenceOn ? evidenceProps({ defaultQuery: itemModal.evidenceQuery ?? people.find((p) => p.id === itemModal.laneId)?.name ?? "", autoSearch: !!itemModal.evidenceQuery }) : null}
        />
      )}

      {/* event marker legend */}
      {legendOpen && (
        <Modal title="Event markers" onClose={() => setLegendOpen(false)} width={300}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {Object.entries(EVENT_TYPES).map(([t, def]) => (
              <div key={t} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ width: 18, textAlign: "center", color: def.color, font: "600 13px Archivo, sans-serif" }}>{def.icon}</span>
                <span style={{ width: 12, height: 12, transform: "rotate(45deg)", background: C.paperHi, border: `1.8px solid ${def.color}`, display: "inline-block" }} />
                <span style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>{def.label}</span>
              </div>
            ))}
          </div>

          <div style={{ height: 1, background: C.rule, margin: "12px 0" }} />
          <div style={{ font: "700 8.5px Archivo, sans-serif", letterSpacing: ".08em", textTransform: "uppercase", color: C.inkSoft, marginBottom: 8 }}>
            Border shows sourcing
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ width: 18 }} />
              <span style={{ width: 12, height: 12, transform: "rotate(45deg)", display: "inline-block", ...verifiedMarker(false, C.slate, { width: 1.8, fill: true, borderAlpha: 0.6 }) }} />
              <span style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>Unverified — dashed, hollow</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ width: 18 }} />
              <span style={{ width: 12, height: 12, transform: "rotate(45deg)", display: "inline-block", ...verifiedMarker(true, C.slate, { width: 1.8, fill: true, borderAlpha: 0.6 }) }} />
              <span style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>Verified {VERIFIED_MARK} — solid, filled</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ width: 18 }} />
              <span style={{ width: 12, height: 12, transform: "rotate(45deg)", display: "inline-block", ...verifiedMarker(true, C.slate, { width: 1.8, fill: true, borderAlpha: 0.6 }), ...factRing("weak") }} />
              <span style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>On weak citations only — red dotted ring (every citation questionable or unreliable; listed in To review until checked)</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ width: 18 }} />
              <span style={{ width: 12, height: 12, transform: "rotate(45deg)", display: "inline-block", ...verifiedMarker(false, C.slate, { width: 1.8, fill: true, borderAlpha: 0.6 }), ...factRing("none") }} />
              <label style={{ font: "500 12px Archivo, sans-serif", color: C.ink, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                No source yet — grey dotted ring
                <input type="checkbox" aria-label="Show the ring on facts without a source" checked={noSourceRing}
                  onChange={(e) => { const on = e.target.checked; setNoSourceRing(on); storage?.putSetting?.("noSourceRing", on)?.catch?.(() => {}); }} />
                <span style={{ color: C.inkSoft }}>show</span>
              </label>
            </div>
            {evidenceOn && (
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ width: 18 }} />
                <span style={{ width: 9, height: 9, display: "inline-block", boxSizing: "border-box", border: `1.5px solid ${C.slate}`, background: `linear-gradient(90deg, ${C.slate} 50%, ${C.paperHi} 50%)` }} />
                <span style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>Record of this person (above the life line): solid when it is evidence for a fact, hollow when not used yet</span>
              </div>
            )}
          </div>

          <div style={{ font: "italic 500 11px Fraunces, Georgia, serif", color: C.inkSoft, marginTop: 12 }}>
            Facts start unverified; mark an item Verified in its editor once you've sourced it. GEDCOM export writes verified facts, facts with confirmed records behind them, and facts on weak citations you checked (no better source). In research mode, drag across a lane to add roles, groups, brackets, or eras; click any item to edit.
          </div>
        </Modal>
      )}

      {/* add relative modal */}
      {addRelOpen && (
        <Modal title="Add a comparison lane" onClose={() => setAddRelOpen(false)}>
          <PeoplePicker label="Find a person" alwaysOpen maxHeight={300} people={notOnBoard} note={(p) => kin[p.id]}
            onPick={(p) => { setRelativeIds((r) => [...r, p.id]); setAddRelOpen(false); }} />
          {!notOnBoard.length && <div style={{ font: "500 12px Archivo, sans-serif", color: C.inkSoft, marginTop: 6 }}>Everyone is already on the board. Import a GEDCOM, or add a new person below.</div>}
          <div style={{ display: "flex", gap: 6, marginTop: 10, borderTop: `1px solid ${C.rule}`, paddingTop: 10 }}>
            <input aria-label="New person's name" placeholder="New person: name" value={newPersonName} onChange={(e) => setNewPersonName(e.target.value)}
              style={{ flex: 1, font: "500 12px Archivo, sans-serif", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "4px 6px" }} />
            <button style={btnStyle(false)} disabled={!newPersonName.trim() || !project} onClick={() => {
              const { person } = createPerson(project, { name: newPersonName });
              updateProject((prev) => ({ ...prev, people: [...(prev.people ?? []), person] }));
              setRelativeIds((r) => [...r, person.id]);
              openPersonPage(person.id);
              setNewPersonName(""); setAddRelOpen(false);
            }}>Add new person</button>
          </div>
        </Modal>
      )}

      {/* places of the context lanes */}
      {placesOpen && project && (
        <PlacesPanel lanes={ctx.lanes} resolved={ctx.resolved} wikidata={ctx.wikidata} error={ctx.error} onClose={() => setPlacesOpen(false)}
          onRefresh={ctx.refresh}
          onChoose={(key, choice) => ctx.choose(key, choice)}
          onReviewPlaces={evidenceOn ? reviewPlaces : null}
          placeRecords={evidenceOn ? ctx.placeRecords : null} onOpenPlaceRecords={(c) => { setPlacesOpen(false); setPlaceRecordsKey(c.key); }} />
      )}

      {/* every record of a place (PR #37) */}
      {placeRecordsKey && (() => {
        const chip = ctx.lanes.find((l) => l.id === "local")?.chips.find((c) => c.key === placeRecordsKey);
        if (!chip) return null;
        return (
          <PlaceRecords key={chip.key} label={chip.label} data={ctx.placeRecords(chip)} onClose={() => setPlaceRecordsKey(null)}
            personOf={(personaId) => personOfPersona.get(personaId) ?? null}
            onOpenPerson={(id) => { setPlaceRecordsKey(null); openPersonPage(id, { focus: "records" }); }}
            onOpenPage={(open) => { setPlaceRecordsKey(null); setEvidenceOpen(open); goTo("evidence"); }}
            onReviewPlaces={chip.unlinked ? () => { setPlaceRecordsKey(null); reviewPlaces(chip); } : null} />
        );
      })()}

      {treeOpen && project && (
        <TreeCheck open={tree.open} aside={tree.aside} nameOf={(id) => displayName(people.find((p) => p.id === id)) || "Unnamed"} onClose={() => setTreeOpen(false)}
          onOpenFact={openTreeFact} onOpenFamily={(id) => { setTreeOpen(false); openPersonPage(id, { check: true }); }}
          onAdopted={(id, parent) => updateProject((prev) => setAdoptive(prev, id, parent, true))}
          onRight={(id, right) => updateProject((prev) => setTreeChecked(prev, id, right))} />
      )}

      {/* project manager */}
      {projectManagerOpen && (
        <ProjectManager
          projectList={projectList}
          currentProjectId={project?.id}
          onClose={() => setProjectManagerOpen(false)}
          evidenceUi={project?.settings?.evidenceOff !== true}
          onToggleEvidenceUi={setEvidenceUi}
          onCreate={async (name) => { await createProject(name); setProjectManagerOpen(false); initRef.current = false; }}
          onOpen={(id) => { openProject(id); initRef.current = false; }}
          onDelete={deleteProject}
          onRename={(id, name) => { if (id === project?.id) renameProject(name); }}
        />
      )}

      {/* toast */}
      {toast && (
        <div style={{ position: "fixed", bottom: 46, left: 14, zIndex: 300, background: C.ink, color: C.paperHi, font: "600 12px Archivo, sans-serif", padding: "8px 12px", borderRadius: 3, boxShadow: "0 6px 18px rgba(20,28,24,.35)" }}>
          {toast}
        </div>
      )}
      {undoDelete && (
        <div data-testid="undo-delete" role="status" style={{ position: "fixed", bottom: toast ? 86 : 46, left: 14, zIndex: 300, background: C.ink, color: C.paperHi, font: "600 12px Archivo, sans-serif", padding: "6px 8px 6px 12px", borderRadius: 3, boxShadow: "0 6px 18px rgba(20,28,24,.35)", display: "flex", gap: 10, alignItems: "center" }}>
          <span>Deleted {undoDelete.name}.{undoDelete.recheck === "running" ? " Rechecking Matches…" : undoDelete.recheck === "failed" ? " Matches could not be rechecked; use Recheck everything." : undoDelete.recheck ? ` Matches rechecked: ${undoDelete.recheck.added} proposed.` : ""}</span>
          <button onClick={undoRemovePerson} style={{ font: "700 12px Archivo, sans-serif", color: C.ink, background: C.paperHi, border: "none", borderRadius: 2, padding: "3px 10px", cursor: "pointer" }}>Undo</button>
          <button onClick={() => setUndoDelete(null)} aria-label="Close" title="Close" style={{ font: "700 13px Archivo, sans-serif", color: C.paperHi, background: "none", border: "none", cursor: "pointer", padding: "0 2px" }}>×</button>
        </div>
      )}
    </div>
    </NoSourceRing.Provider>
  );
}
