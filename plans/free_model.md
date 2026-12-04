# چاره Pro Free Model

## Goal

Add a new chareh-hosted "free" model for چاره Pro users with a hard limit of 10 successful user messages per day. The desktop app shows the user how many free-model messages remain.

This is distinct from the existing Basic Agent quota:

- Basic Agent today is for non-Pro users and is counted locally in the چاره app.
- The new free model is for Pro users, selected like a model, and counted by the engine so users cannot bypass it by changing local state.

## Product Behavior

1. Pro users see a new model option in the model picker, tentatively named `چاره Free`.
   - چاره Pro trial users must not see this model in the picker.
2. Selecting `چاره Free` keeps the normal chat mode selector available, but in local-agent-backed modes it uses a restricted tool set similar to Basic Agent.
   - Ask and Plan mode are allowed with `چاره Free`.
3. The UI shows `N/10 remaining today` near the model option and/or the Pro credit chip.
4. When quota reaches 0:
   - `چاره Free` is disabled or clearly marked unavailable in the picker.
   - Existing chats using `چاره Free` should prompt the user to switch to another model.
   - The engine still remains the source of truth and returns a quota error if a request slips through.
5. The daily reset is based on server time using a UTC calendar day. Quota resets at `00:00 UTC`.
6. The UI should display the reset time converted to the user's local timezone, e.g. `Resets at 5:00 PM local time`.

## چاره App Scope

### Model Catalog

Add a new catalog model under the `auto` provider or another chareh-owned provider row:

- `apiName`: `free-pro`
- `displayName`: `چاره Free`
- `description`: `5 messages/day included with چاره Pro`
- `dollarSigns`: `0`
- `tag`: `Free`

Update both:

- Remote catalog expectation/fallback in `src/ipc/shared/remote_language_model_catalog.ts`
- Picker filtering in `src/components/ModelPicker.tsx`

The current picker hides `auto/free` for Pro users. Keep that behavior for the old free model, but allow the new Pro free model.

Do not show `free-pro` to چاره Pro trial users. The app can use the existing `useTrialModelRestriction()` / `useUserBudgetInfo()` signal (`userBudget.isTrial`) to filter the model before rendering.

### Engine Model Routing

Update `src/ipc/utils/get_model_client.ts` / `src/ipc/utils/llm_engine_provider.ts` so the selected free Pro model routes to the dedicated engine endpoint `POST /v1/free/chat/completions`.

Important details:

- Continue requiring `enablecharehPro` and the چاره Pro API key.
- Keep the model on the چاره engine, not BYO OpenRouter fallback.
- Do not send free-pro turns through generic `/v1/chat/completions`, `/v1/responses`, or `/v1/messages` in v1.
- Return a recognizable `builtinProviderId` or add an explicit flag so downstream local-agent code can detect "this turn uses the free model."

### Free Model Quota IPC

Add a new IPC contract rather than overloading `free_agent_quota`:

- `src/ipc/types/free_model_quota.ts`
- `src/ipc/handlers/free_model_quota_handlers.ts`
- hook: `src/hooks/useFreeModelQuota.ts`
- query key: `queryKeys.freeModelQuota.status`

The handler calls the engine status endpoint with the چاره Pro API key and returns:

- `messagesUsed`
- `messagesLimit`
- `messagesRemaining`
- `isQuotaExceeded`
- `resetTime`

Keep the existing `free_agent_quota` name for Basic Agent only.

### UI

Model picker:

- Show `چاره Free` to Pro users.
- Do not show `چاره Free` to چاره Pro trial users.
- Show `2/5 remaining today` in the row.
- Show a visible `Data sharing` chip directly in the row, not only in the description or tooltip.
- The `Data sharing` chip should have a tooltip: `Data may be shared with the AI provider and used for training models.`
- Disable selection when remaining is 0, unless it is currently selected; if currently selected, show a warning row and guide the user to choose another model.

Title bar / Pro credit display:

- Consider adding the free-model quota to the existing Pro tooltip rather than making another persistent chip. Example: `چاره Free: 2 of 5 messages remaining today`.

Chat errors:

- Extend `ChatErrorBox` to recognize `chareh_free_model_quota_exceeded`.
- Message should say the daily free-model limit is reached and suggest switching models, not upgrading to Pro, because the user is already Pro.

React Query:

- Invalidate `freeModelQuota.status` after a successful `چاره Free` stream.
- Refetch on app focus and every 5-30 minutes so reset state updates.

### Tool Restrictions

The new free model should not use tools that call other engine endpoints, such as:

- `web_search`
- `web_fetch`
- `web_crawl`
- `generate_image`
- any future tool implemented through `engineFetch(...)`

It may use local/read-code and MCP consent flows:

- `explore_code`
- `grep`
- `read_file`
- `list_files`
- `search_mcp_tools`
- `get_mcp_tool_schema`
- MCP auto-approve classifier. It may still use the engine separately, but it does not count as an additional free-model user message.

Implementation approach:

1. Add a new `freeModelMode?: boolean` option to `BuildAgentToolSetOptions`.
2. Add a set like `ENGINE_ENDPOINT_TOOLS = new Set(["web_search", "web_fetch", "web_crawl", "generate_image"])`.
3. In `shouldIncludeTool`, skip those tools when `freeModelMode` is true.
4. Pass `freeModelMode` from `handleLocalAgentStream` based on selected model identity, not chat mode.

Do not reuse `basicAgentMode` for this. Basic Agent means non-Pro plus quota; free-model mode means Pro plus selected model.

### Prompts

Update local-agent prompt generation to avoid advertising unavailable tools when the selected model is `چاره Free`.

If no prompt text changes are needed because tool descriptions are derived only from the registered tool set, still add/adjust tests proving engine-backed tools are absent from the request snapshot.

### Streaming and Quota Invalidation

On successful completion of a `چاره Free` request:

- Invalidate `queryKeys.freeModelQuota.status`.
- Also invalidate when the engine returns a quota error, so the UI catches up.

Do not decrement quota optimistically in the app. The engine is the source of truth.

## Rollout Plan

2. App: add quota IPC/hook/query key, model catalog entry, model picker UI, and engine routing.
3. App: add `freeModelMode` tool filtering and request/prompt snapshot coverage.
4. App: add quota error handling and query invalidation after streams.
5. E2E: cover Pro user selecting `چاره Free`, seeing remaining count, sending a successful agent message with allowed local tools, and seeing quota-exceeded behavior at 0 remaining.
6. Release behind a remote catalog flag or engine feature flag first, then expose broadly once quota accounting is verified in production logs.

## Files Likely Touched

چاره app:

- `src/components/ModelPicker.tsx`
- `src/ipc/utils/get_model_client.ts`
- `src/ipc/utils/llm_engine_provider.ts`
- `src/ipc/shared/remote_language_model_catalog.ts`
- `src/desktop-features/main/ipc/handlers/local_agent/local_agent_handler.ts`
- `src/desktop-features/main/ipc/handlers/local_agent/tool_definitions.ts`
- `src/components/chat/ChatErrorBox.tsx`
- `src/app/TitleBar.tsx`
- `src/lib/queryKeys.ts`
- new `src/ipc/types/free_model_quota.ts`
- new `src/ipc/handlers/free_model_quota_handlers.ts`
- new `src/hooks/useFreeModelQuota.ts`
