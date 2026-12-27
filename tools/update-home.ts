// Keeps this machine's rules, hooks and skills on the latest main, through a clone of its own, so no working checkout is
// touched. install-home copies this file out of the repository and has the machine run the copy every few minutes: it
// imports nothing from here, so whatever state the clone is in, the next run can mend it.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HELP = `Fetch the latest main of this repository and the homelab one, and run install-home when either changed.
Reports only unless --apply. install-home registers it to run by itself.

  node tools/update-home.ts [--apply]

Exit codes: 0 up to date or installed, 1 an update is waiting (report only), 2 the update failed and is tried again
next time.`;

const AGENTS = process.env.AGENTS_REPO ?? "https://github.com/ColinCee/agents.git";
export const HOMELAB = process.env.AGENTS_HOMELAB_REPO ?? "https://github.com/ColinCee/homelab.git";
export const FOLDER = join(homedir(), ".agents", "updates");
const CLONE = join(FOLDER, "agents");
const STATE = join(FOLDER, "state.json");
const LOCK = join(FOLDER, "running");
export const WAITING = join(FOLDER, "waiting");
/** Longer than any run lasts, so an older lock belongs to one that was stopped. */
const LOCK_MINUTES = 15;

interface State {
  /** The commits last installed, and when. */
  installed?: string;
  installedAt?: string;
  /** Why the last try failed, until one works. */
  failed?: string;
  failedAt?: string;
}

function run(command: string, args: string[], minutes: number): string {
  const done = spawnSync(command, args, {
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    timeout: minutes * 60_000,
    windowsHide: true,
  });
  if (done.status === 0) return done.stdout;
  const why = [done.stdout, done.stderr, done.error?.message].filter(Boolean).join("\n").trim();
  throw new Error(`${command} ${args.join(" ")} failed: ${why}`);
}

const git = (...args: string[]): string => run("git", args, 1).trim();

/** Beside the clone first, so a download cut short never leaves half a clone in its place. */
function cloneForUpdates(): void {
  if (existsSync(CLONE)) return;
  const partial = `${CLONE}.partial`;
  rmSync(partial, { recursive: true, force: true });
  // As committed, whatever line endings this machine's git is set to write.
  git("clone", "--quiet", "--depth", "1", "--config", "core.autocrlf=false", "--branch", "main", AGENTS, partial);
  renameSync(partial, CLONE);
}

function readState(): State {
  try {
    return JSON.parse(readFileSync(STATE, "utf8")) as State;
  } catch {
    return {};
  }
}

function save(state: State): void {
  writeFileSync(STATE, `${JSON.stringify(state, null, 2)}\n`);
}

/** One line on how the last update went, for install-home's report. */
export function describeUpdates(): string {
  const { installed, installedAt, failed, failedAt } = readState();
  if (failed) return `updates by itself: FAILING since ${failedAt}: ${failed}`;
  return installed ? `updates by itself: last installed ${installedAt}` : "updates by itself: nothing installed yet";
}

/** Whether this run may go on: two at once would reset the clone under each other. */
function lock(): boolean {
  mkdirSync(FOLDER, { recursive: true });
  try {
    if (Date.now() - statSync(LOCK).mtimeMs > LOCK_MINUTES * 60_000) rmSync(LOCK, { force: true });
  } catch {}
  try {
    writeFileSync(LOCK, String(process.pid), { flag: "wx" });
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  }
}

function latest(): string {
  const heads = [
    [AGENTS, "refs/heads/main"],
    [HOMELAB, "HEAD"],
  ].map(([repo, ref]) => git("ls-remote", repo as string, ref as string).split(/\s/)[0]);
  if (!heads.every(Boolean)) throw new Error("a repository has no main branch");
  return heads.join(" ");
}

function main(): number {
  let apply: boolean;
  try {
    const { values } = parseArgs({
      options: { apply: { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false } },
    });
    if (values.help) {
      console.log(HELP);
      return 0;
    }
    apply = Boolean(values.apply);
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  if (apply && !lock()) {
    console.log("another update is running");
    return 0;
  }
  const state = readState();
  try {
    const want = latest();
    if (state.installed !== want || state.failed) {
      if (!apply) {
        console.log(`would install ${want}`);
        return 1;
      }
      cloneForUpdates();
      git("-C", CLONE, "fetch", "--quiet", "--depth", "1", "origin", "main");
      git("-C", CLONE, "reset", "--quiet", "--hard", "FETCH_HEAD");
      const out = run(process.execPath, [join(CLONE, "tools", "install-home.ts"), "--apply", "--from-update"], 5);
      save({ installed: want, installedAt: new Date().toISOString() });
      console.log(`${new Date().toISOString()} installed ${want}\n${out.trim()}`);
    }
    if (apply) rmSync(WAITING, { force: true });
    return 0;
  } catch (e) {
    const failed = (e as Error).message;
    if (apply) save({ ...state, failed, failedAt: state.failedAt ?? new Date().toISOString() });
    console.error(`${new Date().toISOString()} ${failed}`);
    return 2;
  } finally {
    if (apply) rmSync(LOCK, { force: true });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
