import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
// @ts-expect-error: a plain .mjs hook, as installed, with no types
import { evaluateNudge } from "../home/hooks/compact-nudge.mjs";

const HOOK = resolve(import.meta.dirname, "..", "home", "hooks", "compact-nudge.mjs");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "compact-nudge-test-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const planner = (input_tokens: number, cache_read_tokens = 0) => ({
  type: "PLANNER_RESPONSE",
  input_tokens,
  cache_read_tokens,
});

const checkpoint = (step_index: number, input_tokens = 560_000) => ({
  type: "CHECKPOINT",
  step_index,
  input_tokens,
});

function runHook(payload: string, stateDir: string): string {
  return execFileSync(process.execPath, [HOOK], {
    input: payload,
    encoding: "utf8",
    env: { ...process.env, COMPACT_NUDGE_STATE_DIR: stateDir },
    windowsHide: true,
  });
}

test("returns {} below 400k tokens", () => {
  expect(evaluateNudge({ entries: [planner(99_999, 300_000)], conversationKey: "c1", stateDir: dir })).toEqual({});
});

test("emits a zero-token user banner at 400k and once per +100k step", () => {
  const first = evaluateNudge({ entries: [planner(12_400, 400_000)], conversationKey: "c1", stateDir: dir });
  expect(first).toEqual({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: "",
          metadata: {
            user_markdown:
              "> **Context at 412k tokens** — run `/compact` or start a fresh session to avoid slower turns.",
          },
        },
      },
    ],
  });
  expect(evaluateNudge({ entries: [planner(80_000, 400_000)], conversationKey: "c1", stateDir: dir })).toEqual({});
  const next = evaluateNudge({ entries: [planner(5_000, 500_000)], conversationKey: "c1", stateDir: dir });
  expect(next.injectSteps?.[0]?.systemMessage.metadata.user_markdown).toContain("505k tokens");
});

test("resets after a CHECKPOINT even when pre-compaction tokens were high", () => {
  const entries = [planner(450_000), checkpoint(10, 560_000)];
  expect(evaluateNudge({ entries, conversationKey: "c2", stateDir: dir })).toEqual({});
  entries.push(planner(120_000));
  expect(evaluateNudge({ entries, conversationKey: "c2", stateDir: dir })).toEqual({});
  entries.push(planner(10_000, 395_000));
  const again = evaluateNudge({ entries, conversationKey: "c2", stateDir: dir });
  expect(again.injectSteps?.[0]?.systemMessage.metadata.user_markdown).toContain("405k tokens");
});

test("runs as a subprocess, deduplicates by state dir, and fails open on bad input", () => {
  const transcript = join(dir, "transcript.jsonl");
  const stateDir = join(dir, "state");
  writeFileSync(transcript, `${JSON.stringify(planner(15_000, 400_000))}\n`);
  const payload = JSON.stringify({ conversationId: "sub-1", transcriptPath: transcript });
  const first = JSON.parse(runHook(payload, stateDir));
  expect(first.injectSteps[0].systemMessage.systemMessage).toBe("");
  expect(first.injectSteps[0].systemMessage.metadata.user_markdown).toContain("415k tokens");
  expect(JSON.parse(runHook(payload, stateDir))).toEqual({});
  expect(JSON.parse(runHook("{bad json", stateDir))).toEqual({});
});
