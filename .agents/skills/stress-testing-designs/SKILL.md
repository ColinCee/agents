---
name: stress-testing-designs
description: Tests a hard design decision through independent research, blind cross-review and checks on the evidence. Use when asked to stress-test a design, compare model proposals or cross-pollinate ideas.
license: MIT
disable-model-invocation: true
---

Run only when asked. Use three distinct model families by default. Give each the same chance to propose a solution and rotate review assignments. Disclose any gaps in coverage.

## Research

1. **Frame the decision.** Give everyone the same goal, budgets, hard constraints, representative inputs and observable signs of success and failure. Invite each to challenge the question. When redesigning, hide the existing implementation and preferred answers. Explicitly allow independent web research into prior art and primary sources. Keep private details out of searches.
2. **Explore in parallel.** Start fresh contexts and keep proposals separate until all finish. Ask each for a summary of its recommendation, strongest alternative, riskiest assumption and what would disprove it. Keep the full analysis, sources and uncertainties available separately. Where a small disposable experiment helps, include runnable code, inputs and results. Defer expensive work until it could change the decision.
3. **Cross-examine blind.** Remove author clues from reports and artifacts. Give two fresh reviewers from different families the summaries in different orders, with links to the evidence. Read summaries first, then inspect the relevant details. Ask both to find shared blind spots and each proposal's sharpest failure mode. Have them check decisive claims, identify ideas worth transferring and propose the cheapest test of each material disagreement. Add a reviewer only if an unresolved question could change the choice.
4. **Test against reality.** Compare survivors with the current baseline in the live system. Drop options that violate hard constraints. Treat constraints you can change as migration costs. Test disputed claims and compatible improvements, keeping incompatible alternatives distinct. Continue authorized disposable research while it can change the recommendation.
5. **Audit the evidence.** Have a fresh reviewer check the deciding claims against actual files, experiment code, inputs and outputs. Look for biased samples, unequal baselines, misleading metrics and assumptions shared by the system and its evaluator. Reproduce decisive results and challenge them with an independent check or counterexample. Correct invalid experiments and rerun affected comparisons.

## Decision

6. **Show the decision.** Use a diagram or compact table to show what ran, what survived, what failed and why, uncertainty and the recommendation. Keep the baseline or report insufficient evidence when warranted. Explain what could change the answer. If a build would help, show what to build and wait for approval before prototyping or changing production code.
7. **Build only to settle a disagreement.** If distinct options still contend after approval, register two or three hidden tests for their exact differences before seeing implementations. Give builders the review findings and separate clean worktrees at the same verified base commit (default `origin/main`). Keep tests hidden from builders and qualitative judging anonymous. Use only the measurement and reporting steps of `comparing-options`. If absent, interleave at least five runs per option on identical inputs against one baseline and report the mean and spread.
8. **Conclude from evidence.** If prototypes were tested, audit the new results and report the margin and uncertainty. Carry over verified compatible improvements. Preserve prototypes through the audit. Get approval before deleting trial code, worktrees or branches.

For every decision, including those without a build, record which proposals and reviews contributed surviving ideas, caught errors or changed the outcome. Reveal model families only after blind judging ends. Read elapsed time to recommendation and uncached input, cached input and output tokens from existing logs across all participants. Count overlapping time once and flag missing data. Never rerun work just to measure the workflow.
