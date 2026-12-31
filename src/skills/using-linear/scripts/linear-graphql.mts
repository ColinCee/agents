// Query or mutate Linear's GraphQL API using LINEAR_API_KEY; mutations dry-run unless --apply is passed.
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ENDPOINT = "https://api.linear.app/graphql";
const TIMEOUT_MS = 30_000; // Linear GraphQL calls finish well under 30s; bound hangs cleanly
const OUTPUT_LIMIT_BYTES = 120_000; // cap huge introspection/list responses so stdout stays readable

const HELP = `Run a Linear GraphQL query or mutation using LINEAR_API_KEY.
Queries run immediately; mutations print a dry-run preview unless --apply is passed.

  node linear-graphql.mjs queue <project UUID or name> [--json]
  node linear-graphql.mjs read <issue key or UUID>... [--states] [--json]
  node linear-graphql.mjs update <issue key> [--state S] [--label L]... [--remove-label L]... [--priority 0-4]
                                 [--milestone M] [--body-file F] [--comment-file F] [--apply] [--json]
  node linear-graphql.mjs create <team key> --body-file F [--project P] [the same flags but --comment-file and --remove-label]
  node linear-graphql.mjs archive <team key>... [--apply] [--json]
  node linear-graphql.mjs (--query <gql> | --file <path>) [--vars <json>] [--apply] [--json]

queue           Open issues by milestone and priority, including active blockers
read            Up to five issues with descriptions and comments
update          Edit one issue and comment on it. A label replaces the one it excludes in its group
create          File an issue. The first line of --body-file is its title
--state, --label, --milestone, --project
                By UUID, or by name in any case, with - for spaces and &, since sops exec-env loses both on Windows: --label opus-5.6
--body-file, --comment-file
                UTF-8 Markdown, or - for stdin. With update, --body-file is the whole new description
archive         Archive every finished issue in these teams, since they count toward a free plan's issue limit
--states        Include workflow state IDs with read
--query <gql>   Inline GraphQL query or mutation
--file <path>   Read the GraphQL document from a UTF-8 file
--vars <json>   JSON object of GraphQL variables (default: {})
--apply         Execute a mutation, update, create or archive (omitting it reports a dry run)
--json          Print compact single-line JSON to stdout
--help          Show this help and exit 0

Environment:
  LINEAR_API_KEY  Personal API key from Linear Settings -> Security & access (never printed)

Exit codes: 0 success or dry run, 1 HTTP or GraphQL error, 2 bad arguments or missing key.`;

/** Strip GraphQL line comments and quoted strings so operation-type detection ignores them. */
function stripCommentsAndStrings(doc: string): string {
  return doc
    .replace(/"""[\s\S]*?"""/g, '""')
    .replace(/"(?:\\.|[^"\\\r\n])*"/g, '""')
    .replace(/#[^\r\n]*/g, "");
}

/** True when the GraphQL document defines at least one mutation operation. */
export function isMutation(doc: string): boolean {
  const cleaned = stripCommentsAndStrings(doc);
  let depth = 0;
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (ch === "{") {
      depth++;
      i++;
      continue;
    }
    if (ch === "}") {
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (depth === 0 && /[A-Za-z_]/.test(ch ?? "")) {
      let j = i;
      while (j < cleaned.length && /[A-Za-z0-9_]/.test(cleaned[j] ?? "")) j++;
      if (cleaned.slice(i, j) === "mutation") return true;
      i = j;
      continue;
    }
    i++;
  }
  return false;
}

function formatOutput(value: unknown, compact: boolean): { text: string; truncated: boolean } {
  const raw = compact ? JSON.stringify(value) : JSON.stringify(value, null, 2);
  if (Buffer.byteLength(raw, "utf8") <= OUTPUT_LIMIT_BYTES) {
    return { text: raw, truncated: false };
  }
  const clipped = raw.slice(0, OUTPUT_LIMIT_BYTES);
  return { text: `${clipped}\n... [truncated at ${OUTPUT_LIMIT_BYTES} bytes]`, truncated: true };
}

