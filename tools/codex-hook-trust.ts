// Codex skips a hook until its user trusts it, and tells the agent nothing, so the rules look installed and never run.
// This asks Codex itself, over the interface its /hooks screen uses, and trusts one command only.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

/** What makes a hook ours: the same command under another event or matcher guards nothing. */
export interface GuardHook {
  command: string;
  matcher: string;
}
interface Hook {
  key: string;
  eventName: string;
  matcher: string | null;
  command?: string;
  source: string;
  enabled: boolean;
  currentHash: string;
  trustStatus: string;
}
type Call = (method: string, params: object) => Promise<unknown>;

// Codex answers in about a second; this long means it never will.
const TIMEOUT_MS = 30_000;

/** Run `ask` against Codex's app server, or return undefined when Codex is not installed. */
export async function withCodex<T>(ask: (call: Call) => Promise<T>): Promise<T | undefined> {
  const stand = process.env.AGENTS_CODEX;
  const [file, args] = stand ? [process.execPath, [stand]] : ["codex", []];
  const server = spawn(file, [...args, "app-server"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const waiting = new Map<number, (message: { result?: unknown; error?: { message: string } }) => void>();
  createInterface({ input: server.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  });
  server.stdin.on("error", () => {});
  let timer: NodeJS.Timeout | undefined;
  const stopped = new Promise<undefined>((done, fail) => {
    server.on("error", (e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? done(undefined) : fail(e)));
    server.on("exit", (code) => fail(new Error(`codex app-server stopped with exit code ${code}`)));
    timer = setTimeout(() => fail(new Error("codex app-server did not answer")), TIMEOUT_MS);
  });
  const send = (message: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  let last = 0;
  const call: Call = (method, params) =>
    new Promise((done, fail) => {
      const id = ++last;
      waiting.set(id, ({ result, error }) => (error ? fail(new Error(`${method}: ${error.message}`)) : done(result)));
      send({ id, method, params });
    });
  const answered = async () => {
    await call("initialize", {
      clientInfo: { name: "install-home", version: "1" },
      capabilities: { experimentalApi: true },
    });
    send({ method: "initialized" });
    return ask(call);
  };
  try {
    return await Promise.race([answered(), stopped]);
  } finally {
    clearTimeout(timer);
    stopped.catch(() => {});
    server.kill();
  }
}

async function ourHooks(call: Call, ours: GuardHook): Promise<Hook[]> {
  const { data } = (await call("hooks/list", { cwds: [process.cwd()] })) as { data: { hooks: Hook[] }[] };
  return data
    .flatMap((entry) => entry.hooks)
    .filter(
      (hook) =>
        hook.source === "user" &&
        hook.eventName === "preToolUse" &&
        hook.matcher === ours.matcher &&
        hook.command === ours.command,
    );
}

const runs = (hooks: Hook[]): boolean =>
  hooks.length > 0 && hooks.every((h) => h.enabled && h.trustStatus === "trusted");

/** Whether Codex runs this hook before each tool call, or undefined when Codex is not installed. */
export const codexRunsHook = (ours: GuardHook): Promise<boolean | undefined> =>
  withCodex(async (call) => runs(await ourHooks(call, ours)));

/** Trust this hook, and check that Codex now runs it. */
export const trustCodexHook = (ours: GuardHook): Promise<boolean | undefined> =>
  withCodex(async (call) => {
    const hooks = await ourHooks(call, ours);
    if (!hooks.length)
      throw new Error("Codex does not list the hook; is its home folder somewhere other than ~/.codex?");
    const state = Object.fromEntries(hooks.map((hook) => [hook.key, { trusted_hash: hook.currentHash }]));
    await call("config/batchWrite", {
      edits: [{ keyPath: "hooks.state", value: state, mergeStrategy: "upsert" }],
      reloadUserConfig: true,
    });
    if (!runs(await ourHooks(call, ours)))
      throw new Error("Codex still does not run the hook; open codex and check it in /hooks");
    return true;
  });
