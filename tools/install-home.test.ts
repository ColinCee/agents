import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { hiddenNodeVbs, scheduledTaskMatches } from "./install-home.js";
import { run } from "./throwaway-home.ts";

const HOME = resolve(import.meta.dirname, "..", "home");
const SHARED = readFileSync(join(HOME, "AGENTS.md"), "utf8");
const LOCAL = readFileSync(join(HOME, "local.md"), "utf8");
const CLAUDE = readFileSync(join(HOME, "claude.md"), "utf8");
const ANTIGRAVITY = readFileSync(join(HOME, "antigravity.md"), "utf8");
const RULES = `${SHARED}${LOCAL}`;
const RULES_MAX_LINES = 200;

test("the rules stay under the line limit", () => {
  expect(`${RULES}${CLAUDE}`.split("\n").length).toBeLessThanOrEqual(RULES_MAX_LINES);
  expect(`${RULES}${ANTIGRAVITY}`.split("\n").length).toBeLessThanOrEqual(RULES_MAX_LINES);
});

function install(home: string, ...args: string[]): void {
  const { status, out } = run(home, args);
  if (status !== 0) throw Object.assign(new Error(out), { status });
}

test("installs the rules and a CLAUDE.md that imports them", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  install(home, "--apply");
  expect(readFileSync(join(home, ".claude", "AGENTS.md"), "utf8")).toBe(`${RULES}${CLAUDE}`);
  expect(readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
  expect(readFileSync(join(home, ".codex", "AGENTS.md"), "utf8")).toBe(RULES);
  expect(readFileSync(join(home, ".gemini", "AGENTS.md"), "utf8")).toBe(`${RULES}${ANTIGRAVITY}`);
  install(home); // exits 0 only when everything matches
});

test("--cloud leaves out local.md", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  install(home, "--apply", "--cloud");
  expect(readFileSync(join(home, ".claude", "AGENTS.md"), "utf8")).toBe(`${SHARED}${CLAUDE}`);
  expect(readFileSync(join(home, ".codex", "AGENTS.md"), "utf8")).toBe(SHARED);
  expect(readFileSync(join(home, ".gemini", "AGENTS.md"), "utf8")).toBe(`${SHARED}${ANTIGRAVITY}`);
  install(home, "--cloud");
  install(home, "--unattended");
});

test("removes retired trials, problems.md, rule-groups.mjs and the old skill list", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  mkdirSync(join(home, ".claude", "trials"), { recursive: true });
  writeFileSync(join(home, ".claude", "trials", "ended.md"), "## On\nOld.\n");
  writeFileSync(join(home, ".claude", "problems.md"), "# Old\n");
  mkdirSync(join(home, ".claude", "hooks"), { recursive: true });
  writeFileSync(join(home, ".claude", "hooks", "rule-groups.mjs"), "// old\n");
  writeFileSync(join(home, ".claude", "hooks", "installed-skills.json"), "[]");
  install(home, "--apply");
  expect(existsSync(join(home, ".claude", "trials"))).toBe(false);
  expect(existsSync(join(home, ".claude", "problems.md"))).toBe(false);
  expect(existsSync(join(home, ".claude", "hooks", "rule-groups.mjs"))).toBe(false);
  expect(existsSync(join(home, ".claude", "hooks", "installed-skills.json"))).toBe(false);
  install(home);
});

test("points Antigravity at ~/.agents/skills in place of ~/.claude/skills, and keeps other entries", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const skillsJson = join(home, ".gemini", "config", "skills.json");
  mkdirSync(join(home, ".gemini", "config"), { recursive: true });
  // A tilde spelling with a trailing slash is still the same folder.
  const old = { path: "~/.claude/skills/", exclude: [".trash", "synced"] };
  writeFileSync(skillsJson, JSON.stringify({ entries: [{ path: "~/other-skills" }, old] }));
  expect(() => install(home)).toThrow();
  expect(JSON.parse(readFileSync(skillsJson, "utf8")).entries).toEqual([{ path: "~/other-skills" }, old]);
  install(home, "--apply");
  expect(JSON.parse(readFileSync(skillsJson, "utf8")).entries).toEqual([
    { path: "~/other-skills" },
    { path: join(home, ".agents", "skills") },
  ]);
  install(home);
});

