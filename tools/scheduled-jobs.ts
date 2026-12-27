// Jobs this machine runs by itself: Windows scheduled tasks, and macOS launch agents.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface WindowsTask {
  name: string;
  execute: string;
  arguments: string;
  description: string;
  everyMinutes: number;
  limitMinutes: number;
}

export function lastingNode(node = process.execPath): string {
  const version = /([\\/]installs[\\/]node[\\/])(\d+)(?:\.\d+\.\d+)?(?=[\\/])/;
  const global = node.replace(version, "$1global");
  if (existsSync(global)) return global;
  const major = node.replace(version, "$1$2");
  return existsSync(major) ? major : node;
}

// Three missed checks warrant a warning. A nonempty marker means we've already allowed one long sleep.
export const WATCH_MINUTES = 30;
const MIN_AGE = WATCH_MINUTES * 0.5 * 60;
const MAX_AGE = WATCH_MINUTES * 1.5 * 60;
const WARNING = "Agent rules stopped updating. Check Node and run pnpm install-home --apply in the agents repo.";

export function watchUpdatesVbs(waiting: string): string {
  return [
    'Set fs = CreateObject("Scripting.FileSystemObject")',
    `marker = "${waiting}"`,
    "age = 0",
    "graceUsed = False",
    "If fs.FileExists(marker) Then",
    "  Set previous = fs.GetFile(marker)",
    '  age = DateDiff("s", previous.DateLastModified, Now)',
    "  graceUsed = previous.Size > 0",
    "End If",
    "Set pending = fs.CreateTextFile(marker, True)",
    `If graceUsed Or age > ${MAX_AGE} Then pending.Write "1"`,
    "pending.Close",
    `If age >= ${MIN_AGE} And (graceUsed Or age <= ${MAX_AGE}) Then`,
    `  CreateObject("WScript.Shell").Popup "${WARNING}", 0, "Agent updates", vbExclamation`,
    "End If",
    "",
  ].join("\r\n");
}

export function watchUpdatesMac(waiting: string): string[] {
  const script = `on run argv
  set marker to item 1 of argv
  set age to 0
  set graceUsed to false
  try
    set previousInfo to info for (POSIX file marker)
    set age to (current date) - (modification date of previousInfo)
    set graceUsed to (size of previousInfo) > 0
  end try
  if graceUsed or age > ${MAX_AGE} then
    do shell script "printf 1 > " & quoted form of marker
  else
    do shell script "/usr/bin/touch " & quoted form of marker
  end if
  if age >= ${MIN_AGE} and (graceUsed or age <= ${MAX_AGE}) then display alert "Agent updates" message "${WARNING}" as warning
end run`;
  return ["/usr/bin/osascript", "-e", script, waiting];
}

/** Runs `script` with wscript through the launcher at `vbs`, which shows no window. */
export function hiddenTask(
  vbs: string,
  task: Omit<WindowsTask, "execute" | "arguments">,
  allowDialogs = false,
): WindowsTask {
  const execute = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "wscript.exe");
  return { ...task, execute, arguments: `${allowDialogs ? "" : "//B "}//Nologo "${vbs}"` };
}

export interface ScheduledTaskInfo {
  exists: boolean;
  execute?: string;
  arguments?: string;
  description?: string;
  enabled?: boolean;
  /** As Windows writes them: PT10M is ten minutes. */
  every?: string;
  limit?: string;
}

/** Generate a tiny WSH launcher so Windows Task Scheduler runs node.exe with no console window flash. */
export function hiddenNodeVbs(nodeExe: string, scriptPath: string, why: string): string {
  const quoteVbs = (value: string) => value.replaceAll('"', '""');
  const command = `""${quoteVbs(nodeExe)}"" ""${quoteVbs(scriptPath)}"" --apply`;
  return [
    `' ${why}`,
    'Set sh = CreateObject("WScript.Shell")',
    `code = sh.Run("${command}", 0, True)`,
    "WScript.Quit code",
    "",
  ].join("\r\n");
}

export function scheduledTaskMatches(current: ScheduledTaskInfo, want: Omit<WindowsTask, "name">): boolean {
  if (!current.exists) return false;
  return (
    (current.execute ?? "").trim().toLowerCase() === want.execute.trim().toLowerCase() &&
    (current.arguments ?? "").trim().toLowerCase() === want.arguments.trim().toLowerCase() &&
    (current.description ?? "").trim() === want.description.trim() &&
    current.enabled === true &&
    current.every === `PT${want.everyMinutes}M` &&
    current.limit === `PT${want.limitMinutes}M`
  );
}

