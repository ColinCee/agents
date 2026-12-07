---
name: comparing-options
description: Decides between options from evidence, with one question, one baseline, a fair repeated comparison and how sure it is. Use when asked which option is better, whether a change helps, or to benchmark, measure, compare or speed something up.
license: MIT
---

A decision is only as good as the comparison behind it. Answer each step in the report.

## Steps

1. **State the question in one line** and the single thing that differs between the options.
2. **Check existing evidence and must-haves first.** Primary sources (project data, specs, measurements) beat summaries; drop any option that fails a must-have in minutes before running a long test.
3. **Name the ground truth and who made it.** Labels drafted by one of the options or by a model are not ground truth. Without ground truth, say what must be labelled by hand.
4. **Compare fairly against one baseline.** Run every option on the same inputs, commit and tools, interleaved in one run, with the number of cases and runs fixed before looking at results. Verify each option actually worked in the logs before timing it.
5. **Repeat.** Model outputs vary between runs; run each option at least five times and report the spread.
6. **Score on everything, never a filtered subset.** Do not filter cases by something an option produced (confidence, output, completion): post-treatment filtering biases results arbitrarily.
7. **Decide, state how sure, and clean up.** Name the winner, margin vs spread, and what could change the answer. Delete losing options' code, flags and branches once decided; keep only a short note of the evidence.
8. **Optimising?** Follow `references/optimizing.md` for the stopping point and report.

## The report

One line first: the decision and margin. Then:

| Option | Score (mean of N runs) | Spread | On what |
|---|---|---|---|

Then why any existing comparison disagrees, and how sure the answer is.
