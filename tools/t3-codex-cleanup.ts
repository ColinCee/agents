// Temporary Windows workaround until T3 archives/syncs Codex sessions natively:
// https://github.com/pingdotgg/t3code/discussions/62290
//
// Syncs Codex read receipts and archives idle T3 Astra sessions that are settled, archived/deleted in T3, or
// superseded by a newer provider session on the same T3 thread, while leaving active sessions, newer unvisited
// replies, and native Codex Desktop threads untouched. Reports only unless --apply is passed.
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const UPSTREAM_DISCUSSION = "https://github.com/pingdotgg/t3code/discussions/62290";
const DB_BUSY_TIMEOUT_MS = 5_000; // T3 and Codex hold short WAL write locks; wait briefly before failing
const RPC_TIMEOUT_MS = 30_000; // bound a hung app-server call well inside Task Scheduler's 2-minute limit
const SHUTDOWN_TIMEOUT_MS = 4_000; // give codex app-server a moment to flush SQLite before forcing exit

const HELP = `Temporary workaround until T3 handles Codex session cleanup natively (${UPSTREAM_DISCUSSION}).
Syncs read receipts and archives idle T3 Astra sessions in Codex. Reports only unless --apply is passed.

  npm run t3-codex-cleanup -- [--apply] [--one] [--json]
  node tools/t3-codex-cleanup.ts [--apply] [--one] [--json] [--t3-db PATH] [--codex-db PATH] [--codex-bin PATH]

--apply           Send read-state and archive requests to codex app-server (omitting it reports only)
--one             Stop after applying one read-state update or archive
--json            Print machine-readable JSON to stdout
--t3-db PATH      Override T3 statev2.sqlite path
--codex-db PATH   Override Codex state_5.sqlite path
--codex-bin PATH  Override codex executable path
-h, --help        Show this help and exit 0

Exit codes: 0 success or dry run, 1 runtime or RPC error, 2 bad arguments.`;

export type ReadReason = "visited" | "settled" | "superseded";
export type ArchiveReason = "settled" | "superseded";

export interface ReadCandidate {
  threadId: string;
  revision: string;
  reason: ReadReason;
}

export interface ArchiveCandidate {
  threadId: string;
  reason: ArchiveReason;
}

export interface CleanupPlan {
  markRead: ReadCandidate[];
  archive: ArchiveCandidate[];
}

export interface ApplyStats {
  markedRead: number;
  archived: number;
  skippedActiveWriter: number;
  skippedChanged: number;
}

export interface CleanupReport {
  apply: boolean;
  markRead: ReadCandidate[];
  archive: ArchiveCandidate[];
  applied: ApplyStats;
}

interface JoinedRow {
  codex_id: string;
  updated_at: number;
  updated_at_ms: number | null;
  first_unread_turn: string | null;
  revision: string | null;
  provider_thread_id: string;
  provider_status: string;
  active_provider_thread_id: string | null;
  archived_at: string | null;
  deleted_at: string | null;
  payload_json: string;
}

interface ThreadPayload {
  settledOverride?: unknown;
  settledAt?: unknown;
  unsettledAt?: unknown;
  lastVisitedAt?: unknown;
}

const JOINED_SESSIONS_SQL = `
SELECT
  x.id AS codex_id,
  x.updated_at AS updated_at,
  x.updated_at_ms AS updated_at_ms,
  r.first_unread_turn AS first_unread_turn,
  r.revision AS revision,
  p.provider_thread_id AS provider_thread_id,
  p.status AS provider_status,
  a.active_provider_thread_id AS active_provider_thread_id,
  a.archived_at AS archived_at,
  a.deleted_at AS deleted_at,
  a.payload_json AS payload_json
FROM orchestration_v2_projection_provider_threads p
JOIN orchestration_v2_projection_threads a ON a.thread_id = p.thread_id
JOIN c.threads x ON x.id = json_extract(p.payload_json, '$.nativeThreadRef.nativeId')
LEFT JOIN c.thread_read_receipts r ON r.thread_id = x.id
WHERE p.driver = 'codex'
  AND x.archived = 0
  AND x.originator = 'T3 Code'
  AND x.model LIKE '%astra%'
  AND x.source = 'vscode'
ORDER BY COALESCE(x.updated_at_ms, x.updated_at * 1000) ASC, x.id ASC
`;

