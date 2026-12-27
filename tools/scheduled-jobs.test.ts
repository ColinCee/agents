import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
  hiddenNodeVbs,
  lastingNode,
  launchAgent,
  launchAgentMatches,
  sameLaunchAgent,
  scheduledTaskMatches,
  startLaunchAgent,
  watchUpdatesMac,
  watchUpdatesVbs,
} from "./scheduled-jobs.ts";
import { newFolder } from "./throwaway-home.ts";

vi.mock("node:child_process", async (original) => {
  const child = await original<typeof import("node:child_process")>();
  return { ...child, spawnSync: vi.fn(child.spawnSync) };
});

test("a hand install can repair a Mac still running the old Node after the plist changed", async () => {
  const home = newFolder();
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  try {
    const label = "agents.update-home";
    const node = "/installs/node/global/bin/node";
    const plist = launchAgent(label, [node, "update.mjs"], 10);
    await startLaunchAgent(label, plist, true);
    for (const program of ["/installs/node/26/bin/node", node]) {
      vi.mocked(spawnSync).mockReturnValueOnce({
        status: 0,
        stdout: `\tprogram = ${program}\n`,
        stderr: "",
        pid: 1,
        signal: null,
        output: [],
      });
      expect(launchAgentMatches(label, plist, true, node)).toBe(program === node);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

test.skipIf(process.platform !== "win32" && process.platform !== "darwin")(
  "the native job warns after missed updates without Node, but gives a waking machine a fresh interval",
  () => {
    const folder = newFolder();
    const marker = join(folder, "waiting for updates");
    const script = join(folder, "watch.vbs");
    writeFileSync(script, watchUpdatesVbs(marker).replace(/CreateObject.*\.Popup .*/, 'WScript.Echo "warn"'));
    const [file, ...args] =
      process.platform === "win32"
        ? ["cscript.exe", "//Nologo", script]
        : watchUpdatesMac(marker).map((arg) => arg.replace(/display alert .*/, 'return "warn"'));
    const check = () => {
      const result = spawnSync(file as string, args, { encoding: "utf8", windowsHide: true, timeout: 5000 });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    expect(check()).toBe("");
    const now = Date.now() / 1000;
    utimesSync(marker, now, now - 30 * 60);
    expect(check()).toBe("warn");
    expect(check()).toBe("");
    utimesSync(marker, now, now - 8 * 3600);
    expect(check()).toBe("");
    utimesSync(marker, now, now - 8 * 3600);
    expect(check()).toBe("warn");
  },
);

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
  mkdirSync(join(installs, "global"));
  writeFileSync(join(installs, "global", "node"), "");
  const scheduled = lastingNode(node);
  unlinkSync(join(installs, "24", "node"));
  expect(existsSync(scheduled)).toBe(true);
});

test("a launch agent differs by its command or interval, not by the PATH of the shell that wrote it", () => {
  const agent = launchAgent("x", ["/a & b/node", "s.ts"], 10, "/one");
  expect(agent).toContain("<string>/a &amp; b/node</string>");
  expect(sameLaunchAgent(agent, launchAgent("x", ["/a & b/node", "s.ts"], 10, "/two"))).toBe(true);
  expect(sameLaunchAgent(agent, launchAgent("x", ["/other/node", "s.ts"], 10, "/one"))).toBe(false);
  expect(sameLaunchAgent(agent, launchAgent("x", ["/a & b/node", "s.ts"], 5, "/one"))).toBe(false);
});
