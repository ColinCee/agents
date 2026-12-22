import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, test } from "vitest";
import { applyCleanup, openCodexRpc, planCleanup, type RpcClient, run } from "./t3-codex-cleanup.js";

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Fixture {
  dir: string;
  t3DbPath: string;
  codexDbPath: string;
  t3: DatabaseSync;
  codex: DatabaseSync;
  addT3Thread(row: {
    threadId: string;
    activeProviderThreadId?: string | null;
    archivedAt?: string | null;
    deletedAt?: string | null;
    payload?: Record<string, unknown>;
  }): void;
  addProviderThread(row: {
    providerThreadId: string;
    threadId: string;
    nativeId: string;
    driver?: string;
    status?: string;
  }): void;
  addCodexThread(row: {
    id: string;
    updatedAtMs?: number | null;
    updatedAt?: number;
    archived?: number;
    originator?: string;
    model?: string;
    source?: string;
    unreadTurn?: string | null;
    revision?: string | null;
  }): void;
  close(): void;
}

function makeFixture(): Fixture {
  const dir = mkdtempSync(join(tmpdir(), "t3-codex-cleanup-"));
  temps.push(dir);
  const t3DbPath = join(dir, "statev2.sqlite");
  const codexDbPath = join(dir, "state_5.sqlite");

  const t3 = new DatabaseSync(t3DbPath);
  t3.exec(`
    CREATE TABLE orchestration_v2_projection_threads (
      thread_id TEXT PRIMARY KEY,
      active_provider_thread_id TEXT,
      archived_at TEXT,
      deleted_at TEXT,
      payload_json TEXT NOT NULL
    );
    CREATE TABLE orchestration_v2_projection_provider_threads (
      provider_thread_id TEXT PRIMARY KEY,
      thread_id TEXT,
      driver TEXT,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );
  `);

  const codex = new DatabaseSync(codexDbPath);
  codex.exec(`
    CREATE TABLE threads (
      id TEXT PRIMARY KEY,
      updated_at INTEGER NOT NULL,
      updated_at_ms INTEGER,
      source TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0,
      model TEXT,
      originator TEXT
    );
    CREATE TABLE thread_read_receipts (
      thread_id TEXT PRIMARY KEY NOT NULL,
      first_unread_turn TEXT,
      revision TEXT NOT NULL
    );
  `);

  return {
    dir,
    t3DbPath,
    codexDbPath,
    t3,
    codex,
    addT3Thread({ threadId, activeProviderThreadId = null, archivedAt = null, deletedAt = null, payload = {} }) {
      t3.prepare(
        `INSERT INTO orchestration_v2_projection_threads
          (thread_id, active_provider_thread_id, archived_at, deleted_at, payload_json)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(threadId, activeProviderThreadId, archivedAt, deletedAt, JSON.stringify(payload));
    },
    addProviderThread({ providerThreadId, threadId, nativeId, driver = "codex", status = "idle" }) {
      t3.prepare(
        `INSERT INTO orchestration_v2_projection_provider_threads
          (provider_thread_id, thread_id, driver, status, payload_json)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(providerThreadId, threadId, driver, status, JSON.stringify({ nativeThreadRef: { nativeId } }));
    },
    addCodexThread({
      id,
      updatedAtMs = Date.parse("2026-12-22T02:00:00.000Z"),
      updatedAt = Math.floor(Date.parse("2026-12-22T02:00:00.000Z") / 1000),
      archived = 0,
      originator = "T3 Code",
      model = "gpt-6.3-astra",
      source = "vscode",
      unreadTurn = null,
      revision = null,
    }) {
      codex
        .prepare(
          `INSERT INTO threads (id, updated_at, updated_at_ms, source, archived, model, originator)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, updatedAt, updatedAtMs, source, archived, model, originator);
      if (revision !== null) {
        codex
          .prepare("INSERT INTO thread_read_receipts (thread_id, first_unread_turn, revision) VALUES (?, ?, ?)")
          .run(id, unreadTurn, revision);
      }
    },
    close() {
      t3.close();
      codex.close();
    },
  };
}

describe("planCleanup", () => {
  test("marks read and archives superseded idle T3 Astra sessions even when T3 thread was not visited since", () => {
    const f = makeFixture();
    f.addT3Thread({
      threadId: "t-dispatcher",
      activeProviderThreadId: "pt-current",
      payload: { lastVisitedAt: "2026-12-22T01:00:00.000Z" },
    });
    f.addProviderThread({ providerThreadId: "pt-old-unread", threadId: "t-dispatcher", nativeId: "cx-old-unread" });
    f.addProviderThread({ providerThreadId: "pt-old-read", threadId: "t-dispatcher", nativeId: "cx-old-read" });
    f.addProviderThread({
      providerThreadId: "pt-current",
      threadId: "t-dispatcher",
      nativeId: "cx-current",
      status: "idle",
    });

    f.addCodexThread({
      id: "cx-old-unread",
      updatedAtMs: Date.parse("2026-12-22T02:00:00.000Z"),
      unreadTurn: "turn-1",
      revision: "rev-1",
    });
    f.addCodexThread({
      id: "cx-old-read",
      updatedAtMs: Date.parse("2026-12-22T02:05:00.000Z"),
      unreadTurn: null,
      revision: "rev-2",
    });
    // Current active provider session has an unvisited reply and must stay unread and unarchived.
    f.addCodexThread({
      id: "cx-current",
      updatedAtMs: Date.parse("2026-12-22T02:10:00.000Z"),
      unreadTurn: "turn-3",
      revision: "rev-3",
    });
    f.close();

    const plan = planCleanup(f.t3DbPath, f.codexDbPath);
    expect(plan.markRead).toEqual([{ threadId: "cx-old-unread", revision: "rev-1", reason: "superseded" }]);
    expect(plan.archive).toEqual([
      { threadId: "cx-old-unread", reason: "superseded" },
      { threadId: "cx-old-read", reason: "superseded" },
    ]);
  });

  test("handles settled, re-settled (settledAt > unsettledAt), archived, deleted, and unsettled T3 threads", () => {
    const f = makeFixture();

    // Settled once (unsettledAt null) and unread
    f.addT3Thread({
      threadId: "t-settled",
      activeProviderThreadId: "pt-settled",
      payload: { settledOverride: "settled", settledAt: "2026-12-22T02:30:00.000Z", unsettledAt: null },
    });
    f.addProviderThread({ providerThreadId: "pt-settled", threadId: "t-settled", nativeId: "cx-settled" });
    f.addCodexThread({ id: "cx-settled", unreadTurn: "u1", revision: "r-settled" });

    // Re-settled: unsettled earlier, then settled again later
    f.addT3Thread({
      threadId: "t-resettled",
      activeProviderThreadId: "pt-resettled",
      payload: {
        settledOverride: "settled",
        unsettledAt: "2026-12-22T02:31:15.519Z",
        settledAt: "2026-12-22T02:35:10.823Z",
      },
    });
    f.addProviderThread({ providerThreadId: "pt-resettled", threadId: "t-resettled", nativeId: "cx-resettled" });
    f.addCodexThread({ id: "cx-resettled", unreadTurn: "u2", revision: "r-resettled" });

    // Stale settledAt <= unsettledAt: must NOT be treated as settled
    f.addT3Thread({
      threadId: "t-reopened",
      activeProviderThreadId: "pt-reopened",
      payload: {
        settledOverride: "settled",
        settledAt: "2026-12-22T02:30:00.000Z",
        unsettledAt: "2026-12-22T02:31:00.000Z",
      },
    });
    f.addProviderThread({ providerThreadId: "pt-reopened", threadId: "t-reopened", nativeId: "cx-reopened" });
    f.addCodexThread({ id: "cx-reopened", unreadTurn: "u3", revision: "r-reopened" });

    // T3 archived_at set without settledOverride
    f.addT3Thread({
      threadId: "t-arch",
      activeProviderThreadId: "pt-arch",
      archivedAt: "2026-12-22T02:40:00.000Z",
    });
    f.addProviderThread({ providerThreadId: "pt-arch", threadId: "t-arch", nativeId: "cx-arch" });
    f.addCodexThread({ id: "cx-arch" });

    // T3 deleted_at set
    f.addT3Thread({
      threadId: "t-del",
      activeProviderThreadId: "pt-del",
      deletedAt: "2026-12-22T02:41:00.000Z",
    });
    f.addProviderThread({ providerThreadId: "pt-del", threadId: "t-del", nativeId: "cx-del" });
    f.addCodexThread({ id: "cx-del" });
    f.close();

    const plan = planCleanup(f.t3DbPath, f.codexDbPath);
    expect(plan.markRead).toEqual([
      { threadId: "cx-resettled", revision: "r-resettled", reason: "settled" },
      { threadId: "cx-settled", revision: "r-settled", reason: "settled" },
    ]);
    expect(plan.archive).toEqual([
      { threadId: "cx-arch", reason: "settled" },
      { threadId: "cx-del", reason: "settled" },
      { threadId: "cx-resettled", reason: "settled" },
      { threadId: "cx-settled", reason: "settled" },
    ]);
  });

  test("marks visited idle open sessions read without archiving, and preserves unvisited replies, active runs, and native Codex threads", () => {
    const f = makeFixture();

    // Visited after update (using updated_at fallback when updated_at_ms is null)
    f.addT3Thread({
      threadId: "t-visited",
      activeProviderThreadId: "pt-visited",
      payload: { lastVisitedAt: "2026-12-22T02:00:00.000Z" },
    });
    f.addProviderThread({ providerThreadId: "pt-visited", threadId: "t-visited", nativeId: "cx-visited" });
    f.addCodexThread({
      id: "cx-visited",
      updatedAtMs: null,
      updatedAt: Math.floor(Date.parse("2026-12-22T02:00:00.000Z") / 1000),
      unreadTurn: "u1",
      revision: "r-visited",
    });

    // Unvisited newer reply (1ms after lastVisitedAt)
    f.addT3Thread({
      threadId: "t-newer",
      activeProviderThreadId: "pt-newer",
      payload: { lastVisitedAt: "2026-12-22T02:00:00.000Z" },
    });
    f.addProviderThread({ providerThreadId: "pt-newer", threadId: "t-newer", nativeId: "cx-newer" });
    f.addCodexThread({
      id: "cx-newer",
      updatedAtMs: Date.parse("2026-12-22T02:00:00.001Z"),
      unreadTurn: "u2",
      revision: "r-newer",
    });

    // Still active provider thread: never touched even if settled/visited
    f.addT3Thread({
      threadId: "t-active",
      activeProviderThreadId: "pt-active",
      payload: {
        settledOverride: "settled",
        settledAt: "2026-12-22T03:00:00.000Z",
        lastVisitedAt: "2026-12-22T03:00:00.000Z",
      },
    });
    f.addProviderThread({
      providerThreadId: "pt-active",
      threadId: "t-active",
      nativeId: "cx-active",
      status: "active",
    });
    f.addCodexThread({ id: "cx-active", unreadTurn: "u3", revision: "r-active" });

    // Native Codex Desktop thread (not T3 Code)
    f.addCodexThread({ id: "cx-native", originator: "Codex Desktop", unreadTurn: "u4", revision: "r-native" });

    // T3 subagent session (source != vscode) and non-Astra model and already archived
    f.addT3Thread({
      threadId: "t-filters",
      activeProviderThreadId: "pt-none",
      payload: { settledOverride: "settled", settledAt: "2026-12-22T03:00:00.000Z" },
    });
    f.addProviderThread({ providerThreadId: "pt-sub", threadId: "t-filters", nativeId: "cx-sub" });
    f.addCodexThread({ id: "cx-sub", source: '{"subagent":{"thread_spawn":{}}}', unreadTurn: "u5", revision: "r-sub" });
    f.addProviderThread({ providerThreadId: "pt-other-model", threadId: "t-filters", nativeId: "cx-other-model" });
    f.addCodexThread({ id: "cx-other-model", model: "gpt-6", unreadTurn: "u6", revision: "r-other-model" });
    f.addProviderThread({ providerThreadId: "pt-archived", threadId: "t-filters", nativeId: "cx-archived" });
    f.addCodexThread({ id: "cx-archived", archived: 1, unreadTurn: "u7", revision: "r-archived" });
    f.close();

    const plan = planCleanup(f.t3DbPath, f.codexDbPath);
    expect(plan.markRead).toEqual([{ threadId: "cx-visited", revision: "r-visited", reason: "visited" }]);
    expect(plan.archive).toEqual([]);
  });

  test("does not touch a Codex session shared by an open active T3 thread even if another T3 thread settled it", () => {
    const f = makeFixture();
    f.addT3Thread({
      threadId: "t-settled",
      activeProviderThreadId: "pt-a",
      payload: { settledOverride: "settled", settledAt: "2026-12-22T03:00:00.000Z" },
    });
    f.addT3Thread({
      threadId: "t-open",
      activeProviderThreadId: "pt-b",
      payload: { lastVisitedAt: "2026-12-22T01:00:00.000Z" },
    });
    f.addProviderThread({ providerThreadId: "pt-a", threadId: "t-settled", nativeId: "cx-shared" });
    f.addProviderThread({ providerThreadId: "pt-b", threadId: "t-open", nativeId: "cx-shared" });
    f.addCodexThread({ id: "cx-shared", unreadTurn: "u1", revision: "r-shared" });
    f.close();

    expect(planCleanup(f.t3DbPath, f.codexDbPath)).toEqual({ markRead: [], archive: [] });
  });
});

describe("applyCleanup", () => {
  test("dry-run reports candidates without opening codex app-server", async () => {
    const f = makeFixture();
    f.addT3Thread({
      threadId: "t1",
      activeProviderThreadId: "pt1",
      payload: { settledOverride: "settled", settledAt: "2026-12-22T03:00:00.000Z" },
    });
    f.addProviderThread({ providerThreadId: "pt1", threadId: "t1", nativeId: "cx1" });
    f.addCodexThread({ id: "cx1", unreadTurn: "u1", revision: "r1" });
    f.close();

    let opened = false;
    const report = await applyCleanup(f.t3DbPath, f.codexDbPath, {
      apply: false,
      openRpc: async () => {
        opened = true;
        throw new Error("should not open");
      },
    });
    expect(opened).toBe(false);
    expect(report.markRead).toHaveLength(1);
    expect(report.archive).toHaveLength(1);
    expect(report.applied).toEqual({ markedRead: 0, archived: 0, skippedActiveWriter: 0, skippedChanged: 0 });
  });

  test("marks read before archiving, re-checks SQLite before each call, and skips active-writer errors", async () => {
    const f = makeFixture();
    f.addT3Thread({
      threadId: "t1",
      activeProviderThreadId: "pt-new",
      payload: {},
    });
    f.addProviderThread({ providerThreadId: "pt-1", threadId: "t1", nativeId: "cx-1" });
    f.addProviderThread({ providerThreadId: "pt-2", threadId: "t1", nativeId: "cx-2" });
    f.addCodexThread({ id: "cx-1", updatedAtMs: 1000, unreadTurn: "u1", revision: "rev-1" });
    f.addCodexThread({ id: "cx-2", updatedAtMs: 2000, unreadTurn: "u2", revision: "rev-2" });

    const calls: { method: string; params: Record<string, unknown> }[] = [];
    const fakeRpc: RpcClient = {
      async call(method, params) {
        calls.push({ method, params });
        if (method === "thread/readState/update" && params.threadId === "cx-1") {
          // Simulate cx-2 receiving a newer revision mid-run so re-check skips its stale revision.
          f.codex.prepare("UPDATE thread_read_receipts SET revision = 'rev-2-new' WHERE thread_id = 'cx-2'").run();
        }
        if (method === "thread/archive" && params.threadId === "cx-1") {
          throw new Error("thread already has an active writer");
        }
      },
      async close() {},
    };

    const report = await applyCleanup(f.t3DbPath, f.codexDbPath, {
      apply: true,
      openRpc: async () => fakeRpc,
    });
    f.close();

    expect(calls).toEqual([
      {
        method: "thread/readState/update",
        params: { threadId: "cx-1", expectedRevision: "rev-1", operation: { type: "read" } },
      },
      { method: "thread/archive", params: { threadId: "cx-1" } },
      { method: "thread/archive", params: { threadId: "cx-2" } },
    ]);
    expect(report.applied).toEqual({
      markedRead: 1,
      archived: 1,
      skippedActiveWriter: 1,
      skippedChanged: 1,
    });
  });

  test("honors --one by stopping after the first applied RPC", async () => {
    const f = makeFixture();
    f.addT3Thread({
      threadId: "t1",
      activeProviderThreadId: "pt-new",
      payload: {},
    });
    f.addProviderThread({ providerThreadId: "pt-1", threadId: "t1", nativeId: "cx-1" });
    f.addCodexThread({ id: "cx-1", unreadTurn: "u1", revision: "rev-1" });
    f.close();

    const calls: string[] = [];
    const report = await applyCleanup(f.t3DbPath, f.codexDbPath, {
      apply: true,
      one: true,
      openRpc: async () => ({
        async call(method) {
          calls.push(method);
        },
        async close() {},
      }),
    });
    expect(calls).toEqual(["thread/readState/update"]);
    expect(report.applied.markedRead).toBe(1);
    expect(report.applied.archived).toBe(0);
  });
});

describe("openCodexRpc and CLI", () => {
  test("speaks JSON-RPC over stdio with a spawned app-server process and shuts down cleanly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "t3-codex-rpc-"));
    temps.push(dir);
    const serverScript = join(dir, "fake-codex.mjs");
    writeFileSync(
      serverScript,
      `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
for await (const line of rl) {
  const msg = JSON.parse(line);
  if (msg.method === "initialized") continue;
  if (msg.method === "fail/me") {
    process.stdout.write(JSON.stringify({ id: msg.id, error: { message: "boom" } }) + "\\n");
    continue;
  }
  // Emit a notification first to verify the client ignores server notifications.
  process.stdout.write(JSON.stringify({ method: "server/notice", params: {} }) + "\\n");
  process.stdout.write(JSON.stringify({ id: msg.id, result: {} }) + "\\n");
}
`,
    );

    const rpc = await openCodexRpc(process.execPath, { args: [serverScript] });
    try {
      await rpc.call("thread/archive", { threadId: "cx-1" });
      await expect(rpc.call("fail/me", {})).rejects.toThrow("boom");
    } finally {
      await rpc.close();
    }
  });

  test("CLI prints --help, reports dry-run JSON, and exits 2 on bad flags", async () => {
    const help = await run(["--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("https://github.com/pingdotgg/t3code/discussions/62290");
    expect(help.stdout).toContain("--apply");

    const bad = await run(["--unknown-flag"]);
    expect(bad.code).toBe(2);

    const f = makeFixture();
    f.addT3Thread({
      threadId: "t1",
      activeProviderThreadId: "pt-new",
      payload: {},
    });
    f.addProviderThread({ providerThreadId: "pt-old", threadId: "t1", nativeId: "cx-old" });
    f.addCodexThread({ id: "cx-old", unreadTurn: "u1", revision: "rev-1" });
    f.close();

    const dryRun = await run(["--t3-db", f.t3DbPath, "--codex-db", f.codexDbPath, "--json"]);
    expect(dryRun.code).toBe(0);
    const parsed = JSON.parse(dryRun.stdout);
    expect(parsed.apply).toBe(false);
    expect(parsed.markRead).toEqual([{ threadId: "cx-old", revision: "rev-1", reason: "superseded" }]);
    expect(parsed.archive).toEqual([{ threadId: "cx-old", reason: "superseded" }]);
  });
});
