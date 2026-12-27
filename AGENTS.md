# Rules for this repository

Checks: `pnpm install --frozen-lockfile && pnpm check` before every push (install first, so a fresh clone has its tools). It runs the type-check, lint, tests, and `pnpm validate` (the skill rules a program can check); CI runs the same.

Skills here are in the open [Agent Skills](https://agentskills.io/specification) format and are installed with `npx skills add`, so any agent may load them, on any operating system, on a machine that is not the author's.

**Writing or changing a skill, script or tool: read [docs/writing-skills.md](docs/writing-skills.md) first.**

The repository is public: no user-folder paths, emails or private hosts of the author's in any file or commit message (`pnpm validate` catches user-folder paths in tracked text files on any machine, and locally this machine's home folder and git email too).

## Layout

- `.agents/skills/<name>/`: one folder per skill, deleted when a try shows it does not help.
- **Two levels.** A checklist skill may name a focused skill for a step (`updating-docs`), with one line saying what to do when that skill is not installed. A focused skill does one job and never needs another.
- `tools/*.ts` are the repository's own tools (validate, install), run through `pnpm`; the installer uses plain Node and no package, so it runs before `pnpm install`. Every test sits beside the code it tests.
- `home/AGENTS.md`, `home/local.md`, `home/claude.md`, `home/antigravity.md`, `home/plugins.json`, and `home/hooks/` are the author's own user-level instructions, plugins and safety hooks. `pnpm install-home --apply` installs all of them and the skills (`--cloud`: skips `local.md`, for cloud environments). Each of the author's machines installs a merged change by itself within about 10 minutes (`tools/update-home.ts`); run it by hand only on a new machine, or to have the change now.

## Safety

**Scripts report by default.** Nothing is written, deleted or sent unless a flag says so (`--apply`), and the skill tells the agent to ask the user before passing it, unless the user's rules already say to.

## Commits

Commit messages say what changed and why, in a plain sentence. On Windows, start long runs hidden (`pnpm hidden`), so no console window flashes up.
