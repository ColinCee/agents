// Lists the models good enough for one kind of subagent, most allowance left first, from what T3 Code last recorded.
// The files are T3 Code's own and undocumented, so anything missing or unexpected in them counts as "not known".
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HELP = `List the models good enough for a subagent's job, the subscription with the most allowance left first.

  node choose-subagent-model.ts search|review|build [--json]

search  finding things in code
review  reviewing a change
build   writing code
--json  the same as JSON: provider, model, options and percentLeft (null when not known)

Exit codes: 0 listed, 1 every subscription is used up or turned off, 2 wrong arguments.`;

const STALE_AFTER_MS = 60 * 60_000; // T3 Code refreshes about every 5 minutes, so an hour means it is not running

export type Job = "search" | "review" | "build";

interface Candidate {
  provider: string;
  /** Matches the model's id, with its version captured, so a new version needs no change here. */
  model: RegExp;
  options: Record<string, string>;
}

const SONNET = { provider: "claudeAgent", model: /^claude-sonnet-(\d+(?:-\d+)*)$/, options: { effort: "medium" } };
const SOL = { provider: "codex", model: /^gpt-(\d+(?:\.\d+)*)-sol$/, options: { reasoningEffort: "medium" } };

const JOBS: Record<Job, Candidate[]> = {
  search: [SONNET, SOL, { provider: "antigravity", model: /^gemini-helium$/, options: { thought_level: "high" } }],
  // Gemini Neon noticed none of the 8 real faults in the reviewer trial of 24 December 2026; Helium is untried.
  review: [SONNET, SOL],
  build: [
    { provider: "claudeAgent", model: /^claude-opus-(\d+(?:-\d+)*)$/, options: { effort: "medium" } },
    { provider: "codex", model: /^gpt-(\d+(?:\.\d+)*)-astra$/, options: { reasoningEffort: "high" } },
    { provider: "antigravity", model: /^gemini-(\d+(?:\.\d+)*)-neon$/, options: { thought_level: "medium" } },
  ],
};

// Some windows cover only models no job uses: Claude's Fable week, and Antigravity's Claude and GPT models.
const WINDOWS: Record<string, RegExp> = {
  claudeAgent: /^(five_hour|seven_day)$/,
  codex: /^(primary|secondary)$/,
  antigravity: /^gemini-/,
};

interface Snapshot {
  enabled?: boolean;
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

function percentLeft(provider: string, limits: Snapshot["usageLimits"], now: number): number | null {
  if (!(now - Date.parse(limits?.checkedAt ?? "") < STALE_AFTER_MS)) return null;
  const windows = (limits?.windows ?? []).filter((w) => WINDOWS[provider]?.test(w.id ?? ""));
  const left = windows.map((w) => (Date.parse(w.resetsAt ?? "") <= now ? 100 : 100 - (w.usedPercent ?? Number.NaN)));
  const least = Math.floor(Math.min(...left));
  return Number.isFinite(least) ? Math.max(0, least) : null;
}

function newest(pattern: RegExp, slugs: string[]): string | undefined {
  const version = (slug: string) => pattern.exec(slug)?.[1] ?? "";
  return slugs
    .filter((slug) => pattern.test(slug))
    .sort((a, b) => version(b).localeCompare(version(a), "en", { numeric: true }))[0];
}

/** Subscriptions that are turned off or used up are left out; ones with no recent figure come last. */
export function chooseModels(job: Job, snapshots: Record<string, Snapshot | undefined>, now: number): Choice[] {
  return JOBS[job]
    .flatMap(({ provider, model: pattern, options }) => {
      const snapshot = snapshots[provider];
      const model = newest(pattern, snapshot?.models?.flatMap((m) => m.slug ?? []) ?? []);
      if (!snapshot?.enabled || !model) return [];
      return [{ provider, model, options, percentLeft: percentLeft(provider, snapshot.usageLimits, now) }];
    })
    .filter((choice) => choice.percentLeft !== 0)
    .sort((a, b) => (b.percentLeft ?? -1) - (a.percentLeft ?? -1));
}

function readSnapshot(provider: string): Snapshot | undefined {
  try {
    return JSON.parse(readFileSync(join(homedir(), ".t3", "caches", `${provider}.json`), "utf8")) as Snapshot;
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
  const snapshots = Object.fromEntries(Object.keys(WINDOWS).map((provider) => [provider, readSnapshot(provider)]));
  if (Object.values(snapshots).every((snapshot) => !snapshot)) {
    // A cloud session or a machine without T3 Code has only the subscription it runs on.
    if (json) console.log("[]");
    else
      console.log(
        `No T3 Code here, so stay on your own subscription: ${job === "build" ? "your main model" : "medium Sonnet in Claude, medium Sol in Codex"}${job === "search" ? ", high Gemini Helium in Antigravity" : ""}.`,
      );
    return 0;
  }
  const choices = chooseModels(job as Job, snapshots, Date.now());
  if (json) console.log(JSON.stringify(choices));
  else if (!choices.length)
    console.log("Every subscription good enough for this is used up or turned off: do it yourself.");
  else {
    console.log("Use the first you can start here:");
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
