# Problems agents met

A problem costs the user or agents something past the task that met it: speed, gameplay, tokens, waits, hand work or anything that misled. A task's own unfinished work, a one-off, a nit and an agent's own mistake are not problems.

## Logging one

1. Fix what your own task will finish anyway, in your own pull request; log only friction that outlives the task.
2. Log it in the pull request of the work that met it, never in one of its own.
3. It goes in the repository's `problems/<what-is-wrong>.md`; one only another repository's change would fix goes in `~/.claude/problems/`, outside git.
4. A public repository's notes hold nothing private.
5. Look first: `git fetch`, `git grep -h "^# " origin/main -- problems`, and `~/.claude/problems/`.
6. The same problem, whatever the words: add your branch and day to Seen, and any cost you measured.
7. A new one gets a note like this:

```
# What is wrong, in a line

- Cost: 44 failed runs in 26 sessions
- Seen: <branch>, 29 Nov; <branch>, 30 Nov
- Card: 2 Dec

How to see it, and the cause if proven.
```

Card is left out until a card is proposed.

## Raising one

1. Propose a task card with a full brief when three sessions saw a note, or a check fails on main.
2. Do the same at once for a game that crashes, plays wrong or misses a measured budget.
3. Propose one card a session, the costliest, and none for a note whose Card is under a week old.
4. Set Card to the day once the card shows.

## Clearing one

1. A task for a note first checks it on current main, by reproducing it or measuring its cost.
2. Not real, or too cheap to fix: its pull request deletes the note.
3. Real: its pull request fixes it and deletes the note.
4. A pull request that fixes a problem deletes its note too, never in a later one.
