import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";

const TOOL = resolve(import.meta.dirname, "..", "tools", "install-home.ts");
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

// homedir() reads HOME on macOS and Linux and USERPROFILE on Windows; set both to an empty folder. CI is set so no
// test fetches the skills other repos hold.
function install(home: string, ...args: string[]): void {
  execFileSync(process.execPath, ["--import", "tsx", TOOL, ...args], {
    env: { ...process.env, HOME: home, USERPROFILE: home, CI: "true" },
    stdio: "pipe",
    windowsHide: true,
  });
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

test("removes retired trials, problems.md, rule-groups.mjs, asd-ste100, and find-skills", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  mkdirSync(join(home, ".claude", "trials"), { recursive: true });
  writeFileSync(join(home, ".claude", "trials", "ended.md"), "## On\nOld.\n");
  writeFileSync(join(home, ".claude", "problems.md"), "# Old\n");
  mkdirSync(join(home, ".claude", "hooks"), { recursive: true });
  writeFileSync(join(home, ".claude", "hooks", "rule-groups.mjs"), "// old\n");
  mkdirSync(join(home, ".claude", "skills", "asd-ste100"), { recursive: true });
  writeFileSync(join(home, ".claude", "skills", "asd-ste100", "SKILL.md"), "old\n");
  mkdirSync(join(home, ".agents", "skills", "find-skills"), { recursive: true });
  writeFileSync(join(home, ".agents", "skills", "find-skills", "SKILL.md"), "old\n");
  install(home, "--apply");
  expect(existsSync(join(home, ".claude", "trials"))).toBe(false);
  expect(existsSync(join(home, ".claude", "problems.md"))).toBe(false);
  expect(existsSync(join(home, ".claude", "hooks", "rule-groups.mjs"))).toBe(false);
  expect(existsSync(join(home, ".claude", "skills", "asd-ste100"))).toBe(false);
  expect(existsSync(join(home, ".agents", "skills", "find-skills"))).toBe(false);
  install(home);
});

test("installs every skill, and reports an installed copy that was edited by hand", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  install(home, "--apply");
  const repoSkills = resolve(import.meta.dirname, "..", ".agents", "skills");
  expect(readdirSync(join(home, ".claude", "skills")).sort()).toEqual(readdirSync(repoSkills).sort());
  const skill = join(home, ".claude", "skills", "shipping-prs", "SKILL.md");
  expect(readFileSync(skill, "utf8")).toBe(
    readFileSync(resolve(import.meta.dirname, "..", ".agents", "skills", "shipping-prs", "SKILL.md"), "utf8"),
  );
  writeFileSync(skill, "a fix made in the installed copy\n");
  expect(() => install(home)).toThrow(); // exit 1: something differs
  install(home, "--apply");
  install(home);
});

test("Codex discovers the complete shared skills from any project, even after a reinstall", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const root = join(home, ".agents", "skills");
  const source = resolve(import.meta.dirname, "..", ".agents", "skills");
  install(home, "--apply");
  expect(readdirSync(root).sort()).toEqual(readdirSync(source).sort());
  for (const file of readdirSync(source, { recursive: true, encoding: "utf8" })) {
    if (file.split(/[\\/]/).includes("evals") || !lstatSync(join(source, file)).isFile()) continue;
    expect(readFileSync(join(root, file))).toEqual(readFileSync(join(source, file)));
  }
  const edited = join(root, "shipping-prs", "SKILL.md");
  writeFileSync(edited, "edited");
  expect(() => install(home)).toThrow();
  expect(readFileSync(edited, "utf8")).toBe("edited");
  install(home, "--apply");
  expect(readFileSync(edited)).toEqual(readFileSync(join(source, "shipping-prs", "SKILL.md")));
  install(home);
});

test("leaves a same-name skill from another source intact", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const folder = join(home, ".agents", "skills", "shipping-prs");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "SKILL.md");
  writeFileSync(file, "unmanaged");
  expect(() => install(home, "--apply")).toThrow(/another source/);
  expect(readFileSync(file, "utf8")).toBe("unmanaged");
  expect(existsSync(join(home, ".agents", "installed-skills.json"))).toBe(false);
});