function parseIsoMs(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function parsePayload(raw: string): ThreadPayload {
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as ThreadPayload) : {};
  } catch {
    return {};
  }
}

function isSettledRow(row: JoinedRow, payload: ThreadPayload): boolean {
  if (row.archived_at !== null || row.deleted_at !== null) return true;
  if (payload.settledOverride !== "settled") return false;
  const settledAt = parseIsoMs(payload.settledAt);
  if (settledAt === null) return false;
  const unsettledAt = parseIsoMs(payload.unsettledAt);
  return unsettledAt === null || settledAt > unsettledAt;
}

function isSupersededRow(row: JoinedRow): boolean {
  return row.active_provider_thread_id !== null && row.active_provider_thread_id !== row.provider_thread_id;
}

function isVisitedRow(row: JoinedRow, payload: ThreadPayload): boolean {
  const visitedAt = parseIsoMs(payload.lastVisitedAt);
  if (visitedAt === null) return false;
  const updatedMs = row.updated_at_ms ?? row.updated_at * 1000;
  return visitedAt >= updatedMs;
}

/** Read T3 and Codex SQLite databases read-only and compute which idle T3 Astra sessions to mark read and archive. */
export function planCleanup(t3DbPath: string, codexDbPath: string): CleanupPlan {
  const db = new DatabaseSync(t3DbPath, { readOnly: true, timeout: DB_BUSY_TIMEOUT_MS });
  try {
    const codexUri = `${pathToFileURL(codexDbPath).href}?mode=ro`;
    db.prepare("ATTACH DATABASE ? AS c").run(codexUri);
    const rows = db.prepare(JOINED_SESSIONS_SQL).all() as unknown as JoinedRow[];

    // Group by Codex thread ID so a session shared by two T3 rows is only touched when every reference agrees.
    const byCodexId = new Map<string, JoinedRow[]>();
    for (const row of rows) {
      const group = byCodexId.get(row.codex_id);
      if (group) group.push(row);
      else byCodexId.set(row.codex_id, [row]);
    }

    const markRead: ReadCandidate[] = [];
    const archive: ArchiveCandidate[] = [];

    for (const [threadId, group] of byCodexId) {
      if (group.some((row) => row.provider_status !== "idle")) continue;

      const states = group.map((row) => {
        const payload = parsePayload(row.payload_json);
        return {
          settled: isSettledRow(row, payload),
          superseded: isSupersededRow(row),
          visited: isVisitedRow(row, payload),
        };
      });

      const canArchive = states.every((s) => s.settled || s.superseded);
      const archiveReason: ArchiveReason | null = canArchive
        ? states.every((s) => s.settled)
          ? "settled"
          : "superseded"
        : null;

      const first = group[0];
      const hasUnread = first?.first_unread_turn !== null && typeof first?.revision === "string";
      const allVisited = states.every((s) => s.visited);

      if (hasUnread && first.revision) {
        if (archiveReason) markRead.push({ threadId, revision: first.revision, reason: archiveReason });
        else if (allVisited) markRead.push({ threadId, revision: first.revision, reason: "visited" });
      }
      if (archiveReason) archive.push({ threadId, reason: archiveReason });
    }

    return { markRead, archive };
  } finally {
    db.close();
  }
}

export interface RpcClient {
  call(method: string, params: Record<string, unknown>): Promise<void>;
  close(): Promise<void>;
}

