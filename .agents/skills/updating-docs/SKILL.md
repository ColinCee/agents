---
name: updating-docs
description: Keeps documentation accurate, concise and easy to scan. Use when writing or revising docs, runbooks, example files or posts, drawing static SVG diagrams or changing documented behaviour.
license: MIT
---

Keep a fact in git only when the code cannot show it and a reader would otherwise make a mistake. Update docs in the same pull request as the behaviour they describe.

## Where things belong

| Document | Purpose | Starting size |
|---|---|---|
| `README.md` | What it does, a picture, one start command and links | 300 words |
| `AGENTS.md` | Project-wide rules, checks and when to read each skill | 300 words |
| `docs/architecture.md` | One SVG and a short section per part for code comments to link to | 1,000 words, then split out large sections |
| Recovery page | Only steps a person must do after automation fails | One screen per task |
| Decision record | Costly comparisons and rejected options worth remembering | One page each |

Explain any extra document in the pull request. Follow project conventions. These sizes are guides, never word caps. Only trim the whole set when asked.

- Keep each fact in one place and link to it elsewhere. Leave flags, defaults, settings and lists in code. Automate repeatable steps.
- Keep discussion, bugs and next steps in issues or pull requests. Put one-off migrations, tuning runs and experiment logs in the pull request.
- Keep shared instructions portable with `AGENTS.md` and `.agents/skills/`. Omit tool-specific paths and flags. Avoid repeating user instructions.

## Editing

1. Read the commits since each document last changed. Verify claims, paths, commands and options against the code. Check counts at the source and recheck related numbers, figures and captions.
2. Correct stale lines in place and delete obsolete ones. Keep history in git. Report code that contradicts a correct doc.
3. Lead with one sentence and the most common task. Put detail behind links or collapsible sections. Use short noun headings, tables for repeated fields, numbered steps and one copyable command per job. Write plainly and cut sales language.
4. For a shared sketch, use `whiteboarding` if installed. Otherwise sketch the request flow on the existing board. For docs, prefer a hand-drawn SVG over Mermaid. Save it beside the doc and link it.
5. Align SVG boxes by both edges, centre labels or use a consistent inset, and leave at least 12px of padding. Reflow the grid when adding parts. Render and measure labels against their boxes with `getBBox`.
6. Make project checks fail on broken links, anchors, backticked repo paths, tasks and references from code comments to docs or records. Use `lychee --offline --include-fragments` for links and anchors, then test the rest separately.
7. Review `git diff --stat`. Offset new sections by cutting as much elsewhere.

## Report

For a docs update, finish with this table and one line on what stayed unchanged and why.

| Where | Was | Now |
|---|---|---|
