# Reviewing a change

Fresh agents find what the author did not think of, but only when given the change, not the author's list of what to check: handed that list, they find only what is on it.

## Steps

1. **Brief fresh agents** as the skill's step 3 says (the description as a draft when reviewing before opening), adding the paths of the related repositories (those the change reaches: a service it calls or that calls it, infrastructure it runs on, docs kept elsewhere; the description names them) and the skills that fit the change to load first (such as `updating-docs`, `comparing-options`). They run, build and edit what the review needs in the author's committed checkout, undoing each edit by path (`git restore <path>`, new files deleted), never by commit or `git stash` (every worktree shares one list). Of several at once, the brief names the one that may edit, build or run checks that write; the rest read. The user's own rules still hold, someone else's code runs only with the user's OK, and pushing, posting and merging stay with the author.
2. **One reviewer covers every angle below**, unless the change adds a dependency, a secret, a network path or a second repository: then one reviewer per angle, at the same time, since one runs out of attention there.
3. **Each finding** takes the form the skill's step 3 gives, says who it breaks for, and is run when it can be. A change to a skill or agent rules cites what it saw (the sessions, the counts), and reviewers check that evidence, since one session rarely shows the pattern.

## Angles

**Correctness.** Does it do what the description says on every path: failures, empty and odd input, retries, clocks and time zones, concurrency, the first run and the hundredth? Do both sides of every interface (a request and its handler, a writer and its reader, two repositories) agree on names, shapes and limits? Does each `monkeypatch.setattr(module, "name")` or mock target the module that defines the name? On a module that only imported it, it changes nothing and the test passes for the wrong reason.

**Run it as its users start it**, not only by importing it in a test: from the installed layout (Python: a flat folder of the installed files, with `python -Es`), the script by its own path, the unit or command line that names it. List the run-time paths tests skip and run each: an import inside a function, a file another program runs by name, a string an installer or deploy step checks for.

**Design.** Does the change deepen a module (more behind the same interface) or widen an interface (more names other modules must know)? Count the names crossing module lines before and after. Check a `Design:` section's counts and import order against the code, and that the design it dropped really was worse. A load-time import cycle is a finding.

**Moved code.** Parse each top-level definition the change moves, at base and head (Python: `ast.dump` of each, which leaves out line numbers), and compare. Every difference the description does not list is a finding: a move hides edits from a reader of the diff.

**One way per job.** Search the repository for each helper, setting and pattern the change adds. Doing a job the project already does another way is a finding: name the existing way, and whether to use it or merge both. So is a convention the change adds or relies on that no check holds every instance to.

**Security and exposure.** Read it as an attacker would:

- What becomes reachable that was not, and by whom?
- What does each published value reveal to someone who polls it and keeps the history?
- Where does each secret live, who can read it there, and what can a stolen one do?
- What new code runs with what reach: dependencies pinned by hash or not, network and file access beyond the job's need?
- Can a placeholder, a default or an empty value be abused before the real one is set?
- In a public repository, do the diff or the description name anything private: hosts, addresses, paths, accounts, work projects or people?

**Performance and cost.** Page weight, request count, startup and response time, and any quota or free-tier limit the change adds calls against. What happens when someone sends many requests on purpose?

**Docs, here, in the related repositories and in the user's private notes, if any.** Search each (READMEs, runbooks, design docs, notes, code comments, the description itself) for text describing what changed; each claim the change makes false is a finding, quoting the line and file, and the rest is left alone. Check each claim against the code, not the doc's own wording (`updating-docs`, when installed). Then size: `git diff --stat <base> -- <paths>` over the docs, rules and skills the diff touches. Net lines added are a finding unless the description says in one line why nothing could be reworded, merged or moved out; a new need is a reason, a fix that only adds a line is not.

**Shipping order.** When the change spans repositories or needs a secret, a migration or a setting: does any order of merging and deploying break something in between? Is each step that needs the user named before the merge that depends on it?
