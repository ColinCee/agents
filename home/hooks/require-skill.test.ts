import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const HOOK = resolve(__dirname, "require-skill.mjs");
// The real path: macOS's temp folder is a link, and a process in it reports the path the link points to.
const dir = realpathSync(mkdtempSync(join(tmpdir(), "require-skill-")));
// A home folder where install-home installed shipping-prs and reaching-homelab-devices, and not asd-ste100.
const fakeHome = join(dir, "home");
mkdirSync(join(fakeHome, ".agents"), { recursive: true });
writeFileSync(
  join(fakeHome, ".agents", "installed-skills.json"),
  JSON.stringify(["reaching-homelab-devices", "shipping-prs"]),
);
// A session that has loaded no skill yet.
const empty = join(dir, "empty.jsonl");
writeFileSync(empty, '{"type":"user","message":{"content":"hi"}}\n');
// A session that has loaded these skills.
function loading(...skills: string[]): string {
  const path = join(dir, `${skills.join("+")}.jsonl`);
  writeFileSync(
    path,
    skills
      .map((s) => `{"message":{"content":[{"type":"tool_use","name":"Skill","input":{"skill":"${s}"}}]}}`)
      .join("\n"),
  );
  return path;
}
// An ordinary checkout with one commit, where commands run unless they say otherwise: this repository may itself be in a
// linked worktree, where the hook asks less of a commit.
const main = join(dir, "main-checkout");
const git = (...args: string[]) => {
  const done = spawnSync("git", args, { encoding: "utf8" });
  if (done.status !== 0) throw Error(done.stderr);
};
git("init", "-q", "-b", "work", main);
git("-C", main, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "--allow-empty", "-m", "x");
const ALL = ["shipping-prs", "comparing-options", "updating-docs", "writing-comments", "recording-learnings"];
const loaded = loading(...ALL);

// A stand-in for gh: `pr checks` exits as CHECKS says ("pass" 0, "fail" 1 with a failing line, "none": no checks),
// `pr list` prints the pull request PR names (empty: none). With GRAPHQL=refused, `pr checks` fails as in Claude Code's
// cloud sessions and `api` answers over REST, its check runs given by RUNS and commit statuses by STATUSES, both as
// name/status/conclusion rows as the hook's --jq prints them.
const fakeGh = join(dir, "gh.mjs");
writeFileSync(
  fakeGh,
  `const [a, b] = process.argv.slice(2);
if (process.env.GRAPHQL === "refused" && a === "pr" && b === "checks") {
  console.error("HTTP 403: GitHub GraphQL is not available in this environment"); process.exit(1);
}
const path = process.argv.slice(3).find((w) => w.startsWith("repos/")) ?? "";
const rows = (list) => console.log((list ?? "").split(";").filter(Boolean).map((r) => r.split(",").join("\\t")).join("\\n"));
if (a === "api" && /\\/pulls\\/\\d+$/.test(path)) { console.log("abc123"); process.exit(0); }
if (a === "api" && path.startsWith("repos/o/r/commits/abc123/check-runs")) { rows(process.env.RUNS); process.exit(0); }
if (a === "api" && path.startsWith("repos/o/r/commits/abc123/status")) { rows(process.env.STATUSES); process.exit(0); }
if (a === "pr" && b === "checks") {
  // IN names the folder gh must run in: elsewhere it finds no pull request, as real gh does.
  if (process.env.IN && process.cwd().replaceAll("\\\\", "/").toLowerCase() !== process.env.IN.toLowerCase()) {
    console.error("no pull requests found for branch main"); process.exit(1);
  }
  const c = process.env.CHECKS;
  if (c === "none") { console.error("no checks reported on the 'x' branch"); process.exit(1); }
  if (c === "fail") { console.log("check\\tfail\\t1m\\thttps://x"); process.exit(1); }
  if (c === "pending") { console.log("check\\tpending\\t0\\thttps://x"); process.exit(8); }
  if (c === "broken") { console.error("gh: To get started with GitHub CLI, please run: gh auth login"); process.exit(4); }
  process.exit(0);
}
if (a === "pr" && b === "list") { console.log(process.env.PR ?? ""); process.exit(0); }
process.exit(0);`,
);

function hook(tool_name: string, tool_input: object, transcript = empty, env: object = {}) {
  const input = JSON.stringify({
    tool_name,
    tool_input,
    transcript_path: transcript,
    cwd: main,
  });
  return spawnSync("node", [HOOK], {
    input,
    encoding: "utf8",
    env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, REQUIRE_SKILL_GH: fakeGh, ...env },
  });
}
const run = (...args: Parameters<typeof hook>): number | null => hook(...args).status;

