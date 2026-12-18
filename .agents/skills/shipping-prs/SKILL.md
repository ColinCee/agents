---
name: shipping-prs
description: Takes a pull request from opened to merged, with tests, proportional review, comments resolved, green checks and merge. Use when opening or merging a pull request.
license: MIT
compatibility: Requires git and the GitHub CLI (gh).
---

A pull request is done when merged, not opened. Asked only to review one: report what you find and stop. Otherwise do every step yourself unless the user's instructions say this change waits for their OK (such as a new feature or visual look): then stop before merging and ask.

1. **Commit, then check and review at once.** Start the review first, in the background, then run the project's check command plus a run of what changed. Size the review by the diff: none for a trivial one-line fix; otherwise one fresh reviewer on the commit's diff and the draft description (never hand it your own checklist), each finding as the line, what breaks and how to reproduce it; for a change adding a dependency, secret, network path or second repo, use `references/review.md`. The reviewer reads the diff and the code it touches and runs only what changed, never the full check command your run already covers.
2. **Open it** while they run, with a title naming what users get and a short body covering only what the diff cannot show: the problem, related issues/PRs/repos, testing beyond test files, and before/after screenshots for visible changes (`gh` cannot upload: push them from a temporary worktree to an orphan `pr-images` branch as `<number>/<name>.png` and embed `https://github.com/<owner>/<repo>/blob/pr-images/<number>/<name>.png?raw=true`). Add a `Design:` section when adding or splitting a module (`placing-code`). When a change renames, removes, or alters a command, flag, or behavior, update any doc describing it in the same pull request (`updating-docs`). No AI attribution unless asked. In a public repo, push only once the review has reported.
3. **Sort every comment once** (the reviewer's and automated reviewers' too). Reproduce or trace each claim before acting: fix real bugs, reply in one line to nits or disproved claims, resolve every thread, and push fixes together after rerunning checks. Re-review a fix only when the fix itself is risky.
4. **Merge** only once every review is sorted and `gh pr checks <number> --watch` exits 0 (bounded with a timeout above usual run time, e.g. `timeout 300 gh pr checks <number> --watch`). If a run is stuck `queued` with no jobs past the limit, cancel and rerun it once; if it sticks again, stop and report. Delete the branch after merging and update any checkout running the code.

## Traps

- Wait on background checks, reviewers and benchmarks with a command that blocks until done (`--watch`) or their completion notice, never a fixed `sleep N` loop: a guessed sleep overshoots or wakes early.
- GitHub never resolves a thread a later commit fixes; list open threads with `gh api graphql` and resolve each with `resolveReviewThread`.
- Run `gh pr merge` as a command of its own (not chained with waits). If it refuses a `.github/workflows/` change for missing `workflow` scope, merge in the GitHub UI or ask the user to click merge.
- `gh pr merge --delete-branch` from another checkout removes the worktree holding that branch: omit `--delete-branch` and delete the branch after.