test("a later install from another source overrides the old ownership list", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  install(home, "--apply");
  const agentRoot = join(home, ".agents");
  const skill = join(agentRoot, "skills", "shipping-prs", "SKILL.md");
  writeFileSync(skill, "new source");
  writeFileSync(join(agentRoot, ".skill-lock.json"), JSON.stringify({ skills: { "shipping-prs": { source: "x/y" } } }));
  expect(() => install(home, "--apply")).toThrow(/another source/);
  expect(readFileSync(skill, "utf8")).toBe("new source");
});

test("removes a retired shared skill only from its own install list", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const root = join(home, ".agents", "skills");
  mkdirSync(join(root, "retired"), { recursive: true });
  writeFileSync(join(root, "retired", "SKILL.md"), "old");
  for (const name of ["reused", "find-skills"]) {
    mkdirSync(join(root, name), { recursive: true });
    writeFileSync(join(root, name, "SKILL.md"), "other source");
  }
  writeFileSync(join(home, ".agents", "installed-skills.json"), '["retired", "reused", "find-skills"]');
  writeFileSync(
    join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({
      skills: { reused: { source: "x/y" }, "find-skills": { source: "x/y" } },
    }),
  );
  install(home, "--apply");
  expect(existsSync(join(root, "retired"))).toBe(false);
  for (const name of ["reused", "find-skills"]) {
    expect(readFileSync(join(root, name, "SKILL.md"), "utf8")).toBe("other source");
  }
  expect(readdirSync(join(home, ".agents", "skills-replaced"))[0]).toMatch(/^retired\./);
  install(home);
});

test("removes a skill it installed that has left the repo, keeping a copy, and leaves other skills alone", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const skills = join(home, ".claude", "skills");
  for (const name of ["old-listed", "old-locked", "someone-elses"]) {
    mkdirSync(join(skills, name), { recursive: true });
    writeFileSync(join(skills, name, "SKILL.md"), `${name}\n`);
  }
  mkdirSync(join(home, ".claude", "hooks"), { recursive: true });
  // "." and a case-only spelling of a live skill must never remove anything else.
  writeFileSync(join(home, ".claude", "hooks", "installed-skills.json"), '["old-listed", ".", "..", "Shipping-PRs"]');
  mkdirSync(join(home, ".agents"));
  writeFileSync(
    join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({ skills: { "old-locked": { source: "ColinCee/agents" }, "someone-elses": { source: "x/y" } } }),
  );
  expect(() => install(home)).toThrow(); // exit 1: two would be removed
  expect(existsSync(join(skills, "old-listed"))).toBe(true);
  install(home, "--apply");
  expect(existsSync(join(skills, "old-listed"))).toBe(false);
  expect(existsSync(join(skills, "old-locked"))).toBe(false);
  expect(existsSync(join(skills, "someone-elses"))).toBe(true);
  expect(existsSync(join(skills, "shipping-prs", "SKILL.md"))).toBe(true);
  const kept = readdirSync(join(home, ".claude", "skills-replaced"));
  expect(kept.filter((f) => f.startsWith("old-")).length).toBe(2);
  const listed = JSON.parse(readFileSync(join(home, ".claude", "hooks", "installed-skills.json"), "utf8"));
  expect(listed).toContain("shipping-prs");
  expect(listed).not.toContain("old-listed");
  install(home);
});

