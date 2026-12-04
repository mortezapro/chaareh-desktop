# Agent Architecture

Previously, چاره used a pseudo tool-calling strategy using custom XML instead of model's formal tool calling capabilities. Now that models have gotten much better with tool calling, particularly with parallel tool calling, it's beneficial to use a more standard tool calling approach which will also make it much easier to add new tools.

- `src/desktop-features/main/ipc/handlers/local_agent/local_agent_handler.ts` orchestrates a turn: load the chat and model, prepare tools and context, generate, complete, and clean up. It retains the outer cancellation/error boundary.
- `src/desktop-features/main/ipc/handlers/local_agent/tool_definitions.ts` contains the list of all the tools available to the چاره local agent.

Turn execution is split into explicit phases in the same directory:

| Modules                                                                              | Responsibility                                                                                                     |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `agent_turn_options.ts`, `agent_turn_state.ts`, `agent_turn_bindings.ts`             | Input contract, turn/pass/attempt state, and narrow typed dependencies for each phase.                             |
| `agent_turn_setup.ts`, `agent_context_setup.ts`                                      | Build the tool context, register capabilities, and prepare model history and managed tools.                        |
| `agent_generation.ts`, `agent_generation_pass.ts`                                    | Follow-up passes and bounded stream retries, respectively.                                                         |
| `agent_step_preparation.ts`, `agent_step_completion.ts`, `agent_usage_completion.ts` | Prepare SDK requests, checkpoint completed steps, schedule compaction, and record usage.                           |
| `agent_stream_consumption.ts`, `agent_tool_streaming.ts`                             | Consume stream events, validate tool-card completion, and manage tool-input previews.                              |
| `agent_turn_output.ts`, `agent_turn_compaction.ts`                                   | Own response/preview delivery and refresh the live chat after successful compaction.                               |
| `agent_turn_completion.ts`, `agent_turn_cleanup.ts`                                  | Join children, persist and commit successful output, report terminal outcomes, and release finalization resources. |
| `agent_turn_persistence.ts`, `agent_turn_inputs.ts`                                  | Shared database/todo persistence and pending-input cleanup adapters.                                               |

Mutable state is scoped to its owner: a turn survives follow-ups, a pass
survives retries, and an attempt starts with fresh SDK callback/iteration
state. Chat dependencies use live getters where compaction can replace the
database row during an await. Do not capture that row into a stale local copy.

The existing supporting modules retain their narrower policies:

- `agent_stream_history.ts`: reconstructs model history, preserves Git provenance, and projects referenced-app reminders.
- `agent_stream_policy.ts`: decides follow-up passes and builds planning/sub-agent notices.
- `agent_stream_errors.ts`: classifies transient failures, bounds retries, and formats error statuses.
- `agent_stream_output.ts`: sends renderer-safe messages and keeps full replacements and incremental patch baselines synchronized.
- `agent_tool_registration.ts`: resolves each turn's tool capabilities and sandbox/MCP registration before managed tools are wrapped.
- `agent_mcp_tools.ts`: adapts direct MCP tools, including consent, mutation tracking, and bounded result presentation.

Changes to these modules should retain the handler's execution order. In
particular, read-only/plan restrictions must govern both registered tools and
sandbox capabilities, and every full response refresh must update the patch
baseline before incremental streaming resumes.

## Sub-agent orchestration

`subagents/subagent_manager.ts` is the public import facade. Its implementation
is split by ownership; internal modules import the owner directly instead of
importing the facade. The dependency graph has no cycles.

- `subagent_spawn.ts` and `subagent_followup.ts` admit new work and messages.
- `subagent_queue.ts` owns scheduling, per-chat concurrency and follow-up cleanup.
- `subagent_execution.ts` runs Explorer, Implementer and Reviewer work.
- `subagent_review.ts`, `subagent_review_target.ts` and `subagent_auto_review.ts`
  own review admission, coordinated Git snapshots and remediation barriers.
- `subagent_join.ts` joins owned work and seals the root turn only when its
  mutation tracker allows finalization.
- `subagent_disposal.ts` closes admission and drains work before chat deletion.
- `subagent_store.ts` owns persistence, message sequencing and lifecycle writes.
- `subagent_runtime.ts` holds the single process-owned registry of live runs,
  cancellation controllers, callbacks and timers. `subagent_events.ts` owns
  renderer notification targets.
- `subagent_models.ts`, `subagent_policy.ts`, `subagent_permissions.ts` and
  `subagent_abort.ts` contain model selection, bounded prompts/history,
  capability checks and cancellation barriers.

`controller.ts` / `transition.ts` remain the lifecycle authority;
`mutation_activity_tracker.ts` remains the turn/mutation authority; and
`subagent_disposal_registry.ts` remains the admission/deletion fence. Keep
reservations synchronous before async work, retain cancellation's mutation drain,
and never introduce another scheduler or status registry when extending a module.

The queue tests cover per-chat concurrency, explicit-review priority, automatic
review replacement and admission closure. The concurrent-writer chat-flow test
exercises turn-scoped cancellation and finalization with real persistence and
fake model responses.

## Add a tool

If you want to add a new tool, you will want to create a new tool in the `src/desktop-features/main/ipc/handlers/local_agent/tools` directory. You can look at the existing tools as examples.

Then, import the tool and include it in `src/desktop-features/main/ipc/handlers/local_agent/tool_definitions.ts`

Finally, you will need to define how to render the custom XML tag (e.g. `<chareh-$foo-tool-name>`) inside `src/components/chat/charehMarkdownParser.tsx` which will typically involve creating a new React component to render the custom XML tag.

## Testing

You can add an E2E test by looking at the existing local agent E2E tests which are named like `e2e-tests/local_agent*.spec.ts`

You can define a tool call testing fixture at `e2e-tests/fixtures/engine` which allows you to simulate a tool call.
