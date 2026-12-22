import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { check } from "./validate.js";

let root: string;

const SKILL = `---
name: sample
description: Samples things. Use when asked to sample.
license: MIT
compatibility: Requires Node 22 or later.
---

Run \`node scripts/run.mjs\` to sample.
`;
const SCRIPT = `#!/usr/bin/env node
// Samples things.
import { argv } from "node:process";
if (argv.includes("--help")) console.log("help");
`;

function write(path: string, text: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

const NOBODY = { home: "", email: "" };

function errors(own = NOBODY): string[] {
  return check(root, own)
    .found.filter((f) => f.level === "error")
    .map((f) => `${f.where}: ${f.what}`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "validate-"));
  write(join(root, "README.md"), "| [sample](.agents/skills/sample/SKILL.md) | Samples. |");
  write(join(root, ".agents/skills/sample/SKILL.md"), SKILL);
  write(join(root, ".agents/skills/sample/scripts/run.mjs"), SCRIPT);
  write(join(root, "src/skills/sample/scripts/run.mts"), SCRIPT);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a skill that keeps the rules passes", () => {
  expect(errors()).toEqual([]);
});

test("a script that prints nothing when run through a linked skill folder is refused", () => {
  const compares = `// Samples things.
import { pathToFileURL } from "node:url";
if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log("help");
`;
  write(join(root, ".agents/skills/sample/scripts/run.mjs"), compares);
  expect(errors().join("\n")).toMatch(/run\.mjs: --help printed nothing through a linked skill folder/);
});

test("the validator itself runs through a linked checkout", () => {
  const linked = join(root, "linked-tools");
  symlinkSync(import.meta.dirname, linked, "junction");
  const done = spawnSync(process.execPath, ["--import", "tsx", join(linked, "validate.ts"), "--help"], {
    encoding: "utf8",
    windowsHide: true,
  });
  expect(done.stdout).toContain("--root");
});

test("a Python script is refused", () => {
  write(join(root, ".agents/skills/sample/scripts/old.py"), "print('hi')\n");
  expect(errors().join("\n")).toMatch(/compiled from TypeScript/);
});

test("a shipped script needs its source in src/", () => {
  rmSync(join(root, "src"), { recursive: true });
  expect(errors().join("\n")).toMatch(/has no source at src\/skills\/sample\/scripts\/run\.mts/);
});

test("a script that imports a package is refused", () => {
  const withPackage = SCRIPT.replace('import { argv } from "node:process";', 'import { argv } from "yargs";');
  write(join(root, ".agents/skills/sample/scripts/run.mjs"), withPackage);
  expect(errors().join("\n")).toMatch(/imports yargs/);
});

test("scripts need Node in compatibility", () => {
  write(
    join(root, ".agents/skills/sample/SKILL.md"),
    SKILL.replace("Requires Node 22 or later.", "Requires Python 3.11 or later."),
  );
  expect(errors().join("\n")).toMatch(/must say `Node 22 or later`/);
});

test("a skill missing from the README is reported", () => {
  write(join(root, "README.md"), "nothing here");
  expect(errors().join("\n")).toMatch(/does not list sample/);
});

test("a description that YAML would read as a second mapping is refused", () => {
  write(join(root, ".agents/skills/sample/SKILL.md"), SKILL.replace("Samples things.", "Samples things: quickly."));
  expect(errors().join("\n")).toMatch(/a YAML parser will refuse it/);
});

test("a nested skill folder is refused", () => {
  write(join(root, ".agents/skills/sample/inner/SKILL.md"), SKILL);
  expect(errors().join("\n")).toMatch(/sample\/inner: a skill folder holds only/);
});

test("a stray file under .agents/skills/ is refused", () => {
  write(join(root, ".agents/skills/notes.md"), "notes");
  expect(errors().join("\n")).toMatch(/\.agents\/skills\/notes\.md: only skill folders/);
});

test("a dotfile in a skill folder is allowed", () => {
  write(join(root, ".agents/skills/sample/.gitkeep"), "");
  expect(errors()).toEqual([]);
});

test("TypeScript source in a skill is refused", () => {
  write(join(root, ".agents/skills/sample/references/helper.ts"), "export {};\n");
  expect(errors().join("\n")).toMatch(/helper\.ts: source ships with the skill/);
});

