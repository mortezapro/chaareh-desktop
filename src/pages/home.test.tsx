import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "./home";

const mocks = vi.hoisted(() => ({
  attachments: [] as any[],
  claudeAuthenticated: false,
  codexAuthenticated: false,
  effectiveDefaultChatMode: "build",
  hasManuallySelectedChatMode: false,
  inputValue: "Build a notes app",
  isAnyProviderSetup: false,
  isLoadingLanguageModelProviders: false,
  isSettingsLoading: false,
  subscriptionStatusError: false,
  subscriptionQueries: [] as any[],
  isExistingAppSubmission: false,
  navigate: vi.fn(),
  phase: "idle",
  posthogCapture: vi.fn(),
  selectedApp: null as any,
  send: vi.fn(() => true),
  settings: { selectedChatMode: "build" } as any,
  setInputValue: vi.fn(),
  updateSettings: vi.fn(),
}));

vi.mock("jotai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jotai")>()),
  useAtom: () => [mocks.inputValue, mocks.setInputValue],
  useAtomValue: (atom: { debugLabel?: string }) => {
    if (atom.debugLabel === "homeChatInputValueAtom") return mocks.inputValue;
    if (atom.debugLabel === "homeSelectedAppAtom") return mocks.selectedApp;
    if (atom.debugLabel === "attachmentsAtom") return mocks.attachments;
    if (atom.debugLabel === "hasManuallySelectedChatModeAtom") {
      return mocks.hasManuallySelectedChatMode;
    }
    return undefined;
  },
}));

vi.mock("@/first_prompt/FirstPromptProvider", () => ({
  useFirstPromptSaga: () => ({
    phase: mocks.phase,
    hasArmedPayload: false,
    isExistingAppSubmission: mocks.isExistingAppSubmission,
  }),
  useFirstPromptSend: () => mocks.send,
}));

vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({ capture: mocks.posthogCapture }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: (options: { queryKey: string[] }) => {
    mocks.subscriptionQueries.push(options);
    return {
      data:
        options.queryKey[0] === "home-codex-subscription"
          ? {
              available: true,
              authenticated: mocks.codexAuthenticated,
            }
          : {
              available: true,
              authenticated: mocks.claudeAuthenticated,
            },
      isLoading: false,
      isError: mocks.subscriptionStatusError,
    };
  },
}));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useSearch: () => ({}),
}));
vi.mock("@/hooks/useLanguageModelProviders", () => ({
  useLanguageModelProviders: () => ({
    isLoading: mocks.isLoadingLanguageModelProviders,
    isAnyProviderSetup: () => mocks.isAnyProviderSetup,
  }),
}));
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    envVars: {},
    loading: mocks.isSettingsLoading,
    settings: {
      selectedModel: { provider: "openai", name: "gpt-4.1" },
      ...mocks.settings,
    },
    updateSettings: mocks.updateSettings,
  }),
}));
vi.mock("@/hooks/useFreeAgentQuota", () => ({
  useFreeAgentQuota: () => ({ quotaStatus: undefined }),
}));
vi.mock("@/lib/schemas", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/schemas")>()),
  getEffectiveDefaultChatMode: () => mocks.effectiveDefaultChatMode,
  hascharehProKey: () => false,
}));
vi.mock("@/lib/homeChatMode", () => ({
  getHomeDefaultChatMode: () => mocks.effectiveDefaultChatMode,
}));
vi.mock("@/components/chat/HomeChatInput", () => ({
  HomeChatInput: ({
    onSubmit,
    disabled,
  }: {
    onSubmit: (options?: any) => boolean;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() =>
        onSubmit({
          attachments: mocks.attachments,
          selectedApp: mocks.selectedApp ?? undefined,
        })
      }
    >
      Submit home prompt
    </button>
  ),
}));
vi.mock("@/components/TelemetryBanner", () => ({ PrivacyBanner: () => null }));
vi.mock("@/components/ImportAppButton", () => ({
  ImportAppButton: () => null,
}));
describe("HomePage first-prompt projection", () => {
  beforeEach(() => {
    mocks.attachments = [];
    mocks.claudeAuthenticated = false;
    mocks.codexAuthenticated = false;
    mocks.effectiveDefaultChatMode = "build";
    mocks.hasManuallySelectedChatMode = false;
    mocks.inputValue = "Build a notes app";
    mocks.isAnyProviderSetup = false;
    mocks.isLoadingLanguageModelProviders = false;
    mocks.isSettingsLoading = false;
    mocks.subscriptionStatusError = false;
    mocks.subscriptionQueries = [];
    mocks.isExistingAppSubmission = false;
    mocks.phase = "idle";
    mocks.posthogCapture.mockReset();
    mocks.selectedApp = null;
    mocks.send.mockReset();
    mocks.send.mockReturnValue(true);
    mocks.settings = { selectedChatMode: "build" };
    mocks.updateSettings.mockReset();
  });

  it("submits a captured payload to the machine", () => {
    const attachment = { file: new File(["x"], "x.txt"), type: "chat-context" };
    mocks.attachments = [attachment];
    mocks.selectedApp = { id: 9, name: "Existing" };
    mocks.settings = { selectedChatMode: "plan" };
    mocks.hasManuallySelectedChatMode = true;
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: "Submit home prompt" }));

    expect(mocks.send).toHaveBeenCalledWith({
      type: "SUBMIT",
      payload: {
        prompt: "Build a notes app",
        attachments: [attachment],
        selectedApp: { id: 9, name: "Existing" },
        chatMode: "plan",
        isChatModeExplicit: true,
      },
    });
  });

  it("arms the setup detour with the same captured payload", () => {
    render(<HomePage />);
    fireEvent.click(screen.getByRole("button", { name: "connectAiSetup" }));

    expect(mocks.send).toHaveBeenCalledWith({
      type: "ARM_FOR_SETUP",
      payload: {
        prompt: "Build a notes app",
        attachments: [],
        selectedApp: undefined,
        chatMode: "build",
        isChatModeExplicit: false,
      },
    });
  });

  it("does not offer setup when the Codex subscription is authenticated", () => {
    mocks.codexAuthenticated = true;
    render(<HomePage />);

    expect(screen.queryByRole("button", { name: "connectAiSetup" })).toBeNull();
  });

  it("does not offer setup when the Claude subscription is authenticated", () => {
    mocks.claudeAuthenticated = true;
    render(<HomePage />);

    expect(screen.queryByRole("button", { name: "connectAiSetup" })).toBeNull();
  });

  it("refreshes an available unsigned subscription while Home is open", () => {
    render(<HomePage />);

    for (const query of mocks.subscriptionQueries) {
      expect(
        query.refetchInterval({
          state: { data: { available: true, authenticated: false } },
        }),
      ).toBe(5_000);
      expect(
        query.refetchInterval({
          state: { data: { available: true, authenticated: true } },
        }),
      ).toBe(false);
      expect(
        query.refetchInterval({
          state: { data: { available: false, authenticated: false } },
        }),
      ).toBe(false);
    }
  });

  it("shows the loading projection for every active orchestration phase", () => {
    for (const phase of [
      "creating",
      "postCreate",
      "dispatching",
      "navigating",
    ]) {
      mocks.phase = phase;
      const view = render(<HomePage />);
      expect(screen.getByText("buildingApp")).toBeTruthy();
      expect(screen.getByRole("status")).toBeTruthy();
      expect(
        screen.getByText(
          `loadingExperience.steps.${
            phase === "creating"
              ? "creatingWorkspace"
              : phase === "postCreate"
                ? "preparingProject"
                : phase === "dispatching"
                  ? "sendingRequest"
                  : "openingWorkspace"
          }`,
        ),
      ).toBeTruthy();
      view.unmount();
    }
  });

  it("keeps the composer visible but locked while checking providers", () => {
    mocks.phase = "checkingProviders";
    render(<HomePage />);

    expect(
      screen
        .getByRole("button", { name: "Submit home prompt" })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.queryByText("buildingApp")).toBeNull();
  });

  it("preserves existing-app loading copy", () => {
    mocks.phase = "dispatching";
    mocks.isExistingAppSubmission = true;
    render(<HomePage />);

    expect(screen.getByText("startingChat")).toBeTruthy();
    expect(screen.getByText("creatingNewChat")).toBeTruthy();
    expect(
      screen.getByText("loadingExperience.steps.preparingChat"),
    ).toBeTruthy();
    expect(screen.queryByText("buildingApp")).toBeNull();
  });

  it("submits the optimistic effective mode without persisting it", () => {
    mocks.effectiveDefaultChatMode = "local-agent";
    render(<HomePage />);

    fireEvent.click(screen.getByRole("button", { name: "Submit home prompt" }));

    expect(mocks.send).toHaveBeenCalledWith({
      type: "SUBMIT",
      payload: expect.objectContaining({
        chatMode: "local-agent",
        isChatModeExplicit: false,
      }),
    });
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });
});
