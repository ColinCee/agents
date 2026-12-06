// Install home/core.md, present.md, local.md and antigravity.md as the user-level instructions of the coding agents on
// this machine, with the hooks and skills.
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HELP = `Install home/core.md, present.md, local.md (no local.md with --cloud) and antigravity.md (Antigravity only) as
every agent's user-level instructions. Reports only unless --apply.

  npm run install-home             # what would change
  npm run install-home -- --apply  # write it
  node tools/install-home.ts --apply --cloud  # no local.md, for a cloud environment's setup script;
                                              # plain Node 22, no npm ci

They are the author's own instructions. Read them before installing them as yours.

With --apply, joins them into ~/.claude/AGENTS.md, ~/.codex/AGENTS.md (Codex) and ~/.gemini/AGENTS.md (Antigravity, plus home/antigravity.md),
copies every skill in skills/ to ~/.claude/skills/ (and downloads the skills kept in other repos, such as
reaching-homelab-devices, except where CI=true; one that does not load is named and the run exits 1), points
~/.gemini/config/skills.json at ~/.claude/skills (keeping any other entries in that file), copies the hooks in
home/hooks/ to ~/.claude/hooks/, home/problems.md to ~/.claude/problems.md, with their entries in ~/.claude/settings.json (where it also turns Claude Code's auto
memory and AI attribution lines off; the rest of the file is kept) and ~/.gemini/config/hooks.json (keeping other hooks), the rule trials in
home/trials/ to ~/.claude/trials/ (Codex and Antigravity do not run rule-groups.mjs, so they get each trial's rule in
their AGENTS.md; an installed trial that has left the repo is removed), and writes ~/.claude/CLAUDE.md as one line, @AGENTS.md: Claude Code reads only CLAUDE.md at user level, and
the import pulls AGENTS.md in. Any file it replaces is first kept as <name>.<date-time>.bak beside it; a skill it
installed that has left the repo is removed from ~/.claude/skills/, and old npx skills copies of this repo's skills are
removed from ~/.agents/skills/, kept first in skills-replaced/ beside them. Copies, not links: Windows without
Developer Mode cannot make links.

Exit codes: 0 everything matches or was installed, 1 something differs (report only), 2 a file it installs from home/ is missing.`;

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), "..", "home");
// core.md holds for every agent; present.md only with the author in the chat; local.md only on the author's machines.
const SOURCES = ["core.md", "present.md", "local.md"].map((f) => join(HOME, f));
const ANTIGRAVITY = join(HOME, "antigravity.md");
// The hook that refuses `gh pr create` and `gh pr merge` until shipping-prs is loaded; settings.json points at it.
const HOOK = join(HOME, "hooks", "require-skill.mjs");
const PROBLEMS = join(HOME, "problems.md");
// The hook that gives each session every rule trial's wording (docs/keep-going.md), and the trials it reads.
const GROUPS_HOOK = join(HOME, "hooks", "rule-groups.mjs");
const COMPACT_HOOK = join(HOME, "hooks", "compact-nudge.mjs");
const TRIALS = join(HOME, "trials");
const trialNames = (): string[] => (existsSync(TRIALS) ? readdirSync(TRIALS).filter((f) => f.endsWith(".md")) : []);
/** A trial's rule as agents with no hook get it: always on. */
const onText = (trial: string): string =>
  /^## On\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(trial.replaceAll("\r\n", "\n"))?.[1]?.trim() ?? "";
