// A PreToolUse hook for Claude Code, Codex (run with --codex) and Antigravity: enforces hard safety and git invariants (explicit commit paths, no
// AI attribution, green checks before merge or push to main, no edits to installed copies, and no skills searched for on
// or installed from the public marketplace), refuses piping `mise run check`/`test` into an output filter, and refuses
// two ways a command hangs: a long foreground sleep in Claude Code, which the rule against polling did not stop, and a
// `cat > file` that waits for typing.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const antigravity = Boolean(input.toolCall);
const codex = process.argv.includes("--codex");
const args = input.toolCall?.args ?? input.tool_input ?? {};
const tool = String(input.toolCall?.name ?? input.tool_name ?? "");
const command = String(args.CommandLine ?? args.command ?? "");
// Codex edits by patch, which names each file it touches, relative to the session's folder.
const patched = [...command.matchAll(/^[ \t]*\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+?)\s*$/gm)].map((m) =>
  resolve(input.cwd ?? ".", m[1]),
);
const files = (tool === "apply_patch" ? patched : [String(args.Path ?? args.TargetFile ?? args.file_path ?? "")]).map(
  (path) => path.replaceAll("\\", "/").toLowerCase(),
);
const home = homedir().replaceAll("\\", "/").toLowerCase();
const expandHome = (p) => String(p).replace(/^~(?=[\\/]|$)/, homedir());

let fromRepo = [];
try {
  const ours = JSON.parse(readFileSync(`${homedir()}/.agents/installed-skills.json`, "utf8"));
  fromRepo = ours.flatMap((name) => [".claude", ".agents"].map((root) => `${root}/skills/${name}/`));
} catch {}
const installed = [
  ...fromRepo,
  ".claude/hooks/require-skill.mjs",
  ".agents/choose-subagent-model.mjs",
  ".claude/agents.md",
  ".claude/claude.md",
  ".codex/agents.md",
  ".gemini/agents.md",
].some((p) => files.some((file) => file.startsWith(`${home}/${p}`)));

const at = (name, rest) => new RegExp(`(^|[;&|(\\n]\\s*)${name}(\\.exe)?\\b[^;&|\\n]*?\\b${rest}`);
const git = (sub) =>
  new RegExp(`(^|[;&|(\\n]\\s*)git(\\.exe)?(\\s+(-[cC]\\s+("[^"]*"|'[^']*'|\\S+)|--[\\w-]+(=\\S+)?))*\\s+${sub}`);
const mergeApi = at("gh", "api\\b[^;&|\\n]*\\/pulls\\/\\d+\\/merge\\b");
const commit = git("commit\\b");
// Not `commit-tree` or `commit-graph`, which leave what is staged alone.
const commitsStaged = git("commit(?![\\w-])");

function refuse(message) {
  if (antigravity) {
    console.log(JSON.stringify({ decision: "deny", reason: message }));
    process.exit(0);
  }
  console.error(message);
  process.exit(2);
}

function allow() {
  if (antigravity) console.log(JSON.stringify({ decision: "allow" }));
  process.exit(0);
}

const SP = "\u0001";
const runner = /\b(?:(?:ba|z)?sh|pwsh|powershell)(?:\.exe)?(?:\s+-\w+)*\s+-(?:\w*c|Command)\s*$|\bcmd(?:\.exe)?\s+\/[ck]\s*$/i;
const unquoted = (script) =>
  script.replace(/\\"/g, "\u0002").replace(/"([^"]*)"|'([^']*)'/g, (_m, d, s, at, all) => {
    const text = d ?? s;
    if (runner.test(all.slice(0, at))) return `; ${text}`;
    return /[;&|\n]/.test(text) ? '""' : text.replaceAll(" ", SP);
  });
const plain = unquoted(command);

function folderAt(index, also) {
  let dir = args.Cwd || input.cwd || input.workspacePaths?.[0];
  const moves = /(?:^|[;&|(\n]\s*)(?:cd|chdir|pushd|Set-Location|sl|Push-Location)(?:\s+-(?:Literal)?Path|\s+--)?\s+([^\s;&|)]+)/gi;
  const to = [...plain.slice(0, index).matchAll(moves)].map((m) => m[1]);
  for (let path of [...to, also].filter((p) => p && p !== "-")) {
    path = path.replaceAll(SP, " ").replace(/^~(?=\/|\\|$)/, homedir());
    path = path.replace(/\$\{?(?:env:)?(\w+)\}?|%(\w+)%/gi, (m, a, b) => process.env[a ?? b] ?? m);
    if (process.platform === "win32") path = path.replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:");
    dir = resolve(dir ?? ".", path);
  }
  return dir;
}

