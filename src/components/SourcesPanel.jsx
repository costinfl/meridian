import React, { useState, useRef } from "react";
import { C, btnStyle, hexA, SOURCE_TYPES, SOURCE_TYPE_LABELS, SOURCE_TYPE_ACCEPT } from "../theme.js";
import { createSource, displayName } from "../models/project.js";
import { Modal, useEscape } from "./Modal.jsx";
import PeoplePicker from "./PeoplePicker.jsx";

const FILTER_TABS = ["all", ...SOURCE_TYPES];

const FILTER_LABELS = {
  all: "All", image: "Images", document: "Documents",
  audio: "Audio", video: "Video", url: "Links", text: "Notes",
};

function TypeBadge({ type }) {
  return (
    <span style={{
      font: "700 9px 'IBM Plex Mono', monospace",
      color: C.inkSoft,
      background: hexA(C.ink, 0.08),
      border: `1px solid ${C.rule}`,
      borderRadius: 2,
      padding: "1px 4px",
      letterSpacing: ".06em",
      flexShrink: 0,
    }}>
      {SOURCE_TYPE_LABELS[type] ?? type.toUpperCase()}
    </span>
  );
}

const FILE_TYPES = ["image", "document", "audio", "video"];

/** The form of a source, new or (with `source`) an existing one. */
function SourceForm({ source = null, people, storage, onSave, onClose }) {
  const [type, setType] = useState(source?.type ?? "text");
  const [title, setTitle] = useState(source?.title ?? "");
  const [date, setDate] = useState(source?.date ?? "");
  const [repository, setRepository] = useState(source?.repository ?? "");
  const [description, setDescription] = useState(source?.description ?? "");
  const [citation, setCitation] = useState(source?.citation ?? "");
  const [verified, setVerified] = useState(!!source?.verified);
  const [url, setUrl] = useState(source?.url ?? "");
  const [text, setText] = useState(source?.text ?? "");
  const [file, setFile] = useState(null);
  const [linkedPersonIds, setLinkedPersonIds] = useState(source?.linkedPersonIds ?? []);
  const [yearStart, setYearStart] = useState(String(source?.linkedYearRange?.[0] ?? ""));
  const [yearEnd, setYearEnd] = useState(String(source?.linkedYearRange?.[1] ?? ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const now = JSON.stringify([type, title, date, repository, description, citation, verified, url, text, linkedPersonIds, yearStart, yearEnd]);
  const first = useRef(now);
  // a source with a file stays a kind that has one
  const types = source?.blobKey ? FILE_TYPES : SOURCE_TYPES;
  const fileRef = useRef(null);

  const togglePerson = (id) =>
    setLinkedPersonIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);

  const handleSave = async () => {
    if (!title.trim()) return;
    setSaving(true); setError("");
    try {
      let blobKey = null;
      let fileName = null;
      let mimeType = null;

      // a replaced file stays stored: the evidence library or another project may use it (I1)
      const newFile = file && FILE_TYPES.includes(type);
      if (newFile) {
        blobKey = `blob_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        fileName = file.name;
        mimeType = file.type;
        await storage.saveBlob(blobKey, file);
      }

      const ys = parseInt(yearStart), ye = parseInt(yearEnd);
      const linkedYearRange = yearStart && yearEnd && !isNaN(ys) && !isNaN(ye)
        ? [Math.min(ys, ye), Math.max(ys, ye)]
        : null;

      const words = { title: title.trim(), type, date: date.trim(), repository: repository.trim(), description: description.trim(), citation: citation.trim(), verified, linkedPersonIds, linkedYearRange };
      if (source) onSave({
        ...words,
        ...(type === "url" ? { url: url.trim() || null } : {}), ...(type === "text" ? { text: text.trim() || null } : {}),   // what the form does not show stays
        ...(newFile ? { blobKey, fileName, mimeType, fileMissing: false } : {}),
      });
      else onSave(createSource({ ...words, url: type === "url" ? url.trim() || null : null, text: type === "text" ? text.trim() || null : null, blobKey, fileName, mimeType }));
      onClose();
    } catch (err) {
      console.error("Meridian: failed to save source", err);
      setError(`Not saved: ${err.message}`);
      setSaving(false);
    }
  };

  const fieldStyle = {
    width: "100%", boxSizing: "border-box",
    font: "500 12px Archivo, sans-serif", color: C.ink,
    background: "#fff", border: `1px solid ${C.rule}`,
    borderRadius: 3, padding: "5px 8px",
  };
  const labelStyle = { font: "600 10px Archivo, sans-serif", color: C.inkSoft, letterSpacing: ".08em", textTransform: "uppercase", display: "block", marginBottom: 3, marginTop: 10 };

  return (
    <Modal title={source ? "Edit source" : "Add source"} onClose={onClose} width={460} zIndex={200} dirty={now !== first.current || !!file}>
        <div>
          {source?.librarySourceId && (
            <div data-testid="source-linked" style={{ font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 }}>
              This source is also in your evidence library, which keeps its own copy as it was; only the source of this project changes here.
            </div>
          )}
          {/* Type */}
          <label style={labelStyle}>Type</label>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {types.map((t) => (
              <button key={t} style={{ ...btnStyle(type === t), padding: "3px 9px", fontSize: 11 }} onClick={() => setType(t)}>
                {FILTER_LABELS[t]}
              </button>
            ))}
          </div>

          {/* Title */}
          <label style={labelStyle}>Title *</label>
          <input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Source title" style={fieldStyle} />

          {/* Content by type */}
          {["image", "document", "audio", "video"].includes(type) && (
            <>
              <label style={labelStyle}>File</label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button style={{ ...btnStyle(false), padding: "4px 10px", fontSize: 11 }} onClick={() => fileRef.current?.click()}>
                  {file ? "Change file" : source?.blobKey ? "Replace the file" : "Choose file"}
                </button>
                {(file || source?.fileName) && <span style={{ font: "400 10.5px 'IBM Plex Mono', monospace", color: C.inkSoft }}>{file?.name ?? `${source.fileName}${source.fileMissing ? " (missing)" : ""}`}</span>}
              </div>
              <input ref={fileRef} type="file" aria-label="File of the source" accept={SOURCE_TYPE_ACCEPT[type]} onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={{ display: "none" }} />
            </>
          )}

          {type === "url" && (
            <>
              <label style={labelStyle}>URL</label>
              <input aria-label="URL" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" style={fieldStyle} />
            </>
          )}

          {type === "text" && (
            <>
              <label style={labelStyle}>Text / Note</label>
              <textarea aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="Transcription, note, or extract…" style={{ ...fieldStyle, resize: "vertical" }} />
            </>
          )}

          {/* Metadata */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div>
              <label style={labelStyle}>Date</label>
              <input aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} placeholder="1923, circa 1900…" style={fieldStyle} />
            </div>
            <div>
              <label style={labelStyle}>Repository</label>
              <input aria-label="Repository" value={repository} onChange={(e) => setRepository(e.target.value)} placeholder="National Archives…" style={fieldStyle} />
            </div>
          </div>

          <label style={labelStyle}>Description</label>
          <input aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Brief description" style={fieldStyle} />

          <label style={labelStyle}>Citation (APA7)</label>
          <input aria-label="Citation" value={citation} onChange={(e) => setCitation(e.target.value)} placeholder="Author, A. A. (Year). Title. Publisher." style={fieldStyle} />

          <label style={{ ...labelStyle, marginTop: 12 }}>Verification</label>
          <button onClick={() => setVerified((v) => !v)} title="Your own mark: you have checked this source. GEDCOM export writes every source a written fact cites, marked or not"
            style={{ display: "inline-flex", alignItems: "center", gap: 7, cursor: "pointer", background: "none", border: "none", padding: 0 }}>
            <span style={{ width: 16, height: 16, borderRadius: 3, border: `1.5px solid ${verified ? "#34635C" : C.rule}`, background: verified ? "#34635C" : "#fff", color: C.paperHi, font: "700 11px Archivo", display: "flex", alignItems: "center", justifyContent: "center" }}>{verified ? "✓" : ""}</span>
            <span style={{ font: "500 12px Archivo, sans-serif", color: C.ink }}>Verified source</span>
          </button>

          {/* Link to people */}
          {people.length > 0 && (
            <>
              <label style={labelStyle}>Link to people</label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {people.filter((p) => linkedPersonIds.includes(p.id)).map((p) => (
                  <button key={p.id} style={{ ...btnStyle(true), padding: "3px 9px", fontSize: 11 }} onClick={() => togglePerson(p.id)} aria-label={`Unlink ${displayName(p)}`} title="Unlink">{displayName(p)} ×</button>
                ))}
                <PeoplePicker label="Link a person" people={people.filter((p) => !linkedPersonIds.includes(p.id))} onPick={(p) => togglePerson(p.id)} />
              </div>
            </>
          )}

          {/* Year range */}
          <label style={labelStyle}>Year range (optional)</label>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input value={yearStart} onChange={(e) => setYearStart(e.target.value)} placeholder="From" style={{ ...fieldStyle, width: 80 }} />
            <span style={{ font: "500 12px Archivo, sans-serif", color: C.inkSoft }}>–</span>
            <input value={yearEnd} onChange={(e) => setYearEnd(e.target.value)} placeholder="To" style={{ ...fieldStyle, width: 80 }} />
          </div>
        </div>

        {error && <div role="alert" style={{ font: "500 12px Archivo, sans-serif", color: C.focus, marginTop: 8 }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 14 }}>
          <button style={btnStyle(false)} onClick={onClose}>Cancel</button>
          <button style={btnStyle(true)} onClick={handleSave} disabled={!title.trim() || saving}>
            {saving ? "Saving…" : "Save source"}
          </button>
        </div>
    </Modal>
  );
}

export function SourcesPanel({ sources = [], people = [], storage, onAdd, onDelete, onUpdate, onClose, citedCount = () => 0, portraitsOf = () => [] }) {
  const [filter, setFilter] = useState("all");
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState(null);   // the source whose form is open
  useEscape(onClose);
  const remove = (s) => {
    const n = citedCount(s.id), faces = portraitsOf(s.id);
    const says = [n && `${n === 1 ? "1 fact cites it; its citation goes" : `${n} facts cite it; their citations of it go`} too.`, faces.length && `It is the portrait of ${faces.join(", ")}; initials will be shown instead.`].filter(Boolean).join(" ");
    if (says && !window.confirm(`Remove “${s.title}”? ${says}`)) return;
    onDelete(s.id);
  };

  const filtered = filter === "all" ? sources : sources.filter((s) => s.type === filter);

  const panelStyle = {
    position: "fixed", top: 0, right: 0, bottom: 0,
    width: 300, background: C.paperHi,
    borderLeft: `1.5px solid ${C.ink}`,
    display: "flex", flexDirection: "column",
    zIndex: 50,
    boxShadow: "-6px 0 24px rgba(20,28,24,.18)",
  };

  return (
    <>
      <div style={panelStyle}>
        {/* Header */}
        <div style={{ padding: "12px 14px 0", flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <div style={{ font: "700 15px Fraunces, Georgia, serif", color: C.ink }}>
              Sources
              {sources.length > 0 && (
                <span style={{ font: "400 11px 'IBM Plex Mono', monospace", color: C.inkSoft, marginLeft: 8 }}>({sources.length})</span>
              )}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button style={{ ...btnStyle(true), padding: "3px 9px", fontSize: 11 }} onClick={() => setAddOpen(true)}>+ Add</button>
              <button style={{ ...btnStyle(false), padding: "3px 8px", fontSize: 13, lineHeight: 1 }} onClick={onClose} title="Close">×</button>
            </div>
          </div>

          {/* Filter tabs */}
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", paddingBottom: 10, borderBottom: `1px solid ${C.rule}` }}>
            {FILTER_TABS.map((t) => {
              const count = t === "all" ? sources.length : sources.filter((s) => s.type === t).length;
              if (t !== "all" && count === 0) return null;
              return (
                <button
                  key={t}
                  style={{ ...btnStyle(filter === t), padding: "2px 7px", fontSize: 10 }}
                  onClick={() => setFilter(t)}
                >
                  {FILTER_LABELS[t]}{count > 0 ? ` ${count}` : ""}
                </button>
              );
            })}
          </div>
        </div>

        {/* Source list */}
        <div style={{ flex: 1, overflowY: "auto", padding: "8px 14px" }}>
          {filtered.length === 0 && (
            <div style={{ font: "italic 500 12px Fraunces, Georgia, serif", color: C.inkSoft, paddingTop: 16, textAlign: "center" }}>
              {sources.length === 0 ? "No sources yet. Add documents, photos, links, and notes to build your evidence trail." : "No sources of this type."}
            </div>
          )}

          {filtered.map((s) => (
            <div key={s.id} style={{ padding: "8px 10px", marginBottom: 6, background: C.paper, border: `1px solid ${C.rule}`, borderRadius: 3 }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 7 }}>
                <TypeBadge type={s.type} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ font: "600 12px Fraunces, Georgia, serif", color: C.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {s.title}
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
                    <button onClick={() => onUpdate?.(s.id, { verified: !s.verified })} title="Your own mark: you have checked this source. GEDCOM export writes every source a written fact cites, marked or not"
                      style={{ font: "700 8.5px Archivo, sans-serif", letterSpacing: ".06em", textTransform: "uppercase", cursor: "pointer", borderRadius: 2, padding: "1px 5px",
                        color: s.verified ? C.paperHi : C.inkSoft, background: s.verified ? "#34635C" : "none", border: `1px solid ${s.verified ? "#34635C" : C.rule}` }}>
                      {s.verified ? "✓ Verified" : "Unverified"}
                    </button>
                    {s.fileMissing && (
                      <span title="The media file is not stored; only its citation is kept" style={{ font: "700 8.5px Archivo, sans-serif", letterSpacing: ".06em", textTransform: "uppercase", color: C.focus, border: `1px solid ${hexA(C.focus, 0.5)}`, borderRadius: 2, padding: "1px 5px" }}>File missing</span>
                    )}
                  </div>
                  {s.date && (
                    <div style={{ font: "400 10px 'IBM Plex Mono', monospace", color: C.inkSoft, marginTop: 2 }}>{s.date}</div>
                  )}
                  {s.description && (
                    <div style={{ font: "400 11px Archivo, sans-serif", color: C.inkSoft, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.description}</div>
                  )}
                  {s.linkedPersonIds?.length > 0 && (
                    <div style={{ font: "400 9.5px Archivo, sans-serif", color: hexA(C.ink, 0.5), marginTop: 3 }}>
                      {s.linkedPersonIds.length} {s.linkedPersonIds.length === 1 ? "person" : "people"} linked
                    </div>
                  )}
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ font: "400 9.5px 'IBM Plex Mono', monospace", color: C.slate, display: "block", marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {s.url}
                    </a>
                  )}
                </div>
                <button onClick={() => setEditing(s)} aria-label={`Edit ${s.title}`} title="Edit source"
                  style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft, font: "600 11px Archivo, sans-serif", padding: "1px 2px", flexShrink: 0 }}>Edit</button>
                <button
                  onClick={() => remove(s)}
                  aria-label={`Remove ${s.title}`}
                  title="Remove source"
                  style={{ background: "none", border: "none", cursor: "pointer", color: C.inkSoft, fontSize: 14, padding: "0 2px", lineHeight: 1, flexShrink: 0 }}
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {addOpen && (
        <SourceForm
          people={people}
          storage={storage}
          onSave={onAdd}
          onClose={() => setAddOpen(false)}
        />
      )}
      {editing && <SourceForm key={editing.id} source={editing} people={people} storage={storage} onSave={(patch) => onUpdate?.(editing.id, patch)} onClose={() => setEditing(null)} />}
    </>
  );
}
