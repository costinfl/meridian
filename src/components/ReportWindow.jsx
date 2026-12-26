import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../theme.js";
import { Modal } from "./Modal.jsx";
import { displayName } from "../models/project.js";
import { livingPeople } from "../models/living.js";
import { buildReport, reportTitle, REPORT_LIMIT } from "../report.js";
import { reportHtml } from "../reportHtml.js";
import { today } from "../conclusions/researchLog.js";
import { plain } from "../models/peopleSearch.js";
import { printPage } from "../hooks/printPage.js";
import { small, mini, input } from "./person/styles.js";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SCOPE_WORDS = [["person", "Only them"], ["ancestors", "Them and their ancestors"], ["descendants", "Them and their descendants"]];
const LIVING_WORDS = [["living", "As “Living”"], ["omit", "Leave out"], ["full", "In full"]];
const IMAGE_SIDE = 1400;   // pixels: sharp enough on paper, and many fit in one file
const CSS = `
.report-window { display: grid; grid-template-columns: 290px minmax(0, 1fr); gap: 18px; }
.report-window iframe { width: 100%; height: 68vh; border: 1px solid ${C.rule}; background: #fff; display: block; box-sizing: border-box; }
@media (max-width: 759px) { .report-window { grid-template-columns: minmax(0, 1fr); } .report-window iframe { height: 60vh; } }
`;

const asDataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
/** A picture ({ bytes, mimeType }) as an address inside the page, made smaller when it is larger than paper needs. */
export async function pictureAddress({ bytes, mimeType }, side) {
  const blob = new Blob([bytes], { type: mimeType });
  try {
    const bmp = await createImageBitmap(blob), k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    if (k === 1 && mimeType === "image/jpeg") return await asDataUrl(blob);
    const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(bmp.width * k)); canvas.height = Math.max(1, Math.round(bmp.height * k));
    const g = canvas.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height); g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch { return await asDataUrl(blob); }
}

/**
 * A report to print or keep (feature review, item 9): the choices, and the page as it will be. Nothing is saved with
 * the project. `loadEvidence()`: gedcomEvidence, or null without the evidence layer; `loadConflicts()`: openConflicts;
 * `loadImage(image)`, `loadPortrait({ source, frame })`: a picture's bytes, or null.
 */