function gh(args, cwd) {
  const [file, pre] = process.env.REQUIRE_SKILL_GH ? [process.execPath, [process.env.REQUIRE_SKILL_GH]] : ["gh", []];
  const done = spawnSync(file, [...pre, ...args], { cwd, encoding: "utf8", timeout: 20_000 });
  return { status: done.status, out: `${done.stdout ?? ""}${done.stderr ?? ""}` };
}

// Claude Code's cloud sessions refuse GitHub's GraphQL, which `gh pr checks` uses, so fall back to REST.
function restChecks(selector, repo, cwd) {
  const url = String(selector[0] ?? "").match(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/);
  const [slug, number] = url ? [url[1], url[2]] : [repo ?? "{owner}/{repo}", selector[0]];
  if (!/^\d+$/.test(number ?? "")) return null;
  const head = gh(["api", `repos/${slug}/pulls/${number}`, "--jq", ".head.sha"], cwd);
  if (head.status !== 0) return null;
  const commitSha = `repos/${slug}/commits/${head.out.trim()}`;
  const runs = gh(
    ["api", "--paginate", `${commitSha}/check-runs?per_page=100`, "--jq", '.check_runs[] | [.name, .status, .conclusion // ""] | @tsv'],
    cwd,
  );
  const statusJq =
    '.statuses[] | [.context, (if .state == "pending" then "queued" else "completed" end), (if .state == "success" then "success" else "failure" end)] | @tsv';
  const statuses = gh(["api", "--paginate", `${commitSha}/status?per_page=100`, "--jq", statusJq], cwd);
  if (runs.status !== 0 || statuses.status !== 0) return null;
  const rows = `${runs.out}\n${statuses.out}`
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, status, conclusion] = line.split("\t");
      if (status !== "completed") return `${name}\tpending`;
      return ["success", "skipped", "neutral"].includes(conclusion) ? `${name}\tpass` : `${name}\tfail`;
    });
  const status = rows.some((r) => r.endsWith("\tfail")) ? 1 : rows.some((r) => r.endsWith("\tpending")) ? 8 : 0;
  return { status, out: rows.join("\n") };
}

function green(selector, repo, auto, cwd) {
  let checks = gh(["pr", "checks", ...selector, ...(repo ? ["--repo", repo] : [])], cwd);
  if (/GraphQL is not available/i.test(checks.out)) checks = restChecks(selector, repo, cwd) ?? checks;
  if (checks.status === 0 || /no checks reported/i.test(checks.out)) return;
  const rows = checks.out.split("\n").filter((l) => /\t(fail|pending|cancel|skipping)/i.test(l));
  if (checks.status === null || (!rows.length && checks.status !== 8))
    refuse(`gh could not tell whether the checks passed (${checks.out.trim().slice(0, 200) || "no answer"}), asked in ${cwd}; fix gh, or pass --repo <owner>/<repo>.`);
  const failed = rows.filter((l) => /\t(fail|cancel)/i.test(l));
  if (auto && !failed.length) return;
  const named = (failed.length ? failed : rows).map((l) => l.split("\t").slice(0, 2).join(": ")).slice(0, 5);
  refuse(`Merge only once the checks pass (\`gh pr checks <number> --watch\` exits 0): ${named.join(", ")}. Fix a failure first.`);
}

const VALUED = new Set(["-R", "--repo", "-t", "--subject", "-b", "--body", "-F", "--body-file", "-A", "--author-email", "--match-head-commit"]);
function merges(text) {
  const found = [];
  for (const m of text.matchAll(/(?:^|[;&|(\n]\s*)((?:\w+=\S*\s+)*)gh(?:\.exe)?\s+pr\s+merge\b([^;&|\n)]*)/g)) {
    const words = m[2].trim().split(/\s+/).filter(Boolean);
    if (words.includes("--help") || words.includes("-h")) continue;
    let selector = [], repo = m[1].match(/\bGH_REPO=(\S+)/)?.[1], auto = false;
    for (let i = 0; i < words.length; i++) {
      const [flag, value] = words[i].split(/=(.*)/s);
      if (flag === "--auto") auto = true;
      if (VALUED.has(flag)) {
        const v = value ?? words[++i];
        if (flag === "-R" || flag === "--repo") repo = v;
      } else if (!flag.startsWith("-") && !selector.length) selector = [flag];
    }
    found.push({ selector, repo, auto, cwd: folderAt(m.index) });
  }
  return found;
}

