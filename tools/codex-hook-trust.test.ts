import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { codexRunsHook } from "./codex-hook-trust.ts";
import { newFolder, run, write } from "./throwaway-home.ts";

afterEach(() => vi.unstubAllEnvs());

test("has Codex trust our hook and no other, and again once its entry changes", () => {
  const home = newFolder();
  const hooksJson = join(home, ".codex", "hooks.json");
  const other = { matcher: "Bash", hooks: [{ type: "command", command: "echo hi" }] };
  // Our command after a tool call, or for other tools only, refuses nothing, so its trust must not count.
  const command = `node "${join(home, ".claude", "hooks", "require-skill.mjs").replaceAll("\\", "/")}" --codex`;
  const late = { matcher: "^(Bash|apply_patch)$", hooks: [{ type: "command", command, timeout: 60 }] };
  write(hooksJson, JSON.stringify({ hooks: { PostToolUse: [late], PreToolUse: [other] } }));
  expect(run(home, []).out).toContain("would have Codex trust the hook");
  expect(run(home, ["--apply"]).out).toContain("Codex now runs the hook");
  const trusted = () => Object.keys(JSON.parse(readFileSync(join(home, ".codex", "trust.json"), "utf8")));
  expect(trusted()).toEqual(["PreToolUse:1"]);
  expect(run(home, []).status).toBe(0);

  const config = JSON.parse(readFileSync(hooksJson, "utf8"));
  config.hooks.PreToolUse[1].matcher = "^Bash$";
  config.hooks.PreToolUse.push({ ...late, matcher: "^read_file$" });
  write(hooksJson, JSON.stringify(config));
  expect(run(home, []).status).toBe(1);
  expect(run(home, ["--apply"]).status).toBe(0);
  expect(trusted()).toEqual(["PreToolUse:1"]);
  expect(run(home, []).status).toBe(0);
});

test("fails loudly when Codex does not take the trust or cannot be asked", () => {
  const refused = run(newFolder(), ["--apply"], { CODEX_FAKE: "refuses" });
  expect(refused.status).toBe(2);
  expect(refused.out).toContain("check it in /hooks");
  const home = newFolder();
  const elsewhere = run(home, ["--apply"], { CODEX_FAKE: "elsewhere" });
  expect(elsewhere.status).toBe(2);
  expect(elsewhere.out).toContain("does not list the hook");
  expect(existsSync(join(home, ".codex", "trust.json"))).toBe(false);
  const broken = run(newFolder(), ["--apply"], { CODEX_FAKE: "broken" });
  expect(broken.status).toBe(2);
  expect(broken.out).toContain("could not ask Codex");
});

test("says nothing is there when Codex is not installed", async () => {
  vi.stubEnv("AGENTS_CODEX", "");
  vi.stubEnv("PATH", newFolder());
  expect(await codexRunsHook({ command: "node x", matcher: "Bash" })).toBeUndefined();
});
