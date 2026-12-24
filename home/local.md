
# On Colin's own machines

- Run CPU work at full speed, even during a game.
- Check active games and GPU load before local GPU jobs, running automatically when quiet and asking if busy or unclear.
- Stop your GPU jobs, including games and game tests, when he wants to game.
- Build dev tooling for Windows only; CI may run on Linux or macOS runners.
- In PowerShell, pass backticked text in single quotes or a single-quoted here-string, never double quotes.
- The one secret unlock allowed is `sops exec-env` on a `secrets.sops.yaml`.
- Agent keys, Linear's included, are in `D:/Claude Projects/notes/04-dev/secrets.sops.yaml` (`~/code/notes/…` on the Mac); never search the disk for them.
- Run any command you hand him in his shell first, and stop idle servers you started.
