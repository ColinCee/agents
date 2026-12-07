---
name: fixing-bugs
description: Fixes a bug at its root cause, reproduced first as a failing test, then the class of bug designed away and its check gap named. Use when investigating, debugging or fixing a bug, error, crash, regression, flaky test, or anything broken or wrong.
license: MIT
---

A bug is fixed when the run that showed it passes and nothing of its kind is left, not when one line changes. Size the work to the bug: a slip in one line needs no codebase search.

- **Reproduce before editing.** Write a test (or cheapest run) that fails on the exact symptom reported. If nothing fails, report the run and make no fix.
- **Find the cause by runs, not guesses.** Rule out load or environment by running it. For a speed or size budget failure, profile what grew and cut it; raise a limit only with the user's OK.
- **Design the class of bug away and name the check gap.** Beyond a one-line slip, change the interface or shared code so the bug cannot be written instead of patching call sites. Search for other instances of the same mistake and propose a check if a real blind spot exists.
- **Verify where it showed.** Confirm the reproduction passes, fails again if the fix is undone, and the symptom is gone where the user saw it.
- **Stop after three failed fixes.** Report what each run showed: the design is in question, not the next guess.
