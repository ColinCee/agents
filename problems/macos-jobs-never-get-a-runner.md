# macOS CI jobs never get a runner and are cancelled at 15 minutes

- Cost: 5 of 20 check runs on 2 Dec failed this way, 1 on main; each blocks a merge for 15 minutes and a rerun hit it again
- Seen: look-switcher, 2 Dec; claude/exciting-easley-e3ca46, 2 Dec

A `macos-latest` job sits with no runner name and no steps, then ends `cancelled` at 15 minutes; the run fails. Linux and Windows jobs on the same run pass. See runs 46950888580 (twice), 46930138749, 46855768006, 46852285401, 46852277239: `gh api repos/ColinCee/agents/actions/runs/<id>/jobs`.
