---
name: placing-code
description: Decides where code goes, with folders by job, files and tests beside what uses them, no catch-all folders, splits with the fewest names crossing modules, safe moves. Use when adding or splitting a module, or restructuring a repo.
license: MIT
---

Agents add to the file in front of them, so a repository's layout drifts. Place each file by its job and by what uses it.

## Where a file goes

- **One folder per job a reader would look for** (`billing/`, `deploy/`, `docs/`), about seven at the top and three levels at most. At the root only what tools need there.
- **Never a catch-all** (`scripts/`, `utils/`, `lib/`, `common/`, `helpers/`, `misc/`, `shared/`) or a folder per layer or file type (`services/`, `models/`, `configs/`): they grow by whatever is easiest to add.
- **A file only one other uses sits beside that user.** What several jobs use lives once, where all of them import it, never a copy per job.
- **A test sits beside the code it tests** (`billing/invoice.py`, `billing/invoice_test.py`), not in a separate `tests/` tree. Shared fixtures sit with the tests that use them.
- **A unit, config or Dockerfile sits beside the program it runs or configures.**
- **A subfolder earns its place** when its files use each other more than the rest.

A project's own layout rules win. Splitting a file or adding a module: `references/splitting.md`. Moving files: `references/moving.md`.

## Restructuring a whole repository

1. Map every tracked file: its job, and what uses it, including paths named in workflows, service units, compose files and installers. Commands, entry points and paths copied to a host are contracts.
2. Plan one home for each duplicate, and plan deleting files nothing uses.
3. Count the uses that cross a top-level folder before and after. The new layout crosses fewer, and no two folders import each other.
4. Write a table of folders and their jobs, then every move as old path → new path. Split big files in a later change.
5. Ship a test that fails on a top-level folder missing from the table, a catch-all name or a test away from its code. Without one, the next agent undoes the layout.