// Claude Code reads ~/.claude/CLAUDE.md, never ~/.claude/AGENTS.md; a relative import resolves beside the file.
const IMPORT = Buffer.from("@AGENTS.md\n");
// Every skill in this repo (skills/<name>), installed as ~/.claude/skills/<name>. The
// installed copies are only ever copies: a fix made in one was lost when the skill was next installed (5 Nov 2026).
const SKILLS = resolve(HOME, "..", "skills");
// Skills that live in the author's other public repos, beside what they describe, so a new machine gets them from
// this one command. Not in CI, so a test run of the install fetches nothing from the network.
const OTHER_SKILLS: Record<string, string> = {
  "controlling-home-assistant":
    "https://raw.githubusercontent.com/ColinCee/homelab/main/.github/skills/controlling-home-assistant/SKILL.md",
  "homelab-oncall": "https://raw.githubusercontent.com/ColinCee/homelab/main/.github/skills/homelab-oncall/SKILL.md",
  "reaching-homelab-devices":
    "https://raw.githubusercontent.com/ColinCee/homelab/main/.github/skills/reaching-homelab-devices/SKILL.md",
};

// A skill that did not load is left as it is and named, and the run exits 1, so a failed fetch never reads as success.
async function otherSkillTargets(): Promise<{ targets: [string, Buffer][]; failed: string[] }> {
  const targets: [string, Buffer][] = [];
  const failed: string[] = [];
  if (process.env.CI === "true") return { targets, failed };
  for (const [name, url] of Object.entries(OTHER_SKILLS)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = Buffer.from(await res.arrayBuffer());
      // A captive portal or error page answers 200 too.
      if (!body.toString("utf8").startsWith(`---\nname: ${name}\n`)) throw new Error("not a SKILL.md for it");
      targets.push([join(homedir(), ".claude", "skills", name, "SKILL.md"), body]);
    } catch (e) {
      failed.push(`${name}: ${url} did not load (${(e as Error).message})`);
    }
  }
  return { targets, failed };
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const skillNames = (): string[] =>
  readdirSync(SKILLS).filter((name) => !name.startsWith(".") && existsSync(join(SKILLS, name, "SKILL.md")));

// A skill's evals/ tests it from the repo; an installed copy never needs them.
const isEval = (f: string): boolean => f.split(/[\\/]/)[0] === "evals";

function skillTargets(): [string, Buffer][] {
  return skillNames().flatMap((name) =>
    files(join(SKILLS, name))
      .filter((f) => !isEval(f))
      .map((f): [string, Buffer] => [
        join(homedir(), ".claude", "skills", name, f),
        readFileSync(join(SKILLS, name, f)),
      ]),
  );
}

// The skills this installer manages, listed beside the hook: the hook refuses edits to their installed copies, and a
// later install removes one that has left the repo. Before this list existed, npx skills' lock named them.
const LIST = join(homedir(), ".claude", "hooks", "installed-skills.json");
function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}
function lockedFromRepo(): string[] {
  const lock =
    (
      readJson(join(homedir(), ".agents", ".skill-lock.json")) as
        | { skills?: Record<string, { source?: string }> }
        | undefined
    )?.skills ?? {};
  return Object.keys(lock).filter((name) => lock[name]?.source === "ColinCee/agents");
}
function listedBefore(): string[] {
  const listed = readJson(LIST);
  return Array.isArray(listed) ? listed.map(String) : [];
}

const hookCommand = (file: string): string =>
  `node "${join(homedir(), ".claude", "hooks", file).replaceAll("\\", "/")}"`;

// Managed hook entries in ~/.claude/settings.json, so every machine runs the same hooks; every other setting and hook
// stays as it was, except auto memory is turned off, since what an agent learns belongs in git (recording-learnings).
function settingsTarget(): [string, Buffer] {
  const path = join(homedir(), ".claude", "settings.json");
  const settings = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const place = (event: string, file: string, matcher?: string) => {
    const entry = { ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: hookCommand(file) }] };
    const ours = (e: { hooks?: { command?: string }[] }) => e.hooks?.some((h) => h.command?.includes(file));
    const now: object[] = settings.hooks?.[event] ?? [];
    const at = now.findIndex(ours);
    settings.hooks = { ...settings.hooks, [event]: at < 0 ? [...now, entry] : now.with(at, entry) };
  };
  const unplace = (event: string, file: string) => {
    const now: { hooks?: { command?: string }[] }[] | undefined = settings.hooks?.[event];
    if (!Array.isArray(now)) return;
    const kept = now.filter((e) => !e.hooks?.some((h) => h.command?.includes(file)));
    if (kept.length === now.length) return;
    if (kept.length) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  };
  place("PreToolUse", "require-skill.mjs", "Bash|PowerShell|Edit|Write|MultiEdit");
  // Subagents get the same trial rules as the session that started them.
  place("SessionStart", "rule-groups.mjs");
  place("SubagentStart", "rule-groups.mjs");
  unplace("UserPromptSubmit", "reply-length.mjs");
  settings.autoMemoryEnabled = false;
  // Empty text and no session link hide every attribution line, so no reminder asks agents for them.
  settings.attribution = { commit: "", pr: "", sessionUrl: false };
  const want = Buffer.from(`${JSON.stringify(settings, null, 2)}\n`);
  // Same settings in other formatting count as matching, so a hand-formatted file is left alone.
  const same = existsSync(path) && JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) === JSON.stringify(settings);
  return [path, same ? readFileSync(path) : want];
}

