// Lists the models good enough for one kind of subagent, most allowance left first, from what T3 Code last recorded.
// The files are T3 Code's own and undocumented, so anything missing or unexpected in them counts as "not known".
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HELP = `List the models good enough for a subagent's job, the subscription with the most allowance left first.

  node ~/.agents/choose-subagent-model.mjs search|review|build [--json]

search  finding things in code
review  reviewing a change
build   writing code
--json  the same as JSON: provider, model, options and percentLeft (null when not known)

Exit codes: 0 listed, 1 every subscription is used up, turned off or signed out, 2 wrong arguments.`;

const STALE_AFTER_MS = 60 * 60_000; // T3 Code refreshes about every 5 minutes, so an hour means it is not running

export type Job = "search" | "review" | "build";

interface Candidate {
  provider: string;
  /** Matches the model's id, with its version captured, so a new version needs no change here. */
  model: RegExp;
  /** The windows that limit this model; the others cover models no job uses, such as Claude's Fable week. */
  windows: RegExp;
  options: Record<string, string>;
}

const SONNET: Candidate = {
  provider: "claudeAgent",
  model: /^claude-sonnet-(\d+(?:-\d+)*)$/,
  windows: /^(five_hour|seven_day)(_sonnet)?$/,
  options: { effort: "medium" },
};
const SOL: Candidate = {
  provider: "codex",
  model: /^gpt-(\d+(?:\.\d+)*)-sol$/,
  windows: /^(primary|secondary)$/,
  options: { reasoningEffort: "medium" },
};
const HELIUM: Candidate = {
  provider: "antigravity",
  model: /^gemini-helium$/,
  windows: /^gemini-/,
  options: { thought_level: "high" },
};

const JOBS: Record<Job, Candidate[]> = {
  search: [SONNET, SOL, HELIUM],
  // Gemini Neon noticed none of the 8 real faults in the reviewer trial of 24 December 2026; Helium is untried.
  review: [SONNET, SOL],
  build: [
    {
      provider: "claudeAgent",
      model: /^claude-opus-(\d+(?:-\d+)*)$/,
      windows: /^(five_hour|seven_day)(_opus)?$/,
      options: { effort: "medium" },
    },
    { ...SOL, model: /^gpt-(\d+(?:\.\d+)*)-astra$/, options: { reasoningEffort: "high" } },
    { ...HELIUM, model: /^gemini-(\d+(?:\.\d+)*)-neon$/, options: { thought_level: "medium" } },
  ],
};

interface Snapshot {
  enabled?: boolean;
  status?: string;
  auth?: { status?: string };
  models?: { slug?: string }[];
  usageLimits?: { checkedAt?: string; windows?: { id?: string; usedPercent?: number; resetsAt?: string }[] };
}

export interface Choice {
  provider: string;
  model: string;
  options: Record<string, string>;
  /** What the fullest of its windows has left; null when T3 Code has no recent figure. */
  percentLeft: number | null;
}

function percentLeft(covers: RegExp, limits: Snapshot["usageLimits"], now: number): number | null {
  const windows = Array.isArray(limits?.windows) ? limits.windows : [];
  const left = windows
    .filter((w) => covers.test(w.id ?? ""))
    .map((w) => (Date.parse(w.resetsAt ?? "") <= now ? 100 : Math.floor(100 - (w.usedPercent ?? Number.NaN))));
  // Use only rises until the reset, so a full window stays full however old the figure is.
  if (left.some((percent) => percent <= 0)) return 0;
  const recent = now - Date.parse(limits?.checkedAt ?? "") < STALE_AFTER_MS;
  return recent && left.length && left.every(Number.isFinite) ? Math.min(...left) : null;
}

function newest(pattern: RegExp, slugs: string[]): string | undefined {
  const version = (slug: string) => pattern.exec(slug)?.[1] ?? "";
  return slugs
    .filter((slug) => pattern.test(slug))
    .sort((a, b) => version(b).localeCompare(version(a), "en", { numeric: true }))[0];
}

/** Subscriptions that are turned off, signed out, failing or used up are left out; ones with no recent figure come last. */
export function chooseModels(job: Job, snapshots: Record<string, Snapshot | undefined>, now: number): Choice[] {
  return JOBS[job]
    .flatMap(({ provider, model: pattern, windows, options }) => {
      const snapshot = snapshots[provider];
      const model = newest(pattern, snapshot?.models?.flatMap((m) => m.slug ?? []) ?? []);
      const works = snapshot?.enabled && snapshot.status !== "error" && snapshot.auth?.status !== "unauthenticated";
      if (!works || !model) return [];
      return [{ provider, model, options, percentLeft: percentLeft(windows, snapshot.usageLimits, now) }];
    })
    .filter((choice) => choice.percentLeft !== 0)
    .sort((a, b) => (b.percentLeft ?? -1) - (a.percentLeft ?? -1));
}

function readSnapshot(provider: string): Snapshot | undefined {
  try {
    const text = readFileSync(join(homedir(), ".t3", "caches", `${provider}.json`), "utf8");
    const snapshot = JSON.parse(text) as Snapshot;
    return typeof snapshot.enabled === "boolean" && Array.isArray(snapshot.models) ? snapshot : undefined;
  } catch {
    return undefined;
  }
}

function main(): number {
  let job: string | undefined;
  let json: boolean;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { json: { type: "boolean", default: false }, help: { type: "boolean", short: "h", default: false } },
    });
    if (values.help) {
      console.log(HELP);
      return 0;
    }
    job = positionals.length === 1 ? positionals[0] : undefined;
    json = values.json;
    if (!job || !Object.hasOwn(JOBS, job)) throw new Error(`Expected one job: ${Object.keys(JOBS).join(", ")}.`);
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const snapshots = Object.fromEntries(JOBS.search.map(({ provider }) => [provider, readSnapshot(provider)]));
  if (Object.values(snapshots).every((snapshot) => !snapshot)) {
    // A cloud session or a machine without T3 Code has only the subscription it runs on.
    if (json) console.log("[]");
    else
      console.log(
        `No figures from T3 Code here, so stay on your own subscription: ${job === "build" ? "your main model" : "medium Sonnet in Claude, medium Sol in Codex"}${job === "search" ? ", high Gemini Helium in Antigravity" : ""}.`,
      );
    return 0;
  }
  const choices = chooseModels(job as Job, snapshots, Date.now());
  if (json) console.log(JSON.stringify(choices));
  else if (!choices.length)
    console.log("Every subscription good enough for this is used up, turned off or signed out: do it yourself.");
  else {
    console.log(
      "Use the first. On another subscription than yours, start it with T3 Code's delegate_task; without that tool, take your own:",
    );
    for (const { provider, model, options, percentLeft: left } of choices) {
      const settings = Object.entries(options).map(([name, value]) => `${name}=${value}`);
      console.log(
        `${provider} ${model} ${settings.join(" ")}  ${left === null ? "allowance not known" : `${left}% left`}`,
      );
    }
  }
  return choices.length ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
