import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../theme.js";
import { displayName } from "../models/project.js";
import { formatFactDate } from "../models/factDate.js";
import { kinshipLabel, commonAncestors } from "../graph/kinship.js";
import { livingStatuses } from "../models/living.js";
import { setPortrait, removePortrait } from "../models/portrait.js";
import { updatePersonBasics } from "../models/personEdit.js";
import { chooseDisplayName, resetDisplayName, displayChoices, personaNameMap } from "../conclusions/displayName.js";
import { weighPerson, weighParents } from "../conclusions/conflicts.js";
import { useWeighing } from "../hooks/useConflicts.js";
import { WEIGH_CSS } from "./person/Weigh.jsx";
import { usePortraits } from "../hooks/usePortraits.js";
import FactsPart from "./person/FactsPart.jsx";
import FamilyPart from "./person/FamilyPart.jsx";
import RecordsPart from "./person/RecordsPart.jsx";
import SourcesPart from "./person/SourcesPart.jsx";
import ResearchPart from "./person/ResearchPart.jsx";
import DeletePart from "./person/DeletePart.jsx";
import Portrait from "./person/Portrait.jsx";
import PortraitPicker from "./person/PortraitPicker.jsx";
import { small, mini, input, head } from "./person/styles.js";

const AssociatesPart = lazy(() => import("./person/AssociatesPart.jsx"));   // reads the evidence library's graph

/** Why somebody counts as living or not (models/living.js), in words. */
export const LIVING_WHY = {
  set: () => "as you set it", death: () => "a death or burial is recorded", birth: (l) => (l ? "born less than 100 years ago" : "born over 100 years ago"),
  dates: (l) => (l ? "no birth; their dates are recent" : "their dates are over 100 years old"),
  relatives: (l) => (l ? "no dates; worked out from their children" : "their children's dates are old enough"), unknown: () => "no dates to tell",
};
const row = { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 };
const lifeLine = (word, f) => { const d = f ? formatFactDate(f) : "", said = [d, f?.place].filter(Boolean).join(", "); return said ? `${word} ${said}` : ""; };

const CSS = `
.person-head { display: flex; gap: 22px; align-items: flex-start; }
.person-columns { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 34px; align-items: start; }
.person-fact { display: grid; grid-template-columns: 128px minmax(0, 1fr); gap: 12px; }
@media (max-width: 899px) { .person-columns { grid-template-columns: minmax(0, 1fr); gap: 22px; } }
@media (max-width: 559px) { .person-head { gap: 14px; } .person-fact { grid-template-columns: minmax(0, 1fr); gap: 2px; } }
`;

/** Drawn once it comes into view: the graph of the records is not needed before. */
function InView({ children }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setSeen(true); }, { rootMargin: "200px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return <div ref={ref} style={{ minHeight: seen ? 0 : 40 }}>{seen && children}</div>;
}

const Part = ({ title, children }) => <div style={{ marginBottom: 22 }}><h3 style={{ font: "700 16px Fraunces, Georgia, serif", color: C.ink, margin: "0 0 8px" }}>{title}</h3>{children}</div>;

/**
 * Everything about one person on one page (feature review, round 2, 2026-12-22; before, the family panel).
 * @param {object} props
 *   project, personId, onChange(updater), onOpenPerson(id), onClose(), backTo: where onClose goes, in words
 *   focusId: the focus person of the timeline, to say how they are related; onFocus?(id), onShowTree?(id), onDelete?(id)
 *   records, research, focus: as RecordsPart; onEditFact?({kind, item}), onAddFactOf?(): the timeline's form
 *   focus: "records", or { compare: a fact's ref } to open its comparison
 *   agent?: { loadEvidence, loadConflicts, onDownload, onReview }, for research tasks
 *   storage?: for portraits; library?: the evidence library (associates, the names in the records)
 */
