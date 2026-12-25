# Reviewing a change

A fresh agent finds what the author did not think of, but only when given the change, not the author's list of what to check.

## Brief

Give the reviewer:

- `<base>...<sha>` of a commit already landed (never tell a reviewer to wait for a commit), read through git, with anything run in its own `git worktree add <temp> <sha>`, removed after and never using `git stash` (every worktree shares one list)
- the issue or request verbatim, then the draft description as a file to open only after reading the base code
- this file, the related repositories' paths and the skills that fit the change
- the limits: the user's own rules hold, someone else's code runs only with the user's OK, and pushing, posting and merging stay with the author

One reviewer covers everything below. Use one per angle only when the change adds a dependency, a secret, a network path or a second repository.

Each finding is a line, what breaks and for whom, and a repro that was run when it can be. Report only what would change the code or a doc: an unproven worry is a question, not a finding.

## What reviewers miss

- **Bandaids (blocking).** List the cause and every place that shares it from the issue and base code, then compare. These block: a place left unfixed unless the user agreed, even if a follow-up covers it; a special case or retuned constant where the rule's owner should be read; a test of only the reported case when a class-wide one is possible; a question in the issue left unanswered.
- **Run it as its users start it,** from the installed layout, not only by importing it in a test. Tests skip an import inside a function, a file another program runs by name, and a string an installer checks for.
- **Both sides of every interface** (a request and its handler, a writer and its reader, two repositories) agree on names, shapes and limits.
- **Mocks that change nothing.** `monkeypatch.setattr(module, "name")` must target the module that defines the name.
- **Moved code.** Compare each moved definition at base and head (Python: `ast.dump`). A difference the description does not list is a finding.
- **A second way to do a job** the project already does, or code nothing uses, in the files it edits. Name the existing way, or the search that found no use. Check a `Design:` section's counts against the code.
- **A new check** (a test, lint or gate meant to catch a kind of mistake). One mind wrote both it and its planted mistakes, so a fresh agent on another of your plan's models, given the rule but not the check, writes realistic mistakes and correct cases. Report caught out of planted and false alarms out of correct. Close each miss or name it as a limit, then score a fresh blind set. A test of one behaviour needs only to fail with its fix undone.
- **Exposure.** What becomes reachable and by whom, where each secret lives, an empty or default value abused before the real one is set, a free-tier limit someone could exhaust on purpose and, in a public repository, anything private in the diff or description.
- **Docs the change makes false,** here, in related repositories and in the user's private notes. Quote the line. Net lines added to docs, rules or skills need a reason in the description.
- **Shipping order.** When it spans repositories or needs a secret, migration or setting: does any order of merging break something in between?