/** Open a short-lived `codex app-server` JSON-RPC session over stdio with no console window. */
export async function openCodexRpc(
  codexBin: string,
  options: { args?: string[]; timeoutMs?: number } = {},
): Promise<RpcClient> {
  const args = options.args ?? ["app-server"];
  const timeoutMs = options.timeoutMs ?? RPC_TIMEOUT_MS;
  const child = spawn(codexBin, args, {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
  });

  if (!child.stdin || !child.stdout) {
    child.kill();
    throw new Error("codex app-server did not expose stdio pipes");
  }

  let nextId = 0;
  let closedError: Error | null = null;
  const pending = new Map<
    number,
    { resolve: () => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();

  const failAll = (err: Error) => {
    if (!closedError) closedError = err;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    pending.clear();
  };

  child.on("error", (err) => failAll(err instanceof Error ? err : new Error(String(err))));
  child.stdin.on("error", (err) => failAll(err instanceof Error ? err : new Error(String(err))));
  child.on("close", (code) => failAll(new Error(`codex app-server exited (${code ?? "signal"})`)));

  const rl = createInterface({ input: child.stdout, crlfDelay: Number.POSITIVE_INFINITY });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let message: { id?: unknown; method?: unknown; error?: { message?: unknown } };
    try {
      message = JSON.parse(line) as { id?: unknown; method?: unknown; error?: { message?: unknown } };
    } catch {
      return;
    }
    if (typeof message.id !== "number" || "method" in message) return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    clearTimeout(waiter.timer);
    if (message.error) {
      waiter.reject(new Error(String(message.error.message ?? "Codex RPC error")));
    } else {
      waiter.resolve();
    }
  });

  const call = (method: string, params: Record<string, unknown>): Promise<void> => {
    if (closedError) return Promise.reject(closedError);
    const id = nextId++;
    return new Promise((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        rejectCall(new Error(`codex app-server timed out on ${method}`));
      }, timeoutMs);
      pending.set(id, { resolve: resolveCall, reject: rejectCall, timer });
      child.stdin.write(`${JSON.stringify({ method, params, id })}\n`, (err) => {
        if (err) {
          const waiter = pending.get(id);
          if (waiter) {
            pending.delete(id);
            clearTimeout(waiter.timer);
            waiter.reject(err);
          }
        }
      });
    });
  };

  const close = async (): Promise<void> => {
    rl.close();
    child.stdin.end();
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        child.kill();
        done();
      }, SHUTDOWN_TIMEOUT_MS);
      child.once("close", () => {
        clearTimeout(timer);
        done();
      });
    });
  };

  try {
    await call("initialize", {
      capabilities: { experimentalApi: true },
      clientInfo: { name: "t3_codex_cleanup", version: "1.0" },
    });
    child.stdin.write('{"method":"initialized"}\n');
  } catch (err) {
    await close();
    throw err;
  }

  return { call, close };
}

function isSkippableRpcError(err: unknown): "active-writer" | "changed" | null {
  const message = err instanceof Error ? err.message : String(err);
  if (/already has an active writer/i.test(message)) return "active-writer";
  if (/revision|conflict/i.test(message)) return "changed";
  return null;
}

export async function applyCleanup(
  t3DbPath: string,
  codexDbPath: string,
  options: {
    apply: boolean;
    one?: boolean;
    codexBin?: string;
    openRpc?: (bin: string) => Promise<RpcClient>;
  },
): Promise<CleanupReport> {
  const initial = planCleanup(t3DbPath, codexDbPath);
  const applied: ApplyStats = { markedRead: 0, archived: 0, skippedActiveWriter: 0, skippedChanged: 0 };

  if (!options.apply || (!initial.markRead.length && !initial.archive.length)) {
    return { apply: options.apply, ...initial, applied };
  }

  const codexBin = options.codexBin ?? defaultCodexBin();
  const openRpc = options.openRpc ?? openCodexRpc;
  const rpc = await openRpc(codexBin);
  try {
    for (const candidate of initial.markRead) {
      const fresh = planCleanup(t3DbPath, codexDbPath).markRead.find((c) => c.threadId === candidate.threadId);
      if (!fresh || fresh.revision !== candidate.revision) {
        applied.skippedChanged++;
        continue;
      }
      try {
        await rpc.call("thread/readState/update", {
          threadId: candidate.threadId,
          expectedRevision: candidate.revision,
          operation: { type: "read" },
        });
        applied.markedRead++;
        if (options.one) return { apply: true, ...initial, applied };
      } catch (err) {
        const skip = isSkippableRpcError(err);
        if (skip === "active-writer") applied.skippedActiveWriter++;
        else if (skip === "changed") applied.skippedChanged++;
        else throw err;
      }
    }

    for (const candidate of initial.archive) {
      const stillEligible = planCleanup(t3DbPath, codexDbPath).archive.some((c) => c.threadId === candidate.threadId);
      if (!stillEligible) {
        applied.skippedChanged++;
        continue;
      }
      try {
        await rpc.call("thread/archive", { threadId: candidate.threadId });
        applied.archived++;
        if (options.one) return { apply: true, ...initial, applied };
      } catch (err) {
        const skip = isSkippableRpcError(err);
        if (skip === "active-writer") applied.skippedActiveWriter++;
        else if (skip === "changed") applied.skippedChanged++;
        else throw err;
      }
    }
  } finally {
    await rpc.close();
  }

  return { apply: true, ...initial, applied };
}

