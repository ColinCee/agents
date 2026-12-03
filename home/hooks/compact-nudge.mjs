// An Antigravity PreInvocation hook: renders a zero-token banner for the user once context crosses 400k tokens
// (and every +100k after), resetting on compaction checkpoints.
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const LIMIT = 400_000;
const STEP = 100_000;
const TAIL = 4 * 1024 * 1024;

function tail(path) {
  const size = statSync(path).size;
  const start = Math.max(0, size - TAIL);
  const buffer = Buffer.alloc(size - start);
  const fd = openSync(path, "r");
  try {
    readSync(fd, buffer, 0, buffer.length, start);
  } finally {
    closeSync(fd);
  }
  const lines = buffer.toString("utf8").split("\n");
  if (start > 0) lines.shift();
  return lines.flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

export function latestContext(entries) {
  // CHECKPOINT carries the pre-compaction token total, so ignore model calls at or before the latest checkpoint.
  const idx = entries.findLastIndex((e) => e?.type === "CHECKPOINT");
  const checkpointStep = idx >= 0 ? (entries[idx].step_index ?? idx) : -1;
  const after = idx >= 0 ? entries.slice(idx + 1) : entries;
  const last = after.findLast((e) => e?.type === "PLANNER_RESPONSE");
  const tokens = last ? (Number(last.input_tokens) || 0) + (Number(last.cache_read_tokens) || 0) : 0;
  return { checkpointStep, tokens };
}

export function evaluateNudge({ entries, conversationKey, stateDir }) {
  const { checkpointStep, tokens } = latestContext(entries);
  if (tokens < LIMIT) return {};
  const bucket = Math.floor(tokens / STEP);
  const statePath = join(stateDir, `${createHash("sha256").update(String(conversationKey)).digest("hex").slice(0, 16)}.json`);
  try {
    const prev = JSON.parse(readFileSync(statePath, "utf8"));
    if (prev.checkpointStep === checkpointStep && prev.bucket >= bucket) return {};
  } catch {}
  try {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(statePath, JSON.stringify({ checkpointStep, bucket }));
  } catch {
    // Skip emitting if state cannot be recorded so every subsequent call does not repeat the banner.
    return {};
  }
  const k = Math.round(tokens / 1000);
  const banner = `> **Context at ${k}k tokens** — run \`/compact\` or start a fresh session to avoid slower turns.`;
  // Empty systemMessage paired with metadata.user_markdown renders in the UI without adding model context.
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: "",
          metadata: { user_markdown: banner },
        },
      },
    ],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const input = JSON.parse(await new Response(process.stdin).text());
    const transcript = input.transcriptPath ? String(input.transcriptPath).replace(/^~(?=[\\/]|$)/, homedir()) : "";
    const entries = transcript ? tail(transcript) : [];
    const stateDir = process.env.COMPACT_NUDGE_STATE_DIR || join(tmpdir(), "antigravity-compact-nudge");
    const out = evaluateNudge({ entries, conversationKey: String(input.conversationId || transcript), stateDir });
    console.log(JSON.stringify(out));
  } catch {
    // Fail open with valid empty JSON so a hook error never interrupts a turn.
    console.log("{}");
  }
}
