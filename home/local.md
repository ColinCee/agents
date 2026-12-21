
# On Colin's own machines

- Run CPU work at full speed, even during a game.
- Check active games and GPU load before local GPU jobs, running automatically when quiet and asking if busy or unclear.
- Stop your GPU jobs, including games and game tests, when he wants to game.
- Build dev and CI tooling for Windows only; macOS is runner-only.
- After merging to agents run `npm run install-home -- --apply`, and `npm run install-skills` when skills changed.
- In PowerShell, pass backticked text in single quotes or a single-quoted here-string, never double quotes.
- The one secret unlock allowed is `sops exec-env` on a `secrets.sops.yaml` (agent keys: `notes/04-dev/secrets.sops.yaml`).
- Run any command you hand him in his shell first, and stop idle servers you started.
