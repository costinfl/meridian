import React, { useEffect, useMemo, useRef, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { getStorageStatus, describeStorage } from "../../storage/persistence.js";
import { createEvidenceLibrary, noteSubjects, recordsToReview } from "../../evidence/index.js";
import { countLegacyVerifiedPending, LEGACY_METHOD } from "../../conclusions/legacyFacts.js";
import { currentLinks } from "../../conclusions/personaLinks.js";
import { weakCitationFacts } from "../../conclusions/weakCitations.js";
import DocumentsSection from "./DocumentsSection.jsx";
import LegacySection, { legacyApplies } from "./LegacySection.jsx";
import AiSettings from "./AiSettings.jsx";
import DateConverter from "./DateConverter.jsx";
import TranskribusSettings from "./TranskribusSettings.jsx";
import NameVariants from "./NameVariants.jsx";
import GivenNames from "./GivenNames.jsx";
import SearchSection from "./SearchSection.jsx";
import ReviewSection from "./ReviewSection.jsx";
import { useWeighing } from "../../hooks/useConflicts.js";
import { openConflicts, countConflicts } from "../../conclusions/conflicts.js";
import MatchesSection from "./MatchesSection.jsx";
import PlacesSection from "./PlacesSection.jsx";
import GeoNamesSettings from "./GeoNamesSettings.jsx";
import ResearchSection from "./ResearchSection.jsx";
import { researchOf } from "../../conclusions/researchLog.js";
import ArchivesSection from "./ArchivesSection.jsx";
import { isIndexCopy } from "../../conclusions/indexRecords.js";
import { collectPlaceTexts } from "../../gazetteer/linking.js";
import { waitingMatches, openGroups, noteCandidates } from "../../conclusions/matching.js";

// On a narrow screen the menu goes to the top, one row after another, and the page scrolls as a whole (PR #66 review, a).
const NARROW_CSS = `@media (max-width: 719px) {
  .evidence-page { flex-direction: column; overflow: auto; }
  .evidence-menu { width: auto !important; flex-direction: row !important; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 12px !important; border-right: none !important; border-bottom: 1px solid ${C.rule}; overflow: visible !important; }
  .evidence-menu > button { width: auto !important; margin: 0 !important; gap: 6px; padding: 4px 9px !important; }
  .evidence-menu > .evidence-title, .evidence-menu > .evidence-about, .evidence-menu > .evidence-gap { display: none; }
  .evidence-menu > .evidence-storage { order: 1; flex-basis: 100%; margin: 0 !important; }
  .evidence-body { flex: 1 0 auto !important; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: visible !important; padding: 12px !important; }
}`;

// The Evidence page (its own page beside the timeline; loaded lazily from App.jsx; on unless the project turns it off).
// Sections: Search, Documents (with the page workspace and the review queue), To review (records with proposed values), Matches (Phase 9), Places (the gazetteer), Settings & tools (AI, dates, accounts), Legacy facts (Phase 4).
export default function EvidencePage({ onClose, storage, project, onProjectChange, initialSection = "search", initialOpen = null, onOpenNote, treeCount = 0, onCheckTree = null, onOpenPerson = null, onDownload = null }) {
  // initialOpen: { copyId, pageId, regionId } opens that page on its Records tab, as a record from Matches does;
  // { places: [placeTextKey], placesLabel } opens Places on those texts (the timeline's unlinked records)
  const placesFocus = initialOpen?.places ? initialOpen : null;
  // { section } opens that section (the timeline's "N to review" opens To review); { section: "archives", archives:
  // { personId, around? } } opens Archives indexes for a person (Find in Archives indexes; Search around them: their
  // family, PR #47 review, a)
  const [section, setSection] = useState(initialOpen?.section ?? (placesFocus ? "places" : initialOpen ? "documents" : initialSection));
  const [openAt, setOpenAt] = useState(() => (initialOpen?.copyId && !placesFocus ? { ...initialOpen, tab: "records", nonce: Date.now() } : null));   // a search hit to open in the page workspace
  // a hit with records opens the Records tab (on its box); a text-only hit opens the page's text
  const openHit = (h) => {
    // a record found by meaning opens the record itself, its box selected, as from Matches (PR #50 review, a)
    if (h.passageKind === "record") { openRecord({ copyId: h.copyId, pageId: h.pageId, regionId: h.regionId }); return; }
    const records = h.regionKind !== "page" || h.hasProposed || h.hasConfirmed || h.shownNames?.length;
    setOpenAt({ copyId: h.copyId, pageId: h.pageId, regionId: h.regionKind === "page" ? null : h.regionId, tab: records ? "records" : "reading", nonce: Date.now() });
    setSection("documents");
  };
  // a saved Archives index entry has no page image: it opens in Archives indexes, as the entry and its values
  const [archivesAt, setArchivesAt] = useState(() => ({ personId: initialOpen?.archives?.personId ?? null, around: !!initialOpen?.archives?.around, copyId: null }));
  const openRecord = async (r) => {
    const copy = r.copyId && library ? await library.copies.get(r.copyId).catch(() => null) : null;
    if (isIndexCopy(copy)) { setArchivesAt({ personId: null, copyId: copy.id, nonce: Date.now() }); setSection("archives"); return; }
    setOpenAt({ copyId: r.copyId, pageId: r.pageId, regionId: r.regionId, tab: "records", nonce: Date.now() }); setSection("documents");
  };
  // a library source found by meaning opens its first document (semantic search, 2026-12-18)
  const openSource = async (sourceId) => {
    const copies = library ? await library.copies.listBySource(sourceId).catch(() => []) : [];
    const copy = copies.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))[0];
    if (!copy && onOpenNote) { onOpenNote({ kind: "source", sourceId }); return; }   // no document: the Sources page says what it is
    if (copy && isIndexCopy(copy)) { setArchivesAt({ personId: null, copyId: copy.id, nonce: Date.now() }); setSection("archives"); return; }
    if (copy) setOpenAt({ copyId: copy.id, pageId: null, regionId: null, tab: "reading", nonce: Date.now() });
    setSection("documents");
  };
  const [line, setLine] = useState("Checking storage…");
  const [pending, setPending] = useState(null); // verified facts waiting for their one-time confirmation
  const library = useMemo(() => (storage ? createEvidenceLibrary(storage) : null), [storage]);
  useEffect(() => {   // opened from the timeline on a saved index entry
    if (!initialOpen?.copyId || placesFocus || !library) return;
    library.copies.get(initialOpen.copyId).then((copy) => { if (isIndexCopy(copy)) { setOpenAt(null); setArchivesAt({ personId: null, copyId: copy.id, nonce: Date.now() }); setSection("archives"); } }).catch(() => {});
  }, [library]); // eslint-disable-line react-hooks/exhaustive-deps
  // place texts waiting to be linked (the Places counter)
  const [placesWaiting, setPlacesWaiting] = useState(0);
  useEffect(() => {
    let alive = true;
    library?.searchIndex.snapshot().then((snap) => { if (alive) setPlacesWaiting(collectPlaceTexts(snap, project).filter((g) => g.unlinked > 0 && !g.skipped).length); }).catch(() => {});
    return () => { alive = false; };
  }, [library, project, section]);

  // records with values still proposed (the To review counter), counted again when a section opens
  const [toReview, setToReview] = useState(0);
  const weakFacts = useMemo(() => weakCitationFacts(project).length, [project]);   // counted with the records (PR #56 review, b)
  // records that do not agree with the timeline (conflicts, 2026-12-23): worked out again when the project changes
  const weighing = useWeighing(library, project, `${section}|${toReview}`);
  const conflicts = useMemo(() => (weighing ? openConflicts(weighing.idx, project, { ancestors: weighing.ancestors }) : []), [weighing, project]);
  const toWeigh = countConflicts(conflicts);
  const [reviewTick, setReviewTick] = useState(0);   // bumped when Documents finds proposals changed
  useEffect(() => {
    let alive = true;
    if (library) recordsToReview(library).then((l) => { if (alive) setToReview(l.length); }).catch(() => {});
    return () => { alive = false; };
  }, [library, section, reviewTick]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const status = await getStorageStatus();
      let last;
      try { last = await storage?.getSetting("lastBundleExportAt"); } catch { /* ignore */ }
      if (alive) setLine(describeStorage(status, last));
    })();
    return () => { alive = false; };
  }, [storage]);

  useEffect(() => {
    let alive = true;
    if (library && project?.legacyEvidence) {
      countLegacyVerifiedPending({ library, project }).then((n) => { if (alive) setPending(n); }).catch(() => { if (alive) setPending(null); });
    } else setPending(null);
    return () => { alive = false; };
  }, [library, project]);

  // legacy personas wait as candidate links until the researcher accepts each one
  const candidates = useMemo(() => (project ? currentLinks(project).filter((l) => l.method === LEGACY_METHOD && l.status === "candidate") : []), [project]);

  // a stamp or margin note linked to its entry: its person waits in Matches for the tree person of the entry (a candidate)
  const noteLinked = async () => {
    const subjects = await noteSubjects(library).catch(() => []);
    onProjectChange?.((p) => noteCandidates(p, subjects).project);
  };

  const pageRef = useRef(null);
  useEffect(() => { if (pageRef.current) pageRef.current.scrollTop = 0; }, [section, openAt, archivesAt]);   // narrow: the page itself scrolls
  const toLook = researchOf(project).searches.filter((s) => s.result === "todo").length;
  const legacyWaits = legacyApplies(project) && (pending > 0 || candidates.length > 0);

  const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
  const navItem = (id, label, extra = null) => (
    <button key={id} onClick={() => setSection(id)} aria-current={section === id ? "page" : undefined}
      style={{ ...btnStyle(section === id), display: "flex", justifyContent: "space-between", width: "100%", textAlign: "left", marginBottom: 6 }}>
      <span>{label}</span>{extra}
    </button>
  );

  return (
    <div ref={pageRef} className="evidence-page" data-testid="evidence-page" role="main" aria-label="Evidence" style={{ flex: 1, minHeight: 0, display: "flex", background: C.paperHi }}>
      <style>{NARROW_CSS}</style>
      <nav className="evidence-menu" aria-label="Evidence sections" style={{ width: 210, flexShrink: 0, borderRight: `1px solid ${C.rule}`, padding: 14, display: "flex", flexDirection: "column", overflowY: "auto" }}>
        <div className="evidence-title" style={{ font: "700 15px Fraunces, Georgia, serif", color: C.ink, marginBottom: 4 }}>Evidence</div>
        <div className="evidence-about" style={{ ...small, marginBottom: 12 }}>Documents, their text, and the records and facts read from them. Your timeline changes only when you attach evidence to a fact.</div>
        {navItem("search", "Search")}
        {navItem("documents", "Documents")}
        {navItem("review", "To review", toReview + toWeigh + weakFacts + treeCount > 0 ? <span aria-label="records and facts to review" title={`${toReview} records, ${toWeigh} conflicts to weigh, ${weakFacts} facts on weak citations, ${treeCount} dates of the tree to check`} style={{ font: "500 11px Archivo, sans-serif" }}>{toReview + toWeigh + weakFacts + treeCount}</span> : null)}
        {project?.people?.length > 0 && navItem("matches", "Matches", waitingMatches(currentLinks(project)).length + openGroups(project).length > 0 ? <span aria-label="matches waiting">•</span> : null)}
        {navItem("archives", "Archives indexes")}
        {project?.people?.length > 0 && navItem("research", "Research log", toLook > 0 ? <span aria-label="places still to look" style={{ font: "500 11px Archivo, sans-serif" }}>{toLook}</span> : null)}
        {navItem("places", "Places", placesWaiting > 0 ? <span aria-label="places to link" style={{ font: "500 11px Archivo, sans-serif" }}>{placesWaiting}</span> : null)}
        {navItem("ai", "Settings & tools", legacyWaits ? <span aria-label="legacy facts need attention">•</span> : null)}
        <span className="evidence-gap" style={{ flex: 1 }} />
        <div className="evidence-storage" data-testid="storage-status" style={{ marginTop: 14, font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft, lineHeight: 1.5 }}>{line}</div>
        {onClose && <button onClick={onClose} style={{ ...btnStyle(false), marginTop: 10 }}>← Timeline</button>}
      </nav>
      <div className="evidence-body" style={{ flex: 1, minWidth: 0, overflowY: "auto", padding: "14px 18px" }}>
        {section === "search" && library && <SearchSection library={library} project={project} storage={storage} onOpen={openHit} onOpenSource={openSource} onOpenNote={onOpenNote} />}
        {section === "research" && project && <ResearchSection key={project.id} project={project} onProjectChange={onProjectChange} onDownload={onDownload} />}
        {section === "archives" && library && <ArchivesSection key={archivesAt.nonce ?? "a"} library={library} storage={storage} project={project} onProjectChange={onProjectChange}
          personId={archivesAt.personId} around={archivesAt.around} openCopyId={archivesAt.copyId} onSaved={() => setReviewTick((t) => t + 1)} onOpenRecord={openRecord} />}
        {section === "matches" && library && <MatchesSection library={library} storage={storage} project={project} onProjectChange={onProjectChange} onOpen={openRecord} />}
        {section === "places" && library && <PlacesSection library={library} project={project} onProjectChange={onProjectChange} storage={storage} focusKeys={placesFocus?.places ?? null} focusLabel={placesFocus?.placesLabel ?? ""} onBack={placesFocus ? onClose : null} />}
        {section === "review" && library && <ReviewSection library={library} onOpen={openRecord} onCount={setToReview} project={project} onProjectChange={onProjectChange} onOpenFact={onOpenNote} treeCount={treeCount} onCheckTree={onCheckTree} conflicts={conflicts} onCompare={onOpenPerson} />}
        {section === "documents" && library && <DocumentsSection storage={storage} library={library} project={project} onProjectChange={onProjectChange} inlineWorkspace openAt={openAt} onNoteLinked={noteLinked} onSeeByRecord={() => setSection("review")} onProposalsChanged={() => setReviewTick((t) => t + 1)} onOpenArchives={() => { setArchivesAt({ personId: null, copyId: null, nonce: Date.now() }); setSection("archives"); }} />}
        {section === "ai" && library && project && <LegacySection library={library} storage={storage} project={project} onProjectChange={onProjectChange} pending={pending} onPending={setPending} candidates={candidates} />}
        {section === "ai" && library && storage?.getSetting && <><AiSettings storage={storage} /><TranskribusSettings storage={storage} /><GeoNamesSettings storage={storage} /><NameVariants library={library} project={project} storage={storage} onOpen={openRecord} onProjectChange={onProjectChange} /><GivenNames storage={storage} /><DateConverter /></>}
      </div>
    </div>
  );
}
