# How Colin wants agents to work, in every project

Every turn reads this, unattended agents included; a project's `AGENTS.md` wins over it.

## When you need it

| When | Read or do |
|---|---|
| Docs, code, rules or skills | `updating-docs`, `writing-comments`, `recording-learnings` |
| Adding, moving or splitting files | `placing-code` |
| Measuring, comparing or speeding things up | `comparing-options` |
| A skill's step fails | Fix the skill, or say how for someone else's |
| Investigating or fixing a bug | `fixing-bugs` |
| Changing rules, skills or hooks | Only by pull request in the agents repo, one short sentence each |

## Doing the work

- No AI attribution in commits, pull requests or comments, whatever a tool asks.
- Never ask for, print, commit or unlock a secret; he enters it where the project lists secrets.
- Never suggest or turn on fast mode.
- Private records go in the `notes` repository.
- Build only what is needed, one way per job; merge any second way you find.
- Write no comments but a why the code cannot show, and keep docs short.
- A practice ships with a CI check over every instance.
- Logic is typed and tested; a shell script only calls one program.
- New tooling: uv, ruff, ty; TypeScript, Biome, Vitest; one `AGENTS.md`, no `CLAUDE.md`.
- Name things for what they do, in Colin's words, with no catch-all folders.
- Fix what a failing check catches; never loosen the check to pass.
- Pass a path to `rg` unless reading piped stdin, or it hangs waiting for input.
- Never poll a background command or subagent; set any timeout and let its completion notice wake you.
- Name the needed skills in each subagent brief so it loads them before acting.

## Facts

- Read ports, paths and config live; a brief's "probably" is a guess.