export function defaultT3DbPath(home = homedir()): string {
  return join(home, ".t3", "userdata", "statev2.sqlite");
}

export function defaultCodexDbPath(home = homedir()): string {
  return join(home, ".codex", "state_5.sqlite");
}

export function defaultCodexBin(home = homedir(), platform = process.platform): string {
  return platform === "win32"
    ? join(home, "AppData", "Local", "Programs", "OpenAI", "Codex", "bin", "codex.exe")
    : "codex";
}

export async function run(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  let values: {
    apply: boolean;
    one: boolean;
    json: boolean;
    "t3-db"?: string;
    "codex-db"?: string;
    "codex-bin"?: string;
    help: boolean;
  };
  try {
    const parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        apply: { type: "boolean", default: false },
        one: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        "t3-db": { type: "string" },
        "codex-db": { type: "string" },
        "codex-bin": { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    values = parsed.values;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { code: 2, stdout: "", stderr: `${message}\n\n${HELP}\n` };
  }

  if (values.help) return { code: 0, stdout: `${HELP}\n`, stderr: "" };

  const t3Db = values["t3-db"] ?? defaultT3DbPath();
  const codexDb = values["codex-db"] ?? defaultCodexDbPath();
  const explicitDb = values["t3-db"] !== undefined || values["codex-db"] !== undefined;

  if (!existsSync(t3Db) || !existsSync(codexDb)) {
    if (explicitDb) {
      const missing = !existsSync(t3Db) ? t3Db : codexDb;
      return { code: 1, stdout: "", stderr: `Database not found: ${missing}\n` };
    }
    const empty: CleanupReport = {
      apply: values.apply,
      markRead: [],
      archive: [],
      applied: { markedRead: 0, archived: 0, skippedActiveWriter: 0, skippedChanged: 0 },
    };
    const stdout = values.json ? `${JSON.stringify(empty)}\n` : "Eligible to mark read: 0\nEligible to archive: 0\n";
    return { code: 0, stdout, stderr: "" };
  }

  try {
    const report = await applyCleanup(t3Db, codexDb, {
      apply: values.apply,
      one: values.one,
      codexBin: values["codex-bin"],
    });
    if (values.json) return { code: 0, stdout: `${JSON.stringify(report)}\n`, stderr: "" };
    const lines = [`Eligible to mark read: ${report.markRead.length}`, `Eligible to archive: ${report.archive.length}`];
    if (report.apply) {
      lines.push(
        `Marked read: ${report.applied.markedRead}, archived: ${report.applied.archived}, skipped active writer: ${report.applied.skippedActiveWriter}, skipped changed: ${report.applied.skippedChanged}`,
      );
    } else if (report.markRead.length || report.archive.length) {
      lines.push("Run with --apply to update Codex.");
    }
    return { code: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { code: 1, stdout: "", stderr: `${message}\n` };
  }
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = await run(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.code);
}
