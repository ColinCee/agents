---
name: reviewing-sessions
description: Reviews past Claude Code sessions on demand to find what the user corrected and which rules were broken, then puts each lesson in its one home. Use when asked to review recent sessions or what the user keeps correcting.
license: MIT
compatibility: Requires uv and git.
---

Use this on demand to spot recurring friction in past sessions and put each lesson in its one home.

1. **List the day's sessions** with DuckDB (below): every session with a message from the user that day, with project and message count. Default: yesterday, in UTC.
2. **Read in parallel.** Give each long session, and the short ones together, to cheaper-model subagents with `references/corrections.md` or `references/broken-rules.md`. Pass on no token, key or password.
3. **Verify and merge.** For each broken rule, check that the rule was actually in that turn's instructions or loaded skills; drop false positives. Merge findings by lesson, counting sessions and projects.
4. **Check where each lesson already lives:** `~/.claude/AGENTS.md`, each project's `AGENTS.md`, and installed skills. A lesson already written down and still broken is the key finding: it needs a hook, a sharper wording, or a better home.
5. **Give each lesson one home:**
   - Holds for most sessions across projects → `home/AGENTS.md`, once the user agrees (or a hook if prose failed).
   - Seen in one project → that project's `AGENTS.md`.
   - A skill done wrong, or seen in several projects for one kind of work → the step of that skill it belongs to.
   - The same multi-step job asked repeatedly → a skill candidate.

## Reading the sessions

Claude Code stores each session in `~/.claude/projects/<project>/<session id>.jsonl`, one JSON entry per line. Query them with DuckDB:

```
uv run --with duckdb --with pytz python -c "import duckdb,sys; [print(*r, sep=' | ') for r in duckdb.sql(sys.stdin.read()).fetchall()]" < query.sql
```

Read lines as raw JSON and pull only the fields needed. One session's messages in order:

```sql
with e as (select json j from read_ndjson_objects('<home>/.claude/projects/*/*.jsonl', ignore_errors=true, maximum_object_size=268435456)),
m as (
  select distinct on (j->>'uuid') j->>'sessionId' session, j->>'timestamp' ts, j->>'type' kind, j->>'turnOrigin' origin,
    case when (j->'attachment'->>'type') = 'queued_command' then j->'attachment'->>'prompt'
         when json_type(j->'message'->'content') = 'VARCHAR' then j->'message'->>'content'
         else array_to_string(json_extract_string(j, '$.message.content[*].text'), chr(10)) end body
  from e where j->>'sessionId' like '<id>%' and j->>'type' in ('user', 'assistant', 'attachment') and not coalesce((j->>'isMeta')::bool or (j->>'isCompactSummary')::bool, false))
select ts, kind, origin, b from (select *, if(kind = 'assistant', body, regexp_replace(regexp_replace(body, '(?s)<system-reminder>.*?</system-reminder>', '', 'g'), '^\s+|\s+$', '', 'g')) b from m) where b <> '' order by ts
```

Where things are:
- A `user` entry holding a `tool_result` is tool output; `isMeta` is a harness note, `isSidechain` a subagent's, `isCompactSummary` a compaction summary.
- User typing is `turnOrigin = 'human'`, or a `queued_command` attachment whose text does not start with `<`.
- Session rules live in `attachment.type = 'instructions'` (`files[].path` and `.content`); loaded skill text is the `isMeta` entry after its `Skill` call.
- Continued sessions copy parent entries with the same `uuid`: count each `uuid` once.