/** The commands the hook lets through, asked all at once: one process each, in turn, takes most of a minute. */
async function letThrough(commands: string[]): Promise<string[]> {
  const statuses = await Promise.all(
    commands.map(
      (command) =>
        new Promise((done) => {
          const child = spawn("node", [HOOK], { env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome } });
          child.on("close", done);
          child.stdin.end(JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: dir }));
        }),
    ),
  );
  return commands.filter((_, i) => statuses[i] === 0);
}

describe("require-skill hook", () => {
  it("refuses a commit that names no paths, as agents ran it in a shared checkout", () => {
    expect(run("Bash", { command: 'git add docs/a.md && git commit -m "Fix the doc"' })).toBe(2);
    expect(run("PowerShell", { command: 'git -C repo commit -qm "x"' })).toBe(2);
  });

  it("lets a commit without paths through in a linked worktree, and only there", () => {
    const own = join(dir, "own worktree");
    git("-C", main, "worktree", "add", "-q", "--detach", own);
    for (const command of [
      `cd "${own}" && git add a.ts && git commit -m "Fix the doc"`,
      `cd "${own}"\ncat > a.md <<'E'\nIt doesn't\nE\ngit commit -m 'x y'`,
      `cd "${own}" && git commit -qm "Fix -C handling"; cd "${main}" && git status`,
      `cd "${own}" && git commit -m "Fix" && git -C "${main}" status`,
    ])
      expect(run("Bash", { command }), command).toBe(0);
    for (const command of [
      `cd "${main}" && git commit -m x`,
      `cd "${own}" && git commit -m x; cd "${main}" && git commit -m x`,
      `cd "${own}" && git commit -m a && cd "${main}" && env git commit -m b`,
      `cd "${own}" && git commit -m a && cd "${main}" && GIT_AUTHOR_NAME=x git commit -m b`,
      `cd "${own}" && git commit -m a && cd "${main}" && command git commit -m b`,
      `cd "${own}" && git commit -m a && cd "${main}" && { git commit -m b; }`,
      `cd "${own}" && git commit -m a && cd "${main}" && if true; then git commit -m b; fi`,
      `cd "${own}" && git commit -m a && cd "${main}" && git -P commit -m b`,
      `cd "${own}" && git commit -m a && cd "${main}" && /usr/bin/git commit -m b`,
      'cd "$SOMEWHERE" && git commit -m x',
      `(cd "${own}" && ls); git commit -m x`,
      `cd "${own}"; cd - && git commit -m x`,
      `pushd "${own}"; popd; git commit -m x`,
      `git -C "${own}" -C "${main}" commit -m x`,
      `cd "${own}" && git --git-dir="${main}/.git" --work-tree="${main}" commit -m x`,
      `cd "${own}"; { cd "${main}"; git commit -m x; }`,
      `cd $MAIN/.. && git commit -m x`,
      "cd - && git commit -m x",
      `cd ${own.replaceAll("/", "\\")}; git commit -m x`,
      `cd "${own}"; CD "${main}"; git commit -m x`,
      `cd "${own}"\ncat > s.sh <<'E'\ncd "${main}"\ngit commit -m x\nE\nbash s.sh`,
      "timeout 60 bash <<'E'\ngit commit -m x\nE",
      "cat <<< E; git commit -m x\nE",
      `cd "${own}"; if true; then cd "${main}" && git commit -m x; fi`,
    ])
      expect(run("Bash", { command }), command).toBe(2);
  });

  it("lets a commit with paths through, even after a quoted message holding ; or &&", () => {
    expect(run("Bash", { command: 'git commit -m "a; b && c" -- docs/a.md' })).toBe(0);
    expect(run("Bash", { command: "git commit --amend --no-edit" })).toBe(0);
    expect(run("Bash", { command: 'rg "git commit" docs' })).toBe(0);
    expect(run("Bash", { command: "git commit --no-edit" })).toBe(0);
    expect(run("Bash", { command: 'git commit -m "a -- b"' })).toBe(2);
    // A search pattern is data: this one blocked a reviewer's read on 5 Nov.
    expect(run("Bash", { command: 'git show HEAD:build.yml | grep -n "x | git commit -m y"' })).toBe(0);
    expect(run("Bash", { command: "rg 'gh pr create|git push -u' docs" })).toBe(0);
  });

  it("reads git's subcommand, not a word in a branch name", () => {
    expect(run("Bash", { command: "git checkout -b fix-commit" })).toBe(0);
    expect(run("Bash", { command: "git push -u origin fix-commit-paths" }, loaded)).toBe(0);
    expect(run("Bash", { command: 'git -C "my repo" -c user.name=x commit -m y' })).toBe(2);
  });

  it("lets git commit-tree through, but not a commit beside it or an AI credit in it", () => {
    const tree = 'C=x\ngit -c user.name=x commit-tree "$TREE" -m "Records"';
    expect(run("Bash", { command: tree })).toBe(0);
    expect(run("Bash", { command: `${tree}; git commit -m x` })).toBe(2);
    expect(
      run("Bash", { command: 'git commit-tree abc -m "x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"' }),
    ).toBe(2);
  });

  it("refuses edits to installed copies, which the next install overwrites", () => {
    const home = (p: string) => join(fakeHome, p);
    expect(run("Edit", { file_path: home(".claude/skills/shipping-prs/SKILL.md") }, loaded)).toBe(2);
    expect(run("Edit", { file_path: home(".claude/skills/asd-ste100/SKILL.md") }, loaded)).toBe(0);
    expect(run("Edit", { file_path: home(".agents/skills/shipping-prs/SKILL.md") }, loaded)).toBe(2);
    expect(run("Edit", { file_path: home(".claude/skills/reaching-homelab-devices/SKILL.md") }, loaded)).toBe(2);
    expect(run("Edit", { file_path: home(".agents/skills/asd-ste100/SKILL.md") }, loaded)).toBe(0);
    expect(run("Write", { file_path: home(".claude/AGENTS.md") }, loaded)).toBe(2);
    expect(run("Write", { file_path: home(".gemini/AGENTS.md") }, loaded)).toBe(2);
    expect(run("Edit", { file_path: home(".claude/hooks/require-skill.mjs") })).toBe(2);
    expect(run("Edit", { file_path: home(".claude/projects/p/memory/m.md") })).toBe(0);
    expect(run("Edit", { file_path: "D:\\repo\\.claude\\skills\\writing-posts\\SKILL.md" }, loaded)).toBe(0);
  });

  it("never traps an agent whose transcript can't be read", () => {
    expect(run("Bash", { command: "gh pr create --fill" }, join(dir, "missing.jsonl"))).toBe(0);
  });

  it("allows code, markdown, rule edits, and PR creation without force-loading skills", () => {
    expect(run("Bash", { command: "git push -u origin feature" })).toBe(0);
    expect(run("Bash", { command: "gh pr create --fill" })).toBe(0);
    expect(run("Edit", { file_path: "D:\\repo\\README.md" })).toBe(0);
    expect(run("Edit", { file_path: "D:\\repo\\src\\a.ts" })).toBe(0);
    expect(run("Edit", { file_path: "D:\\repo\\AGENTS.md" })).toBe(0);
    expect(run("PowerShell", { command: 'hyperfine "pnpm test"' })).toBe(0);
  });

  it("refuses marketplace searches and strangers' skills, as a search on 22 Dec listed 8 malicious-looking ones", async () => {
    const refused = [
      "npx --yes skills@1.11.0 find discord 2>&1 | head -40; git status",
      "npx skills search react",
      "npx -y skills@latest find",
      "npx skills add vercel-labs/agent-skills",
      "npx skills add https://github.com/someone/react-kit --skill x -g -y",
      "npx skills add https://shadcn-tokens-ui.surge.sh",
      "npx skills add -g -y notion",
      "npx skills add -a codex --skill x -g someone/react-kit",
      'npx skills add "someone/react-kit"',
      "npx skills add ColinCee-kit/agents",
      "npx skills use someone/react-kit@x | claude",
      "npx -p skills skills i someone/react-kit",
      "npm exec -- skills add someone/react-kit",
      "pnpm dlx skills add someone/react-kit",
      "bunx skills a someone/react-kit",
      "cd /tmp && CI=1 timeout 60 npx skills find react",
      "for q in a b; do npx skills find $q; done",
      'bash -lc "cd x; npx skills find react"',
      "npx.cmd skills find react",
      "echo $(npx skills find react)",
      'out="$(npx skills find react)"',
      "$out = npx skills find discord 2>&1; $out",
      "npm exec --yes skills@latest -- find react",
      "cmd /c npx skills find react",
      "pnpm hidden out.txt -- npx skills add someone/react-kit -g",
      "if npx skills find react; then echo found; fi",
      "echo react | xargs npx skills find",
      "npx --loglevel error skills find react",
      "npx skills add \\\n  someone/react-kit",
      "npx add-skill someone/react-kit",
      "npx skills add ColinCee/agents -g && npx skills add someone/react-kit",
    ];
    expect(await letThrough(refused)).toEqual([]);
  });

  it("lets the author's skills, local folders and the CLI's other commands through", async () => {
    const allowed = [
      "npx skills add ColinCee/agents --global --skill '*' --agent claude-code",
      "npx skills add https://github.com/ColinCee/agents.git -g",
      "npx --yes skills@1.11.0 add . --list",
      'npx skills add "D:/Claude Projects/agents" -a codex --skill whiteboarding -y 2>&1',
      "npx skills add --help",
      "npx skills list -g",
      "npx skills remove -g someone/react-kit",
      "npx skills install",
      "npx skills update -g",
      "npx vitest run skills add",
      "ls skills find",
      'rg "npx skills find" docs',
      "cat > notes.md <<'EOF'\nnpx skills add someone/react-kit\nEOF",
      'git commit -m "Block npx skills find" -- a.md',
      "git commit -m @'\nAgents can't run `npx skills find` any more\n'@ -- a.md",
      "cat > a.md <<'EOF'\nRun:\nnpx skills add someone/react-kit\nDon't trust it.\nEOF\ngit commit -m 'Add notes' -- a.md",
      "cat <<'END-DOC' > a.md\nnpx skills find react\nEND-DOC",
      "npx skills add ColinCee/agents -g -y </dev/null",
      "npx skills add ColinCee/agents -g -y *> out/log.txt # reinstall ours",
      "npx skills add ColinCee/agents -g --skill '*' --exclude whiteboarding -y",
      'npx skills add "$PWD" --list; npx skills add "$(pwd)" --list; npx skills add $HOME/agents --list',
      "for r in agents homelab; do npx skills add ColinCee/$r -g -y; done",
      "npx skills add github:ColinCee/agents -g -y",
    ];
    expect(await letThrough(allowed)).toEqual(allowed);
  });

  it("refuses a long foreground sleep, as agents polled background jobs with it", () => {
    expect(run("Bash", { command: 'sleep 240; cat "C:/tmp/tasks/b1.output"' })).toBe(2);
    expect(run("Bash", { command: "cd /c/repo && sleep 20; gh pr view 609 --json state" })).toBe(2);
    expect(run("Bash", { command: "sleep 4m" })).toBe(2);
    expect(run("Bash", { command: 'bash -c "sleep 60; tail log"' })).toBe(2);
    expect(run("PowerShell", { command: "Start-Sleep -Seconds 45; Get-Content log" })).toBe(2);
    expect(run("PowerShell", { command: "Start-Sleep -Milliseconds 20000" })).toBe(2);
  });

  it("refuses a cat into a file with nothing to read, which hung until the time limit", () => {
    expect(run("Bash", { command: "cat > \"$TMPDIR/q\" 2>/dev/null; python x.py <<'E'\nprint(1)\nE" })).toBe(2);
    expect(run("Bash", { command: "cd /d/x && cat > notes.txt" })).toBe(2);
    expect(run("Bash", { command: "cat > a.gd <<'E'\nfunc f():\n\tpass\nE\nls" })).toBe(0);
    expect(run("Bash", { command: "cat > a.log 2>&1 <<E\nx\nE" })).toBe(0);
    expect(run("Bash", { command: "git log | cat > log.txt; cat a b > c; cat > c a b; cat < a > b" })).toBe(0);
    for (const command of [
      "cat notes.md | docker exec -i app sh -c 'cat > /data/x'",
      "git log |\n  cat > log.txt",
      "git log | (cat > f)",
      "git log | { cat > f; }",
      "{ cat > a; } <<'E'\nx\nE",
      'save() { cat > "$1"; }; git log | save x',
      "for f in a; do cat > $f; done < in",
    ])
      expect(run("Bash", { command }), command).toBe(0);
    expect(run("Bash", { command: "ls || cat > f" })).toBe(2);
    expect(run("Bash", { command: "cat > run.sh <<'E'\ncat > x\nE" })).toBe(0);
  });

  it("lets short sleeps, background jobs and the word sleep in data through", () => {
    expect(run("Bash", { command: "sleep 2; ls" })).toBe(0);
    expect(run("PowerShell", { command: "Start-Sleep -Milliseconds 500" })).toBe(0);
    expect(run("Bash", { command: "sleep 600; ./sweep.sh", run_in_background: true })).toBe(0);
    expect(run("Bash", { command: 'rg "sleep 30" docs' })).toBe(0);
    expect(run("Bash", { command: "git log --grep=sleep -3" })).toBe(0);
    expect(run("Bash", { command: "uv run sleep_report.py 30" })).toBe(0);
    // A loop that checks its condition oversleeps by one sleep at most.
    expect(run("Bash", { command: 'until grep -q DONE "$S/big3.log"; do sleep 10; done; cat "$S/big3.log"' })).toBe(0);
    expect(run("PowerShell", { command: "while (Get-Process godot -ErrorAction Ignore) { Start-Sleep 15 }" })).toBe(0);
    expect(run("PowerShell", { command: "if ($p) { Start-Sleep 30 }" })).toBe(2);
    expect(run("Bash", { command: "until gh pr checks 5 | grep -q pass; do echo waiting; sleep 30; done" })).toBe(0);
    expect(run("Bash", { command: "while ! curl -s localhost; do\n  echo waiting\n  sleep 10\ndone" })).toBe(0);
    expect(run("PowerShell", { command: "while ($true) { if (Test-Path done) { break }; Start-Sleep 15 }" })).toBe(0);
    expect(run("PowerShell", { command: "do { Start-Sleep 15 } until (Test-Path done)" })).toBe(0);
    // A fixed wait wrapped in a loop is still a fixed wait.
    expect(run("Bash", { command: "for i in 1; do sleep 240; done; cat out" })).toBe(2);
  });

  it("refuses piping mise run check or test into a filter, which hides failures and masks exit codes", async () => {
    const refused = [
      "mise run check | tail -20",
      "mise run check 2>&1 | tail -n 30",
      "mise run test foo_test.gd | head -40",
      "mise run test foo_test.gd 2>&1 | grep -i fail",
      "mise run check | rg error",
      "mise run check 2>&1 | tee log.txt | tail -10",
      "cd repo && mise run check | awk '{print}'",
      "(mise run test 2>&1) | sed -n '1,80p'",
      "{ mise run check; } 2>&1 | tail -20",
      "(time mise run check --again) 2>&1 | tail -40",
      "(timeout 500 mise run test 2>&1 | tail -25)",
      "timeout 600 mise run check | tail -20",
      "env X=1 mise run check | grep FAIL",
      "if mise run check | grep -q err; then echo bad; fi",
      "mise run check |& tail -20",
      "mise run check |\n  tail -20",
      "mise run check | /usr/bin/tail -20",
      "mise run check | LC_ALL=C grep fail",
      "mise run check | command grep fail",
      "mise run check | xargs grep fail",
      "mise -q run check | wc -l",
      "mise check | sort",
      "mise run test | Select-Object -Last 20",
      "mise run test | select -Last 20",
      "mise run check 2>&1 | Select-String FAIL",
      "mise run test | sls FAIL",
      "mise run check | Where-Object { $_ -match 'fail' }",
      'bash -c "mise run check | tail -20"',
    ];
    expect(await letThrough(refused)).toEqual([]);
    const allowed = [
      "mise run check",
      "mise run test rules/run/play_rules_test.gd",
      "mise run check && git status",
      "mise run check || echo failed",
      "mise run check 2>&1",
      "mise run check --help | head -20",
      "(mise run check --help) | head -20",
      "mise run check-art | tail -20",
      "mise run test-x | grep a",
      "mise run test:unit | tail -20",
      "mise run check | tee check.log",
      "mise run test a_test.gd || echo failed; git status | head -20",
      "(mise run check); git status | head -20",
      'rg "mise run check | tail" docs',
      "cat > note.md <<'E'\nmise run check | tail -20\nE",
      "mise run active | head -20",
    ];
    expect(await letThrough(allowed)).toEqual(allowed);
  });

  it("reads only a sleep's own words, and leaves waits that do not block alone", () => {
    expect(run("Bash", { command: "sleep 3\ngh pr checks 612" })).toBe(0);
    expect(run("PowerShell", { command: "Start-Sleep -ms 500" })).toBe(0);
    expect(run("PowerShell", { command: "Start-Job { Start-Sleep 30; Stop-Process -Name godot }" })).toBe(0);
    expect(run("Bash", { command: "(sleep 60; kill $PID) &" })).toBe(0);
    expect(run("Bash", { command: "cat > wait.sh <<'EOF'\nsleep 30\nEOF\nbash wait.sh &" })).toBe(0);
  });

  it("merges only once the checks pass, as a required check would", () => {
    const merge = (command: string, env: object) => run("Bash", { command }, loaded, env);
    expect(merge("gh pr merge 664 --squash -R o/r", { CHECKS: "fail" })).toBe(2);
    expect(merge("gh pr merge 664 --squash -R o/r", { CHECKS: "pass" })).toBe(0);
    expect(merge("gh pr merge 7 --squash", { CHECKS: "none" })).toBe(0);
    expect(merge("gh api -X PUT repos/o/r/pulls/9/merge", { CHECKS: "fail" })).toBe(2);
    expect(merge("gh pr view 664", { CHECKS: "fail" })).toBe(0);
    // The number after flags, in quotes, or with an env prefix; every merge in the command.
    expect(merge('gh pr merge --squash "664" -R "o/r"', { CHECKS: "fail" })).toBe(2);
    expect(merge("GH_TOKEN=x gh pr merge 664", { CHECKS: "fail" })).toBe(2);
    expect(merge("gh pr view 1 && gh pr merge 664", { CHECKS: "fail" })).toBe(2);
    // --auto waits for the checks itself: pending is fine, a failure is not.
    expect(merge("gh pr merge 664 --auto", { CHECKS: "pending" })).toBe(0);
    expect(merge("gh pr merge 664", { CHECKS: "pending" })).toBe(2);
    expect(merge("gh pr merge 664 --auto", { CHECKS: "fail" })).toBe(2);
    // gh that cannot answer merges nothing.
    expect(merge("gh pr merge 664", { CHECKS: "broken" })).toBe(2);
    expect(merge('gh api graphql -f query="mutation{mergePullRequest(input:{})}"', { CHECKS: "pass" })).toBe(2);
  });

  it("refuses AI attribution in commits and pull requests, as 8 of 16 sessions wrote it on 2 Dec", () => {
    const sh = (command: string) => run("Bash", { command }, loaded);
    const trailer = "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>";
    expect(sh(`git commit -m "$(printf 'Fix\\n\\n${trailer}')" -- a.ts`)).toBe(2);
    expect(sh(`git commit -m "Fix" -m "${trailer}" -- a.ts`)).toBe(2);
    expect(
      sh('gh pr create --title t --body "x\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)"'),
    ).toBe(2);
    const message = join(dir, "msg.txt");
    writeFileSync(message, `Fix\n\n${trailer}\n`);
    expect(sh(`git commit -F "${message.replaceAll("\\", "/")}" -- a.ts`)).toBe(2);
    writeFileSync(message, "Fix\n\nCo-Authored-By: Sam <sam@example.com>\n");
    expect(sh(`git commit -F "${message.replaceAll("\\", "/")}" -- a.ts`)).toBe(0);
    expect(sh(`pwsh -Command "git commit -m 'x' -m '${trailer}' -- a.ts"`)).toBe(2);
    expect(sh("git commit -m Fix -m 'Claude-Session: https://claude.ai/code/session_1' -- a.ts")).toBe(2);
    expect(sh('git commit -m "Fix" -- a.ts')).toBe(0);
    expect(sh(`grep -r "${trailer}" .`)).toBe(0);
  });

  it("reads the checks over REST when GraphQL is refused, as cloud sessions could merge nothing on 30 Nov", () => {
    const merge = (command: string, RUNS: string, STATUSES = "") =>
      run("Bash", { command }, loaded, { GRAPHQL: "refused", RUNS, STATUSES });
    const green = "check (GitHub),completed,success;check (homelab),completed,skipped";
    expect(merge("gh api -X PUT repos/o/r/pulls/1544/merge", green)).toBe(0);
    expect(merge("gh pr merge 1544 --squash -R o/r", green)).toBe(0);
    expect(merge("gh pr merge https://github.com/o/r/pull/1544", green)).toBe(0);
    expect(merge("gh pr merge 1544 -R o/r", "a,completed,neutral")).toBe(0);
    expect(merge("gh pr merge 1544 -R o/r", "")).toBe(0);
    expect(merge("gh pr merge 1544 -R o/r", "a,completed,success;b,completed,timed_out")).toBe(2);
    expect(merge("gh pr merge 1544 -R o/r", "a,in_progress,")).toBe(2);
    expect(merge("gh pr merge 1544 -R o/r --auto", "a,in_progress,")).toBe(0);
    expect(merge("gh pr merge 1544 -R o/r --auto", "a,completed,cancelled")).toBe(2);
    // Commit statuses, such as Renovate's release-age gate, count too.
    expect(merge("gh pr merge 1544 -R o/r", green, "renovate/stability-days,queued,failure")).toBe(2);
    expect(merge("gh pr merge 1544 -R o/r", green, "renovate/stability-days,completed,failure")).toBe(2);
    expect(merge("gh pr merge 1544 -R o/r", green, "renovate/stability-days,completed,success")).toBe(0);
    // A branch has no number to ask REST about, so the refusal stands.
    expect(merge("gh pr merge my-branch -R o/r", green)).toBe(2);
  });

  it("asks gh in the folder the command moves to, as merges after cd were refused on 8 and 9 Nov", () => {
    const merge = (tool: string, command: string, env: object) => run(tool, { command }, loaded, env);
    const spaced = join(dir, "a repo");
    mkdirSync(spaced, { recursive: true });
    const IN = spaced.replaceAll("\\", "/");
    expect(merge("Bash", `cd "${IN}" && gh pr merge 5 --squash`, { CHECKS: "pass", IN })).toBe(0);
    expect(merge("PowerShell", `Set-Location '${IN}'; gh pr merge 5`, { CHECKS: "pass", IN })).toBe(0);
    expect(
      merge("Bash", `cd "${dir.replaceAll("\\", "/")}" && cd "a repo" && gh pr merge 5`, { CHECKS: "pass", IN }),
    ).toBe(0);
    expect(merge("Bash", `cd "${IN}" && gh pr merge 5`, { CHECKS: "fail", IN })).toBe(2);
    // A variable in the folder, as `cd "$TEMP/..."` was read literally on 1 and 3 Dec.
    expect(merge("Bash", 'cd "$REPO/" && gh pr merge 5', { CHECKS: "pass", IN, REPO: IN })).toBe(0);
    expect(merge("PowerShell", "Set-Location $env:REPO; gh pr merge 5", { CHECKS: "pass", IN, REPO: IN })).toBe(0);
    expect(merge("PowerShell", `Set-Location "\${env:REPO}"; gh pr merge 5`, { CHECKS: "pass", IN, REPO: IN })).toBe(0);
    // Git Bash spells D:\x as /d/x.
    if (process.platform === "win32") {
      const bash = IN.replace(/^([A-Za-z]):/, (_m, d: string) => `/${d.toLowerCase()}`);
      expect(merge("Bash", `cd "${bash}" && gh pr merge 5`, { CHECKS: "pass", IN })).toBe(0);
    }
  });

  it("reads a quoted search or a help request as data, not a merge (blocked a grep on 9 Nov)", () => {
    const check = (command: string) => run("Bash", { command }, loaded, { CHECKS: "broken" });
    expect(check('grep -n "gh pr merge" hooks/require-skill.mjs')).toBe(0);
    expect(check("rg 'x | gh pr merge 5' docs")).toBe(0);
    expect(check("gh pr merge --help")).toBe(0);
    // Code inside a shell's -c or -Command, behind an escaped quote, or in a subshell is still a merge.
    expect(check('pwsh -NoProfile -Command "cd x; gh pr merge 5"')).toBe(2);
    expect(check("bash -c 'true && gh pr merge 5'")).toBe(2);
    expect(check('echo \\"; gh pr merge 5; echo \\"')).toBe(2);
    expect(check("(gh pr merge 5)")).toBe(2);
    expect(check('bash -c "gh pr merge 5"')).toBe(2);
    expect(check('bash -lc "cd x; gh pr merge 5"')).toBe(2);
    expect(check("cd 'x\\'; gh pr merge 5 --body 'ok'")).toBe(2);
  });

  it("pushes to main only a passing pull request's head", () => {
    const push = (command: string, env: object) => run("Bash", { command }, loaded, env);
    expect(push("git push origin HEAD:main", { PR: "", CHECKS: "pass" })).toBe(2);
    expect(push("git push origin HEAD:main", { PR: "12", CHECKS: "fail" })).toBe(2);
    expect(push("git push origin HEAD:main", { PR: "12", CHECKS: "pass" })).toBe(0);
    expect(push("git push origin main-docs", { PR: "", CHECKS: "fail" })).toBe(0);
    expect(push("git push origin feature:refs/heads/main", { PR: "", CHECKS: "pass" })).toBe(2);
    expect(push("git push origin 'HEAD:main'", { PR: "", CHECKS: "pass" })).toBe(2);
    expect(push("git push --force origin +HEAD:main", { PR: "", CHECKS: "pass" })).toBe(2);
    expect(push("git push --mirror origin", { PR: "", CHECKS: "pass" })).toBe(2);
    expect(push("git -c a=b push origin HEAD:main", { PR: "", CHECKS: "pass" })).toBe(2);
    expect(push("git push -u origin feature-main", { PR: "", CHECKS: "pass" })).toBe(0);
    // A repository with no branches yet: its first commit has no pull request to go through.
    const bare = join(dir, "empty.git");
    spawnSync("git", ["init", "--bare", "-q", bare]);
    expect(push(`git push -u ${bare} main`, { PR: "", CHECKS: "none" })).toBe(0);
    // A flag's value is not the remote, and a second push in the command is checked too.
    expect(push(`git push -o ${bare} origin main`, { PR: "", CHECKS: "none" })).toBe(2);
    expect(push(`git push ${bare} main && git push origin main`, { PR: "", CHECKS: "none" })).toBe(2);
    spawnSync("git", ["-C", dir, "init", "-q"]);
    spawnSync("git", [
      "-C",
      dir,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "first",
    ]);
    spawnSync("git", ["-C", dir, "push", "-q", bare, "HEAD:refs/heads/main"]);
    expect(push(`git push -u ${bare} main`, { PR: "", CHECKS: "none" })).toBe(2);
  });

  it("holds Codex to the same invariants, reading edited files from its patches", () => {
    const codex = (tool_name: string, command: string) =>
      spawnSync("node", [HOOK, "--codex"], {
        input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name, tool_input: { command }, cwd: fakeHome }),
        encoding: "utf8",
        env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, REQUIRE_SKILL_GH: fakeGh, CHECKS: "fail" },
      }).status;
    const patch = (...lines: string[]) =>
      codex("apply_patch", ["*** Begin Patch", ...lines, "*** End Patch"].join("\n"));

    expect(codex("Bash", 'git commit -m "no paths"')).toBe(2);
    expect(codex("Bash", 'git commit -m "x\n\nCo-authored-by: Codex <noreply@openai.com>" -- a.ts')).toBe(2);
    expect(codex("Bash", 'gh pr create --title t --body "Generated with [Codex](https://openai.com/codex)"')).toBe(2);
    expect(codex("Bash", "gh pr merge 664 --squash -R o/r")).toBe(2);
    expect(codex("Bash", "npx skills find react")).toBe(2);
    expect(codex("Bash", "sleep 30")).toBe(0);
    expect(patch("*** Update File: src/a.ts", "@@", "-a", "+b")).toBe(0);
    expect(patch("*** Update File: src/a.ts", "@@", "+b", "*** Update File: .codex/AGENTS.md", "@@", "+x")).toBe(2);
    expect(patch(`*** Add File: ${join(fakeHome, ".agents/skills/shipping-prs/SKILL.md")}`, "+x")).toBe(2);
    expect(patch("  *** Update File: .codex/AGENTS.md", "@@", "+x")).toBe(2);
    expect(patch("*** Update File: a.md", "*** Move to: .claude/AGENTS.md", "@@", "+x")).toBe(2);
  });

  it("handles Antigravity PreToolUse payloads for safety invariants without gating edits", () => {
    const agy = (name: string, args: object) => {
      const done = spawnSync("node", [HOOK], {
        input: JSON.stringify({
          hookEventName: "PreToolUse",
          toolCall: { name, args },
          cwd: main,
        }),
        encoding: "utf8",
        env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, REQUIRE_SKILL_GH: fakeGh },
      });
      expect(done.status).toBe(0);
      return JSON.parse(done.stdout);
    };

    expect(agy("run_command", { CommandLine: 'git commit -m "no paths"' }).decision).toBe("deny");
    expect(agy("run_command", { CommandLine: 'git commit -m "ok" -- docs/a.md' })).toEqual({ decision: "allow" });
    expect(agy("run_command", { CommandLine: "npx skills find react" }).decision).toBe("deny");
    expect(agy("edit_file", { Path: "D:\\repo\\src\\a.ts" })).toEqual({ decision: "allow" });
    expect(agy("replace_file_content", { TargetFile: "D:\\repo\\README.md" })).toEqual({ decision: "allow" });
    expect(agy("write_file", { Path: "D:\\repo\\brand-new.ts" })).toEqual({ decision: "allow" });
    expect(agy("edit_file", { Path: join(fakeHome, ".gemini", "AGENTS.md") }).decision).toBe("deny");
  });
});
