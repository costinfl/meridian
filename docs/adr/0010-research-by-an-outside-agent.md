# 10. Research by an outside agent

- Status: Accepted
- Date: 2026-12-30
- Deciders: project maintainer

## Context

Meridian knows what is known about a person, what is missing, and where somebody already looked. An AI agent that can
open web pages could use all of it. Meridian runs in the browser only (ADR-0005): it cannot run such an agent for hours,
and an agent's words are not evidence until somebody compares them with the source.

## Decision

Meridian writes the task and reads the answer. The agent runs elsewhere; the user starts it.

- **The task** is one Markdown text for any agent (`src/researchTask.js`): what to look for, what is known with its
  sources and certainty, what was searched already, how to work, rules, and the answer format. Nothing is sent: the user
  copies or saves it after seeing the whole text.
- **Living people** are left out of facts, family, records and research log unless the user ticks each one, every time.
  Text the user typed is passed on as it is; full names of living people still in it are pointed out.
- **The answer** is JSON, `meridian-findings-1` (`src/evidence/contract/findings-v1.schema.json`). A finding holds a
  record in the shape of the extraction contract, the exact quotation, its web address, and what speaks for and against.
  It comes from outside, so it is limited in size, only `http(s)` addresses are taken, unknown fields are refused, and a
  bad entry is set aside without losing the others.
- **Findings are proposals.** Each is kept as a small text with one region, so its values cite something (I2). The run is
  an `import`, version `research-agent-1`; every value is proposed, and the link to the person is a candidate in Matches
  (I6). Background becomes the user's own context event with its source. Searches go into the research log with their
  origin; no question is answered by them.
- **Nothing twice.** A finding is recognised by address, quotation, kind and names; a task by its number, kept in
  `project.research.tasks`.

## Consequences

- Any agent can be used, now or later, without keys or costs in Meridian.
- The user carries two texts by hand, and what leaves the device is theirs to decide.
- A finding rests on the agent's quotation until its source is opened. The screens say so. A scan or page can be added in
  Documents as better evidence.
- A change of the format needs a new version of it. Older answers must stay readable.
