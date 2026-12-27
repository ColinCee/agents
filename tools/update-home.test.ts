import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { commit, homelabRepo, newFolder, run, write } from "./throwaway-home.ts";

const TOOL = stripTypeScriptTypes(readFileSync(resolve(import.meta.dirname, "update-home.ts"), "utf8"));
// Stands in for this repository: its installer notes each run, and fails while the file `broken` is committed.
const INSTALLER = `import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const repo = join(import.meta.dirname, "..");
if (existsSync(join(repo, "broken"))) { console.error("no such rule"); process.exit(2); }
appendFileSync(join(homedir(), "installs.txt"), readFileSync(join(repo, "rules.md"), "utf8"));
`;

function machine() {
  const [home, agents, homelab] = [newFolder(), newFolder(), homelabRepo()];
  const change = (repo: string, file: string, text: string) => {
    write(join(repo, file), text);
    commit(repo);
    execFileSync("git", ["-C", repo, "branch", "-M", "main"], { windowsHide: true });
  };
  write(join(agents, "tools", "install-home.ts"), INSTALLER);
  change(agents, "rules.md", "one\n");
  const env = { ...process.env, HOME: home, USERPROFILE: home, AGENTS_REPO: agents, AGENTS_HOMELAB_REPO: homelab };
  // Where install-home puts it: away from the repository, so it must not need anything from there.
  const tool = join(home, ".agents", "updates", "update-home.mjs");
  write(tool, TOOL);
  const update = (...args: string[]) =>
    spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", env, windowsHide: true }).status;
  const installs = () =>
    existsSync(join(home, "installs.txt")) ? readFileSync(join(home, "installs.txt"), "utf8") : "";
  const state = () => JSON.parse(readFileSync(join(home, ".agents", "updates", "state.json"), "utf8"));
  return { home, agents, homelab, change, update, installs, state };
}

test("installs once for each change on either main, and only with --apply", () => {
  const { agents, homelab, change, update, installs } = machine();
  expect(update()).toBe(1);
  expect(installs()).toBe("");
  expect([update("--apply"), update("--apply"), update()]).toEqual([0, 0, 0]);
  expect(installs()).toBe("one\n");
  change(agents, "rules.md", "two\n");
  expect([update("--apply"), update("--apply")]).toEqual([0, 0]);
  expect(installs()).toBe("one\ntwo\n");
  change(homelab, "x.md", "x");
  expect(update("--apply")).toBe(0);
  expect(installs()).toBe("one\ntwo\ntwo\n");
});

test("only a successful scheduled check clears the watcher's marker, even when nothing changed", () => {
  const { home, agents, change, update } = machine();
  const waiting = join(home, ".agents", "updates", "waiting");
  write(waiting, "");
  expect(update("--apply")).toBe(0);
  expect(existsSync(waiting)).toBe(false);
  write(waiting, "");
  expect(update()).toBe(0);
  expect(existsSync(waiting)).toBe(true);
  expect(update("--apply")).toBe(0);
  expect(existsSync(waiting)).toBe(false);
  change(agents, "broken", "x");
  write(waiting, "");
  expect(update("--apply")).toBe(2);
  expect(existsSync(waiting)).toBe(true);
});

test("a failed install says why, is tried again, and clears once it works", () => {
  const { home, agents, change, update, installs, state } = machine();
  expect(update("--apply")).toBe(0);
  change(agents, "broken", "x");
  expect([update("--apply"), update("--apply")]).toEqual([2, 2]);
  expect(state().failed).toContain("no such rule");
  // A stray edit in the clone must not block the update that mends it.
  writeFileSync(join(home, ".agents", "updates", "agents", "rules.md"), "edited");
  execFileSync("git", ["-C", agents, "rm", "-q", "broken"], { windowsHide: true });
  change(agents, "rules.md", "mended\n");
  expect(update("--apply")).toBe(0);
  expect(installs()).toBe("one\nmended\n");
  expect(state().failed).toBeUndefined();
});

test("leaves the work to an update already running, unless that one was stopped", () => {
  const { home, update, installs } = machine();
  const lock = join(home, ".agents", "updates", "running");
  write(lock, "1");
  expect(update("--apply")).toBe(0);
  expect(installs()).toBe("");
  const anHourAgo = Date.now() / 1000 - 3600;
  utimesSync(lock, anHourAgo, anHourAgo);
  expect(update("--apply")).toBe(0);
  expect(installs()).toBe("one\n");
  expect(existsSync(lock)).toBe(false);
});

test("install-home says why updates fail even when it cannot reach the homelab repository", () => {
  const home = newFolder();
  write(join(home, ".agents", "updates", "state.json"), JSON.stringify({ failed: "no network", failedAt: "today" }));
  const { status, out } = run(home, [], { AGENTS_HOMELAB_REPO: join(home, "nowhere") });
  expect(status).toBe(2);
  expect(out).toContain("FAILING since today: no network");
});
