import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../theme.js";
import { Modal } from "./Modal.jsx";
import RecordRow from "./RecordRow.jsx";
import PeoplePicker from "./PeoplePicker.jsx";
import { displayName } from "../models/project.js";
import { formatFactDate } from "../models/factDate.js";
import CoupleFacts from "./CoupleFacts.jsx";
import { familyOfCouple } from "../models/coupleFacts.js";
import { COUPLE_FACTS, coupleFactOf, parentLinks, setAdoptive } from "../models/families.js";
import { livingStatuses } from "../models/living.js";
import { deletionSummary, sameButView } from "../conclusions/deletePerson.js";
import { createPerson, updatePersonBasics, setParent, addSpouse, removeSpouse, addChild, familyOf } from "../models/personEdit.js";

// Person panel (Phase 9 review, d): name, sex, father, mother, spouses and children, edited in the app. Families stay
// the source of truth; the timeline's kinship labels and Matches follow at once.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px" };
const row = { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 };
const head = { font: "700 11px Archivo, sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: C.inkSoft, width: 70 };
const group = { ...small, fontWeight: 700, color: C.ink, margin: "4px 0" };
const years = (p) => (p ? `${p.birth?.year ?? "?"}–${p.death?.year ?? "…"}` : "");
/** Full birth and death dates, for a hover title (day and month when known). */
const fullDates = (p) => [p?.birth?.year && `born ${formatFactDate(p.birth)}`, p?.death?.year && `died ${formatFactDate(p.death)}`].filter(Boolean).join("; ");
/** Why somebody counts as living or not (models/living.js), in words. */
export const LIVING_WHY = {
  set: () => "as you set it", death: () => "a death or burial is recorded", birth: (l) => (l ? "born less than 100 years ago" : "born over 100 years ago"),
  dates: (l) => (l ? "no birth; their dates are recent" : "their dates are over 100 years old"),
  relatives: (l) => (l ? "no dates; worked out from their children" : "their children's dates are old enough"), unknown: () => "no dates to tell",
};

/** A picker of people by name or year; a name typed can also be a new person. */
function PickPerson({ label, hint = label, people, exclude = [], onPick, sex }) {
  const options = useMemo(() => people.filter((p) => !exclude.includes(p.id) && (!sex || !p.sex || p.sex === "U" || p.sex === sex)), [people, exclude, sex]);
  return <PeoplePicker label={label} placeholder={`${hint}: name or year`} people={options} onPick={(p) => onPick({ id: p.id })} onNew={(newName) => onPick({ newName })} />;
}

/**
 * @param {{ project, personId, onChange: (updater) => void, onOpenPerson: (id) => void, onClose }} props
 * onChange receives a function (project) => project, applied to the latest project.
 */
/** What a deletion takes away, in words (only the parts there are). */
export function describeDeletion(s) {
  const n = (k, one, many = `${one}s`) => (k ? `${k} ${k === 1 ? one : many}` : null);
  const family = [n(s.parents, "parent"), n(s.spouses, "spouse"), n(s.children, "child", "children")].filter(Boolean);
  return [
    n(s.facts, "fact"),
    family.length ? `the links to ${family.join(", ")}` : null,
    s.linked + s.proposed ? `${n(s.linked + s.proposed, "record link")} (the people in the records go back to Matches)` : null,
    n(s.evidence, "evidence attachment"),
    s.undatedCouple ? `${n(s.undatedCouple, "marriage or divorce", "marriages or divorces")} without a year` : null,
  ].filter(Boolean);
}

// records = usePersonRecords(…)[personId] with the evidence layer on (null: no Records section); research: waiting
// records and "Use for a fact…" (records in the Family panel, reviewer's choices 2026-12-16)
/** Every record linked to the person, by date (undated last); research mode adds those waiting in Matches. */
function RecordsSection({ records, person, research, onOpenPage, onUseFact, onDetach, onUndoDetach, onAddFact, onAddRelative, onLinkSame, focus = false }) {
  // opened from a lane's "Show all records…" (PR #35 review, a): bring the section into view
  const ref = useRef(null);
  useEffect(() => { if (focus) ref.current?.scrollIntoView?.({ block: "start" }); }, [focus]);
  const [onlyUnused, setOnlyUnused] = useState(false);
  const list = records?.list ?? [];
  const unused = list.filter((r) => !r.used.length);
  const waiting = research ? records?.waitingList ?? [] : [];
  const shown = onlyUnused ? unused : list;
  const row = (r) => <RecordRow key={r.recordId} r={r} person={person} research={research} showYear onOpenPage={onOpenPage} onUseFact={onUseFact} onDetach={onDetach} onUndoDetach={onUndoDetach} onAddFact={onAddFact} onAddRelative={onAddRelative} onLinkSame={onLinkSame} />;
  return (
    <div ref={ref} data-testid="panel-records" style={{ marginTop: 10, paddingTop: 8, borderTop: `1px solid ${C.rule}` }}>
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", marginBottom: 6 }}>
        <span style={{ ...head, width: "auto" }}>Records</span>
        <span data-testid="panel-records-count" style={small}>
          {records === null ? "Reading…" : list.length ? `${list.length} record${list.length === 1 ? "" : "s"}${unused.length ? ` · ${unused.length} not used yet` : ""}${records.undated ? ` · ${records.undated} undated` : ""}` : "No records linked yet: accept them in Evidence → Matches."}
        </span>
        {onOpenPage && <button style={mini} onClick={() => onOpenPage({ section: "archives", archives: { personId: person.id } })}
          title="Search the National Archives' name indexes (through Stare Civilă IDX Finder) for this person">Find in Archives indexes</button>}
        {onOpenPage && <button style={mini} onClick={() => onOpenPage({ section: "archives", archives: { personId: person.id, around: true } })}
          title="Their surname in the Archives indexes, in the counties of their places, from 30 years before their birth to 10 after their death: parents, brothers and sisters, children">Search around them</button>}
        {list.length > 0 && (
          <span role="group" aria-label="Show" style={{ display: "inline-flex", gap: 4 }}>
            <button style={{ ...mini, fontWeight: onlyUnused ? 500 : 700 }} aria-pressed={!onlyUnused} onClick={() => setOnlyUnused(false)}>all</button>
            <button style={{ ...mini, fontWeight: onlyUnused ? 700 : 500 }} aria-pressed={onlyUnused} onClick={() => setOnlyUnused(true)}>not used yet</button>
          </span>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 260, overflowY: "auto" }}>
        {shown.map(row)}
        {onlyUnused && !unused.length && list.length > 0 && <div style={small}>Every record is evidence for a fact.</div>}
      </div>
      {waiting.length > 0 && (
        <div data-testid="panel-records-waiting" style={{ marginTop: 8 }}>
          <div style={{ ...small, color: C.ink, marginBottom: 4 }}>Waiting in Matches ({waiting.length}): suggested for this person, not accepted yet</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{waiting.map(row)}</div>
        </div>
      )}
    </div>
  );
}

export default function PersonPanel({ project, personId, onChange, onOpenPerson, onClose, onDelete = null, focus = null, records = undefined, research = false, onOpenPage = null, onUseFact = null, onDetach = null, onUndoDetach = null, onAddFact = null, onAddRelative = null, onLinkSame = null, onEditCouple, onAddAdoption = null }) {
  const fam = useMemo(() => familyOf(project, personId), [project, personId]);
  const [error, setError] = useState("");
  const [addAdoptive, setAddAdoptive] = useState(false);   // the second group, opened before anybody is in it
  const [confirming, setConfirming] = useState(false);
  const [basics, setBasics] = useState(() => ({ name: fam?.person.name ?? "", sex: fam?.person.sex ?? "U" }));
  const [joined, setJoined] = useState(null);   // { before, after }: Undo of a join, while nothing else changed
  const status = useMemo(() => livingStatuses(project.people).get(personId), [project.people, personId]);
  if (!fam) return null;
  const { person } = fam;
  // removing a spouse takes the couple's marriage with it: asked first
  const removeSpouseAsked = (s) => {
    const f = familyOfCouple(project, personId, s.id);
    const has = COUPLE_FACTS.filter((w) => coupleFactOf(f, w));
    if (has.length && !window.confirm(`Remove ${displayName(s)} as spouse? Their ${has.join(" and ")} go${has.length > 1 ? "" : "es"} too, from both timelines.`)) return;
    apply((p) => removeSpouse(p, personId, s.id));
  };
  const people = [...(project.people ?? [])].sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const apply = (fn) => {
    setError("");
    try { const next = fn(project); onChange(() => next); } catch (e) { setError(e.message); }
  };
  // resolve a pick: an existing id, or a new person created first
  const withPick = (pick, sex, fn) => apply((p) => {
    if (pick.id) return fn(p, pick.id);
    const r = createPerson(p, { name: pick.newName, sex });
    return fn(r.project, r.person.id);
  });
  const confirmReplace = (current, role) => !current || window.confirm(`Replace ${displayName(current)} as ${role}?`);
  // the parents by birth and, once there is one or it is asked for, the adoptive ones as a second group
  const hasAdoptive = !!(fam.parents.adoptive.father || fam.parents.adoptive.mother), twoSets = hasAdoptive || addAdoptive;
  const parentRow = (kind, role) => {
    const current = fam.parents[kind][role], other = fam.parents[kind === "birth" ? "adoptive" : "birth"][role];
    const adoptive = kind === "adoptive", said = adoptive ? `adoptive ${role}` : role;
    // a step-parent's adoption: the other parent, by birth, is in that family too
    const stays = adoptive && !current && other && [person.adoptedBy ? person : null, person.adoptiveParents].some((x) => x?.[`${role}Id`] === other.id);
    return (
      <div key={kind + role} style={row} data-testid={adoptive ? `panel-adoptive-${role}` : `panel-${role}`}>
        <span style={head}>{role === "father" ? "Father" : "Mother"}</span>
        {current ? <span>{link(current)} <span style={small} title={fullDates(current)}>{years(current)}</span></span>
          : <span style={small}>{stays ? `${displayName(other)}, the ${role} by birth` : adoptive ? "none" : "not known"}</span>}
        {current && !other && <label style={{ ...small, display: "inline-flex", gap: 4, alignItems: "center" }} title="Not a parent by birth: their age at the birth is not checked">
          <input type="checkbox" aria-label={`Adoptive ${role}`} checked={adoptive} onChange={(e) => { const on = e.target.checked; apply((p) => setAdoptive(p, personId, role, on)); }} />adoptive</label>}
        <PickPerson label={current ? `Change ${said}` : `Set ${said}`} hint={`${current ? "Change" : "Set"} ${role}`} people={people} exclude={[personId]} sex={role === "father" ? "M" : "F"}
          onPick={(pick) => confirmReplace(current, said) && withPick(pick, role === "father" ? "M" : "F", (p, id) => setParent(p, personId, role, id, { adoptive }))} />
        {current && <button style={mini} aria-label={adoptive ? `Remove ${said}` : undefined} onClick={() => apply((p) => setParent(p, personId, role, null, { adoptive }))}>Remove</button>}
      </div>
    );
  };
  const link = (p) => <button style={{ ...mini, border: "none", textDecoration: "underline", padding: 0 }} onClick={() => onOpenPerson(p.id)}>{displayName(p)}</button>;

  return (
    <Modal title={`Family of ${displayName(fam.person)}`} onClose={onClose} width={560}>
      <div data-testid="person-panel">
        <div style={row}>
          <span style={head}>Name</span>
          <input aria-label="Name" value={basics.name} onChange={(e) => setBasics({ ...basics, name: e.target.value })} style={{ ...input, flex: "1 1 200px" }} />
          <select aria-label="Sex" value={basics.sex} onChange={(e) => setBasics({ ...basics, sex: e.target.value })} style={input}>
            <option value="M">man</option><option value="F">woman</option><option value="U">unknown</option>
          </select>
          <button style={mini} disabled={basics.name.trim() === fam.person.name && basics.sex === fam.person.sex} onClick={() => apply((p) => updatePersonBasics(p, personId, basics))}>Save</button>
        </div>
        {fullDates(fam.person) && <div style={{ ...small, margin: "-2px 0 6px 76px" }} data-testid="panel-dates">{fullDates(fam.person)}</div>}
        <div style={row}>
          <span style={head}>Living</span>
          <select aria-label="Living" value={fam.person.living ?? ""} onChange={(e) => apply((p) => updatePersonBasics(p, personId, { living: e.target.value || null }))} style={input}
            title="Living people's details are left out of a GEDCOM export unless you choose otherwise there">
            <option value="">automatic</option><option value="yes">yes</option><option value="no">no</option>
          </select>
          {!fam.person.living && status && <span style={small} data-testid="living-auto">{status.living ? "counted as living" : "not living"}: {LIVING_WHY[status.why](status.living)}</span>}
        </div>

        {!twoSets && ["father", "mother"].map((role) => parentRow("birth", role))}
        {twoSets && (
          <div data-testid="panel-by-birth" role="group" aria-label="Parents by birth"><div style={group}>Parents by birth</div>{["father", "mother"].map((role) => parentRow("birth", role))}</div>
        )}
        {twoSets && (
          <div data-testid="panel-adoptive" role="group" aria-label="Adoptive parents"><div style={group}>Adoptive parents</div>{["father", "mother"].map((role) => parentRow("adoptive", role))}</div>
        )}
        {!twoSets && (fam.father || fam.mother) && <div style={{ ...small, margin: "0 0 6px 76px" }}><button style={mini} onClick={() => setAddAdoptive(true)}>Add adoptive parents…</button></div>}

        {hasAdoptive && onAddAdoption && !(fam.person.events ?? []).some((e) => e.type === "adoption") && (
          <div style={{ ...small, margin: "0 0 6px 76px" }}><button style={mini} onClick={() => onAddAdoption(personId)}>Add the adoption to the timeline…</button></div>
        )}

        <div style={row} data-testid="panel-spouses">
          <span style={head}>Spouses</span>
          {fam.spouses.length ? fam.spouses.map((s) => (
            <React.Fragment key={s.id}><span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>{link(s)}
              <button style={mini} aria-label={`Remove spouse ${displayName(s)}`} onClick={() => removeSpouseAsked(s)}>×</button></span>
              <CoupleFacts project={project} family={familyOfCouple(project, personId, s.id)} onEdit={onEditCouple} apply={apply} onJoined={(before, after) => setJoined({ before, after })} /></React.Fragment>
          )) : <span style={small}>none</span>}
          <PickPerson label="Add spouse" people={people} exclude={[personId, ...fam.spouses.map((s) => s.id)]}
            sex={fam.person.sex === "M" ? "F" : fam.person.sex === "F" ? "M" : null}
            onPick={(pick) => withPick(pick, fam.person.sex === "M" ? "F" : fam.person.sex === "F" ? "M" : "U", (p, id) => addSpouse(p, personId, id))} />
        </div>

        {joined && sameButView(project, joined.after) && (
          <div role="status" data-testid="joined" style={{ ...small, color: C.ink, margin: "0 0 6px 76px" }}>Joined: it is now one entry on both timelines.{" "}
            <button style={mini} onClick={() => { const { before } = joined; setJoined(null); onChange(() => before); }}>Undo</button></div>
        )}

        <div style={row} data-testid="panel-children">
          <span style={head}>Children</span>
          {fam.children.length ? fam.children.map((c) => <span key={c.id}>{link(c)} <span style={small} title={fullDates(c)}>{years(c)}{parentLinks(c).find((x) => x.id === personId)?.adoptive ? " (adopted)" : ""}</span></span>) : <span style={small}>none</span>}
          <PickPerson label="Add child" people={people} exclude={[personId, ...fam.children.map((c) => c.id)]}
            onPick={(pick) => withPick(pick, "U", (p, id) => addChild(p, personId, id))} />
        </div>

        {/* godparent ties (relatives from a record, 2026-12-17): shown when there are any; × removes the tie */}
        {[["godparents", "Godparents", (r) => r.personBId === personId, (r) => r.personAId], ["godchildren", "Godchildren", (r) => r.personAId === personId, (r) => r.personBId]].map(([id, title, mine, otherOf]) => {
          const ties = (project.relationships ?? []).filter((r) => r.type === "godparent" && r.status !== "rejected" && mine(r) && people.some((q) => q.id === otherOf(r)));
          if (!ties.length) return null;
          return (
            <div key={id} style={row} data-testid={`panel-${id}`}>
              <span style={head}>{title}</span>
              {ties.map((r) => { const o = people.find((q) => q.id === otherOf(r)); return (
                <span key={r.id} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>{link(o)}{r.status === "candidate" && <span style={small}>(possible)</span>}
                  <button style={mini} aria-label={`Remove ${id === "godparents" ? "godparent" : "godchild"} ${displayName(o)}`} onClick={() => apply((p) => ({ ...p, relationships: (p.relationships ?? []).filter((x) => x.id !== r.id) }))}>×</button></span>
              ); })}
            </div>
          );
        })}

        {records !== undefined && <RecordsSection focus={focus === "records"} records={records} person={fam.person} research={research} onOpenPage={onOpenPage} onUseFact={onUseFact} onDetach={onDetach} onUndoDetach={onUndoDetach} onAddFact={onAddFact} onAddRelative={onAddRelative} onLinkSame={onLinkSame} />}

        {error && <div role="alert" style={{ ...small, color: C.focus }}>{error}</div>}
        <div style={{ ...small, marginTop: 8 }}>
          A child added here keeps their other parent. Changes are saved with the project; the kinship labels follow at once.
        </div>

        {onDelete && (() => {
          const s = deletionSummary(project, personId);
          const parts = describeDeletion(s);
          return (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.rule}` }}>
              {!confirming ? (
                <button style={mini} disabled={s.last} title={s.last ? "A project needs at least one person" : undefined} onClick={() => setConfirming(true)}>Delete person…</button>
              ) : (
                <div data-testid="delete-confirm" style={{ ...small, color: C.ink }}>
                  <div><strong>Delete {s.name}?</strong> {parts.length ? `This removes ${parts.join("; ")}.` : "They have no facts or links."}</div>
                  <div style={{ marginTop: 2 }}>The documents and what was read in them are kept. You can undo right after.</div>
                  <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                    <button style={{ ...mini, background: C.focus, color: C.paperHi, borderColor: C.focus }} onClick={() => { setError(""); try { onDelete(personId); } catch (e) { setError(e.message); } }}>Delete</button>
                    <button style={mini} onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </Modal>
  );
}
