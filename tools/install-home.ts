// Install home/AGENTS.md, local.md, claude.md, antigravity.md, plugins.json and hooks for every coding agent on this
// machine, and point Antigravity at the skills `npm run install-skills` installs.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HELP = `Install home/AGENTS.md, local.md (skipped with --cloud), claude.md (Claude Code only), antigravity.md
(Antigravity only), plugins.json and hooks. Codex asks you to trust the hook in /hooks. Skills come from
\`npm run install-skills\`. Reports only unless --apply.

  npm run install-home             # what would change
  npm run install-home -- --apply  # write it
  node tools/install-home.ts --apply --cloud  # no local.md, for a cloud environment's setup script;
                                              # plain Node 22, no npm ci

Exit codes: 0 everything matches or was installed, 1 something differs (report only), 2 a file it installs from home/ is missing.`;

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), "..", "home");
const SHARED = join(HOME, "AGENTS.md");
const LOCAL = join(HOME, "local.md");
const CLAUDE = join(HOME, "claude.md");
const ANTIGRAVITY = join(HOME, "antigravity.md");
const PLUGINS = join(HOME, "plugins.json");
const HOOK = join(HOME, "hooks", "require-skill.mjs");
// Claude Code reads ~/.claude/CLAUDE.md, never ~/.claude/AGENTS.md; a relative import resolves beside the file.
const IMPORT = Buffer.from("@AGENTS.md\n");
interface PluginsConfig {
  claude?: {
    enabledPlugins?: Record<string, boolean>;
    extraKnownMarketplaces?: Record<string, unknown>;
    removePlugins?: string[];
    removeMarketplaces?: string[];
  };
}

const SHARED_SKILLS = join(homedir(), ".agents", "skills");
const CLAUDE_SKILLS = join(homedir(), ".claude", "skills");

const hookCommand = (file: string): string =>
  `node "${join(homedir(), ".claude", "hooks", file).replaceAll("\\", "/")}"`;

type HookEntry = { matcher?: string; hooks?: { command?: string }[] };

/** The entries with ours put where it already was, or last: Codex ties its trust in a hook to the hook's position. */
function placed(entries: HookEntry[], file: string, ours: HookEntry): HookEntry[] {
  const at = entries.findIndex((e) => e.hooks?.some((h) => h.command?.includes(file)));
  return at < 0 ? [...entries, ours] : entries.with(at, ours);
}

function settingsTarget(plugins: PluginsConfig): [string, Buffer] {
  const path = join(homedir(), ".claude", "settings.json");
  const settings = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const place = (event: string, file: string, matcher?: string) => {
    const entry = { ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: hookCommand(file) }] };
    settings.hooks = { ...settings.hooks, [event]: placed(settings.hooks?.[event] ?? [], file, entry) };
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
  unplace("SessionStart", "rule-groups.mjs");
  unplace("SubagentStart", "rule-groups.mjs");
  unplace("UserPromptSubmit", "reply-length.mjs");
  if (plugins.claude) {
    const enabled: Record<string, boolean> = {
      ...(settings.enabledPlugins ?? {}),
      ...(plugins.claude.enabledPlugins ?? {}),
    };
    for (const key of plugins.claude.removePlugins ?? []) delete enabled[key];
    settings.enabledPlugins = enabled;
    const markets: Record<string, unknown> = {
      ...(settings.extraKnownMarketplaces ?? {}),
      ...(plugins.claude.extraKnownMarketplaces ?? {}),
    };
    for (const key of plugins.claude.removeMarketplaces ?? []) delete markets[key];
    settings.extraKnownMarketplaces = markets;
  }
  if (settings.skillOverrides && typeof settings.skillOverrides === "object") {
    delete settings.skillOverrides["asd-ste100"];
    if (!Object.keys(settings.skillOverrides).length) delete settings.skillOverrides;
  }
  settings.autoMemoryEnabled = false;
  settings.attribution = { commit: "", pr: "", sessionUrl: false };
  const want = Buffer.from(`${JSON.stringify(settings, null, 2)}\n`);
  const same = existsSync(path) && JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) === JSON.stringify(settings);
  return [path, same ? readFileSync(path) : want];
}

/** A JSON settings file with our changes made; one that already holds them is left byte for byte. */
function jsonTarget(path: string, change: (config: Record<string, unknown>) => void): [string, Buffer] {
  const text = existsSync(path) ? readFileSync(path, "utf8") : "{}";
  const config: unknown = JSON.parse(text);
  if (typeof config !== "object" || config === null || Array.isArray(config)) throw new Error("expected a JSON object");
  const before = JSON.stringify(config);
  change(config as Record<string, unknown>);
  const same = existsSync(path) && JSON.stringify(config) === before;
  return [path, Buffer.from(same ? text : `${JSON.stringify(config, null, 2)}\n`)];
}

const geminiHooksTarget = () =>
  jsonTarget(join(homedir(), ".gemini", "config", "hooks.json"), (config) => {
    config["require-skill"] = {
      PreToolUse: [
        {
          matcher: "run_command|edit_file|write_file|replace_file_content|multi_replace_file_content|write_to_file",
          hooks: [{ type: "command", command: hookCommand("require-skill.mjs") }],
        },
      ],
    };
    delete config["compact-nudge"];
    delete config["reply-length"];
  });

