# Rules for this repository

Checks: `npm ci && npm run check` before every commit (`npm ci` first, so a fresh clone has its tools). It runs the type-check, lint, tests, and `npm run validate` (the skill rules a program can check); CI runs the same.

Skills here are in the open [Agent Skills](https://agentskills.io/specification) format and are installed with `npx skills add`, so any agent may load them, on any operating system, on a machine that is not the author's.

**Writing or changing a skill, script or tool: read [docs/writing-skills.md](docs/writing-skills.md) first.**

The repository is public: no paths, names or accounts of the author's in any file or commit message (`npm run validate` catches user-folder paths in tracked text files on any machine, and locally this machine's home folder and git email too).

## Layout

- `skills/<name>/`: one folder per skill, deleted when a try shows it does not help.
- **Two levels.** A checklist skill may name a focused skill for a step (`updating-docs`), with one line saying what to do when that skill is not installed. A focused skill does one job and never needs another.
- `tools/*.ts` are the repository's own tools (validate, install), run with `tsx` through `npm run`; `tests/` their tests; `bench/<skill>/README.md` the results of trying a skill.
- `home/AGENTS.md`, `home/local.md`, `home/claude.md`, `home/antigravity.md`, `home/plugins.json`, and `home/hooks/` are the author's own user-level instructions, plugins and safety hooks. `npm run install-home -- --apply` installs all of them (`--cloud`: skips `local.md`, for cloud environments).

## Safety

**Scripts report by default.** Nothing is written, deleted or sent unless a flag says so (`--apply`), and the skill tells the agent to ask the user before passing it.

## Trying a skill

Run the same real task with and without the skill, on the same model, at least five times each. Keep the skill only when it beats no skill by more than chance (p < 0.05), or as a command the author tries by hand; within the noise, the cheaper one wins. Note the result in one line in `bench/<name>/README.md`.

## Commits

Commit messages say what changed and why, in a plain sentence. On Windows, start long runs hidden (`npm run hidden`), so no console window flashes up.

## Where these rules come from

[docs/research.md](docs/research.md): the findings, with their sources. When a rule here or in `docs/writing-skills.md` changes because of new work, change the finding there too.
