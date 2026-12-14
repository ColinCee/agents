
# On Colin's own machines

Only on a computer of his, not in the cloud.

- Builds, tests and screenshots run at full speed, even during a game.
- Ask before a GPU job; stop yours, games and game tests included, when he wants to game.
- Build dev and CI tooling for Windows only; macOS is runner-only.
- After merging to agents run `npm run install-home -- --apply`, and `npm run install-skills` when skills changed.
- In PowerShell, pass backticked text in single quotes or a single-quoted here-string, never double quotes.
- Desktop secrets live in SOPS-encrypted `secrets.sops.yaml` files (agent keys in `notes/04-dev/secrets.sops.yaml`); run commands with `sops exec-env`.
- Run any command you hand him in his shell first, and stop idle servers you started.
