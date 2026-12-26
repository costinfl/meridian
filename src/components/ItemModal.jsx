import React, { useState, useEffect, useRef, Suspense, lazy } from "react";
import { Modal } from "./Modal.jsx";
import { C, btnStyle, hexA, ITEM_COLORS, EVENT_TYPES, eventType } from "../theme.js";
import { MONTH_NAMES, QUALIFIERS, qualifierOf, checkFactDate, factDateFields, formatFactDate, factDateOf, rangeEnd, rangeEndFields, formatRange, checkRange } from "../models/factDate.js";
import { likelyCalendar } from "../evidence/domain/calendar.js";
import { citationsOf } from "../models/project.js";
import { isWeakFact } from "../conclusions/weakCitations.js";

/* Metadata per timeline-item kind. `point` items live at a single year;
   the rest span start→end. `titleField` is where the display name is stored. */
const KIND_META = {
  event:      { label: "Event",             point: true,  titleField: "label", hasType: true },
  period:     { label: "Role / occupation", point: false, titleField: "label" },
  group:      { label: "Event group",       point: false, titleField: "label" },
  annotation: { label: "Bracket",           point: false, titleField: "title" },
  era:        { label: "Era band",          point: false, titleField: "label" },
  media:      { label: "Media pin",          point: true,  titleField: "label", needsSource: true },
  birth:      { label: "Birth",             point: true,  titleField: "place", fact: true },
  death:      { label: "Death",             point: true,  titleField: "place", fact: true },
  ctxEvent:   { label: "Context event",     point: true,  titleField: "label", context: true },
  ctxPeriod:  { label: "Context period",    point: false, titleField: "label", context: true },
};

// Evidence of a fact (Phase 6, behind the evidence flag); loaded only when shown, so the timeline stays small.
const FactEvidence = lazy(() => import("./evidence/FactEvidence.jsx"));

// Kinds that carry a `verified` flag (i.e. can flow into standard GEDCOM export).
const VERIFIABLE = new Set(["event", "period", "group", "birth", "death"]);

// Kinds whose date may have a day and month (reviewer decision, 2026-12-15); the board places them by year.
const DATED = new Set(["event", "birth", "death"]);
// Ranges whose ends may have a day and month (reviewer decision, 2026-12-16); brackets and context periods keep years.
const DATED_RANGE = new Set(["period", "group", "era"]);

const PERSON_KINDS = ["event", "period", "group", "annotation", "era", "media"];
const CONTEXT_KINDS = ["ctxEvent", "ctxPeriod", "era"];   // on a context lane: your own context event or period, or an era band

const fieldStyle = {
  width: "100%", boxSizing: "border-box",
  font: "500 12px Archivo, sans-serif", color: C.ink,
  background: "#fff", border: `1px solid ${C.rule}`,
  borderRadius: 3, padding: "5px 8px",
};
const labelStyle = { font: "600 10px Archivo, sans-serif", color: C.inkSoft, letterSpacing: ".08em", textTransform: "uppercase", display: "block", marginBottom: 3, marginTop: 10 };
const valueStyle = { font: "500 13px Archivo, sans-serif", color: C.ink, marginTop: 2 };

function initForm(kind, item) {
  const meta = KIND_META[kind];
  const title = item?.[meta.titleField] ?? "";
  return {
    title,
    year: String(item?.year ?? item?.start ?? ""),
    start: String(item?.start ?? ""),
    end: String(item?.end ?? ""),
    type: item?.type ?? "note",
    note: item?.note ?? "",
    color: item?.color ?? null,
    sourceId: item?.sourceId ?? "",
    citations: Array.isArray(item?.citations) ? item.citations.map((c) => ({ ...c })) : [],   // edited in place (PR #56 review, a)
    weakChecked: !!item?.weakChecked,   // "checked: no better source exists" (PR #56 review, b)
    verified: !!item?.verified,
    place: item?.place ?? "",
    chip: item?.chip ?? "",
    ...(() => { const d = factDateOf(item); return { month: d.month ? String(d.month) : "", day: d.day ? String(d.day) : "", calendar: d.calendar ?? "" }; })(),
    ...(() => { const q = qualifierOf(item); return { qualifier: q?.qualifier ?? "", yearTo: q?.yearTo != null ? String(q.yearTo) : "" }; })(),
    ...endForm(item, "start"), ...endForm(item, "end"),
  };
}

