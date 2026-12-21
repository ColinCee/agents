// Query or mutate Linear's GraphQL API using LINEAR_API_KEY; mutations dry-run unless --apply is passed.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
const ENDPOINT = "https://api.linear.app/graphql";
const TIMEOUT_MS = 30_000; // Linear GraphQL calls finish well under 30s; bound hangs cleanly
const OUTPUT_LIMIT_BYTES = 120_000; // cap huge introspection/list responses so stdout stays readable
const HELP = `Run a Linear GraphQL query or mutation using LINEAR_API_KEY.
Queries run immediately; mutations print a dry-run preview unless --apply is passed.

  node linear-graphql.mjs (--query <gql> | --file <path>) [--vars <json>] [--apply] [--json]

--query <gql>   Inline GraphQL query or mutation
--file <path>   Read the GraphQL document from a UTF-8 file
--vars <json>   JSON object of GraphQL variables (default: {})
--apply         Execute a GraphQL mutation (omitting it reports a dry run)
--json          Print compact single-line JSON to stdout
--help          Show this help and exit 0

Environment:
  LINEAR_API_KEY  Personal API key from Linear Settings -> Security & access (never printed)

Exit codes: 0 success or dry run, 1 HTTP or GraphQL error, 2 bad arguments or missing key.`;
/** Strip GraphQL line comments and quoted strings so operation-type detection ignores them. */
function stripCommentsAndStrings(doc) {
    return doc
        .replace(/"""[\s\S]*?"""/g, '""')
        .replace(/"(?:\\.|[^"\\\r\n])*"/g, '""')
        .replace(/#[^\r\n]*/g, "");
}
/** True when the GraphQL document defines at least one mutation operation. */
export function isMutation(doc) {
    const cleaned = stripCommentsAndStrings(doc);
    let depth = 0;
    let i = 0;
    while (i < cleaned.length) {
        const ch = cleaned[i];
        if (ch === "{") {
            depth++;
            i++;
            continue;
        }
        if (ch === "}") {
            depth = Math.max(0, depth - 1);
            i++;
            continue;
        }
        if (depth === 0 && /[A-Za-z_]/.test(ch ?? "")) {
            let j = i;
            while (j < cleaned.length && /[A-Za-z0-9_]/.test(cleaned[j] ?? ""))
                j++;
            if (cleaned.slice(i, j) === "mutation")
                return true;
            i = j;
            continue;
        }
        i++;
    }
    return false;
}
function formatOutput(value, compact) {
    const raw = compact ? JSON.stringify(value) : JSON.stringify(value, null, 2);
    if (Buffer.byteLength(raw, "utf8") <= OUTPUT_LIMIT_BYTES) {
        return { text: raw, truncated: false };
    }
    const clipped = raw.slice(0, OUTPUT_LIMIT_BYTES);
    return { text: `${clipped}\n... [truncated at ${OUTPUT_LIMIT_BYTES} bytes]`, truncated: true };
}
export async function run(argv, env = process.env) {
    let values;
    try {
        ({ values } = parseArgs({
            args: argv,
            strict: true,
            allowPositionals: false,
            options: {
                query: { type: "string" },
                file: { type: "string" },
                vars: { type: "string" },
                apply: { type: "boolean", default: false },
                json: { type: "boolean", default: false },
                help: { type: "boolean", default: false },
            },
        }));
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { code: 2, stdout: "", stderr: `Bad arguments: ${message}\nRun with --help for usage.\n` };
    }
    if (values.help) {
        return { code: 0, stdout: `${HELP}\n`, stderr: "" };
    }
    if ((values.query && values.file) || (!values.query && !values.file)) {
        return {
            code: 2,
            stdout: "",
            stderr: "Pass exactly one of --query <gql> or --file <path>. Run with --help for usage.\n",
        };
    }
    let query = values.query ?? "";
    if (values.file) {
        try {
            query = readFileSync(values.file, "utf8");
        }
        catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return { code: 2, stdout: "", stderr: `Could not read --file "${values.file}": ${message}\n` };
        }
    }
    if (!query.trim()) {
        return { code: 2, stdout: "", stderr: "GraphQL document is empty. Provide a query or mutation.\n" };
    }
    let variables = {};
    if (values.vars !== undefined) {
        try {
            const parsed = JSON.parse(values.vars);
            if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
                return { code: 2, stdout: "", stderr: '--vars must be a JSON object (for example: \'{"id":"..."}\').\n' };
            }
            variables = parsed;
        }
        catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return { code: 2, stdout: "", stderr: `Invalid JSON in --vars: ${message}\n` };
        }
    }
    const compact = Boolean(values.json);
    const mutating = isMutation(query);
    if (mutating && !values.apply) {
        const preview = formatOutput({ dryRun: true, mutation: true, query, variables }, compact);
        return {
            code: 0,
            stdout: `${preview.text}\n`,
            stderr: "Dry run: mutation not sent. Re-run with --apply to execute.\n",
        };
    }
    const apiKey = env.LINEAR_API_KEY?.trim();
    if (!apiKey) {
        return {
            code: 2,
            stdout: "",
            stderr: "LINEAR_API_KEY is not set. Create a personal API key in Linear Settings -> Security & access and set LINEAR_API_KEY in your environment.\n",
        };
    }
    const endpoint = env.LINEAR_API_URL?.trim() || ENDPOINT;
    let response;
    try {
        response = await fetch(endpoint, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: apiKey,
            },
            body: JSON.stringify({ query, variables }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { code: 1, stdout: "", stderr: `Linear API request failed: ${message}\n` };
    }
    const rawBody = await response.text();
    let parsedBody = null;
    try {
        parsedBody = JSON.parse(rawBody);
    }
    catch {
        parsedBody = null;
    }
    if (!response.ok) {
        const detail = parsedBody?.errors
            ?.map((e) => e.message)
            .filter(Boolean)
            .join("; ") || rawBody.slice(0, 300);
        return { code: 1, stdout: "", stderr: `Linear API HTTP ${response.status}: ${detail}\n` };
    }
    if (parsedBody?.errors?.length) {
        const formatted = formatOutput(parsedBody, compact);
        const messages = parsedBody.errors.map((e) => e.message ?? "Unknown GraphQL error").join("; ");
        return { code: 1, stdout: `${formatted.text}\n`, stderr: `Linear GraphQL error: ${messages}\n` };
    }
    const formatted = formatOutput(parsedBody ?? rawBody, compact);
    const note = formatted.truncated ? `Output truncated to ${OUTPUT_LIMIT_BYTES} bytes.\n` : "";
    return { code: 0, stdout: `${formatted.text}\n`, stderr: note };
}
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
    const result = await run(process.argv.slice(2));
    if (result.stdout)
        process.stdout.write(result.stdout);
    if (result.stderr)
        process.stderr.write(result.stderr);
    process.exit(result.code);
}
