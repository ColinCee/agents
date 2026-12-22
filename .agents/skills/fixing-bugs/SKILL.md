---
name: fixing-bugs
description: Fixes a bug's cause everywhere it occurs, not only where it was reported, with a reproduction and a check that stops its return. Use when investigating, debugging or fixing a bug, error, crash, regression, flaky test, or anything broken or wrong.
license: MIT
---

A bug is fixed when its cause is gone everywhere, not when the reported case passes. The report says where it showed, not how far it reaches.

- **Reproduce before editing.** Write a test (or cheapest run) that fails on the exact symptom. If nothing fails, report the run and make no fix.
- **Find the cause by runs, not guesses.** Rule out load or environment. For speed, size or resource use, profile what spends it before choosing a fix; raise a limit only with the user's OK.
- **List every place with that cause before choosing the fix:** search for the faulty pattern and everything else that uses the rule. Fix them all in this change, not in a follow-up. If the report rules one out or the whole fix outgrows the task, stop and propose it. A different cause is its own issue.
- **Stop it returning** with the strongest fit: one owner every caller uses, a type or compile error, a value derived from the live system, or a check over every case that does not share the fix's assumption. A special case or retuned constant where the rule's owner should be read is not a fix.
- **Verify where it showed.** The reproduction passes, fails if the fix is undone, and the symptom is gone where the user saw it. After three failed fixes, stop and report what each run showed: the design is in question.