// one end of a range in the form: startMonth / startDay / startCalendar (strings; "" when absent)
function endForm(item, which) {
  const d = rangeEnd(item, which);
  return { [`${which}Month`]: d.month ? String(d.month) : "", [`${which}Day`]: d.day ? String(d.day) : "", [`${which}Calendar`]: d.calendar ?? "" };
}
const formEnd = (form, which) => ({ year: form[which], month: form[`${which}Month`], day: form[`${which}Day`], calendar: form[`${which}Calendar`] || null });

/*
 * Day, month, year and (with a month) calendar fields, with a preview of the date or a hint. `prefix` names the
 * fields for screen readers ("From" → "From day"); `onChange` gets { year, month, day, calendar } patches.
 */
function DateRow({ prefix = "", value, onChange, yearPlaceholder, hint, qualified = false }) {
  const name = (n) => (prefix ? `${prefix} ${n.toLowerCase()}` : n);
  const checked = value.month || (qualified && value.qualifier) ? checkFactDate({ ...value, calendar: value.calendar || null }) : null;
  return (
    <>
      {prefix && <div style={{ ...labelStyle, color: C.ink, marginTop: 12, marginBottom: -4 }}>{prefix}</div>}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
        {qualified && (
          <div>
            <label style={labelStyle}>Date is</label>
            <select aria-label="Date is" value={value.qualifier || ""} onChange={(e) => onChange({ qualifier: e.target.value })} style={{ ...fieldStyle, width: 112 }}
              title="As GEDCOM's ABT, BEF, AFT, BET … AND, EST and CAL">
              <option value="">exact</option>
              {QUALIFIERS.map((q) => <option key={q} value={q}>{q}</option>)}
            </select>
          </div>
        )}
        <div>
          <label style={labelStyle}>Day</label>
          <input aria-label={name("Day")} value={value.day} onChange={(e) => onChange({ day: e.target.value })} placeholder="12" style={{ ...fieldStyle, width: 56 }} />
        </div>
        <div>
          <label style={labelStyle}>Month</label>
          <select aria-label={name("Month")} value={value.month} onChange={(e) => onChange({ month: e.target.value, calendar: e.target.value ? value.calendar || likelyCalendar(parseInt(value.year, 10), +e.target.value) : "" })} style={{ ...fieldStyle, width: 130 }}>
            <option value="">—</option>
            {MONTH_NAMES.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
          </select>
        </div>
        <div>
          <label style={labelStyle}>Year</label>
          <input aria-label={name("Year")} value={value.year} onChange={(e) => onChange({ year: e.target.value })} placeholder={yearPlaceholder} style={{ ...fieldStyle, width: 90 }} />
        </div>
        {qualified && value.qualifier === "between" && (
          <div>
            <label style={labelStyle}>and year</label>
            <input aria-label="And year" value={value.yearTo} onChange={(e) => onChange({ yearTo: e.target.value })} placeholder="1855" style={{ ...fieldStyle, width: 90 }} />
          </div>
        )}
        {value.month && (
          <div>
            <label style={labelStyle}>Calendar</label>
            <select aria-label={name("Calendar")} value={value.calendar || likelyCalendar(parseInt(value.year, 10), +value.month)} onChange={(e) => onChange({ calendar: e.target.value })} style={{ ...fieldStyle, width: 120 }}
              title="Romanian civil records used the Julian calendar until 31 March 1919, church registers until 1924">
              <option value="julian">Julian</option>
              <option value="gregorian">Gregorian</option>
            </select>
          </div>
        )}
      </div>
      {checked?.ok
        ? <div data-testid={prefix ? `date-preview-${prefix.toLowerCase()}` : "date-preview"} style={{ font: "500 11px 'IBM Plex Mono', monospace", color: C.inkSoft, marginTop: 4 }}>{formatFactDate(checked.value)}</div>
        : hint ? <div style={{ font: "italic 500 10.5px Archivo, sans-serif", color: C.inkSoft, marginTop: 4 }}>{hint}</div> : null}
    </>
  );
}

const PLACED = new Set(["event", "period", "group"]);   // items that can say where they happened (context lanes)

/* Read + open a source attachment (blob) as a temporary object URL. */
export function SourceView({ source, storage }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let revoked = false, made = null;
    if (source?.blobKey && storage) {
      storage.loadBlob(source.blobKey).then((blob) => {
        if (revoked || !blob) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      }).catch(() => {});
    }
    return () => { revoked = true; if (made) URL.revokeObjectURL(made); };
  }, [source, storage]);

  if (!source) return null;
  const isImage = source.type === "image" || source.mimeType?.startsWith("image/");
  return (
    <div style={{ marginTop: 4, padding: "8px 10px", background: C.paper, border: `1px solid ${C.rule}`, borderRadius: 3 }}>
      <div style={{ font: "600 12px Fraunces, Georgia, serif", color: C.ink }}>{source.title}</div>
      {source.date && <div style={{ font: "400 10px 'IBM Plex Mono', monospace", color: C.inkSoft, marginTop: 1 }}>{source.date}</div>}
      {isImage && url && (
        <img src={url} alt={source.title} style={{ display: "block", maxWidth: "100%", maxHeight: 200, marginTop: 6, borderRadius: 3, border: `1px solid ${C.rule}` }} />
      )}
      {source.url && (
        <a href={source.url} target="_blank" rel="noopener noreferrer" style={{ font: "500 11px 'IBM Plex Mono', monospace", color: C.slate, display: "inline-block", marginTop: 6 }}>Open link ↗</a>
      )}
      {url && !isImage && (
        <a href={url} target="_blank" rel="noopener noreferrer" style={{ font: "500 11px 'IBM Plex Mono', monospace", color: C.slate, display: "inline-block", marginTop: 6 }}>Open file ↗</a>
      )}
      {source.text && (
        <div style={{ font: "400 11px Archivo, sans-serif", color: C.inkSoft, marginTop: 6, whiteSpace: "pre-wrap" }}>{source.text}</div>
      )}
    </div>
  );
}