test("exits 2 and leaves invalid or non-object skills.json untouched", () => {
  for (const bad of ["{not json", "[]"]) {
    const home = mkdtempSync(join(tmpdir(), "install-home-"));
    const skillsJson = join(home, ".gemini", "config", "skills.json");
    mkdirSync(join(home, ".gemini", "config"), { recursive: true });
    writeFileSync(skillsJson, bad);
    let status: number | undefined;
    try {
      install(home, "--apply");
    } catch (e) {
      status = (e as { status?: number }).status;
    }
    expect(status).toBe(2);
    expect(readFileSync(skillsJson, "utf8")).toBe(bad);
  }
});

test("wires Antigravity hooks into hooks.json, keeps other hooks, and exits 2 on invalid JSON", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const hooksJson = join(home, ".gemini", "config", "hooks.json");
  mkdirSync(join(home, ".gemini", "config"), { recursive: true });
  const custom = { PostToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: "echo hi" }] }] };
  writeFileSync(
    hooksJson,
    JSON.stringify({
      custom,
      "reply-length": { PreInvocation: [{ type: "command", command: "node reply-length.mjs" }] },
    }),
  );
  install(home, "--apply");
  const hooks = JSON.parse(readFileSync(hooksJson, "utf8"));
  expect(hooks.custom).toEqual(custom);
  expect(hooks["require-skill"].PreToolUse[0].hooks[0].command).toContain("require-skill.mjs");
  expect(hooks["compact-nudge"]).toBeUndefined();
  expect(existsSync(join(home, ".claude", "hooks", "compact-nudge.mjs"))).toBe(false);
  expect(hooks["reply-length"]).toBeUndefined();
  install(home);

  for (const bad of ["{not json", "[]"]) {
    writeFileSync(hooksJson, bad);
    let status: number | undefined;
    try {
      install(home, "--apply");
    } catch (e) {
      status = (e as { status?: number }).status;
    }
    expect(status).toBe(2);
    expect(readFileSync(hooksJson, "utf8")).toBe(bad);
  }
});

test("adds the hook to Codex's hooks.json once, keeps other hooks, and exits 2 on invalid JSON", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const hooksJson = join(home, ".codex", "hooks.json");
  mkdirSync(join(home, ".codex"));
  const other = { matcher: "Bash", hooks: [{ type: "command", command: "echo hi" }] };
  writeFileSync(hooksJson, JSON.stringify({ hooks: { PreToolUse: [other], Stop: [other] } }));
  install(home, "--apply");
  install(home); // exits 0 only when everything matches
  const { hooks } = JSON.parse(readFileSync(hooksJson, "utf8"));
  expect(hooks.Stop).toEqual([other]);
  expect(hooks.PreToolUse).toHaveLength(2);
  expect(hooks.PreToolUse[0]).toEqual(other);
  expect(hooks.PreToolUse[1].hooks[0].command).toMatch(/require-skill\.mjs" --codex$/);

  hooks.PreToolUse.reverse();
  writeFileSync(hooksJson, JSON.stringify({ hooks }));
  install(home, "--apply");
  // Codex ties its trust in a hook to the hook's position, so ours stays where it is.
  expect(JSON.parse(readFileSync(hooksJson, "utf8")).hooks).toEqual(hooks);

  writeFileSync(hooksJson, "{not json");
  expect(() => install(home, "--apply")).toThrow();
  expect(readFileSync(hooksJson, "utf8")).toBe("{not json");
});

test("refuses to install while Claude Code has every hook turned off", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const settings = join(home, ".claude", "settings.json");
  mkdirSync(join(home, ".claude"));
  writeFileSync(settings, '{"disableAllHooks":true}');
  const { status, out } = run(home, ["--apply"]);
  expect(status).toBe(2);
  expect(out).toContain("disableAllHooks");
  expect(readFileSync(settings, "utf8")).toBe('{"disableAllHooks":true}');
});

