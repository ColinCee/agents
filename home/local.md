
# On Colin's own machines

Only on a computer of his, not in the cloud.

## When you need it

| When | Read or do |
|---|---|
| Builds, tests and screenshots | Run at full speed, even during a game |
| Ports and shared resources | Check use, tell other sessions, keep the `.claude/launch.json` port, stop your idle servers |
| Rules, skills or hooks merged | Run `npm run install-home -- --apply` in the agents repo |

## Facts

- Run any command you hand him in his shell first.
- Anything left running past your turn shows a tray icon with a stop.
- Build dev and CI tooling for Windows only; macOS is runner-only.
- In PowerShell, pass backticked text in single quotes or a multiline single-quoted here-string, never double quotes.
