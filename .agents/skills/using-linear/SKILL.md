---
name: using-linear
description: Reads and edits Linear through GraphQL. Use when setting up Linear access, picking up work, filing or updating issues, linking PRs, or changing projects, views, boards or workflow states.
license: MIT
compatibility: Requires Node 22 or later, network access, and LINEAR_API_KEY in the environment.
---

Use `scripts/linear-graphql.mjs` in every client. Run from this skill's folder or use the script's absolute path.

## Access

Have the user provision a scoped personal API key in their secret manager. Never print, paste, log or commit it. With SOPS, run the following with the project's encrypted file. Use a trusted environment with no `LINEAR_API_URL` override, which would redirect the key. Check the returned workspace before writing.

```sh
sops exec-env path/to/secrets.sops.yaml "node scripts/linear-graphql.mjs --query {viewer{organization{id}}}"
```

In a cloud session use the same script only if the runner already injects the key securely. Otherwise stop and report missing access. Never copy a local key or decryption identity into a session.

For quoted or multiline operations use a UTF-8 file, especially through Windows command shells. Replace the example identifier.

```graphql
query {
  issue(id: "TEAM-123") {
    id identifier title description url state { name } project { id }
    labels { nodes { id name } }
    comments(first: 20) { nodes { body } pageInfo { hasNextPage endCursor } }
  }
}
```

Run `node scripts/linear-graphql.mjs --file operation.graphql` inside the same secret wrapper. Follow cursors with `after` before deciding a list is complete. A truncated response needs smaller pages.

## Issues

1. Read the repository's routing rules. Resolve team, project, state and label IDs first. A team supplies the issue prefix. Match the project by ID and leave unmapped work for review.
2. Before claiming work, recheck state, assignee, comments, blocking relations, live workers and open PRs. Follow local priority and label rules. Record the worktree, branch and owned paths on the issue.
3. Preview each mutation without `--apply`. Before adding `--apply`, ask the user about any write they have not already authorized. A preview checks no server permissions or fields. Read back the changed object independently, including its URL and affected fields. After a timeout check for an existing result before retrying.

| Job | Mutation |
|---|---|
| File or edit an issue | `issueCreate` with team, project, initial state and title, or `issueUpdate` with its UUID and changed fields |
| Change state and labels | `issueUpdate` with `stateId`, `addedLabelIds` or `removedLabelIds`. Preserve unrelated labels. |
| Comment or connect issues | `commentCreate` with issue ID and body, or `issueRelationCreate` with both IDs and direction. Check which issue is blocked. |
| Attach a PR | `attachmentLinkURL` with issue ID and PR URL. Check existing attachments first. |

## Workspace settings

Inspect unfamiliar inputs before writing, for example `{ __type(name: "CustomViewCreateInput") { inputFields { name } } }`.

- Read `customViews` and check owner, sharing and filter. Use `customViewCreate`, `customViewUpdate` or `customViewDelete`. For board layout, grouping and order use `viewPreferencesCreate` or `viewPreferencesUpdate` on the intended view.
- Read the team's states, types and positions. Use `workflowStateCreate` or `workflowStateUpdate` for statuses. Configure GitHub PR auto-status rules in team workflow settings.
- Before moving issues, add the destination team to the project and map states and labels. Preserve UUIDs and record old and new keys. Recheck webhook scope, filters, saved views and fallback schedules. Test routing without launching workers.
