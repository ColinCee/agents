// What the installer's tests share: a home folder of their own, a stand-in homelab repository and a stand-in Codex.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const TOOL = resolve(import.meta.dirname, "install-home.ts");

export const newFolder = (): string => mkdtempSync(join(tmpdir(), "install-home-"));

export function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

export function commit(repo: string): void {
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe", windowsHide: true });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "skills");
}

export function homelabRepo(): string {
  const repo = newFolder();
  for (const name of ["controlling-home-assistant", "homelab-oncall", "reaching-homelab-devices", "not-installed"])
    write(join(repo, ".agents", "skills", name, "SKILL.md"), `---\nname: ${name}\n---\n`);
  write(join(repo, ".agents", "skills", "homelab-oncall", "references", "alerts.md"), "Alerts.\n");
  commit(repo);
  return repo;
}

// Answers as `codex app-server` does: lists the hooks in ~/.codex/hooks.json, plus one from a plugin, and keeps trust in
// ~/.codex/trust.json and the variables for commands in ~/.codex/environment.json. With CODEX_FAKE=refuses it takes the
// trust and ignores it, with =elsewhere it reads another home folder, and with =broken it exits.
const codex = join(newFolder(), "codex.mjs");
writeFileSync(
  codex,
  `import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline";
if (process.env.CODEX_FAKE === "broken") process.exit(3);
const read = (file) => (existsSync(homedir() + file) ? JSON.parse(readFileSync(homedir() + file, "utf8")) : {});
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  let result = {};
  if (method === "hooks/list") {
    const trust = read("/.codex/trust.json");
    const file = process.env.CODEX_FAKE === "elsewhere" ? "/elsewhere/hooks.json" : "/.codex/hooks.json";
    const hooks = Object.entries(read(file).hooks ?? {}).flatMap(([event, entries]) => entries.map((entry, i) => ({
      key: event + ":" + i, eventName: event[0].toLowerCase() + event.slice(1), matcher: entry.matcher ?? null,
      source: "user", enabled: true, command: entry.hooks[0].command, currentHash: "hash of " + JSON.stringify(entry),
    })));
    hooks.push({ ...hooks.at(-1), key: "plugin:0", source: "plugin" });
    result = { data: [{ hooks: hooks.map((h) => ({ ...h,
      trustStatus: trust[h.key]?.trusted_hash === h.currentHash ? "trusted" : "untrusted" })) }] };
  }
  if (method === "config/read") result = { config: { shell_environment_policy: { set: read("/.codex/environment.json") } } };
  if (method === "config/batchWrite" && process.env.CODEX_FAKE !== "refuses") {
    const file = params.edits[0].keyPath === "hooks.state" ? "/.codex/trust.json" : "/.codex/environment.json";
    writeFileSync(homedir() + file, JSON.stringify({ ...read(file), ...params.edits[0].value }));
  }
  console.log(JSON.stringify({ id, result }));
});`,
);

const homelab = homelabRepo();

/** Run install-home on that home folder. homedir() reads HOME on macOS and Linux and USERPROFILE on Windows. */
export function run(
  home: string,
  args: string[],
  env: object = {},
  tool = TOOL,
): { status: number | null; out: string } {
  const done = spawnSync(process.execPath, [tool, "--no-scheduled-tasks", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      AGENTS_HOMELAB_REPO: homelab,
      AGENTS_CODEX: codex,
      XDG_STATE_HOME: "",
      AGENTS_TEMP: "",
      ...env,
    },
    windowsHide: true,
  });
  return { status: done.status, out: `${done.stdout}${done.stderr}` };
}