export default function PersonPage({ project, personId, onChange, onOpenPerson, onClose, backTo = "the timeline", focusId = null, onFocus = null, onShowTree = null, onReport = null,
  onDelete = null, records = undefined, research = false, focus = null, storage = null, library = null, onEditFact = null, onNewFact = null,
  onOpenPage = null, onUseFact, onDetach, onUndoDetach, onAddFact, onAddRelative, onLinkSame, onEditCouple = null, onAddAdoption = null, agent = null }) {
  const person = (project?.people ?? []).find((p) => p.id === personId) ?? null;
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [basics, setBasics] = useState(() => ({ name: person?.name ?? "", sex: person?.sex ?? "U" }));
  // an Undo or a change from elsewhere shows in the fields
  useEffect(() => { setBasics({ name: person?.name ?? "", sex: person?.sex ?? "U" }); }, [person?.name, person?.sex]);
  const status = useMemo(() => (person ? livingStatuses(project.people).get(personId) : null), [project?.people, personId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [names, setNames] = useState(() => new Map());
  useEffect(() => {
    let live = true;
    if (library && project) personaNameMap(library, project, personId).then((m) => live && setNames(m)).catch(() => {});
    return () => { live = false; };
  }, [library, project?.personaLinks, personId]); // eslint-disable-line react-hooks/exhaustive-deps
  const portraits = usePortraits({ people: useMemo(() => [person], [person]), sources: project?.sources, storage });
  // what the records say about their facts and parents (conflicts, 2026-12-23)
  const weighing = useWeighing(library, project, records);
  const weighed = useMemo(() => (weighing && person ? weighPerson(weighing.idx, project, personId, { ancestors: weighing.ancestors }) : []), [weighing, project, personId]); // eslint-disable-line react-hooks/exhaustive-deps
  const ties = useMemo(() => (weighing && person ? weighParents(weighing.idx, project, personId) : []), [weighing, project, personId]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = useRef(null);
  useEffect(() => { if (focus !== "records" && !focus?.compare) top.current?.scrollTo?.(0, 0); }, [personId]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = <button style={btnStyle(false)} onClick={onClose}>← Back to {backTo}</button>;
  if (!person) return (
    <div data-testid="person-page" role="main" style={{ flex: 1, padding: 24, font: "500 13px Archivo, sans-serif", color: C.ink }}>
      <p>This person is not in the open project. They may have been deleted, or belong to another project.</p>{back}
    </div>
  );

  const name = displayName(person) || "Unnamed";
  const apply = (fn) => { setError(""); try { fn(project); onChange(fn); } catch (e) { setError(e.message); } };   // refused changes are shown, not saved
  // the names found in their records, each spelling once; the one shown now stays in the list
  const choices = displayChoices(project, personId, names), chosen = choices.find((c) => c.isChosen) ?? null, spellings = [];
  for (const c of [chosen, ...choices].filter(Boolean)) if (c.name !== person.name && !spellings.some((x) => x.name === c.name)) spellings.push(c);
  const byId = Object.fromEntries(project.people.map((p) => [p.id, p])), centre = byId[focusId];
  const kin = centre && centre !== person ? kinshipLabel(byId, centre, person) : null;
  const relation = centre === person ? "The focus of the timeline" : kin ? `${kin} of ${displayName(centre)}` : "";
  const shared = centre && centre !== person ? commonAncestors(byId, focusId, personId).slice(0, 4) : [];
  const life = [lifeLine("Born", person.birth), lifeLine("Died", person.death)].filter(Boolean);

  return (
    <div ref={top} data-testid="person-page" role="main" aria-label={`Page of ${name}`} style={{ flex: 1, minHeight: 0, overflowY: "auto", background: C.paperHi }}>
      <style>{CSS + WEIGH_CSS}</style>
      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "14px 18px 60px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
          {back}
          <span style={{ flex: 1 }} />
          {onReport && <button style={btnStyle(false)} onClick={() => onReport(personId)}>Report…</button>}
          {onFocus && <button style={btnStyle(false)} onClick={() => onFocus(personId)}>Focus on the timeline</button>}
          {onShowTree && <button style={btnStyle(false)} onClick={() => onShowTree(personId)}>Show on the tree</button>}
        </div>

        <header className="person-head" style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <Portrait name={name} picture={portraits.get(personId) ?? null} />
            {storage && <button style={mini} onClick={() => setPicking(true)}>{person.portrait ? "Change portrait…" : "Add a portrait…"}</button>}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ font: "700 27px/1.15 Fraunces, Georgia, serif", color: C.ink, margin: 0, overflowWrap: "anywhere" }}>{name}</h2>
            {name !== person.name && <div style={small}>entered as {person.name}</div>}
            {relation && <div style={{ font: "italic 500 14px Fraunces, Georgia, serif", color: C.inkSoft, marginTop: 2 }}>{relation}</div>}
            {shared.length > 0 && <div data-testid="shared-ancestors" style={small}>Nearest common ancestors: {shared.map((c) => `${displayName(byId[c.id])} (${c.a} and ${c.b} generations up)`).join("; ")}</div>}
            <div data-testid="panel-dates" style={{ font: "400 13px/1.55 Archivo, sans-serif", color: C.ink, margin: "6px 0 12px" }}>{life.map((l) => <div key={l}>{l}</div>)}</div>
            <div style={row}>
              <span style={head}>Name</span>
              <input aria-label="Name" value={basics.name} onChange={(e) => setBasics({ ...basics, name: e.target.value })} style={{ ...input, flex: "1 1 180px", maxWidth: 340, minWidth: 0 }} />
              <select aria-label="Sex" value={basics.sex} onChange={(e) => setBasics({ ...basics, sex: e.target.value })} style={input}>
                <option value="M">man</option><option value="F">woman</option><option value="U">unknown</option>
              </select>
              <button style={mini} disabled={basics.name.trim() === person.name && basics.sex === (person.sex ?? "U")} onClick={() => apply((p) => updatePersonBasics(p, personId, basics))}>Save</button>
            </div>
            {spellings.length > 0 && (
              <div style={row}>
                <span style={head}>Shown as</span>
                <select aria-label="Shown as" value={chosen?.personaId ?? ""} style={{ ...input, maxWidth: "100%" }} title="The names their linked records give. Only what is shown changes: GEDCOM keeps the name above"
                  onChange={(e) => { const id = e.target.value; apply((p) => (id ? chooseDisplayName(p, personId, id, names) : resetDisplayName(p, personId))); }}>
                  <option value="">{person.name} (as entered)</option>
                  {spellings.map((c) => <option key={c.personaId} value={c.personaId}>{c.name} (in a record)</option>)}
                </select>
              </div>
            )}
            <div style={row}>
              <span style={head}>Living</span>
              <select aria-label="Living" value={person.living ?? ""} onChange={(e) => { const v = e.target.value || null; apply((p) => updatePersonBasics(p, personId, { living: v })); }} style={input}
                title="Living people's details are left out of a GEDCOM export unless you choose otherwise there">
                <option value="">automatic</option><option value="yes">yes</option><option value="no">no</option>
              </select>
              {!person.living && status && <span style={small} data-testid="living-auto">{status.living ? "counted as living" : "not living"}: {LIVING_WHY[status.why](status.living)}</span>}
            </div>
          </div>
        </header>
        {error && <div role="alert" style={{ font: "500 12.5px Archivo, sans-serif", color: C.focus, border: `1px solid ${C.focus}`, borderRadius: 3, padding: "6px 10px", marginBottom: 12 }}>{error}</div>}

        <div className="person-columns">
          <FactsPart project={project} personId={personId} records={records ?? null} onEdit={(f) => onEditFact?.(f)} onAdd={() => onNewFact?.()} onOpenPage={onOpenPage} weighed={weighed} onChange={onChange} openAt={focus?.compare ?? null} />
          <div style={{ minWidth: 0 }}>
            <Part title="Family"><FamilyPart project={project} personId={personId} apply={apply} onChange={onChange} onOpenPerson={onOpenPerson} onEditCouple={onEditCouple} onAddAdoption={onAddAdoption} ties={ties} onOpenPage={onOpenPage} /></Part>
            {records !== undefined && <Part title="Records"><RecordsPart focus={focus === "records"} records={records} person={person} research={research} onOpenPage={onOpenPage} onUseFact={onUseFact} onDetach={onDetach} onUndoDetach={onUndoDetach} onAddFact={onAddFact} onAddRelative={onAddRelative} onLinkSame={onLinkSame} /></Part>}
            {library && <Part title="Associates"><InView><Suspense fallback={<div style={small}>Reading…</div>}><AssociatesPart library={library} project={project} personId={personId} onOpenPerson={onOpenPerson} onOpen={onOpenPage} /></Suspense></InView></Part>}
            <Part title="Research"><ResearchPart key={personId} project={project} personId={personId} onChange={onChange} agent={agent ? { ...agent, library, storage } : null} /></Part>
            <Part title="Sources"><SourcesPart project={project} personId={personId} storage={storage} /></Part>
          </div>
        </div>
        {onDelete && <div style={{ borderTop: `1px solid ${C.rule}`, paddingTop: 12, marginTop: 8 }}><DeletePart project={project} personId={personId} onDelete={onDelete} onError={setError} /></div>}
      </div>
      {picking && <PortraitPicker person={person} name={name} sources={project.sources ?? []} storage={storage} onClose={() => setPicking(false)}
        onRemove={person.portrait ? () => { onChange((p) => removePortrait(p, personId)); setPicking(false); } : null}
        onSave={({ portrait, source }) => { onChange((p) => setPortrait(source ? { ...p, sources: [...(p.sources ?? []), source] } : p, personId, portrait)); setPicking(false); }} />}
    </div>
  );
}
