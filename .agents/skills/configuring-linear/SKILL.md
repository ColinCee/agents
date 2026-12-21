---
name: configuring-linear
description: Configures Linear through GraphQL. Use when changing teams, project routing, views, board layouts or workflow states.
license: MIT
compatibility: Requires Node 22 or later, network access, and LINEAR_API_KEY in the environment.
---

Use `scripts/linear-graphql.mjs` for Linear workspace configuration that standard issue integrations do not expose: creating, updating or deleting custom views, setting board layout/grouping preferences, and renaming or creating team workflow states.

- Prefer standard issue integrations for everyday issue, label, milestone and project edits; reach for GraphQL only when a mutation is missing.
- Never print, echo, log or commit `LINEAR_API_KEY`. If it lives in a SOPS file, wrap commands with `sops exec-env <secrets.sops.yaml> "..."`; if it is missing, stop and ask the user to set it.
- **Dry-run mutations first.** Any GraphQL `mutation` prints a dry-run preview unless `--apply` is passed. Show the planned change and confirm before passing `--apply` on destructive or team-wide changes (`customViewDelete`, `workflowStateUpdate`).

## Usage

```bash
node scripts/linear-graphql.mjs --query 'query { viewer { id name } }'
node scripts/linear-graphql.mjs --query 'mutation($id: String!, $input: WorkflowStateUpdateInput!) { workflowStateUpdate(id: $id, input: $input) { success workflowState { id name } } }' --vars '{"id":"...","input":{"name":"Ready"}}' --apply
sops exec-env path/to/secrets.sops.yaml "node scripts/linear-graphql.mjs --file operation.graphql"
```

Run `node scripts/linear-graphql.mjs --help` for all flags (`--query`, `--file`, `--vars`, `--apply`, `--json`).

## Project routing

- Read the repository rules and list projects with their teams. A team supplies the issue prefix. Route by project ID because several repositories can share a team. Leave unmapped issues for review.
- Before moving issues, add the destination team to the project and match workflow states and labels. Preserve issue UUIDs and record old and new keys for existing workers, PRs and links.
- Check webhook scope, project and state filters, saved views and fallback schedules together. Reconcile Ready issues against running workers and open PRs before launching. Test each route without launching first.

## Common operations

1. **Discover IDs and current state first** (read-only queries need no `--apply`):
   - Team workflow states: `query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id name states { nodes { id name type position color } } } } }`
   - Custom views: `query { customViews { nodes { id name shared team { key } filterData } } }`
   - Inspect an unfamiliar mutation's exact input fields via GraphQL introspection (`__type(name: "CustomViewCreateInput") { inputFields { name type { name kind ofType { name } } } }`) instead of guessing field names.
2. **Apply the change** with `--apply` using the verified IDs:
   - Create / update / delete saved views: `customViewCreate`, `customViewUpdate`, `customViewDelete`.
   - Set board columns, rows, ordering and completed-issue display: `viewPreferencesCreate` / `viewPreferencesUpdate`.
   - Rename, recolor or reorder statuses: `workflowStateUpdate`, `workflowStateCreate`.
3. **Verify** by re-reading the changed object with a read query and reporting the exact IDs and resulting state.

## Traps

- GitHub PR auto-status rules (e.g. moving an issue when a PR opens) are not exposed in Linear's public GraphQL API; change those in Linear's Team Workflow settings.
- Linear personal API keys are sent directly in the `Authorization` header (without a `Bearer ` prefix); the script handles this automatically.
- On Windows PowerShell 5.1 (and inside `sops exec-env`, which runs through `cmd.exe`), embedded quotes and newlines in `--query` get mangled; put quoted or multi-line operations in a file and pass `--file`.