test("points Antigravity at ~/.claude/skills, keeps other entries, and refreshes active shared skills while retiring old ones", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const skillsJson = join(home, ".gemini", "config", "skills.json");
  mkdirSync(join(home, ".gemini", "config"), { recursive: true });
  // An existing tilde entry with a trailing slash is upgraded in place, never duplicated.
  writeFileSync(skillsJson, JSON.stringify({ entries: [{ path: "~/other-skills" }, { path: "~/.claude/skills/" }] }));
  const agentsSkills = join(home, ".agents", "skills");
  for (const name of ["old-locked", "shipping-prs", "reused-name", "someone-elses"]) {
    mkdirSync(join(agentsSkills, name), { recursive: true });
    writeFileSync(join(agentsSkills, name, "SKILL.md"), `${name}\n`);
  }
  mkdirSync(join(home, ".claude", "hooks"), { recursive: true });
  writeFileSync(join(home, ".claude", "hooks", "installed-skills.json"), '["reused-name"]');
  writeFileSync(
    join(home, ".agents", ".skill-lock.json"),
    JSON.stringify({
      skills: {
        "old-locked": { source: "ColinCee/agents" },
        "shipping-prs": { source: "ColinCee/agents" },
        "reused-name": { source: "x/y" },
        "someone-elses": { source: "x/y" },
      },
    }),
  );
  // Dry-run reports differences without changing skills.json or removing ~/.agents/skills copies.
  expect(() => install(home)).toThrow();
  expect(existsSync(join(agentsSkills, "old-locked"))).toBe(true);
  expect(existsSync(join(agentsSkills, "shipping-prs"))).toBe(true);
  install(home, "--apply");
  const config = JSON.parse(readFileSync(skillsJson, "utf8"));
  expect(config.entries).toEqual([
    { path: "~/other-skills" },
    { path: join(home, ".claude", "skills"), exclude: [".trash", "synced"] },
  ]);
  expect(existsSync(join(agentsSkills, "old-locked"))).toBe(false);
  expect(readFileSync(join(agentsSkills, "shipping-prs", "SKILL.md"))).toEqual(
    readFileSync(join(home, ".claude", "skills", "shipping-prs", "SKILL.md")),
  );
  expect(existsSync(join(agentsSkills, "reused-name"))).toBe(true);
  expect(existsSync(join(agentsSkills, "someone-elses"))).toBe(true);
  const replaced = readdirSync(join(home, ".agents", "skills-replaced"));
  expect(replaced.some((f) => f.startsWith("old-locked."))).toBe(true);
  const kept = join(home, ".agents", "skills-replaced", "shipping-prs");
  const [backup] = readdirSync(kept);
  expect(readFileSync(join(kept, backup ?? ""), "utf8")).toBe("shipping-prs\n");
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

test("leaves out other repos' skills in CI, so a test fetches nothing", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  install(home, "--apply");
  expect(existsSync(join(home, ".claude", "skills", "reaching-homelab-devices"))).toBe(false);
});

// --import takes a URL; a bare Windows path (C:\\...) does not load.
const FAKE_FETCH = pathToFileURL(resolve(import.meta.dirname, "fixtures", "fake-fetch.mjs")).href;
// Like install(), outside CI, with fetch answered by fake-fetch.mjs; returns the exit code.
function installOther(home: string, skill: string | undefined, ...args: string[]): number {
  try {
    execFileSync(process.execPath, ["--import", "tsx", "--import", FAKE_FETCH, TOOL, ...args], {
      env: { ...process.env, HOME: home, USERPROFILE: home, CI: "", FAKE_SKILL: skill ?? "" },
      stdio: "pipe",
      windowsHide: true,
    });
    return 0;
  } catch (e) {
    return (e as { status: number }).status;
  }
}

test("installs another repo's skill, and a failed or wrong download fails the run", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const skill = join(home, ".claude", "skills", "reaching-homelab-devices", "SKILL.md");
  expect(installOther(home, undefined, "--apply")).toBe(1);
  expect(existsSync(skill)).toBe(false);
  expect(installOther(home, "<html>sign in</html>", "--apply")).toBe(1);
  expect(existsSync(skill)).toBe(false);
  const good = "---\nname: reaching-homelab-devices\n---\nbody\n";
  expect(installOther(home, good, "--apply")).toBe(0);
  expect(readFileSync(skill, "utf8")).toBe(good);
  expect(installOther(home, good)).toBe(0);
});

// Windows without Developer Mode cannot make links; CI on Linux covers it.
test.skipIf(process.platform === "win32")("replaces a linked skill folder without writing through it", () => {
  const home = mkdtempSync(join(tmpdir(), "install-home-"));
  const store = join(home, ".agents", "skills", "reaching-homelab-devices");
  mkdirSync(store, { recursive: true });
  writeFileSync(join(store, "SKILL.md"), "the other installer's copy\n");
  mkdirSync(join(home, ".claude", "skills"), { recursive: true });
  symlinkSync(store, join(home, ".claude", "skills", "reaching-homelab-devices"));
  const good = "---\nname: reaching-homelab-devices\n---\nbody\n";
  expect(installOther(home, good, "--apply")).toBe(0);
  expect(readFileSync(join(store, "SKILL.md"), "utf8")).toBe("the other installer's copy\n");
  expect(lstatSync(join(home, ".claude", "skills", "reaching-homelab-devices")).isSymbolicLink()).toBe(false);
  expect(readFileSync(join(home, ".claude", "skills", "reaching-homelab-devices", "SKILL.md"), "utf8")).toBe(good);
});