// GEDCOM's QUAY: how far a citation can be trusted (PR #56 review: an invitation or a message proves less than a register)
const QUALITY = { 0: "unreliable", 1: "questionable", 2: "secondary evidence", 3: "direct evidence" };

/** Every citation of a fact: its source, where in it, what it says, and the page of the document when a GEDZIP brought one (GEDCOM 7.0 import, 2026-12-19). */
export function Citations({ item, sources, onOpenPage }) {
  // the fact's own source is shown above, so a citation of it that adds nothing is not repeated
  const list = citationsOf(item).filter((c) => c.page || c.text || c.copyId || c.contradicts || QUALITY[c.quality] || c.sourceId !== item?.sourceId);
  if (!list.length) return null;
  return (
    <div>
      {list.map((c, i) => {
        const src = c.sourceId !== item?.sourceId ? sources.find((s) => s.id === c.sourceId) : null;   // another source is named
        return (
          <div key={i} data-testid="fact-citation" style={{ font: "400 11px Archivo, sans-serif", color: C.inkSoft, marginTop: 4, whiteSpace: "pre-wrap" }}>
            {src && <span style={{ fontWeight: 600 }}>{src.title}{(c.page || c.text) ? " — " : ""}</span>}
            {c.page && <span>Where: {c.page}</span>}{c.page && c.text && " · "}{c.text && <span>Says: “{c.text}”</span>}
            {c.contradicts && <span style={{ color: C.focus, fontWeight: 600 }}>{(c.page || c.text) ? " · " : ""}Contradicts this fact</span>}
            {QUALITY[c.quality] && <span>{(c.page || c.text) ? " · " : ""}Quality: {QUALITY[c.quality]}</span>}
            {c.copyId && onOpenPage && (
              <button type="button" onClick={() => onOpenPage({ copyId: c.copyId, pageId: c.pageId ?? null })} style={{ ...btnStyle, marginLeft: 8, padding: "1px 6px", fontSize: 10 }}>Open the page</button>
            )}
          </div>
        );
      })}
    </div>
  );
}

// a citation as saved: with a source; where and what trimmed; a quality only when given
const cleanCitations = (list) => (list ?? []).filter((c) => c.sourceId).map(({ quality, ...c }) => ({
  ...c, page: String(c.page ?? "").trim(), text: String(c.text ?? "").trim(), ...(QUALITY[quality] ? { quality: Number(quality) } : {}),
}));

/** The project's sources, then the works its records come from. */
function SourceOptions({ sources, works }) {
  const extra = new Set(works.map((s) => s.id)), option = (s) => <option key={s.id} value={s.id}>{s.title}</option>, more = sources.filter((s) => extra.has(s.id));
  return <>{sources.filter((s) => !extra.has(s.id)).map(option)}{more.length > 0 && <optgroup label="From your records">{more.map(option)}</optgroup>}</>;
}

