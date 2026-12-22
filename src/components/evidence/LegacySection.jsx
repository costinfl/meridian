import React, { useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { dryRunLegacyConversion, formatDryRun, convertLegacyFacts, confirmLegacyVerified } from "../../conclusions/legacyFacts.js";
import { decideLink } from "../../conclusions/personaLinks.js";
import { displayName } from "../../models/project.js";

// Legacy facts (Phase 4), in Settings & tools since the feature review (round 1): the one-time step that records the
// facts of an older timeline as evidence. Shown only while something is left to do.

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };

/** The day after the evidence layer came on for every project: a project made since has no facts from before it. */
export const LAYER_FROM = "2026-11-17";
export const legacyApplies = (project) => !!project && (!!project.legacyEvidence || !project.createdAt || project.createdAt < LAYER_FROM);

export default function LegacySection({ library, storage, project, onProjectChange, pending, onPending, candidates }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const report = useMemo(() => dryRunLegacyConversion(project), [project]);
  const acceptLink = (link) => {
    onProjectChange?.((p) => decideLink(p, link.id, "accepted", { decidedBy: "user" }).project);
    setMessage("Link accepted.");
  };
  const toConvert = Object.values(report.facts).reduce((n, f) => n + f.toConvert, 0) + report.wouldCreate.records;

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
    onPending(0);
    return `Confirmed ${r.confirmed} verified facts${r.skipped ? ` (${r.skipped} skipped)` : ""}.`;
  });

  // what was just done stays readable after the last step
  if (!message && !(legacyApplies(project) && (toConvert > 0 || pending > 0 || candidates.length > 0))) return null;
  return (
          <div data-testid="legacy-section" style={{ marginBottom: 18, paddingBottom: 14, borderBottom: `1px solid ${C.rule}` }}>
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
  );
}
