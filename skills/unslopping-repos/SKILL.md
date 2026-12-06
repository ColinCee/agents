---
name: unslopping-repos
description: Simplifies a repository end to end with an unconstrained architecture and tool-replacement pass before convergence bug-and-slop passes. Use when unslopping, simplifying, auditing, or cleaning up a codebase, its tests, dependencies, CLI, or docs.
license: MIT
---

Narrow bug-hunting polishes a local minimum. Run two passes in order: first challenge what should exist at all, then converge on zero new findings.

## 1. Measure the baseline

Before proposing edits, measure:
- Line counts per package, top 10 largest files, and test file counts.
- Test suite runtime with per-test durations (`pytest --durations=15` or the runner's equivalent) so hidden network/sleep leaks show up immediately.
- CLI or app startup time if the project has a command-line entry point.

## 2. Step-back pass (unconstrained)

Run a fresh reviewer with explicit permission to question the design, not just find nits:
- **Delete whole layers** that duplicate state or wrap one caller (two-stage caches, thin DI bags, duplicate templates, dead migration code).
- **Replace hand-rolled code with built-in rules or maintained tools** (`searching-before-building`; if not installed, check built-in linter rules and existing workspace dependencies before adding anything new).
- **Unify the developer interface** to one check command and one CLI entry point where practical.
- **Consolidate docs** (`updating-docs`; if not installed, keep only living docs and delete status/history/duplicated pages).

## 3. Stress-test the plan with skeptical reviewers

Before editing, run independent skeptical reviewers against the live codebase to check what each proposed deletion or replacement would actually break:
- Existing data or media on disk (e.g., filename changes or manifest checks that would re-trigger paid API calls).
- Linter rule traps (rules that conflict with intentional project conventions or silently cancel out under negated ignore globs).
- Over-engineering (abstractions or optional extras with only one caller).

Drop or adjust any proposal a skeptical reviewer disproves with evidence.

## 4. Upgrade testing for less code and higher confidence

Prefer this hierarchy from top to bottom:
1. **Built-in linter rules** over custom AST-scraping tests (e.g., banned-API rules for package boundaries).
2. **Real engines in a temp directory** over hand-written query/storage fakes when the real library is already installed.
3. **Stateful and property-based tests** (e.g., Hypothesis `RuleBasedStateMachine` for preview-vs-apply and undo round-trips; property fuzzing for parsers, filenames, and serializers) over dozens of hand-picked example tests.
4. **Behavioral tests** over static source regexes (e.g., assert a temp directory is unchanged to prove a command is read-only).
5. **Hermetic offline guard**: add an `autouse` test fixture that fails immediately on accidental live network/loopback calls so tests never silently hang on timeouts or read local user state.

## 5. Lock in performance and doc guardrails

- **Startup / lazy-import gate:** test CLI imports in a fresh subprocess checking `sys.modules` against heavy dependencies (catches both direct and transitive imports, unlike 1-hop AST checks).
- **Docs on GitHub:** keep diagrams in standalone `.svg` files referenced via Markdown image links (GitHub's sanitizer strips inline `<svg>` and renders `<style>` as raw text), and verify local Markdown links and backticked repo paths in CI.

## 6. Convergence pass and ship

Ship large cleanups as separate, reviewable pull requests (e.g., testing + bug fixes first, then architecture simplification). After each PR's checks pass, run fresh reviewers until a round returns no new findings, then merge (`shipping-prs`; if not installed, wait for CI green before merging).

## Gotchas

- **Negated linter ignore globs can cancel out:** listing two negated globs (`!a.py` and `!b.py`) for the same rule disables the rule everywhere because each file matches the other negation. Test the rule against a deliberate violation before trusting it.
- **Property tests share pytest `tmp_path` across examples:** create a fresh `TemporaryDirectory` inside each stateful machine's `__init__` and clean it up in `teardown()`, and pin `derandomize=True, database=None` for fast, deterministic CI.
- **Changing "missing entry" semantics in caches/manifests:** treating unrecorded legacy files as stale can trigger mass regeneration against paid APIs; grandfather existing valid files unless `--force` is passed.
