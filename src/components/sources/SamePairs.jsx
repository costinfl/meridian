import React, { useState } from "react";
import { C, btnStyle } from "../../theme.js";
import { WORD_FIELDS, differing, filledFrom } from "../../conclusions/sourceWords.js";
import { cannotJoin } from "../../conclusions/joinSources.js";
import { mini, small } from "../person/styles.js";
import ChooseWords, { chosenWords } from "./ChooseWords.jsx";
import { plural, sayField } from "./words.js";

const WHY = { title: "They have the same title.", file: "They have the same file.", near: "Their titles are nearly the same.", work: "Both are linked to one work in your evidence library." };
const standing = (r) => [r.source ? "in this project" : r.mine ? "through your records" : "in your evidence library", r.cited && `cited by ${plural(r.cited, "fact")}`, r.records && plural(r.records, "accepted record"), r.files.length && plural(r.files.length, "file")].filter(Boolean).join(", ");

function Pair({ pair, library, busy, onJoin, onApart }) {
  const { a, b } = pair, fields = differing(a.words, b.words), [picks, setPicks] = useState({}), why = cannotJoin(a, b, library);
  return (
    <div data-testid="source-pair" style={{ border: `1px solid ${C.rule}`, borderRadius: 3, background: "#fff", padding: 10, marginBottom: 8 }}>
      <div style={{ ...small, marginBottom: 6 }}>{WHY[pair.why]}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10, marginBottom: 8 }}>
        {[a, b].map((r, i) => <div key={i} style={{ ...small, overflowWrap: "anywhere" }}><strong style={{ color: C.ink, fontSize: 13 }}>{r.words.title}</strong><div>{standing(r)}</div>
          {WORD_FIELDS.slice(1).map(([k, word]) => (sayField(k, r.words[k]) === "—" ? null : <div key={k}>{word}: <span style={{ color: C.ink }}>{sayField(k, r.words[k])}</span></div>))}
          {r.files.map((f) => <div key={f.name}>File: <span style={{ color: C.ink }}>{f.name}</span></div>)}</div>)}
      </div>
      {fields.length > 0 && <><div style={{ ...small, color: C.ink, marginBottom: 4 }}>Which words to keep?</div><ChooseWords fields={fields} picks={picks} onPick={setPicks} mine="the first" theirs="the second" /></>}
      {why && <div style={{ ...small, color: C.focus, marginBottom: 6 }}>{why}</div>}
      <div style={{ display: "flex", gap: 6 }}>
        <button style={{ ...mini, ...btnStyle(true), padding: "2px 10px", fontSize: 11 }} disabled={busy || !!why} onClick={() => onJoin(a, b, chosenWords(filledFrom(a.words, b.words), fields, picks))}>Join</button>
        <button style={mini} disabled={busy} onClick={() => onApart(a, b)}>Not the same</button>
      </div>
    </div>
  );
}

/** The pairs, the certain signs first, below them the weaker one. Nothing is joined without a click (I6). */
export default function SamePairs({ pairs, ...rest }) {
  const near = pairs.filter((p) => p.why === "near"), sure = pairs.filter((p) => p.why !== "near");
  return <><Pairs id="source-pairs" pairs={sure} one="2 sources may be the same" many="pairs of sources may be the same" {...rest} />
    <Pairs id="source-pairs-near" weak pairs={near} one="2 sources have nearly the same title" many="pairs of sources have nearly the same title" {...rest} /></>;
}

function Pairs({ id, pairs, one, many, weak = false, ...rest }) {
  const [open, setOpen] = useState(false);
  if (!pairs.length) return null;
  return (
    <div data-testid={id} style={{ marginBottom: 12 }}>
      <button style={{ ...btnStyle(false), ...(weak ? {} : { color: C.rel[1], borderColor: C.rel[1] }) }} aria-expanded={open} onClick={() => setOpen(!open)}>{pairs.length === 1 ? one : `${pairs.length} ${many}`}</button>
      {open && <div style={{ marginTop: 8 }}>{pairs.slice(0, 10).map((p) => <Pair key={`${p.a.key}|${p.b.key}`} pair={p} {...rest} />)}{pairs.length > 10 && <div style={small}>{pairs.length - 10} more follow when these are done.</div>}</div>}
    </div>
  );
}
