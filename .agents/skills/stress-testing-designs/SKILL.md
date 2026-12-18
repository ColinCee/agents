---
name: stress-testing-designs
description: Runs two independent model families through unbiased research and spikes, anonymized adversarial cross-pollination, constraint grounding, and blind tests. Use when asked for a multi-model bake-off or cross-pollination on a hard decision.
license: MIT
disable-model-invocation: true
---

Run only when asked, for high-stakes architecture choices or deadlocks where one model's framing is suspect. Use two distinct model families per round (same-family runs share blind spots).

## Steps

1. **Frame physics, hide legacy.** Send both models the exact same prompt with the goal, budgets, hard invariants, and problem data only. When redesigning, withhold the current implementation so legacy code cannot anchor Round 1; list open angles only as optional examples.
2. **Diverge independently with small spikes.** Run both models in parallel with no shared history and share nothing until both finish, or errors become correlated. Allow small throwaway probes on the problem data or standalone math (e.g. a Fermi check, synthetic micro-benchmark, or quick script) to test each proposal's riskiest assumption before prose hardens.
3. **Cross-pollinate blind and adversarially.** Strip model names (`Proposal A`, `Proposal B`) and send both reports to fresh runs of each family to curb self-preference and brand bias. Require each run to:
   - verify the other's claims and spikes against primary sources,
   - write a pre-mortem assuming each proposal failed in production and naming its sharpest failure mode,
   - list concrete ideas to steal without merging incompatible designs into a bland average.
4. **Ground against the live repo with an independent review.** Map each surviving proposal onto the live codebase and operational constraints, then send the grounded plan to a fresh reviewer to verify every factual claim against actual files before writing code. Tag every blocker as **hard physics** (kills the option) or **changeable legacy** (migration cost only), and drop any option that fails a hard constraint before prototyping.
5. **Hand off a visual summary for approval.** Before building or prototyping, present a visual summary (a rendered diagram, or a compact table if visual rendering is unavailable) showing which steps ran autonomously across models, where the user enters (trigger and approval gate), what survived, what was killed and why, and the concrete spike or implementation queue awaiting approval. Wait for user approval before touching production code.
6. **Prototype survivors in isolated worktrees (when code decides it).** Only if two distinct approaches still contend after grounding and approval, give each family a clean checkout at `origin/main`, both cross-examination notes, and freedom to adapt. Keep prototypes minimal and uncommitted to the main branch.
7. **Judge on blind, pre-registered tests.** Before inspecting prototypes, write 2–3 blind planted tests or mutations targeting the exact disagreements from Steps 3–4 (e.g. a silent rule edit, edge-case fault, or stress input) that neither builder saw. Run both interleaved and repeated (`comparing-options`; if absent, alternate at least five runs on identical inputs and report mean and spread), keeping any qualitative review anonymized (`Prototype A`, `Prototype B`).
8. **Pick one winner, cherry-pick, and clean up.** Name one winner with the blind-test margin, carry over any verified non-conflicting insight from the loser, and delete losing worktrees and branches after user approval.

## Traps

- **Polite synthesis erases the bolder idea:** Asking models to "resolve every contradiction" triggers sycophantic averaging; keep incompatible designs separate until blind tests decide.
- **Hiding physics wastes Round 1:** Withholding *legacy code* stops fixation, but withholding *hard budgets or invariants* produces unbuildable fantasies.
- **Shared blind spots look like consensus:** Two models can agree fluently on a flawed premise; only a live-repo check, empirical spike, or blind planted test proves behavior.
- **Opaque handoffs stall decisions:** Never jump from model cross-examination straight into code or dump raw transcripts; show the user the decision trail, killed ideas, and approval gate in one scannable visual.
- **Dirty base commits poison isolated checkouts:** Verify the base branch matches `origin/main` before creating worktrees, or every child inherits stale draft changes.
