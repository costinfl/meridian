import React, { useState } from "react";
import { C, btnStyle } from "../theme.js";
import { COUPLE_FACTS, coupleFactOf } from "../models/families.js";
import { joinOffer, joinCoupleEvents } from "../models/coupleFacts.js";
import { formatFactDate } from "../models/factDate.js";
import { parseGedcomDate } from "../gedcom.js";

// The marriage and divorce of a couple in the family panel (feature review, round 1): one line each, with Edit, or Add;
// and the offer to join separate "Marries …" events of the two timelines into the couple's one. Nothing is joined
// without the click (I6).

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const WORD = { marriage: "married", divorce: "divorced" };

/** "12 Oct 1875, Săhăteni"; "date and place not known" when there is neither. */
export const coupleFactLine = (fact) => [Number.isInteger(fact.year) ? formatFactDate(fact, { both: false }) : "", fact.place].filter(Boolean).join(", ") || "date and place not known";

function Choice({ name, legend, items, value, field, onChange }) {
  return (
    <fieldset style={{ border: "none", padding: 0, margin: "3px 0" }}>
      <legend style={{ ...small, padding: 0 }}>{legend}</legend>
      {items.map((i) => (
        <label key={i.key} style={{ ...small, color: C.ink, marginRight: 10 }}>
          <input type="radio" name={name} checked={value === i.key} onChange={() => onChange(i.key)} /> {i[field]} ({i.who})
        </label>
      ))}
    </fieldset>
  );
}

function JoinOffer({ offer, onJoin }) {
  const [off, setOff] = useState([]);   // events unticked
  const [dateKey, setDateKey] = useState(null);
  const [placeKey, setPlaceKey] = useState(null);
  const used = offer.items.filter((i) => !off.includes(i.key));
  const events = offer.items.filter((i) => i.key !== "couple");
  const distinct = (field) => used.filter((i, n) => i[field] && used.findIndex((j) => j[field] === i[field]) === n);
  const dates = distinct("date"), places = distinct("place");
  const pickOf = (key, list) => (list.some((i) => i.key === key) ? key : list[0]?.key ?? null);
  const chosen = used.filter((i) => i.key !== "couple").length;
  return (
    <div data-testid={`join-${offer.which}`} style={{ ...small, color: C.ink, border: `1px dashed ${C.rule}`, borderRadius: 3, padding: "5px 8px", margin: "3px 0" }}>
      <div>{events.some((i) => i.eventId) ? "Found on their timelines" : "Found in the imported file"}:{" "}
        {events.map((i) => (events.length > 1
          ? <label key={i.key} style={{ marginRight: 8 }}><input type="checkbox" checked={!off.includes(i.key)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((k) => k !== i.key) : [...o, i.key]))} /> {[i.date || "no date", i.place].filter(Boolean).join(", ")} ({i.who})</label>
          : <span key={i.key}>{[i.date || "no date", i.place].filter(Boolean).join(", ")} ({i.who})</span>))}
      </div>
      {dates.length > 1 && <Choice name={`${offer.familyId}-${offer.which}-date`} legend="Which date to use? The other is kept in the note." items={dates} field="date" value={pickOf(dateKey, dates)} onChange={setDateKey} />}
      {places.length > 1 && <Choice name={`${offer.familyId}-${offer.which}-place`} legend="Which place to use? The other is kept in the note." items={places} field="place" value={pickOf(placeKey, places)} onChange={setPlaceKey} />}
      <button style={{ ...mini, marginTop: 3 }} disabled={!chosen} title="Kept once for the couple, with the notes, citations and evidence of each"
        onClick={() => onJoin({ keys: used.map((i) => i.key), dateKey: pickOf(dateKey, dates), placeKey: pickOf(placeKey, places) })}>Join into one {offer.which}</button>
    </div>
  );
}

/** The lines of one couple. `apply(fn)` changes the project; `onEdit(familyId, which)` opens the editor. */
export default function CoupleFacts({ project, family, onEdit, onJoined, apply }) {
  if (!family) return null;
  return (
    <div data-testid="couple-facts" style={{ ...small, flexBasis: "100%", marginLeft: 76 }}>
      {COUPLE_FACTS.map((which) => {
        const fact = coupleFactOf(family, which);
        const offer = joinOffer(project, family.id, which, { parseDate: parseGedcomDate });
        return (
          <React.Fragment key={which}>
            {fact && <div><span style={{ color: C.ink }}>{WORD[which]} {coupleFactLine(fact)}</span>{" "}
              {onEdit && <button style={mini} aria-label={`Edit ${which}`} onClick={() => onEdit(family.id, which)}>Edit</button>}</div>}
            {offer && <JoinOffer key={offer.items.map((i) => i.key).join()} offer={offer} onJoin={(o) => apply((p) => { const next = joinCoupleEvents(p, { familyId: family.id, which, ...o }, { parseDate: parseGedcomDate }); onJoined?.(p, next); return next; })} />}
            {!fact && !offer && onEdit && <button style={{ ...mini, marginRight: 6 }} onClick={() => onEdit(family.id, which)}>Add {which}</button>}
          </React.Fragment>
        );
      })}
    </div>
  );
}
