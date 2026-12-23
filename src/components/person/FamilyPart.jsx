import React, { useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import PeoplePicker from "../PeoplePicker.jsx";
import { displayName } from "../../models/project.js";
import { formatFactDate } from "../../models/factDate.js";
import CoupleFacts from "../CoupleFacts.jsx";
import { familyOfCouple } from "../../models/coupleFacts.js";
import { COUPLE_FACTS, coupleFactOf, parentLinks, setAdoptive } from "../../models/families.js";
import { sameButView } from "../../conclusions/deletePerson.js";
import { markParent, unmarkParent, parentRef } from "../../conclusions/conflicts.js";
import Conclusion from "./Conclusion.jsx";
import { small, mini, head, quiet } from "./styles.js";
import { createPerson, setParent, addSpouse, removeSpouse, addChild, familyOf } from "../../models/personEdit.js";

// The family on the person page (Phase 9 review, d; a page since 2026-12-22). Families stay the source of truth; the timeline's kinship labels and Matches follow at once.

const row = { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 };
const under = { margin: "-3px 0 8px 76px" };
const group = { ...small, fontWeight: 700, color: C.ink, margin: "4px 0" };
const years = (p) => (p ? `${p.birth?.year ?? "?"}–${p.death?.year ?? "…"}` : "");
/** Full birth and death dates, for a hover title (day and month when known). */
const fullDates = (p) => [p?.birth?.year && `born ${formatFactDate(p.birth)}`, p?.death?.year && `died ${formatFactDate(p.death)}`].filter(Boolean).join("; ");
/** A picker of people by name or year; a name typed can also be a new person. */
function PickPerson({ label, hint = label, people, exclude = [], onPick, sex }) {
  const options = useMemo(() => people.filter((p) => !exclude.includes(p.id) && (!sex || !p.sex || p.sex === "U" || p.sex === sex)), [people, exclude, sex]);
  return <PeoplePicker label={label} placeholder={`${hint}: name or year`} people={options} onPick={(p) => onPick({ id: p.id })} onNew={(newName) => onPick({ newName })} />;
}

/**
 * The family of a person: parents by birth and adoptive, spouses with their marriage and divorce, children, godparents.
 * @param {{ project, personId, apply(fn), onChange(updater), onOpenPerson(id), onEditCouple?, onAddAdoption? }} props
 *   ties: weighParents(…), the records that name another parent; onOpenPage?(open)
 *   apply: a change that can be refused (the page shows why); onChange receives a function (project) => project
 */
export default function FamilyPart({ project, personId, apply, onChange, onOpenPerson, onEditCouple = null, onAddAdoption = null, ties = [], onOpenPage = null }) {
  const fam = useMemo(() => familyOf(project, personId), [project, personId]);
  const [addAdoptive, setAddAdoptive] = useState(false);   // the second group, opened before anybody is in it
  const [joined, setJoined] = useState(null);   // { before, after }: Undo of a join, while nothing else changed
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
    // what the records say against this parent, and why the researcher keeps them (conflicts, 2026-12-23)
    const against = current ? ties.filter((t) => t.parentId === current.id) : [];
    return (
      <React.Fragment key={kind + role}><div style={row} data-testid={adoptive ? `panel-adoptive-${role}` : `panel-${role}`}>
        <span style={head}>{role === "father" ? "Father" : "Mother"}</span>
        {current ? <span>{link(current)} <span style={small} title={fullDates(current)}>{years(current)}</span></span>
          : <span style={small}>{stays ? `${displayName(other)}, the ${role} by birth` : adoptive ? "none" : "not known"}</span>}
        {current && !other && <label style={{ ...small, display: "inline-flex", gap: 4, alignItems: "center" }} title="Not a parent by birth: their age at the birth is not checked">
          <input type="checkbox" aria-label={`Adoptive ${role}`} checked={adoptive} onChange={(e) => { const on = e.target.checked; apply((p) => setAdoptive(p, personId, role, on)); }} />adoptive</label>}
        {current && <button style={mini} aria-label={adoptive ? `Remove ${said}` : undefined} onClick={() => apply((p) => setParent(p, personId, role, null, { adoptive }))}>Remove</button>}
        <PickPerson label={current ? `Change ${said}` : `Set ${said}`} hint={`${current ? "Change" : "Set"} ${role}`} people={people} exclude={[personId]} sex={role === "father" ? "M" : "F"}
          onPick={(pick) => confirmReplace(current, said) && withPick(pick, role === "father" ? "M" : "F", (p, id) => setParent(p, personId, role, id, { adoptive }))} />
      </div>
      {current && (
        <div style={under}>
          {against.map((t) => (
            <div key={t.recordId + t.otherName} data-testid="tie-conflict" style={{ ...small, marginBottom: 3 }}>
              <span style={{ color: t.state === "open" ? C.focus : C.inkSoft, fontWeight: t.state === "open" ? 600 : 400 }}>{`A ${t.kind}${t.when ? ` of ${t.when}` : ""} names ${t.otherName} as ${role}.`}</span>{" "}
              {t.open && onOpenPage && <><button style={quiet} onClick={() => onOpenPage(t.open)}>Open the page</button>{" "}</>}
              {t.state === "open" ? <button style={mini} onClick={() => onChange((p) => markParent(p, t))}>Not a conflict</button>
                : <>You said it is not a conflict. <button style={quiet} onClick={() => onChange((p) => unmarkParent(p, t))}>Undo</button></>}
            </div>
          ))}
          <Conclusion project={project} subject={parentRef(personId, current.id)} about={`${displayName(current)} as ${said}`} onChange={onChange} />
        </div>
      )}
      </React.Fragment>
    );
  };
  const link = (p) => <button style={{ ...mini, border: "none", textDecoration: "underline", padding: 0 }} onClick={() => onOpenPerson(p.id)}>{displayName(p)}</button>;

  return (
      <div data-testid="person-family">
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
              <CoupleFacts project={project} family={familyOfCouple(project, personId, s.id)} onEdit={onEditCouple} apply={apply} onJoined={(before, after) => setJoined({ before, after })} />
              {familyOfCouple(project, personId, s.id) && <div style={{ flexBasis: "100%", marginLeft: 76 }}><Conclusion project={project} subject={{ kind: "family", id: familyOfCouple(project, personId, s.id).id }} about={`${displayName(s)} as spouse`} onChange={onChange} /></div>}</React.Fragment>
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

        <div style={{ ...small, marginTop: 8 }}>
          A child added here keeps their other parent. Changes are saved with the project; the kinship labels follow at once.
        </div>

      </div>
  );
}
