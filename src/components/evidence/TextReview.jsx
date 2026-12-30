import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { uncertainSpans, activeAnnotations } from "../../evidence/domain/reading.js";
import { hasOldScript, toLatin } from "../../evidence/domain/transliterate.js";
import { needsReview, orientationSuggestionOf, setAsideOrientation, wordConfidencesOf } from "../../ingest/pipeline.js";
import { currentRegionsOf, doubtfulSpans } from "../../evidence/index.js";
import RegionOverlay from "./RegionOverlay.jsx";
import { ANNOTATION_LABEL } from "../../extract/extractor.js";
import { isFindingCopy } from "../../conclusions/findingRecords.js";
import PageRecords from "./PageRecords.jsx";
import OldLetters from "./OldLetters.jsx";

// Review text (P5.T7): the page image beside its text. The transcription is what the machine read and is never
// changed. The modern reading is the researcher's own text: fragments in [brackets] are uncertain; selecting a
// fragment lets you write the correct text and cite where you know it from (a link and a note). Every save is a
// new version; earlier versions stay in the history.
// Records (P6.T2, P6.T4): draw regions on the image, type a record by hand, extract records, review proposals.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mono = { font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const primary = { ...btnStyle(true), padding: "2px 8px", fontSize: 11 };
const field = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px", width: "100%", boxSizing: "border-box" };
// the modern Latin reading of a page written in Romanian Cyrillic or the transitional alphabet (display only)
function LatinPane({ text }) {
  const [open, setOpen] = useState(true);
  if (!text || !hasOldScript(text)) return null;
  return (
    <div data-testid="latin-pane" style={{ marginTop: 6 }}>
      <label style={{ font: "400 11.5px Archivo, sans-serif", color: C.inkSoft }}>
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Latin reading (Meridian's transliteration of the Cyrillic letters; the text above is kept as written)
      </label>
      {open && <div data-testid="latin-text" style={{ font: "italic 400 13.5px/1.7 Fraunces, Georgia, serif", color: C.inkSoft, whiteSpace: "pre-wrap", padding: "6px 12px", borderLeft: `2px solid ${C.rule}` }}>{toLatin(text)}</div>}
    </div>
  );
}

const textBox = { font: "400 14px/1.7 Fraunces, Georgia, serif", color: C.ink, whiteSpace: "pre-wrap", background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "10px 12px", minHeight: 120 };
const tabStyle = (on) => ({ ...btnStyle(on), padding: "3px 10px", fontSize: 11.5 });
const UNCERTAIN_BG = "rgba(138,48,51,.13)";
const ANNOTATED_BG = "rgba(52,99,92,.14)";
// words OCR was unsure of: under 60% confidence, more strongly under 30%
const DOUBTFUL_BG = { low: "rgba(176,120,20,.18)", "very-low": "rgba(176,120,20,.34)" };
const TINT_KEY = "meridian.tintDoubtfulWords";
const confTitle = (c) => `OCR confidence ${Math.round(c * 100)}%`;
const doubtfulStyle = (s) => ({ background: DOUBTFUL_BG[s.level], borderBottom: "1px dotted rgba(176,120,20,.8)", borderRadius: 2, cursor: "help" });

/** A transcription's text with the words OCR was unsure of tinted; hovering one reports its box. */
function DoubtfulText({ text, spans, onHover }) {
  const parts = [];
  let at = 0;
  for (const s of spans) {
    if (s.start > at) parts.push(<span key={`p${at}`}>{text.slice(at, s.start)}</span>);
    parts.push(<span key={s.start} data-testid="doubtful" title={confTitle(s.confidence)} style={doubtfulStyle(s)}
      onMouseEnter={() => onHover(s.box)} onMouseLeave={() => onHover(null)}>{text.slice(s.start, s.end)}</span>);
    at = s.end;
  }
  if (at < text.length) parts.push(<span key={`p${at}`}>{text.slice(at)}</span>);
  return <>{parts}</>;
}

/**
 * Split text into plain, uncertain ([…]), annotated and doubtful segments. Annotations win over brackets they
 * overlap; doubtful words (OCR was unsure of them, from `doubtfulSpans`) come last.
 */
export function segmentsOf(text, annotations = [], doubtful = []) {
  const marks = activeAnnotations(annotations).filter((a) => a.end > a.start).map((a) => ({ start: a.start, end: a.end, type: "annotated", annotation: a }));
  for (const u of uncertainSpans(text)) if (!marks.some((m) => u.start < m.end && m.start < u.end)) marks.push({ start: u.start, end: u.end, type: "uncertain" });
  for (const d of doubtful) if (!marks.some((m) => d.start < m.end && m.start < d.end)) marks.push({ ...d, type: "doubtful", span: d });
  marks.sort((a, b) => a.start - b.start);
  const out = [];
  let at = 0;
  for (const m of marks) {
    if (m.start < at) continue;
    if (m.start > at) out.push({ start: at, end: m.start, type: "plain" });
    out.push(m);
    at = m.end;
  }
  if (at < text.length) out.push({ start: at, end: text.length, type: "plain" });
  return out;
}

/**
 * Offset in the reading text of a DOM selection boundary (node, offset). Segment spans carry data-start; the
 * position inside a span is measured with a Range, so text-node and element boundaries (double/triple click,
 * select-all) both work. A boundary on the container itself counts the segments before it.
 */
function offsetOf(container, node, offset) {
  let el = node?.nodeType === 3 ? node.parentElement : node;
  while (el && el !== container && el.dataset?.start == null) el = el.parentElement;
  if (!el) return null;
  if (el === container) {
    let pos = 0;
    for (const child of [...container.childNodes].slice(0, offset)) if (child.dataset?.start != null) pos = Number(child.dataset.start) + child.textContent.length;
    return pos;
  }
  const r = document.createRange();
  r.setStart(el, 0); r.setEnd(node, offset);
  return Number(el.dataset.start) + r.toString().length;
}

/**
 * The page (image and everything drawn on it, all in unrotated page coordinates) shown turned clockwise by `rotation`.
 * The outer box has the turned shape; the inner box has the page's own shape and is turned with a CSS transform.
 */
export function TurnedPage({ rotation = 0, width, height, zoom = 1, children }) {
  if (!rotation || !width || !height) return <div style={{ position: "relative", width: `${zoom * 100}%` }}>{children}</div>;
  const quarter = rotation % 180 === 90;
  return (
    <div data-testid="turned-page" data-rotation={rotation} style={{ position: "relative", width: `${zoom * 100}%`, aspectRatio: quarter ? `${height} / ${width}` : `${width} / ${height}`, overflow: "hidden" }}>
      <div style={{ position: "absolute", left: "50%", top: "50%", width: quarter ? `${(width / height) * 100}%` : "100%", height: quarter ? `${(height / width) * 100}%` : "100%", transform: `translate(-50%, -50%) rotate(${rotation}deg)` }}>
        {children}
      </div>
    </div>
  );
}

/** The outline of a hovered word on the page image; scrolls the image so the word is in view. */
function HoverOutline({ box }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }, [box]);
  return <div ref={ref} data-testid="word-outline" style={{ position: "absolute", left: `${box.x0 * 100}%`, top: `${box.y0 * 100}%`, width: `${(box.x1 - box.x0) * 100}%`, height: `${(box.y1 - box.y0) * 100}%`, outline: "2px solid rgba(176,120,20,.95)", outlineOffset: 2, pointerEvents: "none" }} />;
}

