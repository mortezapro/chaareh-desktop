import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserSettingsSchema } from "@/lib/schemas";
import { dispatchChatStream } from "./dispatch";
import { runSubscriptionStream } from "./subscription_dispatch";
import { runNativeStream } from "./native_dispatch";
import { runLegacyStream } from "./legacy_generation";
import { createChatStreamRequestState } from "./request_state";

const outcomes = vi.hoisted(() => ({
  subscription: false,
  native: true,
  legacy: false,
}));
vi.mock("./subscription_dispatch", () => ({
  runSubscriptionStream: vi.fn(async () => outcomes.subscription),
}));
vi.mock("./native_dispatch", () => ({
  runNativeStream: vi.fn(async () => outcomes.native),
}));
vi.mock("./legacy_generation", () => ({
  runLegacyStream: vi.fn(async () => outcomes.legacy),
}));
vi.mock("./codebase_context", () => ({
  prepareStreamCodebase: vi.fn(async () => ({
    isCodexSubscription: false,
    isClaudeSubscription: false,
    isBuildMode: false,
    isLocalAgentMode: true,
    isAskMode: false,
    isPlanMode: false,
    modelClient: {},
    isEngineEnabled: false,
    appPath: "app",
    codebaseInfo: "",
    files: [],
    mentionedAppsCodebases: [],
    referencedAppsForAgent: [],
    isDeepContextEnabled: false,
    otherAppsCodebaseInfo: "",
    limitedMessageHistory: [],
  })),
}));
vi.mock("./system_prompt", () => ({
  prepareStreamSystemPrompt: vi.fn(async () => ({
    aiRules: "",
    themePrompt: "",
    codeExplorerAvailable: false,
    historyExplorerAvailable: false,
    preCommitHookAvailable: false,
    implementerFallbackSystemPrompt: "",
    refreshImplementerContext: undefined,
    systemPrompt: "system",
    isSecurityReviewIntent: false,
    isSummarizeIntent: false,
  })),
}));
vi.mock("./model_history", () => ({
  prepareStreamModelHistory: vi.fn(async () => []),
}));
vi.mock("./legacy_request", () => ({
  createLegacyStreamRequester: vi.fn(() => vi.fn()),
}));
vi.mock("./response_output", () => ({
  createStreamResponseUpdater: vi.fn(() => vi.fn()),
}));

function fixture(): Parameters<typeof dispatchChatStream>[0] {
  type Input = Parameters<typeof dispatchChatStream>[0];
  const selectedModel = {
    provider: "openai",
    name: "gpt-4.1",
    effortLevel: "medium" as const,
  };
  const settings = UserSettingsSchema.parse({
    selectedModel,
    providerSettings: {},
    selectedTemplateId: "react",
    enableAutoUpdate: false,
  });
  return {
    selection: { selectedModel },
    settings,
    mode: { settings, mode: "local-agent" },
    updatedChat: { app: { id: 10 } } as Input["updatedChat"],
    selectedSourceComponents: [],
    willUseLocalAgentStream: true,
    req: { chatId: 7, prompt: "test" },
    attachmentDeliveryConfig: {
      useOnDiskAttachmentBlock: true,
      includeImageParts: false,
      addSystemCopyInstructions: false,
      addSystemVisionInstructions: false,
      inlineTextAttachments: false,
      includeSandboxScriptHint: false,
      includeCopyFileHint: false,
    },
    localAgentAiUserPrompt: "test",
    defaultAiUserPrompt: "test",
    implementPlanDisplayPrompt: undefined,
    displayUserPrompt: undefined,
    freeModelMode: false,
    state: createChatStreamRequestState(),
    userMessageId: 1,
    placeholderAssistantMessage: {
      id: 2,
    } as Input["placeholderAssistantMessage"],
    event: { sender: {} } as Input["event"],
    abortController: new AbortController(),
    storedAttachments: [],
  };
}

describe("chat stream dispatch completion contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(outcomes, {
      subscription: false,
      native: true,
      legacy: false,
    });
  });

  it("treats a native undefined return as handled and never starts legacy generation", async () => {
    expect(await dispatchChatStream(fixture())).toEqual({
      handled: true,
      value: undefined,
    });
    expect(runNativeStream).toHaveBeenCalledOnce();
    expect(runLegacyStream).not.toHaveBeenCalled();
  });

  it("returns the subscription outcome without also starting a native turn", async () => {
    outcomes.subscription = true;
    expect(await dispatchChatStream(fixture())).toEqual({
      handled: true,
      value: 7,
    });
    expect(runSubscriptionStream).toHaveBeenCalledOnce();
    expect(runNativeStream).not.toHaveBeenCalled();
    expect(runLegacyStream).not.toHaveBeenCalled();
  });

  it("leaves ordinary legacy completion to the request coordinator", async () => {
    outcomes.native = false;
    expect(await dispatchChatStream(fixture())).toEqual({ handled: false });
    expect(runLegacyStream).toHaveBeenCalledOnce();
  });

  it("preserves an early legacy cancellation return", async () => {
    outcomes.native = false;
    outcomes.legacy = true;
    expect(await dispatchChatStream(fixture())).toEqual({
      handled: true,
      value: 7,
    });
  });
});
