import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { main, programs } from "./command-costs.mjs";

const NOW = Date.parse("2026-01-10T12:00:00Z");
let home: string;
let next = 0;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "command-costs-"));
});
afterEach(() => rmSync(home, { recursive: true }));

const at = (start: string, seconds = 0) => new Date(Date.parse(start) + seconds * 1000).toISOString();
const entry = (time: string, block: unknown, id?: string) =>
  JSON.stringify({ timestamp: time, message: { id, content: [block] } });

interface Fake {
  content?: unknown;
  failed?: boolean;
  start?: string;
  batch?: string;
  name?: string;
}
function call(command: string, seconds: number, fake: Fake = {}) {
  const { content = "ok", failed = false, start = "2026-01-10T10:00:00.000Z", batch, name = "Bash" } = fake;
  const id = `t${next++}`;
  return [
    entry(start, { type: "tool_use", id, name, input: { command } }, batch),
    entry(at(start, seconds), { type: "tool_result", tool_use_id: id, content, is_error: failed }),
  ];
}
const five = (fake?: Fake) => Array.from({ length: 5 }, () => call("ls", 60, fake)).flat();

function session(path: string, lines: string[]) {
  const file = join(home, ".claude", "projects", path);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `${lines.join("\n")}\n{"cut off`);
}

const run = (...args: string[]) => main(args, home, NOW).out;
const rows = (title: string, ...args: string[]) =>
  JSON.parse(run("--json", ...args)).sections.find((section: { title: string }) => section.title.startsWith(title))
    .rows;

test("names what a command runs, not its data", () => {
  expect(programs('cd "a b" && X=1 mise run check 2>&1 | tail -5')).toEqual(["mise run check", "tail"]);
  expect(programs("cat > a.py <<'E'\nimport os; rm -rf x\nE\npython a.py")).toEqual(["cat", "python"]);
  expect(programs("timeout 300 gh pr checks 5 --watch; wait")).toEqual(["gh pr checks"]);
  expect(programs("git -C repo log --oneline; gh pr view 5")).toEqual(["git repo", "gh pr view"]);
  expect(programs("until grep -q x log; do sleep 5; done")).toEqual(["grep", "sleep"]);
  expect(programs("for i in $(seq 1 10); do if [ $i -ge 5 ]; then break; fi; sleep 5; done")).toEqual(["sleep"]);
});

test("ranks by time, blames the slow program and not its filter, and counts a subagent with its session", () => {
  session("-game/one.jsonl", [
    ...call("make all | tail -3; node x", 100),
    ...call("ls", 1),
    ...call("rg a", 1),
    ...call("ls", 1),
  ]);
  session("-game/one/subagents/agent-1.jsonl", call("find / -name secrets", 119));
  expect(rows("Slowest").slice(0, 3)).toMatchObject([
    { name: "find", seconds: 119 },
    { name: "make", seconds: 50, calls: 1 },
    { name: "node", seconds: 50 },
  ]);
  expect(rows("Whole-disk")).toMatchObject([{ calls: 1 }]);
  expect(rows("Waits near")).toMatchObject([{ name: "find" }]);
  expect(run()).toContain("1 sessions, 5 calls");
});

test("calls sent together count their wait once, against the slow one", () => {
  const batch = "m1";
  const quick = Array.from({ length: 5 }, () => call("a.gd", 100, { batch, name: "Read" })).flat();
  session("-game/one.jsonl", [...quick, ...call("git status", 100, { batch }), ...call("make all", 100, { batch })]);
  expect(rows("Slowest")).toMatchObject([{ name: "make", seconds: 100, calls: 1 }]);
});

test("a wait for a subagent is not blamed on the commands sent with it", () => {
  const batch = "m1";
  const sent = [...call("", 900, { batch, name: "Agent" }), ...call("git commit -m x; make all", 900, { batch })];
  session("-game/one.jsonl", [...sent, ...five()]);
  expect(rows("Waits near")).toMatchObject([{ name: "Agent", seconds: 900 }]);
});

test.each([
  ["runs in the background", 900, { content: "Async agent launched successfully." }],
  ["was refused", 900, { failed: true }],
  ["came back long before", 30, {}],
])("a subagent that %s does not take the whole wait", (_, seconds, fake) => {
  const agent = call("", seconds, { ...fake, batch: "m1", name: "Agent" });
  session("-game/one.jsonl", [...agent, ...call("make all", 900, { batch: "m1" }), ...five()]);
  expect(rows("Waits near")).toMatchObject([{ seconds: 450 }, { seconds: 450 }]);
});