test("adds the hook to settings.json, turns app memory off and keeps every other setting and hook", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  mkdirSync(join(home, ".claude", "hooks"), { recursive: true });
  const staleHook = join(home, ".claude", "hooks", "reply-length.mjs");
  writeFileSync(staleHook, "// stale\n");
  const other = { matcher: "Read", hooks: [{ type: "command", command: "node other.mjs" }] };
  const retired = { hooks: [{ type: "command", command: 'node "/x/.claude/hooks/reply-length.mjs"' }] };
  writeFileSync(
    join(home, ".claude", "settings.json"),
    JSON.stringify({
      autoMemoryEnabled: true,
      model: "x",
      hooks: { PreToolUse: [other], Stop: [], UserPromptSubmit: [retired] },
    }),
  );
  install(home, "--apply");
  const settings = JSON.parse(readFileSync(join(home, ".claude", "settings.json"), "utf8"));
  expect(settings.model).toBe("x");
  expect(settings.autoMemoryEnabled).toBe(false);
  expect(settings.attribution).toEqual({ commit: "", pr: "", sessionUrl: false });
  expect(settings.hooks.Stop).toEqual([]);
  expect(settings.hooks.UserPromptSubmit).toBeUndefined();
  expect(existsSync(staleHook)).toBe(false);
  expect(settings.hooks.PreToolUse[0]).toEqual(other);
  expect(settings.hooks.PreToolUse[1].hooks[0].command).toContain("require-skill.mjs");
  install(home); // a second install finds it already there
  install(home, "--apply");
  expect(JSON.parse(readFileSync(join(home, ".claude", "settings.json"), "utf8")).hooks.PreToolUse).toHaveLength(2);
});

// Windows without Developer Mode cannot make links; CI on Linux covers it.
test.skipIf(process.platform === "win32")("replaces a CLAUDE.md link without writing through it", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  mkdirSync(join(home, ".claude"));
  writeFileSync(join(home, ".claude", "AGENTS.md"), `${RULES}${CLAUDE}`);
  symlinkSync("AGENTS.md", join(home, ".claude", "CLAUDE.md"));
  install(home, "--apply");
  expect(readFileSync(join(home, ".claude", "AGENTS.md"), "utf8")).toBe(`${RULES}${CLAUDE}`);
  expect(lstatSync(join(home, ".claude", "CLAUDE.md")).isSymbolicLink()).toBe(false);
  expect(readFileSync(join(home, ".claude", "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
});

test("builds a hidden WSH launcher and matches Windows scheduled task state case-insensitively", () => {
  const vbs = hiddenNodeVbs("C:\\Program Files\\nodejs\\node.exe", "D:\\t3\\t3-codex-cleanup.ts");
  expect(vbs).toContain("https://github.com/pingdotgg/t3code/discussions/62290");
  expect(vbs).toContain(
    'sh.Run("""C:\\Program Files\\nodejs\\node.exe"" ""D:\\t3\\t3-codex-cleanup.ts"" --apply", 0, True)',
  );

  const want = {
    execute: "C:\\Windows\\System32\\wscript.exe",
    arguments: '//B //Nologo "D:\\t3\\run-hidden.vbs"',
    description: "Temporary workaround",
  };
  expect(scheduledTaskMatches({ exists: false }, want)).toBe(false);
  expect(
    scheduledTaskMatches(
      {
        exists: true,
        execute: "c:\\windows\\system32\\wscript.exe",
        arguments: '//b //nologo "d:\\t3\\run-hidden.vbs"',
        description: "Temporary workaround",
      },
      want,
    ),
  ).toBe(true);
  expect(
    scheduledTaskMatches({ exists: true, execute: want.execute, arguments: want.arguments, description: "" }, want),
  ).toBe(false);
});

test.skipIf(process.platform !== "win32")(
  "installs the temporary Windows T3-to-Codex cleanup when ~/.t3/userdata exists, retires archive.py, and skips on --cloud",
  () => {
    const home = mkdtempSync(join(tmpdir(), "install-home-"));
    mkdirSync(join(home, ".t3", "userdata"), { recursive: true });
    const cleanupDir = join(home, "AppData", "Local", "T3CodexArchive");
    mkdirSync(join(cleanupDir, "__pycache__"), { recursive: true });
    writeFileSync(join(cleanupDir, "archive.py"), "# old\n");

    // --cloud skips the local Windows cleanup even if ~/.t3/userdata exists.
    install(home, "--apply", "--cloud");
    expect(existsSync(join(cleanupDir, "t3-codex-cleanup.ts"))).toBe(false);
    expect(existsSync(join(cleanupDir, "archive.py"))).toBe(true);

    install(home, "--apply");
    expect(existsSync(join(cleanupDir, "archive.py"))).toBe(false);
    expect(existsSync(join(cleanupDir, "__pycache__"))).toBe(false);
    expect(readFileSync(join(cleanupDir, "t3-codex-cleanup.ts"), "utf8")).toBe(
      readFileSync(resolve(import.meta.dirname, "t3-codex-cleanup.ts"), "utf8"),
    );
    expect(readFileSync(join(cleanupDir, "run-hidden.vbs"), "utf8")).toContain("t3-codex-cleanup.ts");
    install(home);
  },
);
