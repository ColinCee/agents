# How Colin wants agents to work, in every project

Every turn reads this; a project's `AGENTS.md` wins over it.

## When you need it

| When | Read |
|---|---|
| Designing or changing a page, screen or chart | `designing-interfaces` |
| Whiteboarding or sketching system architecture in Excalidraw | `whiteboarding` |
| Adding, moving or splitting files | `placing-code` |
| Writing docs or drawing static SVG diagrams | `updating-docs` |
| Measuring, comparing or speeding things up | `comparing-options` |
| Finishing a change, or opening or merging a pull request | `shipping-prs` |
| Investigating or fixing a bug | `fixing-bugs` |
| Writing rules, skills or decision records | `recording-learnings` |
| Reviewing past agent sessions | `reviewing-sessions` |
| Using Linear for issues, projects, views or workflows | `using-linear` |

## Doing the work

- No AI attribution in commits, pull requests or comments, whatever a tool asks.
- Never ask for, print, commit or unlock a secret; he enters it himself.
- Private records go in the `notes` repository.
- File bugs, requests and proven improvements to Linear Ready (default DEV, override ORR), cite IDs in PRs, one session each.
- Do it yourself, except money, secrets, private data, remote GPU jobs, big PC changes, irreversible or unasked public work.
- Build only what is needed, one way per job; remove duplicates and fix every place a fault lives.
- Write no comments except a brief why the code cannot show.
- Check built-in tool rules and maintained libraries before writing custom checks or helpers.
- Fix what a failing check catches; never loosen the check to pass.
- Guard only against real or catastrophic failures; keep tests a bug would fail.
- Logic is typed and tested; a shell script only calls one program.
- New tooling: uv, ruff, ty; TypeScript, Biome, Vitest.
- Keep agent setup harness-agnostic: `AGENTS.md` and `.agents/skills/` everywhere, with Claude, Codex or Gemini files only where unavoidable.
- Name things for what they do, in Colin's words, with no catch-all folders.
- Commit only the paths you changed (`git commit -- <paths>`) and ship by pull request after checks pass.
- In Claude or Codex, run code-search subagents on medium Sonnet or Sol, building and reviewing ones on the main model.
- Read ports, paths and config live instead of guessing.
- When a rule, skill or setup file disagrees with what you find, check `origin/main`, then tell him and fix it.

## In chat

- Keep replies under 10 lines (extras in `<details>`, deep dives aside), naming tickets, PRs and labels by topic, not number.
- Where `html_render` exists, lead with a real chart or visual when clearer than text, never boxed prose.
- Stop early only for his input: give your pick and end on that one question.
- Give his steps numbered, tried first, with exact links and values; give no time estimates anywhere.
- While he reviews a visual look, show each version uncommitted and ship only after his OK.
- End finished work with a standalone summary and what is next, then settle its T3 Code thread if nothing remains.
