import React from "react";
import { inOrder, researchOfPerson } from "../../conclusions/researchLog.js";
import { AddEntry, QuestionList, SearchRows, questionWords, useResearchLog } from "../research/ResearchList.jsx";
import { small } from "./styles.js";

/** The research log on a person's page: their questions with the searches under them, their other searches. */
export default function ResearchPart({ project, personId, onChange }) {
  const log = useResearchLog(project, onChange), { questions, searches } = researchOfPerson(project, personId), shown = new Set(questions.map((q) => q.id));
  const own = inOrder(searches.filter((s) => !shown.has(s.questionId)));
  return (
    <section aria-label="Research" data-testid="person-research">
      {!questions.length && !own.length && <div style={{ ...small, marginBottom: 6 }}>What you want to find out, where you looked and where you still mean to look, also when nothing was found.</div>}
      <QuestionList project={project} questions={[...questions.filter((q) => q.status === "open"), ...questions.filter((q) => q.status !== "open")]} searches={searches} log={log} personId={personId} />
      {own.length > 0 && <div style={{ marginBottom: 10 }}><SearchRows project={project} searches={own} log={log} personId={personId} questionOf={questionWords(project)} /></div>}
      {log.notice}
      <AddEntry project={project} log={log} personIds={[personId]} />
    </section>
  );
}
