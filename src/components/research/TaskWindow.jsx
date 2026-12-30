import React, { useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { Modal } from "../Modal.jsx";
import { displayName } from "../../models/project.js";
import { plain } from "../../models/peopleSearch.js";
import { GOAL_GROUPS, livingAround, namesLeft, readTaskContext, researchTask } from "../../researchTask.js";
import { saveTask, today } from "../../conclusions/researchLog.js";
import { small, mini, input } from "../person/styles.js";

const CSS = `
.task-window { display: grid; grid-template-columns: 380px minmax(0, 1fr); gap: 18px; }
.task-window textarea.task-text { width: 100%; height: 66vh; box-sizing: border-box; resize: vertical; }
@media (max-width: 799px) { .task-window { grid-template-columns: minmax(0, 1fr); } .task-window textarea.task-text { height: 45vh; } }
`;
const WHY = { set: "you said so", birth: "from the year of birth", dates: "from their dates", relatives: "from their family", unknown: "nothing says otherwise" };
const line = { ...small, display: "flex", gap: 6, alignItems: "baseline", color: C.ink, margin: "0 0 5px", overflowWrap: "anywhere" };
const group = { border: "none", padding: 0, margin: "0 0 14px", minWidth: 0 }, legend = { ...small, color: C.ink, fontWeight: 700, padding: 0, marginBottom: 4 };

/**
 * A research task for an AI agent (ADR-0010): what to look for, who living may be named, and the whole text before it
 * leaves. The task is noted in the project when it is copied or saved, so its answer is recognised.
 * @param {{ project, personId, library, loadEvidence(), loadConflicts(), onChange(updater), onDownload(blob, name), onClose() }} props
 */
export default function TaskWindow({ project, personId, library = null, loadEvidence = null, loadConflicts = null, onChange, onDownload, onClose }) {
  const person = project.people.find((p) => p.id === personId), name = displayName(person) || "Unnamed";
  const [taskId] = useState(() => crypto.randomUUID());
  const [read, setRead] = useState(null), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const evidence = loadEvidence ? await loadEvidence() : null;
      return { evidence, conflicts: loadConflicts ? await loadConflicts() : [], ...(await readTaskContext({ library, project, personId, evidence })) };
    })().then((r) => { if (live) setRead(r); }).catch((e) => { if (live) { setError(`The records could not be read, so the task has only what is in the tree: ${e.message}`); setRead({ evidence: null, conflicts: [], places: new Map(), others: new Map() }); } });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const living = useMemo(() => livingAround(project, personId), [project, personId]);
  const [named, setNamed] = useState([]), [off, setOff] = useState(() => new Map()), [own, setOwn] = useState(""), [said, setSaid] = useState("");
  const made = useMemo(() => {
    if (!read) return null;
    const make = (chosen) => researchTask(project, read.evidence, { personId, taskId, named, ...read, own, day: today(), chosen });
    const first = make(null);
    return off.size ? make(first.all.filter((g) => off.get(g.id) ?? g.on).map((g) => g.id)) : first;
  }, [project, read, personId, taskId, named, own, off]);
  useEffect(() => setSaid(""), [made?.text]);   // noting the task changes the project, not the text
  const left = useMemo(() => (made?.text ? namesLeft(project, made.text, named) : []), [made, project, named]);

  const note = () => onChange((p) => saveTask(p, { id: taskId, personId, goals: made.goals, createdAt: new Date().toISOString() }));
  const copy = async () => {
    try { await navigator.clipboard.writeText(made.text); note(); setSaid("Copied. Paste it to the agent; bring its answer back with “Read the agent's answer…”."); }
    catch { setSaid("The browser did not allow copying. Select the text and copy it, or save the file."); note(); }
  };
  const save = () => { onDownload(new Blob([made.text], { type: "text/markdown" }), `research-task-${plain(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "person"}.md`); note(); setSaid("Saved. Give the file to the agent; bring its answer back with “Read the agent's answer…”."); };
  const tick = (id, on) => setNamed(on ? [...named, id] : named.filter((x) => x !== id));
  const ready = !!made?.text;
  return (
    <Modal title={`Research task: ${name}`} testId="task-window" width={1180} onClose={onClose}>
      <style>{CSS}</style>
      <div className="task-window">
        <div style={{ minWidth: 0 }}>
          <p style={{ ...small, margin: "0 0 12px" }}>A text for an AI agent that can search the web. You start the agent yourself, wherever you use it. Meridian sends nothing.</p>
          {living.length > 0 && (
            <fieldset style={group} data-testid="task-living"><legend style={legend}>Living people</legend>
              <div style={{ ...small, marginBottom: 6 }}>The task goes to an outside service, and the agent types names into websites. Living people are named only if you tick them.</div>
              {living.map((p) => <label key={p.id} style={line}><input type="checkbox" checked={named.includes(p.id)} onChange={(e) => tick(p.id, e.target.checked)} /><span>{p.name}{p.relation ? `, ${p.relation}` : <b>, the person of this task</b>} <span style={{ color: C.inkSoft }}>({WHY[p.why] ?? "counted as living"})</span></span></label>)}
            </fieldset>)}
          {made?.withheld ? <p role="status" style={{ ...small, color: C.focus }}>{name} counts as living. Tick them above to write a task about them, or say on their page that they are not living.</p> : <>
            {GOAL_GROUPS.map(([key, title]) => { const goals = made?.all.filter((g) => g.group === key) ?? []; return goals.length > 0 && (
              <fieldset key={key} style={group} data-testid={`task-${key}`}><legend style={legend}>{title}</legend>
                {goals.map((g) => <label key={g.id} style={line}><input type="checkbox" checked={off.get(g.id) ?? g.on} onChange={(e) => setOff(new Map(off).set(g.id, e.target.checked))} /><span>{g.text}</span></label>)}
              </fieldset>); })}
            <label style={{ ...legend, display: "block", marginBottom: 12 }}>In your own words
              <textarea value={own} onChange={(e) => setOwn(e.target.value)} rows={3} placeholder="One question on each line" style={{ ...input, display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, fontWeight: 400 }} /></label></>}
        </div>
        <div style={{ minWidth: 0 }}>
          {!made && <div style={{ ...small, padding: 20 }}>Reading the records…</div>}
          {ready && <>
            <label style={{ ...legend, display: "block" }}>The whole text, as it will leave
              <textarea className="task-text" readOnly value={made.text} style={{ ...input, font: "400 11.5px/1.5 'IBM Plex Mono', monospace", display: "block", marginTop: 4 }} /></label>
            <div role="status" data-testid="task-says" style={{ ...small, color: C.ink, margin: "8px 0" }}>
              {left.length > 0 && <div style={{ color: C.focus }}>Something you typed still names {left.map((p) => p.name).join(", ")}, who may be living. Look for {left.length === 1 ? "the name" : "the names"} in the text before you give it away.</div>}
              {living.length > 0 && !left.length && <div>Notes and conclusions you typed are in it as they are. Look through them for names of living people: only full names are searched for.</div>}
              {made.leftOut > 0 && <div>{made.leftOut === 1 ? "1 entry" : `${made.leftOut} entries`} of the research log {made.leftOut === 1 ? "is" : "are"} also about somebody living, and not in it.</div>}
              {said && <div>{said}</div>}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <button style={btnStyle(true)} onClick={copy}>Copy the task</button>
              <button style={btnStyle(false)} onClick={save}>Save as a file</button>
              <button style={mini} onClick={onClose}>Close</button>
            </div></>}
          {error && <div role="alert" style={{ ...small, color: C.focus, marginTop: 8 }}>{error}</div>}
        </div>
      </div>
    </Modal>
  );
}
