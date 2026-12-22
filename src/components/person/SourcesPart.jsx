import React, { useState } from "react";
import { C, SOURCE_TYPE_LABELS } from "../../theme.js";
import { sourcesOfPerson } from "../../models/personFacts.js";
import { small, mini } from "./styles.js";

/** The project's sources that concern a person, each once, with the facts that cite it. */
export default function SourcesPart({ project, personId, storage }) {
  const list = sourcesOfPerson(project, personId);
  const [error, setError] = useState("");
  const open = async (s) => {
    setError("");
    const tab = window.open("", "_blank");   // before the wait, or the browser blocks it
    try {
      const blob = await storage.loadBlob(s.blobKey);
      if (!blob) throw new Error("its file is not stored here");
      const url = URL.createObjectURL(blob);
      if (tab) { tab.opener = null; tab.location.href = url; } else throw new Error("the browser blocked the new tab");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { tab?.close(); setError(`“${s.title}” could not be opened: ${e.message}.`); }
  };
  return (
    <section aria-label="Sources" data-testid="person-sources">
      {!list.length && <div style={small}>No source is cited by their facts or linked to them yet.</div>}
      {error && <div role="alert" style={{ ...small, color: C.focus }}>{error}</div>}
      {list.map(({ source: s, cited, uses }) => (
        <div key={s.id} data-testid="person-source" style={{ borderTop: `1px solid ${C.rule}`, padding: "6px 0", display: "flex", gap: 8, alignItems: "baseline" }}>
          <span style={{ font: "600 10px 'IBM Plex Mono', monospace", color: C.inkSoft }}>{SOURCE_TYPE_LABELS[s.type] ?? "SRC"}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ font: "600 12.5px Archivo, sans-serif", color: C.ink, overflowWrap: "anywhere" }}>{s.title}</div>
            <div style={small}>{[cited.length && `cited by ${cited.length} fact${cited.length === 1 ? "" : "s"}: ${cited.join(", ")}`, ...uses, s.fileMissing && "its file is missing"].filter(Boolean).join(" · ")}</div>
          </div>
          {s.blobKey && !s.fileMissing && /^(image|application\/pdf|audio|video|text\/plain)/.test(s.mimeType ?? "") && !/svg/.test(s.mimeType) && <button style={mini} aria-label={`Open ${s.title}`} onClick={() => open(s)}>Open</button>}
          {s.type === "url" && /^https?:\/\//i.test(s.url ?? "") && <a href={s.url} target="_blank" rel="noreferrer noopener" style={{ ...small, color: C.rel[2] }}>Open the link</a>}
        </div>
      ))}
    </section>
  );
}