type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor?: string } };
type Issue = {
  identifier: string;
  title: string;
  priority: number;
  state: { name: string };
  assignee: { name: string } | null;
  projectMilestone: { name: string; sortOrder: number } | null;
  labels: Page<{ name: string; parent: { name: string } | null }>;
  inverseRelations: Page<{ type: string; issue: { identifier: string; state: { type: string } } }>;
};
type Linked = { identifier: string; title: string; state: { name: string } };
type Detail = Issue & {
  id: string;
  description: string | null;
  project: { id: string; name: string } | null;
  comments: Page<{ createdAt: string; body: string; user: { name: string } | null }>;
  linkedTo: Page<{ type: string; relatedIssue: Linked }>;
  linkedFrom: Page<{ type: string; issue: Linked }>;
  team?: { key: string; states: Page<{ name: string; id: string }> };
};

const FINISHED = ["completed", "canceled", "duplicate"];

// Keep nested pages small enough for a full queue under Linear’s query complexity limit.
const FIELDS = `identifier title priority state { name } assignee { name } projectMilestone { name sortOrder }
  labels(first: 10) { pageInfo { hasNextPage } nodes { name parent { name } } }
  inverseRelations(first: 10) { pageInfo { hasNextPage } nodes { type issue { identifier state { type } } } }`;

function complete<T>(page: Page<T>, field: string): T[] {
  if (page.pageInfo.hasNextPage) throw Error(`Incomplete ${field}. Use --file with a paginated query.`);
  return page.nodes;
}

function summary(issue: Issue) {
  const labels = complete(issue.labels, "labels").map((l) => (l.parent ? `${l.parent.name}=${l.name}` : l.name));
  const blockedBy = issue.inverseRelations.nodes
    .filter((r) => r.type === "blocks" && !FINISHED.includes(r.issue.state.type))
    .map((r) => r.issue.identifier);
  return [
    issue.identifier,
    issue.state.name,
    issue.priority && `P${issue.priority}`,
    issue.projectMilestone?.name,
    issue.assignee && `@${issue.assignee.name}`,
    ...labels,
    blockedBy.length && `blocked by ${blockedBy.join(",")}`,
    // One well-linked issue must not hide the whole list.
    issue.inverseRelations.pageInfo.hasNextPage && "MORE LINKS NOT CHECKED, may be blocked",
    issue.title,
  ]
    .filter(Boolean)
    .join(" | ");
}

type Request = (query: string, variables: Record<string, unknown>) => Promise<unknown>;

async function queue(request: Request, project: string) {
  const byId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(project);
  const spaced = project.replaceAll("-", " ");
  // Two matches detect ambiguous names. Fetch up to one standard page per request.
  const query = `query Queue($project: ${byId ? "ID!" : "String!, $spaced: String!"}, $after: String) {
    projects(first: 2, filter: { ${byId ? "id: { eq: $project }" : "or: [{ name: { eqIgnoreCase: $project } }, { name: { eqIgnoreCase: $spaced } }]"} }) {
      nodes { id name issues(first: 50, after: $after, filter: {state: {type: {nin: ${JSON.stringify(FINISHED)}}}}) {
        pageInfo { hasNextPage endCursor } nodes { ${FIELDS} }
      } }
    }
  }`;
  const issues: Issue[] = [];
  let after: string | null = null;
  let id: string | undefined;
  for (;;) {
    const data = (await request(query, { project, ...(!byId && { spaced }), after })) as {
      projects: { nodes: { id: string; name: string; issues: Page<Issue> }[] };
    };
    const [match, duplicate] = data.projects.nodes;
    if (!match || duplicate || (id && match.id !== id))
      throw Error("Expected one matching project. Check the name or use its UUID.");
    id = match.id;
    issues.push(...match.issues.nodes);
    const { hasNextPage, endCursor } = match.issues.pageInfo;
    if (!hasNextPage) {
      issues.sort(
        (a, b) =>
          (a.projectMilestone?.sortOrder ?? Infinity) - (b.projectMilestone?.sortOrder ?? Infinity) ||
          (a.priority || Infinity) - (b.priority || Infinity) ||
          a.identifier.localeCompare(b.identifier),
      );
      const lines = issues.map(summary);
      return {
        data: { project: match.name, id, issues },
        text: [`${match.name} ${id} (${issues.length} open)`, ...lines].join("\n"),
      };
    }
    if (!endCursor || endCursor === after) throw Error("Incomplete project queue. Check pagination with --file.");
    after = endCursor;
  }
}

