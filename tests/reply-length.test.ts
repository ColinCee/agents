import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
// @ts-expect-error: a plain .mjs hook, as installed, with no types
import { closingWords } from "../home/hooks/reply-length.mjs";

const said = (text: string) => ({ type: "user", turnOrigin: "human", message: { content: text } });
const wrote = (...content: object[]) => ({ type: "assistant", message: { content } });
const text = (words: number) => ({ type: "text", text: Array(words).fill("word").join(" ") });
const call = (name: string) => ({ type: "tool_use", name, input: {} });

test("counts the reply after the turn's last working call, past tool results and calls that only show or track", () => {
  const turn = [
    said("old question"),
    wrote(text(400)),
    said("fix it"),
    wrote(text(30)),
    wrote(call("Bash")),
    { type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } },
    wrote(text(120)),
    wrote(call("mcp__ccd_turn__update_plan")),
    wrote(text(60)),
    wrote(call("mcp__ccd_session__wrap_up")),
  ];
  expect(closingWords(turn)).toBe(180);
  expect(closingWords([...turn.slice(0, -1), wrote(call("Bash")), wrote(text(10))])).toBe(10);
  expect(closingWords([said("hi")])).toBe(0);
});

test("tells an agent in the trial's On half that its last reply ran long, and says nothing otherwise", () => {
  const dir = mkdtempSync(join(tmpdir(), "reply-length-"));
  const transcript = join(dir, "t.jsonl");
  const run = (words: number, session: string) => {
    writeFileSync(transcript, [said("q"), wrote(text(words))].map((e) => JSON.stringify(e)).join("\n"));
    const input = { hook_event_name: "UserPromptSubmit", session_id: session, cwd: dir, transcript_path: transcript };
    return spawnSync("node", [resolve(import.meta.dirname, "..", "home", "hooks", "reply-length.mjs")], {
      input: JSON.stringify(input),
      encoding: "utf8",
    }).stdout;
  };
  expect(JSON.parse(run(200, "s1")).hookSpecificOutput.additionalContext).toContain("200 words");
  expect(run(140, "s1")).toBe("");
});

test("counts Antigravity closing replies, injects via PreInvocation, and skips mid-turn, wakeup or subagent calls", () => {
  const dir = mkdtempSync(join(tmpdir(), "reply-length-agy-"));
  const transcript = join(dir, "transcript.jsonl");
  const user = (content: string) => ({ source: "USER_EXPLICIT", type: "USER_INPUT", content });
  const plan = (content: string, tool_calls?: { name: string }[]) => ({
    source: "MODEL",
    type: "PLANNER_RESPONSE",
    content,
    ...(tool_calls ? { tool_calls } : {}),
  });
  const words = (n: number) => Array(n).fill("word").join(" ");
  const entries = [
    user("old"),
    plan(words(300)),
    user("next"),
    plan("working", [{ name: "run_command" }]),
    plan(words(160), [{ name: "ask_question" }]),
    plan("", [{ name: "update_steps" }]),
  ];
  expect(closingWords(entries)).toBe(160);
  expect(closingWords([...entries, plan("", [{ name: "read_file" }])])).toBe(0);
  // Subagent transcripts have no USER_INPUT and must not trigger reminders.
  expect(closingWords([{ source: "SYSTEM", type: "SYSTEM_MESSAGE", content: "brief" }, plan(words(200))])).toBe(0);

  const run = (lines: object[]) => {
    writeFileSync(transcript, lines.map((e) => JSON.stringify(e)).join("\n"));
    const input = { conversationId: "c1", transcriptPath: transcript, invocationNum: 1 };
    return JSON.parse(
      spawnSync("node", [resolve(import.meta.dirname, "..", "home", "hooks", "reply-length.mjs")], {
        input: JSON.stringify(input),
        encoding: "utf8",
      }).stdout,
    );
  };
  const long = run([user("q"), plan(words(180), [{ name: "ask_question" }]), user("follow-up")]);
  expect(long.injectSteps[0].systemMessage.systemMessage).toContain("180 words");
  expect(run([user("q"), plan(words(100)), user("follow-up")])).toEqual({});
  // Mid-turn (no trailing USER_INPUT), wakeup SYSTEM_MESSAGE, or already-warned turns stay silent.
  expect(run([user("q"), plan(words(180), [{ name: "update_steps" }])])).toEqual({});
  expect(run([user("q"), plan(words(180)), { source: "SYSTEM", type: "SYSTEM_MESSAGE", content: "wakeup" }])).toEqual(
    {},
  );
  expect(
    run([
      user("q"),
      plan(words(180)),
      user("follow-up"),
      { source: "SYSTEM", type: "SYSTEM_MESSAGE", content: "Your last closing reply to the user was 180 words" },
    ]),
  ).toEqual({});
});
