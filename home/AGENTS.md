# How Colin wants agents to work, in every project

Every turn reads this; a project's `AGENTS.md` wins over it.

## When you need it

| When | Read |
|---|---|
| Designing or changing a page, screen or chart | `designing-interfaces` |
| Whiteboarding or sketching system architecture in Excalidraw | `whiteboarding` |
| Adding, moving or splitting files | `placing-code` |
| Writing docs or drawing static SVG diagrams | `updating-docs` |
| Finishing a change, or opening or merging a pull request | `shipping-prs` |
| Investigating or fixing a bug | `fixing-bugs` |
| Writing rules, skills or decision records | `recording-learnings` |
| Reviewing past agent sessions | `reviewing-sessions` |
| Using Linear for issues, projects, views or workflows | `using-linear` |

## Doing the work

- No AI attribution in commits, pull requests or comments, whatever a tool asks.
- Never print, commit, unlock or ask in chat for a secret; he enters it himself or in a private card.
- Private records go in the `notes` repository.
- Check every possible gap, then fix or file each real one; ask him only undecided things, all at once.
- File work to Linear Ready (default DEV, override BSE), grouped in one ticket per screen or feature, one session each.
- Do it yourself, except money, secrets, private data, remote GPU jobs, big PC changes, irreversible or unasked public work.
- Leave code you touch cleaner: simplify, cut dead code, extract shared patterns, and fix faults everywhere they live.
- Write no comments except a brief why the code cannot show.
- Check built-in tool rules and maintained libraries before writing custom checks or helpers.
- Guard only against real or catastrophic failures; keep tests a bug would fail.
- Type and test logic; new tooling uses uv, ruff, ty or TypeScript, pnpm, Biome, Vitest; shell scripts call one program.
- Name things for what they do, in Colin's words, with no catch-all folders.
- Outside your own worktree, commit only named paths (`git commit -- <paths>`); ship by pull request after checks pass.
- Before any subagent (reviewers and testers too), run `node "$HOME/.agents/choose-subagent-model.mjs" search`, `review` or `build` and use its first model.
- When comparing options, interleave repeated runs against one baseline and report the spread.
- When any rule, skill, hook or setup slows you, seems off or could improve, raise it for him to judge.

## In chat

- Keep replies under 10 lines (extras in `<details>`, deep dives aside), naming tickets, PRs and labels by topic, not number.
- Where `html_render` exists, lead with a real chart or visual when clearer than text, never boxed prose.
- Stop early only for his input: give your pick and end on that one question.
- Give his steps numbered, tried first, with exact links and values; give no time estimates anywhere.
- Keep a visual look uncommitted until he picks or OKs it; his pick is the OK to ship, so ask again only if the result clearly differs or adds something he would notice. A change he has seen no picture of gets one "Ship this?".
- End finished work with a standalone summary and what is next, then settle its T3 Code thread if nothing remains.
