# Reviewing a change

Fresh agents find what the author did not think of, but only when given the change, not the author's list of what to check: handed that list, they find only what is on it.

## Steps

1. **Brief fresh agents** as the skill's step 1 says, adding the paths of the related repositories (those the change reaches: a service it calls or that calls it, infrastructure it runs on, docs kept elsewhere; the description names them) and the skills that fit the change to load first (such as `updating-docs`, `comparing-options`). They run, build and edit what the review needs as step 1 says, then `git worktree remove --force` it, never using `git stash` (every worktree shares one list). The user's own rules still hold, someone else's code runs only with the user's OK, and pushing, posting and merging stay with the author.
2. **One reviewer covers every angle below**, unless the change adds a dependency, a secret, a network path or a second repository: then one reviewer per angle, at the same time, since one runs out of attention there.
3. **Each finding** takes the form the skill's step 1 gives, says who it breaks for, and is run when it can be. A change to a skill or agent rules cites what it saw (the sessions, the counts), and reviewers check that evidence, since one session rarely shows the pattern.

## Angles

**Correctness.** Does it do what the description says on every path: failures, empty and odd input, retries, clocks and time zones, concurrency, the first run and the hundredth? Do both sides of every interface (a request and its handler, a writer and its reader, two repositories) agree on names, shapes and limits? Does each `monkeypatch.setattr(module, "name")` or mock target the module that defines the name? On a module that only imported it, it changes nothing and the test passes for the wrong reason.

**Run it as its users start it**, not only by importing it in a test: from the installed layout (Python: a flat folder of the installed files, with `python -Es`), the script by its own path, the unit or command line that names it. List the run-time paths tests skip and run each: an import inside a function, a file another program runs by name, a string an installer or deploy step checks for.

**Design.** Does the change deepen a module (more behind the same interface) or widen an interface (more names other modules must know)? Count the names crossing module lines before and after. Check a `Design:` section's counts and import order against the code, and that the design it dropped really was worse. A load-time import cycle is a finding.

**Moved code.** Parse each top-level definition the change moves, at base and head (Python: `ast.dump` of each, which leaves out line numbers), and compare. Every difference the description does not list is a finding: a move hides edits from a reader of the diff.

**Root cause, not bandaid (for fixes).** Ask: if the upstream rule, table or schema changes next week, does the architecture, type system or a check catch the next instance automatically? Reject tactical patches as blocking findings: special-casing one item or enum without covering siblings, adding or retuning hardcoded constants in a duplicate policy instead of reading or measuring from the owner, fixing one caller while other consumers keep the stale assumption, or testing only the reported case when an independent class-wide invariant is possible.

**A new check (a test, lint or gate meant to catch a kind of mistake).** Mistakes its author planted show only that it can fail, since one mind wrote both. Before it ships, the author has an agent of another model family, given the rule the check enforces but never the check, its tests or the author's examples, write realistic mistakes and correct cases, then runs them all and reports caught out of planted and false alarms out of correct. Each miss is closed or named as a limit, and the result scored on a fresh blind set, since the first is now the author's own; a rule changed after that score is reported as unscored. The reviewer treats a claim resting on self-planted mistakes as a finding. With one family available, a fresh agent does it and the report says so. A test of one behaviour needs only to fail with its fix undone.

**One way per job.** Search the repository for each helper, setting and pattern the change adds. Doing a job the project already does another way is a finding: name the existing way, and whether to use it or merge both. So is a convention the change adds or relies on that no check holds every instance to.

**Security and exposure.** Read it as an attacker: what becomes reachable and by whom; what published values reveal if polled over time; where each secret lives, who can read it and what a stolen one can do; whether new code pins dependencies and limits network/file reach; whether a placeholder, default or empty value can be abused before the real one is set; and in a public repository, whether the diff or description names anything private (hosts, addresses, paths, accounts, work projects or people).

**Performance and cost.** Page weight, request count, startup and response time, and any quota or free-tier limit the change adds calls against. What happens when someone sends many requests on purpose?

**Docs, here, in the related repositories and in the user's private notes, if any.** Search each (READMEs, runbooks, design docs, ADRs, `AGENTS.md`, `.agents/skills/`, notes, code comments, PR body) for text describing what changed; each claim the change makes false is a finding, quoting the line and file, and the rest is left alone. Check each claim against the code, not the doc's own wording (`updating-docs`, when installed). Then size: `git diff --stat <base> -- <paths>` over the docs, rules and skills the diff touches. Net lines added are a finding unless the description says in one line why nothing could be reworded, merged or moved out; a new need is a reason, a fix that only adds a line is not.

**Shipping order.** When the change spans repositories or needs a secret, a migration or a setting: does any order of merging and deploying break something in between? Is each step that needs the user named before the merge that depends on it?
