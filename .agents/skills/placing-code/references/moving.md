# Moving code without breaking callers

Move code to where its job lives without rewriting it. Splitting a big module is its own change after the moves (`references/splitting.md`).

- **Leave in place what finds itself by location:** search for `__file__`, `parent.parent` and `import.meta.url` first.
- **Find what names the old path:** imports, workflows, docs, skills, installers, and size or line-count records keyed by path. Update them in the same change.
- **Find checks that only look in the top folder** (`glob("*.py")`): after a move they pass while checking nothing.
- **Move what nothing else imports first,** and modules that import each other together.
- **Keep file names, and keep each moved name importable from its old place** until its callers move.
- **Start the app, command or server once the way its users do:** a move breaks imports that only load at run time.
- **Merge while nothing else is changing those files.**
