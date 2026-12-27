# agents

Skills, instructions, hooks and plugins for coding agents.

## Skills

Edit skills in `.agents/skills/` in this repository. Install them for every agent you use with the [skills CLI](https://github.com/vercel-labs/skills):

| Skill | Loads | What it does |
|---|---|---|
| [placing-code](.agents/skills/placing-code/SKILL.md) | by itself | Where code goes: folders by job, files and tests beside what uses them, no catch-all folders, splits with the fewest names crossing modules, safe moves. |
| [designing-interfaces](.agents/skills/designing-interfaces/SKILL.md) | by itself | Pages, dashboards and charts that answer their reader at a glance: who and what first, colour only for results and groups, labelled axes, hover previews and a click keeps. |
| [whiteboarding](.agents/skills/whiteboarding/SKILL.md) | by itself | Sketches architecture together in Excalidraw with editable icons from the user's libraries. |
| [updating-docs](.agents/skills/updating-docs/SKILL.md) | by itself | Keeps docs and posts accurate, short and easy to scan. |
| [recording-learnings](.agents/skills/recording-learnings/SKILL.md) | by itself | Puts each lesson, rule or decision in its one home in git, and keeps `AGENTS.md` short. |
| [shipping-prs](.agents/skills/shipping-prs/SKILL.md) | by itself | Takes a finished change to a merged pull request: checks and proportional review at once, every comment resolved, the merge, then nothing left over. |
| [fixing-bugs](.agents/skills/fixing-bugs/SKILL.md) | by itself | Fixes a bug's cause everywhere it occurs: reproduces it first, closes every place that shares it, and stops its return. |
| [using-linear](.agents/skills/using-linear/SKILL.md) | by itself | Lists open work with `queue`, reads issues together with `read`, edits and files them by name with `update` and `create`, archives finished ones with `archive` and previews GraphQL edits to issues, views and workflows. |
| [using-discord](.agents/skills/using-discord/SKILL.md) | by itself | Reads, searches and posts Discord messages with single web requests, so nothing stays running. |
| [reviewing-sessions](.agents/skills/reviewing-sessions/SKILL.md) | on demand, on a schedule, or `/reviewing-sessions` | Reads past Claude Code sessions to spot recurring corrections, broken rules and costly commands, then fixes each in its one home. |
| [unslopping-repos](.agents/skills/unslopping-repos/SKILL.md) | on demand, or `/unslopping-repos` | Cleans up AI-generated clutter and dead code across a repository. |
| [stress-testing-designs](.agents/skills/stress-testing-designs/SKILL.md) | on demand, or `/stress-testing-designs` | Three model families independently propose solutions by default. Fresh reviewers challenge the anonymous proposals and check the experiments behind the decision. |

```bash
npx skills add ColinCee/agents --global
```

The author's machines use `pnpm install-home --apply` instead, which downloads no package: it copies these and three homelab skills (`reaching-homelab-devices`, `controlling-home-assistant`, `homelab-oncall`) into `~/.agents/skills/` for Codex and Antigravity, links them from `~/.claude/skills/` for Claude Code, and removes any it installed that has left its repository. Without `--apply` it lists what would change.

## Instructions, hooks and plugins

[home/AGENTS.md](home/AGENTS.md), [home/local.md](home/local.md), [home/claude.md](home/claude.md), [home/antigravity.md](home/antigravity.md), and [home/plugins.json](home/plugins.json): shared rules, local-machine rules, per-agent adapters, and the Claude Code plugins to install or remove (none installed now: a skill works in every agent, a plugin only in Claude Code). Install: `pnpm install-home --apply`.

That also installs [home/hooks/require-skill.mjs](home/hooks/require-skill.mjs) for Claude Code, Codex and Antigravity (safety and git invariants only: explicit commit paths outside a linked worktree, no AI attribution, green checks before merge or push to `main`, no edits to installed copies, no skills searched for on or installed from the public marketplace, and in Claude Code no long foreground sleeps or `cat > file` with no input). Codex skips a hook nobody has trusted, so the install has Codex trust this one and fails if Codex still would not run it. The install turns Claude Code's auto memory and AI attribution off in `~/.claude/settings.json`. Where D: is a Dev Drive, it also gives Claude Code (`env` in its settings) and the commands Codex starts (`shell_environment_policy`) the temp folder `D:\tmp\agents`, where Windows virus scanning costs less, and `PYTHONUTF8`; Antigravity has no setting for this. On Windows with T3 Code installed, it also registers [tools/t3-codex-cleanup.ts](tools/t3-codex-cleanup.ts) as a temporary scheduled task until [T3 handles Codex session archiving natively](https://github.com/pingdotgg/t3code/discussions/62290).

Every 10 minutes [tools/update-home.ts](tools/update-home.ts) checks `main` here and in the homelab repository. It installs changes from `~/.agents/updates/agents` and retries failures. Windows runs “Update agent rules and skills” and macOS runs `agents.update-home`.

A separate job (“Watch agent updates” or `agents.watch-updates`) shows a desktop warning if no check succeeds between its half-hourly runs. After a long sleep it gives the updater another interval. Run `pnpm install-home` to see the last failure in `~/.agents/updates/state.json` and check both jobs. If Node could not start, the file may still show an earlier success. Restore Node and run `pnpm install-home --apply` to repair the jobs.

It also puts [tools/choose-subagent-model.ts](tools/choose-subagent-model.ts) in `~/.agents/` as plain JavaScript, so a machine whose default Node is older can run it. Agents run it before starting a subagent: it lists the models good enough for a search, a review or a build, with the subscription that has the most allowance left first, read from the files T3 Code keeps in `~/.t3/caches/`. Which models are good enough is set in that file.

A cloud environment (claude.ai) starts each session from a fresh container, so its setup script runs the same installs, with `--cloud` (skipping `local.md`):

```bash
rm -rf /opt/agents && git clone --depth 1 https://github.com/ColinCee/agents /opt/agents && node /opt/agents/tools/install-home.ts --apply --cloud
```

## Why so few skills

- Every installed skill costs context.
- A skill can make an agent worse: about one task in five, in published tests.
- Nobody knows how several skills mix.

So a skill stays only while it clearly helps. Rules for this repository: [AGENTS.md](AGENTS.md).
