import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserSettingsSchema } from "@/lib/schemas";
import { handleLocalAgentStream } from "@/desktop-features/main/ipc/handlers/local_agent/local_agent_handler";
import { createChatStreamRequestState } from "./request_state";
import { runNativeStream } from "./native_dispatch";

vi.mock(
  "@/desktop-features/main/ipc/handlers/local_agent/local_agent_handler",
  () => ({
    handleLocalAgentStream: vi.fn(),
  }),
);
vi.mock("@/project_database/service", () => ({
  projectDatabasePrompt: vi.fn(async () => "Database context"),
}));
vi.mock("@/prompts/system_prompt", () => ({
  constructSystemPrompt: vi.fn(() => "System prompt"),
}));

type Input = Parameters<typeof runNativeStream>[0];
function fixture(mode: "ask" | "plan" | "build" | "local-agent"): Input {
  const selectedModel = {
    provider: "openai",
    name: "gpt-4.1",
    effortLevel: "medium" as const,
  };
  return {
    isAskMode: mode === "ask",
    isPlanMode: mode === "plan",
    isBuildMode: mode === "build",
    isLocalAgentMode: mode === "local-agent",
    aiRules: "Project rules",
    themePrompt: "Theme",
    freeModelMode: false,
    codeExplorerAvailable: true,
    historyExplorerAvailable: true,
    updatedChat: { app: { id: 10 } } as Input["updatedChat"],
    placeholderAssistantMessage: {
      id: 20,
    } as Input["placeholderAssistantMessage"],
    event: { sender: {} } as Input["event"],
    req: { chatId: 7, prompt: "test" },
    abortController: new AbortController(),
    state: createChatStreamRequestState(),
    isSummarizeIntent: false,
    chatMessages: [{ role: "user", content: "summary input" }],
    settings: UserSettingsSchema.parse({
      selectedModel,
      providerSettings: {},
      selectedTemplateId: "react",
      enableAutoUpdate: false,
    }),
    selection: { selectedModel },
    referencedAppsForAgent: [],
    storedAttachments: [],
    isSecurityReviewIntent: false,
    systemPrompt: "Original system prompt",
    preCommitHookAvailable: true,
    refreshImplementerContext: undefined,
    implementerFallbackSystemPrompt: "Child prompt",
  };
}

describe("native chat stream dispatch", () => {
  beforeEach(() =>
    vi.mocked(handleLocalAgentStream).mockReset().mockResolvedValue(true),
  );

  it.each([
    ["ask", { readOnly: true }],
    ["plan", { planModeOnly: true, currentTurnHasOnDiskAttachment: false }],
    ["build", { toolProfile: "build", readOnly: false }],
    ["local-agent", { preCommitHookAvailable: true }],
  ] as const)(
    "retains the %s capability boundary and authoritative model",
    async (mode, options) => {
      const input = fixture(mode);
      expect(await runNativeStream(input)).toBe(true);
      expect(handleLocalAgentStream).toHaveBeenCalledWith(
        input.event,
        input.req,
        input.abortController,
        expect.objectContaining({
          ...options,
          modelSelectionOverride: input.selection.selectedModel,
          settingsOverride: input.settings,
        }),
      );
      expect(input.state.finishedNaturally).toBe(true);
    },
  );

  it.each([true, false])(
    "consumes an Agent quota mark only on success (%s)",
    async (success) => {
      const input = fixture("local-agent");
      input.state.reservedFreeAgentQuotaMessageId = 20;
      vi.mocked(handleLocalAgentStream).mockResolvedValue(success);
      // A failed native turn remains handled; it must not fall through to legacy generation.
      expect(await runNativeStream(input)).toBe(true);
      expect(input.state.finishedNaturally).toBe(success);
      expect(input.state.reservedFreeAgentQuotaMessageId).toBe(
        success ? null : 20,
      );
    },
  );

  it.each(["security", "summary"])(
    "keeps Build %s turns read-only",
    async (intent) => {
      const input = fixture("build");
      input.isSecurityReviewIntent = intent === "security";
      input.isSummarizeIntent = intent === "summary";
      await runNativeStream(input);
      expect(vi.mocked(handleLocalAgentStream).mock.calls[0][3]).toMatchObject({
        toolProfile: "build",
        readOnly: true,
        messageOverride: intent === "summary" ? input.chatMessages : undefined,
      });
    },
  );

  it("leaves a non-native branch to the caller without starting another turn", async () => {
    const input = fixture("local-agent");
    input.isLocalAgentMode = false;
    expect(await runNativeStream(input)).toBe(false);
    expect(handleLocalAgentStream).not.toHaveBeenCalled();
    expect(input.state.finishedNaturally).toBe(false);
  });
});