const PUSH_VALUED = new Set(["-o", "--push-option", "--receive-pack", "--exec", "--repo"]);
function pushesToMain(text) {
  const found = [];
  const flags = /(?:\s+(?:-[cC]\s+\S+|--[\w-]+(?:=\S+)?))*/.source;
  for (const m of text.matchAll(new RegExp(`(?:^|[;&|(\\n]\\s*)(?:\\w+=\\S*\\s+)*git(?:\\.exe)?(${flags})\\s+push\\b([^;&|\\n]*)`, "g"))) {
    const cwd = folderAt(m.index, m[1].match(/-C\s+(\S+)/)?.[1]);
    const words = m[2].trim().split(/\s+/).filter(Boolean);
    const plainWords = words.filter((w, i) => !w.startsWith("-") && !PUSH_VALUED.has(words[i - 1]));
    const remote = plainWords[0] ?? "origin";
    const refs = plainWords.slice(1);
    const branch = refs.length
      ? ""
      : spawnSync("git", ["branch", "--show-current"], { cwd, encoding: "utf8" }).stdout?.trim();
    if (
      words.some((w) => w === "--all" || w === "--mirror") ||
      refs.some((r) => /^\+?([^:]*:)?(refs\/heads\/)?(main|master)$/.test(r)) ||
      branch === "main" ||
      branch === "master"
    )
      found.push({ cwd, remote });
  }
  return found;
}