export function queryScheduledTask(taskName: string): ScheduledTaskInfo {
  const script = [
    "$t = Get-ScheduledTask -TaskName $env:AGENTS_TASK_NAME -ErrorAction SilentlyContinue",
    "if (-not $t) { '{\"exists\":false}' } else {",
    "  $a = $t.Actions | Select-Object -First 1",
    "  @{ exists = $true; execute = [string]$a.Execute; arguments = [string]$a.Arguments; description = [string]$t.Description; enabled = [bool]$t.Settings.Enabled; every = [string]($t.Triggers | Select-Object -First 1).Repetition.Interval; limit = [string]$t.Settings.ExecutionTimeLimit } | ConvertTo-Json -Compress",
    "}",
  ].join("\n");
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, AGENTS_TASK_NAME: taskName },
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `powershell exited with ${result.status ?? "error"}`);
  }
  return JSON.parse(result.stdout.trim() || '{"exists":false}') as ScheduledTaskInfo;
}

export function registerScheduledTask(want: WindowsTask): void {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$action = New-ScheduledTaskAction -Execute $env:AGENTS_TASK_EXE -Argument $env:AGENTS_TASK_ARGS",
    "$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes $env:AGENTS_TASK_EVERY)",
    "$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes $env:AGENTS_TASK_LIMIT) -MultipleInstances IgnoreNew",
    "Register-ScheduledTask -TaskName $env:AGENTS_TASK_NAME -Description $env:AGENTS_TASK_DESC -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null",
  ].join("\n");
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: {
      ...process.env,
      AGENTS_TASK_NAME: want.name,
      AGENTS_TASK_DESC: want.description,
      AGENTS_TASK_EXE: want.execute,
      AGENTS_TASK_ARGS: want.arguments,
      AGENTS_TASK_EVERY: String(want.everyMinutes),
      AGENTS_TASK_LIMIT: String(want.limitMinutes),
    },
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `powershell exited with ${result.status ?? "error"}`);
  }
}

const escapeXml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function launchAgent(
  label: string,
  command: string[],
  everyMinutes: number,
  path = process.env.PATH ?? "",
): string {
  const strings = command.map((part) => `<string>${escapeXml(part)}</string>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${strings}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${escapeXml(path)}</string></dict>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>${everyMinutes * 60}</integer>
</dict></plist>
`;
}

/** Whether two agents differ in more than PATH, which is not the same in every shell. */
export function sameLaunchAgent(a: string, b: string): boolean {
  const plain = (text: string) => text.replace(/(<key>PATH<\/key><string>)[^<]*/, "$1");
  return plain(a) === plain(b);
}

const agentFile = (label: string): string => join(homedir(), "Library", "LaunchAgents", `${label}.plist`);
const launchctl = (...args: string[]) => spawnSync("launchctl", args, { encoding: "utf8", windowsHide: true });
const domain = (): string => `gui/${process.getuid?.()}`;

export function launchAgentMatches(label: string, want: string, samePath: boolean, executable: string): boolean {
  const file = agentFile(label);
  if (!existsSync(file)) return false;
  const now = readFileSync(file, "utf8");
  if (samePath ? now !== want : !sameLaunchAgent(now, want)) return false;
  const live = launchctl("print", `${domain()}/${label}`);
  return live.status === 0 && live.stdout.split("\n").some((line) => line.trim() === `program = ${executable}`);
}

export async function startLaunchAgent(label: string, want: string, nextLogin = false): Promise<void> {
  const file = agentFile(label);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, want);
  // Booting out our own job would kill the installer. launchd reads the new command at login.
  if (nextLogin) return;
  launchctl("bootout", `${domain()}/${label}`);
  // The old one can still be stopping, and launchd refuses the new one until it has gone.
  for (let tries = 0; tries < 50 && launchctl("print", `${domain()}/${label}`).status === 0; tries++)
    await new Promise((done) => setTimeout(done, 200));
  const started = launchctl("bootstrap", domain(), file);
  if (started.status !== 0) throw new Error(started.stderr.trim() || "launchctl could not start it");
}
