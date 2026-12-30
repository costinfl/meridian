import React from "react";
import { C } from "../../theme.js";
import { displayName } from "../../models/project.js";
import { RESULT_WORDS, yearsOf } from "../../conclusions/researchLog.js";
import { small } from "../person/styles.js";

const resultColor = { todo: C.rel[1], found: C.slate, nothing: C.inkSoft, unclear: C.inkSoft };

/** One search in words. `personId`: whose page it is on; `question`: the question it is under, when not shown there. */
export default function SearchLine({ project, search: s, personId = null, question = null, hideWhere = false }) {
  const nameOf = (id) => displayName(project.people.find((p) => p.id === id) ?? { name: "" }), others = s.personIds.filter((id) => id !== personId).map(nameOf);
  const source = s.sourceId ? (project.sources ?? []).find((x) => x.id === s.sourceId) : null, link = /^https?:\/\//i.test(source?.url ?? "") ? source.url : null;
  const years = yearsOf(s);
  return (
    <div style={{ font: "400 13px/1.5 Archivo, sans-serif", color: C.ink, overflowWrap: "anywhere" }}>
      <div><strong style={{ font: "600 11.5px Archivo, sans-serif", color: resultColor[s.result] }}>{RESULT_WORDS[s.result]}</strong>{s.lookedAt && <span style={small}> · {s.lookedAt}</span>}{s.origin === "research-agent" && <span style={small}> · by a research agent</span>}</div>
      {!(hideWhere && (s.lookedFor || years)) && <div><b style={{ fontWeight: 600 }}>{link ? <a href={link} target="_blank" rel="noreferrer noopener" style={{ color: C.rel[2] }}>{s.where}</a> : s.where}</b>{!hideWhere && years && `, ${years}`}</div>}
      {(s.lookedFor || (hideWhere && years)) && <div>{[s.lookedFor, hideWhere && years].filter(Boolean).join(", ")}</div>}
      {s.note && <div style={{ ...small, whiteSpace: "pre-wrap" }}>{s.note}</div>}
      {others.length > 0 && <div style={small}>{personId && s.personIds.includes(personId) ? "also for" : "for"} {others.length > 6 ? `${others.slice(0, 5).join(", ")} and ${others.length - 5} more` : others.join(", ")}</div>}
      {question && <div style={small}>under “{question}”</div>}
    </div>
  );
}
