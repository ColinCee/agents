import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { hiddenNodeVbs, lastingNode, launchAgent, sameLaunchAgent, scheduledTaskMatches } from "./scheduled-jobs.ts";
import { newFolder } from "./throwaway-home.ts";

test("builds a hidden WSH launcher and matches Windows scheduled task state case-insensitively", () => {
  const vbs = hiddenNodeVbs("C:\\Program Files\\nodejs\\node.exe", "D:\\t3\\t3-codex-cleanup.ts", "Why it runs");
  expect(vbs).toContain("' Why it runs");
  expect(vbs).toContain(
    'sh.Run("""C:\\Program Files\\nodejs\\node.exe"" ""D:\\t3\\t3-codex-cleanup.ts"" --apply", 0, True)',
  );

  const want = {
    execute: "C:\\Windows\\System32\\wscript.exe",
    arguments: '//B //Nologo "D:\\t3\\run-hidden.vbs"',
    description: "Temporary workaround",
    everyMinutes: 10,
    limitMinutes: 5,
  };
  expect(scheduledTaskMatches({ exists: false }, want)).toBe(false);
  const now = {
    exists: true,
    execute: "c:\\windows\\system32\\wscript.exe",
    arguments: '//b //nologo "d:\\t3\\run-hidden.vbs"',
    description: "Temporary workaround",
    enabled: true,
    every: "PT10M",
    limit: "PT5M",
  };
  expect(scheduledTaskMatches(now, want)).toBe(true);
  for (const wrong of [{ description: "" }, { enabled: false }, { every: "PT5M" }, { limit: "PT72H" }])
    expect(scheduledTaskMatches({ ...now, ...wrong }, want)).toBe(false);
});

test("keeps a job on a Node path that outlives an upgrade, when there is one", () => {
  const installs = join(newFolder(), "installs", "node");
  const node = join(installs, "24.24.0", "node");
  expect(lastingNode(node)).toBe(node);
  mkdirSync(join(installs, "24"), { recursive: true });
  writeFileSync(join(installs, "24", "node"), "");
  expect(lastingNode(node)).toBe(join(installs, "24", "node"));
});

test("a launch agent differs by its command or interval, not by the PATH of the shell that wrote it", () => {
  const agent = launchAgent("x", ["/a & b/node", "s.ts"], 10, "/one");
  expect(agent).toContain("<string>/a &amp; b/node</string>");
  expect(sameLaunchAgent(agent, launchAgent("x", ["/a & b/node", "s.ts"], 10, "/two"))).toBe(true);
  expect(sameLaunchAgent(agent, launchAgent("x", ["/other/node", "s.ts"], 10, "/one"))).toBe(false);
  expect(sameLaunchAgent(agent, launchAgent("x", ["/a & b/node", "s.ts"], 5, "/one"))).toBe(false);
});
