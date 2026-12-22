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

Follow project conventions. These sizes are guides, never word caps. Only trim the whole set when asked.

- Keep each fact in one place and link to it elsewhere. Leave flags, defaults, settings and lists in code.
- Keep discussion, bugs and next steps in issues or pull requests, with one-off migrations, tuning runs and experiment logs.
- Keep shared instructions portable with `AGENTS.md` and `.agents/skills/`. Omit tool-specific paths and flags. Avoid repeating user instructions.

## Editing

- Verify claims, paths, commands and counts against the code. Report code that contradicts a correct doc.
- Correct stale lines in place and delete obsolete ones, without noting the removal. Offset new sections by cutting as much elsewhere.
- Lead with one sentence and the most common task. Put detail behind links or collapsible sections. Write plainly and cut sales language.
- For docs, prefer a hand-drawn SVG over Mermaid, saved beside the doc. Align boxes by both edges, leave at least 12px of padding, then render it and measure labels against their boxes with `getBBox`.
- Make project checks fail on broken links, anchors, backticked repo paths and references from code comments to docs. Use `lychee --offline --include-fragments` for links and anchors.
