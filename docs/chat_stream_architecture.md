# Chat stream execution

`src/ipc/handlers/chat_stream_handlers.ts` registers the acknowledgement and
cancellation IPC handlers and installs the request executor. Its existing
exports remain compatibility entry points for callers; their implementations
live under `src/ipc/services/chat_stream/`.

The main-owned `chat_stream` actor remains the lifecycle and prompt-queue
authority. These services execute an admitted request; they do not create a
second scheduler or renderer-owned queue.

| Modules                                                                      | Responsibility                                                                                                                                     |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `actor_bridge.ts`                                                            | Observe terminal outcomes independently of renderer liveness, install the executor, and retain pending actor cancellations.                        |
| `tracking.ts`, `admission.ts`, `cancellation.ts`                             | Share process-wide invocation tracking, nested admission barriers, and abort/drain operations. All callers use the same registries.                |
| `request.ts`, `request_state.ts`                                             | Validate the request, admit it, coordinate phases, and perform terminal cleanup. Mutable request data belongs to one invocation.                   |
| `selection.ts`, `user_prompt.ts`                                             | Resolve the initial model/mode and quota, then persist attachments and expand prompt, media, plan, and component references.                       |
| `acceptance.ts`, `placeholder.ts`                                            | Revalidate the latest model/mode under the chat queue lock, accept the user message, and create the assistant placeholder and renderer projection. |
| `dispatch.ts`, `codebase_context.ts`, `system_prompt.ts`, `model_history.ts` | Prepare context and route the request to a provider/mode implementation.                                                                           |
| `native_dispatch.ts`, `subscription_dispatch.ts`                             | Execute native tool-backed modes and subscription providers while retaining their distinct capability and completion contracts.                    |
| `legacy_request.ts`, `legacy_generation.ts`, `chunk_processor.ts`            | Retain the legacy SDK/XML protocol, continuation and edit-repair paths, and refusal handling.                                                      |
| `response_output.ts`, `content.ts`, `completion.ts`                          | Maintain patch baselines and cancellation content, prepare mixed-content messages, and finalize legacy responses.                                  |
| `bindings.ts`, `request_db.ts`, `implementer_context.ts`                     | Provide phase-specific typed dependencies, the shared chat query shape, and Implementer capability projection.                                     |

## Invariants when changing phases

- The final admission-barrier checks and removal from `admissionPendingStreams`
  must run in one synchronous frame. Never insert an `await` between them.
- Reserve quota before redo or attachment writes. Durable message acceptance
  and the first-mode latch remain atomic; recheck the latest model/mode under
  the queue lock rather than trusting the initial selection snapshot.
- A handled provider/mode may return `undefined`. `StreamDispatchResult.handled`
  distinguishes that terminal path from a fallthrough to legacy processing.
- Cancellation announces the renderer outcome early, but its drain promise
  resolves only after the request's writes and cleanup finish. The request
  finalizer must not send a second transport-end event after cancellation.
- Keep patch and partial-response state per invocation. Actor completion must
  still be observed when the renderer closes or crashes.

`src/ipc/handlers/__tests__/chat_stream_protocol_drift.test.ts` pins admission
atomicity, the sole cancelled-response sender, and the final transport-end
guard. Its mutation checks must continue to reject violations after file moves.