/** The citations of a fact, to change: source, where, what it says, quality; add one, take one away (PR #56 review, a). */
function CitationsEditor({ list, sources, works = [], onChange, onOpenPage, defaultSourceId, weak = false, checked = false, onCheck = null }) {
  const put = (i, patch) => onChange(list.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  const small = { ...fieldStyle, marginTop: 0, padding: "3px 6px", fontSize: 12 };
  return (
    <div data-testid="citations-editor" style={{ marginTop: 6 }}>
      <label style={labelStyle}>Citations{list.length ? ` (${list.length})` : ""}</label>
      {list.map((c, i) => (
        <div key={i} data-testid="citation-row" style={{ border: `1px solid ${hexA(C.ink, 0.12)}`, borderRadius: 3, padding: 6, marginTop: 4, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
          <select aria-label="Citation source" value={c.sourceId ?? ""} onChange={(e) => put(i, { sourceId: e.target.value })} style={small}>
            {!sources.some((s) => s.id === c.sourceId) && <option value={c.sourceId ?? ""}>(source not in this project)</option>}
            <SourceOptions sources={sources} works={works} />
          </select>
          <select aria-label="Citation quality" value={QUALITY[c.quality] ? String(c.quality) : ""} onChange={(e) => put(i, { quality: e.target.value === "" ? undefined : Number(e.target.value) })} style={small}
            title="How far it can be trusted: a register is direct evidence; an invitation or a message may be questionable">
            <option value="">Quality not given</option>
            {[3, 2, 1, 0].map((q) => <option key={q} value={q}>{QUALITY[q][0].toUpperCase() + QUALITY[q].slice(1)}</option>)}
          </select>
          <input aria-label="Where in the source" placeholder="Where (page, entry…)" value={c.page ?? ""} onChange={(e) => put(i, { page: e.target.value })} style={small} />
          <input aria-label="What it says" placeholder="What it says" value={c.text ?? ""} onChange={(e) => put(i, { text: e.target.value })} style={small} />
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: 6, justifyContent: "flex-end" }}>
            {c.copyId && onOpenPage && <button type="button" onClick={() => onOpenPage({ copyId: c.copyId, pageId: c.pageId ?? null })} style={{ ...btnStyle, padding: "1px 6px", fontSize: 10 }}>Open the page</button>}
            <button type="button" aria-label="Remove this citation" onClick={() => onChange(list.filter((_, k) => k !== i))} style={{ ...btnStyle, padding: "1px 6px", fontSize: 10 }}>Remove</button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...list, { sourceId: defaultSourceId || sources[0]?.id, page: "", text: "" }])} style={{ ...btnStyle, marginTop: 6, padding: "2px 8px", fontSize: 11 }}>+ Add a citation</button>
      {weak && onCheck && (
        // every citation questionable or unreliable: the researcher may say no better source exists (as in To review)
        <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6, font: "400 11.5px Archivo, sans-serif", color: C.inkSoft }}
          title="You looked and no better source exists: the fact leaves To review and its count, and GEDCOM export writes it">
          <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} /> Checked: no better source exists
        </label>
      )}
    </div>
  );
}