// Wire the same hook scripts into Antigravity's ~/.gemini/config/hooks.json, keeping any other named hooks.
function geminiHooksTarget(): [string, Buffer] {
  const path = join(homedir(), ".gemini", "config", "hooks.json");
  const parsed: unknown = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("expected a JSON object");
  const config = parsed as Record<string, unknown>;
  // Antigravity App uses edit_file/write_file while IDE and CLI also use replace_file_content/write_to_file.
  config["require-skill"] = {
    PreToolUse: [
      {
        matcher: "run_command|edit_file|write_file|replace_file_content|multi_replace_file_content|write_to_file",
        hooks: [{ type: "command", command: hookCommand("require-skill.mjs") }],
      },
    ],
  };
  config["compact-nudge"] = {
    PreInvocation: [{ type: "command", command: hookCommand("compact-nudge.mjs") }],
  };
  delete config["reply-length"];
  const want = Buffer.from(`${JSON.stringify(config, null, 2)}\n`);
  const same = existsSync(path) && JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) === JSON.stringify(config);
  return [path, same ? readFileSync(path) : want];
}

function normalPath(p: string): string {
  const resolved = resolve(p.replace(/^~(?=[\\/]|$)/, homedir()));
  return process.platform === "win32" || process.platform === "darwin" ? resolved.toLowerCase() : resolved;
}

// Point Antigravity at ~/.claude/skills so it loads the same skills without a second copy, keeping any other entries
// already in ~/.gemini/config/skills.json. Antigravity does not expand `~` in skills.json, so write the absolute path.
function geminiSkillsTarget(): [string, Buffer] {
  const path = join(homedir(), ".gemini", "config", "skills.json");
  const parsed: unknown = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("expected a JSON object");
  const config = parsed as Record<string, unknown>;
  const entries: { path?: string; exclude?: string[] }[] = Array.isArray(config.entries) ? config.entries : [];
  // Claude Code keeps non-skill state in .trash and synced inside ~/.claude/skills.
  const claudeSkills = join(homedir(), ".claude", "skills");
  const entry = { path: claudeSkills, exclude: [".trash", "synced"] };
  const target = normalPath(claudeSkills);
  const at = entries.findIndex((e) => typeof e?.path === "string" && normalPath(e.path) === target);
  config.entries = at < 0 ? [...entries, entry] : entries.with(at, entry);
  const want = Buffer.from(`${JSON.stringify(config, null, 2)}\n`);
  const same = existsSync(path) && JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) === JSON.stringify(config);
  return [path, same ? readFileSync(path) : want];
}

function keep(path: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  // A backup inside a live skill folder would ship with the skill, so skills keep theirs in one folder beside them.
  const skills = join(homedir(), ".claude", "skills");
  const backup = path.startsWith(skills)
    ? join(homedir(), ".claude", "skills-replaced", `${relative(skills, path)}.${stamp}.bak`)
    : `${path}.${stamp}.bak`;
  mkdirSync(dirname(backup), { recursive: true });
  copyFileSync(path, backup);
  return backup;
}