// Codex runs a new or changed hook only after the user trusts it in `/hooks`.
const codexHooksTarget = () =>
  jsonTarget(join(homedir(), ".codex", "hooks.json"), (config) => {
    const hooks = (config.hooks ?? {}) as Record<string, HookEntry[]>;
    const ours = {
      matcher: "^(Bash|apply_patch)$",
      hooks: [{ type: "command", command: `${hookCommand("require-skill.mjs")} --codex`, timeout: 60 }],
    };
    config.hooks = { ...hooks, PreToolUse: placed(hooks.PreToolUse ?? [], "require-skill.mjs", ours) };
  });

function normalPath(p: string): string {
  const resolved = resolve(p.replace(/^~(?=[\\/]|$)/, homedir()));
  return process.platform === "win32" || process.platform === "darwin" ? resolved.toLowerCase() : resolved;
}

const geminiSkillsTarget = () =>
  jsonTarget(join(homedir(), ".gemini", "config", "skills.json"), (config) => {
    const entries: { path?: string }[] = Array.isArray(config.entries) ? config.entries : [];
    // ~/.claude/skills holds links to the same skills, so an entry for it would load each one twice.
    const ours = new Set([normalPath(SHARED_SKILLS), normalPath(CLAUDE_SKILLS)]);
    const others = entries.filter((e) => typeof e?.path !== "string" || !ours.has(normalPath(e.path)));
    config.entries = [...others, { path: SHARED_SKILLS }];
  });

function keep(path: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const backup = `${path}.${stamp}.bak`;
  copyFileSync(path, backup);
  return backup;
}

async function main(): Promise<number> {
  let apply: boolean;
  let cloud: boolean;
  try {
    const { values } = parseArgs({
      options: {
        apply: { type: "boolean", default: false },
        cloud: { type: "boolean", default: false },
        unattended: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    if (values.help) {
      console.log(HELP);
      return 0;
    }
    apply = Boolean(values.apply);
    cloud = Boolean(values.cloud || values.unattended);
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const required = cloud ? [SHARED, CLAUDE, ANTIGRAVITY, PLUGINS] : [SHARED, LOCAL, CLAUDE, ANTIGRAVITY, PLUGINS];
  const missing = required.find((p) => !existsSync(p));
  if (missing) {
    console.error(`Error: ${missing} is missing.`);
    return 2;
  }
  const baseParts = cloud ? [SHARED] : [SHARED, LOCAL];
  const baseText = Buffer.concat(baseParts.map((p) => readFileSync(p)));
  const claudeText = Buffer.concat([baseText, readFileSync(CLAUDE)]);
  const geminiText = Buffer.concat([baseText, readFileSync(ANTIGRAVITY)]);
  const plugins = JSON.parse(readFileSync(PLUGINS, "utf8")) as PluginsConfig;

  const targets: [string, Buffer][] = [
    [join(homedir(), ".claude", "AGENTS.md"), claudeText],
    [join(homedir(), ".claude", "CLAUDE.md"), IMPORT],
    [join(homedir(), ".codex", "AGENTS.md"), baseText],
    [join(homedir(), ".gemini", "AGENTS.md"), geminiText],
    [join(homedir(), ".claude", "hooks", "require-skill.mjs"), readFileSync(HOOK)],
  ];
  for (const [name, target] of [
    ["~/.claude/settings.json", () => settingsTarget(plugins)],
    ["~/.gemini/config/skills.json", geminiSkillsTarget],
    ["~/.gemini/config/hooks.json", geminiHooksTarget],
    ["~/.codex/hooks.json", codexHooksTarget],
  ] as const) {
    try {
      targets.push(target());
    } catch (e) {
      console.error(`Error: ${name} is not valid JSON, so it was left alone: ${(e as Error).message}`);
      return 2;
    }
  }
  const isLink = (path: string): boolean => {
    try {
      return lstatSync(path).isSymbolicLink();
    } catch {
      return false;
    }
  };
  const stale = targets.filter(([path, want]) => !existsSync(path) || !readFileSync(path).equals(want));
  const retiredPaths = [
    join(homedir(), ".claude", "hooks", "reply-length.mjs"),
    join(homedir(), ".claude", "hooks", "rule-groups.mjs"),
    join(homedir(), ".claude", "hooks", "compact-nudge.mjs"),
    join(homedir(), ".claude", "problems.md"),
    join(homedir(), ".claude", "trials"),
    join(homedir(), ".claude", "hooks", "installed-skills.json"),
    join(homedir(), ".agents", "installed-skills.json"),
  ].filter((p) => existsSync(p) || isLink(p));

  if (!apply) {
    for (const [path] of targets)
      console.log(`${stale.some(([p]) => p === path) ? "would replace" : "matches"}: ${path}`);
    for (const file of retiredPaths) console.log(`would remove (retired): ${file}`);
    if (stale.length || retiredPaths.length) console.log("Run with --apply to install.");
    return stale.length || retiredPaths.length ? 1 : 0;
  }
  for (const file of retiredPaths) {
    rmSync(file, { recursive: true, force: true });
    console.log(`removed ${file}, which is retired`);
  }
  for (const [path, want] of stale) {
    mkdirSync(dirname(path), { recursive: true });
    if (existsSync(path)) console.log(`kept ${keep(path)}`);
    rmSync(path, { force: true });
    writeFileSync(path, want);
    console.log(`installed ${path}`);
  }
  if (!stale.length && !retiredPaths.length) console.log("Everything already matches.");
  return 0;
}

process.exitCode = await main();
