import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { commit, homelabRepo, newFolder, run, write } from "./throwaway-home.ts";

const OURS = readdirSync(resolve(import.meta.dirname, "..", ".agents", "skills"));
const HOMELAB = ["controlling-home-assistant", "homelab-oncall", "reaching-homelab-devices"];
const read = (...path: string[]) => readFileSync(join(...path), "utf8");

test("installs this repository's skills and the three from homelab, linked for Claude Code", () => {
  const home = newFolder();
  const before = run(home, []);
  expect(before.status).toBe(1);
  expect(before.out).toContain("would add skill fixing-bugs");
  expect(existsSync(join(home, ".agents"))).toBe(false);

  expect(run(home, ["--apply"]).status).toBe(0);
  const all = [...OURS, ...HOMELAB].sort();
  expect(readdirSync(join(home, ".agents", "skills")).sort()).toEqual(all);
  expect(JSON.parse(read(home, ".agents", "installed-skills.json"))).toEqual(all);
  expect(read(home, ".claude", "skills", "homelab-oncall", "references", "alerts.md")).toBe("Alerts.\n");
  for (const name of all)
    expect(realpathSync(join(home, ".claude", "skills", name))).toBe(
      realpathSync(join(home, ".agents", "skills", name)),
    );
  expect(run(home, []).status).toBe(0);
});

test("updates a changed skill, removes one that has left its repository, and leaves the user's own alone", () => {
  const home = newFolder();
  const homelab = homelabRepo();
  const env = { AGENTS_HOMELAB_REPO: homelab };
  const shared = join(home, ".agents", "skills");
  run(home, ["--apply"], env);
  write(join(shared, "retired", "SKILL.md"), "old");
  write(join(shared, "my-own", "SKILL.md"), "mine");
  write(join(home, ".claude", "skills", "my-other", "SKILL.md"), "mine");
  const list = join(home, ".agents", "installed-skills.json");
  write(list, JSON.stringify([...JSON.parse(read(list)), "retired"]));
  write(join(shared, "homelab-oncall", "left-behind.md"), "no longer in the repository");
  write(join(homelab, ".agents", "skills", "homelab-oncall", "SKILL.md"), "new");
  commit(homelab);

  const report = run(home, [], env);
  expect(report.out).toContain("would remove skill retired");
  expect(report.out).toMatch(/would change skill homelab-oncall: .*SKILL\.md/);
  expect(read(shared, "homelab-oncall", "SKILL.md")).not.toBe("new");

  expect(run(home, ["--apply"], env).status).toBe(0);
  expect(read(home, ".claude", "skills", "homelab-oncall", "SKILL.md")).toBe("new");
  expect(existsSync(join(shared, "homelab-oncall", "left-behind.md"))).toBe(false);
  expect(existsSync(join(shared, "retired"))).toBe(false);
  expect(read(shared, "my-own", "SKILL.md")).toBe("mine");
  expect(read(home, ".claude", "skills", "my-other", "SKILL.md")).toBe("mine");
  expect(existsSync(join(home, ".agents", "skills-replaced"))).toBe(false);
  expect(run(home, [], env).status).toBe(0);
});

test("keeps a copy of a folder it did not install before taking its name", () => {
  const home = newFolder();
  write(join(home, ".agents", "skills", "fixing-bugs", "SKILL.md"), "mine");
  write(join(home, ".claude", "skills", "placing-code", "SKILL.md"), "mine too");
  expect(run(home, ["--apply"]).status).toBe(0);
  for (const [root, name, text] of [
    [".agents", "fixing-bugs", "mine"],
    [".claude", "placing-code", "mine too"],
  ] as const) {
    const kept = readdirSync(join(home, root, "skills-replaced"));
    expect(kept).toHaveLength(1);
    expect(read(home, root, "skills-replaced", kept[0] as string, "SKILL.md")).toBe(text);
    expect(read(home, ".claude", "skills", name, "SKILL.md")).toContain(`name: ${name}`);
  }
});

test("removing a skill leaves what the user put in its place for Claude Code", () => {
  const home = newFolder();
  write(join(home, ".agents", "installed-skills.json"), '["retired"]');
  write(join(home, ".agents", "skills", "retired", "SKILL.md"), "old");
  write(join(home, ".claude", "skills", "retired", "personal.md"), "mine");
  expect(run(home, ["--apply"]).status).toBe(0);
  expect(existsSync(join(home, ".agents", "skills", "retired"))).toBe(false);
  expect(read(home, ".claude", "skills", "retired", "personal.md")).toBe("mine");
});