export default function ReportWindow({ project, personId, loadEvidence = null, loadConflicts = null, loadImage = null, loadPortrait = null, onDownload, onClose, print = printPage }) {
  const person = project.people.find((p) => p.id === personId), name = displayName(person) || "Unnamed";
  const [f, setF] = useState({ scope: "person", generations: 4, living: "living", unverified: true, research: false, disputed: true, paged: false, chart: true, portraits: true, images: false, title: null, by: "" });
  const [evidence, setEvidence] = useState(undefined), [conflicts, setConflicts] = useState(loadConflicts ? undefined : []), [error, setError] = useState("");   // evidence: undefined while it is read
  useEffect(() => {
    let live = true;
    (loadEvidence ? loadEvidence() : Promise.resolve(null)).then((e) => { if (live) setEvidence(e); }).catch((e) => { if (live) { setEvidence(null); setError(`The records could not be read, so the report has only the sources you cited yourself: ${e.message}`); } });
    if (loadConflicts) loadConflicts().then((l) => { if (live) setConflicts(l); }).catch((e) => { if (live) { setConflicts([]); setError(`The records could not be compared with the facts, so conflicts are not in the report: ${e.message}`); } });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const { scope, living, unverified, research, disputed } = f, generations = Number(f.generations), title = f.title ?? reportTitle(name, scope);
  const content = useMemo(() => (evidence === undefined || conflicts === undefined ? null : buildReport(project, evidence, { rootId: personId, scope, generations, living, unverified, research, conflicts, disputed, day: today() })), [project, evidence, conflicts, disputed, personId, scope, generations, living, unverified, research]);

  // the pictures, one after another; each kept while the window is open, a missing one (null) not asked for again
  const kept = useRef(new Map()), [progress, setProgress] = useState(null), [pictures, setPictures] = useState(() => new Map());
  useEffect(() => {
    if (!content) return undefined;
    let live = true;
    const want = [
      ...(f.portraits && loadPortrait ? content.people.filter((p) => p.portrait).map((p) => [`portrait|${p.id}`, () => loadPortrait(p.portrait), 400]) : []),
      ...(f.images && loadImage ? content.images.map(({ image }) => [`image|${image.key}`, () => loadImage(image), IMAGE_SIDE]) : []),
    ];
    (async () => {
      const todo = want.filter(([key]) => !kept.current.has(key));
      for (let i = 0; i < todo.length && live; i++) {
        const [key, load, side] = todo[i];
        setProgress({ at: i + 1, of: todo.length });
        let address = null;
        try { const pic = await load(); address = pic?.bytes ? await pictureAddress(pic, side) : null; } catch { address = null; }
        kept.current.set(key, address);
      }
      if (!live) return;
      setPictures(new Map(want.map(([key]) => [key, kept.current.get(key)]).filter(([, a]) => a)));
      setProgress(null);
    })();
    return () => { live = false; };
  }, [content, f.portraits, f.images]); // eslint-disable-line react-hooks/exhaustive-deps

  const html = useMemo(() => (content?.people.length ? reportHtml({ ...content, title: title.trim() || name, by: f.by.trim() }, { chart: f.chart, images: f.images, paged: f.paged, pictures }) : ""), [content, title, name, f.by, f.chart, f.images, f.paged, pictures]);
  // the page itself, a moment after the last change; its links move within it, so it has an address of its own
  const [address, setAddress] = useState(null);
  useEffect(() => {
    if (!html) { setAddress(null); return undefined; }
    let url = null;
    const t = setTimeout(() => { url = URL.createObjectURL(new Blob([html], { type: "text/html" })); setAddress(url); }, 250);
    return () => { clearTimeout(t); if (url) URL.revokeObjectURL(url); };
  }, [html]);

  const busy = !content || !!progress, open = content?.conflicts ?? 0;
  const missing = content ? [...(f.portraits ? content.people.filter((p) => p.portrait && kept.current.get(`portrait|${p.id}`) === null) : []), ...(f.images ? content.images.filter((x) => kept.current.get(`image|${x.image.key}`) === null) : [])].length : 0;
  const anyLiving = useMemo(() => livingPeople(project.people).length > 0, [project.people]);
  const fileName = `${plain(title).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "report"}.html`;
  const line = { ...small, display: "block", color: C.ink }, group = { border: "none", padding: 0, margin: "0 0 12px" }, legend = { ...small, color: C.ink, fontWeight: 700, padding: 0 };
  return (
    <Modal title={`Report: ${name}`} testId="report-window" width={1180} onClose={onClose}>
      <style>{CSS}</style>
      <div className="report-window">
        <div>
          <fieldset style={group}><legend style={legend}>About</legend>
            {SCOPE_WORDS.map(([k, w]) => <label key={k} style={line}><input type="radio" name="report-scope" checked={scope === k} onChange={() => setF({ ...f, scope: k })} /> {w}</label>)}
            {scope !== "person" && <label style={{ ...line, marginTop: 4 }}>Generations <select value={f.generations} onChange={set("generations")} style={input}>{[1, 2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}<option value={30}>all</option></select></label>}
          </fieldset>
          <fieldset style={group}><legend style={legend}>Include</legend>
            {[["chart", "The family chart"], ["portraits", "Portraits"], ["images", `Images of the records${content?.images.length ? ` (${content.images.length})` : ""}`, !content?.images.length], ["research", "The research log"], ["unverified", "Facts not verified, marked"], ["disputed", `Conflicts not settled${open ? ` (${open})` : ""}`, !open]].map(([k, w, off]) => (
              <label key={k} style={{ ...line, opacity: off ? 0.6 : 1 }}><input type="checkbox" checked={f[k] && !off} disabled={!!off} onChange={set(k)} /> {w}</label>))}
            {scope !== "person" && <label style={{ ...line, marginTop: 6 }}><input type="checkbox" checked={f.paged} onChange={set("paged")} /> Each person on a new page</label>}
          </fieldset>
          {anyLiving && <fieldset style={group} data-testid="report-living"><legend style={legend}>Living people</legend>
            {LIVING_WORDS.map(([k, w]) => <label key={k} style={line}><input type="radio" name="report-living" checked={living === k} onChange={() => setF({ ...f, living: k })} /> {w}</label>)}
            {living !== "full" && <div style={small}>Names typed in other people's notes, conclusions, sources or research log are not searched: check those yourself.</div>}
          </fieldset>}
          <label style={{ ...line, marginBottom: 6 }}>Title<input value={title} onChange={set("title")} style={{ ...input, display: "block", width: "100%", boxSizing: "border-box" }} /></label>
          <label style={{ ...line, marginBottom: 10 }}>Prepared by<input value={f.by} placeholder="left out when empty" onChange={set("by")} style={{ ...input, display: "block", width: "100%", boxSizing: "border-box" }} /></label>
          <div data-testid="report-says" role="status" style={{ ...small, color: C.ink, marginBottom: 8 }}>
            {!content ? "Reading the records…" : content.rootWithheld ? <strong>{name} counts as living. Choose “In full” to print a report about them.</strong> : <>
              <div>{plural(content.people.length, "person", "people")}, {plural(content.notes.length, "source note")}{content.withheld ? `, ${plural(content.withheld, "living person", "living people")} not named` : ""}.</div>
              {content.left > 0 && <div>It stops at {REPORT_LIMIT} people, the nearest first; {content.left} more are not in it. Fewer generations, or a report from somebody further on, reach them.</div>}
              {open > 0 && <div style={{ color: C.focus }}>{plural(open, "conflict")} between records and these people's facts or parents {open === 1 ? "is" : "are"} not settled yet. {disputed ? "The report says so where it matters." : `The report does not mention ${open === 1 ? "it" : "them"}.`}</div>}
              {progress ? <div>Preparing the pictures: {progress.at} of {progress.of}…</div> : missing > 0 && <div>{plural(missing, "picture")} could not be read and {missing === 1 ? "is" : "are"} left out.</div>}
              {!progress && html.length > 10e6 && <div>The pictures make it large: about {Math.round(html.length / 1e6)} MB.</div>}
            </>}
          </div>
          {error && <div role="alert" style={{ ...small, color: C.focus, marginBottom: 8 }}>{error}</div>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button style={btnStyle(true)} disabled={busy || !html} title="The browser can also save it as a PDF" onClick={() => print(html)}>Print</button>
            <button style={btnStyle(false)} disabled={busy || !html} onClick={() => onDownload(new Blob([html], { type: "text/html" }), fileName)}>Save as a web page</button>
            <button style={mini} onClick={onClose}>Close</button>
          </div>
        </div>
        <div>{address ? <iframe title="The report" src={address} sandbox="allow-same-origin" /> : <div style={{ ...small, padding: 20 }}>{content?.rootWithheld ? "" : "Preparing the report…"}</div>}</div>
      </div>
    </Modal>
  );
}