export function ItemModal({ descriptor, sources: own = [], works = [], storage, onSave, onDelete, onClose, evidence = null }) {
  const sources = works.length ? [...own, ...works] : own;   // `works`: known only through the project's records; citing one adds it (App)
  const [kind, setKind] = useState(descriptor.kind);
  const [dateError, setDateError] = useState("");
  const [form, setForm] = useState(() => initForm(descriptor.kind, descriptor.scopes?.length && !descriptor.item?.chip ? { ...descriptor.item, chip: descriptor.scopes[0].value } : descriptor.item));

  const opened = useRef(JSON.stringify([kind, form]));
  const dirty = JSON.stringify([kind, form]) !== opened.current;

  const meta = KIND_META[kind];
  const couple = descriptor.couple ?? null;   // { which, names, isNew }: the couple's marriage or divorce, stored once for both
  const mode = descriptor.mode; // 'create' | 'edit' | 'view'
  const kindOptions = descriptor.laneIsPerson ? PERSON_KINDS : CONTEXT_KINDS;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const linkableSources = kind === "media"
    ? sources.filter((s) => s.blobKey || s.url)
    : sources;
  const selectedSource = sources.find((s) => s.id === form.sourceId) || null;
  const openPage = evidence?.onOpenRecord ?? null;

  const doSave = () => {
    const meta2 = KIND_META[kind];
    const num = (v) => { const n = parseInt(v, 10); return isNaN(n) ? null : n; };
    const emit = (values) => onSave({ kind, mode, id: descriptor.id, laneKey: descriptor.laneKey, laneId: descriptor.laneId, values });

    // a date with an optional day and month, in the calendar it was written in
    let date = null;
    if (DATED.has(kind)) {
      if (couple && !String(form.year).trim()) date = { year: null, month: undefined, day: undefined, calendar: undefined, qualifier: undefined, yearTo: undefined }; // shown on their page only
      else if (meta2.fact && !String(form.year).trim()) date = { year: null, qualifier: undefined, yearTo: undefined }; // a birth or death may have no year yet
      else {
        const c = checkFactDate({ year: form.year, month: form.month, day: form.day, calendar: form.calendar || null, qualifier: form.qualifier || null, yearTo: form.yearTo });
        if (!c.ok) { setDateError(c.error); return; }
        date = factDateFields(c.value);
      }
      setDateError("");
    }
    // the citations, when changed; a fact cited and without a source takes the first citation's (as on import)
    const citations = cleanCitations(form.citations);
    const changedCitations = JSON.stringify(citations) !== JSON.stringify(cleanCitations(descriptor.item?.citations));
    // the check: as set in the form (changing the citations clears it there), and only while the citations are weak
    const checkedNow = !!form.weakChecked && isWeakFact({ sourceId: form.sourceId || citations[0]?.sourceId, citations });
    const citationValues = { ...(changedCitations ? { citations } : {}), ...(checkedNow !== !!descriptor.item?.weakChecked ? { weakChecked: checkedNow } : {}) };
    const sourceOf = (picked) => picked || citations[0]?.sourceId || null;
    if (meta2.fact) { // birth / death — date + place + verified, and its citations
      emit({ ...date, place: form.title.trim(), verified: form.verified, ...citationValues, ...(citationValues.citations && !descriptor.item?.sourceId && citations[0] ? { sourceId: citations[0].sourceId } : {}) });
      return;
    }
    const values = { [meta2.titleField]: form.title.trim(), note: form.note.trim() || "", color: form.color, sourceId: VERIFIABLE.has(kind) ? sourceOf(form.sourceId) : form.sourceId || null };
    if (VERIFIABLE.has(kind)) Object.assign(values, citationValues);
    if (meta2.hasType) values.type = form.type;
    if (PLACED.has(kind)) values.place = form.place.trim();
    if (meta2.context) values.chip = form.chip || null;
    if (VERIFIABLE.has(kind)) values.verified = form.verified;
    if (meta2.point) {
      if (date) Object.assign(values, date);
      else values.year = num(form.year);
      if (values.year == null && !couple) return;
      if (kind === "media" && !values.sourceId) return;
    } else if (DATED_RANGE.has(kind)) {
      // each end may have a day and month, in its own calendar (reviewer decision, 2026-12-16)
      if (!String(form.start).trim() || !String(form.end).trim()) return;
      const c = checkRange({ start: formEnd(form, "start"), end: formEnd(form, "end") });
      if (!c.ok) { setDateError(c.error); return; }
      setDateError("");
      Object.assign(values, rangeEndFields("start", c.value.start), rangeEndFields("end", c.value.end));
    } else {
      const a = num(form.start), b = num(form.end);
      if (a == null || b == null) return;
      values.start = Math.min(a, b);
      values.end = Math.max(a, b);
    }
    emit(values);
  };

  // evidence = { onAttach(assertionId), onDetach?, detachableFor?, detachedFor?, defaultQuery } when the evidence layer is on; facts only, not while creating
  const evidenceBlock = evidence && VERIFIABLE.has(kind) && mode !== "create" && descriptor.item && !couple?.isNew ? (
    <Suspense fallback={null}>
      <FactEvidence storage={storage} fact={descriptor.item} defaultQuery={evidence.defaultQuery} autoSearch={!!evidence.autoSearch}
        onUseDate={mode === "edit" && DATED.has(kind) ? (d) => onSave({ kind, mode: "edit", id: descriptor.id, laneKey: descriptor.laneKey, laneId: descriptor.laneId, values: factDateFields(d) }) : null}
        onUseRangeDate={mode === "edit" && DATED_RANGE.has(kind) ? (which, d) => onSave({ kind, mode: "edit", id: descriptor.id, laneKey: descriptor.laneKey, laneId: descriptor.laneId, values: rangeEndFields(which, d) }) : null}
        onAttach={mode === "edit" ? (assertionId, stance) => evidence.onAttach({ kind, id: descriptor.id, laneId: descriptor.laneId, assertionId, stance }) : null}
        onStance={mode === "edit" && evidence.onStance ? (assertionId, stance) => evidence.onStance({ kind, id: descriptor.id, laneId: descriptor.laneId, assertionId, stance }) : null}
        contradicting={evidence.contradictingFor?.({ kind, id: descriptor.id, laneId: descriptor.laneId }) ?? []}
        onDetach={mode === "edit" && evidence.onDetach ? (assertionIds) => evidence.onDetach({ kind, id: descriptor.id, laneId: descriptor.laneId, assertionIds }) : null}
        detachable={evidence.detachableFor?.({ kind, id: descriptor.id, laneId: descriptor.laneId }) ?? []}
        detached={evidence.detachedFor?.({ kind, id: descriptor.id, laneId: descriptor.laneId }) ?? []}
        onOpenRecord={evidence.onOpenRecord ?? null} />
    </Suspense>
  ) : null;

  const verifiedBadge = (on) => (
    <span style={{ font: "700 9px Archivo, sans-serif", letterSpacing: ".08em", textTransform: "uppercase", padding: "1px 6px", borderRadius: 2,
      color: on ? C.paperHi : C.inkSoft, background: on ? "#34635C" : hexA(C.ink, 0.08), border: `1px solid ${on ? "#34635C" : C.rule}` }}>
      {on ? "✓ Verified" : "Unverified"}
    </span>
  );

  const title = couple ? `${couple.which === "divorce" ? "Divorce" : "Marriage"} of ${couple.names}` : mode === "view" ? (form.title || meta.label) : mode === "edit" ? `Edit ${meta.label.toLowerCase()}` : "New timeline item";

  /* ---- read-only detail view ---- */
  if (mode === "view") {
    const dateText = DATED.has(kind) ? formatFactDate(descriptor.item) : DATED_RANGE.has(kind) ? formatRange(descriptor.item) : meta.point ? String(descriptor.item?.year ?? "") : `${descriptor.item?.start ?? ""} – ${descriptor.item?.end ?? ""}`;
    const et = meta.hasType ? eventType(descriptor.item?.type) : null;
    return (
      <Modal title={title} onClose={onClose}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <span style={{ font: "700 9px Archivo, sans-serif", letterSpacing: ".1em", textTransform: "uppercase", color: C.inkSoft, background: hexA(C.ink, 0.08), border: `1px solid ${C.rule}`, borderRadius: 2, padding: "1px 5px" }}>
            {et ? `${et.icon} ${et.label}` : meta.label}
          </span>
          <span style={{ font: "500 12px 'IBM Plex Mono', monospace", color: C.inkSoft }}>{dateText}</span>
          {VERIFIABLE.has(kind) && verifiedBadge(!!descriptor.item?.verified)}
        </div>
        {descriptor.item?.note && (
          <div style={{ ...valueStyle, whiteSpace: "pre-wrap", color: C.inkSoft, marginTop: 8 }}>{descriptor.item.note}</div>
        )}
        {selectedSource ? (
          <>
            <label style={labelStyle}>Source</label>
            <SourceView source={selectedSource} storage={storage} />
            <Citations item={descriptor.item} sources={sources} onOpenPage={openPage} />
            {descriptor.item?.weakChecked && isWeakFact(descriptor.item) && <div data-testid="weak-checked-mark" style={{ font: "italic 400 11px Archivo, sans-serif", color: C.inkSoft, marginTop: 4 }}>Checked: no better source exists</div>}
          </>
        ) : (
          <div style={{ font: "italic 500 11px Fraunces, Georgia, serif", color: hexA(C.ink, 0.4), marginTop: 10 }}>No source linked.</div>
        )}
        {evidenceBlock}
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
          <button style={btnStyle(false)} onClick={onClose}>Close</button>
        </div>
      </Modal>
    );
  }

  /* ---- create / edit form ---- */
  return (
    <Modal title={title} onClose={onClose} dirty={dirty}>
      {mode === "create" && (
        <>
          <label style={labelStyle}>Type</label>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {kindOptions.map((k) => (
              <button key={k} style={{ ...btnStyle(kind === k), padding: "3px 9px", fontSize: 11 }} onClick={() => setKind(k)}>
                {KIND_META[k].label}
              </button>
            ))}
          </div>
        </>
      )}

      {couple && <div data-testid="couple-note" style={{ font: "500 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.45 }}>One entry for the couple: a change here shows on both timelines.</div>}
      {!couple && <><label style={labelStyle}>{meta.fact ? "Place" : meta.titleField === "title" ? "Title" : "Label"}{kind === "media" ? " (optional)" : ""}</label>
      <input autoFocus value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder={meta.fact ? "Place" : meta.label} style={fieldStyle} /></>}

      {meta.context && descriptor.scopes?.length > 0 && (
        <>
          <label style={labelStyle}>Where</label>
          <select aria-label="Where" value={form.chip} onChange={(e) => set({ chip: e.target.value })} style={fieldStyle}>
            {!descriptor.scopes.some((o) => o.value === form.chip) && <option value={form.chip}>{form.chip || "—"}</option>}
            {descriptor.scopes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </>
      )}

      {PLACED.has(kind) && (
        <>
          <label style={labelStyle}>Place (optional)</label>
          <input aria-label="Place" value={form.place} onChange={(e) => set({ place: e.target.value })} placeholder="where it happened, e.g. București" style={fieldStyle} />
        </>
      )}

      {meta.point ? (
        <>
          {DATED.has(kind) ? (
            <DateRow value={{ year: form.year, month: form.month, day: form.day, calendar: form.calendar, qualifier: form.qualifier, yearTo: form.yearTo }} onChange={set} yearPlaceholder="1893" qualified
              hint={dateError ? null : couple ? "Without a year it shows on their page only." : "Day and month are optional; the timeline places the fact by its year."} />
          ) : (
            <div>
              <label style={labelStyle}>Year</label>
              <input aria-label="Year" value={form.year} onChange={(e) => set({ year: e.target.value })} placeholder="1893" style={{ ...fieldStyle, width: 90 }} />
            </div>
          )}
          {DATED.has(kind) && dateError && <div role="alert" style={{ font: "500 11px Archivo, sans-serif", color: C.focus, marginTop: 4 }}>{dateError}</div>}
        </>
      ) : DATED_RANGE.has(kind) ? (
        <>
          {["start", "end"].map((w) => (
            <DateRow key={w} prefix={w === "start" ? "From" : "To"} yearPlaceholder={w === "start" ? "1880" : "1921"}
              value={{ year: form[w], month: form[`${w}Month`], day: form[`${w}Day`], calendar: form[`${w}Calendar`] }}
              onChange={(p) => set(Object.fromEntries(Object.entries(p).map(([k, v]) => [k === "year" ? w : `${w}${k[0].toUpperCase()}${k.slice(1)}`, v])))} />
          ))}
          {dateError
            ? <div role="alert" style={{ font: "500 11px Archivo, sans-serif", color: C.focus, marginTop: 4 }}>{dateError}</div>
            : <div style={{ font: "italic 500 10.5px Archivo, sans-serif", color: C.inkSoft, marginTop: 4 }}>Day and month are optional. An end with a month runs to the end of that month.</div>}
        </>
      ) : (
        <div style={{ display: "flex", gap: 10 }}>
          <div>
            <label style={labelStyle}>From</label>
            <input value={form.start} onChange={(e) => set({ start: e.target.value })} placeholder="1880" style={{ ...fieldStyle, width: 110 }} />
          </div>
          <div>
            <label style={labelStyle}>To</label>
            <input value={form.end} onChange={(e) => set({ end: e.target.value })} placeholder="1921" style={{ ...fieldStyle, width: 110 }} />
          </div>
        </div>
      )}

      {meta.hasType && !couple && (
        <>
          <label style={labelStyle}>Marker type</label>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {Object.entries(EVENT_TYPES).map(([t, def]) => (
              <button key={t} title={def.label} style={{ ...btnStyle(form.type === t), padding: "3px 8px", fontSize: 11 }} onClick={() => set({ type: t })}>
                <span style={{ color: form.type === t ? C.paperHi : def.color, marginRight: 3 }}>{def.icon}</span>{def.label}
              </button>
            ))}
          </div>
        </>
      )}

      {!meta.fact && (
        <>
          <label style={labelStyle}>Color</label>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={() => set({ color: null })} title="Default color"
              style={{ width: 22, height: 22, borderRadius: 3, cursor: "pointer", background: C.paper, border: form.color == null ? `2px solid ${C.ink}` : `1px solid ${C.rule}`, font: "700 9px Archivo", color: C.inkSoft }}>A</button>
            {ITEM_COLORS.map((c) => (
              <button key={c} onClick={() => set({ color: c })} title={c}
                style={{ width: 22, height: 22, borderRadius: 3, cursor: "pointer", background: c, border: form.color === c ? `2px solid ${C.ink}` : `1px solid ${hexA(C.ink, 0.2)}` }} />
            ))}
          </div>
        </>
      )}

      {!meta.fact && sources.length > 0 && (
        <>
          <label style={labelStyle}>Source{kind === "media" ? " *" : " (optional)"}</label>
          <select value={form.sourceId} onChange={(e) => set({ sourceId: e.target.value, weakChecked: false, citations: form.citations.filter((c) => !form.sourceId || c.sourceId !== form.sourceId) })} style={fieldStyle}>
            <option value="">— none —</option>
            <SourceOptions sources={linkableSources} works={works} />
          </select>
          {selectedSource && <SourceView source={selectedSource} storage={storage} />}
          {VERIFIABLE.has(kind) && <CitationsEditor list={form.citations} sources={sources} works={works} onChange={(citations) => set({ citations, weakChecked: false })} onOpenPage={openPage} defaultSourceId={form.sourceId}
            weak={isWeakFact({ sourceId: form.sourceId || form.citations[0]?.sourceId, citations: cleanCitations(form.citations) })} checked={!!form.weakChecked} onCheck={(weakChecked) => set({ weakChecked })} />}
        </>
      )}
      {meta.fact && (selectedSource || sources.length > 0) && (
        // a birth or death: its source (no picker here; the first citation's) and its citations
        <>
          <label style={labelStyle}>Source</label>
          {selectedSource && <div style={valueStyle}>{selectedSource.title}</div>}
          {sources.length > 0 && <CitationsEditor list={form.citations} sources={sources} works={works} onChange={(citations) => set({ citations, weakChecked: false })} onOpenPage={openPage} defaultSourceId={form.sourceId}
            weak={isWeakFact({ sourceId: form.sourceId || form.citations[0]?.sourceId, citations: cleanCitations(form.citations) })} checked={!!form.weakChecked} onCheck={(weakChecked) => set({ weakChecked })} />}
        </>
      )}
      {kind === "media" && sources.length === 0 && (
        <div style={{ font: "italic 500 11px Fraunces, Georgia, serif", color: C.focus, marginTop: 8 }}>Add an image or document on the Sources page first, then pin it here.</div>
      )}

      {kind !== "media" && !meta.fact && (
        <>
          <label style={labelStyle}>Note</label>
          <textarea value={form.note} onChange={(e) => set({ note: e.target.value })} rows={3}
            placeholder="Details, context, or research questions…" style={{ ...fieldStyle, resize: "vertical" }} />
        </>
      )}

      {VERIFIABLE.has(kind) && (
        <>
          <label style={labelStyle}>Verification</label>
          <button onClick={() => set({ verified: !form.verified })} title="You have checked this fact against its source. GEDCOM export writes verified facts, facts with confirmed records behind them, and facts on weak citations checked with no better source."
            style={{ display: "inline-flex", alignItems: "center", gap: 7, cursor: "pointer", background: "none", border: "none", padding: 0 }}>
            <span style={{ width: 16, height: 16, borderRadius: 3, border: `1.5px solid ${form.verified ? "#34635C" : C.rule}`, background: form.verified ? "#34635C" : "#fff", color: C.paperHi, font: "700 11px Archivo", display: "flex", alignItems: "center", justifyContent: "center" }}>{form.verified ? "✓" : ""}</span>
            <span style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>Verified</span>
          </button>
        </>
      )}

      {evidenceBlock}

      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", marginTop: 14 }}>
        <div>
          {mode === "edit" && !meta.fact && !couple?.isNew && (
            <button style={{ ...btnStyle(false), color: C.focus, borderColor: hexA(C.focus, 0.5) }} title={couple ? "It goes from both timelines" : undefined} onClick={() => { if (!couple || window.confirm(`Delete the ${couple.which} of ${couple.names}? It goes from both timelines.`)) onDelete({ kind, id: descriptor.id, laneId: descriptor.laneId }); }}>Delete</button>
          )}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={btnStyle(false)} onClick={onClose}>Cancel</button>
          <button style={btnStyle(true)} onClick={doSave}>{mode === "edit" ? "Save" : "Create"}</button>
        </div>
      </div>
    </Modal>
  );
}
