import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { isMutation, run } from "./linear-graphql.mjs";

describe("isMutation", () => {
  test("detects mutations even with leading comments or named operations", () => {
    expect(isMutation('mutation { customViewDelete(id: "1") { success } }')).toBe(true);
    expect(isMutation("# comment\nmutation Rename($id: String!) { workflowStateUpdate(id: $id) { success } }")).toBe(
      true,
    );
  });

  test("does not treat queries or string literals mentioning mutation as mutations", () => {
    expect(isMutation("query { viewer { id } }")).toBe(false);
    expect(isMutation("{ customViews { nodes { id name } } }")).toBe(false);
    expect(isMutation('query { issue(id: "mutation") { title } }')).toBe(false);
  });
});

describe("linear-graphql CLI", () => {
  test("--help succeeds without LINEAR_API_KEY", async () => {
    const res = await run(["--help"], {});
    expect(res.code).toBe(0);
    expect(res.stdout).toContain("--apply");
    expect(res.stderr).toBe("");
  });

  test("mutations dry-run by default without hitting the network or needing a key", async () => {
    const res = await run(
      ["--query", 'mutation { customViewDelete(id: "abc") { success } }', "--vars", '{"id":"abc"}', "--json"],
      {},
    );
    expect(res.code).toBe(0);
    expect(res.stderr).toContain("Dry run");
    expect(JSON.parse(res.stdout)).toMatchObject({ dryRun: true, mutation: true, variables: { id: "abc" } });
  });

  test("fails with exit code 2 when LINEAR_API_KEY is missing on a live request", async () => {
    const res = await run(["--query", "query { viewer { id } }"], {});
    expect(res.code).toBe(2);
    expect(res.stderr).toContain("LINEAR_API_KEY");
  });

  test("sends Authorization header, returns data on success, and exits 1 on GraphQL errors", async () => {
    let seenAuth = "";
    let seenBody = "";
    const server = createServer((req, res) => {
      seenAuth = String(req.headers.authorization ?? "");
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        seenBody = Buffer.concat(chunks).toString("utf8");
        const parsed = JSON.parse(seenBody) as { query: string };
        res.writeHead(200, { "Content-Type": "application/json" });
        if (parsed.query.includes("boom")) {
          res.end(JSON.stringify({ errors: [{ message: "boom failed" }] }));
        } else {
          res.end(JSON.stringify({ data: { viewer: { id: "u1" } } }));
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const env = { LINEAR_API_KEY: "lin_api_test_key", LINEAR_API_URL: `http://127.0.0.1:${port}/graphql` };

    try {
      const ok = await run(["--query", "query { viewer { id } }", "--json"], env);
      expect(ok.code).toBe(0);
      expect(seenAuth).toBe("lin_api_test_key");
      expect(JSON.parse(ok.stdout)).toEqual({ data: { viewer: { id: "u1" } } });

      const err = await run(["--query", "mutation { boom }", "--apply", "--json"], env);
      expect(err.code).toBe(1);
      expect(err.stderr).toContain("boom failed");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("Linear shortcuts", () => {
  const env = { LINEAR_API_KEY: "test" };
  const page = <T>(nodes: T[], endCursor?: string) => ({ nodes, pageInfo: { hasNextPage: !!endCursor, endCursor } });
  const issue = {
    identifier: "T-1",
    title: "First",
    priority: 0,
    state: { name: "Ready" },
    labels: page([{ name: "Review", parent: { name: "Need" } }]),
    inverseRelations: page([]),
    linkedTo: page([]),
    linkedFrom: page([]),
    comments: page([]),
  };
  const project = (issues: unknown[], after?: string) => ({ id: "p", name: "Test", issues: page(issues, after) });
  const reply = (data: unknown) => Response.json({ data });

  afterEach(() => vi.restoreAllMocks());

  test("paginates before ranking and reports only live incoming blockers", async () => {
    const block = (identifier: string, type: string) => ({ type: "blocks", issue: { identifier, state: { type } } });
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(reply({ projects: { nodes: [project([issue], "next")] } }))
      .mockResolvedValueOnce(
        reply({
          projects: {
            nodes: [
              project([
                {
                  ...issue,
                  identifier: "T-2",
                  priority: 1,
                  inverseRelations: page([
                    block("T-4", "started"),
                    block("T-5", "canceled"),
                    block("T-6", "completed"),
                    { type: "related" },
                  ]),
                },
                { ...issue, identifier: "T-3", projectMilestone: { name: "Now", sortOrder: 0 } },
              ]),
            ],
          },
        }),
      );
    const result = await run(["queue", "big-test"], env);
    expect(result.code).toBe(0);
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body)).variables).toEqual({
      project: "big-test",
      spaced: "big test",
      after: "next",
    });
    expect(result.stdout.match(/T-\d/g)).toEqual(["T-3", "T-2", "T-4", "T-1"]);
    expect(result.stdout).toContain("P1 | Need=Review | blocked by T-4");
  });

  test("rejects ambiguous projects", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply({ projects: { nodes: [project([]), project([])] } }));
    expect(await run(["queue", "Test"], env)).toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("UUID"),
    });
  });

  test("an issue with too many links says so and hides no other issue", async () => {
    const many = { ...issue, inverseRelations: page([], "more"), linkedTo: page([], "more") };
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(reply({ projects: { nodes: [project([many, { ...issue, identifier: "T-2" }])] } }))
      .mockResolvedValueOnce(reply({ i0: many }));
    const queued = await run(["queue", "Test"], env);
    expect(queued.code).toBe(0);
    expect(queued.stdout.split("\n").filter((line) => line.includes("MORE LINKS"))).toHaveLength(1);
    expect(queued.stdout).toContain("T-2");
    expect((await run(["read", "T-1"], env)).stdout).toContain("Related: more not shown");
  });

  test("batches by variable, keeps full discussion text and prints workflow IDs once per team", async () => {
    const detail = {
      ...issue,
      id: "u",
      description: "A\nB",
      comments: page([{ body: "Review this", createdAt: "2026-01-01", user: null }]),
      team: { key: "T", states: page([{ name: "Ready", id: "s" }]) },
    };
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(reply({ i0: detail, i1: { ...detail, identifier: "T-2" } }));
    const result = await run(["read", "T-1", "T-2", "--states"], env);
    expect(fetch).toHaveBeenCalledTimes(1);
    const { query, variables } = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
    expect(variables).toEqual({ id0: "T-1", id1: "T-2" });
    expect(query).toContain("i1: issue(id: $id1)");
    expect(query).toContain("states");
    expect(query).toContain("url");
    expect(result.stdout).toContain("A\nB");
    expect(result.stdout).toContain("Review this");
    expect(result.stdout.match(/Ready=s/g)).toHaveLength(1);
  });

  test("lists related issues linked from either side, and nothing else", async () => {
    const linked = (identifier: string) => ({ identifier, title: `Title ${identifier}`, state: { name: "Ready" } });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      reply({
        i0: {
          ...issue,
          linkedTo: page([
            { type: "related", relatedIssue: linked("T-7") },
            { type: "blocks", relatedIssue: linked("T-8") },
          ]),
          linkedFrom: page([{ type: "related", issue: linked("T-9") }]),
        },
      }),
    );
    const { stdout } = await run(["read", "T-1"], env);
    expect(stdout.match(/^Related .*$/gm)).toEqual([
      "Related T-7 | Ready | Title T-7",
      "Related T-9 | Ready | Title T-9",
    ]);
  });

  test("never reports a partial read as complete", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(reply({ i0: { ...issue, comments: page([], "more") } }))
      .mockResolvedValueOnce(reply({ i0: issue, i1: null }));
    expect(await run(["read", "T-1"], env)).toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("comments"),
    });
    expect(await run(["read", "T-1", "T-2"], env)).toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("T-2"),
    });
  });

  test("archives finished issues from every page, only with --apply, and never above open work", async () => {
    const sent: { query: string; variables: Record<string, unknown> }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
      const { query, variables } = JSON.parse(String(init?.body));
      sent.push({ query, variables });
      if (query.includes("query Teams")) return reply({ teams: { nodes: [{ key: "T" }] } });
      if (query.includes("query Open"))
        return reply({ issues: page([{ id: "open", parent: { id: "c", parent: { id: "d", parent: null } } }]) });
      if (query.includes("mutation")) return reply({ i0: { success: true }, i1: { success: false } });
      return reply({
        issues: variables.after
          ? page([
              { id: "b", identifier: "T-2" },
              { id: "c", identifier: "T-3" },
              { id: "d", identifier: "T-4" },
            ])
          : page([{ id: "a", identifier: "T-1" }], "next"),
      });
    });
    const archives = () => sent.filter((request) => isMutation(request.query)).map((request) => request.variables);

    const preview = await run(["archive", "T"], env);
    expect(preview.stdout).toBe("Dry run, would archive 2 finished. T-1 T-2\nKept, with open sub-issues: T-3 T-4\n");
    expect(archives()).toEqual([]);

    const applied = await run(["archive", "T", "--apply"], env);
    expect(archives()).toEqual([{ id0: "a", id1: "b" }]);
    expect(applied).toMatchObject({ code: 1, stderr: expect.stringContaining("did not archive T-2") });
  });

  test("a mistyped team is an error, not nothing to archive", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply({ teams: { nodes: [] } }));
    expect(await run(["archive", "X"], env)).toMatchObject({ code: 1, stderr: expect.stringContaining("Team X") });
  });

  describe("edits by name", () => {
    const named = (id: string, name: string, parent: unknown = null) => ({ id, name, team: null, parent });
    const model = { id: "g", name: "Model" };
    const team = { id: "t", key: "T", states: page([named("s1", "Ready"), named("s2", "Needs me")]) };
    const project = {
      id: "p",
      name: "Big Game",
      projectMilestones: page([named("and", "First & win"), named("m", "First win"), named("last", "Best & last")]),
    };
    const labels = [named("old", "Opus 5", model), named("new", "Opus 5.6", model), named("bug", "Bug")];
    const folder = mkdtempSync(join(tmpdir(), "linear-"));
    const file = join(folder, "text.md");
    let sent: Record<string, unknown>[];

    beforeEach(() => {
      sent = [];
      writeFileSync(file, "# A title\n\nThe body\n");
      vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
        const { query, variables } = JSON.parse(String(init?.body));
        if (isMutation(query)) {
          sent.push(variables);
          return reply({ issue: { success: true, issue: { ...issue, url: "https://l/T-1" } } });
        }
        if (query.includes("query Current"))
          return reply({ issue: { id: "u", team, project, labels: page([labels[0], labels[2]]) } });
        if (query.includes("query Labels")) return reply({ issueLabels: page(labels) });
        if (query.includes("query Projects")) return reply({ projects: page([named("p", "Big Game")]) });
        if (query.includes("query Project(")) return reply({ project });
        return reply({ teams: { nodes: [team] } });
      });
    });
    afterAll(() => rmSync(folder, { recursive: true }));

    test("update looks names up, and a label takes the place of the one its group had", async () => {
      const args = ["update", "T-1", "--state", "needs-me", "--label", "opus-5.6", "--comment-file", file];
      expect((await run(args, env)).stdout).toContain("Dry run");
      expect(sent).toEqual([]);
      const applied = await run([...args, "--apply"], env);
      expect(applied.stdout).toContain("https://l/T-1");
      expect(sent).toEqual([
        {
          id: "u",
          input: { stateId: "s2", addedLabelIds: ["new"], removedLabelIds: ["old"] },
          body: "# A title\n\nThe body",
        },
      ]);
    });

    test("create takes its title from the file's first line", async () => {
      const args = ["create", "T", "--body-file", file, "--project", "big-game", "--milestone", "first-win"];
      const made = await run([...args, "--state", "ready", "--priority", "2", "--label", "bug", "--apply"], env);
      expect(made.code).toBe(0);
      expect(sent).toEqual([
        {
          input: {
            stateId: "s1",
            priority: 2,
            projectMilestoneId: "m",
            teamId: "t",
            title: "A title",
            description: "The body",
            projectId: "p",
            labelIds: ["bug"],
          },
        },
      ]);
    });

    test("create takes the project UUID that queue and read print", async () => {
      await run(["create", "T", "--body-file", file, "--project", "p", "--apply"], env);
      expect(sent).toMatchObject([{ input: { projectId: "p" } }]);
    });

    test("a name may leave out its &, which sops exec-env cannot pass on Windows", async () => {
      await run(["update", "T-1", "--milestone", "best-last", "--apply"], env);
      expect(sent).toMatchObject([{ input: { projectMilestoneId: "last" } }]);
    });

    test("a finished write is never reported as failed", async () => {
      vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) =>
        String(init?.body).includes("mutation")
          ? reply({ issue: { success: true, issue: { ...issue, url: "https://l/T-1", labels: page([], "more") } } })
          : reply({ issue: { id: "u", team, project, labels: page([]) } }),
      );
      const result = await run(["update", "T-1", "--state", "ready", "--apply"], env);
      expect(result).toMatchObject({ code: 0, stdout: "T-1 https://l/T-1\n" });
    });

    test("a team's own label wins over the workspace's, and a group is no label", async () => {
      labels.push({ ...named("ours", "Bug"), team: { key: "T" } as never }, {
        ...named("g", "Model"),
        isGroup: true,
      } as never);
      await run(["update", "T-1", "--label", "bug", "--apply"], env);
      expect(sent).toMatchObject([{ input: { addedLabelIds: ["ours"] } }]);
      expect(await run(["update", "T-1", "--label", "model", "--apply"], env)).toMatchObject({ code: 1 });
      labels.splice(3);
    });

    test("an unknown name lists the real ones and sends nothing", async () => {
      const result = await run(["update", "T-1", "--state", "doing", "--apply"], env);
      expect(result).toMatchObject({ code: 1, stderr: expect.stringContaining("Ready, Needs me") });
      expect(sent).toEqual([]);
    });

    test("refuses flags that do not belong before authentication", async () => {
      for (const args of [
        ["update", "T-1"],
        ["update", "T-1", "--state", ""],
        ["update", "T-1", "--priority", "9"],
        ["update", "T-1", "--project", "p"],
        ["create", "T", "--state", "ready"],
        ["read", "T-1", "--state", "ready"],
      ])
        expect(await run(args, {})).toMatchObject({ code: 2 });
    });
  });

  test("a project name split at its spaces is told how to write it", async () => {
    expect(await run(["queue", "'Big", "Game'"], {})).toMatchObject({
      code: 2,
      stderr: expect.stringContaining("queue big-game"),
    });
  });

  test("rejects mixed raw operations and invalid read commands before authentication", async () => {
    for (const args of [
      ["read"],
      ["queue", "A", "B"],
      ["queue", "A", "--states"],
      ["read", "T-1", "--apply"],
      ["queue", "A", "--apply"],
      ["archive"],
      ["read", "T-1", "--query", "mutation { write }"],
      ["read", "1", "2", "3", "4", "5", "6"],
    ]) {
      expect(await run(args, {})).toMatchObject({ code: 2, stderr: expect.stringContaining("Expected queue") });
    }
  });
});
