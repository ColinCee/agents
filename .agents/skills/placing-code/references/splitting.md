# Splitting a file or adding a module

The first split that comes to mind follows the file's headings, not who calls what. A line cap picks seams at random too. Count before moving code.

1. Map who uses each top-level name with the language's own parser (`ast`, the TypeScript compiler API), tests included.
2. Design it two ways that put the seams in different places, not two namings of one split. One shared module of types often loses: it had more crossings (67 against 59) and load-time cycles.
3. Count the names that cross module lines in each: every `module.name` and `from module import name`, each once. Names a test reaches count too.
4. Keep the design with fewer crossings, and drop any with an import cycle at load time (imports under `if TYPE_CHECKING:` or inside a function do not count).
5. Reach a sibling by `module.name`: `from x import name` copies the name, so a test's patch on `x` misses the copy.
6. Write a `Design:` section in the pull request: each design in a line, its crossing count, the kept one's import order and why the other lost.
