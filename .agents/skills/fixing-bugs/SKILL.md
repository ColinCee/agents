---
name: fixing-bugs
description: Fixes a bug by eliminating its whole class at the root, not patching the symptom, with reproduction and an independent class check. Use when investigating, debugging or fixing a bug, error, crash, regression, flaky test, or anything broken or wrong.
license: MIT
---

A bug is fixed when its whole class cannot recur, not when the reported case passes. Prefer a large refactor that removes a broken boundary over a small patch that preserves it; keep a fix local only for a true typo.

- **Reproduce before editing.** Write a test (or cheapest run) that fails on the exact symptom. If nothing fails, report the run and make no fix.
- **Find the cause by runs, not guesses.** Rule out load or environment by running it. For a speed or size budget failure, profile what grew and cut it; raise a limit only with the user's OK.
- **Eliminate the bug class, never patch around it.** Never ship a special-case `if` for one item or enum, retuned magic constants in a duplicate policy, or a point test alone. Before coding, trace every sibling and every other path consuming the rule; then block recurrence with the strongest fit: delete the duplicate so one owner serves all callers, make the mistake a type or compile error, derive or measure values from the live system with a drift check, or add an independent class-wide invariant or lint that does not share the fix's assumption. If the real fix outgrows the task, stop and propose the architecture rather than shipping a bandaid.
- **Verify where it showed.** Confirm the reproduction passes, fails if the fix is undone, and the symptom is gone where the user saw it.
- **Stop after three failed fixes.** Report what each run showed: the design is in question, not the next guess.
