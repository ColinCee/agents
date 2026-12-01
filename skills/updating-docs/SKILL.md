---
name: updating-docs
description: Keeps docs and posts true and few, so only what must be kept goes in git, with stale lines fixed in place, one home per fact and numbers checked. Use when code changes that a doc describes, or writing a doc, runbook, example file or post.
license: MIT
---

A stale doc misleads every reader, so the best doc is none: the current code records what a system does. A doc is living, never a log: it keeps only principles, what was tried and failed, and results too costly to recompute, rewritten in place. Make each one true and the set smaller than before.

## When to write one

A line goes in git only if a future reader would do the wrong thing without it and the code cannot say it; the rest lives where its work happens. Write it in the pull request that changes the behaviour, never ahead of it.

A project's whole set, by default:

| Document | Holds | Size, a starting point |
|---|---|---|
| `README.md` | What it is, a person's one start command, links | About 300 words |
| `AGENTS.md` | The index an agent reads every turn (`recording-learnings`) | About 300 words |
| `docs/architecture.md` | One hand-drawn SVG of how the parts connect, then a short section per part, the one home code comments point to | About 1,000 words; a part that outgrows it gets its own linked page |
| A recovery page, if any | Only hand steps no script can do once the automation is gone (restore, rebuild) | One screen per task |
| Decision records | Comparisons that were run (`recording-learnings`) | One page each |

Anything else needs a reason the pull request states.

Every project's checks run a docs test that fails when a doc's link, `#anchor`, backticked repository path or task (`npm run x`, `mise run x`) names something gone, or a code comment names a doc or record that is gone. lychee (`--offline --include-fragments`) covers links and anchors only and no maintained tool checks the rest, so write that part. No word cap: one made agents trim only what they touched and move words where it did not count. Trim every doc at once only when the user asks.

- Discussion or a to-do list: the issue, pull request or conversation.
- One-time steps (a migration, a switch-over): a checklist in the pull request's description.
- Steps an agent or a script can do: a script or the agent's job, not a runbook.
- No example file repeating a list the code holds, such as `.example` secret files when the deploy script renders the real ones and names every key.

## Documents

1. **Find what changed.** `git log` since each document was last touched; read those commits. Each is a candidate stale line.
2. **Check each claim against the code**, not the document's wording: numbers (count tests by collecting them, such as `pytest --collect-only -q`), paths, commands, names, option lists, routes. A claim about something removed is stale; a line restating what code does is cut to a pointer (step 5), not corrected. Numbers come from their results document, not a message about them; when a source number changes, check every number in the piece (figures, captions, ratios, titles, summaries, linked documents).
3. **Fix the stale line in place**, so the document reads as if always right: never an "Update:", "Note:" or dated line below the old one. Never change what code does here: if the document is right and the code wrong, say so.
4. **Delete what describes removed things**, with no "Removed", "Changes" or history entry unless the project keeps a changelog: git records that.
5. **Give each fact one home.** What code does inside (a flag, a limit, a condition, a module's steps) lives in the code; the document names the file, function or constant. A document keeps only why, where things run and how they connect, traps, steps a person follows, measured results and the user's standing rules; a list a reader picks from stays a table, its details in the code. Text in two files stays where it belongs and the other points to it ("Checks: see `AGENTS.md`"): rules every change needs in `AGENTS.md` (kept short: `recording-learnings`), what it is and how to start it in `README.md`. Copy nothing the user's own instructions already say.
6. **Compare sizes** with `git diff --stat`: a new section cuts as much elsewhere.

## Shape

Readers scan. These defaults yield where the project's own documents differ.

- **One line on what it is at the top**, no introduction paragraph.
- **Most-used first**, the reasons why last.
- **Long documents disclose in layers:** a picture and a few lines first, detail behind tabs, collapsible sections or links.
- **Draw diagrams by hand** as an SVG; before drawing or changing one, read [references/diagrams.md](references/diagrams.md).
- **Same-shape items go in a table** (name, what it does, how to get it). Steps are numbered, anything else bullets; prose only for a reason that needs a sentence.
- **Headings are short nouns** ("Skills", "Tools"); none stands over a single unexplained item.
- **A README is for people:** what it does, a picture of how the parts fit, a person's one start command, links to the docs; for settings and limits, point to the code.
- **One copyable command per job.**
- **Plain words:** no selling ("powerful", "simple"), no hedging, no bold lead-ins on sentences or bullets, no em dashes; titles of a few words.

## The report

When asked to update documents, end with this table, then one line on what was left as it is and why:

| Where | Was | Now |
|---|---|---|

## Gotchas

- One game's docs reached 17,000 words (a design doc restating code and data numbers, records full of history); one pass cut them to 6,000.
- A design doc of ten sections of tables read as a wall; the user wanted the picture and five lines first, the detail one click away.
- A README was rewritten twice for its order, not its content: an introduction first, the main table halfway down, a heading naming a tool nobody had explained. Put the most-used table first and say what each thing is where it appears.
- A results document's summary line went stale twice while its table was right, and a post quoting it updated one chart but left the others, the captions and the title on the old numbers.
