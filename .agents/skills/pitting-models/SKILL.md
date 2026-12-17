---
name: pitting-models
description: Pits two independent model families against each other via blind framing, code-verified cross-examination, isolated prototypes, and blind tests. Use when asked for a multi-model bake-off or cross-pollination on a hard or stuck decision.
license: MIT
disable-model-invocation: true
---

Run this only when the user asks, for high-stakes architecture choices or multi-session deadlocks where a single model's framing is suspect. Keep each round to two distinct model families (same-family runs share correlated blind spots).

## Steps

1. **Frame the goal, never a solution.** Send both models the exact same prompt with the real goal, essential context, and hard constraints only. Give open angles as optional suggestions so neither model anchors on your preferred design. For greenfield questions, forbid reading the workspace in Round 1 so existing code cannot bias them.
2. **Collect independent answers first.** Run both models in parallel with no shared history. Do not show Model A's output to Model B until both finish, or independent error cancellation breaks.
3. **Cross-examine against primary sources.** Pass both full reports to fresh runs of each model family. Require each to verify the other's top claims directly against live code or data, list what it missed, and resolve every contradiction. Reject prose voting: an unverified claim stays unproved.
4. **Build minimal prototypes in isolated worktrees (when code decides it).** Give both models both reports, a clean base commit, and full freedom to adapt or pivot as they read the real codebase. Keep prototypes minimal, uncommitted to the main branch, and clear of release-path overhead.
5. **Judge with blind ground-truth tests.** Before inspecting prototype scores, write 2–3 blind planted tests or mutations directly from the live system (e.g. a silent rule edit, a broken condition, an edge-case bug) that neither builder saw. Run both prototypes on the same inputs, interleaved, repeated (`comparing-options`; if not installed, alternate runs at least five times on identical inputs and report mean and spread).
6. **Synthesize, cherry-pick, and clean up.** Name one winner with the blind-test margin, carry over any single verified insight the loser uniquely caught, and delete losing worktrees and branches once the user approves.

## Traps

- **Shared blind spots look like consensus:** Two models can agree smoothly in prose on a flawed idea; only a blind planted test proves zero-drift behavior.
- **Dirty parent commits poison isolated checkouts:** Verify the base branch matches `origin/main` before spawning isolated worktrees, or every child inherits stale draft changes.
- **Over-prescribing Round 1 kills diversity:** If both prototypes look identical, the prompt prescribed the architecture instead of the problem.