test("the gap before an ended session resumes is not a wait", () => {
  const content = "[Tool call interrupted: the session ended before this call's result was recorded]";
  session("-game/one.jsonl", [...call("make all", 7200, { content, failed: true }), ...five()]);
  expect(rows("Slowest")).toMatchObject([
    { name: "ls", seconds: 300 },
    { name: "make", seconds: 0 },
  ]);
});

test("a hook-refused command is not blamed for a slow call sent beside it", () => {
  const batch = "m1";
  const refused = call("git commit -m x", 200, {
    batch,
    failed: true,
    content: 'PreToolUse:Bash hook error: [node "h"]: Commit only the paths you changed',
  });
  session("-game/one.jsonl", [...refused, ...call("make all", 200, { batch }), ...five()]);
  expect(rows("Waits near")).toMatchObject([{ name: "make", seconds: 200 }]);
});

test("a call copied into a continued session counts once, and refusals group by reason", () => {
  const refused = (n: number) =>
    call("git commit -m x", 1, { content: `PreToolUse:Bash hook error: [node "h"]: Name paths ${n}`, failed: true });
  const lines = [1, 2, 3, 4, 5].flatMap(refused);
  session("-game/one.jsonl", lines);
  session("-game/two.jsonl", lines);
  expect(run()).toContain("1 sessions, 5 calls");
  expect(rows("Why calls failed")).toMatchObject([{ calls: 5, name: "refused: Name paths N" }]);
});

test("waits for enough sessions of the project, then compares with what the last review recorded", () => {
  session("-game/one.jsonl", five());
  session("-other/two.jsonl", five());
  const game = ["--project", "game"];
  expect(run(...game, "--min-sessions", "2")).toContain("Nothing to review: 1 new");
  expect(run(...game, "--apply", "--until", "2026-01-10T11:00:00Z", "--note", "ls, in #5")).toContain("Recorded");
  expect(run(...game, "--min-sessions", "1")).toContain("Nothing to review: 0 new");
  session(
    "-game/three.jsonl",
    Array.from({ length: 5 }, () => call("make", 30, { start: "2026-01-10T11:30:00Z" })).flat(),
  );
  const next = run(...game);
  expect(next).toContain("500 (was 1000) min waited");
  expect(next).toContain("--project game --apply --until 2026-01-10T12:00:00.000Z");
  expect(next).toContain("The last review went after: ls, in #5");
  expect(next).toContain("No longer among the top 10: ls (was 60000)");
  expect(run(...game, "--days", "1")).toContain("2 sessions, 10 calls");
});

test("a call that straddles two reviews, or ends while one is written, is in exactly one", () => {
  session("-game/one.jsonl", [...five(), ...call("make", 600, { start: "2026-01-10T10:55:00Z" })]);
  const until = ["--until", "2026-01-10T11:00:00Z"];
  expect(run(...until)).toContain("1 sessions, 5 calls");
  run("--apply", ...until, "--note", "x");
  expect(rows("Slowest")).toMatchObject([{ name: "make", seconds: 600, calls: 1 }]);
});

test("counts pictures, and a long call that is all a session did since", () => {
  const image = call("shot.PNG", 1, { name: "Read", content: [{ type: "image" }] });
  session("-game/one.jsonl", [...five({ start: "2026-01-01T10:00:00Z" }), ...image]);
  expect(rows("Most read files")).toMatchObject([{ name: "pictures", thousandChars: 6 }]);
  expect(run()).toContain("1 sessions, 1 calls");
});

test("reads lines longer than one chunk, whole", () => {
  session("-game/one.jsonl", [...five(), ...call("cat big", 1, { content: "é".repeat(1_500_000) })]);
  expect(rows("Most output from commands")[0]).toMatchObject({ name: "cat", thousandChars: 1500 });
});

test("refuses unknown flags, numbers that are none and a record without its time or note", () => {
  for (const args of [["--nope"], ["--days", "x"], ["--until", "x"], ["--apply"], ["--apply", "--until", "2026-01-10"]])
    expect(main(args, home).code, args.join(" ")).toBe(2);
});
