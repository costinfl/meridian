import React, { useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { correctAssertion } from "../../evidence/index.js";

// Review of proposals (P6.T4): Confirm, Reject or Correct one value; Confirm all for a record; and a crop of the
// region the record was read from. Every button is an explicit user action (I6).

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const tiny = { ...btnStyle(false), padding: "0 6px", fontSize: 10.5 };
const input = { font: "500 11.5px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "1px 4px", boxSizing: "border-box" };
const DATE_PROPERTIES = new Set(["birth.date", "death.date", "event.date"]);

/** Style that shows `box` (0-1 on the page) of an image as a CSS background, `width` px wide. */
const clampHeight = (h) => Math.max(24, Math.min(320, Math.round(h)));
const background = (url, box, bw, bh) => {
  const pos = (start, size) => (size >= 1 ? 0 : (start / (1 - size)) * 100);
  return { backgroundImage: `url("${url}")`, backgroundRepeat: "no-repeat", backgroundSize: `${100 / bw}% ${100 / bh}%`, backgroundPosition: `${pos(box.x0, bw)}% ${pos(box.y0, bh)}%` };
};

/** A crop of `box` (on the unrotated page, I4) from the page image, `width` px wide, as a background. */
export function cropStyle(url, box, pageWidth, pageHeight, width = 280) {
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
  const height = clampHeight(width * (bh * pageHeight) / (bw * pageWidth));
  return { width, height, ...background(url, box, bw, bh), border: `1px solid ${C.rule}`, borderRadius: 2, flexShrink: 0 };
}

/**
 * The same crop shown turned clockwise by `rotation` (the page's turn), `width` px wide on the screen:
 * { outer, inner } styles; the inner box holds the unrotated crop and is turned inside the outer one.
 */
export function turnedCropStyle(url, box, pageWidth, pageHeight, width = 280, rotation = 0) {
  const r = ((Number(rotation) || 0) % 360 + 360) % 360;
  if (!r) return { outer: cropStyle(url, box, pageWidth, pageHeight, width), inner: null };
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0, quarter = r % 180 === 90;
  const ratio = (bh * pageHeight) / (bw * pageWidth);           // height / width of the crop as it is on the page
  const height = clampHeight(width * (quarter ? 1 / ratio : ratio));
  return {
    outer: { width, height, position: "relative", overflow: "hidden", border: `1px solid ${C.rule}`, borderRadius: 2, flexShrink: 0 },
    inner: { position: "absolute", left: "50%", top: "50%", width: quarter ? height : width, height: quarter ? width : height, transform: `translate(-50%, -50%) rotate(${r}deg)`, ...background(url, box, bw, bh) },
  };
}

/** A crop of a page region, turned like the page. Extra props (data-testid, aria-label, style) go on the outer box. */
export function PageCrop({ url, box, pageWidth, pageHeight, width = 280, rotation = 0, style = null, ...rest }) {
  const { outer, inner } = turnedCropStyle(url, box, pageWidth, pageHeight, width, rotation);
  return <div role="img" data-rotation={inner ? rotation : undefined} {...rest} style={{ ...outer, ...style }}>{inner && <div style={inner} />}</div>;
}

export function RecordCrop({ imageUrl, item, page }) {
  if (!imageUrl || !item.region || item.region.kind === "page" || !page) return null;
  return <PageCrop data-testid="record-crop" aria-label={`Region of the ${item.record.kind} record`} url={imageUrl} box={item.region.box} pageWidth={page.width} pageHeight={page.height} rotation={page.rotation ?? 0} style={{ margin: "6px 0" }} />;
}

/** Buttons for one assertion. `onDone(message)` refreshes the list. */
export function ReviewActions({ library, assertion: a, onDone }) {
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  if (a.status !== "proposed" && !editing) {
    return a.status === "confirmed" && !a.objectPersonaId && a.agent !== "manual"
      ? <button style={tiny} onClick={() => setEditing({ originalValue: a.originalValue })} aria-label={`Correct ${a.property} ${a.originalValue}`}>Correct</button>
      : null;
  }
  const act = async (fn, msg) => {
    setBusy(true);
    try { await fn(); setEditing(null); await onDone(msg); }
    catch (e) { await onDone(`Not saved: ${e.message}`); }
    finally { setBusy(false); }
  };
  const label = `${a.property} ${a.originalValue}`;
  if (editing) {
    const isDate = DATE_PROPERTIES.has(a.property), isAge = a.property === "age";
    const set = (k) => (e) => setEditing({ ...editing, [k]: e.target.value });
    return (
      <span data-testid="correct-form" style={{ display: "inline-flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
        <input aria-label="Corrected value as written" value={editing.originalValue} onChange={set("originalValue")} style={{ ...input, width: 170 }} autoFocus />
        {isDate && <>
          <input aria-label="Corrected day" placeholder="day" value={editing.day ?? ""} onChange={set("day")} style={{ ...input, width: 38 }} />
          <input aria-label="Corrected month" placeholder="month" value={editing.month ?? ""} onChange={set("month")} style={{ ...input, width: 44 }} />
          <input aria-label="Corrected year" placeholder="year" value={editing.year ?? ""} onChange={set("year")} style={{ ...input, width: 50 }} />
        </>}
        {isAge && <input aria-label="Corrected age" placeholder="age" value={editing.value ?? ""} onChange={set("value")} style={{ ...input, width: 44 }} />}
        <button style={tiny} disabled={busy} onClick={() => act(() => correctAssertion({ library, assertionId: a.id, fields: editing }), "Correction saved (confirmed). The proposal is kept, superseded.")}>Save</button>
        <button style={tiny} disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
      </span>
    );
  }
  return (
    <span style={{ display: "inline-flex", gap: 4 }}>
      <button style={tiny} disabled={busy} aria-label={`Confirm ${label}`} onClick={() => act(() => library.assertions.confirmAssertion(a.id, { decidedBy: "user" }), "Confirmed.")}>Confirm</button>
      <button style={tiny} disabled={busy} aria-label={`Reject ${label}`} onClick={() => act(() => library.assertions.rejectAssertion(a.id, { decidedBy: "user" }), "Rejected. It will not be proposed again.")}>Reject</button>
      {!a.objectPersonaId && <button style={tiny} disabled={busy} aria-label={`Correct ${label}`} onClick={() => {
        const n = a.normalizedValue;
        setEditing({ originalValue: a.originalValue, ...(n?.earliest ? { year: n.earliest.slice(0, 4) } : {}), ...(Number.isInteger(n?.value) ? { value: String(n.value) } : {}) });
      }}>Correct</button>}
    </span>
  );
}

/** "Confirm all" for a record's proposals. */
export function ConfirmAll({ library, item, onDone }) {
  const proposed = [...item.recordAssertions, ...item.personas.flatMap((p) => p.assertions)].filter((a) => a.status === "proposed");
  if (!proposed.length) return null;
  return (
    <button style={tiny} aria-label={`Confirm all ${proposed.length} proposed values of this record`} onClick={async () => {
      try { for (const a of proposed) await library.assertions.confirmAssertion(a.id, { decidedBy: "user" }); await onDone(`Confirmed ${proposed.length} values.`); }
      catch (e) { await onDone(`Not saved: ${e.message}`); }
    }}>Confirm all {proposed.length}</button>
  );
}
