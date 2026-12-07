# agents

Skills, instructions, hooks and plugins for coding agents.

## Skills

| Skill | Loads | What it does |
|---|---|---|
| [placing-code](skills/placing-code/SKILL.md) | by itself | Where code goes: folders by job, files and tests beside what uses them, no catch-all folders, splits with the fewest names crossing modules, safe moves. [Beat no skill by more than chance at laying out two repositories](bench/placing-code/README.md). |
| [designing-interfaces](skills/designing-interfaces/SKILL.md) | by itself | Pages, dashboards and charts that answer their reader at a glance: who and what first, colour only for results, labelled axes, hover previews and a click keeps. [Its rules followed where no skill followed them, on a dashboard task](bench/designing-interfaces/README.md). |
| [updating-docs](skills/updating-docs/SKILL.md) | by itself | Keeps docs and posts true, short and easy to scan: only what must be kept, stale lines fixed in place, one home per fact. [Bench](bench/updating-docs/README.md). |
| [recording-learnings](skills/recording-learnings/SKILL.md) | by itself | Puts each lesson, rule or decision in its one home in git, and keeps `AGENTS.md` short. Not yet tried on its own. |
| [shipping-prs](skills/shipping-prs/SKILL.md) | by itself | Takes a pull request from opened to merged: tests, proportional review, every comment resolved, then the merge. [Bench](bench/shipping-prs/README.md). |
| [comparing-options](skills/comparing-options/SKILL.md) | by itself | Decides from evidence: one question, the ground truth, a fair repeated comparison; and the loop for making something faster. [Bench](bench/comparing-options/README.md). |
| [fixing-bugs](skills/fixing-bugs/SKILL.md) | by itself | Fixes a bug at its cause: reproduces it first, designs the class of bug away, and verifies where it showed. Not yet tried on its own. |
| [reviewing-sessions](skills/reviewing-sessions/SKILL.md) | on demand, or `/reviewing-sessions` | Reads past Claude Code sessions to spot recurring corrections and broken rules, then puts each lesson in its one home. [Bench](bench/reviewing-sessions/README.md). |
| [unslopping-repos](skills/unslopping-repos/SKILL.md) | by itself | Cleans up AI-generated clutter and dead code across a repository. Not yet tried on its own. |

```bash
npx skills add ColinCee/agents --global --skill '*' --agent claude-code
```

Results with and without each skill: [bench/](bench/).

## Instructions, hooks and plugins

[home/AGENTS.md](home/AGENTS.md), [home/local.md](home/local.md), [home/claude.md](home/claude.md), [home/antigravity.md](home/antigravity.md), and [home/plugins.json](home/plugins.json): shared rules, local-machine rules, per-agent adapters, and third-party Claude Code plugins. Install: `npm run install-home -- --apply`.

That also installs the homelab skills (`reaching-homelab-devices`, `controlling-home-assistant`, `homelab-oncall`; skipped in CI), [home/hooks/require-skill.mjs](home/hooks/require-skill.mjs) (safety and git invariants only: explicit commit paths, no AI attribution, green checks before merge or push to `main`, and no edits to installed copies), and [home/hooks/compact-nudge.mjs](home/hooks/compact-nudge.mjs) (Antigravity context banner). It turns Claude Code's auto memory and AI attribution off in `~/.claude/settings.json`.

A cloud environment (claude.ai) starts each session from a fresh container, so its setup script runs the same install with `--cloud` (skipping `local.md`):

```bash
rm -rf /opt/agents && git clone --depth 1 https://github.com/ColinCee/agents /opt/agents && node /opt/agents/tools/install-home.ts --apply --cloud
```

## Why so few skills

- Every installed skill costs context.
- A skill can make an agent worse: about one task in five, in published tests.
- Nobody knows how several skills mix.

So a skill stays only while it clearly helps. Sources: [docs/research.md](docs/research.md). Settled rule lessons: [docs/findings.md](docs/findings.md). Rules for this repository: [AGENTS.md](AGENTS.md).