const pct = (c) => (c == null ? "—" : `${Math.round(c * 100)}%`);
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "");

/**
 * @param {{ library, copy, loadImage: (page) => Promise<{bytes, mimeType}|null>, onClose: () => void }} props
 */
export default function TextReview({ library, copy, loadImage, onClose, runExtraction, describeExtraction, runReading, runTranskribus = null, runOcr = null, initialPageId = null, initialTab = "reading", initialRegionId = null, inline = false, onNoteLinked = null, onOpenRecord = null, project = null, onProjectChange = null }) {
  const [pages, setPages] = useState([]);
  const [idx, setIdx] = useState(0);
  const [data, setData] = useState(null);        // { region, transcription, transcriptionRun, reading, history }
  const [tab, setTab] = useState(initialTab);
  const [selection, setSelection] = useState(null); // { start, end }
  const [form, setForm] = useState({ after: "", url: "", note: "" });
  const [rewrite, setRewrite] = useState(null);  // text being typed in "Edit whole text", or null
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState({ url: null, state: "idle" });
  const [zoom, setZoom] = useState(1);
  const [regions, setRegions] = useState([]);
  const [selectedRegionId, setSelectedRegionId] = useState(null);
  const [drawing, setDrawing] = useState(false);
  // correct a record's box (2026-12-17): the box being adjusted, and earlier versions shown dashed
  const [adjusting, setAdjusting] = useState(null);   // { id, box }
  const [ghosts, setGhosts] = useState([]);
  const [extracting, setExtracting] = useState(null);   // AbortController while an extraction runs
  const [shownLayerId, setShownLayerId] = useState(null); // transcription shown in the Transcription tab (null = current)
  const [showLines, setShowLines] = useState(false);      // outline the positioned lines/words of the shown transcription
  const [aiReading, setAiReading] = useState(null);       // AbortController while "Read with AI" runs
  const [confirmAi, setConfirmAi] = useState(null);       // { title, lines, missing, send } before anything is sent
  const [source, setSource] = useState(null);
  useEffect(() => { if (copy.sourceId) library.sources.get(copy.sourceId).then(setSource).catch(() => {}); }, [library, copy.sourceId]);
  const textRef = useRef(null);
  const page = pages[idx] ?? null;
  // side by side on wide screens; image above text on narrow ones (each pane scrolls on its own when side by side)
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < 900);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    library.pages.listPages(copy.id).then((ps) => { setPages(ps); const i = ps.findIndex((p) => p.id === initialPageId); if (i > 0) setIdx(i); })
      .catch((e) => setMessage(`Failed: ${e.message}`));
  }, [library, copy.id, initialPageId]);

  const load = useCallback(async () => {
    if (!page) return;
    const region = await library.pages.wholePageRegion(page.id);
    if (!region) { setData({ region: null }); return; }
    const transcription = await library.textLayers.current(region.id);
    const transcriptionRun = transcription ? await library.runs.getRun(transcription.runId) : null;
    const reading = await library.textLayers.current(region.id, "reading");
    const history = await library.textLayers.listByRegion(region.id, "reading");
    const transcriptions = [];
    for (const l of (await library.textLayers.listByRegion(region.id, "transcription")).reverse()) transcriptions.push({ layer: l, run: await library.runs.getRun(l.runId) });
    const orientation = await orientationSuggestionOf({ library, page }).catch(() => null);
    // per-word OCR confidence of each transcription (null when it has none), for tinting doubtful words
    const wordsConf = {};
    for (const t of transcriptions) wordsConf[t.layer.id] = await wordConfidencesOf({ library, layer: t.layer, pageId: page.id }).catch(() => null);
    setData({ region, transcription, transcriptionRun, reading, history, transcriptions, orientation, wordsConf });
  }, [library, page]);

  useEffect(() => { setSelection(null); setRewrite(null); setMessage(""); }, [page?.id]);   // another page (turning keeps the page)
  useEffect(() => { load().catch((e) => setMessage(`Failed: ${e.message}`)); }, [load]);

  const regionsPage = useRef(null);
  const loadRegions = useCallback(async () => {
    if (!page) return;
    // opened on a box corrected since: select its newest version
    if (wantedRegion.current) wantedRegion.current = (await library.pages.currentRegion(wantedRegion.current).catch(() => null))?.id ?? wantedRegion.current;
    const rs = await currentRegionsOf(library, page.id);
    setRegions(rs);
    regionsPage.current = rs.some((r) => r.id === wantedRegion.current) ? page.id : null;
  }, [library, page]);
  const wantedRegion = useRef(initialRegionId);   // opened from a search hit: select that region once it is loaded
  useEffect(() => {
    setSelectedRegionId(null); setDrawing(false); setAdjusting(null); setGhosts([]);
    loadRegions().then(() => {
      if (wantedRegion.current && page && regionsPage.current === page.id) { setSelectedRegionId(wantedRegion.current); wantedRegion.current = null; }
    }).catch(() => {});
  }, [loadRegions]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawRegion = async (box) => {
    try {
      const whole = regions.find((r) => r.kind === "page");
      const n = regions.filter((r) => r.kind !== "page").length + 1;
      const region = await library.pages.addRegion(drawing === "annotation"
        ? { pageId: page.id, parentRegionId: whole?.id ?? null, box, kind: "other", label: `${ANNOTATION_LABEL} ${n}` }
        : { pageId: page.id, parentRegionId: whole?.id ?? null, box, kind: "block", label: `Entry ${n}` });
      await loadRegions();
      setSelectedRegionId(region.id); setDrawing(false);
    } catch (e) { setMessage(`Not saved: ${e.message}`); }
  };

  useEffect(() => {
    if (!page || !loadImage) return undefined;
    let url = null, live = true;
    setImage({ url: null, state: "loading" });
    loadImage(page).then((img) => {
      if (!live) return;
      if (!img) { setImage({ url: null, state: "none" }); return; }
      url = URL.createObjectURL(new Blob([img.bytes], { type: img.mimeType }));
      setImage({ url, state: "ready" });
    }).catch((e) => live && setImage({ url: null, state: `error: ${e.message}` }));
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [page?.id, loadImage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Page orientation: page.rotation only says how to turn the page to read it; boxes stay on the unrotated page (I4)
  const rotation = page?.rotation ?? 0;
  const [ocrBusy, setOcrBusy] = useState(null);           // AbortController while OCR reads pages again
  const reloadPages = async () => { const ps = await library.pages.listPages(copy.id); setPages(ps); return ps; };
  const turnTo = async (r) => {
    setMessage("");
    try { await library.pages.updatePage(page.id, { rotation: ((r % 360) + 360) % 360 }); await reloadPages(); }
    catch (e) { setMessage(`Not saved: ${e.message}`); }
  };
  const readAgain = async (pageIds, label) => {
    const ctl = new AbortController(); setOcrBusy(ctl); setMessage(`${label}…`);
    try {
      const s = await runOcr({ copy, pageIds, signal: ctl.signal, onProgress: (p) => setMessage(`${label}: ${p.done + 1}/${p.total}`) });
      const ok = s.pages.filter((p) => p.status === "succeeded").length, bad = s.pages.find((p) => p.status === "failed");
      await reloadPages();
      setShownLayerId(null);
      setMessage(`${ok === 1 && pageIds.length === 1 ? "Page read again" : `${ok} pages read again`}${bad ? `; failed: ${bad.error}` : ""}. The earlier transcription stays in the history.`);
    } catch (e) { setMessage(`Failed: ${e.message}`); }
    finally { setOcrBusy(null); }
  };
  const turnAndRead = async (r) => {
    try { await library.pages.updatePage(page.id, { rotation: r }); } catch (e) { setMessage(`Not saved: ${e.message}`); return; }
    await readAgain([page.id], `Reading the page turned ${r}°`);
  };
  const turnAll = async (r) => {
    const still = pages.filter((p) => (p.rotation ?? 0) === 0);
    try { for (const p of still) await library.pages.updatePage(p.id, { rotation: r }); } catch (e) { setMessage(`Not saved: ${e.message}`); return; }
    await readAgain(still.map((p) => p.id), `Reading ${still.length} pages turned ${r}°`);
  };
  const suggestion = data?.orientation && rotation === 0 ? data.orientation : null;
  // Not now is remembered (review answer a): the page no longer counts as looking turned
  const notNow = () => act(() => setAsideOrientation({ library, page }), "Suggestion put aside. You can still turn the page with ⟲ ⟳.");

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const act = async (fn, okMessage) => {
    setBusy(true); setMessage("");
    try { await fn(); await load(); setMessage(okMessage); return true; }
    catch (e) { setMessage(`Not saved: ${e.message}`); return false; }
    finally { setBusy(false); }
  };

  const reading = data?.reading ?? null;
  const text = reading?.originalText ?? "";
  // doubtful words (reviewer decision, 2026-12-15): tinted in the transcription and in the reading where unchanged
  const [tint, setTintState] = useState(() => { try { return localStorage.getItem(TINT_KEY) !== "0"; } catch { return true; } });
  const setTint = (on) => { setTintState(on); try { localStorage.setItem(TINT_KEY, on ? "1" : "0"); } catch { /* per-viewer convenience only */ } };
  const [hoverBox, setHoverBox] = useState(null);
  // the reading's words are carried over from the transcription it started from (a diff: changed words lose their tint)
  const readingSourceId = reading?.startedFromLayerId ?? data?.transcription?.id;
  const readingSourceConf = data?.wordsConf?.[readingSourceId] ?? null;
  const readingSourceText = data?.transcriptions?.find((t) => t.layer.id === readingSourceId)?.layer.originalText ?? null;
  const readingDoubtful = useMemo(() => (tint && reading && readingSourceConf && readingSourceText != null
    ? doubtfulSpans(text, readingSourceConf, { source: readingSourceText, exclude: (reading.annotations ?? []).filter((a) => !a.replacedBy) }) : []),
  [tint, reading, readingSourceConf, readingSourceText, text]);
  const segments = useMemo(() => segmentsOf(text, reading?.annotations ?? [], readingDoubtful), [text, reading, readingDoubtful]);
  const corrections = useMemo(() => [...(reading?.annotations ?? [])].reverse(), [reading]);

  const select = (start, end) => {
    if (end <= start) return;
    setSelection({ start, end });
    const frag = text.slice(start, end);
    setForm({ after: frag, url: "", note: "" });
  };
  const onMouseUp = () => {
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || !textRef.current) return;
    if (!textRef.current.contains(sel.anchorNode) || !textRef.current.contains(sel.focusNode)) return;
    const a = offsetOf(textRef.current, sel.anchorNode, sel.anchorOffset), b = offsetOf(textRef.current, sel.focusNode, sel.focusOffset);
    if (a == null || b == null) return;
    select(Math.min(a, b), Math.max(a, b));
  };

  // the reading starts from the transcription shown (by default the current one); a Transkribus text is named as such
  const startFrom = () => data?.transcriptions?.find((t) => t.layer.id === shownLayerId) ?? (data?.transcription ? { layer: data.transcription, run: data.transcriptionRun } : null);
  const fromTranskribus = startFrom()?.run?.processor === "transkribus";
  const start = () => act(() => library.textLayers.startReading({ regionId: data.region.id, fromLayerId: startFrom()?.layer.id ?? null }),
    `Reading started from the ${fromTranskribus ? "Transkribus text" : "transcription"}. The transcription itself is unchanged.`);
  const saveCorrection = async () => {
    const ok = await act(() => library.textLayers.correctReading({ readingId: reading.id, start: selection.start, end: selection.end, after: form.after, url: form.url, note: form.note }),
      "Correction saved as a new version.");
    if (ok) setSelection(null);
  };
  const saveRewrite = async () => {
    const ok = await act(() => library.textLayers.rewriteReading({ readingId: reading.id, text: rewrite }), "Text saved as a new version.");
    if (ok) setRewrite(null);
  };

  const shown = data?.transcriptions?.find((t) => t.layer.id === shownLayerId) ?? (data?.transcription ? { layer: data.transcription, run: data.transcriptionRun } : null);
  const doubtful = needsReview(shown?.layer);
  const shownWords = (shown?.layer.words ?? []).filter((w) => w?.box);
  const shownConf = shown ? data?.wordsConf?.[shown.layer.id] ?? null : null;
  const shownDoubtful = tint && shownConf ? doubtfulSpans(shown.layer.originalText ?? "", shownConf) : [];
  const tintToggle = (conf, count) => (conf ? (
    <label style={{ ...small, display: "block", marginBottom: 6 }}>
      <input type="checkbox" checked={tint} onChange={(e) => setTint(e.target.checked)} /> Tint doubtful words
      {tint && <span> — words OCR was unsure of ({count}); hover one to see it on the image</span>}
    </label>
  ) : null);
  const run = shown?.run;
  // the newest AI transcription's proposed modern reading, if it differs from the researcher's reading
  const proposal = data?.transcriptions?.find((t) => typeof t.layer.proposedReading === "string") ?? null;
  const offerProposal = proposal && proposal.layer.proposedReading !== (reading?.originalText ?? null) ? proposal : null;
  const adopt = () => act(() => library.textLayers.adoptProposedReading({ regionId: data.region.id, fromLayerId: offerProposal.layer.id }),
    reading ? "The AI reading is saved as a new version of your reading; earlier versions stay in the history." : "Reading started from the AI's modern reading.");
  // AI is used on demand only, as a last resort, and nothing is sent before the researcher confirms an estimate.
  const estimateText = (s) => {
    const p = s.pages[0];
    if (!p) return "Nothing to send.";
    return `About ${p.estimatedInputTokens.toLocaleString("en")} input tokens${p.image ? ` and a ${Math.round(p.image.bytes / 1024)} kB image (${p.image.width}×${p.image.height})` : ""} will be sent to ${s.sendTo}.`;
  };
  const askAi = async ({ title, dry, send }) => {
    setMessage("");
    try {
      const est = await dry();
      setConfirmAi({ title, text: estimateText(est), missing: est.missing ?? "", send });
    } catch (e) { setMessage(`Failed: ${e.message}`); }
  };
  const readWithAi = () => askAi({
    title: "Read this page with AI?",
    dry: async () => (await runReading({ copy, pageIds: [page.id], force: true, dryRun: true })).summary,
    send: async () => {
      const ctl = new AbortController(); setAiReading(ctl); setMessage("Sending the page image to the AI provider…");
      try { const r = await runReading({ copy, pageIds: [page.id], force: true, signal: ctl.signal }); await load(); setShownLayerId(null); setMessage(r.message); }
      catch (e) { setMessage(`Failed: ${e.message}`); }
      finally { setAiReading(null); }
    },
  });
  // Transkribus API: the same confirmation step; it uses the researcher's Transkribus credits
  const [tkReading, setTkReading] = useState(null);
  const readWithTranskribus = async () => {
    setMessage("");
    try {
      const est = await runTranskribus({ copy, pageIds: [page.id], dryRun: true });
      setConfirmAi({
        title: "Read this page with Transkribus?",
        text: `The page image (${est.kb} kB${est.turned ? `, turned ${est.turned}° as shown` : ""}) will be sent to Transkribus${est.user ? ` as ${est.user}` : ""}, with text recognition model ${est.model || "(not chosen)"}. It uses credits from your Transkribus plan.`,
        missing: est.missing ?? "", charge: "",
        send: async () => {
          const ctl = new AbortController(); setTkReading(ctl); setMessage("Sending the page image to Transkribus…");
          try {
            const r = await runTranskribus({ copy, pageIds: [page.id], signal: ctl.signal, onProgress: (p) => setMessage(`Transkribus: ${p.stage}…`) });
            await load(); setShownLayerId(null); setMessage(`${r.message}${!reading && r.imported ? " You can start your reading from it below." : ""}`);
          } catch (e) { setMessage(`Failed: ${e.message}`); }
          finally { setTkReading(null); }
        },
      });
    } catch (e) { setMessage(`Failed: ${e.message}`); }
  };
  const tkButton = runTranskribus ? (tkReading
    ? <button style={mini} onClick={() => tkReading.abort()}>Stop Transkribus</button>
    : <button style={mini} onClick={readWithTranskribus} title="Send this page to Transkribus (your account, set in Settings & tools) and import its text as a new transcription. You confirm first.">Read with Transkribus</button>) : null;
  // prominent only when the earlier steps gave poor text: no text, OCR flagged, or a handwritten source
  const lowQuality = !data?.transcription || needsReview(data?.transcription) || source?.script === "handwritten";
  const aiButton = runReading ? (aiReading
    ? <button style={mini} onClick={() => aiReading.abort()}>Cancel AI reading</button>
    : lowQuality
      ? <button style={mini} onClick={readWithAi} title="Last resort when OCR fails: the AI provider chosen in AI settings transcribes this page image and proposes a modern reading. You see the cost estimate first.">Read with AI (when OCR fails)</button>
      : <button style={{ ...mini, border: "none", background: "none", textDecoration: "underline", color: C.inkSoft }} onClick={readWithAi}>Read with AI anyway…</button>) : null;
  const confirmPanel = confirmAi ? (
    <div data-testid="ai-confirm" role="alertdialog" aria-label={confirmAi.title} style={{ border: `1px solid ${C.focus}`, borderRadius: 3, padding: 8, margin: "0 0 8px", background: "#fff" }}>
      <div style={{ font: "700 12px Archivo, sans-serif", color: C.ink }}>{confirmAi.title}</div>
      <div style={{ ...small, color: C.ink }}>{confirmAi.text} {confirmAi.charge ?? "Your provider charges for it."}</div>
      {confirmAi.missing && <div style={{ ...small, color: C.focus }}>{confirmAi.missing}</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
        <button style={primary} disabled={!!confirmAi.missing} onClick={() => { const go = confirmAi.send; setConfirmAi(null); go(); }}>Send</button>
        <button style={mini} onClick={() => setConfirmAi(null)}>Cancel</button>
      </div>
    </div>
  ) : null;
  const proposalPanel = offerProposal ? (
    <div data-testid="ai-proposal" style={{ border: `1px solid ${C.rel[1]}`, borderRadius: 3, padding: 8, margin: "8px 0", background: "#fff" }}>
      <div style={{ ...small, color: C.ink, marginBottom: 4 }}>
        <strong>AI proposes a modern reading</strong> ({offerProposal.run?.modelId?.replace(/^\w+:/, "") || "AI"}, {when(offerProposal.layer.createdAt)}). Check it against the image before using it.
      </div>
      <div style={{ ...textBox, minHeight: 0, maxHeight: 200, overflow: "auto", fontSize: 13 }} data-testid="ai-proposal-text">{offerProposal.layer.proposedReading}</div>
      <button style={{ ...primary, marginTop: 6 }} disabled={busy} onClick={adopt}>{reading ? "Use AI reading (new version of my reading)" : "Use AI reading"}</button>
    </div>
  ) : null;

  return (
    <div style={inline
      ? { display: "flex", height: "calc(100vh - 120px)", minHeight: 420 }
      : { position: "fixed", inset: 0, background: "rgba(25,32,28,.55)", zIndex: 260, display: "flex", alignItems: "stretch", justifyContent: "center", padding: "2vh 1vw" }}
      onMouseDown={(e) => !inline && e.target === e.currentTarget && onClose()}>
      <div role={inline ? "region" : "dialog"} aria-label={`Review text: ${copy.fileName}`} data-testid="text-review" onMouseDown={(e) => e.stopPropagation()}
        style={{ background: C.paperHi, border: `1px solid ${inline ? C.rule : C.ink}`, borderRadius: 4, width: inline ? "100%" : 1280, maxWidth: "100%", display: "flex", flexDirection: "column", boxShadow: inline ? "none" : "0 12px 40px rgba(0,0,0,.3)", overflow: "hidden" }}>

        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: `1px solid ${C.rule}`, flexWrap: "wrap" }}>
          <div style={{ font: "700 15px Fraunces, Georgia, serif", color: C.ink, flex: "1 1 200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Review text — {copy.fileName}</div>
          {pages.length > 1 && (
            <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <button style={mini} disabled={idx === 0} onClick={() => setIdx(idx - 1)} aria-label="Previous page">‹</button>
              <span style={mono}>page {idx + 1} / {pages.length}{page?.label ? ` (${page.label})` : ""}</span>
              <button style={mini} disabled={idx >= pages.length - 1} onClick={() => setIdx(idx + 1)} aria-label="Next page">›</button>
            </span>
          )}
          <button style={mini} onClick={onClose} aria-label="Close">{inline ? "← Documents" : "Close"}</button>
        </div>

        <div style={{ display: "flex", flex: 1, minHeight: 0, flexDirection: narrow ? "column" : "row", overflowY: narrow ? "auto" : "hidden" }}>
          {/* page image */}
          <div style={{ flex: narrow ? "0 0 55vh" : "1 1 0", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", borderRight: narrow ? "none" : `1px solid ${C.rule}`, borderBottom: narrow ? `1px solid ${C.rule}` : "none" }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "6px 10px", borderBottom: `1px solid ${C.ruleFaint}` }}>
              <span style={small}>Page image</span>
              <button style={mini} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out">−</button>
              <span style={mono}>{Math.round(zoom * 100)}%</span>
              <button style={mini} onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label="Zoom in">+</button>
              {image.state === "ready" && page && (
                <span style={{ display: "flex", gap: 4, alignItems: "center", marginLeft: "auto" }} data-testid="turn-controls">
                  <button style={mini} disabled={!!ocrBusy} onClick={() => turnTo(rotation - 90)} aria-label="Turn left" title="Turn the page a quarter turn to the left (display and reading; boxes stay where they are on the page)">⟲</button>
                  <button style={mini} disabled={!!ocrBusy} onClick={() => turnTo(rotation + 90)} aria-label="Turn right" title="Turn the page a quarter turn to the right">⟳</button>
                  <button style={mini} disabled={!!ocrBusy} onClick={() => turnTo(rotation + 180)} aria-label="Turn upside down" title="Turn the page upside down">180°</button>
                  {rotation !== 0 && <span style={mono} data-testid="page-rotation">turned {rotation}°</span>}
                  {runOcr && (ocrBusy
                    ? <button style={mini} onClick={() => ocrBusy.abort()}>Stop reading</button>
                    : <button style={mini} onClick={() => readAgain([page.id], "Reading the page again")} title="Read this page again with OCR, turned as shown. A new transcription is added; the earlier one stays in the history.">Read again</button>)}
                </span>
              )}
            </div>
            {suggestion && (
              <div data-testid="orientation-suggestion" role="status" style={{ ...small, color: C.ink, padding: "6px 10px", borderBottom: `1px solid ${C.ruleFaint}`, background: "#fff" }}>
                <div>This page looks turned {suggestion.suggested}°. Read that way: <em>«{suggestion.preview}{suggestion.preview.length >= 200 ? "…" : ""}»</em></div>
                <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                  {runOcr && <button style={primary} disabled={!!ocrBusy} onClick={() => turnAndRead(suggestion.suggested)}>Turn and read again</button>}
                  {runOcr && pages.filter((p) => (p.rotation ?? 0) === 0).length > 1 && <button style={mini} disabled={!!ocrBusy} onClick={() => turnAll(suggestion.suggested)}>Turn all pages of this document</button>}
                  <button style={mini} disabled={busy} onClick={notNow}>Not now</button>
                </div>
              </div>
            )}
            <div style={{ flex: 1, overflow: "auto", background: C.paper, padding: 8 }}>
              {image.state === "ready" && (
                <TurnedPage rotation={rotation} width={page?.width} height={page?.height} zoom={zoom}>
                  <img src={image.url} alt={`Page ${idx + 1} of ${copy.fileName}`} style={{ width: "100%", height: rotation ? "100%" : "auto", display: "block", userSelect: "none" }} draggable={false} />
                  {tab === "records" && <RegionOverlay regions={regions} selectedId={selectedRegionId} drawing={drawing} onDraw={drawRegion}
                    onSelect={(id) => { if (adjusting && id !== adjusting.id) setAdjusting(null); setGhosts([]); setSelectedRegionId(id); }} rotation={rotation}
                    adjusting={adjusting} onAdjust={(box) => setAdjusting((a) => (a ? { ...a, box } : a))} ghostBoxes={ghosts} />}
                  {hoverBox && <HoverOutline box={hoverBox} />}
                  {tab === "transcription" && showLines && (shownWords ?? []).map((w, i) => (
                    <div key={i} data-testid="line-box" title={w.text} style={{ position: "absolute", left: `${w.box.x0 * 100}%`, top: `${w.box.y0 * 100}%`, width: `${(w.box.x1 - w.box.x0) * 100}%`, height: `${(w.box.y1 - w.box.y0) * 100}%`, border: `1px solid ${C.rel[2]}`, background: "rgba(52,99,92,.08)", boxSizing: "border-box", pointerEvents: "none" }} />
                  ))}
                </TurnedPage>
              )}
              {image.state === "loading" && <div style={small}>Loading the page image…</div>}
              {image.state === "none" && (isFindingCopy(copy)
                ? <div data-testid="finding-page" style={small}>A research agent wrote this; nobody has checked it. Compare its words with the source before you confirm a value.{/^https?:\/\//i.test(copy.accessUrl ?? "") && <div style={{ marginTop: 6 }}><a href={copy.accessUrl} target="_blank" rel="noreferrer noopener" style={{ color: C.rel[2], overflowWrap: "anywhere" }}>{copy.accessUrl}</a></div>}<div data-testid="finding-words" style={{ ...small, color: C.ink, fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere", marginTop: 12 }}>{data?.transcription?.originalText ?? text}</div></div>
                : <div style={small}>This document has no page image (for example a DOCX).</div>)}
              {image.state.startsWith("error") && <div style={{ ...small, color: C.focus }}>The page image could not be shown ({image.state.slice(7)}).</div>}
            </div>
          </div>

          {/* text */}
          <div style={{ flex: narrow ? "0 0 auto" : "1 1 0", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", overflow: narrow ? "visible" : "auto", padding: "8px 14px 14px" }}>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }} role="tablist">
              <button role="tab" aria-selected={tab === "reading"} style={tabStyle(tab === "reading")} onClick={() => setTab("reading")}>Modern reading</button>
              <button role="tab" aria-selected={tab === "transcription"} style={tabStyle(tab === "transcription")} onClick={() => setTab("transcription")}>Transcription (as read)</button>
              <button role="tab" aria-selected={tab === "records"} style={tabStyle(tab === "records")} onClick={() => setTab("records")}>Records</button>
            </div>

            {confirmPanel}
            {!data ? <div style={small}>Loading…</div> : !data.region ? <div style={small}>This page has no text region yet. Read the document first.</div> : tab === "records" ? (
              <PageRecords library={library} page={page} regions={regions} selectedRegionId={selectedRegionId} onSelectRegion={setSelectedRegionId}
                drawing={drawing} onDrawing={setDrawing} imageUrl={image.state === "ready" ? image.url : null} onNoteLinked={onNoteLinked}
                onOpenRecord={onOpenRecord} project={project} onProjectChange={onProjectChange} adjusting={adjusting} onAdjusting={setAdjusting} onGhosts={setGhosts} onRegionsChanged={async (selectId) => { await loadRegions(); setSelectedRegionId(selectId ?? null); }}
                extra={runExtraction ? ({ target, reload, setMessage: say, reread = false }) => {
                  const boxed = target && target.kind !== "page";
                  const extract = () => askAi({
                    title: `Extract "${target.label || "this box"}" with AI?`,
                    dry: () => runExtraction({ copy, regionId: target.id, force: true, dryRun: true }),
                    send: async () => {
                      const ctl = new AbortController(); setExtracting(ctl); say("Sending the box to the AI provider…");
                      try {
                        const s = await runExtraction({ copy, regionId: target.id, force: true, signal: ctl.signal });
                        await loadRegions(); await reload();
                        say(describeExtraction(s));
                      } catch (e) { say(`Failed: ${e.message}`); }
                      finally { setExtracting(null); }
                    },
                  });
                  return extracting ? (
                    <button style={mini} onClick={() => extracting.abort()}>Cancel extraction</button>
                  ) : (
                    <button style={mini} disabled={!boxed} onClick={extract}
                      title={boxed ? "When an entry is very hard to read: the AI provider reads this box. You see the cost estimate first." : "Draw a box around the entry, stamp or margin note first"}>{reread ? "Read the new box with AI" : "Extract with AI"}</button>
                  );
                } : undefined} />
            ) : tab === "transcription" ? (
              <div data-testid="transcription-tab">
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
                  {data.transcriptions?.length > 1 && (
                    <select aria-label="Transcription shown" value={shown?.layer.id ?? ""} onChange={(e) => setShownLayerId(e.target.value)} style={{ ...field, width: "auto" }}>
                      {data.transcriptions.map((t, i) => <option key={t.layer.id} value={t.layer.id}>{t.run?.processor ?? "?"}{t.run?.modelId ? ` (${t.run.modelId.replace(/^\w+:/, "")})` : ""} · {when(t.layer.createdAt)}{i === 0 ? " · current" : ""}</option>)}
                    </select>
                  )}
                  {tkButton}{aiButton}
                </div>
                <div style={{ ...mono, marginBottom: 6 }}>
                  {shown
                    ? <>{run ? `${run.processor}${run.processorVersion ? ` ${run.processorVersion}` : ""}` : "unknown run"} · {when(shown.layer.createdAt)} · confidence {pct(shown.layer.confidence)}</>
                    : "No transcription: this page has not been read (or waits for handwriting recognition)."}
                </div>
                {doubtful && <div style={{ ...small, color: C.focus, marginBottom: 6 }}>Needs review: the OCR confidence is low or the text does not look like words. Handwriting is not read well by OCR.</div>}
                {shownWords?.length > 0 && (
                  <label style={{ ...small, display: "block", marginBottom: 6 }}>
                    <input type="checkbox" checked={showLines} onChange={(e) => setShowLines(e.target.checked)} /> Show line boxes on the image ({shownWords.length})
                  </label>
                )}
                {tintToggle(shownConf, shownDoubtful.length)}
                <div style={{ ...textBox, background: C.paper }} data-testid="transcription-text">{shown?.layer.originalText
                  ? <DoubtfulText text={shown.layer.originalText} spans={shownDoubtful} onHover={setHoverBox} />
                  : <span style={small}>(empty)</span>}</div>
                <LatinPane text={shown?.layer.originalText} />
                <div style={{ ...small, marginTop: 6 }}>This is exactly what the machine read. It is never changed; corrections go into the modern reading.</div>
              </div>
            ) : !reading ? (
              <div>
                <div style={small}>
                  The modern reading is your own text for this page. It starts as a copy of the transcription
                  {data.transcription ? "" : " (empty, because this page has no transcription: type it in)"}; the transcription stays as it is.
                  Write uncertain parts in [square brackets].
                </div>
                {doubtful && <div style={{ ...small, color: C.focus, marginTop: 6 }}>The transcription of this page looks doubtful (confidence {pct(data.transcription?.confidence)}).</div>}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, alignItems: "center" }}>
                  <button style={primary} disabled={busy} onClick={start}>{fromTranskribus ? "Start my reading from the Transkribus text" : "Start reading from transcription"}</button>
                  {tkButton}{aiButton}
                </div>
                {proposalPanel}
              </div>
            ) : rewrite != null ? (
              <div>
                <textarea aria-label="Reading text" value={rewrite} onChange={(e) => setRewrite(e.target.value)} style={{ ...textBox, width: "100%", boxSizing: "border-box", minHeight: 260, resize: "vertical" }} />
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <OldLetters />
                  <button style={primary} disabled={busy} onClick={saveRewrite}>Save text</button>
                  <button style={mini} disabled={busy} onClick={() => setRewrite(null)}>Cancel</button>
                </div>
                <div style={{ ...small, marginTop: 4 }}>Typed changes have no source link. For a sourced correction, cancel and select the fragment instead.</div>
              </div>
            ) : (
              <div data-testid="reading-tab">
                {proposalPanel}
                <div style={{ ...small, marginBottom: 6 }}>
                  Select a fragment (or click a <span style={{ background: UNCERTAIN_BG }}>[bracketed]</span> one) to correct it and cite where you know it from.
                  <span style={{ background: ANNOTATED_BG, marginLeft: 6 }}>Corrected</span> text shows its source on hover.
                </div>
                {tintToggle(readingSourceConf, readingDoubtful.length)}
                <div ref={textRef} data-testid="reading-text" style={textBox} onMouseUp={onMouseUp}>
                  {segments.map((s) => {
                    const t = text.slice(s.start, s.end);
                    if (s.type === "plain") return <span key={s.start} data-start={s.start}>{t}</span>;
                    if (s.type === "doubtful") {
                      return <span key={s.start} data-start={s.start} data-testid="doubtful" role="button" tabIndex={0} title={`${confTitle(s.span.confidence)}: click to correct`}
                        onClick={() => select(s.start, s.end)} onKeyDown={(e) => e.key === "Enter" && select(s.start, s.end)}
                        onMouseEnter={() => setHoverBox(s.span.box)} onMouseLeave={() => setHoverBox(null)} style={doubtfulStyle(s.span)}>{t}</span>;
                    }
                    if (s.type === "uncertain") {
                      return <span key={s.start} data-start={s.start} role="button" tabIndex={0} title="Uncertain: click to correct"
                        onClick={() => select(s.start, s.end)} onKeyDown={(e) => e.key === "Enter" && select(s.start, s.end)}
                        style={{ background: UNCERTAIN_BG, borderRadius: 2, cursor: "pointer" }}>{t}</span>;
                    }
                    const a = s.annotation;
                    return (
                      <React.Fragment key={s.start}>
                        <span data-start={s.start} data-testid="annotated" title={`was: ${a.before}${a.note ? `\nnote: ${a.note}` : ""}${a.url ? `\nsource: ${a.url}` : ""}`}
                          onClick={() => select(s.start, s.end)} style={{ background: ANNOTATED_BG, borderBottom: `1px solid ${C.rel[2]}`, cursor: "pointer" }}>{t}</span>
                        {a.url && <a href={a.url} target="_blank" rel="noopener noreferrer" title={a.url} style={{ font: "400 10px Archivo, sans-serif", color: C.rel[2], textDecoration: "none", marginLeft: 1, userSelect: "none" }}>↗</a>}
                      </React.Fragment>
                    );
                  })}
                  {!text && <span style={small}>(empty — use Edit whole text)</span>}
                </div>
                <LatinPane text={text} />

                {selection ? (
                  <div data-testid="correction-form" style={{ marginTop: 8, padding: 8, border: `1px solid ${C.rule}`, borderRadius: 3, background: C.paper, display: "grid", gap: 6 }}>
                    <div style={small}>Selected: <strong style={{ color: C.ink }}>“{text.slice(selection.start, selection.end)}”</strong></div>
                    <label style={small}>Correct text
                      <input aria-label="Correct text" value={form.after} onChange={(e) => setForm({ ...form, after: e.target.value })} style={field} autoFocus />
                    </label>
                    <label style={small}>Source link (optional) — where you know this from
                      <input aria-label="Source link" placeholder="https://…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} style={field} />
                    </label>
                    <label style={small}>Note (optional)
                      <input aria-label="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} style={field} />
                    </label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <OldLetters />
                      <button style={primary} disabled={busy} onClick={saveCorrection}>Save correction</button>
                      <button style={mini} disabled={busy} onClick={() => setSelection(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <button style={mini} disabled={busy} onClick={() => setRewrite(text)}>Edit whole text</button>
                  </div>
                )}

                {corrections.length > 0 && (
                  <div style={{ marginTop: 12 }} data-testid="corrections">
                    <div style={{ font: "700 12px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Corrections ({corrections.length})</div>
                    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                      {corrections.map((a) => (
                        <li key={a.id} style={{ ...small, padding: "3px 0", borderBottom: `1px solid ${C.ruleFaint}`, opacity: a.replacedBy ? 0.6 : 1 }}>
                          <span style={{ textDecoration: "line-through" }}>{a.before || "(nothing)"}</span> → <strong style={{ color: C.ink }}>{a.after || "(removed)"}</strong>
                          {a.note ? <> · {a.note}</> : null}
                          {a.url ? <> · <a href={a.url} target="_blank" rel="noopener noreferrer" style={{ color: C.rel[2] }}>source</a></> : <> · no source</>}
                          {a.replacedBy ? <> · later changed</> : null}
                          <span style={{ ...mono, marginLeft: 6 }}>{when(a.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <details style={{ marginTop: 10 }} data-testid="history">
                  <summary style={{ ...small, cursor: "pointer" }}>History ({data.history.length} version{data.history.length === 1 ? "" : "s"})</summary>
                  <ol style={{ margin: "4px 0 0 18px", padding: 0 }}>
                    {data.history.map((v) => (
                      <li key={v.id} style={{ ...small, marginBottom: 4 }}>
                        <span style={mono}>{when(v.createdAt)}</span>{v.id === reading.id ? " (current)" : ""}
                        <div style={{ ...mono, whiteSpace: "pre-wrap", color: C.ink }}>{v.originalText.length > 400 ? `${v.originalText.slice(0, 400)}…` : v.originalText}</div>
                      </li>
                    ))}
                  </ol>
                </details>
              </div>
            )}
            {message && <div role="status" data-testid="review-status" style={{ ...small, marginTop: 8, color: message.startsWith("Not saved") || message.startsWith("Failed") ? C.focus : C.ink }}>{message}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
