// The skills install-home installs: this repository's and three of the homelab repository's, copied to ~/.agents/skills
// and linked from ~/.claude/skills. Only what git tracks is copied, and no package is downloaded to do it.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

export const SHARED_SKILLS = join(homedir(), ".agents", "skills");
export const CLAUDE_SKILLS = join(homedir(), ".claude", "skills");
// Names what is ours: a later install removes a skill that has left its repository, and the hook refuses edits to these.
const LIST = join(homedir(), ".agents", "installed-skills.json");
const HOMELAB = process.env.AGENTS_HOMELAB_REPO ?? "https://github.com/ColinCee/homelab.git";
const HOMELAB_SKILLS = ["controlling-home-assistant", "homelab-oncall", "reaching-homelab-devices"];

// Each installed name becomes a folder to delete, so one such as ".." must not get through.
const NAME = /^[a-z0-9][a-z0-9-]*$/;

type Files = Map<string, { data: Buffer; mode?: number }>;

export interface SkillPlan {
  /** What differs, each as "add skill x"; empty when everything matches. */
  changes: string[];
  apply(): void;
}

function git(...args: string[]): string {
  const done = spawnSync("git", args, {
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    timeout: 60_000,
    windowsHide: true,
  });
  if (done.status !== 0) throw new Error(`git ${args[0]} failed: ${done.stderr?.trim() || done.error?.message}`);
  return done.stdout;
}

function trackedSkills(repo: string): Map<string, Files> {
  const skills = new Map<string, Files>();
  for (const path of git("-C", repo, "ls-files", "-z", "--", ".agents/skills").split("\0")) {
    const [name, ...rest] = path.split("/").slice(2);
    if (!name || !rest.length) continue;
    // Skipping it would read as a skill that has left the repository, and remove the installed one.
    if (!existsSync(join(repo, path)))
      throw new Error(`${join(repo, path)} is missing; restore it or commit its removal`);
    const files: Files = skills.get(name) ?? new Map();
    files.set(rest.join("/"), { data: readFileSync(join(repo, path)), mode: statSync(join(repo, path)).mode });
    skills.set(name, files);
  }
  for (const [name, files] of skills) if (!files.has("SKILL.md")) skills.delete(name);
  return skills;
}

function homelabSkills(): Map<string, Files> {
  const temp = mkdtempSync(join(tmpdir(), "homelab-skills-"));
  try {
    // As committed, whatever line endings this machine's git is set to write.
    git("clone", "--quiet", "--depth", "1", "--config", "core.autocrlf=false", HOMELAB, temp);
    const all = trackedSkills(temp);
    return new Map(
      HOMELAB_SKILLS.map((name) => {
        const files = all.get(name);
        if (!files) throw new Error(`${HOMELAB} has no skill ${name}`);
        return [name, files];
      }),
    );
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

function installedFiles(dir: string): Files {
  if (!existsSync(dir)) return new Map();
  return new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [relative(dir, path).replaceAll("\\", "/"), { data: readFileSync(path) }]),
  );
}

/** What the skills CLI installed from these repositories, for the first install by this script instead. */
function installedBySkillsCli(): string[] {
  const state = process.env.XDG_STATE_HOME;
  const lock = state ? join(state, "skills", ".skill-lock.json") : join(homedir(), ".agents", ".skill-lock.json");
  if (!existsSync(lock)) return [];
  const { skills = {} } = JSON.parse(readFileSync(lock, "utf8")) as { skills?: Record<string, { source?: string }> };
  return Object.keys(skills).filter(
    (name) => NAME.test(name) && /^ColinCee\/(agents|homelab)$/.test(skills[name]?.source ?? ""),
  );
}

function installedNames(): string[] {
  if (!existsSync(LIST)) return installedBySkillsCli();
  const names: unknown = JSON.parse(readFileSync(LIST, "utf8"));
  if (!Array.isArray(names) || !names.every((n) => typeof n === "string" && NAME.test(n)))
    throw new Error(`${LIST} is not a list of skill names`);
  return names;
}

const isThere = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

