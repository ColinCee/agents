# A hook test fails when the checkout sits in the temp folder

- Status: open
- Kind: agents
- Cost: one red `npm run check` in a worktree under the temp folder, rerun from the main checkout to tell it from a real failure
- Seen: settle-no-estimates, 1 Dec

`tests/require-skill.test.ts` "needs only writing-comments before writing a new code file" writes beside the test file and expects a refusal, but the hook leaves files under the temp folder alone, so it passes only when the repository is outside it.
