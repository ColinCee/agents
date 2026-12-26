---
name: recording-learnings
description: Puts what an agent learns in its one home in git (user rules, AGENTS.md, a skill, a decision record, notes) and keeps rule files short. Use when writing down a rule, preference, lesson or decision, or editing AGENTS.md, a skill or an ADR.
license: MIT
---

What an agent learns goes in git, where every machine gets it, never in an agent's local auto-memory.

## Homes

| Learned | Home |
|---|---|
| A rule for most sessions in several repositories | The user's own instructions, in the repository they are installed from, once the user agrees |
| A rule for one project | [By who needs it](#skills-and-project-documents) |
| A mistake a skill allowed | The step of that skill it belongs to |
| A comparison that was run, and what lost | A decision record |
| Why one piece of code is the way it is, when the code cannot show it | A brief why-comment there |
| A private fact about the user or their machines | Their private notes, never a public repository |
| Status, open bugs, open questions, next steps | The project's issue tracker or pull request |

## Agent rules

`AGENTS.md` is read on every turn, so each line costs every task.

- It holds a line on what the project is, one checks command, a table of when to read which skill or document, and only the rules every change needs.
- Write down what a better model still could not know: a preference, a permission, a fact about the project or machine. Leave out general good practice.
- A rule says what to do in one short sentence: no people's names, dates or history, and a reason only when it changes what an agent does.
- Adding a rule condenses the file: merge it with any rule it overlaps, and move what no longer applies to every change into a skill or document.
- Keep agent setup harness-agnostic: `AGENTS.md` and `.agents/skills/<name>/SKILL.md`, linked from `AGENTS.md` so any agent finds it. Use Claude, Codex or Gemini files only where unavoidable.

## Skills and project documents

An agent pays for a whole file each time it opens it, so place a project's rule by who needs it:

| Who needs it | Home |
|---|---|
| Every change | `AGENTS.md` |
| Several kinds of work, which must agree on it | A document in `docs/` |
| Every job of one kind | That skill's `SKILL.md` |
| Only some jobs of that kind | `references/<topic>.md` in the skill's folder, with a line in `SKILL.md` saying when to read it |

- Before adding to a skill, read what is there: move out what only some of its jobs use, and cut what a better model already knows.
- Start a new skill only for one kind of work whose steps keep being repeated or got wrong. Its description says what it does, then `Use when` with the words a person would say, since agents choose by that line. Add its row to `AGENTS.md`.
- Before renaming a skill, search every repository, installed copy and scheduled task that names it, and change them together.

## Decision records

A decision record keeps only what code cannot: options that lost, so no one runs the comparison again.

- Write one only where an agent would likely propose a loser again and rechecking would take hours or rests on the user's taste. Per-change tuning, seed comparisons and benchmarks go in the pull request.
- Put it in `docs/adr/<area>.md`, never numbered, in the repository that owns it. New evidence rewrites that area's record in place.
- Shape: one line on what was chosen, then "Lost, and why", with the number that proves each. No status, migration steps or history. Longer evidence goes in `docs/adr/<area>/`.
