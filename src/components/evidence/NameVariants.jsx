import React, { useEffect, useMemo, useState } from "react";
import { C, btnStyle } from "../../theme.js";
import OldLetters from "./OldLetters.jsx";
import { displayName } from "../../models/project.js";
import { nameCensus, suggestPairs, commonFormsView, nameExamples, notPairKey, NOT_PAIRS_SETTING, notPairsOf, withNotPairs } from "../../resolve/nameVariantSuggest.js";
import { searchKey } from "../../evidence/index.js";

// Name variants (Phase 7 review, c; round 2, 2026-12-19): the spellings and language forms you paired (Ioan –
// Iohannes, Hariton – Haritonu), yours, learned from Matches or suggested here. Search and matching use a pair one
// step only and never chain pairs; a pair says two spellings are one name, never that two people are the same.
// A pair is for given names, surnames or both (Matches uses it for that part of a name; Search for every word).
// Suggestions and the common forms are proposals: nothing is paired until you press Pair (I6).

const small = { font: "400 11.5px Archivo, sans-serif", color: C.inkSoft, lineHeight: 1.5 };
const mini = { ...btnStyle(false), padding: "2px 8px", fontSize: 11 };
const link = { ...mini, border: "none", background: "none", textDecoration: "underline", padding: "0 2px" };
const input = { font: "500 12px Archivo, sans-serif", color: C.ink, background: "#fff", border: `1px solid ${C.rule}`, borderRadius: 3, padding: "3px 6px" };
const head = { font: "700 12px Archivo, sans-serif", color: C.ink, margin: "10px 0 2px" };
const fold = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
const KIND_LABEL = { given: "given names", surname: "surnames", both: "both" };
const ORIGIN_LABEL = { learned: "learned from Matches", suggested: "suggested", manual: "yours" };
const SHOWN = 12;

const counts = (e) => [e?.records?.length ? `${e.records.length} in records` : "", e?.tree?.length ? `${e.tree.length} in your tree` : ""].filter(Boolean).join(", ") || "not found";

/** A name with its counts; opening it lists up to 5 places where it occurs (a record opens its page). */
function NameInContext({ census, kind, entry, name, onOpen }) {
  const [open, setOpen] = useState(false);
  // kind "any": the name as a given name where it is one, else as a surname (a group's heading)
  const find = (k) => census?.names.get(`${k}|${searchKey(name)}`);
  const at = kind === "any" ? (find("given") ? "given" : find("surname") ? "surname" : "given") : kind;
  const e = entry ?? find(at);
  const written = name ?? e?.written ?? "";
  const ex = open && census ? nameExamples(census, at, written) : null;
  return (
    <span data-testid="name-in-context">
      <button style={link} aria-expanded={open} aria-label={`Where ${written} occurs`} onClick={() => setOpen((x) => !x)}>{written}</button>
      <span style={small}> ({counts(e)})</span>
      {ex && (
        <span data-testid="name-examples" style={{ display: "block", margin: "2px 0 4px 12px" }}>
          {ex.records.map((r) => (
            <span key={r.personaId} style={{ ...small, display: "block" }}>
              {r.text}{onOpen && r.open?.pageId && <> <button style={mini} onClick={() => onOpen(r.open)}>Open page</button></>}
            </span>
          ))}
          {ex.tree.map((t) => <span key={t.personId} style={{ ...small, display: "block" }}>In your tree: {t.text}</span>)}
          {!ex.records.length && !ex.tree.length && <span style={small}>Not in the records or the tree.</span>}
        </span>
      )}
    </span>
  );
}

