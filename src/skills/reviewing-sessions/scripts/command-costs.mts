// Rank what agents' commands cost in time and output, from Claude Code's own session files, and compare with last time.
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const HELP = `Rank the commands agents ran by time and output, since the last review.

  node command-costs.mjs [--project TEXT] [--min-sessions N] [--days N] [--until TIME] [--json]
  node command-costs.mjs [--project TEXT] --apply --until TIME --note TEXT

--project       only session folders whose name contains this
--min-sessions  say "nothing to review" below this many new sessions (default 0)
--days          look back this far instead of to the last review (default 3 when there is none)
--until         leave out calls that finished later (default now); the report prints the one it used
--apply         record the review up to --until, so the next run starts there and compares with it
--note          with --apply: what this review went after, shown by the next one
--json          print JSON

Reads ~/.claude/projects. --apply writes ~/.agents/command-reviews.json. Nothing leaves the machine.
Exit codes: 0 done, 2 bad arguments.`;

const ROWS = 10; // a reviewer can look into a few causes a day, so a longer list only costs tokens
const REAL_SESSION_CALLS = 5; // fewer is a gated or abandoned session, which is no evidence of how agents work
const LONG_WAIT_S = 110; // Claude Code stops a command at 120 s by default, so this is a wait that hit or neared it
const INTERRUPTED = /^\[(Tool|Agent) call interrupted: /; // written when the session resumes, maybe hours later
const PICTURE_CHARS = 6000; // a screenshot costs about 1,700 tokens, as much as this much text
const TOGETHER_MS = 10_000; // calls sent together report back within moments of the slowest one
const DAY_MS = 86_400_000;
const CHUNK_BYTES = 1 << 20; // a session file can be larger than the longest string Node can hold

export interface Call {
  session: string;
  /** The message it was sent in: calls sent together often all report back when the slowest ends. */
  batch: string;
  from: number;
  to: number;
  at: string;
  tool: string;
  command: string;
  chars: number;
  failed: boolean;
  output: string;
}
interface Block {
  type?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}
interface Rates {
  minutes: number;
  thousandChars: number;
  failures: number;
}
interface Row {
  name: string;
  calls: number;
  sessions: number;
  seconds: number;
  thousandChars: number;
  example: string;
}
interface Review {
  at: string;
  note: string;
  rates: Rates;
  /** Each section's names, with their measure per 1000 calls. */
  costs: Record<string, Record<string, number>>;
}

const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part: { text?: string }) => part.text ?? "").join("")
      : "";

const picturesIn = (content: unknown): number =>
  Array.isArray(content) ? content.filter((part: { type?: string }) => part.type === "image").length : 0;

function* linesOf(path: string): Generator<string> {
  const file = openSync(path, "r");
  try {
    const chunk = Buffer.alloc(CHUNK_BYTES);
    let parts: Buffer[] = [];
    for (let size = readSync(file, chunk); size > 0; size = readSync(file, chunk)) {
      let start = 0;
      for (let end = chunk.indexOf(10); end >= 0 && end < size; end = chunk.indexOf(10, start)) {
        yield Buffer.concat([...parts, chunk.subarray(start, end)]).toString("utf8");
        parts = [];
        start = end + 1;
      }
      parts.push(Buffer.from(chunk.subarray(start, size)));
    }
  } finally {
    closeSync(file);
  }
}

/** Each tool call that finished after `since` and by `until`, once: a continued session repeats its parent's entries. */
function callsIn(
  lines: Iterable<string>,
  session: string,
  since: number,
  until: number,
  seen: Map<string, string>,
): Call[] {
  const calls: Call[] = [];
  const open = new Map<string, { at: string; batch: string; block: Block }>();
  for (const line of lines) {
    if (!line.includes('"tool_use')) continue;
    let entry: { timestamp?: string; message?: { id?: string; content?: unknown } };
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // the last line of a session still being written
    }
    const at = entry.timestamp;
    if (!at || !Array.isArray(entry.message?.content)) continue;
    for (const block of entry.message.content as Block[]) {
      if (block.type === "tool_use" && block.id && !seen.has(block.id)) {
        seen.set(block.id, session);
        open.set(block.id, { at, batch: entry.message.id ?? block.id, block });
      }
      const started = block.type === "tool_result" && open.get(block.tool_use_id ?? "");
      if (!started) continue;
      open.delete(block.tool_use_id as string);
      const to = Date.parse(at);
      if (to <= since || to > until) continue;
      const output = textOf(block.content);
      const input = started.block.input ?? {};
      calls.push({
        session,
        batch: started.batch,
        from: Date.parse(started.at),
        to: INTERRUPTED.test(output) ? Date.parse(started.at) : to,
        at: started.at,
        tool: started.block.name ?? "",
        command: String(input.command ?? input.file_path ?? ""),
        chars: output.length + PICTURE_CHARS * picturesIn(block.content),
        failed: Boolean(block.is_error),
        output: output.slice(0, 400),
      });
    }
  }
  return calls;
}

