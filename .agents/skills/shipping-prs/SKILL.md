---
name: shipping-prs
description: Takes a finished change to a merged pull request, with checks and proportional review run at once, comments resolved, green checks and merge. Use when a change is finished, or when opening or merging a pull request.
license: MIT
compatibility: Requires git and the GitHub CLI (gh).
---

A pull request is done when merged, not opened. Asked only to review one: report what you find and stop. Otherwise do every step yourself unless the user's instructions say this change waits for their OK (such as a new feature or visual look): then stop before merging and ask.

1. **Before committing**, if behavior, commands, flags, counts, guardrails or claims about them change, search docs, ADRs, `AGENTS.md` and `.agents/skills/` for affected claims and correct them (`updating-docs`). Commit, then check and review together. Start the review in the background, then run the project's check command plus a run of what changed, folding any fix into that commit before the first push. Review in proportion: none for a trivial one-line fix; otherwise one fresh reviewer given `<base>...<sha>`, the issue or request verbatim, and the draft of step 2's body as a file path to open after reading the base code (never your own checklist), reading through git and running anything in its own `git worktree add <temp> <sha>`, never your checkout; each finding as line, breakage and repro. Use `references/review.md` for every review. Re-review a later fix only when it is risky.
2. **Open it** once checks pass, without waiting for the review (in a public repo, push only once its findings are sorted), with a title naming what users get and a short body covering only what the diff cannot show: the problem (for bug fixes: the cause, every place checked for it and what stops its return), related issues/PRs/repos, testing beyond test files, and before/after screenshots for visible changes (`gh` cannot upload: push them from a temporary worktree to an orphan `pr-images` branch as `<number>/<name>.png` and embed `https://github.com/<owner>/<repo>/blob/pr-images/<number>/<name>.png?raw=true`). Add a `Design:` section when adding or splitting a module (`placing-code`). No AI attribution unless the user asks.
3. **Sort every comment once** (including automated reviewers). Reproduce or trace each claim before acting: fix real bugs (a blocking finding must be fixed or left only with the user's OK; a follow-up issue does not clear it), reply in one line to nits or disproved claims, resolve every thread, and push fixes together after rerunning checks.
4. **Merge** only once every review is sorted and `gh pr checks <number>` exits 0 on the latest commit, whichever tool merges. Wait with the app's own pull request watch if it has one, else `timeout 300 gh pr checks <number> --watch` (a timeout above the usual run time). If a run is stuck `queued` with no jobs past the limit, cancel and rerun it once; if it sticks again, stop and report. If step 1 calls for a docs check, fetch the base just before merging and compare relevant upstream edits (`git diff HEAD...origin/main` for main) with the proposed code and docs. Fix contradictions and repeat from step 1. Delete the branch after merging and update any checkout running the code.

## Traps

- Wait on background work with its completion notice or a blocking command (`--watch`), never a fixed `sleep N` loop, which oversleeps or wakes early.
- GitHub never resolves a thread a later commit fixes; list open threads with `gh api graphql` and resolve each with `resolveReviewThread`.
- Run `gh pr merge` as a command of its own (not chained with waits). If it refuses a `.github/workflows/` change for missing `workflow` scope, merge in the GitHub UI or ask the user to click merge.
- `gh pr merge --delete-branch` from another checkout removes the worktree holding that branch: omit `--delete-branch` and delete the branch after.
