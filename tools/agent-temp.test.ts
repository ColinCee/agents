import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { newFolder, run, write } from "./throwaway-home.ts";

const read = (...path: string[]) => JSON.parse(readFileSync(join(...path), "utf8"));

test("gives Claude Code and Codex the temp folder and keeps their other variables", () => {
  const home = newFolder();
  const temp = join(newFolder(), "agents");
  write(join(home, ".claude", "settings.json"), JSON.stringify({ env: { MINE: "1", TEMP: "old" } }));
  write(join(home, ".codex", "environment.json"), JSON.stringify({ MINE: "1" }));
  expect(run(home, [], { AGENTS_TEMP: temp }).out).toContain("would have Codex use");
  expect(existsSync(temp)).toBe(false);
  expect(run(home, ["--apply"], { AGENTS_TEMP: temp }).status).toBe(0);
  expect(existsSync(temp)).toBe(true);
  expect(read(home, ".claude", "settings.json").env).toEqual({
    MINE: "1",
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    PYTHONUTF8: "1",
  });
  expect(read(home, ".codex", "environment.json")).toEqual({
    MINE: "1",
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    PYTHONUTF8: "1",
  });
  expect(run(home, [], { AGENTS_TEMP: temp }).status).toBe(0);
});

test("leaves the temp folder alone with --cloud and without a Dev Drive", () => {
  for (const [args, temp] of [
    [["--apply", "--cloud"], join(newFolder(), "agents")],
    [["--apply"], ""],
  ] as const) {
    const home = newFolder();
    expect(run(home, [...args], { AGENTS_TEMP: temp }).status).toBe(0);
    expect(read(home, ".claude", "settings.json").env).toBeUndefined();
    expect(existsSync(join(home, ".codex", "environment.json"))).toBe(false);
    expect(existsSync(temp)).toBe(false);
  }
});
