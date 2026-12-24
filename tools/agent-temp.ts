// Windows virus scanning slows every file written to the user's temp folder on C:, so agents get one on the Dev Drive.
import { spawnSync } from "node:child_process";
import { withCodex } from "./codex-hook-trust.ts";

/** The agents' temp folder, or undefined where D: is not a Dev Drive. */
export function agentTemp(): string | undefined {
  const stand = process.env.AGENTS_TEMP;
  if (stand !== undefined) return stand || undefined;
  if (process.platform !== "win32") return undefined;
  // A Dev Drive is always ReFS; Windows tells only an administrator whether a drive is one.
  const format = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", "[IO.DriveInfo]::new('D').DriveFormat"],
    { encoding: "utf8", windowsHide: true },
  );
  return format.stdout?.trim() === "ReFS" ? "D:\\tmp\\agents" : undefined;
}

// TMPDIR is for Git Bash, whose mktemp ignores the other two. Without PYTHONUTF8, Python on Windows prints in the PC's
// old code page and crashes on a character it lacks, such as an arrow.
export const commandVariables = (folder: string) => ({ TEMP: folder, TMP: folder, TMPDIR: folder, PYTHONUTF8: "1" });

/** Whether the commands Codex starts get this temp folder, or undefined when Codex is not installed. */
export const codexUsesTemp = (folder: string): Promise<boolean | undefined> =>
  withCodex(async (call) => {
    const { config } = (await call("config/read", { includeLayers: false })) as {
      config: { shell_environment_policy?: { set?: Record<string, string> | null } | null };
    };
    const set = config.shell_environment_policy?.set;
    return Object.entries(commandVariables(folder)).every(([name, value]) => set?.[name] === value);
  });

/** Codex writes its own config.toml, which keeps every other setting and comment in it. */
export const setCodexTemp = (folder: string): Promise<unknown> =>
  withCodex((call) =>
    call("config/batchWrite", {
      edits: [{ keyPath: "shell_environment_policy.set", value: commandVariables(folder), mergeStrategy: "upsert" }],
      reloadUserConfig: true,
    }),
  );
