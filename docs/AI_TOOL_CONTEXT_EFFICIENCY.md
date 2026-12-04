# Tool context efficiency

Managed turns can start with local source references when `read_file` is authorized without prompting. A selected path, explicit path, or exact symbol anchors the search. Relative imports and related tests can extend that result. The desktop sends up to six path and line-range tuples and keeps source revisions in the local index. The model can read the indicated ranges in a batch and use the existing tools to search more broadly as needed.

When managed context diagnostics are enabled, compare `projectEvidenceMs` and `projectEvidenceChars` with first-step provider input tokens and the number of subsequent discovery calls. Character counts describe the reference payload and do not measure billed savings.

Implemented in the Electron local-agent source. No desktop release or production token-saving percentage is implied by this report.

## Behavior

1. `read_file` defaults to 160 lines, starting at the requested start line or line 1. Explicit end lines still work. Partial results explain how to request the next range. The agent prompt directs the model to search first and expand surrounding context before editing. Existing binary, containment, internal-path and byte limits still apply. Dotenv redaction happens before line selection.
2. Large text results from `read_file`, `read_logs`, `run_build`, `run_tests` and `run_type_checks` are projected into bounded summaries for the next model request. The summary labels omissions and supplies `read_tool_output` for exact pagination or literal search. Other structured outputs are unchanged. Errors remain classified as errors. The original SDK transcript, tool activity and completed-step checkpoints retain the native tool result.
3. Repeated `read_file` excerpts with identical arguments and exact returned text are omitted from older results only when the corresponding later result is present in that same request. The latest result remains available, possibly with its own summary. Every file read still executes; changed excerpts are not reused. Equal test/build/log output is never treated as a cached verification result.

Both root and existing child-agent runners apply the projection. Retrieval is read-only and remains available through tool phases and child allowlists. Stores are isolated per toolset/actor run, not shared across projects or actors. No credentials or result text are included in the reduction counters.

## Limits and recovery

- Each exact snapshot is limited to 512 KiB; each store holds at most 64 snapshots and 8 MiB of raw text. Retrieval returns 256–8,000 characters per page.
- Snapshots referenced by one outgoing projected request cannot evict one another while that request is being prepared. If retaining an exact snapshot is impossible, the output stays unabridged.
- Snapshots are in memory and may expire after eviction, restart or a new actor run. Retrieval reports this explicitly. Read current source or inspect existing artifacts; never repeat a mutation merely to recover its logs.
- File metadata is checked after reading, including same-size edits. A change during reading produces a conflict rather than presenting the result as a stable snapshot. This is not a filesystem transaction.
- Native tool bounds still apply: “exact saved output” means the output originally returned by the tool, not unlimited process logs.
- The scripted sandbox file-reading API is unchanged. This feature does not cache checks, skip test execution, change model reasoning policy or shorten final answers.

## Validation

Targeted tests cover default and explicit file ranges, external edits, dotenv redaction, byte limits, exact Unicode-safe output recovery, literal search, scope isolation, memory-pressure fallback, duplicate excerpts, fresh checks, and unchanged durable SDK history. The cancellation checkpoint integration test also passes.

Final focused run: 12 suites passed, 243 tests passed and 4 platform/conditional tests skipped. TypeScript checks for the app and workers pass; targeted lint reports zero errors or warnings. Five failures in the existing `local_agent_handler.test.ts` suite also reproduce with the new projection hook removed: Persian Implementer notice expectations, two obsolete Pro-validation setups, and two history/compaction expectations. They are outside this feature.

`Model-only tool context projection` debug records report original/model character counts and summary/duplicate counts. These are payload diagnostics, not provider token measurements. Measure billed input, cache hits, retrieval calls, latency and task correctness on representative live tasks before claiming a percentage saving.
