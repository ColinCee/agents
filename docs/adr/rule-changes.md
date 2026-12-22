# How agent rules get better

A lesson from a session goes in its one home (`recording-learnings`); a rule still broken after two wordings becomes a hook or check.

## Lost, and why

- **A third wording of a broken rule:** "never end on an offer" and the reply-length cap each failed twice reworded; hooks on commit paths and skill loading cut what they target by about 80%.
- **Measuring each rule change from session logs, with trials and before-and-after verdicts:** most rules got 5 to 19 chances a week against the 40 or more a verdict needs; about 1 in 4 verdicts passed a change that did nothing; several measures could not see the mistake they counted; keeping it running took most of each daily review.
- **A reminder at every stop, or a judge model labelling stops:** no effect that could be shown, at an extra agent turn each; the judge caught 16% of needless stops.
- **A stop hook sending back replies that end on an offer:** on 812 labelled stops it would have sent back 50 questions that were the user's to answer for 38 needless ones.
- **Skills for general reasoning:** plain Haiku passed 6.4 of 7 checks without `comparing-options` and at best 7 with it, at 1.5 times the tokens; a planning skill scored 0.31 against 0.34 without. Skills that state the user's taste gained 32 to 71 points.
- **A long review guide:** 20 of 27 known bugs found against 18 with none, at 2.6 times the cost and more alarms on the control changes.
