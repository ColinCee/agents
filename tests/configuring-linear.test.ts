import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, test } from "vitest";
import { isMutation, run } from "../src/skills/configuring-linear/scripts/linear-graphql.mjs";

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
