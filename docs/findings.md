# Findings

One line per settled result about the author's agent rules, newest first, each linked to its write-up. A result listed here is not reported again. Ranges are 90%, from resampling whole sessions; "before and after" compares the weeks either side of a fix, not random halves.

| Settled | Finding | Write-up |
|---|---|---|
| Dec 2026 | "Fix what slowed or misled you if small, else log it in the repository's `problems/`": merges that never open a problems file fell from 96% to 29% (change -70%, -80% to -60%), before and after; works, settled | [Rule trials](keep-going.md) |
| Dec 2026 | "Any lengthy task immediately writes each result and its progress to its temp folder": long sweeps saving nothing until the end, 60% before (7 tasks), 1 task after, too rare to judge; no big effect, kept as the author's own rule | [Rule trials](keep-going.md) |
| Dec 2026 | Hook telling an agent its last closing reply ran over 150 words: cut at the author's request in favour of keeping replies short with visuals or artifacts when they help | [Rule trials](keep-going.md) |
| Dec 2026 | "Remove your worktree once its pull request merges or closes, with `git worktree remove`, never `--force`": worktrees agents added and left fell 78% (53% to 12%), but a session cannot remove the worktree the app opened it in, so it kept failing there; cut at the author's request | [Rule trials](keep-going.md) |
| Nov 2026 | "Give no time estimates": replies estimating how long work takes fell from 3.3% to 1.4% of chances (change -54%, -79% to -23%), before and after; works, settled | [Rule trials](keep-going.md) |
| Nov 2026 | Commits held until the author approves a look: commits before his OK fell from 54% to 9% of chances (change -82%, -91% to -71%); works, settled | [Rule trials](keep-going.md) |
| Nov 2026 | A hook telling an agent its last closing reply ran over 150 words: such replies fell from 69% to 51% (change -25%, -37% to -14%); works, settled | [Rule trials](keep-going.md) |
| Nov 2026 | Off-task fixes sent to a new session: done in the session 45% before, 25% after (8 tasks), too rare to judge; no big effect, kept. Leaving it at top level was cut unjudged, the shorter line on trial: the app links every session an agent starts, and the count had mixed in cards that start nothing | [Rule trials](keep-going.md) |
| Nov 2026 | Using the fewest model calls: answers past 15 calls went from 33% to 27% (change -18%, -42% to +5%); no big effect, cut | [Rule trials](keep-going.md) |
| Nov 2026 | The skill hook on Godot code: edits without the comments skill fell from 73% to 14% (138 tasks before, 14 after; change -81%, -100% to -65%); works | [Rule trials](keep-going.md) |
| Nov 2026 | Closing or restarting windows and processes unasked: hand-overs went from 19% to 33% (3 tasks after); too rare to judge; no big effect, kept, no longer tracked | [Rule trials](keep-going.md) |
| Nov 2026 | Tables only for a real grid of three or more items: numbers shown as tables went from 7% to 9% of chances (change +20%, -46% to +79%); no big effect, kept, no longer tracked | [Rule trials](keep-going.md) |
| Nov 2026 | Loading designing-interfaces before page work: pages built without it went from 99% to 70% (change -29%, -45% to -10%; 7 tasks after, too few); no big effect, kept, no longer tracked | [Rule trials](keep-going.md) |
| Nov 2026 | A verdict from before and after on the third day of real use: on made-up change dates it called a change that does nothing works 20% and worse 7% of the time; it replaced the holdout, which left most rules at not enough tasks | [Why this method](keep-going.md#why-this-method) |
| Nov 2026 | Removing each worktree once its pull request is merged or closed: worktrees left on disk fell 93% (67 to 100); works, settled | [Rule trials](keep-going.md) |
| Nov 2026 | A CI check that fails a rule edit with no trial: 7 of the next 14 pull requests changing rules passed with a stated exception; can't tell | [#126](https://github.com/ColinCee/agents/pull/126) |
| Nov 2026 | The Done line naming what the whole session still has open: the author asked whether a session was done in about 1% of messages before and after (change +12%, -62% to +277%); can't tell | [#125](https://github.com/ColinCee/agents/pull/125) |
| Nov 2026 | "Never end on an offer", even when the closing box asks for one: needless offer stops went from 16.1 to 14.5 per 100 labelled stops (10 to 12 Nov, 180 stops; 13 to 18 Nov, 311), no difference shown; not working after two wordings | [#95](https://github.com/ColinCee/agents/pull/95) |
| Nov 2026 | The plain-words line naming references from other sessions: the author's "what is that?" questions went from 3.7% to 5.3% of the author's messages (change +45%, +7 to +91), before and after; not working after three wordings | [#96](https://github.com/ColinCee/agents/pull/96) |
| Nov 2026 | shipping-prs asking a fresh review "for every pull request, a one-line follow-up included": pull requests merged with no fresh reviewer fell 49% (28 to 79), before and after | [#106](https://github.com/ColinCee/agents/pull/106) |
| Nov 2026 | "About 75 words; over 150 only beside a picture": closing replies over 150 words went from 54% to 57% (change +7%, -12 to +28); not working after two wordings; removed | [#106](https://github.com/ColinCee/agents/pull/106) |
| Nov 2026 | The line against pull request numbers in replies: a replay of 198 past moments cut them 72% (60 to 84), but real agents with the line broke it three times as often as the replay, so a replay cannot settle it; on trial | [#98](https://github.com/ColinCee/agents/pull/98) |
| Nov 2026 | p < 0.02 at each of three looks passed a do-nothing rule 6% of the time on real sessions; the stricter limits now used, 3.6% | [Method](https://github.com/ColinCee/agent-experiments/blob/main/docs/architecture.md#method) |
| Nov 2026 | Before-and-after verdicts passed about 1 in 4 made-up fixes | [Why this method](keep-going.md#why-this-method) |
| Nov 2026 | A week brings 5 to 19 tasks a group, and most measures need 40 or more to find a true halving, so a replay comes first | [Method](https://github.com/ColinCee/agent-experiments/blob/main/docs/architecture.md#method) |
| Nov 2026 | A hook that refuses a commit naming no paths: such commits fell 79% (70 to 85), before and after | [#24](https://github.com/ColinCee/agents/pull/24) |
| Nov 2026 | A hook that refuses a pull request until its skill is loaded: sessions shipping without it fell 76% (66 to 84), before and after | [#15](https://github.com/ColinCee/agents/pull/15) |
| Nov 2026 | "Never a table of numbers in a reply": tables fell 83% (74 to 89), before and after | [#13](https://github.com/ColinCee/agents/pull/13) |
| Nov 2026 | A reminder at each stop: no effect that could be shown, at an extra agent turn each | [Needless stops](keep-going.md#needless-stops) |
| Nov 2026 | A separate judge model caught 16% of needless stops | [Needless stops](keep-going.md#needless-stops) |
| Oct 2026 | The user-level stop rule, when it first loaded: needless stops fell from 31 to 18 per 100, by model labels | [Needless stops](keep-going.md#needless-stops) |
