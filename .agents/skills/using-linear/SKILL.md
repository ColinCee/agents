---
name: using-linear
description: Reads and edits Linear through GraphQL. Use when setting up Linear access, picking up work, filing or updating issues, linking PRs, or changing projects, views, boards or workflow states.
license: MIT
compatibility: Requires Node 22 or later, network access, and LINEAR_API_KEY in the environment.
---

Run `node scripts/linear-graphql.mjs` from this skill or use its absolute path. With SOPS, wrap the command once, on the file the user's rules name.

```sh
sops exec-env path/to/secrets.sops.yaml "node scripts/linear-graphql.mjs read TEAM-123"
```

- `queue PROJECT` lists open issues by milestone and priority with labels, assignees and open blockers. Use the project UUID or a unique name. Verify the returned ID since teams can share projects.
- `read TEAM-123 TEAM-124` gets up to five issues with descriptions and comments in one call. Add `--states` for workflow IDs. Use `--json` for issue URLs or machine input.
- `update TEAM-123 --state working --label opus-5.6 --comment-file note.md` changes an issue and comments on it in one call. `--body-file` there replaces the whole description. It looks every name up, and a label replaces the one its group had. `--help` lists the other flags.
- `create TEAM --project big-game --milestone first-win --priority 2 --state ready --body-file issue.md` files one, titled by the file's first line.
- Write names with `-` for spaces: `sops exec-env` loses the quotes inside its command on Windows. It cannot pass an `&` either: write `polish-feel` for a "Polish & feel" label or milestone, and use the UUID for a project in `queue`. `-` as a file reads stdin, so a heredoc after the command needs no temporary file.
- `archive TEAM` lists that team's finished issues, and `--apply` archives them, except one with open sub-issues, which Linear would archive too. On the free plan every unarchived issue counts toward the limit, finished or not, and at the limit none can be created. `read` still finds an archived issue. Lists need `includeArchived: true`, and reopening one needs `issueUnarchive`.
- Only for what these cannot do, or incomplete pages, use `--file operation.graphql` with UTF-8 and follow cursors with `after`. Inline quotes can break on Windows. Inspect unknown inputs with `__type`.

## Pickup and edits

Follow repository routing, priority and label rules. Recheck state, assignee, comments, blockers, active workers and PRs before claiming, and read the issues linked as related before choosing an approach. Record worktree and branch.

Preview mutations first. Ask before `--apply` unless the user or their rules already authorized that write. Preview cannot validate server fields or permissions. `update` and `create` print the changed issue. After any other write or a timeout, read it back before retrying.

- Keep one unstarted issue per screen or feature, and add small work to it as a checklist line with its evidence. File a new one only when none fits, or when the work is big or risky. If work on that issue has started, use or file the next unstarted one, so a running session's scope stays still. Raise its priority to its most urgent line's. Work waiting on the user or on hold goes in a separate issue, so it never blocks ready lines.
- Write one line per cause, not per symptom, listing every place it shows. Before filing, read the open issues (`queue`) and recently done ones (`--file` with `includeArchived: true`) that touch the same function, path or rule. Ask what one change would have prevented this fault and those, not whether they are the same bug: faults mended one by one in different lines can share a cause, such as a step kept in several copies. If the code or those issues show there is one, make that change the line or issue, naming every fault it explains: widen an open issue that covers it, or file a new one and close as duplicates the open ones it fully covers that nobody has started. Tell whoever is working on the others. Name a done issue in the description, never reopen or relate it (Linear refuses relations to an archived issue). If no such change shows, list the fault alone. Never rule out places that share the cause.
- `create` a new issue with a project, state, priority, and a milestone where the project has them, since pickup puts issues without a priority or milestone last.
- File bugs and requested work straight away, saying whether a bug was reproduced. Try an improvement idea first, in the same session, and file it only if the gain is real, with what the trial showed and the result to reach, as numbers where possible. If the trial needs its own session, file one question with the result that would drop it. It ends in a pull request, a ready issue or a dropped idea, never findings alone.
- Link two open issues as related (`issueRelationCreate`, type `related`) only when the outcome of one could change the work on the other, never for a shared screen or theme. Use `blocks` when one cannot start before the other is done (check direction).

## Setup and administration

Use a scoped user-provisioned key in a trusted environment without a `LINEAR_API_URL` override. Check `viewer.organization` before writing. Never expose credentials. In cloud sessions stop unless the runner securely injects the key.

- Check ownership, sharing and filters before changing `customViews`. Use `customViewCreate`, `customViewUpdate`, `customViewDelete`, and `viewPreferencesCreate` or `viewPreferencesUpdate` for board layout, grouping and order.
- Use `workflowStateCreate` or `workflowStateUpdate` for team statuses. Configure PR auto-status in team workflow settings.
- Before moving issues, add the destination team and map states and labels. Preserve UUIDs, record old and new keys, and test webhook, view and schedule routing without launching workers. Leave unmapped issues for review.
