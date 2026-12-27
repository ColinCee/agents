// Install home/AGENTS.md, local.md, claude.md, antigravity.md, plugins.json, hooks and skills for every coding agent on
// this machine.
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { agentTemp, codexUsesTemp, commandVariables, setCodexTemp } from "./agent-temp.ts";
import { codexRunsHook, trustCodexHook } from "./codex-hook-trust.ts";
import { CLAUDE_SKILLS, planSkills, SHARED_SKILLS, type SkillPlan } from "./install-skills.ts";
import {
  hiddenNodeVbs,
  hiddenTask,
  lastingNode,
  launchAgent,
  launchAgentMatches,
  queryScheduledTask,
  registerScheduledTask,
  scheduledTaskMatches,
  startLaunchAgent,
  WATCH_MINUTES,
  type WindowsTask,
  watchUpdatesMac,
  watchUpdatesVbs,
} from "./scheduled-jobs.ts";
import { describeUpdates, FOLDER as UPDATES, WAITING } from "./update-home.ts";

const UPDATE_MINUTES = 10;

const HELP = `Install home/AGENTS.md, local.md (skipped with --cloud), claude.md (Claude Code only), antigravity.md
(Antigravity only), plugins.json, hooks, skills and choose-subagent-model.mjs, and have Codex trust the hook, which it
skips otherwise. Three skills are fetched from the homelab repository. Where D: is a Dev Drive, Claude Code and the commands Codex starts also get a
temp folder on it (not with --cloud). Then this machine updates itself: every ${UPDATE_MINUTES} minutes it installs the latest main
(tools/update-home.ts; not with --cloud). Reports only unless --apply.

  pnpm install-home                        # what would change
  pnpm install-home --apply                # write it
  pnpm install-home --no-scheduled-tasks  # leave the jobs this machine runs by itself alone
  node tools/install-home.ts --apply --cloud  # no local.md, for a cloud environment's setup script;
                                              # plain Node 22, no pnpm

Exit codes: 0 everything matches or was installed, 1 something differs (report only), 2 missing source file, invalid JSON, or an error
from git, Codex or the scheduled task.`;

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOME = join(REPO, "home");
const SHARED = join(HOME, "AGENTS.md");
const LOCAL = join(HOME, "local.md");
const CLAUDE = join(HOME, "claude.md");
const ANTIGRAVITY = join(HOME, "antigravity.md");
const PLUGINS = join(HOME, "plugins.json");
const HOOK = join(HOME, "hooks", "require-skill.mjs");
// Temporary Windows workaround until T3 archives Codex sessions natively:
// https://github.com/pingdotgg/t3code/discussions/62290
const T3_CODEX_CLEANUP = join(REPO, "tools", "t3-codex-cleanup.ts");
const UPDATE = join(REPO, "tools", "update-home.ts");
const CHOOSE_MODEL = join(REPO, "tools", "choose-subagent-model.ts");
const UPDATE_TASK = "Update agent rules and skills";
const UPDATE_LABEL = "agents.update-home";
const UPDATE_DESCRIPTION = "Installs the latest main of https://github.com/ColinCee/agents on this machine";
const T3_CODEX_TASK = "Archive settled T3 Astra sessions";
const T3_CODEX_TASK_DESCRIPTION =
  "Temporary workaround until T3 handles Codex session cleanup natively: https://github.com/pingdotgg/t3code/discussions/62290";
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

const hookCommand = (file: string): string =>
  `node "${join(homedir(), ".claude", "hooks", file).replaceAll("\\", "/")}"`;

type HookEntry = { matcher?: string; hooks?: { command?: string }[] };

/** The entries with ours put where it already was, or last: Codex ties its trust in a hook to the hook's position. */
function placed(entries: HookEntry[], file: string, ours: HookEntry): HookEntry[] {
  const at = entries.findIndex((e) => e.hooks?.some((h) => h.command?.includes(file)));
  return at < 0 ? [...entries, ours] : entries.with(at, ours);
}