async function readIssues(request: Request, keys: string[], states: boolean) {
  // One standard page of comments per issue keeps the batch bounded.
  const fields = `${FIELDS} id url description project { name id }
    comments(first: 50) { pageInfo { hasNextPage } nodes { createdAt user { name } body } }
    linkedTo: relations(first: 20) { pageInfo { hasNextPage } nodes { type relatedIssue { identifier title state { name } } } }
    linkedFrom: inverseRelations(first: 20) { pageInfo { hasNextPage } nodes { type issue { identifier title state { name } } } }
    ${states ? "team { key states { pageInfo { hasNextPage } nodes { name id } } }" : ""}`;
  const args = keys.map((_, i) => `$id${i}: String!`);
  const selections = keys.map((_, i) => `i${i}: issue(id: $id${i}) { ${fields} }`);
  const data = (await request(
    `query Read(${args.join(",")}) { ${selections.join(" ")} }`,
    Object.fromEntries(keys.map((key, i) => [`id${i}`, key])),
  )) as Record<string, Detail>;
  const issues = keys.map((_, i) => {
    const issue = data[`i${i}`];
    if (!issue) throw Error(`Issue ${keys[i]} not found. Check the identifier.`);
    return issue;
  });
  const workflows = new Map<string, string>();
  const text = issues
    .map((issue) => {
      const comments = complete(issue.comments, "comments").map(
        (c) => `Comment ${c.createdAt} ${c.user?.name ?? ""}\n${c.body}`,
      );
      const related = [
        ...issue.linkedTo.nodes.map((r) => ({ type: r.type, ...r.relatedIssue })),
        ...issue.linkedFrom.nodes.map((r) => ({ type: r.type, ...r.issue })),
      ]
        .filter((r) => r.type === "related")
        .map((r) => `Related ${r.identifier} | ${r.state.name} | ${r.title}`);
      if ([issue.linkedTo, issue.linkedFrom].some((links) => links.pageInfo.hasNextPage))
        related.push("Related: more not shown");
      if (issue.team)
        workflows.set(
          issue.team.key,
          complete(issue.team.states, "states")
            .map((s) => `${s.name}=${s.id}`)
            .join(" "),
        );
      return [
        summary(issue),
        issue.id,
        issue.project && `Project ${issue.project.name} ${issue.project.id}`,
        ...related,
        issue.description,
        ...comments,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");
  const statesByTeam = Array.from(workflows, ([key, states]) => `${key} states ${states}`);
  return { data: issues, text: [text, ...statesByTeam].join("\n") };
}

type Parent = { id: string; parent?: Parent | null };

async function everyPage<T>(request: Request, query: string, variables: Record<string, unknown>): Promise<T[]> {
  const nodes: T[] = [];
  let after: string | undefined;
  do {
    const { issues } = (await request(query, { ...variables, after })) as { issues: Page<T> };
    nodes.push(...issues.nodes);
    const { hasNextPage, endCursor } = issues.pageInfo;
    if (hasNextPage && (!endCursor || endCursor === after)) throw Error("Incomplete issues. Try again.");
    after = hasNextPage ? endCursor : undefined;
  } while (after);
  return nodes;
}

async function archive(request: Request, teams: string[], apply: boolean) {
  const found = (await request(
    `query Teams($teams: [String!]!) { teams(filter: { key: { in: $teams } }) { nodes { key } } }`,
    {
      teams,
    },
  )) as { teams: { nodes: { key: string }[] } };
  const missing = teams.filter((key) => !found.teams.nodes.some((team) => team.key === key));
  if (missing.length) throw Error(`Team ${missing.join(", ")} not found. Use its key, as in TEAM-123.`);

  const finished = JSON.stringify(FINISHED);
  // Archiving an issue archives its sub-issues too, so one above open work must stay. Ten levels is deeper than plans nest.
  const ancestors = `${"parent { id ".repeat(10)}${"}".repeat(10)}`;
  const open = await everyPage<Parent>(
    request,
    `query Open($after: String) {
    issues(first: 50, after: $after, filter: { parent: { null: false }, state: { type: { nin: ${finished} } } }) {
      pageInfo { hasNextPage endCursor } nodes { id ${ancestors} }
    }
  }`,
    {},
  );
  const aboveOpen = new Set<string>();
  for (const issue of open) for (let up = issue.parent; up; up = up.parent) aboveOpen.add(up.id);

  const all = await everyPage<{ id: string; identifier: string }>(
    request,
    `query Finished($teams: [String!]!, $after: String) {
    issues(first: 250, after: $after, filter: { team: { key: { in: $teams } }, state: { type: { in: ${finished} } } }) {
      pageInfo { hasNextPage endCursor } nodes { id identifier }
    }
  }`,
    { teams },
  );
  const issues = all.filter((issue) => !aboveOpen.has(issue.id));
  const kept = all.filter((issue) => aboveOpen.has(issue.id)).map((issue) => issue.identifier);

  // Fifty archives in one request finish well inside the timeout.
  for (let start = 0; apply && start < issues.length; start += 50) {
    const batch = issues.slice(start, start + 50);
    const args = batch.map((_, i) => `$id${i}: String!`);
    const archives = batch.map((_, i) => `i${i}: issueArchive(id: $id${i}) { success }`);
    const done = (await request(
      `mutation Archive(${args.join(",")}) { ${archives.join(" ")} }`,
      Object.fromEntries(batch.map((issue, i) => [`id${i}`, issue.id])),
    )) as Record<string, { success: boolean }>;
    const failed = batch.filter((_, i) => !done[`i${i}`]?.success).map((issue) => issue.identifier);
    if (failed.length) throw Error(`Linear did not archive ${failed.join(", ")}.`);
  }
  const names = issues.map((issue) => issue.identifier);
  const lines = [
    `${apply ? "Archived" : "Dry run, would archive"} ${names.length} finished. ${names.join(" ")}`.trim(),
  ];
  if (kept.length) lines.push(`Kept, with open sub-issues: ${kept.join(" ")}`);
  return { data: { applied: apply, issues: names, kept }, text: lines.join("\n") };
}

interface Edit {
  state?: string;
  label?: string[];
  "remove-label"?: string[];
  priority?: string;
  milestone?: string;
  project?: string;
  "body-file"?: string;
  "comment-file"?: string;
}
type Named = { id: string; name: string };
type Label = Named & { isGroup?: boolean; team: { key: string } | null; parent: Named | null };
interface Team {
  id: string;
  key: string;
  states: Page<Named>;
}
type Project = Named & { projectMilestones: Page<Named> };

const EDIT_FLAGS = [
  "state",
  "label",
  "remove-label",
  "priority",
  "milestone",
  "project",
  "body-file",
  "comment-file",
] as const;

const plain = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-");

function pick<T extends Named>(items: T[], name: string, kind: string): T {
  const same = items.filter((item) => item.id === name.trim().toLowerCase() || plain(item.name) === plain(name));
  // sops exec-env cannot pass an & on Windows, so a name may leave it out.
  const found = same.length ? same : items.filter((item) => plain(item.name.replaceAll("&", " ")) === plain(name));
  if (found.length === 1) return found[0] as T;
  const names = (found.length ? found : items).map((item) => item.name).join(", ");
  throw Error(`${found.length ? "Several" : "No"} ${kind} named ${name}. There are: ${names || "none"}.`);
}

function readText(path: string): string {
  const text = readFileSync(path === "-" ? 0 : path, "utf8").trim();
  if (!text) throw Error(`${path === "-" ? "stdin" : path} is empty.`);
  return text;
}

const PROJECT = "id name projectMilestones(first: 50) { pageInfo { hasNextPage } nodes { id name } }";
const TEAM = "id key states(first: 50) { pageInfo { hasNextPage } nodes { id name } }";

/** The fields both edits share, with each name looked up as its ID. */
async function editInput(request: Request, edit: Edit, team: Team, project: Project | null, current: Label[]) {
  const input: Record<string, unknown> = {};
  if (edit.state) input.stateId = pick(complete(team.states, "states"), edit.state, "state").id;
  if (edit.priority) input.priority = Number(edit.priority);
  if (edit.milestone) {
    if (!project) throw Error("A milestone needs a project.");
    input.projectMilestoneId = pick(complete(project.projectMilestones, "milestones"), edit.milestone, "milestone").id;
  }
  const removed = (edit["remove-label"] ?? []).map((name) => pick(current, name, "label on the issue"));
  let added: Label[] = [];
  if (edit.label?.length) {
    // Linear's largest page; the pageInfo check refuses a longer list.
    const data = (await request(
      `query Labels($team: String!) {
        issueLabels(first: 250, filter: { or: [{ team: { null: true } }, { team: { key: { eq: $team } } }] }) {
          pageInfo { hasNextPage } nodes { id name isGroup team { key } parent { id name } }
        }
      }`,
      { team: team.key },
    )) as { issueLabels: Page<Label> };
    const all = complete(data.issueLabels, "labels").filter((label) => !label.isGroup);
    // A team's own label wins over the workspace's of the same name.
    const own = all.filter((label) => label.team);
    added = edit.label.map((name) => pick(own.some((l) => plain(l.name) === plain(name)) ? own : all, name, "label"));
    for (const label of added)
      removed.push(
        ...current.filter((old) => label.parent && old.parent?.id === label.parent.id && old.id !== label.id),
      );
  }
  return { input, added: added.map((label) => label.id), removed: [...new Set(removed.map((label) => label.id))] };
}

async function send(
  request: Request,
  apply: boolean,
  query: string,
  variables: Record<string, unknown>,
): Promise<{ data: unknown; text: string }> {
  if (!apply)
    return {
      data: { applied: false, variables },
      text: `Dry run, not sent. Add --apply.\n${JSON.stringify(variables, null, 2)}`,
    };
  const data = (await request(query, variables)) as Record<
    string,
    { success: boolean; issue?: Issue & { url: string } }
  >;
  const failed = Object.keys(data).filter((name) => !data[name]?.success);
  if (failed.length) throw Error(`Linear did not apply: ${failed.join(", ")}.`);
  const issue = data.issue?.issue;
  let line = "";
  try {
    line = issue ? `${summary(issue)}\n${issue.url}` : "";
  } catch {
    // Too many labels or relations to summarise is no failure: the write is done, and a retry would repeat it.
    line = `${issue?.identifier} ${issue?.url}`;
  }
  return { data, text: [line, data.comment && "Commented."].filter(Boolean).join("\n") };
}

async function update(request: Request, key: string, edit: Edit, apply: boolean) {
  const { issue } = (await request(
    `query Current($key: String!) { issue(id: $key) {
      id team { ${TEAM} } project { ${PROJECT} }
      labels(first: 50) { pageInfo { hasNextPage } nodes { id name team { key } parent { id name } } }
    } }`,
    { key },
  )) as { issue: { id: string; team: Team; project: Project | null; labels: Page<Label> } };
  const { input, added, removed } = await editInput(
    request,
    edit,
    issue.team,
    issue.project,
    complete(issue.labels, "labels"),
  );
  if (added.length) input.addedLabelIds = added;
  if (removed.length) input.removedLabelIds = removed;
  if (edit["body-file"]) input.description = readText(edit["body-file"]);
  const body = edit["comment-file"] && readText(edit["comment-file"]);
  const editing = Object.keys(input).length > 0;
  const query = `mutation Update($id: String!${editing ? ", $input: IssueUpdateInput!" : ""}${body ? ", $body: String!" : ""}) {
    ${editing ? `issue: issueUpdate(id: $id, input: $input) { success issue { ${FIELDS} url } }` : ""}
    ${body ? "comment: commentCreate(input: { issueId: $id, body: $body }) { success }" : ""}
  }`;
  return send(request, apply, query, { id: issue.id, ...(editing && { input }), ...(body && { body }) });
}

async function create(request: Request, key: string, edit: Edit, apply: boolean) {
  const { teams } = (await request(
    `query Team($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { ${TEAM} } } }`,
    { key },
  )) as { teams: { nodes: Team[] } };
  const team = teams.nodes[0];
  if (!team) throw Error(`Team ${key} not found. Use its key, as in TEAM-123.`);
  let project: Project | null = null;
  if (edit.project) {
    const data = (await request(
      `query Projects($key: String!) {
        projects(first: 50, filter: { accessibleTeams: { some: { key: { eq: $key } } } }) { pageInfo { hasNextPage } nodes { id name } }
      }`,
      { key },
    )) as { projects: Page<Named> };
    const { id } = pick(complete(data.projects, "projects"), edit.project, "project");
    project = (
      (await request(`query Project($id: String!) { project(id: $id) { ${PROJECT} } }`, { id })) as { project: Project }
    ).project;
  }
  const { input, added } = await editInput(request, edit, team, project, []);
  const [first = "", ...rest] = readText(edit["body-file"] as string).split(/\r?\n/);
  Object.assign(input, { teamId: team.id, title: first.replace(/^#+\s*/, ""), description: rest.join("\n").trim() });
  if (project) input.projectId = project.id;
  if (added.length) input.labelIds = added;
  const query = `mutation Create($input: IssueCreateInput!) { issue: issueCreate(input: $input) { success issue { ${FIELDS} url } } }`;
  return send(request, apply, query, { input });
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export async function run(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<RunResult> {
  let positionals: string[];
  let values: {
    states?: boolean;
    query?: string;
    file?: string;
    vars?: string;
    apply?: boolean;
    json?: boolean;
    help?: boolean;
  } & Edit;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: true,
      options: {
        states: { type: "boolean" },
        query: { type: "string" },
        file: { type: "string" },
        vars: { type: "string" },
        state: { type: "string" },
        label: { type: "string", multiple: true },
        "remove-label": { type: "string", multiple: true },
        priority: { type: "string" },
        milestone: { type: "string" },
        project: { type: "string" },
        "body-file": { type: "string" },
        "comment-file": { type: "string" },
        apply: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
    }));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { code: 2, stdout: "", stderr: `Bad arguments: ${message}\nRun with --help for usage.\n` };
  }

  if (values.help) {
    return { code: 0, stdout: `${HELP}\n`, stderr: "" };
  }

  const [command, ...ids] = positionals;
  const edits = EDIT_FLAGS.filter((flag) => values[flag] !== undefined);
  if (command === "update" || command === "create") {
    const creating = command === "create";
    const misplaced = edits.filter((flag) => (creating ? /^(remove-label|comment-file)$/ : /^project$/).test(flag));
    const fault =
      ids.length !== 1 || !ids[0]?.trim() || values.query || values.file || values.vars || values.states
        ? `Expected ${command} <${creating ? "team key" : "issue key"}> and its flags only.`
        : misplaced.length
          ? `${command} does not take --${misplaced.join(", --")}.`
          : creating && !values["body-file"]
            ? "create needs --body-file, whose first line is the title."
            : !edits.length || edits.some((flag) => [values[flag]].flat().some((value) => !value?.trim()))
              ? `${command} needs a value for each flag, and at least one flag.`
              : values.priority !== undefined && !/^[0-4]$/.test(values.priority)
                ? "--priority is 0 (none), 1 (urgent) to 4 (low)."
                : values["body-file"] === "-" && values["comment-file"] === "-"
                  ? "Only one file can come from stdin."
                  : "";
    if (fault) return { code: 2, stdout: "", stderr: `${fault} Run with --help for usage.\n` };
  } else if (edits.length) {
    return { code: 2, stdout: "", stderr: `Only update and create take --${edits.join(", --")}.\n` };
  }
  if (command !== undefined && command !== "update" && command !== "create") {
    // Cap batches to keep full descriptions and comment threads within the output budget.
    const valid =
      command === "queue"
        ? ids.length === 1 && !values.states && !values.apply
        : command === "archive"
          ? ids.length >= 1 && !values.states
          : command === "read" && ids.length >= 1 && ids.length <= 5 && !values.apply;
    if (
      values.query !== undefined ||
      values.file !== undefined ||
      values.vars !== undefined ||
      ids.some((id) => !id.trim()) ||
      !valid
    ) {
      return {
        code: 2,
        stdout: "",
        stderr: `Expected queue <project>, read <1-5 issue IDs> [--states], update <issue key>, create <team key> or archive <team key>... [--apply]. All take --json.\n${
          command === "queue" && ids.length > 1 ? "Write a project's name with - for spaces: queue big-game\n" : ""
        }`,
      };
    }
  } else if (
    command === undefined &&
    (values.states || (values.query && values.file) || (!values.query && !values.file))
  ) {
    return {
      code: 2,
      stdout: "",
      stderr:
        "Use queue, read, update, create, archive or exactly one of --query <gql> or --file <path>. Run with --help for usage.\n",
    };
  }

  let query = values.query ?? "";
  if (values.file) {
    try {
      query = readFileSync(values.file, "utf8");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { code: 2, stdout: "", stderr: `Could not read --file "${values.file}": ${message}\n` };
    }
  }
  if (!command && !query.trim()) {
    return { code: 2, stdout: "", stderr: "GraphQL document is empty. Provide a query or mutation.\n" };
  }

  let variables: Record<string, unknown> = {};
  if (values.vars !== undefined) {
    try {
      const parsed: unknown = JSON.parse(values.vars);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { code: 2, stdout: "", stderr: '--vars must be a JSON object (for example: \'{"id":"..."}\').\n' };
      }
      variables = parsed as Record<string, unknown>;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { code: 2, stdout: "", stderr: `Invalid JSON in --vars: ${message}\n` };
    }
  }

  const compact = Boolean(values.json);
  const mutating = isMutation(query);
  if (mutating && !values.apply) {
    const preview = formatOutput({ dryRun: true, mutation: true, query, variables }, compact);
    return {
      code: 0,
      stdout: `${preview.text}\n`,
      stderr: "Dry run: mutation not sent. Re-run with --apply to execute.\n",
    };
  }

  const apiKey = env.LINEAR_API_KEY?.trim();
  if (!apiKey) {
    return {
      code: 2,
      stdout: "",
      stderr:
        "LINEAR_API_KEY is not set. Create a personal API key in Linear Settings -> Security & access and set LINEAR_API_KEY in your environment.\n",
    };
  }

  const endpoint = env.LINEAR_API_URL?.trim() || ENDPOINT;
  if (command) {
    const request: Request = async (query, variables) => {
      const response = await post(endpoint, apiKey, query, variables, compact);
      if ("code" in response) throw Error(response.stderr.trim());
      if (!response.body.data) throw Error("Expected GraphQL data. Check Linear access.");
      return response.body.data;
    };
    try {
      const result =
        command === "queue"
          ? await queue(request, ids[0] as string)
          : command === "archive"
            ? await archive(request, ids, Boolean(values.apply))
            : command === "update"
              ? await update(request, ids[0] as string, values, Boolean(values.apply))
              : command === "create"
                ? await create(request, ids[0] as string, values, Boolean(values.apply))
                : await readIssues(request, ids, Boolean(values.states));
      const text = compact ? JSON.stringify(result.data) : result.text;
      if (Buffer.byteLength(text) > OUTPUT_LIMIT_BYTES)
        throw Error("Result too large. Request fewer issues or paginate with --file.");
      return { code: 0, stdout: `${text}\n`, stderr: "" };
    } catch (error) {
      return { code: 1, stdout: "", stderr: `${(error as Error).message}\n` };
    }
  }
  const response = await post(endpoint, apiKey, query, variables, compact);
  if ("code" in response) return response;
  const formatted = formatOutput(response.body, compact);
  const note = formatted.truncated ? `Output truncated to ${OUTPUT_LIMIT_BYTES} bytes.\n` : "";
  return { code: 0, stdout: `${formatted.text}\n`, stderr: note };
}

async function post(
  endpoint: string,
  apiKey: string,
  query: string,
  variables: Record<string, unknown>,
  compact: boolean,
): Promise<RunResult | { body: { data?: unknown } }> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: apiKey,
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { code: 1, stdout: "", stderr: `Linear API request failed: ${message}\n` };
  }

  const rawBody = await response.text();
  let parsedBody: { data?: unknown; errors?: Array<{ message?: string }> } | null = null;
  try {
    parsedBody = JSON.parse(rawBody) as { data?: unknown; errors?: Array<{ message?: string }> };
  } catch {
    parsedBody = null;
  }

  if (!response.ok) {
    const detail =
      parsedBody?.errors
        ?.map((e) => e.message)
        .filter(Boolean)
        .join("; ") || rawBody.slice(0, 300);
    return { code: 1, stdout: "", stderr: `Linear API HTTP ${response.status}: ${detail}\n` };
  }

  if (parsedBody?.errors?.length) {
    const formatted = formatOutput(parsedBody, compact);
    const messages = parsedBody.errors.map((e) => e.message ?? "Unknown GraphQL error").join("; ");
    return { code: 1, stdout: `${formatted.text}\n`, stderr: `Linear GraphQL error: ${messages}\n` };
  }

  if (!parsedBody) return { code: 1, stdout: "", stderr: "Invalid Linear response. Expected GraphQL data.\n" };
  return { body: parsedBody };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (isMain) {
  const result = await run(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.code);
}
