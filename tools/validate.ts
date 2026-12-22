// Check this repository against the rules in AGENTS.md and docs/writing-skills.md: every skill, and that no tracked
// file holds a path in a user folder, or this machine's home folder or git email. Reports only: it changes nothing.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HELP = `Check every skill in this repository, and that no tracked file holds a path in a user folder, or this
machine's home folder or git email, against the rules in AGENTS.md and docs/writing-skills.md. Reports only.

  npm run validate -- [--root DIR] [--json]

--root   the repository to check (default: the one this file is in)
--json   print JSON instead of text

Exit codes: 0 no errors (warnings allowed), 1 errors found, 2 bad arguments.`;

// The limits below are the Agent Skills specification's: https://agentskills.io/specification
const NAME_MAX = 64;
const DESCRIPTION_MAX = 1024;
const DESCRIPTION_AIM = 250; // longer ones were found to be picked less reliably (arXiv 2608.08453)
const COMPATIBILITY_MAX = 500;
const BODY_LINES_MAX = 500;
// disable-model-invocation is not in the specification, but it is the one way to make a skill load only when the
// user names it: Claude Code reads it, and an agent that does not know it is expected to skip it.
const FIELDS = new Set([
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowed-tools",
  "disable-model-invocation",
]);
const NODE_FLOOR = 22; // the oldest Node release line still given security fixes
const HELP_TIMEOUT_MS = 30_000; // --help only prints, so longer than this means it is waiting for input
const RULE_WORDS = 20; // the author's rule: each every-turn rule is one short sentence
const HOME_AGENTS_RULES_MAX = 31; // hard cap on always-loaded global rules: condense or ask before growing
const CONTENTS_OVER = 100; // lines; an agent may read only the top of a longer reference file

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RESERVED = ["claude", "anthropic"]; // refused in a name by Anthropic's own skill uploads
const VAGUE = new Set(["helper", "helpers", "utils", "tools", "misc", "stuff"]);
const FIRST_OR_SECOND_PERSON = /\b(I can|I will|I help|You can|You should)\b/;
const USE_WHEN = /\buse (this skill |it )?when\b/i;
const LINK = /\]\(([^)\s#]+)/g;
const NOT_FOR_THE_BODY =
  /^#+\s*(changelog|installation|install|license|licence|todo)\b|\b(pip|npm|brew|apt(-get)?) install\b|\bTODO\b/im;
const BACKSLASH_PATH = /\b(scripts|references|assets)\\\w/;
// Windows, Git Bash (/c/Users), WSL (/mnt/c/Users), macOS and Linux. A slash after a name, dot or hyphen starts a path
// inside something else (a link to this repository's home/ folder). Case-insensitive only where Windows is, so a web
// route such as /users/1 passes.
const USER_FOLDER_PATH =
  /(?<![\w.-])(?:[A-Za-z]:[\\/]+[Uu][Ss][Ee][Rr][Ss][\\/]+\w|(?:\/mnt)?(?:\/[A-Za-z])?\/Users\/\w|\/home\/\w)/;
const AGENT_TOOLS =
  /\b(TodoWrite|AskUserQuestion|WebFetch|WebSearch|NotebookEdit|mcp__\w+|(Bash|Read|Edit|Write|Task|Grep|Glob) tool)\b/;
const NODE_VERSION = /Node (\d+)/;
const IMPORTS = /(?:^|\n)\s*(?:import|export)[^"'`;]*?from\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;
const CACHES = new Set(["__pycache__", ".ruff_cache", ".pytest_cache", "node_modules"]);
// What a skill folder may hold; anything else would ship with it, since `npx skills add` copies the whole folder.
// evals/ holds optional skill test cases.
const SKILL_PARTS = new Set(["SKILL.md", "scripts", "references", "assets", "evals"]);
const TYPESCRIPT = /\.(ts|mts|cts|tsx)$/;
const WRITES = /\b(writeFile|appendFile|rm|rmdir|unlink|rename|mkdir|cp|copyFile|createWriteStream)(Sync)?\(/;
const SKILL_REF = /\(`([a-z]+ing-[a-z-]+)`(?=[);,])/g;
const ROUTING_SKILL = /^\|\s*[^|]+\|\s*`([a-z0-9-]+)`\s*\|$/;
// The flag as code reads it (a string or a parseArgs option), so a comment naming it does not count.
const APPLY_FLAG = /["'`]--apply["'`]|\bapply\s*:\s*\{/;

type Level = "error" | "warning";
interface Found {
  level: Level;
  where: string;
  what: string;
}
type Fields = Record<string, string | Record<string, string>>;

class Report {
  found: Found[] = [];
  error(where: string, what: string): void {
    this.found.push({ level: "error", where, what });
  }
  warn(where: string, what: string): void {
    this.found.push({ level: "warning", where, what });
  }
  count(level: Level): number {
    return this.found.filter((f) => f.level === level).length;
  }
}

const read = (path: string): string => readFileSync(path, "utf8");
const posix = (path: string): string => path.split(sep).join("/");
const isDir = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();

/** Every file under a folder, skipping caches, in a stable order. */
function files(folder: string): string[] {
  if (!isDir(folder)) return [];
  const out: string[] = [];
  for (const name of readdirSync(folder).sort()) {
    if (CACHES.has(name)) continue;
    const path = join(folder, name);
    if (isDir(path)) out.push(...files(path));
    else out.push(path);
  }
  return out;
}

/** The fields, the body and what was wrong. Reads one-line values and one level of nesting, as the rules ask. */
function frontmatter(text: string): { fields: Fields; body: string; wrong: string[] } {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { fields: {}, body: text, wrong: ["SKILL.md does not start with a --- line"] };
  const end = lines.indexOf("---", 1);
  if (end < 0) return { fields: {}, body: text, wrong: ["the frontmatter has no closing --- line"] };
  const fields: Fields = {};
  const wrong: string[] = [];
  let parent: string | null = null;
  for (const line of lines.slice(1, end)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const colon = line.indexOf(":");
    if (colon < 0) {
      wrong.push(`frontmatter line is not \`key: value\`: ${JSON.stringify(line.trim())}`);
      continue;
    }
    const key = line.slice(0, colon).trim();
    let value = line.slice(colon + 1).trim();
    if (value.startsWith("|") || value.startsWith(">")) {
      wrong.push(`\`${key}\` is spread over lines; put the value on one line`);
      continue;
    }
    const quoted = value.length > 1 && value[0] === value.at(-1) && (value[0] === '"' || value[0] === "'");
    // A YAML parser reads `a: b` inside an unquoted value as a second mapping and refuses the file: the skills
    // installer skipped four of five skills for this. Our own reading is looser, so check for it here.
    if (!quoted && (/:\s/.test(value) || / #/.test(value) || /^[[{&*!%@`]/.test(value)))
      wrong.push(`\`${key}\` holds ": ", " #" or starts with a YAML symbol; a YAML parser will refuse it. Rephrase it`);
    if (quoted) value = value.slice(1, -1);
    if (line.startsWith(" ") || line.startsWith("\t")) {
      const holder = parent === null ? undefined : fields[parent];
      if (typeof holder === "object") holder[key] = value;
      else wrong.push(`\`${key}\` is indented but is under no field`);
    } else if (value) {
      fields[key] = value;
      parent = null;
    } else {
      fields[key] = {};
      parent = key;
    }
  }
  return { fields, body: lines.slice(end + 1).join("\n"), wrong };
}

function checkFrontmatter(skill: string, fields: Fields, report: Report): void {
  const name0 = skill.split(/[\\/]/).at(-1) ?? "";
  const where = `${name0}/SKILL.md`;
  for (const key of Object.keys(fields).sort())
    if (!FIELDS.has(key))
      report.error(where, `\`${key}\` is not a field of the specification; allowed: ${[...FIELDS].sort().join(", ")}`);

  const name = fields.name;
  if (typeof name !== "string" || !name) report.error(where, "`name` is missing");
  else {
    if (!NAME.test(name) || name.length > NAME_MAX)
      report.error(
        where,
        `\`name\` must be lowercase letters, digits and single hyphens, ${NAME_MAX} characters at most; got ${JSON.stringify(name)}`,
      );
    if (name !== name0)
      report.error(where, `\`name\` is "${name}" but the folder is "${name0}"; they must be the same`);
    if (RESERVED.some((w) => name.includes(w)))
      report.error(where, `\`name\` must not contain ${RESERVED.join(" or ")}`);
    if (name.split("-").some((w) => VAGUE.has(w)))
      report.warn(where, `\`name\` "${name}" does not say what the skill does`);
  }

  const description = fields.description;
  if (typeof description !== "string" || !description) report.error(where, "`description` is missing");
  else {
    if (description.length > DESCRIPTION_MAX)
      report.error(where, `\`description\` is ${description.length} characters; the limit is ${DESCRIPTION_MAX}`);
    if (/[<>]/.test(description)) report.error(where, "`description` must not contain < or >");
    if (description.length > DESCRIPTION_AIM)
      report.warn(where, `\`description\` is ${description.length} characters; aim for ${DESCRIPTION_AIM} or fewer`);
    if (!USE_WHEN.test(description))
      report.error(where, "`description` does not say when to use the skill; add a `Use when ...` sentence");
    if (FIRST_OR_SECOND_PERSON.test(description))
      report.error(where, "`description` must be in the third person (`Tidies ...`, not `I can ...` or `You can ...`)");
  }
  if (fields.license !== "MIT") report.error(where, "`license` must be MIT");
  const compatibility = fields.compatibility;
  if (typeof compatibility === "string" && compatibility.length > COMPATIBILITY_MAX)
    report.error(where, `\`compatibility\` is ${compatibility.length} characters; the limit is ${COMPATIBILITY_MAX}`);
  if ("metadata" in fields && typeof fields.metadata !== "object")
    report.error(where, "`metadata` must be a map of keys to values");
  const invocation = fields["disable-model-invocation"];
  if (invocation !== undefined && invocation !== "true")
    report.error(where, "`disable-model-invocation` is only ever `true`, on a command; otherwise leave it out");
}

function checkText(skill: string, body: string, report: Report): void {
  const name = skill.split(/[\\/]/).at(-1) ?? "";
  const where = `${name}/SKILL.md`;
  const lines = body.split("\n").length;
  if (lines > BODY_LINES_MAX)
    report.error(where, `the body is ${lines} lines; the limit is ${BODY_LINES_MAX}. Move detail to references/`);
  const heading = /^#\s+(.+)$/m.exec(body)?.[1];
  if (heading && heading.trim().toLowerCase().replaceAll(" ", "-") === name)
    report.error(where, "the first heading repeats the name; start with what to do");
  const banned = NOT_FOR_THE_BODY.exec(body);
  if (banned)
    report.error(
      where,
      `holds install steps, a changelog, licence text or a to-do note (${JSON.stringify(banned[0].trim())}); take it out`,
    );
  for (const [, target] of body.matchAll(LINK)) {
    if (!target || target.includes("://") || target.startsWith("mailto:")) continue;
    if (!existsSync(join(skill, target))) report.error(where, `links to ${target}, which is not in the skill folder`);
  }
  for (const folder of ["scripts", "references", "assets"])
    for (const path of files(join(skill, folder))) {
      const rel = posix(relative(skill, path));
      if (!body.includes(rel)) report.error(where, `does not name ${rel}; say what it is for and when to use it`);
    }
  for (const path of files(skill)) {
    const rel = posix(relative(skill, path));
    if (!/\.(md|mjs)$/.test(path)) continue;
    const text = read(path);
    const at = `${name}/${rel}`;
    if (BACKSLASH_PATH.test(text))
      report.error(at, "a path uses a backslash; use forward slashes, which work on every system");
    if (path.endsWith(".md")) {
      const tool = AGENT_TOOLS.exec(text);
      if (tool) report.error(at, `names one agent's tool (${tool[0]}); say what to do, not which tool does it`);
      if (rel.startsWith("references/") && text.split("\n").length > CONTENTS_OVER && !text.includes("## Contents"))
        report.warn(at, `is over ${CONTENTS_OVER} lines with no \`## Contents\` list at the top`);
    }
  }
}

/** A skill folder holds only SKILL.md and its three folders, and no TypeScript: what is there ships. */
function checkLayout(skill: string, report: Report): void {
  const name = skill.split(/[\\/]/).at(-1) ?? "";
  for (const entry of readdirSync(skill).sort()) {
    if (CACHES.has(entry) || entry.startsWith(".")) continue;
    const isFolder = isDir(join(skill, entry));
    if (!SKILL_PARTS.has(entry) || isFolder === (entry === "SKILL.md"))
      report.error(
        `${name}/${entry}`,
        "a skill folder holds only SKILL.md, scripts/, references/, assets/ and evals/; skills sit flat under .agents/skills/",
      );
  }
  for (const path of files(skill))
    if (TYPESCRIPT.test(path))
      report.error(
        `${name}/${posix(relative(skill, path))}`,
        "source ships with the skill; put it in src/skills/ and build",
      );
}

/** Every parenthesized skill reference in docs/ or .agents/skills/, and every row in home/AGENTS.md's routing table, names a
 * skill that exists under .agents/skills/. */
function checkSkillRefs(root: string, skillNames: Set<string>, report: Report): void {
  const stripFences = (text: string) => text.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
  for (const folder of ["docs", ".agents/skills"])
    for (const path of files(join(root, folder))) {
      if (!path.endsWith(".md")) continue;
      const where = posix(relative(root, path));
      for (const [, ref] of stripFences(read(path)).matchAll(SKILL_REF))
        if (ref && !skillNames.has(ref))
          report.error(where, `references unknown skill \`${ref}\` (not in .agents/skills/)`);
    }
  const homeAgents = join(root, "home", "AGENTS.md");
  if (!existsSync(homeAgents)) return;
  const routing = (read(homeAgents).split(/^## When you need it\s*$/m)[1] ?? "").split(/^## /m)[0] ?? "";
  for (const line of routing.split(/\r?\n/)) {
    const ref = ROUTING_SKILL.exec(line.trim())?.[1];
    if (ref && !skillNames.has(ref))
      report.error("home/AGENTS.md", `references unknown skill \`${ref}\` (not in .agents/skills/)`);
  }
}

/** No tracked file holds a path in a user folder, nor this machine's home folder or git email: the repository is
 * public. The home and email are this machine's, so in CI they are the runner's; the path pattern is what works there. */
function checkPrivate(root: string, own: { home: string; email: string }, report: Report): void {
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", windowsHide: true });
  if (listed.status !== 0) return;
  const normal = (text: string) => text.replace(/\\+/g, "/").toLowerCase();
  const home = normal(own.home).replace(/\/$/, "");
  // A home one level deep (/root) is not a person's; any deeper one is.
  const needles = [home.split("/").filter(Boolean).length >= 2 ? home : "", own.email.toLowerCase()].filter(Boolean);
  for (const rel of listed.stdout.split("\0").filter(Boolean)) {
    const path = join(root, rel);
    if (!existsSync(path) || isDir(path)) continue;
    const text = read(path);
    if (text.includes("\0")) continue;
    const userPath = USER_FOLDER_PATH.exec(text);
    if (userPath)
      report.error(rel, `holds a path in a user folder (${userPath[0]}...); the repository is public, so take it out`);
    const lower = normal(text);
    if (needles.some((needle) => lower.includes(needle)))
      report.error(rel, "holds this machine's home folder or git email; the repository is public, so take it out");
  }
}

/** A script ships compiled from src/: Node builtins only, a header saying what it does, and a working --help. */
function checkScripts(root: string, skill: string, fields: Fields, report: Report): void {
  const name = skill.split(/[\\/]/).at(-1) ?? "";
  const shipped = files(join(skill, "scripts"));
  if (!shipped.length) return;
  const compatibility = String(fields.compatibility ?? "");
  const version = NODE_VERSION.exec(compatibility)?.[1];
  if (!version || Number(version) < NODE_FLOOR)
    report.error(`${name}/SKILL.md`, `has scripts, so \`compatibility\` must say \`Node ${NODE_FLOOR} or later\``);
  for (const path of shipped) {
    const rel = posix(relative(skill, path));
    const at = `${name}/${rel}`;
    if (!path.endsWith(".mjs")) {
      report.error(at, "scripts are JavaScript compiled from TypeScript in src/skills/ (.mts to .mjs)");
      continue;
    }
    const source = join(root, "src", "skills", name, rel.replace(/\.mjs$/, ".mts"));
    if (!existsSync(source))
      report.error(at, `has no source at ${posix(relative(root, source))}; write the .mts there and build`);
    const text = read(path);
    const firstLine = text.split("\n").find((l) => l.trim() && !l.startsWith("#!"));
    if (!firstLine?.startsWith("//")) report.error(at, "has no comment at the top saying what it does");
    for (const match of text.matchAll(IMPORTS)) {
      const spec = match[1] ?? match[2] ?? "";
      if (spec.startsWith("node:")) continue;
      if (spec.startsWith(".") && existsSync(resolve(dirname(path), spec))) continue;
      report.error(
        at,
        `imports ${spec}; scripts ship without node_modules, so use Node's built-in modules only (node:...)`,
      );
    }
    if (WRITES.test(text) && !APPLY_FLAG.test(text))
      report.error(at, "writes files with no --apply flag; report by default and write only when the flag is passed");
    if (/\bprocess\.stdin\b|\bnode:readline\b/.test(text))
      report.error(at, "reads typed input; an agent cannot answer. Take an argument");
    const done = helpThroughLink(skill, rel);
    if (done.error) report.error(at, `--help did not finish in ${HELP_TIMEOUT_MS / 1000} seconds`);
    else if (done.status !== 0) report.error(at, `--help ended with exit code ${done.status}`);
    else if (!done.stdout.trim()) report.error(at, "--help printed nothing through a linked skill folder");
  }
}

/** Run a script's --help the way an installed skill runs: the installer links each agent's folder to one real copy, and
 * Node resolves the link in import.meta.url but not in process.argv. */
function helpThroughLink(skill: string, script: string) {
  const temp = mkdtempSync(join(tmpdir(), "linked-skill-"));
  const linked = join(temp, "skill");
  try {
    symlinkSync(resolve(skill), linked, "junction");
    return spawnSync(process.execPath, [join(linked, script), "--help"], {
      encoding: "utf8",
      timeout: HELP_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** Each rule line in home/*.md (a bullet or a table row) and each trial's `## On` line is one sentence of at most
 * RULE_WORDS words. */
function checkRules(root: string, report: Report): void {
  const at = (dir: string) =>
    isDir(join(root, dir))
      ? readdirSync(join(root, dir))
          .filter((n) => n.endsWith(".md"))
          .map((n) => `${dir}/${n}`)
      : [];
  const rules = (path: string): string[] => {
    const text = read(join(root, path));
    if (path.includes("/trials/"))
      return ((text.split(/^## On\s*$/m)[1] ?? "").split(/^## /m)[0] ?? "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    const lines = text.split(/\r?\n/);
    const separator = (l = "") => /^\|[\s|:-]*\|?\s*$/.test(l);
    // A table's header is the row above its separator; every other row, and every list item, is a rule.
    return lines
      .filter((l, i) => (/^\|/.test(l) ? !separator(l) && !separator(lines[i + 1]) : /^\s*([-*]|\d+\.)\s/.test(l)))
      .map((l) =>
        l
          .replace(/^\s*([-*]|\d+\.)\s+/, "")
          .replace(/^\||\|\s*$/g, "")
          .replace(/\s*\|\s*/g, ": ")
          .trim(),
      );
  };
  for (const path of at("home")) {
    const found = rules(path);
    if (path === "home/AGENTS.md" && found.length > HOME_AGENTS_RULES_MAX)
      report.error(
        path,
        `has ${found.length} rules (max ${HOME_AGENTS_RULES_MAX}); condense an existing rule, move it to a project or skill, or ask before raising the cap`,
      );
    for (const rule of found) {
      const words = rule.split(/\s+/).length;
      if (words > RULE_WORDS || /[.!?]\s+[A-Z`"(\d*]/.test(rule.replace(/\b(e\.g|i\.e|vs)\./g, "$1")))
        report.error(
          path,
          `"${rule.slice(0, 50)}..." is ${words} words; make each rule one sentence of ${RULE_WORDS} words at most`,
        );
    }
  }
}

/** The author's identifiers on this machine, which no tracked file may hold. */
function ownIdentifiers(root: string): { home: string; email: string } {
  const email = spawnSync("git", ["config", "user.email"], { cwd: root, encoding: "utf8", windowsHide: true });
  return { home: homedir(), email: email.status === 0 ? email.stdout.trim() : "" };
}

export function check(root: string, own = ownIdentifiers(root)): Report {
  const report = new Report();
  const home = join(root, ".agents", "skills");
  const listed = isDir(home) ? readdirSync(home).sort() : [];
  for (const n of listed)
    if (!n.startsWith(".") && !isDir(join(home, n)))
      report.error(`.agents/skills/${n}`, "only skill folders go in .agents/skills/");
  const skills = listed.filter((n) => !n.startsWith(".") && isDir(join(home, n))).map((n) => join(home, n));
  if (!skills.length) report.error(".agents/skills/", "no skill folders found");
  const readme = existsSync(join(root, "README.md")) ? read(join(root, "README.md")) : "";
  const skillNames = new Set(skills.map((skill) => skill.split(/[\\/]/).at(-1) ?? ""));
  for (const skill of skills) {
    const name = skill.split(/[\\/]/).at(-1) ?? "";
    if (!existsSync(join(skill, "SKILL.md"))) {
      report.error(`${name}/`, "has no SKILL.md");
      continue;
    }
    const { fields, body, wrong } = frontmatter(read(join(skill, "SKILL.md")));
    for (const what of wrong) report.error(`${name}/SKILL.md`, what);
    checkLayout(skill, report);
    checkFrontmatter(skill, fields, report);
    checkText(skill, body, report);
    checkScripts(root, skill, fields, report);
    if (!readme.includes(`.agents/skills/${name}/SKILL.md`))
      report.error("README.md", `does not list ${name}; add a row to the table of skills`);
  }
  checkSkillRefs(root, skillNames, report);
  checkRules(root, report);
  checkPrivate(root, own, report);
  return report;
}

function main(): number {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs({
      options: {
        root: { type: "string", default: resolve(dirname(fileURLToPath(import.meta.url)), "..") },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  if (args.values.help) {
    console.log(HELP);
    return 0;
  }
  const root = resolve(String(args.values.root));
  if (!isDir(root)) {
    console.error(`--root ${root} is not a folder`);
    return 2;
  }
  const report = check(root);
  const errors = report.count("error");
  const warnings = report.count("warning");
  if (args.values.json) console.log(JSON.stringify({ errors, warnings, found: report.found }, null, 2));
  else {
    for (const f of report.found) console.log(`${f.level.toUpperCase().padEnd(8)}${f.where}: ${f.what}`);
    console.log(`${errors} errors, ${warnings} warnings`);
  }
  return errors ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
