---
name: unslopping-repos
description: Brings a repository to a minimal, fast, agent-ready standard, in parity or rethink mode. Use when asked to unslop or simplify a repository.
license: MIT
disable-model-invocation: true
---

## Mode

Ask which mode applies if the user did not say:

- **Parity (default):** Keep user-facing behavior, CLI, and data intact while deleting dead or duplicate layers, replacing hand-rolled code, and speeding up checks.
- **Rethink:** Behavior, CLI surface, data formats, and architecture can all change to reach the simplest design.

## End state

- **One check command that is CI:** Runs fast from a fresh clone with no secrets and prints only what failed; CI calls that same command with no logic in YAML.
- **One way per job:** Folders named for their job (`placing-code`; if not installed, avoid catch-all folders like `utils` or `helpers`), no duplicate commands or templates, no drifting derived caches, one source of truth per fact.
- **Built-in rules and maintained tools over hand-rolled code:** Replace custom scanners, wrappers, and parsers with linter rules or standard tools (`searching-before-building`; if not installed, check built-in linter rules and existing dependencies first).
- **Invariants and real engines over mocks:** Prefer real libraries/engines in temp directories, stateful or property tests for mutations and parsers, and behavioral checks over hand-written mocks or AST scraping; keep tests offline and hermetic by default.
- **Speed budgets in CI:** Guard startup time, build/page weight, or test duration automatically so regressions fail before merge.
- **Short, verified living docs:** A concise `AGENTS.md` (purpose, check command, routing table, project-wide rules only) and living docs (`updating-docs`; if not installed, drop status/history pages and keep diagrams in standalone `.svg` files) with CI checking links and repo paths.
- **Safe by default:** Previews and backups before irreversible mutations, atomic writes on mutable state, and secrets kept out of code and tests.

## Gotchas

- **Delete layers before polishing nits:** Narrow bug-hunting inside a bloated or duplicate layer polishes a local minimum.
- **Verify risky deletions against live data:** Check that filename, cache, or manifest changes will not orphan existing user files or re-trigger paid API calls.
- **Test new linter rules on a real violation:** Negated ignore globs can cancel each other out silently, and broad rule groups can conflict with intentional project conventions.
- **Ship in small, reviewable PRs:** Split test/check upgrades from structural deletions, and cap post-PR review to one round (`shipping-prs`; if not installed, wait for CI green before merging).
