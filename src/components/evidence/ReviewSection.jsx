import React, { useCallback, useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { recordsToReview, orderForReview, proposerLabel } from "../../evidence/index.js";
import { ConfirmAll } from "./AssertionReview.jsx";
import { HitCrop } from "./SearchSection.jsx";
import { isIndexCopy } from "../../conclusions/indexRecords.js";
import { isFindingCopy } from "../../conclusions/findingRecords.js";
import LatinHint from "./LatinHint.jsx";
import WithdrawAsk from "./WithdrawRecord.jsx";
import ConflictsList from "./ConflictsList.jsx";
import { weakCitationFacts, setWeakChecked } from "../../conclusions/weakCitations.js";

// To review (2026-12-17): every record with values still proposed, across documents and pages. Nothing is decided
// here but by your click: Confirm all (as on the page), or open the page to confirm, reject or correct each value.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mono = { font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const select = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "2px 4px" };
const card = { border: `1px solid ${C.rule}`, borderRadius: 3, background: "#fff", padding: 8, marginBottom: 8, display: "flex", gap: 10, alignItems: "flex-start" };

/** Records skipped for now, in the order skipped: kept for the browser session (shared with Next record to review). */
const SKIP_KEY = "meridian.reviewSkipped";
export const reviewSkips = {
  get() { try { return JSON.parse(sessionStorage.getItem(SKIP_KEY) ?? "[]"); } catch { return []; } },
  skip(id) { const list = this.get().filter((x) => x !== id); list.push(id); try { sessionStorage.setItem(SKIP_KEY, JSON.stringify(list)); } catch { /* not kept */ } },
  clear() { try { sessionStorage.removeItem(SKIP_KEY); } catch { /* none */ } },
};

/** The next record to review (the first of the list as shown by default), leaving out `exceptId`; null when none. */
export async function nextToReview(library, exceptId = null) {
  return orderForReview(await recordsToReview(library), { skipped: reviewSkips.get() }).find((r) => r.id !== exceptId) ?? null;
}

const pageName = (r) => (isIndexCopy(r.copy) ? `Archives index · ${r.page.label || "entry"}` : isFindingCopy(r.copy) ? "Found by a research agent" : `${r.copy.fileName ?? "document"} · page ${r.page.label || r.page.pageIndex + 1}`);

/**
 * @param {{ library, onOpen: ({ copyId, pageId, regionId }) => void, onCount?: (n) => void }} props
 */
// a long list shows its first records, then Show more (large-library performance, 2026-12-19): each card draws a crop
const LIST_PAGE = 20;

const QUALITY_WORD = { 0: "unreliable", 1: "questionable" };

/** Facts whose every citation is questionable or unreliable (PR #56 review, b): a better source may be worth looking for. */
function WeakCitationFacts({ project, onOpenFact, onProjectChange }) {
  const facts = useMemo(() => weakCitationFacts(project), [project]);
  const checked = useMemo(() => weakCitationFacts(project, { checked: true }), [project]);
  const [showChecked, setShowChecked] = useState(false);
  // "checked, no better source exists" (PR #56 review, b, 2026-12-20): off the list and the count; Look again undoes it
  const mark = (f, value) => onProjectChange?.((prev) => setWeakChecked(prev, { personId: f.personId, kind: f.kind, itemId: f.itemId }, value));
  if (!facts.length && !checked.length) return null;
  const titleOf = (id) => project.sources?.find((s) => s.id === id)?.title ?? "a source";
  return (
    <div data-testid="weak-citations" style={{ marginTop: 16 }}>
      <h3 style={{ font: "600 14px Fraunces, Georgia, serif", color: C.ink, margin: "0 0 4px" }}>Facts on weak citations ({facts.length})</h3>
      <div style={{ ...small, marginBottom: 8 }}>
        Every citation of these facts is questionable or unreliable (an invitation, a message, a family story). They stay as
        they are; a register or another document would make them firmer. Change a citation's quality in the fact's editor.
      </div>
      {facts.map((f) => (
        <div key={`${f.personId}:${f.kind}:${f.itemId}`} data-testid="weak-citation-fact" style={{ ...card, display: "block" }}>
          <div style={{ font: "600 13px Archivo, sans-serif", color: C.ink }}>{f.person} · {[f.label, f.when].filter(Boolean).join(" ")}{f.verified && <span style={{ ...small, color: C.focus }}> · marked verified</span>}</div>
          <div style={small}>{f.citations.map((c) => `${titleOf(c.sourceId)}${c.page ? `, ${c.page}` : ""} (${QUALITY_WORD[c.quality]})`).join("; ")}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
            {onOpenFact && <button style={mini} onClick={() => onOpenFact({ kind: f.kind, personId: f.personId, itemId: f.itemId })}>Open the fact</button>}
            {onProjectChange && <button style={mini} onClick={() => mark(f, true)} title="You looked and no better source exists: it leaves this list and the count (its ring on the timeline stays)">Checked: no better source</button>}
          </div>
        </div>
      ))}
      {checked.length > 0 && (
        <div data-testid="weak-checked" style={{ marginTop: 4 }}>
          <button style={mini} onClick={() => setShowChecked((v) => !v)} aria-expanded={showChecked}>{showChecked ? "Hide" : "Show"} checked ({checked.length})</button>
          {showChecked && checked.map((f) => (
            <div key={`${f.personId}:${f.kind}:${f.itemId}`} data-testid="weak-checked-fact" style={{ ...small, display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
              <span>{f.person} · {[f.label, f.when].filter(Boolean).join(" ")}: checked, no better source</span>
              {onProjectChange && <button style={mini} onClick={() => mark(f, false)}>Look again</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ReviewSection({ library, onOpen, onCount = null, project = null, onProjectChange = null, onOpenFact = null, treeCount = 0, onCheckTree = null, conflicts = [], onCompare = null }) {
  const treeLine = treeCount > 0 && onCheckTree && (
    <div data-testid="review-tree" style={{ ...small, color: C.ink, display: "flex", gap: 8, alignItems: "center", marginTop: 16 }}>
      <span>{treeCount} date{treeCount === 1 ? "" : "s"} to check in the tree: impossible, or unlikely.</span><button style={mini} onClick={onCheckTree}>Check the tree</button>
    </div>
  );
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState({ sort: "oldest", documentId: "", kind: "", proposer: "" });
  const [skipped, setSkipped] = useState(() => reviewSkips.get());
  const [message, setMessage] = useState("");
  const [count, setCount] = useState(LIST_PAGE);
  useEffect(() => { setCount(LIST_PAGE); }, [filter]);
  const [asking, setAsking] = useState(null);
  const [withdrawing, setWithdrawing] = useState(null);   // the record whose Withdraw question is open (withdraw a record, 2026-12-17)   // the record whose Confirm all waits for a yes (PR #42 review, b)

  const load = useCallback(async () => {
    const l = await recordsToReview(library);
    setList(l); onCount?.(l.length);
  }, [library]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load().catch((e) => setMessage(`Failed: ${e.message}`)); }, [load]);

  const shown = useMemo(() => (list ? orderForReview(list, { ...filter, skipped }) : []), [list, filter, skipped]);
  const options = useMemo(() => {
    const docs = new Map(), kinds = new Set(), proposers = new Set();
    for (const r of list ?? []) { docs.set(r.copy.id, isIndexCopy(r.copy) ? `Archives index · ${r.person || r.kind}` : isFindingCopy(r.copy) ? `Research agent · ${r.person || r.kind}` : r.copy.fileName ?? r.copy.id); kinds.add(r.kind); r.proposers.forEach((p) => proposers.add(p)); }
    return { docs: [...docs].sort((a, b) => String(a[1]).localeCompare(String(b[1]))), kinds: [...kinds].sort(), proposers: [...proposers].sort() };
  }, [list]);
  const set = (k) => (e) => setFilter((f) => ({ ...f, [k]: e.target.value }));
  const skip = (id) => { reviewSkips.skip(id); setSkipped(reviewSkips.get()); setMessage("Skipped for now: it is at the end of the list."); };
  const unskip = () => { reviewSkips.clear(); setSkipped([]); setMessage(""); };

  if (!list) return <div style={small}>Looking for records to review…</div>;
  const values = shown.reduce((n, r) => n + r.proposed, 0);
  return (
    <div data-testid="review-section">
      <h2 style={{ font: "600 17px Fraunces, Georgia, serif", color: C.ink, margin: "0 0 4px" }}>To review</h2>
      <div style={{ ...small, marginBottom: 8 }}>
        Records whose values were proposed (read by the AI or OCR) and not yet confirmed or rejected. Check each against the
        image: <strong>Open the page</strong> to confirm, reject or correct one value at a time, or <strong>Confirm all</strong> when the crop shows they are right.
      </div>
      {list.length === 0 ? (
        <div data-testid="review-empty" style={{ ...small, color: C.ink }}>Nothing waits for review: every value read from your documents has been confirmed or rejected.</div>
      ) : <>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
          <select aria-label="Document" value={filter.documentId} onChange={set("documentId")} style={select}>
            <option value="">All documents</option>{options.docs.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select aria-label="Kind" value={filter.kind} onChange={set("kind")} style={select}>
            <option value="">All kinds</option>{options.kinds.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <select aria-label="Proposed by" value={filter.proposer} onChange={set("proposer")} style={select}>
            <option value="">Proposed by anyone</option>{options.proposers.map((p) => <option key={p} value={p}>{proposerLabel(p)}</option>)}
          </select>
          <select aria-label="Order" value={filter.sort} onChange={set("sort")} style={select}>
            <option value="oldest">Oldest first</option><option value="newest">Newest first</option>
          </select>
          <span data-testid="review-count" style={small}>{shown.length === 1 ? "1 record" : `${shown.length} records`}, {values === 1 ? "1 proposed value" : `${values} proposed values`}</span>
          {skipped.some((id) => list.some((r) => r.id === id)) && <button style={mini} onClick={unskip}>Show skipped in order again</button>}
        </div>
        {message && <div role="status" data-testid="review-status" style={{ ...small, color: message.startsWith("Not") || message.startsWith("Failed") ? C.focus : C.ink, marginBottom: 6 }}>{message}</div>}
        {shown.length === 0 && <div style={small}>No record matches these choices.</div>}
        {shown.slice(0, count).map((r) => (
          <div key={r.id} data-testid="review-card" style={card}>
            {isIndexCopy(r.copy) ? <div data-testid="index-entry-crop" style={{ width: 150, flexShrink: 0, padding: 6, border: `1px solid ${C.rule}`, borderRadius: 2, font: "400 11px Archivo, sans-serif", color: C.inkSoft }}>Archives index entry (no image here)</div>
              : isFindingCopy(r.copy) ? <div data-testid="finding-crop" style={{ width: 150, flexShrink: 0, padding: 6, border: `1px solid ${C.rule}`, borderRadius: 2, font: "400 11px Archivo, sans-serif", color: C.inkSoft }}>Written by a research agent, not checked.{/^https?:\/\//i.test(r.copy.accessUrl ?? "") && <> <a href={r.copy.accessUrl} target="_blank" rel="noreferrer noopener" style={{ color: C.rel[2] }}>Look at the source</a></>}</div>
              : <HitCrop library={library} hit={{ pageId: r.page.id, box: r.box }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ font: "600 13px Archivo, sans-serif", color: C.ink }} title={r.dateAsWritten || undefined}>{[r.kind, r.date, r.place].filter(Boolean).join(" · ")}</div>
              {r.person && <div style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>{r.person}<LatinHint text={r.person} /></div>}
              <div style={mono}>{pageName(r)}</div>
              <div style={{ ...small, color: C.rel[1] }}>{r.proposed} proposed{r.proposers.length ? ` · ${r.proposers.map(proposerLabel).join(", ")}` : ""}{skipped.includes(r.id) && <span style={{ color: C.inkSoft }}> · skipped for now</span>}</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                <button style={{ ...mini, ...btnStyle(true) }} onClick={() => onOpen({ copyId: r.copy.id, pageId: r.page.id, regionId: r.regionId })}>Open the page</button>
                {asking !== r.id && <button style={mini} aria-label={`Confirm all ${r.proposed} proposed values of this record…`} onClick={() => setAsking(r.id)}>Confirm all {r.proposed}…</button>}
                {!skipped.includes(r.id) && asking !== r.id && <button style={mini} onClick={() => skip(r.id)}>Skip for now</button>}
                {withdrawing !== r.id && asking !== r.id && <button style={mini} onClick={() => setWithdrawing(r.id)} title="A record read by mistake or read twice: kept in the history, no longer shown">Withdraw…</button>}
              </div>
              {withdrawing === r.id && <WithdrawAsk library={library} project={project} onProjectChange={onProjectChange} recordId={r.id} listedUnder={isIndexCopy(r.copy) ? "Withdrawn index entries in Archives indexes" : undefined}
                onDone={async (msg) => { setWithdrawing(null); await load(); setMessage(msg); }} onCancel={() => setWithdrawing(null)} />}
              {asking === r.id && (
                // confirming here decides without the page: say what, and ask first
                <div data-testid="confirm-all-ask" role="alertdialog" aria-label="Confirm all?" style={{ ...small, color: C.ink, marginTop: 6, padding: "4px 8px", borderLeft: `2px solid ${C.focus}`, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span>Confirm all {r.proposed} values of the {r.kind} record{r.person ? ` of ${r.person}` : ""}? Check them against the crop first; <strong>Open the page</strong> to see each one.</span>
                  <ConfirmAll library={library} item={r.item} onDone={async (msg) => { setAsking(null); await load(); setMessage(msg); }} />
                  <button style={mini} onClick={() => setAsking(null)}>Cancel</button>
                </div>
              )}
            </div>
          </div>
        ))}
        {shown.length > count && <button data-testid="review-more" style={mini} onClick={() => setCount((n) => n + LIST_PAGE)}>Show more ({shown.length - count})</button>}
      </>}
      {treeLine}
      {onCompare && <ConflictsList list={conflicts} onOpen={onCompare} />}
      {project && <WeakCitationFacts project={project} onOpenFact={onOpenFact} onProjectChange={onProjectChange} />}
    </div>
  );
}
