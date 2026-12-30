import React, { Suspense, lazy, useState } from "react";
import { inOrder, researchOfPerson } from "../../conclusions/researchLog.js";
import { AddEntry, QuestionList, SearchRows, questionWords, useResearchLog } from "../research/ResearchList.jsx";
import { small, mini } from "./styles.js";

const TaskWindow = lazy(() => import("../research/TaskWindow.jsx"));
const AnswerWindow = lazy(() => import("../research/AnswerWindow.jsx"));

/**
 * The research log on a person's page: their questions with the searches under them, their other searches. `agent`:
 * { library, storage, loadEvidence, loadConflicts, onDownload, onReview }, for a research task and its answer (ADR-0010).
 */
export default function ResearchPart({ project, personId, onChange, agent = null }) {
  const [open, setOpen] = useState(null);   // "task" | "answer"
  const log = useResearchLog(project, onChange), { questions, searches } = researchOfPerson(project, personId), shown = new Set(questions.map((q) => q.id));
  const own = inOrder(searches.filter((s) => !shown.has(s.questionId)));
  return (
    <section aria-label="Research" data-testid="person-research">
      {!questions.length && !own.length && <div style={{ ...small, marginBottom: 6 }}>What you want to find out, where you looked and where you still mean to look, also when nothing was found.</div>}
      <QuestionList project={project} questions={[...questions.filter((q) => q.status === "open"), ...questions.filter((q) => q.status !== "open")]} searches={searches} log={log} personId={personId} />
      {own.length > 0 && <div style={{ marginBottom: 10 }}><SearchRows project={project} searches={own} log={log} personId={personId} questionOf={questionWords(project)} /></div>}
      {log.notice}
      <AddEntry project={project} log={log} personIds={[personId]} />
      {agent && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
        <button style={mini} title="A text with what is known and what to look for, for an AI agent that can search the web" onClick={() => setOpen("task")}>Research task for an agent…</button>
        <button style={mini} title="Read what the agent found; you choose what to keep" onClick={() => setOpen("answer")}>Read the agent's answer…</button></div>}
      {open && <Suspense fallback={null}>{open === "task"
        ? <TaskWindow project={project} personId={personId} library={agent.library} loadEvidence={agent.loadEvidence} loadConflicts={agent.loadConflicts} onChange={onChange} onDownload={agent.onDownload} onClose={() => setOpen(null)} />
        : <AnswerWindow project={project} personId={personId} library={agent.library} storage={agent.storage} onChange={onChange} onReview={agent.onReview} onClose={() => setOpen(null)} />}</Suspense>}
    </section>
  );
}
