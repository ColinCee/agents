import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "vitest";
import { chooseModels } from "./choose-subagent-model.ts";
import { newFolder, run as runInstall, write } from "./throwaway-home.ts";

const NOW = Date.parse("2026-12-24T16:50:00Z");
const LATER = "2026-12-27T00:00:00Z";
const window = (id: string, usedPercent: number, resetsAt = LATER) => ({ id, usedPercent, resetsAt });
const snapshot = (slugs: string[], windows: object[], checkedAt = "2026-12-24T16:47:00Z") => ({
  enabled: true,
  models: slugs.map((slug) => ({ slug })),
  usageLimits: { checkedAt, windows },
});
const claude = (session: number, week: number, ...rest: [string?]) =>
  snapshot(
    ["claude-opus-5-5", "claude-opus-5-6", "claude-sonnet-5-6", "claude-sonnet-5"],
    [window("five_hour", session), window("seven_day", week), window("seven_day_fable", 100)],
    ...rest,
  );
const codex = (week: number, resetsAt = LATER) =>
  snapshot(["gpt-6.3-astra", "gpt-6-sol", "gpt-6.2-sol"], [window("primary", week, resetsAt)]);
const antigravity = (week: number) =>
  snapshot(["gemini-4-neon", "gemini-helium"], [window("gemini-weekly", week), window("3p-weekly", 0)]);
const order = (...args: Parameters<typeof chooseModels>) =>
  chooseModels(...args).map((c) => `${c.model} ${c.percentLeft}`);

test("ranks by the fullest window that covers the model, on each subscription's newest version", () => {
  const all = { claudeAgent: claude(80, 11), codex: codex(40), antigravity: antigravity(91) };
  expect(order("build", all, NOW)).toEqual(["gpt-6.3-astra 60", "claude-opus-5-6 20", "gemini-4-neon 9"]);
  expect(order("search", all, NOW)).toEqual(["gpt-6.2-sol 60", "claude-sonnet-5-6 20", "gemini-helium 9"]);
});

test("never offers Gemini for a review", () => {
  const all = { claudeAgent: claude(80, 11), codex: codex(97), antigravity: antigravity(0) };
  expect(order("review", all, NOW)).toEqual(["claude-sonnet-5-6 20", "gpt-6.2-sol 3"]);
});

test("leaves out a subscription that is used up or turned off", () => {
  const off = { ...antigravity(0), enabled: false };
  expect(order("build", { claudeAgent: claude(3, 14), codex: codex(99.6), antigravity: off }, NOW)).toEqual([
    "claude-opus-5-6 86",
  ]);
});

test("leaves out a subscription that was used up when last read, however old or partly unreadable the reading", () => {
  const old = snapshot(["gpt-6.2-sol"], [window("primary", 100)], "2026-12-24T12:00:00Z");
  const partly = snapshot(["claude-sonnet-5-6"], [{ id: "five_hour" }, window("seven_day", 100)]);
  const sonnet = snapshot(["claude-sonnet-5-6"], [window("five_hour", 0), window("seven_day_sonnet", 100)]);
  expect(order("review", { claudeAgent: partly, codex: old }, NOW)).toEqual([]);
  expect(order("review", { claudeAgent: sonnet }, NOW)).toEqual([]);
});

test("leaves out a subscription that is signed out or failing", () => {
  const signedOut = { ...claude(0, 0), auth: { status: "unauthenticated" } };
  expect(order("review", { claudeAgent: signedOut, codex: { ...codex(0), status: "error" } }, NOW)).toEqual([]);
});

test("counts a window whose reset has passed as unused", () => {
  const all = { claudeAgent: claude(3, 14), codex: codex(100, "2026-12-24T16:49:00Z") };
  expect(order("review", all, NOW)).toEqual(["gpt-6.2-sol 100", "claude-sonnet-5-6 86"]);
});

test("puts a subscription with old, missing or unrecognised figures last", () => {
  const old = claude(0, 0, "2026-12-24T12:00:00Z");
  expect(order("review", { claudeAgent: old, codex: codex(97) }, NOW)).toEqual([
    "gpt-6.2-sol 3",
    "claude-sonnet-5-6 null",
  ]);
  const renamed = snapshot(["gpt-6.2-sol"], [window("weekly-v2", 0)]);
  const none = { ...claude(0, 0), usageLimits: undefined };
  expect(order("review", { claudeAgent: none, codex: renamed }, NOW)).toEqual([
    "claude-sonnet-5-6 null",
    "gpt-6.2-sol null",
  ]);
});

test("the installed copy reads T3 Code's files, and works where there are none", () => {
  const home = newFolder();
  expect(runInstall(home, ["--apply"]).status).toBe(0);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [join(home, ".agents", "choose-subagent-model.mjs"), ...args], {
      encoding: "utf8",
      env: { ...process.env, HOME: home, USERPROFILE: home },
      windowsHide: true,
    });
  expect(run("review")).toMatchObject({ status: 0, stdout: expect.stringContaining("your own subscription") });
  expect(run("cook").status).toBe(2);
  write(join(home, ".t3", "caches", "codex.json"), "{}");
  expect(run("review")).toMatchObject({ status: 0, stdout: expect.stringContaining("your own subscription") });
  const fresh = codex(40, new Date(Date.now() + 60_000).toISOString());
  fresh.usageLimits.checkedAt = new Date().toISOString();
  write(join(home, ".t3", "caches", "codex.json"), JSON.stringify(fresh));
  expect(run("review").stdout).toContain("codex gpt-6.2-sol reasoningEffort=medium  60% left");
  fresh.enabled = false;
  write(join(home, ".t3", "caches", "codex.json"), JSON.stringify(fresh));
  expect(run("review").status).toBe(1);
});