function settingsTarget(plugins: PluginsConfig, temp: string | undefined): [string, Buffer] {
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
  if (temp) settings.env = { ...settings.env, ...commandVariables(temp) };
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

const CODEX_HOOKS = join(homedir(), ".codex", "hooks.json");
const CODEX_HOOK = { command: `${hookCommand("require-skill.mjs")} --codex`, matcher: "^(Bash|apply_patch)$" };

const codexHooksTarget = () =>
  jsonTarget(CODEX_HOOKS, (config) => {
    const hooks = (config.hooks ?? {}) as Record<string, HookEntry[]>;
    const ours = {
      matcher: CODEX_HOOK.matcher,
      hooks: [{ type: "command", command: CODEX_HOOK.command, timeout: 60 }],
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
  let skipScheduledTasks: boolean;
  let fromUpdate: boolean;
  try {
    const { values } = parseArgs({
      options: {
        apply: { type: "boolean", default: false },
        cloud: { type: "boolean", default: false },
        unattended: { type: "boolean", default: false },
        "no-scheduled-tasks": { type: "boolean", default: false },
        "from-update": { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    if (values.help) {
      console.log(HELP);
      return 0;
    }
    apply = Boolean(values.apply);
    cloud = Boolean(values.cloud || values.unattended);
    skipScheduledTasks = Boolean(values["no-scheduled-tasks"]);
    fromUpdate = Boolean(values["from-update"]);
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const installT3Cleanup = process.platform === "win32" && !cloud && existsSync(join(homedir(), ".t3", "userdata"));
  const required = cloud
    ? [SHARED, CLAUDE, ANTIGRAVITY, PLUGINS]
    : [SHARED, LOCAL, CLAUDE, ANTIGRAVITY, PLUGINS, ...(installT3Cleanup ? [T3_CODEX_CLEANUP] : [])];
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

  const temp = cloud ? undefined : agentTemp();

  const targets: [string, Buffer][] = [
    [join(homedir(), ".claude", "AGENTS.md"), claudeText],
    [join(homedir(), ".claude", "CLAUDE.md"), IMPORT],
    [join(homedir(), ".codex", "AGENTS.md"), baseText],
    [join(homedir(), ".gemini", "AGENTS.md"), geminiText],
    [join(homedir(), ".claude", "hooks", "require-skill.mjs"), readFileSync(HOOK)],
    // Without types, as agents start it with the machine's default Node, which may be too old to run TypeScript.
    [
      join(homedir(), ".agents", "choose-subagent-model.mjs"),
      Buffer.from(stripTypeScriptTypes(readFileSync(CHOOSE_MODEL, "utf8"))),
    ],
  ];
  const t3CodexDir = join(homedir(), "AppData", "Local", "T3CodexArchive");
  const t3CodexScript = join(t3CodexDir, "t3-codex-cleanup.ts");
  const t3CodexVbs = join(t3CodexDir, "run-hidden.vbs");
  if (installT3Cleanup) {
    targets.push(
      [t3CodexScript, readFileSync(T3_CODEX_CLEANUP)],
      [t3CodexVbs, Buffer.from(hiddenNodeVbs(lastingNode(), t3CodexScript, T3_CODEX_TASK_DESCRIPTION), "utf8")],
    );
  }
  const updatesItself = !cloud && !skipScheduledTasks;
  const updateScript = join(UPDATES, "update-home.mjs");
  const updateVbs = join(UPDATES, "run-hidden.vbs");
  const watchVbs = join(UPDATES, "watch.vbs");
  // Without types, which also refuses a file Node cannot read, so a broken updater never replaces a working one.
  if (updatesItself) targets.push([updateScript, Buffer.from(stripTypeScriptTypes(readFileSync(UPDATE, "utf8")))]);
  if (updatesItself && process.platform === "win32")
    targets.push(
      [updateVbs, Buffer.from(hiddenNodeVbs(lastingNode(), updateScript, UPDATE_DESCRIPTION))],
      [watchVbs, Buffer.from(`\uFEFF${watchUpdatesVbs(WAITING)}`, "utf16le")],
    );
  for (const [name, target] of [
    ["~/.claude/settings.json", () => settingsTarget(plugins, temp)],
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
  const claudeSettings = join(homedir(), ".claude", "settings.json");
  if (existsSync(claudeSettings) && JSON.parse(readFileSync(claudeSettings, "utf8")).disableAllHooks) {
    console.error(
      `Error: disableAllHooks in ${claudeSettings} turns the safety hook off; remove it and run this again.`,
    );
    return 2;
  }
  if (!apply && !cloud) console.log(describeUpdates());
  let skills: SkillPlan;
  try {
    skills = planSkills(REPO);
  } catch (e) {
    console.error(`Error: could not read the skills, so nothing was changed: ${(e as Error).message}`);
    return 2;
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
    ...(installT3Cleanup
      ? [join(t3CodexDir, "archive.py"), join(t3CodexDir, "__pycache__"), join(t3CodexDir, ".ruff_cache")]
      : []),
  ].filter((p) => existsSync(p) || isLink(p));

  const wantTasks: WindowsTask[] = [];
  if (installT3Cleanup && !skipScheduledTasks)
    wantTasks.push(
      hiddenTask(t3CodexVbs, {
        name: T3_CODEX_TASK,
        description: T3_CODEX_TASK_DESCRIPTION,
        everyMinutes: 5,
        limitMinutes: 2,
      }),
    );
  if (updatesItself && process.platform === "win32")
    wantTasks.push(
      hiddenTask(updateVbs, {
        name: UPDATE_TASK,
        description: UPDATE_DESCRIPTION,
        everyMinutes: UPDATE_MINUTES,
        limitMinutes: 10,
      }),
      hiddenTask(
        watchVbs,
        {
          name: "Watch agent updates",
          description: "Warn when agent rules and skills stop updating, even if Node cannot start",
          everyMinutes: WATCH_MINUTES,
          limitMinutes: WATCH_MINUTES,
        },
        true,
      ),
    );
  let staleTasks: WindowsTask[];
  try {
    staleTasks = wantTasks.filter((task) => !scheduledTaskMatches(queryScheduledTask(task.name), task));
  } catch (e) {
    console.error(`Error: could not inspect the scheduled tasks: ${(e as Error).message}`);
    return 2;
  }
  const agents =
    updatesItself && process.platform === "darwin"
      ? [
          { label: UPDATE_LABEL, command: [lastingNode(), updateScript, "--apply"], minutes: UPDATE_MINUTES },
          { label: "agents.watch-updates", command: watchUpdatesMac(WAITING), minutes: WATCH_MINUTES },
        ]
      : [];
  // An install by hand also refreshes PATH, which a report from another shell would always see as different.
  const launchAgents = agents.map(({ label, command, minutes }) => {
    const plist = launchAgent(label, command, minutes);
    return { label, plist, stale: !launchAgentMatches(label, plist, apply && !fromUpdate, command[0] as string) };
  });

  let codexRuns: boolean | undefined;
  let codexTempStale = false;
  try {
    codexRuns = await codexRunsHook(CODEX_HOOK);
    if (temp) codexTempStale = (await codexUsesTemp(temp)) === false;
  } catch (e) {
    console.error(`Error: could not ask Codex about its hook and settings: ${(e as Error).message}`);
    return 2;
  }
  if (codexRuns === undefined) console.log("Codex is not installed, so it was not checked");
  const tempMissing = temp !== undefined && !existsSync(temp);
  const differs =
    stale.length > 0 ||
    retiredPaths.length > 0 ||
    staleTasks.length > 0 ||
    launchAgents.some((agent) => agent.stale) ||
    skills.changes.length > 0 ||
    codexRuns === false ||
    codexTempStale ||
    tempMissing;

  if (!apply) {
    for (const [path] of targets)
      console.log(`${stale.some(([p]) => p === path) ? "would replace" : "matches"}: ${path}`);
    for (const file of retiredPaths) console.log(`would remove (retired): ${file}`);
    for (const task of wantTasks)
      console.log(`${staleTasks.includes(task) ? "would configure" : "matches"} scheduled task: ${task.name}`);
    for (const { label, stale } of launchAgents)
      console.log(`${stale ? "would start" : "matches"} launch agent: ${label}`);
    for (const change of skills.changes) console.log(`would ${change}`);
    if (!skills.changes.length) console.log(`matches: ${SHARED_SKILLS}`);
    if (codexRuns === false) console.log("would have Codex trust the hook");
    if (tempMissing) console.log(`would create ${temp}`);
    if (codexTempStale) console.log(`would have Codex use ${temp} for temp files`);
    if (differs) console.log("Run with --apply to install.");
    return differs ? 1 : 0;
  }
  // Before the settings that name it: programs fail when their temp folder is not there.
  if (temp && tempMissing) {
    mkdirSync(temp, { recursive: true });
    console.log(`created ${temp}`);
  }
  for (const file of retiredPaths) {
    rmSync(file, { recursive: true, force: true });
    console.log(`removed ${file}, which is retired`);
  }
  for (const [path, want] of stale) {
    mkdirSync(dirname(path), { recursive: true });
    // An update by itself keeps only the settings others write to as well: git has the rest, and copies would pile up.
    if (existsSync(path) && (!fromUpdate || path.endsWith(".json"))) console.log(`kept ${keep(path)}`);
    rmSync(path, { force: true });
    writeFileSync(path, want);
    console.log(`installed ${path}`);
  }
  try {
    skills.apply();
    for (const change of skills.changes) console.log(`done: ${change}`);
    // Also after writing hooks.json, since a changed entry loses its trust.
    if (codexRuns === false || (codexRuns && stale.some(([path]) => path === CODEX_HOOKS))) {
      await trustCodexHook(CODEX_HOOK);
      console.log("Codex now runs the hook");
    }
    if (temp && codexTempStale) {
      await setCodexTemp(temp);
      console.log(`Codex now uses ${temp} for temp files`);
    }
  } catch (e) {
    console.error(`Error: ${(e as Error).message}`);
    return 2;
  }
  try {
    for (const task of staleTasks) {
      registerScheduledTask(task);
      console.log(`configured scheduled task: ${task.name}`);
    }
    for (const { label, plist, stale } of launchAgents) {
      if (!stale) continue;
      const nextLogin = fromUpdate && label === UPDATE_LABEL;
      await startLaunchAgent(label, plist, nextLogin);
      console.log(`${nextLogin ? "saved for next login" : "started"} launch agent: ${label}`);
    }
  } catch (e) {
    console.error(`Error: could not set up the jobs this machine runs by itself: ${(e as Error).message}`);
    return 2;
  }
  if (!differs) console.log("Everything already matches.");
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