async function main(): Promise<number> {
  let apply: boolean;
  let sources: string[];
  try {
    const { values } = parseArgs({
      options: {
        apply: { type: "boolean", default: false },
        cloud: { type: "boolean", default: false },
        // Its old name, until the claude.ai environments' setup scripts say --cloud: an unknown option fails them,
        // and then no session starts.
        unattended: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    if (values.help) {
      console.log(HELP);
      return 0;
    }
    apply = Boolean(values.apply);
    sources = values.cloud || values.unattended ? SOURCES.slice(0, 2) : SOURCES;
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const missing = [...sources, ANTIGRAVITY].find((p) => !existsSync(p));
  if (missing) {
    console.error(`Error: ${missing} is missing.`);
    return 2;
  }
  const text = Buffer.concat(sources.map((p) => readFileSync(p)));
  const trials = trialNames().map((f): [string, Buffer] => [f, readFileSync(join(TRIALS, f))]);
  const trialRules = trials.flatMap(([, body]) =>
    onText(body.toString("utf8"))
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  );
  const trialSuffix = trialRules.length
    ? Buffer.from(`\n## Rules on trial\n\n${trialRules.map((r) => `- ${r}`).join("\n")}\n`)
    : undefined;
  const withTrials = (base: Buffer) => (trialSuffix ? Buffer.concat([base, trialSuffix]) : base);
  const geminiBase = Buffer.concat([text, readFileSync(ANTIGRAVITY)]);
  const targets: [string, Buffer][] = [
    [join(homedir(), ".claude", "AGENTS.md"), text],
    [join(homedir(), ".claude", "CLAUDE.md"), IMPORT],
    [join(homedir(), ".codex", "AGENTS.md"), withTrials(text)],
    [join(homedir(), ".gemini", "AGENTS.md"), withTrials(geminiBase)],
    [join(homedir(), ".claude", "hooks", "require-skill.mjs"), readFileSync(HOOK)],
    [join(homedir(), ".claude", "hooks", "rule-groups.mjs"), readFileSync(GROUPS_HOOK)],
    [join(homedir(), ".claude", "hooks", "compact-nudge.mjs"), readFileSync(COMPACT_HOOK)],
    [join(homedir(), ".claude", "problems.md"), readFileSync(PROBLEMS)],
    ...trials.map(([f, body]): [string, Buffer] => [join(homedir(), ".claude", "trials", f), body]),
    ...skillTargets(),
  ];
  const managed = [...skillNames(), ...Object.keys(OTHER_SKILLS)].sort();
  targets.push([LIST, Buffer.from(`${JSON.stringify(managed, null, 2)}\n`)]);
  const other = await otherSkillTargets();
  targets.push(...other.targets);
  for (const f of other.failed) console.error(`skipped ${f}`);
  try {
    targets.push(settingsTarget());
  } catch (e) {
    console.error(`Error: ~/.claude/settings.json is not valid JSON, so it was left alone: ${(e as Error).message}`);
    return 2;
  }
  try {
    targets.push(geminiSkillsTarget());
  } catch (e) {
    console.error(
      `Error: ~/.gemini/config/skills.json is not valid JSON, so it was left alone: ${(e as Error).message}`,
    );
    return 2;
  }
  try {
    targets.push(geminiHooksTarget());
  } catch (e) {
    console.error(
      `Error: ~/.gemini/config/hooks.json is not valid JSON, so it was left alone: ${(e as Error).message}`,
    );
    return 2;
  }
  const skills = join(homedir(), ".claude", "skills");
  const isLink = (path: string): boolean => {
    try {
      return lstatSync(path).isSymbolicLink();
    } catch {
      return false;
    }
  };
  // A skill folder that is a link (another installer's, such as npx skills) would be written through into its store,
  // so it becomes a real folder and every file of that skill is written.
  const linked = (path: string): string | undefined => {
    if (!path.startsWith(skills)) return undefined;
    const folder = join(skills, relative(skills, path).split(/[\\/]/)[0] ?? "");
    return isLink(folder) ? folder : undefined;
  };
  const stale = targets.filter(([path, want]) => linked(path) || !existsSync(path) || !readFileSync(path).equals(want));
  // Only names this installer put there, never another installer's skill. A plain folder name (never . or ..), and
  // compared without case, since Windows and macOS folder names ignore it. In ~/.agents/skills, remove every
  // ColinCee/agents copy named in npx skills' lock (active or retired) so Antigravity does not see stale duplicates
  // alongside ~/.claude/skills.
  const plainName = (name: string) => /^[a-z0-9][\w.-]*$/.test(name);
  const keepNames = new Set(managed.map((name) => name.toLowerCase()));
  const locked = [...new Set(lockedFromRepo().map((name) => name.toLowerCase()))].filter(plainName);
  const claudeGone = [...new Set([...listedBefore(), ...locked].map((name) => name.toLowerCase()))].filter(
    (name) => plainName(name) && !keepNames.has(name),
  );
  const agentsSkills = join(homedir(), ".agents", "skills");
  const gone = [
    ...claudeGone.map((name) => ({ root: skills, folder: join(skills, name) })),
    ...locked.map((name) => ({ root: agentsSkills, folder: join(agentsSkills, name) })),
  ].filter(({ folder }) => existsSync(folder) || isLink(folder));
  // An installed trial or hook that has left the repo would still reach sessions.
  const installedTrials = join(homedir(), ".claude", "trials");
  const endedTrials = (existsSync(installedTrials) ? readdirSync(installedTrials) : [])
    .filter((f) => f.endsWith(".md") && !trials.some(([name]) => name === f))
    .map((f) => join(installedTrials, f));
  const retiredHooks = ["reply-length.mjs"]
    .map((f) => join(homedir(), ".claude", "hooks", f))
    .filter((p) => existsSync(p) || isLink(p));

  if (!apply) {
    for (const [path] of targets)
      console.log(`${stale.some(([p]) => p === path) ? "would replace" : "matches"}: ${path}`);
    for (const { folder } of gone) console.log(`would remove (no longer in the repo): ${folder}`);
    for (const file of endedTrials) console.log(`would remove (its trial has left the repo): ${file}`);
    for (const file of retiredHooks) console.log(`would remove (its hook has left the repo): ${file}`);
    if (stale.length || gone.length || endedTrials.length || retiredHooks.length)
      console.log("Run with --apply to install.");
    return stale.length || gone.length || endedTrials.length || retiredHooks.length || other.failed.length ? 1 : 0;
  }
  for (const file of endedTrials) {
    rmSync(file);
    console.log(`removed ${file}, whose trial has left the repo`);
  }
  for (const file of retiredHooks) {
    rmSync(file, { force: true });
    console.log(`removed ${file}, whose hook has left the repo`);
  }
  for (const { root, folder } of gone) {
    if (!isLink(folder)) {
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
      const backup = join(dirname(root), "skills-replaced", `${relative(root, folder)}.${stamp}`);
      cpSync(folder, backup, { recursive: true });
      console.log(`kept ${backup}`);
    }
    rmSync(folder, { recursive: true, force: true });
    console.log(`removed ${folder}, which is no longer in the repo`);
  }
  for (const [path, want] of stale) {
    const folder = linked(path);
    if (folder) {
      rmSync(folder);
      console.log(`replaced the link ${folder} with a copy`);
    }
    mkdirSync(dirname(path), { recursive: true });
    if (existsSync(path)) console.log(`kept ${keep(path)}`);
    // A link (even a dangling one) would be written through, overwriting what it points to.
    rmSync(path, { force: true });
    writeFileSync(path, want);
    console.log(`installed ${path}`);
  }
  if (!stale.length && !gone.length && !endedTrials.length && !retiredHooks.length && !other.failed.length)
    console.log("Everything already matches.");
  return other.failed.length ? 1 : 0;
}

process.exitCode = await main();