test.each([
  ["", ".agents/.skill-lock.json"],
  ["state", "state/skills/.skill-lock.json"],
])(
  "takes over from the skills CLI, whose lock is in %j, and removes only what these repositories dropped",
  (state, lock) => {
    const home = newFolder();
    const env = { XDG_STATE_HOME: state && join(home, state) };
    const [shared, claude] = [join(home, ".agents", "skills"), join(home, ".claude", "skills")];
    const skills = {
      retired: { source: "ColinCee/agents" },
      "fixing-bugs": { source: "ColinCee/agents" },
      private: { source: "ColinCee/another" },
      theirs: { source: "someone/else" },
    };
    mkdirSync(claude, { recursive: true });
    for (const name of Object.keys(skills)) {
      write(join(shared, name, "SKILL.md"), "old");
      symlinkSync(join(shared, name), join(claude, name), "junction");
    }
    write(join(home, lock), JSON.stringify({ skills }));
    expect(run(home, [], env).out).toContain("would remove skill retired");
    expect(run(home, ["--apply"], env).status).toBe(0);
    expect(readdirSync(shared)).not.toContain("retired");
    expect(readdirSync(claude)).not.toContain("retired");
    for (const name of ["private", "theirs"]) expect(read(claude, name, "SKILL.md")).toBe("old");
    expect(read(claude, "fixing-bugs", "SKILL.md")).toContain("name: fixing-bugs");
    expect(existsSync(join(home, ".agents", "skills-replaced"))).toBe(false);
    expect(run(home, [], env).status).toBe(0);
  },
);

test("handles links the user made: keeps one of a removed skill's name, repairs one a new copy breaks", () => {
  const home = newFolder();
  const [shared, claude] = [join(home, ".agents", "skills"), join(home, ".claude", "skills")];
  write(join(home, ".agents", "installed-skills.json"), '["retired"]');
  write(join(shared, "retired", "SKILL.md"), "old");
  write(join(home, "mine", "SKILL.md"), "mine");
  mkdirSync(claude, { recursive: true });
  symlinkSync(join(home, "offline"), join(claude, "retired"), "junction");
  for (const root of [shared, claude]) symlinkSync(join(home, "mine"), join(root, "fixing-bugs"), "junction");
  expect(run(home, ["--apply"]).status).toBe(0);
  expect(readdirSync(claude)).toContain("retired");
  expect(read(claude, "fixing-bugs", "SKILL.md")).toContain("name: fixing-bugs");
  expect(read(home, "mine", "SKILL.md")).toBe("mine");
  expect(run(home, []).status).toBe(0);
});

test("installs when ~/.claude/skills is itself a link to ~/.agents/skills", () => {
  const home = newFolder();
  mkdirSync(join(home, ".agents", "skills"), { recursive: true });
  mkdirSync(join(home, ".claude"));
  symlinkSync(join(home, ".agents", "skills"), join(home, ".claude", "skills"), "junction");
  expect(run(home, ["--apply"]).status).toBe(0);
  expect(read(home, ".claude", "skills", "fixing-bugs", "SKILL.md")).toContain("name: fixing-bugs");
  expect(run(home, []).status).toBe(0);
});

test("stops at a skill file missing from the checkout, in place of removing the installed skill", () => {
  const checkout = newFolder();
  for (const part of [".agents", "home", "tools"])
    cpSync(resolve(import.meta.dirname, "..", part), join(checkout, part), { recursive: true });
  commit(checkout);
  rmSync(join(checkout, ".agents", "skills", "fixing-bugs", "SKILL.md"));
  const home = newFolder();
  const done = run(home, ["--apply"], {}, join(checkout, "tools", "install-home.ts"));
  expect(done.status).toBe(2);
  expect(done.out).toContain("restore it or commit its removal");
  expect(readdirSync(home)).toEqual([]);
});

test("changes nothing when homelab cannot be fetched or lacks a skill", () => {
  const home = newFolder();
  const empty = newFolder();
  write(join(empty, "README.md"), "no skills");
  commit(empty);
  for (const AGENTS_HOMELAB_REPO of [join(home, "nowhere"), empty]) {
    const done = run(home, ["--apply"], { AGENTS_HOMELAB_REPO });
    expect(done.status).toBe(2);
    expect(done.out).toContain("nothing was changed");
    expect(readdirSync(home)).toEqual([]);
  }
});

test("refuses a list whose names could delete something else", () => {
  const home = newFolder();
  mkdirSync(join(home, ".agents", "skills", "my-own"), { recursive: true });
  for (const bad of ['[".."]', '[""]', '["a/../.."]', "{}", "not json"]) {
    write(join(home, ".agents", "installed-skills.json"), bad);
    expect(run(home, ["--apply"]).status, bad).toBe(2);
  }
  expect(existsSync(join(home, ".agents", "skills", "my-own"))).toBe(true);
});