export default function NameVariants({ library, project = null, storage = null, onOpen, onProjectChange }) {
  const [pairs, setPairs] = useState(null);
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState({ canonical: "", variant: "", kind: "both" });
  const [msg, setMsg] = useState("");
  const [snapshot, setSnapshot] = useState(null);
  // Not a pair: kept in the project, so it travels with the bundle (PR #51 review, b); without a project, here only
  const [localNot, setLocalNot] = useState([]);
  const notPairs = useMemo(() => [...new Set([...notPairsOf(project), ...localNot])], [project, localNot]);
  const [recordsToo, setRecordsToo] = useState(false);
  const [more, setMore] = useState(false);
  const [common, setCommon] = useState(false);
  const load = async () => setPairs((await library.nameVariants.list()).sort((a, b) => a.canonical.localeCompare(b.canonical) || a.variant.localeCompare(b.variant)));
  useEffect(() => { load().catch((e) => setMsg(e.message)); }, [library]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    library.searchIndex?.snapshot?.().then((s) => { if (live) setSnapshot(s); }).catch(() => {});
    // the device setting of before is moved into the project once
    storage?.getSetting(NOT_PAIRS_SETTING).then(async (v) => {
      if (!live || !Array.isArray(v) || !v.length) return;
      if (onProjectChange && project) { onProjectChange((p) => withNotPairs(p, v)); await storage.putSetting(NOT_PAIRS_SETTING, []).catch(() => {}); }
      else setLocalNot(v);
    }).catch(() => {});
    return () => { live = false; };
  }, [library, storage]);

  const tree = useMemo(() => (project?.people ?? []).map((p) => ({ id: p.id, name: displayName(p) })), [project]);
  const census = useMemo(() => (snapshot ? nameCensus({ snapshot, tree }) : null), [snapshot, tree]);
  const suggestions = useMemo(() => (census && pairs ? suggestPairs(census, { pairs, notPairs, recordsToo }) : []), [census, pairs, notPairs, recordsToo]);
  const commonView = useMemo(() => (census && pairs && common ? commonFormsView(census, { pairs }) : null), [census, pairs, common]);

  const add = async () => {
    try {
      const r = await library.nameVariants.add({ canonical: form.canonical.trim(), variant: form.variant.trim(), origin: "manual", kind: form.kind });
      setMsg(`Paired: ${r.canonical} – ${r.variant}.`); setForm({ canonical: "", variant: "", kind: "both" }); await load();
    } catch (e) { setMsg(e.message); }
  };
  const pairUp = async (canonical, variant, kind, origin = "suggested") => {
    try {
      const r = await library.nameVariants.add({ canonical, variant, origin, kind });
      setMsg(`Paired: ${r.canonical} – ${r.variant} (${KIND_LABEL[r.kind]}).`); await load();
    } catch (e) { setMsg(e.message); }
  };
  const notAPair = async (s) => {
    const key = notPairKey(s.kind, s.a.key, s.b.key);
    if (onProjectChange && project) onProjectChange((p) => withNotPairs(p, [key]));
    else setLocalNot((x) => [...new Set([...x, key])]);
    setMsg(`Not a pair: ${s.a.written} – ${s.b.written}. It will not be suggested again.`);
  };
  const setKind = async (p, kind) => {
    try { await library.nameVariants.setKind(p.id, kind); setMsg(`${p.canonical} – ${p.variant}: for ${KIND_LABEL[kind]}.`); await load(); }
    catch (e) { setMsg(e.message); }
  };
  const remove = async (p) => {
    if (!window.confirm(`Remove the pair ${p.canonical} – ${p.variant}? Search and matching will no longer treat them as one name.`)) return;
    await library.nameVariants.remove(p.id);
    await library.searchIndex.remove();   // rebuilt without the pair at the next search
    setMsg(`Removed: ${p.canonical} – ${p.variant}.`); await load();
  };

  const shown = (pairs ?? []).filter((p) => !filter.trim() || fold(`${p.canonical} ${p.variant}`).includes(fold(filter.trim())));
  // grouped by name: each name with the names paired with it, one step (a pair is listed under its first name; the
  // other name's line names it too, so nothing looks chained)
  const groups = useMemo(() => {
    const partners = new Map();
    const put = (k, written, other) => { if (!partners.has(k)) partners.set(k, { written, others: [] }); if (!partners.get(k).others.includes(other)) partners.get(k).others.push(other); };
    for (const p of pairs ?? []) { put(p.canonicalKey, p.canonical, p.variant); put(p.variantKey, p.variant, p.canonical); }
    const rows = new Map();
    for (const p of shown) { if (!rows.has(p.canonicalKey)) rows.set(p.canonicalKey, []); rows.get(p.canonicalKey).push(p); }
    const keys = new Set([...rows.keys()]);
    for (const p of shown) keys.add(p.variantKey);
    return [...keys].map((k) => ({ key: k, ...partners.get(k), rows: rows.get(k) ?? [] })).sort((a, b) => a.written.localeCompare(b.written));
  }, [pairs, shown]);   // eslint-disable-line react-hooks/exhaustive-deps
  const kindOf = (p) => p.kind ?? "both";
  const sugShown = more ? suggestions : suggestions.slice(0, SHOWN);

  return (
    <div data-testid="name-variants" style={{ marginTop: 16 }}>
      <div style={{ font: "700 13px Archivo, sans-serif", color: C.ink, marginBottom: 4 }}>Name variants</div>
      <div style={small}>
        Spellings and language forms of one name (Ioan – Iohannes, Hariton – Haritonu). Search and Matches treat a pair as
        one name, one step only (Ion – Ioan and Ioan – Iohannes do not make Ion – Iohannes). A pair is about spelling, never
        a decision that two people are the same. Matches uses a pair for given names, surnames or both, as you choose.
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", margin: "6px 0" }}>
        <input aria-label="Name" placeholder="name, e.g. Ioan" value={form.canonical} onChange={(e) => setForm({ ...form, canonical: e.target.value })} style={{ ...input, width: 150 }} />
        <span style={small}>–</span>
        <input aria-label="Variant" placeholder="variant, e.g. Iohannes" value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })} style={{ ...input, width: 150 }} />
        <select aria-label="For" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} style={input}>
          <option value="both">given names and surnames</option><option value="given">given names</option><option value="surname">surnames</option>
        </select>
        <button style={mini} disabled={!form.canonical.trim() || !form.variant.trim()} onClick={add}>Add pair</button>
        <OldLetters />
        <input aria-label="Filter pairs" placeholder="filter" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ ...input, width: 120, marginLeft: "auto" }} />
      </div>
      {msg && <div role="status" style={{ ...small, color: C.ink }}>{msg}</div>}
      {pairs && !pairs.length && <div style={small}>No pairs yet.</div>}
      <div style={{ maxHeight: 320, overflowY: "auto" }}>
        {groups.map((g) => (
          <div key={g.key} data-testid="variant-group" style={{ borderTop: `1px solid ${C.ruleFaint}`, padding: "3px 0" }}>
            <div style={{ ...small, color: C.ink }}>
              <NameInContext census={census} kind="any" name={g.written} onOpen={onOpen} /> — {g.others.join(" · ")}
            </div>
            {g.rows.map((p) => (
              <div key={p.id} data-testid="variant-pair" style={{ ...small, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", paddingLeft: 12 }}>
                <span style={{ flex: 1, color: C.ink }}>{p.canonical} – {p.variant}</span>
                <label style={small}>for{" "}
                  <select aria-label={`For ${p.canonical} – ${p.variant}`} value={kindOf(p)} onChange={(e) => setKind(p, e.target.value)} style={{ ...input, padding: "1px 4px", fontSize: 11 }}>
                    <option value="both">both</option><option value="given">given names</option><option value="surname">surnames</option>
                  </select>
                </label>
                <span style={small}>{ORIGIN_LABEL[p.origin] ?? "yours"}{p.createdAt ? ` · ${new Date(p.createdAt).toLocaleDateString()}` : ""}</span>
                <button style={mini} aria-label={`Remove ${p.canonical} – ${p.variant}`} onClick={() => remove(p)}>Remove</button>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div data-testid="variant-suggestions">
        <div style={head}>Suggested pairs{census ? ` (${suggestions.length})` : ""}</div>
        <div style={small}>
          Names of your records and your tree that look like one name written two ways. Check each one: Pair adds it,
          Not a pair hides it for good (kept in the project and its bundle). Names of your tree come first, since those are the ones Matches looks for.
        </div>
        <label style={{ ...small, display: "block", margin: "2px 0" }}>
          <input type="checkbox" checked={recordsToo} onChange={(e) => setRecordsToo(e.target.checked)} /> Show suggestions between record names too
        </label>
        {!census && <div style={small}>Reading the names…</div>}
        {census && !suggestions.length && <div style={small}>No suggestions.</div>}
        {sugShown.map((s) => (
          <div key={notPairKey(s.kind, s.a.key, s.b.key)} data-testid="variant-suggestion" style={{ borderTop: `1px solid ${C.ruleFaint}`, padding: "3px 0" }}>
            <div style={{ ...small, color: C.ink }}>
              <NameInContext census={census} kind={s.kind} entry={s.a} onOpen={onOpen} /> – <NameInContext census={census} kind={s.kind} entry={s.b} onOpen={onOpen} />
              <span style={small}> · {KIND_LABEL[s.kind]} · {s.text}</span>
            </div>
            <div style={{ ...small, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ flex: 1 }}>
                {s.adds.records ? `Pairing would let Matches compare ${s.adds.records} more record ${s.adds.records === 1 ? "person" : "people"} with ${s.adds.tree} ${s.adds.tree === 1 ? "person" : "people"} of your tree.` : s.recordOnly ? "Both names are only in the records." : ""}
              </span>
              <button style={mini} aria-label={`Pair ${s.a.written} – ${s.b.written}`} onClick={() => pairUp(s.a.written, s.b.written, s.kind)}>Pair</button>
              <button style={mini} aria-label={`Not a pair ${s.a.written} – ${s.b.written}`} onClick={() => notAPair(s)}>Not a pair</button>
            </div>
          </div>
        ))}
        {suggestions.length > SHOWN && <button style={{ ...link, marginTop: 4 }} onClick={() => setMore((x) => !x)}>{more ? "Show fewer" : `Show all ${suggestions.length}`}</button>}
      </div>

      <details data-testid="common-forms" style={{ marginTop: 10 }} onToggle={(e) => setCommon(e.currentTarget.open)}>
        <summary style={{ ...head, cursor: "pointer" }}>Common forms ({commonFormsView({ names: new Map() }).length} groups)</summary>
        <div style={small}>
          The usual forms of Romanian given names (church, Latin and pet forms). A starting point to check, not a rule: a
          group is never applied whole. Pair two forms you have where they are one name in your records.
        </div>
        {commonView?.map((g) => (
          <div key={g.name} data-testid="common-group" style={{ ...small, borderTop: `1px solid ${C.ruleFaint}`, padding: "2px 0" }}>
            <span style={{ color: C.ink, fontWeight: 700 }}>{g.name}</span>:{" "}
            {g.forms.map((f, i) => (
              <span key={f.key}>{i ? " · " : ""}<span style={{ color: f.records || f.tree ? C.ink : C.inkSoft }}>{f.form}</span>{f.records || f.tree ? ` (${[f.records ? `${f.records} in records` : "", f.tree ? `${f.tree} in tree` : ""].filter(Boolean).join(", ")})` : ""}</span>
            ))}
            {g.pairable.map(([x, y]) => (
              <button key={`${x.key}|${y.key}`} style={{ ...mini, marginLeft: 6 }} aria-label={`Pair ${x.form} – ${y.form}`} onClick={() => pairUp(x.form, y.form, "given")}>Pair {x.form} – {y.form}</button>
            ))}
          </div>
        ))}
      </details>
    </div>
  );
}