test("a doc or skill referencing an unknown skill is refused", () => {
  write(join(root, "docs/guide.md"), "See (`checking-nothing`) and:\n```\n(`ignored-thing`)\n```\n");
  write(
    join(root, "home/AGENTS.md"),
    "## When you need it\n\n| When | Read |\n|---|---|\n| Sampling | `sample` |\n| Missing | `gone-skill` |\n",
  );
  expect(errors()).toEqual([
    "docs/guide.md: references unknown skill `checking-nothing` (not in .agents/skills/)",
    "home/AGENTS.md: references unknown skill `gone-skill` (not in .agents/skills/)",
  ]);
});

test("a script that writes files needs --apply", () => {
  // Only --help runs here, and it exits before the write.
  const writing = `${SCRIPT}import { writeFileSync } from "node:fs";\nif (argv.includes("--help")) process.exit(0);\nwriteFileSync("out.txt", "x"); // --apply\n`;
  write(join(root, ".agents/skills/sample/scripts/run.mjs"), writing);
  expect(errors().join("\n")).toMatch(/writes files with no --apply flag/);
  write(
    join(root, ".agents/skills/sample/scripts/run.mjs"),
    writing.replace("writeFileSync(", 'if (argv.includes("--apply")) writeFileSync('),
  );
  expect(errors()).toEqual([]);
});

function track(): void {
  spawnSync("git", ["init", "-q"], { cwd: root, windowsHide: true });
  spawnSync("git", ["add", "."], { cwd: root, windowsHide: true });
}

// Built here, so this file holds none of the paths it plants.
const USERS = "Users";
const HOME = "home";

test("a user-folder path in any tracked file is refused, with no home or email known, as in CI", () => {
  const planted = {
    "docs/windows.md": `Logs are in C:\\${USERS}\\Someone\\logs`,
    "src/escaped.json": `{ "log": "c:\\\\${USERS.toLowerCase()}\\\\someone\\\\logs" }`,
    "tests/mac.test.ts": `const log = "/${USERS}/someone/logs";`,
    "docs/git-bash.md": `cd /c/${USERS}/someone/logs`,
    "docs/wsl.md": `cd /mnt/c/${USERS}/someone/logs`,
    ".github/linux.yml": `run: cat /${HOME}/someone/logs`,
  };
  for (const [rel, text] of Object.entries(planted)) write(join(root, rel), `${text}\n`);
  track();
  const found = errors().join("\n");
  for (const rel of Object.keys(planted)) expect(found).toContain(`${rel}: holds a path in a user folder`);
});

test("a folder named home inside something else, or a web route, is not a user folder", () => {
  write(
    join(root, "docs/links.md"),
    `See [rules](../${HOME}/core.md), skills/${HOME}/x, agents-wt/${HOME}/a.md and fetch("/${USERS.toLowerCase()}/1")\n`,
  );
  track();
  expect(errors()).toEqual([]);
});

test("a tracked file holding this machine's home folder or git email is refused", () => {
  write(join(root, "docs/notes.md"), "Logs are in D:\\profile\\Someone\\logs; mail me@example.com\n");
  track();
  expect(errors({ home: "D:\\profile\\someone", email: "" }).join("\n")).toMatch(/docs\/notes\.md: holds this machine/);
  expect(errors({ home: "", email: "Me@example.com" }).join("\n")).toMatch(/docs\/notes\.md: holds this machine/);
  expect(errors({ home: "/root", email: "" })).toEqual([]);
});

test("a rule of more than one sentence or 20 words is refused in home files", () => {
  const words = (n: number) => "word ".repeat(n).trim();
  write(
    join(root, "home/AGENTS.md"),
    `# Rules\n\n| Where | Do |\n|---|---|\n| Testing | ${words(18)} |\n| Long | ${words(20)} |\n\n- Keep it short, e.g. This.\n- ${words(20)}\n`,
  );
  write(join(root, "home/local.md"), "\n# More\n\n* Keep it short. Then stop.\n");
  expect(errors()).toEqual([
    expect.stringMatching(/^home\/AGENTS\.md: "Long: .* is 21 words/),
    expect.stringMatching(/^home\/local\.md: "Keep it short\. Then stop\./),
  ]);
});

test("home/AGENTS.md cannot exceed its total rule cap", () => {
  const bullets = Array.from({ length: 32 }, (_, i) => `- Rule number ${i + 1}.`).join("\n");
  write(join(root, "home/AGENTS.md"), `# Rules\n\n${bullets}\n`);
  expect(errors()).toEqual([expect.stringMatching(/^home\/AGENTS\.md: has 32 rules \(max 31\)/)]);
});