function linked(name: string): boolean {
  const [link, target] = [join(CLAUDE_SKILLS, name), join(SHARED_SKILLS, name)];
  return existsSync(link) && existsSync(target) && realpathSync(link) === realpathSync(target);
}

/** Move what is in the way beside its skills folder, where no agent loads it, and say where it went. */
function moveAside(path: string): string {
  const stamp = new Date().toISOString().replace(/\D/g, "");
  const aside = join(dirname(dirname(path)), "skills-replaced", `${relative(dirname(path), path)}.${stamp}`);
  mkdirSync(dirname(aside), { recursive: true });
  renameSync(path, aside);
  return aside;
}

function replace(name: string, files: Files, ours: boolean): void {
  const target = join(SHARED_SKILLS, name);
  const old = isThere(target) ? moveAside(target) : undefined;
  try {
    for (const [file, { data, mode }] of files) {
      mkdirSync(dirname(join(target, file)), { recursive: true });
      writeFileSync(join(target, file), data, { mode });
    }
  } catch (e) {
    rmSync(target, { recursive: true, force: true });
    if (old) renameSync(old, target);
    throw e;
  }
  if (old && ours) {
    rmSync(old, { recursive: true, force: true, maxRetries: 3 });
    if (!readdirSync(dirname(old)).length) rmdirSync(dirname(old));
  } else if (old) console.log(`kept ${old}, which this repository did not install`);
}

/** Remove a skill of ours, and its link only: a real folder there, or a link elsewhere, is the user's. */
function remove(name: string): void {
  const [link, target] = [join(CLAUDE_SKILLS, name), join(SHARED_SKILLS, name)];
  if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink())
    if (linked(name) || resolve(CLAUDE_SKILLS, readlinkSync(link)) === target) rmSync(link);
  rmSync(target, { recursive: true, force: true, maxRetries: 3 });
}

function link(name: string): void {
  // Already so when ~/.claude/skills is itself a link to ~/.agents/skills; a link there would point at itself.
  if (linked(name)) return;
  const path = join(CLAUDE_SKILLS, name);
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(path);
  else if (isThere(path)) console.log(`kept ${moveAside(path)}, which was in the way of a link`);
  mkdirSync(CLAUDE_SKILLS, { recursive: true });
  // A junction needs no Developer Mode on Windows; elsewhere the type is ignored.
  symlinkSync(join(SHARED_SKILLS, name), path, "junction");
}

/** Compare the skills in the repositories with those installed. Fetches first, so a failure changes nothing. */
export function planSkills(repo: string): SkillPlan {
  const want = new Map([...trackedSkills(repo), ...homelabSkills()]);
  const before = installedNames();
  const names = [...want.keys()].sort();
  const gone = before.filter((name) => !want.has(name));
  const changed = new Map<string, string[]>();
  for (const [name, files] of want) {
    const now = installedFiles(join(SHARED_SKILLS, name));
    const differ = [...new Set([...now.keys(), ...files.keys()])].filter((file) => {
      const [a, b] = [now.get(file), files.get(file)];
      return !a || !b || !a.data.equals(b.data);
    });
    if (differ.length) changed.set(name, differ);
  }
  const unlinked = names.filter((name) => !linked(name));
  const listed = existsSync(LIST) && JSON.stringify([...before].sort()) === JSON.stringify(names);
  return {
    changes: [
      ...gone.map((name) => `remove skill ${name}`),
      ...[...changed].map(([name, files]) =>
        isThere(join(SHARED_SKILLS, name)) ? `change skill ${name}: ${files.join(", ")}` : `add skill ${name}`,
      ),
      ...unlinked.map((name) => `link skill ${name} for Claude Code`),
      ...(listed ? [] : [`update ${LIST}`]),
    ],
    apply() {
      for (const name of gone) remove(name);
      for (const name of changed.keys()) replace(name, want.get(name) as Files, before.includes(name));
      // All of them: replacing a skill that was itself a link breaks a link that agreed with it before.
      for (const name of names) link(name);
      if (!listed) {
        mkdirSync(dirname(LIST), { recursive: true });
        writeFileSync(LIST, `${JSON.stringify(names, null, 2)}\n`);
      }
    },
  };
}