// Whether text that ends inside a command is in a loop body: bash `do ... done`, or PowerShell braces after a loop
// keyword.
function inLoop(before) {
  let depth = 0;
  for (const m of before.matchAll(/(?:^|[\s;&|({])(do|done)(?=$|[\s;&|)])/g)) depth += m[1] === "do" ? 1 : -1;
  const braces = [];
  for (const m of before.matchAll(/[{}]/g)) {
    if (m[0] === "}") braces.pop();
    else braces.push(/\b(while|until|for|foreach|do)\b[^{};]*$/i.test(before.slice(0, m.index)));
  }
  return depth > 0 || braces.includes(true);
}

const withoutHeredocs = (text) =>
  text.replace(/<<-?[ \t]*\\?(["']?)([\w-]+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, "<<");

const OWN_SKILLS = /^((https:\/\/|git@|ssh:\/\/git@)?github(\.com[/:]|:))?ColinCee\/[\w.${}-]+([/#@].*)?$/i;
const LOCAL_FOLDER = /^(\.{1,2}|~|[a-z]:|\$PWD|\$\{?(env:)?(HOME|USERPROFILE)\}?)?([\\/]|$)/i;
const SKILLS_CLI = /^(skills|add-skill)(@\S*)?$/;
const NO_VALUE = /^(-[gyl]+|--(global|yes|list|all|json|copy|dry-run|full-depth))$/;
// What a command asks the skills CLI to fetch from strangers: a marketplace search, or a source that is neither the
// author's nor a folder on this machine. The marketplace's rankings and safety badges were faked in December 2026, and
// an agent runs whatever a skill tells it to.
function strangersSkills(script) {
  const text = unquoted(
    withoutHeredocs(script)
      .replace(/@(['"])[ \t]*\r?\n[\s\S]*?\n\1@/g, '""')
      .replace(/[\\`]\r?\n/g, " ")
      .replace(/\$\(pwd\)/gi, ".")
      .replace(/"(\$\([^()"]*\))"/g, "$1"),
  ).replace(/(^|\s)#[^\n]*/g, "$1");
  const calls =
    /(?:(?:^|[\s;&|({`!])(?:(?:npx|pnpx|bunx)(?:\.cmd|\.exe)?|(?:pnpm|yarn)\s+dlx|(?:npm|pnpm)\s+(?:exec|x)|bun\s+x)\s|(?:^|[;&|({\n`])\s*(?=skills\s))([^;&|({\n)}`]*)/g;
  for (const [, call] of text.matchAll(calls)) {
    const words = call.trim().split(/\s+/);
    const cli = words.findIndex((w, i) => SKILLS_CLI.test(w) && !/^(-p|--package)$/.test(words[i - 1]));
    // Before the CLI's name come only the runner's flags and their values; anything else is another program's name.
    const before = words.slice(0, Math.max(cli, 0));
    if (cli < 0 || before.some((w, i) => !w.startsWith("-") && !/^-(?!-?y(es)?$|-$)/.test(before[i - 1] ?? ""))) continue;
    const rest = words.slice(cli + 1).filter((w) => w !== "--");
    if (rest.some((w) => w === "--help" || w === "-h")) continue;
    const verb = words[cli].startsWith("add-") ? "add" : rest.shift();
    if (/^(find|search|f|s)$/.test(verb)) return "a marketplace search";
    if (!/^(add|a|install|i|use)$/.test(verb)) continue;
    for (let i = 0, valued = false; i < rest.length; i++) {
      const word = rest[i];
      const redirect = word.match(/^[\d*]?[<>]+(.*)$/);
      if (redirect) i += redirect[1] ? 0 : 1;
      else if (word.startsWith("-")) valued = !word.includes("=") && !NO_VALUE.test(word);
      else if ((!valued || /[/:]/.test(word)) && !OWN_SKILLS.test(word) && !LOCAL_FOLDER.test(word))
        return word.replaceAll(SP, " ");
    }
  }
}

// The longest fixed sleep a command waits in the foreground, in seconds: `sleep 240`, `sleep 4m`,
// `Start-Sleep -Milliseconds 20000`. A loop that checks its condition wakes within one sleep of it, so a sleep in a
// loop body counts only from a minute up; heredoc bodies and backgrounded groups do not wait.
function longestSleep(command) {
  const text = withoutHeredocs(command)
    .replace(/\([^()]*\)[ \t]*&(?!&)/g, "")
    .replace(/\bStart-Job[ \t]*\{[^{}]*\}/gi, "");
  let most = 0;
  for (const m of text.matchAll(/(?:^|[;&|({\n]|\b(?:do|then|else))[ \t]*(?:sleep|Start-Sleep)(?:\.exe)?((?:[ \t]+-?[\w.]+)*)/gi)) {
    const words = m[1].trim().split(/\s+/);
    const scale = words.some((w) => /^-m(s|illi(seconds)?)?$/i.test(w)) ? 0.001 : 1;
    let seconds = 0;
    for (const w of words) {
      const n = w.match(/^(\d+(?:\.\d+)?)([smhd]?)$/i);
      if (n) seconds = Math.max(seconds, Number(n[1]) * { "": 1, s: 1, m: 60, h: 3600, d: 86400 }[n[2].toLowerCase()] * scale);
    }
    if (seconds < 60 && inLoop(text.slice(0, m.index + m[0].length))) continue;
    most = Math.max(most, seconds);
  }
  return most;
}

// Whether a command writes a file from a `cat` that has no input, which then waits for typing. Inside quotes, brackets,
// a loop or a pipe the input may come from outside it, so only a plain one counts.
function catWaits(command) {
  const text = withoutHeredocs(command)
    .replace(/"[^"]*"|'[^']*'/g, "_")
    .replace(/\d?>&\d/g, "");
  for (const m of text.matchAll(/(?<=^|[;&|\n])[ \t]*cat(?:[ \t]+\d?>{1,2}[ \t]*[^\s;&|<>(){}]+)+[ \t]*(?=$|[;&|\n])/g)) {
    const before = text.slice(0, m.index);
    const count = (mark) => before.split(mark).length;
    const nested = count("(") > count(")") || count("{") > count("}") || inLoop(before);
    if (!nested && !/(^|[^|])\|\s*$/.test(before)) return true;
  }
  return false;
}

// Whether a command pipes `mise run check` or `mise run test` into a filter (`tail`, `head`, `grep`, `rg`, etc.), which
// hides failures and masks the exit code.
function filteredCheck(script) {
  const text = unquoted(
    withoutHeredocs(script)
      .replace(/@(['"])[ \t]*\r?\n[\s\S]*?\n\1@/g, '""')
      .replace(/\d?>&\d/g, "")
      .replace(/[\\`]\r?\n/g, " "),
  )
    .replace(/(^|\s)#[^\n]*/g, "$1")
    .replace(/\|&/g, "|")
    .replace(/\|[ \t]*\r?\n/g, "| ");
  const lead =
    /(?:^|[;&|({\n`]\s*)(?:(?:if|elif|then|else|do|time|command|exec|nohup|!)\s+|(?:env|nice|timeout|stdbuf|caffeinate)(?:\s+(?:-[\w-]+|\d+(?:\.\d+)?[smhd]?|\w+=\S*))*\s+|\w+=\S*\s+)*/.source;
  const mise =
    /(?:[\w./\\-]*[\\/])?mise(?:\.exe)?(?:\s+(?:-[CqE]\s+\S+|-[\w-]+(?:=\S+)?))*(?:\s+(?:run|r)(?:\s+-[\w-]+(?:=\S+)?)*)?\s+(check|test)(?=$|[\s;&|)}<>])/.source;
  const pipe = new RegExp(`${lead}${mise}([^;&|\\n)}]*(?:;?\\s*[})]\\s*)*(?:\\|(?!\\|)[^;&|\\n)}]*)+)`, "gi");
  const filter =
    /\|\s*(?:(?:command|env(?:\s+(?:-[\w-]+|\w+=\S*))*|xargs(?:\s+-[\w-]+)*)\s+|\w+=\S*\s+)*(?:[\w./\\-]*[\\/])?(?:tail|head|grep|egrep|fgrep|rg|awk|gawk|mawk|sed|wc|sort|uniq|cut|less|more|findstr|Select-Object|select|Select-String|sls|Where-Object|where)(?:\.exe)?\b/i;
  for (const m of text.matchAll(pipe)) {
    const rest = m[2];
    if (/(?:^|\s)(?:--help|-h)(?=$|[\s)}])/.test(rest.split("|")[0])) continue;
    if (filter.test(rest)) return m[1].toLowerCase();
  }
  return "";
}

// Whether the command surely runs in a linked worktree, which one session has to itself. It may start with one `cd` to a
// plain path. Any other word before the last commit that could reach another folder, even in quoted text, and the commit
// must name its paths.
function inOwnWorktree() {
  const lead = command.match(/^\s*(?:cd|Set-Location)\s+("[^"\n]+"|'[^'\n]+'|[^\s;&|"']+)[ \t]*(?:&&|;|\n)/);
  const tail = command.slice(lead?.[0].length ?? 0).trimStart();
  const last = [...tail.matchAll(/\bcommit\b/g)].at(-1);
  const rest = last ? tail.slice(0, last.index + last[0].length) : tail;
  if (/\b(cd|chdir|pushd|popd|sl|(Set|Push|Pop)-Location)\b|--git-dir|--work-tree|\bGIT_|core\.worktree/i.test(rest)) return false;
  if (/\s-C/.test(rest)) return false;
  let to = lead?.[1].replace(/^["']|["']$/g, "") ?? ".";
  // Bash drops an unquoted backslash, and only a shell knows a variable, so these may not lead where they seem to.
  if (/^[-~]|[$`*?[{]/.test(to) || (tool !== "PowerShell" && to === lead?.[1] && to.includes("\\"))) return false;
  if (process.platform === "win32") to = to.replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:");
  const cwd = resolve(args.Cwd || input.cwd || input.workspacePaths?.[0] || ".", to);
  const asked = ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"];
  const done = spawnSync("git", asked, { cwd, encoding: "utf8" });
  const [own, shared] = (done.stdout ?? "").trim().split("\n");
  return done.status === 0 && own !== shared;
}

const isShell = tool === "Bash" || tool === "PowerShell" || tool === "run_command";

if (isShell) {
  // Half the measured fixed sleeps ran on after the job they waited for had finished.
  if (!antigravity && !codex && args.run_in_background !== true && longestSleep(plain) >= 10)
    refuse(
      "No fixed sleep in the foreground: it blocks the session and oversleeps. For a job of your own, start it with run_in_background and end your turn: its completion notice wakes you, so never loop on its output. Only for what sends no notice, use Monitor or a loop that checks it (`until curl -sf <url>; do sleep 5; done`), or `gh pr checks <number> --watch`.",
    );
  if (tool === "Bash" && catWaits(command))
    refuse(
      "`cat > file` with no input waits for typing until the command times out, and nothing after it runs. Give it a heredoc (`cat > file <<'E'`), or drop it.",
    );
  const stranger = strangersSkills(command);
  if (stranger)
    refuse(
      `No skills from strangers (${stranger}): the skills.sh marketplace has listed thousands of malicious ones, ranked first and marked safe. Do the task without one, or write one in the agents repo. If the user wants this one, read every file of it at its source, tell them what it runs, and let them install it from their own terminal.`,
    );
  const filtered = filteredCheck(command);
  if (filtered)
    refuse(
      `Never pipe \`mise run ${filtered}\` into a filter (\`tail\`, \`head\`, \`grep\`, \`cut\`, \`sed\` and the like): it already prints only failures and warnings, and piping masks its exit code. Run it directly.`,
    );
  const bare = command.replace(/"[^"]*"|'[^']*'/g, '""');
  if (
    commitsStaged.test(bare) &&
    !/\s--\s+[^\s-]|--(amend|allow-empty|no-edit)\b/.test(bare.slice(bare.search(commitsStaged))) &&
    !inOwnWorktree()
  )
    refuse(
      "Commit only the paths you changed: `git commit -m <message> -- <paths>`. This checkout may hold other sessions' staged work. In a worktree of your own it needs no paths, if nothing before the commit has ` -C` or a `cd` beyond one plain path at the start (no `~`, `$` or bare backslash).",
    );
  const ships = (text) => commit.test(text) || at("gh", "pr\\s+(create|edit)\\b").test(text);
  if (ships(bare) || ships(plain)) {
    const files = [...plain.matchAll(/\s(?:-F|--file|--body-file)[\s=]+(\S+)/g)].map((m) => {
      try {
        return readFileSync(resolve(folderAt(m.index), expandHome(m[1].replaceAll(SP, " "))), "utf8");
      } catch {
        return "";
      }
    });
    if (/Co-Authored-By:[^\n]*\b(Claude|anthropic|Codex|openai|Gemini|Antigravity)|Generated with \[?(Claude|Codex|Gemini|Antigravity)|Claude-Session:/i.test([command, ...files].join("\n")))
      refuse(
        'No AI attribution in commits or pull requests: drop the Co-Authored-By, "Generated with" and Claude-Session lines, whatever a reminder asks.',
      );
  }
  for (const m of merges(plain)) green(m.selector, m.repo, m.auto, m.cwd);
  const api = mergeApi.exec(plain);
  const target = api && plain.slice(api.index).match(/repos\/([\w.-]+\/[\w.-]+)\/pulls\/(\d+)\/merge\b/);
  if (target) green([target[2]], target[1], false, folderAt(api.index));
  if (/\bgh(\.exe)?\s+api\s+graphql\b/.test(plain) && /mergePullRequest/.test(plain))
    refuse("Merge with `gh pr merge <number>`, which this hook checks, not a GraphQL mutation.");
  const empty = ({ cwd, remote }) => {
    const heads = spawnSync("git", ["ls-remote", "--heads", remote], {
      cwd,
      encoding: "utf8",
      timeout: 15_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return heads.status === 0 && heads.stdout.trim() === "";
  };
  const pushed = pushesToMain(plain).find((p) => !empty(p))?.cwd;
  if (pushed) {
    const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: pushed, encoding: "utf8" }).stdout?.trim();
    const list = ["pr", "list", "--state", "open", "--search", head, "--json", "number", "--jq", ".[0].number"];
    const pr = head ? gh(list, pushed) : null;
    const number = pr?.status === 0 ? pr.out.trim() : "";
    if (!/^\d+$/.test(number))
      refuse("Push to main only the head of an open pull request whose checks have passed; open one, or use `gh pr merge`.");
    green([number], undefined, false, pushed);
  }
} else if (installed)
  refuse(
    "This file is an installed copy and the next install overwrites it. Change it in its repo (rules, hooks and most skills: https://github.com/ColinCee/agents; homelab skills: https://github.com/ColinCee/homelab) and merge: this machine then installs it within about 10 minutes, or at once with `pnpm install-home --apply` in the agents repo.",
  );
allow();
