import React, { useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { getStorageStatus, describeStorage } from "../../storage/persistence.js";
import { createEvidenceLibrary, noteSubjects, recordsToReview } from "../../evidence/index.js";
import { dryRunLegacyConversion, formatDryRun, convertLegacyFacts, confirmLegacyVerified, countLegacyVerifiedPending, LEGACY_METHOD } from "../../conclusions/legacyFacts.js";
import { currentLinks, decideLink } from "../../conclusions/personaLinks.js";
import { displayName } from "../../models/project.js";
import { weakCitationFacts } from "../../conclusions/weakCitations.js";
import DocumentsSection from "./DocumentsSection.jsx";
import AiSettings from "./AiSettings.jsx";
import DateConverter from "./DateConverter.jsx";
import TranskribusSettings from "./TranskribusSettings.jsx";
import NameVariants from "./NameVariants.jsx";
import GivenNames from "./GivenNames.jsx";
import SearchSection from "./SearchSection.jsx";
import ReviewSection from "./ReviewSection.jsx";
import PeopleSection from "./PeopleSection.jsx";
import MatchesSection from "./MatchesSection.jsx";
import PlacesSection from "./PlacesSection.jsx";
import GeoNamesSettings from "./GeoNamesSettings.jsx";
import ArchivesSection from "./ArchivesSection.jsx";
import { isIndexCopy } from "../../conclusions/indexRecords.js";
import { collectPlaceTexts } from "../../gazetteer/linking.js";
import { waitingMatches, openGroups, noteCandidates } from "../../conclusions/matching.js";

// The Evidence page (its own page beside the timeline; loaded lazily from App.jsx; on unless the project turns it off).
// Sections: Search, Documents (with the page workspace and the review queue), To review (records with proposed values), People (FAN and kinship, Phase 8), Matches (Phase 9), Places (the gazetteer), Settings & tools (AI, dates, accounts), Legacy facts (Phase 4).
export default function EvidencePage({ onClose, storage, project, onProjectChange, initialSection = "search", initialOpen = null, onOpenNote }) {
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
    if (copy && isIndexCopy(copy)) { setArchivesAt({ personId: null, copyId: copy.id, nonce: Date.now() }); setSection("archives"); return; }
    if (copy) setOpenAt({ copyId: copy.id, pageId: null, regionId: null, tab: "reading", nonce: Date.now() });
    setSection("documents");
  };
  const [line, setLine] = useState("Checking storage…");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(null); // verified facts waiting for their one-time confirmation
  const library = useMemo(() => (storage ? createEvidenceLibrary(storage) : null), [storage]);
  useEffect(() => {   // opened from the timeline on a saved index entry
    if (!initialOpen?.copyId || placesFocus || !library) return;
    library.copies.get(initialOpen.copyId).then((copy) => { if (isIndexCopy(copy)) { setOpenAt(null); setArchivesAt({ personId: null, copyId: copy.id, nonce: Date.now() }); setSection("archives"); } }).catch(() => {});
  }, [library]); // eslint-disable-line react-hooks/exhaustive-deps
  const report = useMemo(() => (project ? dryRunLegacyConversion(project) : null), [project]);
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
  const acceptLink = (link) => {
    onProjectChange?.((p) => decideLink(p, link.id, "accepted", { decidedBy: "user" }).project);
    setMessage("Link accepted.");
  };

  // a stamp or margin note linked to its entry: its person waits in Matches for the tree person of the entry (a candidate)
  const noteLinked = async () => {
    const subjects = await noteSubjects(library).catch(() => []);
    onProjectChange?.((p) => noteCandidates(p, subjects).project);
  };

  const toConvert = report ? Object.values(report.facts).reduce((n, f) => n + f.toConvert, 0) + report.wouldCreate.records : 0;

  const run = async (label, fn) => {
    setBusy(true); setMessage(`${label}…`);
    try { setMessage(await fn()); } catch (err) { console.error("Meridian evidence:", err); setMessage(`Failed: ${err.message}`); }
    setBusy(false);
  };

  const convert = () => run("Converting", async () => {
    const res = await convertLegacyFacts({ library, project, loadBlob: (k) => storage.loadBlob(k), saveBlob: (k, b) => storage.saveBlob(k, b) });
    onProjectChange?.(() => res.project);
    const c = res.created;
    return `Done: ${c.assertions} assertions, ${c.personas} personas, ${c.sourcesLinked} sources linked. Nothing was confirmed or accepted.${res.warnings.length ? ` Notes: ${res.warnings.join("; ")}` : ""}`;
  });

  const confirmVerified = () => run("Confirming", async () => {
    const r = await confirmLegacyVerified({ library, project });
    setPending(0);
    return `Confirmed ${r.confirmed} verified facts${r.skipped ? ` (${r.skipped} skipped)` : ""}.`;
  });

  const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
  const navItem = (id, label, extra = null) => (
    <button key={id} onClick={() => setSection(id)} aria-current={section === id ? "page" : undefined}
      style={{ ...btnStyle(section === id), display: "flex", justifyContent: "space-between", width: "100%", textAlign: "left", marginBottom: 6 }}>
      <span>{label}</span>{extra}
    </button>
  );

  return (
    <div data-testid="evidence-page" role="main" aria-label="Evidence" style={{ flex: 1, minHeight: 0, display: "flex", background: C.paperHi }}>
      <nav aria-label="Evidence sections" style={{ width: 210, flexShrink: 0, borderRight: `1px solid ${C.rule}`, padding: 14, display: "flex", flexDirection: "column", overflowY: "auto" }}>
        <div style={{ font: "700 15px Fraunces, Georgia, serif", color: C.ink, marginBottom: 4 }}>Evidence</div>
        <div style={{ ...small, marginBottom: 12 }}>Documents, their text, and the records and facts read from them. Your timeline changes only when you attach evidence to a fact.</div>
        {navItem("search", "Search")}
        {navItem("documents", "Documents")}
        {navItem("review", "To review", toReview + weakFacts > 0 ? <span aria-label="records and facts to review" title={`${toReview} records, ${weakFacts} facts on weak citations`} style={{ font: "500 11px Archivo, sans-serif" }}>{toReview + weakFacts}</span> : null)}
        {project?.people?.length > 0 && navItem("people", "People")}
        {project?.people?.length > 0 && navItem("matches", "Matches", waitingMatches(currentLinks(project)).length + openGroups(project).length > 0 ? <span aria-label="matches waiting">•</span> : null)}
        {navItem("archives", "Archives indexes")}
        {navItem("places", "Places", placesWaiting > 0 ? <span aria-label="places to link" style={{ font: "500 11px Archivo, sans-serif" }}>{placesWaiting}</span> : null)}
        {navItem("ai", "Settings & tools")}
        {report && navItem("legacy", "Legacy facts", pending > 0 || candidates.length > 0 ? <span aria-label="needs attention">•</span> : null)}
        <span style={{ flex: 1 }} />
        <div data-testid="storage-status" style={{ marginTop: 14, font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft, lineHeight: 1.5 }}>{line}</div>
        {onClose && <button onClick={onClose} style={{ ...btnStyle(false), marginTop: 10 }}>← Timeline</button>}
      </nav>
      <div style={{ flex: 1, minWidth: 0, overflowY: "auto", padding: "14px 18px" }}>
        {section === "search" && library && <SearchSection library={library} project={project} storage={storage} onOpen={openHit} onOpenSource={openSource} onOpenNote={onOpenNote} />}
        {section === "archives" && library && <ArchivesSection key={archivesAt.nonce ?? "a"} library={library} storage={storage} project={project} onProjectChange={onProjectChange}
          personId={archivesAt.personId} around={archivesAt.around} openCopyId={archivesAt.copyId} onSaved={() => setReviewTick((t) => t + 1)} onOpenRecord={openRecord} />}
        {section === "matches" && library && <MatchesSection library={library} storage={storage} project={project} onProjectChange={onProjectChange} onOpen={openRecord} />}
        {section === "people" && library && <PeopleSection library={library} project={project} onOpen={openRecord} />}
        {section === "places" && library && <PlacesSection library={library} project={project} onProjectChange={onProjectChange} storage={storage} focusKeys={placesFocus?.places ?? null} focusLabel={placesFocus?.placesLabel ?? ""} onBack={placesFocus ? onClose : null} />}
        {section === "review" && library && <ReviewSection library={library} onOpen={openRecord} onCount={setToReview} project={project} onProjectChange={onProjectChange} onOpenFact={onOpenNote} />}
        {section === "documents" && library && <DocumentsSection storage={storage} library={library} project={project} onProjectChange={onProjectChange} inlineWorkspace openAt={openAt} onNoteLinked={noteLinked} onSeeByRecord={() => setSection("review")} onProposalsChanged={() => setReviewTick((t) => t + 1)} onOpenArchives={() => { setArchivesAt({ personId: null, copyId: null, nonce: Date.now() }); setSection("archives"); }} />}
        {section === "ai" && library && storage?.getSetting && <><AiSettings storage={storage} /><TranskribusSettings storage={storage} /><GeoNamesSettings storage={storage} /><NameVariants library={library} project={project} storage={storage} onOpen={openRecord} onProjectChange={onProjectChange} /><GivenNames storage={storage} /><DateConverter /></>}
        {section === "legacy" && (
          <>
        {report && (
          <div data-testid="legacy-section">
            <div style={{ font: "700 12.5px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Legacy facts</div>
            <div style={small}>
              Each fact on your timeline can be recorded as evidence: <em>proposed</em> assertions (a birth or death gives one for
              the date and one for the place), cited to the fact's own source or to “Legacy Meridian data”. Converting does not
              confirm anything and does not change your facts.
            </div>
            <pre data-testid="dry-run" style={{ ...small, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5, whiteSpace: "pre-wrap", background: C.paper, border: `1px solid ${C.rule}`, borderRadius: 3, padding: 8, margin: "8px 0" }}>{formatDryRun(report)}</pre>
            {report.anomalies.length > 0 && (
              <details style={{ ...small, marginBottom: 8 }}>
                <summary style={{ cursor: "pointer" }}>{report.anomalies.length} anomalies noticed</summary>
                <ul style={{ margin: "4px 0 0 16px", padding: 0 }}>{report.anomalies.slice(0, 30).map((a, i) => <li key={i}>{a.kind}: {a.message}</li>)}</ul>
              </details>
            )}
            <button style={btnStyle(false)} disabled={busy || !toConvert} onClick={convert} title="Writes evidence; your timeline facts stay as they are">
              {toConvert ? `Convert ${toConvert} legacy items to evidence` : "Nothing left to convert"}
            </button>

            {project?.legacyEvidence && pending > 0 && (
              <div style={{ marginTop: 10 }}>
                <div style={small}>
                  {pending} converted facts are marked <strong>verified</strong>. This one-time step records your earlier verification as
                  decisions (decided by “legacy-verified”). Facts you did not verify stay proposed.
                </div>
                <button style={{ ...btnStyle(true), marginTop: 6 }} disabled={busy} onClick={confirmVerified}>Confirm {pending} verified facts</button>
              </div>
            )}
            {candidates.length > 0 && (
              <div style={{ marginTop: 12 }} data-testid="legacy-links">
                <div style={small}>
                  {candidates.length} people have a legacy record waiting to be linked. Accepting a link states that the record
                  made from a person's old timeline data is that person. Each one is accepted separately.
                </div>
                <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, maxHeight: 150, overflowY: "auto" }}>
                  {candidates.map((l) => {
                    const person = (project.people ?? []).find((p) => p.id === l.personId);
                    const name = displayName(person) || "Unnamed";
                    return (
                      <li key={l.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "2px 0", font: "500 12px Archivo, sans-serif", color: C.ink }}>
                        <span>{name}</span>
                        <button style={{ ...btnStyle(false), padding: "2px 8px", fontSize: 11 }} disabled={busy} onClick={() => acceptLink(l)} aria-label={`Accept link for ${name}`}>Accept link</button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {message && <div role="status" style={{ ...small, marginTop: 8, color: C.ink }}>{message}</div>}
          </div>
        )}

          </>
        )}
      </div>
    </div>
  );
}