const SUBCOMMANDS: Record<string, number> = { git: 1, gh: 2, npm: 1, pnpm: 1, uv: 1, docker: 1, mise: 2, cargo: 1 };
const SKIPPED =
  /^(cd|wait|export|set|echo|printf|true|false|then|do|done|else|elif|fi|if|for|while|until|break|continue|seq|test|\[|\[\[|time|local|-\S*|\w+=.*|[^\w./~-].*)$/;

/** The programs one shell command runs, such as `mise run check`, without their arguments. */
export function programs(command: string): string[] {
  const plain = command
    .replace(/<<-?\s*\\?(["']?)([\w-]+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, "$3")
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, "_")
    .replace(/(^|\s)#[^\n]*/g, "$1")
    .replace(/\d?[<>]{1,2}(&\d|\s*[^\s;&|()]+)/g, "");
  const found = new Set<string>();
  for (const part of plain.split(/&&|\|\||[;|\n&()]/)) {
    let words = part.trim().split(/\s+/);
    while (words[0] && /^(\w+=.*|time|do|then|else|if|while|until|!)$/.test(words[0])) words = words.slice(1);
    if (words[0] === "timeout") words = words.slice(words.findIndex((word) => /^\d+[smh]?$/.test(word)) + 1);
    const [first = "", ...rest] = words;
    if (!first || SKIPPED.test(first)) continue;
    const name = basename(first).replace(/\.(exe|cmd)$/, "");
    const more = rest.filter((word) => /^[a-z][\w:-]*$/.test(word)).slice(0, SUBCOMMANDS[name] ?? 0);
    found.add([name, ...more].join(" "));
  }
  return [...found];
}

const INSTANT =
  /^(cat|sed|awk|grep|rg|ls|wc|head|tail|cut|sort|uniq|tr|tee|mkdir|rm|cp|mv|touch|xargs|sleep|tasklist|git (status|log|add|branch|rev-parse|fetch))$/;
const FILTER = /^(head|tail|cut|sort|uniq|tr|wc|tee|sleep|xargs)$/;

const QUICK_TOOLS = /^(Read|Edit|Write|Grep|Glob|ToolSearch|Skill)$/;
const isShell = (call: Call) => call.tool === "Bash" || call.tool === "PowerShell";
const WHOLE_DISK =
  /\bfind\s+("?)(\/|~|\/?[a-z]:?\/?|\/mnt\/[a-z]|\$HOME)\1\/?\s|Get-ChildItem\b(?=[^|;]*-Recurse)[^|;]*\s"?([a-z]:\\?|~|\$HOME)"?[\s,]/i;

const round = (value: number) => Math.round(value * 10) / 10;
const without = (names: string[], small: RegExp) => {
  const big = names.filter((name) => !small.test(name));
  return big.length ? big : names;
};

interface Cost {
  session: string;
  at: string;
  names: string[];
  seconds: number;
  chars: number;
}

/**
 * Calls sent together, as one: only the time until the last came back is known, so it is counted once. When a
 * subagent was among the last back, the wait is its own.
 */
function batches(calls: Call[]): Cost[] {
  const groups = new Map<string, Call[]>();
  for (const call of calls) groups.set(call.batch, [...(groups.get(call.batch) ?? []), call]);
  return [...groups.values()].map((group) => {
    const first = group.reduce((a, b) => (a.from <= b.from ? a : b));
    const hookRefused = (call: Call) => call.failed && /hook error:/i.test(call.output);
    const active = group.filter((call) => !hookRefused(call));
    const ran = (active.length ? active : group).flatMap((call) =>
      isShell(call) ? programs(call.command) : [call.tool],
    );
    const last = Math.max(...group.map((call) => call.to));
    const waited = group.some(
      (call) =>
        call.tool === "Agent" &&
        !call.failed &&
        last - call.to < TOGETHER_MS &&
        !/^Async agent launched/.test(call.output),
    );
    const slow = waited ? ["Agent"] : ran.filter((name) => !INSTANT.test(name) && !QUICK_TOOLS.test(name));
    return {
      session: first.session,
      at: first.at,
      names: [...new Set(slow.length ? slow : ran)],
      seconds: (last - first.from) / 1000,
      chars: 0,
    };
  });
}

/** One row a name, costliest first. What ran several programs is shared equally between them. */
function rank(costs: Cost[], by: "seconds" | "thousandChars" | "calls"): Row[] {
  const rows = new Map<string, Row & { in: Set<string>; worst: number }>();
  for (const cost of costs) {
    for (const name of cost.names) {
      const row = rows.get(name) ?? {
        name,
        calls: 0,
        sessions: 0,
        seconds: 0,
        thousandChars: 0,
        example: "",
        in: new Set<string>(),
        worst: -1,
      };
      row.calls++;
      row.in.add(cost.session);
      row.seconds += cost.seconds / cost.names.length;
      row.thousandChars += cost.chars / 1000 / cost.names.length;
      const size = by === "thousandChars" ? cost.chars : cost.seconds;
      if (size > row.worst)
        Object.assign(row, { worst: size, example: `${cost.session.slice(0, 8)} ${cost.at.slice(5, 19)}` });
      rows.set(name, row);
    }
  }
  return [...rows.values()]
    .sort((a, b) => b[by] - a[by])
    .slice(0, ROWS)
    .map(({ in: sessions, worst, ...row }) => ({
      ...row,
      sessions: sessions.size,
      seconds: round(row.seconds),
      thousandChars: round(row.thousandChars),
    }));
}

/** The reason a failed call gave, with what differs from run to run left out. */
function reason(call: Call): string {
  const line = call.output
    .replace(/^.*?hook error:\s*(\[[^\]]*\]:)?\s*/s, "refused: ")
    .split("\n")
    .find((each) => /\w/.test(each) && !/^Exit code \d+\s*$/.test(each));
  return (line ?? "no output")
    .replace(/\b[a-z]:[\\/]\S+/gi, "PATH")
    .replace(/[\da-f]{7,}|\d+/gi, "N")
    .slice(0, 110);
}

const fileName = (path: string) =>
  /\.(png|jpe?g|webp|gif)$/i.test(path)
    ? "pictures"
    : /tool-results/.test(path)
      ? "output too long to show, read back"
      : basename(path.replaceAll("\\", "/"));

type Measure = "seconds" | "thousandChars" | "calls";
const SECTIONS: Record<string, Measure> = {
  "Slowest, by seconds": "seconds",
  "Waits near the time limit, by seconds": "seconds",
  "Most output from commands, by thousand characters": "thousandChars",
  "Most output from other tools, by thousand characters": "thousandChars",
  "Most read files, by thousand characters": "thousandChars",
  "Why calls failed, by calls": "calls",
  "Whole-disk searches, by calls": "calls",
};

/** `made` names the session of every call ever made, as a session's first calls may be in an earlier review. */
export function report(all: Call[], made: Iterable<string>) {
  const counts = new Map<string, number>();
  for (const session of made) counts.set(session, (counts.get(session) ?? 0) + 1);
  const calls = all.filter((call) => (counts.get(call.session) ?? 0) >= REAL_SESSION_CALLS);
  const waits = batches(calls);
  const shell = calls.filter(isShell);
  const costs = (from: Call[], names: (call: Call) => string[]): Cost[] =>
    from.map((call) => ({ ...call, names: names(call), seconds: 0 }));
  const lists: Cost[][] = [
    waits,
    waits.filter((wait) => wait.seconds >= LONG_WAIT_S),
    costs(shell, (call) => without(programs(call.command), FILTER)),
    costs(
      calls.filter((call) => !isShell(call)),
      (call) => [call.tool],
    ),
    costs(
      calls.filter((call) => call.tool === "Read"),
      (call) => [fileName(call.command)],
    ),
    costs(
      calls.filter((call) => call.failed),
      (call) => [reason(call)],
    ),
    costs(
      shell.filter((call) => WHOLE_DISK.test(call.command)),
      () => ["search"],
    ),
  ];
  const per1000 = (total: number) => (calls.length ? round((total / calls.length) * 1000) : 0);
  const sections = Object.entries(SECTIONS).map(([title, by], i) => ({
    title,
    by,
    rows: rank(lists[i] as Cost[], by).map((row) => ({ ...row, per1000: per1000(row[by]) })),
  }));
  return {
    sessions: new Set(calls.map((call) => call.session)).size,
    calls: calls.length,
    rates: {
      minutes: per1000(waits.reduce((sum, wait) => sum + wait.seconds, 0) / 60),
      thousandChars: per1000(calls.reduce((sum, call) => sum + call.chars, 0) / 1000),
      failures: per1000(calls.filter((call) => call.failed).length),
    } satisfies Rates,
    sections,
  };
}

function print(found: ReturnType<typeof report>, since: string, until: string, same: string, before?: Review): string {
  const was = (now: number, then?: number) => `${now}${then === undefined ? "" : ` (was ${then})`}`;
  const { minutes, thousandChars, failures } = found.rates;
  const lines = [
    `${found.sessions} sessions, ${found.calls} calls, ${since} to ${until}`,
    `Per 1000 calls: ${was(minutes, before?.rates.minutes)} min waited, ${was(thousandChars, before?.rates.thousandChars)}k characters read, ${was(failures, before?.rates.failures)} failed`,
  ];
  if (before?.note) lines.push(`The last review went after: ${before.note}`);
  lines.push("Rows: total | per 1000 calls | calls | sessions | costliest one (session, UTC time)");
  for (const { title, by, rows } of found.sections) {
    const then = before?.costs[title] ?? {};
    const gone = Object.keys(then).filter((name) => !rows.some((row) => row.name === name));
    if (!rows.length && !gone.length) continue;
    lines.push("", title);
    for (const row of rows)
      lines.push(
        `  ${row.name}: ${[row[by], was(row.per1000, then[row.name]), row.calls, row.sessions, row.example].join(" | ")}`,
      );
    if (gone.length)
      lines.push(`  No longer among the top ${ROWS}: ${gone.map((name) => `${name} (was ${then[name]})`).join("; ")}`);
  }
  lines.push("", `When the review is done: ${same}--apply --until ${until} --note "<what it went after>"`);
  return lines.join("\n");
}

function filesSince(root: string, project: string, since: number): { path: string; session: string }[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((folder) => folder.toLowerCase().includes(project.toLowerCase()))
    .flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".jsonl"))
        .map((file) => {
          const parts = file.replaceAll("\\", "/").split("/");
          // A subagent's file sits in its session's folder, and its work is part of what that session cost.
          return { path: join(root, folder, file), session: (parts[0] as string).replace(/\.jsonl$/, "") };
        }),
    )
    .filter(({ path }) => statSync(path).mtimeMs >= since);
}

export function main(argv: string[], home = homedir(), now = Date.now()): { code: number; out: string } {
  let values: Record<string, string | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        project: { type: "string", default: "" },
        "min-sessions": { type: "string", default: "0" },
        days: { type: "string" },
        until: { type: "string" },
        note: { type: "string" },
        apply: { type: "boolean" },
        json: { type: "boolean" },
        help: { type: "boolean" },
      },
    }));
  } catch (error) {
    return { code: 2, out: `${(error as Error).message}. Run with --help for usage.` };
  }
  if (values.help) return { code: 0, out: HELP };
  const least = Number(values["min-sessions"]);
  const days = Number(values.days ?? 3);
  const until = values.until === undefined ? now : Date.parse(String(values.until));
  if (!(least >= 0) || !(days > 0)) return { code: 2, out: "--min-sessions and --days take a number." };
  if (Number.isNaN(until)) return { code: 2, out: "--until takes the time a report printed." };
  if (values.apply && (!values.until || !values.note))
    return {
      code: 2,
      out: "--apply needs the --until its report printed, and a --note of what the review went after.",
    };

  const project = String(values.project);
  const record = join(home, ".agents", "command-reviews.json");
  const reviews: Record<string, Review> = existsSync(record) ? JSON.parse(readFileSync(record, "utf8")) : {};
  const before = reviews[project];
  const since = before && values.days === undefined ? Date.parse(before.at) : until - days * DAY_MS;
  const files = filesSince(join(home, ".claude", "projects"), project, since);
  const seen = new Map<string, string>();
  const calls: Call[] = [];
  // Oldest first, so a continued session's copied calls count for the session that made them.
  files.sort((a, b) => statSync(a.path).birthtimeMs - statSync(b.path).birthtimeMs);
  for (const { path, session } of files) calls.push(...callsIn(linesOf(path), session, since, until, seen));
  const found = report(calls, seen.values());
  const same = [project && `--project ${project} `, values.days && `--days ${values.days} `].filter(Boolean).join("");
  const [from, to] = [new Date(since).toISOString(), new Date(until).toISOString()];
  if (values.apply) {
    const costs = Object.fromEntries(
      found.sections.map(({ title, rows }) => [title, Object.fromEntries(rows.map((row) => [row.name, row.per1000]))]),
    );
    mkdirSync(dirname(record), { recursive: true });
    reviews[project] = { at: to, note: String(values.note), rates: found.rates, costs };
    writeFileSync(record, `${JSON.stringify(reviews, null, 2)}\n`);
    return { code: 0, out: `Recorded. The next review starts at ${to}.` };
  }
  if (found.sessions < least)
    return { code: 0, out: `Nothing to review: ${found.sessions} new sessions, and a review needs ${least}.` };
  return {
    code: 0,
    out: values.json ? JSON.stringify({ from, to, before, ...found }) : print(found, from, to, same, before),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { code, out } = main(process.argv.slice(2));
  (code ? console.error : console.log)(out);
  process.exitCode = code;
}
