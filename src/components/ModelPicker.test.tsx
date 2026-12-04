import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelPicker } from "./ModelPicker";

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  setChatMode: vi.fn(),
  setChatModelSelection: vi.fn(),
  setChatSelection: vi.fn(),
  updateSettings: vi.fn(),
  updateChat: vi.fn(),
  navigate: vi.fn(),
  posthogCapture: vi.fn(),
  openExternalUrl: vi.fn(),
  loadOllamaModels: vi.fn(),
  loadLMStudioModels: vi.fn(),
  dropdownOpenChange: null as null | ((open: boolean) => void),
  preventBaseUIHandler: vi.fn(),
  selectedMode: "build",
  renderSubContent: false,
  catalogLoading: false,
  managedModesEnabled: false,
  fastModeAvailable: true,
  configuredProviders: [] as string[],
  subscriptionAuthenticated: false,
  subscriptionError: false,
  codexEfforts: ["medium"] as string[],
  managedModeChange: null as null | ((value: string) => void),
  catalogUnavailable: false,
  catalogError: null as Error | null,
  settingsAvailable: true,
  settingsLoading: false,
  chatLoading: false,
  chat: null as null | {
    id: number;
    messages: Array<{ id: number }>;
    modelSelection?: {
      provider: string;
      name: string;
      effortLevel: string;
    };
  },
  pathname: "/",
  search: {} as { id?: number },
  envVars: {} as Record<string, string | undefined>,
  ollamaModels: [] as Array<{
    provider: "ollama";
    modelName: string;
    displayName: string;
  }>,
  ollamaError: null as Error | null,
  lmStudioModels: [] as Array<{
    provider: "lmstudio";
    modelName: string;
    displayName: string;
  }>,
  lmStudioError: null as Error | null,
  freeModelQuota: {
    quotaStatus: {
      messagesUsed: 3,
      messagesLimit: 5,
      messagesRemaining: 2,
      isQuotaExceeded: false,
      resetTime: new Date("2026-06-26T00:00:00Z").getTime(),
    } as {
      messagesUsed: number;
      messagesLimit: number;
      messagesRemaining: number;
      isQuotaExceeded: boolean;
      resetTime: number;
    } | null,
    isLoading: false,
    error: null as Error | null,
    isQuotaExceeded: false,
    messagesUsed: 3,
    messagesLimit: 5,
    messagesRemaining: 2,
    resetTime: new Date("2026-06-26T00:00:00Z").getTime(),
  },
  settings: {
    enablecharehPro: true,
    providerSettings: {
      auto: {
        apiKey: {
          value: "chareh-pro-key",
        },
      },
      openrouter: {
        apiKey: {
          value: "",
        },
      },
    },
    selectedModel: {
      name: "auto",
      provider: "auto",
    } as { name: string; provider: string; customModelId?: number },
    recentModels: [] as
      | Array<{
          name: string;
          provider: string;
          customModelId?: number;
        }>
      | undefined,
    selectedChatMode: "build",
    defaultChatMode: "build",
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey?: string[] }) => ({
    data:
      queryKey?.[0] === "managed-ai"
        ? {
            generationEnabled: true,
            models: [
              { id: "chareh/ai" },
              ...(mocks.fastModeAvailable ? [{ id: "chareh/ai-fast" }] : []),
            ],
          }
        : queryKey?.[1] === "status"
          ? { available: true, authenticated: mocks.subscriptionAuthenticated }
          : queryKey?.[1] === "models"
            ? [
                {
                  id: "subscription-model",
                  displayName: "Subscription model",
                  reasoningEfforts:
                    queryKey?.[0] === "codex-subscription"
                      ? mocks.codexEfforts
                      : ["medium"],
                  defaultReasoningEffort: "medium",
                },
              ]
            : undefined,
    isLoading: false,
    isError: mocks.subscriptionError,
  }),
  useQueryClient: () => ({
    invalidateQueries: mocks.invalidateQueries,
  }),
}));

vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    settings: mocks.settingsAvailable ? mocks.settings : null,
    updateSettings: mocks.updateSettings,
    envVars: mocks.envVars,
    loading: mocks.settingsLoading,
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => ({
    location: {
      pathname: mocks.pathname,
      search: mocks.search,
    },
  }),
  useNavigate: () => mocks.navigate,
}));

vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({
    capture: mocks.posthogCapture,
  }),
}));

vi.mock("@/routes/settings/providers/$provider", () => ({
  providerSettingsRoute: {
    id: "/settings/providers/$provider",
  },
}));

vi.mock("@/ipc/types", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ipc: {
    chat: {
      updateChat: mocks.updateChat,
    },
    system: {
      openExternalUrl: mocks.openExternalUrl,
    },
    codexSubscription: {
      getStatus: vi.fn(),
      listModels: vi.fn(),
    },
  },
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/hooks/useChatMode", () => ({
  useChatMode: () => ({
    chat: mocks.chat,
    isLoading: mocks.chatLoading,
    selectedMode: mocks.selectedMode,
    setChatMode: mocks.setChatMode,
    setChatModelSelection: mocks.setChatModelSelection,
    setChatSelection: mocks.setChatSelection,
  }),
}));

vi.mock("@/hooks/useFreeModelQuota", () => ({
  useFreeModelQuota: () => mocks.freeModelQuota,
}));

vi.mock("@/hooks/useLanguageModelsByProviders", () => ({
  useLanguageModelsByProviders: () => ({
    isLoading: mocks.catalogLoading,
    error: mocks.catalogError,
    data: mocks.catalogUnavailable
      ? undefined
      : {
          ...(mocks.managedModesEnabled
            ? {
                "chareh-managed": [
                  {
                    apiName: "chareh/ai-fast",
                    displayName: "Swift",
                    type: "cloud",
                    effortSettings: {
                      defaultEffortLevel: "max",
                      possibleEffortLevels: ["max"],
                    },
                  },
                  {
                    apiName: "chareh/ai",
                    displayName: "Advanced",
                    type: "cloud",
                    effortSettings: {
                      defaultEffortLevel: "max",
                      possibleEffortLevels: ["max"],
                    },
                  },
                ],
              }
            : {}),
          auto: [
            {
              apiName: "auto",
              displayName: "Auto",
              description: "Automatically selects a model",
              type: "cloud",
            },
            {
              apiName: "balanced",
              displayName: "Auto (balanced)",
              description: "Balanced model",
              type: "cloud",
            },
            {
              apiName: "free",
              displayName: "Free (OpenRouter)",
              description: "Free model",
              type: "cloud",
            },
            {
              apiName: "free-pro",
              displayName: "چاره Free",
              description: "Free Pro model",
              type: "cloud",
              tag: "Free",
            },
          ],
          openai: [
            {
              apiName: "gpt-5-mini",
              displayName: "GPT 5 Mini",
              description: "OpenAI smaller model",
              dollarSigns: 2,
              type: "cloud",
            },
            {
              apiName: "gpt-5",
              displayName: "GPT 5",
              description: "OpenAI model",
              dollarSigns: 3,
              effortSettings: {
                defaultEffortLevel: "minimal",
                possibleEffortLevels: ["minimal", "xhigh"],
              },
              type: "cloud",
            },
          ],
          google: [
            {
              apiName: "gemini-2.5-pro",
              displayName: "Gemini 2.5 Pro",
              description: "Google model",
              dollarSigns: 2,
              type: "cloud",
            },
            {
              apiName: "gemini-2.5-flash",
              displayName: "Gemini 2.5 Flash",
              description: "Google flash model",
              dollarSigns: 2,
              type: "cloud",
            },
          ],
          vertex: [
            {
              apiName: "gemini-2.5-pro",
              displayName: "Vertex Gemini 2.5 Pro",
              description: "Vertex model with price metadata",
              dollarSigns: 3,
              type: "cloud",
            },
          ],
          openrouter: [
            {
              apiName: "openrouter/free",
              displayName: "Free (OpenRouter)",
              description: "Free OpenRouter model",
              type: "cloud",
            },
            {
              apiName: "anthropic/claude-sonnet-4.5",
              displayName: "Claude Sonnet 4.5",
              description: "OpenRouter paid model",
              dollarSigns: 2,
              type: "cloud",
            },
          ],
          xai: [
            {
              apiName: "grok-code-fast-1",
              displayName: "Grok Code Fast",
              description: "xAI model",
              type: "cloud",
            },
          ],
          custom: [
            {
              id: 1,
              apiName: "shared-model",
              displayName: "Custom A",
              type: "custom",
            },
            {
              id: 2,
              apiName: "shared-model",
              displayName: "Custom B",
              type: "custom",
            },
            {
              id: 3,
              apiName: "team/free",
              displayName: "Custom Free",
              type: "custom",
            },
          ],
        },
  }),
}));

vi.mock("@/hooks/useLanguageModelProviders", () => ({
  useLanguageModelProviders: () => ({
    isLoading: false,
    isProviderSetup: (provider: string) => {
      if (mocks.configuredProviders.includes(provider)) return true;
      if (provider === "openrouter") {
        return Boolean(
          mocks.settings.providerSettings.openrouter.apiKey.value ||
          mocks.envVars.OPENROUTER_API_KEY,
        );
      }
      return false;
    },
    data: [
      {
        id: "auto",
        name: "چاره",
        type: "cloud",
      },
      {
        id: "openai",
        name: "OpenAI",
        type: "cloud",
        gatewayPrefix: "",
      },
      {
        id: "google",
        name: "Google",
        type: "cloud",
        gatewayPrefix: "gemini/",
      },
      {
        id: "vertex",
        name: "Google Vertex AI",
        type: "cloud",
        secondary: true,
        gatewayPrefix: "gemini/",
      },
      {
        id: "openrouter",
        name: "OpenRouter",
        type: "cloud",
        gatewayPrefix: "openrouter/",
      },
      {
        id: "xai",
        name: "xAI",
        type: "cloud",
        secondary: true,
        gatewayPrefix: "xai/",
      },
      {
        id: "custom",
        name: "Custom Provider",
        type: "custom",
        apiBaseUrl: "https://example.test/v1",
      },
    ],
  }),
}));

vi.mock("@/hooks/useLocalModels", () => ({
  useLocalModels: () => ({
    models: mocks.ollamaModels,
    loading: false,
    error: mocks.ollamaError,
    loadModels: mocks.loadOllamaModels,
  }),
}));

vi.mock("@/hooks/useLMStudioModels", () => ({
  useLocalLMSModels: () => ({
    models: mocks.lmStudioModels,
    loading: false,
    error: mocks.lmStudioError,
    loadModels: mocks.loadLMStudioModels,
  }),
}));

vi.mock("@/components/PriceBadge", () => ({
  PriceBadge: () => null,
}));

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ render }: { render: React.ReactElement }) => render,
  TooltipContent: () => null,
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenuRadioGroup: ({
    children,
    onValueChange,
  }: {
    children: React.ReactNode;
    onValueChange: (value: string) => void;
  }) => {
    mocks.managedModeChange = onValueChange;
    return <div>{children}</div>;
  },
  DropdownMenuRadioItem: ({
    children,
    value,
    ...props
  }: {
    children: React.ReactNode;
    value: string;
  }) => (
    <button
      role="menuitemradio"
      {...props}
      onClick={() => mocks.managedModeChange?.(value)}
    >
      {children}
    </button>
  ),
  DropdownMenu: ({
    children,
    onOpenChange,
  }: {
    children: React.ReactNode;
    onOpenChange?: (open: boolean) => void;
  }) => {
    mocks.dropdownOpenChange = onOpenChange ?? null;
    return <div>{children}</div>;
  },
  DropdownMenuTrigger: ({
    children,
    ...props
  }: {
    children: React.ReactNode;
  }) => <button {...props}>{children}</button>,
  DropdownMenuContent: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => (
    <div className={className} data-testid="model-picker-dropdown">
      {children}
    </div>
  ),
  DropdownMenuItem: ({ children, ...props }: { children: React.ReactNode }) => (
    <button {...props}>{children}</button>
  ),
  DropdownMenuLabel: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuSeparator: () => <hr data-slot="dropdown-menu-separator" />,
  DropdownMenuSub: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuSubTrigger: ({
    children,
    hideChevron: _hideChevron,
    openOnHover,
    delay,
    closeDelay,
    onMouseDown,
    onClick,
    ...props
  }: {
    children: React.ReactNode;
    hideChevron?: boolean;
    openOnHover?: boolean;
    delay?: number;
    closeDelay?: number;
    onMouseDown?: (
      event: React.MouseEvent<HTMLButtonElement> & {
        preventBaseUIHandler: () => void;
      },
    ) => void;
    onClick?: (
      event: React.MouseEvent<HTMLButtonElement> & {
        preventBaseUIHandler: () => void;
      },
    ) => void;
  }) => (
    <button
      {...props}
      data-open-on-hover={openOnHover || undefined}
      data-hover-delay={delay}
      data-close-delay={closeDelay}
      onMouseDown={(event) =>
        onMouseDown?.(
          Object.assign(event, {
            preventBaseUIHandler: mocks.preventBaseUIHandler,
          }),
        )
      }
      onClick={(event) =>
        onClick?.(
          Object.assign(event, {
            preventBaseUIHandler: mocks.preventBaseUIHandler,
          }),
        )
      }
    >
      {children}
    </button>
  ),
  DropdownMenuSubContent: ({
    children,
    ...props
  }: {
    children: React.ReactNode;
  }) => (mocks.renderSubContent ? <div {...props}>{children}</div> : null),
}));

describe("ModelPicker", () => {
  beforeEach(() => {
    mocks.configuredProviders = ["custom"];
    mocks.subscriptionAuthenticated = false;
    mocks.subscriptionError = false;
    mocks.codexEfforts = ["medium"];
    mocks.managedModesEnabled = false;
    mocks.fastModeAvailable = true;
    mocks.managedModeChange = null;
    mocks.invalidateQueries.mockReset();
    mocks.setChatMode.mockReset();
    mocks.setChatMode.mockResolvedValue(undefined);
    mocks.setChatModelSelection.mockReset();
    mocks.setChatModelSelection.mockResolvedValue(undefined);
    mocks.setChatSelection.mockReset();
    mocks.setChatSelection.mockResolvedValue(undefined);
    mocks.updateSettings.mockReset();
    mocks.updateSettings.mockResolvedValue(mocks.settings);
    mocks.updateChat.mockReset();
    mocks.updateChat.mockResolvedValue(undefined);
    mocks.navigate.mockReset();
    mocks.posthogCapture.mockReset();
    mocks.openExternalUrl.mockReset();
    mocks.loadOllamaModels.mockReset();
    mocks.loadOllamaModels.mockResolvedValue(undefined);
    mocks.loadLMStudioModels.mockReset();
    mocks.loadLMStudioModels.mockResolvedValue(undefined);
    mocks.dropdownOpenChange = null;
    mocks.preventBaseUIHandler.mockReset();
    mocks.selectedMode = "build";
    mocks.renderSubContent = false;
    mocks.catalogLoading = false;
    mocks.catalogUnavailable = false;
    mocks.catalogError = null;
    mocks.settingsAvailable = true;
    mocks.settingsLoading = false;
    mocks.chatLoading = false;
    mocks.chat = null;
    mocks.pathname = "/";
    mocks.search = {};
    mocks.envVars = {};
    mocks.ollamaModels = [];
    mocks.ollamaError = null;
    mocks.lmStudioModels = [];
    mocks.lmStudioError = null;
    mocks.settings.enablecharehPro = true;
    mocks.settings.providerSettings.auto.apiKey.value = "chareh-pro-key";
    mocks.settings.providerSettings.openrouter.apiKey.value = "";
    mocks.settings.selectedModel = { name: "auto", provider: "auto" };
    mocks.settings.recentModels = [];
    mocks.settings.selectedChatMode = "build";
    mocks.settings.defaultChatMode = "build";
    mocks.freeModelQuota.isQuotaExceeded = false;
    mocks.freeModelQuota.error = null;
    mocks.freeModelQuota.messagesRemaining = 2;
    mocks.freeModelQuota.quotaStatus = {
      messagesUsed: 3,
      messagesLimit: 5,
      messagesRemaining: 2,
      isQuotaExceeded: false,
      resetTime: new Date("2026-06-26T00:00:00Z").getTime(),
    };
  });

  describe("picker composition", () => {
    it("preserves the quota guard for a legacy Auto model in Recent", () => {
      mocks.configuredProviders = ["auto"];
      mocks.settings.recentModels = [{ provider: "auto", name: "free-pro" }];
      mocks.freeModelQuota.isQuotaExceeded = true;
      render(<ModelPicker />);
      const row = document.querySelector(
        '[data-model-provider="auto"][data-model-name="free-pro"]',
      );
      expect(row?.hasAttribute("disabled")).toBe(true);
      expect(mocks.updateSettings).not.toHaveBeenCalled();
    });

    it("selects cloud effort through the shared effort submenu", async () => {
      mocks.renderSubContent = true;
      render(<ModelPicker />);
      const row = document.querySelector(
        '[data-model-provider="openai"][data-model-name="gpt-5"]',
      )!;
      fireEvent.click(within(row.parentElement!).getByText("Xhigh"));
      await waitFor(() =>
        expect(mocks.updateSettings).toHaveBeenCalledWith(
          expect.objectContaining({
            selectedModel: { provider: "openai", name: "gpt-5" },
            modelEffortPreferences: { '["openai","gpt-5",null]': "xhigh" },
          }),
        ),
      );
      expect(mocks.invalidateQueries).toHaveBeenCalled();
    });

    it("keeps None effort available for a discovered Ollama model", async () => {
      mocks.renderSubContent = true;
      mocks.ollamaModels = [
        { provider: "ollama", modelName: "local", displayName: "Local" },
      ];
      render(<ModelPicker />);
      await act(async () => mocks.dropdownOpenChange?.(true));
      const row = screen.getByText("Local").closest("button")!;
      fireEvent.click(within(row.parentElement!).getByText("None"));
      await waitFor(() =>
        expect(mocks.updateSettings).toHaveBeenCalledWith(
          expect.objectContaining({
            selectedModel: { provider: "ollama", name: "local" },
            modelEffortPreferences: { '["ollama","local",null]': "none" },
          }),
        ),
      );
    });

    it("uses the Codex fallback effort when the account omits supported levels", async () => {
      mocks.subscriptionAuthenticated = true;
      mocks.codexEfforts = [];
      mocks.renderSubContent = true;
      render(<ModelPicker />);
      const row = document.querySelector(
        '[data-model-provider="codex-subscription"]',
      )!;
      fireEvent.click(within(row.parentElement!).getByText("Medium"));
      await waitFor(() =>
        expect(mocks.updateSettings).toHaveBeenCalledWith(
          expect.objectContaining({
            selectedModel: {
              provider: "codex-subscription",
              name: "subscription-model",
            },
            modelEffortPreferences: {
              '["codex-subscription","subscription-model",null]': "medium",
            },
          }),
        ),
      );
    });
  });

  describe("availability filtering", () => {
    it("keeps OpenRouter free models when connected with an environment key", () => {
      mocks.settings.providerSettings.auto.apiKey.value = "";
      mocks.envVars.OPENROUTER_API_KEY = "configured-key";
      mocks.renderSubContent = true;
      render(<ModelPicker />);
      expect(
        document.querySelector(
          '[data-model-provider="openrouter"][data-model-name="openrouter/free"]',
        ),
      ).not.toBeNull();
    });

    it("hides cloud choices until settings finish loading", () => {
      mocks.settingsLoading = true;
      mocks.renderSubContent = true;
      mocks.settings.recentModels = [{ provider: "openai", name: "gpt-5" }];
      render(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="openai"]'),
      ).toBeNull();
    });

    it("removes gateway-only choices when the gateway credential is removed", () => {
      mocks.renderSubContent = true;
      const view = render(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="openai"]'),
      ).not.toBeNull();
      mocks.settings.providerSettings.auto.apiKey.value = "";
      view.rerender(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="openai"]'),
      ).toBeNull();
    });

    it("hides unconfigured cloud and custom models in both catalog and recents", () => {
      mocks.configuredProviders = [];
      mocks.settings.enablecharehPro = false;
      mocks.settings.providerSettings.auto.apiKey.value = "";
      mocks.renderSubContent = true;
      mocks.settings.recentModels = [{ provider: "openai", name: "gpt-5" }];
      render(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="openai"]'),
      ).toBeNull();
      expect(
        document.querySelector('[data-model-provider="custom"]'),
      ).toBeNull();
      expect(document.querySelector("[data-locked]")).toBeNull();
    });

    it("keeps configured providers selectable on the chat page", () => {
      mocks.settings.enablecharehPro = false;
      mocks.settings.providerSettings.auto.apiKey.value = "";
      mocks.pathname = "/chat";
      mocks.search = { id: 42 };
      mocks.chat = { id: 42, messages: [{ id: 1 }] };
      mocks.configuredProviders = ["openai", "custom"];
      mocks.renderSubContent = true;
      render(<ModelPicker />);
      const model = document.querySelector<HTMLElement>(
        '[data-model-provider="openai"][data-model-name="gpt-5"]',
      );
      expect(model).not.toBeNull();
      expect(
        document.querySelector('[data-model-provider="custom"]'),
      ).not.toBeNull();
      fireEvent.click(model!);
      expect(mocks.setChatSelection).toHaveBeenCalledWith(
        expect.objectContaining({
          modelSelection: expect.objectContaining({
            provider: "openai",
            name: "gpt-5",
          }),
        }),
      );
    });

    it("keeps Pro gateway models without enabling unconfigured custom providers", () => {
      mocks.configuredProviders = [];
      mocks.renderSubContent = true;
      render(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="openai"]'),
      ).not.toBeNull();
      expect(
        document.querySelector('[data-model-provider="custom"]'),
      ).toBeNull();
    });

    it("hides local provider sections when disconnected or empty", () => {
      mocks.renderSubContent = true;
      mocks.ollamaError = new Error("offline");
      mocks.ollamaModels = [
        {
          provider: "ollama",
          modelName: "cached-model",
          displayName: "Cached model",
        },
      ];
      mocks.settings.recentModels = [
        { provider: "ollama", name: "cached-model" },
      ];
      render(<ModelPicker />);
      expect(screen.queryByTestId("local-providers-section")).toBeNull();
      expect(screen.queryByText("Cached model")).toBeNull();
    });

    it("shows discovered local models after the picker refresh completes", async () => {
      mocks.renderSubContent = true;
      mocks.ollamaModels = [
        {
          provider: "ollama",
          modelName: "local-model",
          displayName: "Connected local model",
        },
      ];
      render(<ModelPicker />);
      await act(async () => {
        mocks.dropdownOpenChange?.(true);
      });
      expect(screen.getByText("Connected local model")).toBeTruthy();
      expect(screen.getByTestId("local-providers-section")).toBeTruthy();
    });

    it("hides a managed model missing from server availability", () => {
      mocks.managedModesEnabled = true;
      mocks.fastModeAvailable = false;
      render(<ModelPicker />);
      expect(
        screen.queryByRole("menuitemradio", { name: /Chareh Pro · Swift/ }),
      ).toBeNull();
      expect(
        screen.getByRole("menuitemradio", { name: /Chareh Pro · Advanced/ }),
      ).toBeTruthy();
    });

    it("hides cached subscription models after a connection error", () => {
      mocks.subscriptionAuthenticated = true;
      mocks.subscriptionError = true;
      mocks.renderSubContent = true;
      render(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="codex-subscription"]'),
      ).toBeNull();
      expect(
        document.querySelector('[data-model-provider="claude-subscription"]'),
      ).toBeNull();
    });

    it("shows subscription models only while authenticated", () => {
      mocks.subscriptionAuthenticated = true;
      const view = render(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="codex-subscription"]'),
      ).not.toBeNull();
      expect(
        document.querySelector('[data-model-provider="claude-subscription"]'),
      ).not.toBeNull();
      mocks.subscriptionAuthenticated = false;
      view.rerender(<ModelPicker />);
      expect(
        document.querySelector('[data-model-provider="codex-subscription"]'),
      ).toBeNull();
      expect(
        document.querySelector('[data-model-provider="claude-subscription"]'),
      ).toBeNull();
    });
  });

  describe("managed Chareh Pro modes", () => {
    it("saves Swift for an established chat", async () => {
      mocks.managedModesEnabled = true;
      mocks.pathname = "/chat";
      mocks.search = { id: 42 };
      mocks.chat = {
        id: 42,
        messages: [{ id: 1 }],
        modelSelection: {
          provider: "chareh-managed",
          name: "chareh/ai",
          effortLevel: "max",
        },
      };
      render(<ModelPicker />);
      fireEvent.click(
        screen.getByRole("menuitemradio", { name: /Chareh Pro · Swift/ }),
      );
      await waitFor(() =>
        expect(mocks.setChatSelection).toHaveBeenCalledWith(
          expect.objectContaining({
            modelSelection: expect.objectContaining({
              provider: "chareh-managed",
              name: "chareh/ai-fast",
            }),
          }),
        ),
      );
      expect(mocks.updateSettings).not.toHaveBeenCalledWith(
        expect.objectContaining({ selectedModel: expect.anything() }),
      );
    });

    it("hides unavailable Swift", () => {
      mocks.managedModesEnabled = true;
      mocks.fastModeAvailable = false;
      render(<ModelPicker />);
      expect(
        screen.queryByRole("menuitemradio", { name: /Chareh Pro · Swift/ }),
      ).toBeNull();
      expect(
        screen
          .getByRole("menuitemradio", { name: /Chareh Pro · Advanced/ })
          .hasAttribute("disabled"),
      ).toBe(false);
    });

    it("saves Advanced as the choice for a new chat", async () => {
      mocks.managedModesEnabled = true;
      render(<ModelPicker />);
      fireEvent.click(
        screen.getByRole("menuitemradio", { name: /Chareh Pro · Advanced/ }),
      );
      await waitFor(() =>
        expect(mocks.updateSettings).toHaveBeenCalledWith(
          expect.objectContaining({
            selectedModel: expect.objectContaining({
              provider: "chareh-managed",
              name: "chareh/ai",
            }),
          }),
        ),
      );
    });
  });

  it("keeps the root focused on available managed modes, subscriptions, and Recent", () => {
    mocks.managedModesEnabled = true;
    mocks.subscriptionAuthenticated = true;
    mocks.settings.recentModels = [{ provider: "openai", name: "gpt-5" }];
    render(<ModelPicker />);
    expect(
      screen.getByRole("menuitemradio", { name: /Chareh Pro · Swift/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("menuitemradio", { name: /Chareh Pro · Advanced/ }),
    ).toBeTruthy();
    expect(screen.getByText("GPT 5")).toBeTruthy();
    expect(
      document.querySelector('[data-model-provider="codex-subscription"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-model-provider="claude-subscription"]'),
    ).not.toBeNull();
    expect(screen.getByText("همهٔ مدل‌ها")).toBeTruthy();
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="auto"][data-model-name="auto"]',
      ),
    ).toBeNull();
    expect(screen.queryByText("Auto Sidekick")).toBeNull();
    expect(screen.queryByText("Auto (balanced)")).toBeNull();
  });

  it("keeps All models before Recent and preserves its trigger during catalog loading", () => {
    mocks.catalogLoading = true;
    mocks.settings.recentModels = [{ provider: "openai", name: "gpt-5" }];
    const view = render(<ModelPicker />);
    const trigger = screen.getByText("همهٔ مدل‌ها").closest("button")!;
    expect(screen.queryByText("Recent")).toBeNull();
    mocks.catalogLoading = false;
    view.rerender(<ModelPicker />);
    expect(screen.getByText("همهٔ مدل‌ها").closest("button")).toBe(trigger);
    expect(
      trigger.compareDocumentPosition(
        document.querySelector<HTMLElement>(
          '[data-model-provider="openai"][data-model-name="gpt-5"]',
        )!,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps All models as the only catalog entry before quick choices", () => {
    render(<ModelPicker />);

    const allModels = screen.getByText("همهٔ مدل‌ها").closest("button")!;
    expect(screen.queryByText("Local models")).toBeNull();
    expect(
      allModels.parentElement?.nextElementSibling?.getAttribute("data-slot"),
    ).toBe("dropdown-menu-separator");
  });

  it("shows at most five persisted available identities in Recent", () => {
    mocks.settings.recentModels = [
      { provider: "openai", name: "gpt-5" },
      { provider: "openai", name: "gpt-5-mini" },
      { provider: "google", name: "gemini-2.5-pro" },
      { provider: "google", name: "gemini-2.5-flash" },
      { provider: "openrouter", name: "anthropic/claude-sonnet-4.5" },
      { provider: "xai", name: "grok-code-fast-1" },
    ];
    render(<ModelPicker />);
    expect(screen.getByText("Recent")).toBeTruthy();
    expect(document.querySelectorAll("[data-model-provider]")).toHaveLength(5);
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="xai"][data-model-name="grok-code-fast-1"]',
      ),
    ).toBeNull();
    const row = document.querySelector<HTMLElement>(
      '[data-model-provider="openai"][data-model-name="gpt-5"]',
    )!;
    expect(within(row).queryByText("OpenAI")).toBeNull();
    expect(row.getAttribute("aria-label")).not.toContain("OpenAI");
  });

  it("preserves unresolved cloud history when adding a recent model", async () => {
    mocks.renderSubContent = true;
    mocks.settings.recentModels = [
      { provider: "openai", name: "deleted-model" },
      { provider: "openai", name: "gpt-5" },
      { provider: "openai", name: "gpt-5-mini" },
      { provider: "google", name: "gemini-2.5-pro" },
      { provider: "google", name: "gemini-2.5-flash" },
    ];

    render(<ModelPicker />);
    fireEvent.click(
      document.querySelector(
        '[data-model-provider="xai"][data-model-name="grok-code-fast-1"]',
      )!,
    );

    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith({
        selectedModel: { provider: "xai", name: "grok-code-fast-1" },
        recentModels: [
          { provider: "xai", name: "grok-code-fast-1" },
          { provider: "openai", name: "deleted-model" },
          { provider: "openai", name: "gpt-5" },
          { provider: "openai", name: "gpt-5-mini" },
          { provider: "google", name: "gemini-2.5-pro" },
        ],
      });
    });
  });

  it("normalizes legacy custom recents without duplicating them", async () => {
    mocks.renderSubContent = true;
    mocks.settings.selectedModel = {
      provider: "custom",
      name: "shared-model",
    };
    mocks.settings.recentModels = [
      { provider: "custom", name: "shared-model" },
      { provider: "openrouter", name: "openrouter/free" },
    ];

    render(<ModelPicker />);
    const customARow = screen.getAllByLabelText(/Custom A.*انتخاب‌شده/)[0];
    const customBRow = screen.getAllByLabelText(/^Custom B/)[0];
    expect(customBRow.getAttribute("aria-label")).not.toContain("انتخاب‌شده");
    fireEvent.click(customARow);

    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith({
        selectedModel: {
          provider: "custom",
          name: "shared-model",
          customModelId: 1,
        },
        recentModels: [
          {
            provider: "custom",
            name: "shared-model",
            customModelId: 1,
          },
          { provider: "openrouter", name: "openrouter/free" },
        ],
      });
    });
  });

  it("keeps hook order stable while settings load", () => {
    mocks.settingsAvailable = false;
    const { rerender } = render(<ModelPicker />);

    mocks.settingsAvailable = true;
    expect(() => rerender(<ModelPicker />)).not.toThrow();
    expect(screen.getByTestId("model-picker")).toBeTruthy();
  });

  it("preserves the selected-model fallback when choosing another available model", async () => {
    mocks.settings.selectedModel = { provider: "openai", name: "gpt-5" };
    mocks.settings.recentModels = undefined;
    mocks.renderSubContent = true;
    render(<ModelPicker />);
    fireEvent.click(
      document.querySelector<HTMLElement>(
        '[data-model-provider="google"][data-model-name="gemini-2.5-pro"]',
      )!,
    );
    await waitFor(() =>
      expect(mocks.updateSettings).toHaveBeenCalledWith({
        selectedModel: { provider: "google", name: "gemini-2.5-pro" },
        recentModels: [
          { provider: "google", name: "gemini-2.5-pro" },
          { provider: "openai", name: "gpt-5" },
        ],
      }),
    );
  });

  it("seeds fallback recents from the active chat instead of global defaults", async () => {
    mocks.pathname = "/chat";
    mocks.search = { id: 42 };
    mocks.settings.recentModels = undefined;
    mocks.chat = {
      id: 42,
      messages: [{ id: 1 }],
      modelSelection: {
        provider: "openai",
        name: "gpt-5",
        effortLevel: "minimal",
      },
    };
    mocks.renderSubContent = true;
    render(<ModelPicker />);
    fireEvent.click(
      document.querySelector<HTMLElement>(
        '[data-model-provider="google"][data-model-name="gemini-2.5-pro"]',
      )!,
    );
    await waitFor(() =>
      expect(mocks.setChatSelection).toHaveBeenCalledWith({
        modelSelection: {
          provider: "google",
          name: "gemini-2.5-pro",
          effortLevel: "medium",
        },
      }),
    );
    expect(mocks.updateSettings).toHaveBeenCalledWith({
      recentModels: [
        { provider: "google", name: "gemini-2.5-pro" },
        { provider: "openai", name: "gpt-5" },
      ],
    });
  });

  it("keeps custom model ids ending in /free visible for Pro users", () => {
    mocks.settings.recentModels = [
      { provider: "custom", name: "team/free", customModelId: 3 },
    ];
    mocks.renderSubContent = true;

    render(<ModelPicker />);

    expect(screen.getAllByText("Custom Free")).toHaveLength(2);
    for (const row of document.querySelectorAll(
      '[data-model-provider="custom"][data-model-name="team/free"]',
    )) {
      expect(row.getAttribute("aria-label")).not.toContain("Data sharing");
      expect(within(row as HTMLElement).queryByText("Data sharing")).toBeNull();
    }
  });

  it("filters hidden Pro models out of Recent", () => {
    mocks.settings.recentModels = [
      { provider: "openrouter", name: "openrouter/free" },
    ];

    render(<ModelPicker />);

    expect(screen.queryByText("Recent")).toBeNull();
    expect(screen.queryByText("Free (OpenRouter)")).toBeNull();
  });

  it("uses custom model ids for Recent keys and selection", () => {
    mocks.settings.selectedModel = {
      provider: "custom",
      name: "shared-model",
      customModelId: 2,
    };
    mocks.settings.recentModels = [
      { provider: "custom", name: "shared-model", customModelId: 1 },
      { provider: "custom", name: "shared-model", customModelId: 2 },
    ];

    render(<ModelPicker />);

    const recentRows = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        'button[data-model-provider="custom"][data-model-name="shared-model"]',
      ),
    );
    expect(recentRows).toHaveLength(2);
    expect(recentRows[0].getAttribute("aria-label")).not.toContain("انتخاب‌شده");
    expect(recentRows[1].getAttribute("aria-label")).toContain("انتخاب‌شده");
  });

  it("hides recent local models until discovery succeeds", () => {
    mocks.settings.recentModels = [
      { provider: "ollama", name: "qwen3-coder:30b" },
    ];
    render(<ModelPicker />);
    expect(screen.queryByText("Recent")).toBeNull();
    expect(screen.queryByText("qwen3-coder:30b")).toBeNull();
  });

  it("resolves recent local rows independently by provider", async () => {
    let resolveOllama: (() => void) | undefined;
    mocks.loadOllamaModels.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveOllama = resolve;
        }),
    );
    mocks.loadLMStudioModels.mockImplementationOnce(
      () => new Promise<void>(() => undefined),
    );
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "ollama-ready",
        displayName: "Ollama ready",
      },
    ];
    mocks.lmStudioModels = [
      {
        provider: "lmstudio",
        modelName: "lmstudio-pending",
        displayName: "LM Studio pending",
      },
    ];
    mocks.settings.recentModels = [
      { provider: "ollama", name: "ollama-ready" },
      { provider: "lmstudio", name: "lmstudio-pending" },
    ];
    render(<ModelPicker />);
    act(() => mocks.dropdownOpenChange?.(true));
    expect(screen.queryByText("Ollama ready")).toBeNull();
    expect(screen.queryByText("LM Studio pending")).toBeNull();
    await act(async () => resolveOllama?.());
    expect(screen.getByText("Ollama ready")).toBeTruthy();
    expect(screen.queryByText("LM Studio pending")).toBeNull();
  });

  it("hides pending recent models from both local providers", () => {
    mocks.settings.recentModels = [
      { provider: "ollama", name: "shared-model" },
      { provider: "lmstudio", name: "shared-model" },
    ];
    render(<ModelPicker />);
    expect(screen.queryByText("shared-model")).toBeNull();
    expect(screen.queryByText("Ollama")).toBeNull();
    expect(screen.queryByText("LM Studio")).toBeNull();
  });

  it("hides cached local recents after the provider refresh fails", () => {
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "qwen3-coder:30b",
        displayName: "Qwen3 Coder 30B",
      },
    ];
    mocks.ollamaError = new Error("Ollama unavailable");
    mocks.settings.recentModels = [
      { provider: "ollama", name: "qwen3-coder:30b" },
    ];

    render(<ModelPicker />);

    expect(screen.queryByText("Recent")).toBeNull();
    expect(screen.queryByText("Qwen3 Coder 30B")).toBeNull();
  });

  it("does not show providers on ambiguous Recent local model rows", async () => {
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "shared-model",
        displayName: "Shared Local",
      },
    ];
    mocks.lmStudioModels = [
      {
        provider: "lmstudio",
        modelName: "shared-model",
        displayName: "Shared Local",
      },
    ];
    mocks.settings.recentModels = [
      { provider: "ollama", name: "shared-model" },
      { provider: "lmstudio", name: "shared-model" },
    ];

    render(<ModelPicker />);
    await act(async () => mocks.dropdownOpenChange?.(true));

    const rows = screen.getAllByLabelText(/^Shared Local\. میزان تلاش:/);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(within(row).getByText("shared-model")).toBeTruthy();
      expect(row.getAttribute("aria-label")).not.toMatch(/Ollama|LM Studio/);
    }
  });

  it("keeps local models reachable while the cloud catalog loads", async () => {
    mocks.renderSubContent = true;
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "ollama-model",
        displayName: "Ollama model",
      },
    ];
    mocks.lmStudioModels = [
      {
        provider: "lmstudio",
        modelName: "lmstudio-model",
        displayName: "LM Studio model",
      },
    ];
    mocks.catalogLoading = true;
    mocks.renderSubContent = true;

    render(<ModelPicker />);
    await act(async () => mocks.dropdownOpenChange?.(true));

    expect(screen.getAllByText("همهٔ مدل‌ها").length).toBeGreaterThan(0);
    expect(screen.getByText("ارائه‌دهندگان محلی")).toBeTruthy();
    expect(screen.getByText("Ollama")).toBeTruthy();
    expect(screen.getByText("LM Studio")).toBeTruthy();
    expect(screen.getByText("در حال بارگذاری مدل‌های ابری…")).toBeTruthy();
  });

  it("shows a cloud catalog error without hiding local models", async () => {
    mocks.renderSubContent = true;
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "ollama-model",
        displayName: "Ollama model",
      },
    ];
    mocks.lmStudioModels = [
      {
        provider: "lmstudio",
        modelName: "lmstudio-model",
        displayName: "LM Studio model",
      },
    ];
    mocks.catalogUnavailable = true;
    mocks.catalogError = new Error("catalog unavailable");
    mocks.renderSubContent = true;

    render(<ModelPicker />);
    await act(async () => mocks.dropdownOpenChange?.(true));

    expect(
      screen.getAllByText("Couldn’t load cloud models").length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("ارائه‌دهندگان محلی")).toBeTruthy();
    expect(screen.getByText("Ollama")).toBeTruthy();
    expect(screen.getByText("LM Studio")).toBeTruthy();
  });

  it("does not leave a trailing separator after Recent", () => {
    mocks.settings.recentModels = [{ provider: "openai", name: "gpt-5" }];

    render(<ModelPicker />);

    const recentRow = document.querySelector(
      '[data-model-provider="openai"][data-model-name="gpt-5"]',
    );
    expect(recentRow).not.toBeNull();
    expect(recentRow?.nextElementSibling?.getAttribute("data-slot")).not.toBe(
      "dropdown-menu-separator",
    );
  });

  it("lists Ollama and LM Studio directly under Local providers", async () => {
    mocks.renderSubContent = true;
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "ollama-model",
        displayName: "Ollama model",
      },
    ];
    mocks.lmStudioModels = [
      {
        provider: "lmstudio",
        modelName: "lmstudio-model",
        displayName: "LM Studio model",
      },
    ];
    mocks.renderSubContent = true;

    render(<ModelPicker />);
    await act(async () => mocks.dropdownOpenChange?.(true));

    const allModelsMenu = screen.getByTestId("more-models-submenu");
    const localProviders = within(allModelsMenu).getByText("ارائه‌دهندگان محلی");
    const cloudProviders = within(allModelsMenu).getByText("ارائه‌دهندگان ابری");
    expect(
      localProviders.compareDocumentPosition(cloudProviders) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(allModelsMenu).getByText("Ollama")).toBeTruthy();
    expect(within(allModelsMenu).getByText("LM Studio")).toBeTruthy();
    expect(screen.queryByText("Local models")).toBeNull();
  });

  it("opens nested navigation submenus on hover with forgiving pointer timing", async () => {
    mocks.renderSubContent = true;
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "ollama-model",
        displayName: "Ollama model",
      },
    ];
    mocks.lmStudioModels = [
      {
        provider: "lmstudio",
        modelName: "lmstudio-model",
        displayName: "LM Studio model",
      },
    ];
    mocks.renderSubContent = true;

    render(<ModelPicker />);
    await act(async () => mocks.dropdownOpenChange?.(true));

    const getTrigger = (label: string) =>
      screen
        .getAllByText(label)
        .map((element) => element.closest("button"))
        .find((element): element is HTMLButtonElement => element !== null)!;

    for (const label of [
      "همهٔ مدل‌ها",
      "Google Vertex AI",
      "Ollama",
      "LM Studio",
    ]) {
      const trigger = getTrigger(label);
      expect(trigger.dataset.openOnHover).toBe("true");
      expect(trigger.dataset.hoverDelay).toBe("120");
      expect(trigger.dataset.closeDelay).toBe("100");
    }

    expect(getTrigger("Google Vertex AI").getAttribute("aria-label")).toBe(
      "Google Vertex AI. 1 مدل. زیرمنو را باز می‌کند",
    );
    expect(getTrigger("Ollama").getAttribute("aria-label")).toBe(
      "Ollama. 1 مدل. زیرمنو را باز می‌کند",
    );

    expect(
      screen.getByText("GPT 5").closest("button")?.dataset.openOnHover,
    ).toBeUndefined();
  });

  it("gives model-list menus room while keeping model metadata separate", () => {
    mocks.renderSubContent = true;

    render(<ModelPicker />);

    expect(screen.getByTestId("more-models-submenu").className).toContain(
      "w-[min(20rem,calc(100vw-1.5rem))]",
    );

    const modelName = screen.getAllByText("GPT 5")[0];
    expect(modelName.className).toContain("block max-w-full truncate");
    expect(modelName.getAttribute("title")).toBeNull();
    expect(modelName.closest("button")?.firstElementChild?.className).toContain(
      "grid-cols-[minmax(0,1fr)_auto]",
    );
  });

  it("groups secondary providers under Cloud providers regardless of price", () => {
    mocks.renderSubContent = true;

    render(<ModelPicker />);

    expect(screen.getByText("ارائه‌دهندگان ابری")).toBeTruthy();
    expect(screen.queryByText("Other providers")).toBeNull();
    const vertexModels = screen.getByTestId("other-provider-models-vertex");
    expect(
      within(vertexModels).getByText("Vertex Gemini 2.5 Pro"),
    ).toBeTruthy();
    expect(screen.getAllByText("Vertex Gemini 2.5 Pro")).toHaveLength(1);
  });

  it("does not synthesize a selectable Auto Sidekick shortcut from a historical selection", () => {
    mocks.settings.selectedModel = { provider: "auto", name: "auto-sidekick" };
    mocks.settings.recentModels = undefined;
    mocks.renderSubContent = true;
    render(<ModelPicker />);
    expect(screen.getByTestId("model-picker").textContent).toContain(
      "Auto Sidekick",
    );
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="auto"][data-model-name="auto-sidekick"]',
      ),
    ).toBeNull();
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it("shows the Auto Sidekick display name in the selected-model trigger", () => {
    mocks.settings.selectedModel = {
      name: "auto-sidekick",
      provider: "auto",
    };

    render(<ModelPicker />);

    expect(screen.getByTestId("model-picker").textContent).toContain(
      "Auto Sidekick",
    );
    expect(screen.getByTestId("model-picker").textContent).not.toContain(
      "Medium",
    );
    expect(screen.getByTestId("model-picker").textContent).not.toContain(
      "auto-sidekick",
    );
  });

  it("omits effort from the trigger and selects catalog-defined effort from a model submenu", async () => {
    mocks.renderSubContent = true;
    render(<ModelPicker />);

    expect(screen.getByTestId("model-picker").textContent).toContain("Auto");
    expect(screen.getByTestId("model-picker").textContent).not.toContain(
      "Medium",
    );
    expect(screen.getByTestId("model-picker").className).toContain(
      "max-w-[220px]",
    );
    expect(screen.getByTestId("model-picker-dropdown").className).toContain(
      "w-[min(20rem,calc(100vw-1.5rem))]",
    );
    const gpt5Row = screen.getAllByText("GPT 5")[0].closest("button")!;
    expect(
      gpt5Row.querySelector("[data-effort-chevron]")?.previousElementSibling
        ?.textContent,
    ).toBe("Min");
    expect(gpt5Row.getAttribute("aria-label")).toContain("میزان تلاش: Minimal");
    expect(
      gpt5Row.querySelector("[data-effort-level]")?.getAttribute("title"),
    ).toBeNull();
    fireEvent.click(gpt5Row.querySelector("[data-effort-chevron]")!);
    fireEvent.click(screen.getAllByText("Xhigh")[0]);

    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith({
        selectedModel: { name: "gpt-5", provider: "openai" },
        recentModels: [{ name: "gpt-5", provider: "openai" }],
        modelEffortPreferences: {
          '["openai","gpt-5",null]': "xhigh",
        },
      });
    });
  });

  it("offers and persists None effort for Ollama models", async () => {
    mocks.ollamaModels = [
      {
        provider: "ollama",
        modelName: "qwen3-coder:30b",
        displayName: "Qwen3 Coder 30B",
      },
    ];
    mocks.renderSubContent = true;

    render(<ModelPicker />);
    await act(async () => mocks.dropdownOpenChange?.(true));

    const qwenRow = screen.getByText("Qwen3 Coder 30B").closest("button")!;
    expect(qwenRow.getAttribute("aria-label")).toContain("میزان تلاش: Medium");
    fireEvent.click(screen.getByText("None"));

    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith({
        selectedModel: {
          name: "qwen3-coder:30b",
          provider: "ollama",
        },
        recentModels: [
          {
            name: "qwen3-coder:30b",
            provider: "ollama",
          },
        ],
        modelEffortPreferences: {
          '["ollama","qwen3-coder:30b",null]': "none",
        },
      });
    });
  });

  it("only opens the effort submenu from its chevron", () => {
    mocks.renderSubContent = true;
    render(<ModelPicker />);

    const gpt5Row = screen.getByText("GPT 5").closest("button")!;
    fireEvent.mouseDown(gpt5Row);
    expect(mocks.preventBaseUIHandler).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(gpt5Row.querySelector("[data-effort-chevron]")!);
    expect(mocks.preventBaseUIHandler).toHaveBeenCalledTimes(1);
  });

  it("disables selection while an existing chat is still loading", () => {
    mocks.pathname = "/chat";
    mocks.search = { id: 42 };
    mocks.chatLoading = true;

    render(<ModelPicker />);

    expect(
      (screen.getByTestId("model-picker") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(mocks.updateChat).not.toHaveBeenCalled();
  });

  it("persists an established chat model through the optimistic mutation", async () => {
    mocks.pathname = "/chat";
    mocks.search = { id: 42 };
    mocks.chat = {
      id: 42,
      messages: [{ id: 1 }],
      modelSelection: {
        provider: "auto",
        name: "auto",
        effortLevel: "medium",
      },
    };
    mocks.renderSubContent = true;

    render(<ModelPicker />);
    fireEvent.click(screen.getAllByText("Xhigh")[0]);

    await waitFor(() => {
      expect(mocks.setChatSelection).toHaveBeenCalledWith({
        modelSelection: {
          provider: "openai",
          name: "gpt-5",
          effortLevel: "xhigh",
        },
      });
    });
    expect(mocks.updateSettings).toHaveBeenCalledWith({
      modelEffortPreferences: {
        '["openai","gpt-5",null]': "xhigh",
      },
      recentModels: [{ name: "gpt-5", provider: "openai" }],
    });
    expect(mocks.updateChat).not.toHaveBeenCalled();
  });

  it("sorts the All models catalog by price and provider", () => {
    mocks.renderSubContent = true;
    render(<ModelPicker />);

    const modelNames = [
      "GPT 5 Mini",
      "Gemini 2.5 Pro",
      "Gemini 2.5 Flash",
      "Claude Sonnet 4.5",
      "GPT 5",
    ];
    const modelOrder = Array.from(document.querySelectorAll("button"))
      .map((button) =>
        modelNames.find((name) =>
          Array.from(button.querySelectorAll("span")).some(
            (span) => span.textContent === name,
          ),
        ),
      )
      .filter((name): name is string => Boolean(name));

    expect(modelOrder).toEqual([
      "GPT 5",
      "GPT 5 Mini",
      "Gemini 2.5 Pro",
      "Gemini 2.5 Flash",
      "Claude Sonnet 4.5",
    ]);
  });

  it("keeps an unconfigured root free of unavailable shortcuts", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    render(<ModelPicker />);
    expect(screen.getByText("همهٔ مدل‌ها")).toBeTruthy();
    expect(document.querySelector("[data-model-provider]")).toBeNull();
    expect(screen.queryByRole("menuitemradio")).toBeNull();
  });

  it("does not add a retired balanced shortcut just because a gateway key exists", () => {
    render(<ModelPicker />);
    expect(screen.queryByText("Auto (balanced)")).toBeNull();
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="auto"][data-model-name="balanced"]',
      ),
    ).toBeNull();
  });

  it("lets non-Pro users select models from providers with their own key", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    mocks.settings.providerSettings.openrouter.apiKey.value = "openrouter-key";
    mocks.renderSubContent = true;

    render(<ModelPicker />);

    fireEvent.click(screen.getByText("Claude Sonnet 4.5").closest("button")!);

    expect(mocks.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedModel: expect.objectContaining({
          name: "anthropic/claude-sonnet-4.5",
          provider: "openrouter",
        }),
        recentModels: [
          {
            name: "anthropic/claude-sonnet-4.5",
            provider: "openrouter",
          },
        ],
      }),
    );
  });

  it("hides cloud models while settings and env vars are still loading", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    mocks.settingsLoading = true;
    mocks.renderSubContent = true;

    render(<ModelPicker />);

    expect(document.querySelector("[data-locked]")).toBeNull();
    expect(document.querySelector('[data-model-provider="openai"]')).toBeNull();
  });

  it("does not offer the retired unlock-all footer without a gateway connection", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    render(<ModelPicker />);
    expect(screen.queryByTestId("model-picker-unlock-all")).toBeNull();
    expect(mocks.openExternalUrl).not.toHaveBeenCalled();
  });

  it("hides the unlock-all footer for Pro users", () => {
    render(<ModelPicker />);

    expect(screen.queryByTestId("model-picker-unlock-all")).toBeNull();
    expect(document.querySelector("[data-locked]")).toBeNull();
  });

  it("shows a data-sharing disclosure on an available free OpenRouter recent using a saved key", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    mocks.settings.providerSettings.openrouter.apiKey.value = "key";
    mocks.settings.recentModels = [
      { provider: "openrouter", name: "openrouter/free" },
    ];
    render(<ModelPicker />);
    const row = document.querySelector<HTMLElement>(
      '[data-model-provider="openrouter"][data-model-name="openrouter/free"]',
    )!;
    expect(within(row).getByText("Data sharing")).toBeTruthy();
    expect(row.getAttribute("aria-label")).toContain("اشتراک‌گذاری داده");
  });

  it("shows a data-sharing disclosure on an available free OpenRouter recent using an environment key", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    mocks.envVars.OPENROUTER_API_KEY = "key";
    mocks.settings.recentModels = [
      { provider: "openrouter", name: "openrouter/free" },
    ];
    render(<ModelPicker />);
    const row = document.querySelector<HTMLElement>(
      '[data-model-provider="openrouter"][data-model-name="openrouter/free"]',
    )!;
    expect(within(row).getByText("Data sharing")).toBeTruthy();
    expect(row.getAttribute("aria-label")).toContain("اشتراک‌گذاری داده");
  });

  it("hides an unconfigured free OpenRouter recent instead of displaying a disclosure", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    mocks.settings.recentModels = [
      { provider: "openrouter", name: "openrouter/free" },
    ];
    render(<ModelPicker />);
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="openrouter"][data-model-name="openrouter/free"]',
      ),
    ).toBeNull();
    expect(screen.queryByText("Data sharing")).toBeNull();
  });

  it("does not add a free OpenRouter shortcut when only the provider is connected", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    mocks.settings.providerSettings.openrouter.apiKey.value = "key";
    render(<ModelPicker />);
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="openrouter"][data-model-name="openrouter/free"]',
      ),
    ).toBeNull();
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="auto"][data-model-name="free"]',
      ),
    ).toBeNull();
  });

  it("shows the free-model disclosure in both catalog and Recent", () => {
    mocks.settings.enablecharehPro = false;
    mocks.settings.providerSettings.auto.apiKey.value = "";
    mocks.settings.providerSettings.openrouter.apiKey.value = "key";
    mocks.settings.recentModels = [
      { provider: "openrouter", name: "openrouter/free" },
    ];
    mocks.renderSubContent = true;
    render(<ModelPicker />);
    const rows = document.querySelectorAll<HTMLElement>(
      '[data-model-provider="openrouter"][data-model-name="openrouter/free"]',
    );
    expect(rows).toHaveLength(2);
    for (const row of rows)
      expect(within(row).getByText("Data sharing")).toBeTruthy();
  });

  it("selects flat Pro models with their source provider", async () => {
    mocks.renderSubContent = true;
    render(<ModelPicker />);

    fireEvent.click(screen.getByText("GPT 5").closest("button")!);

    expect(mocks.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedModel: expect.objectContaining({
          name: "gpt-5",
          provider: "openai",
        }),
        recentModels: [{ name: "gpt-5", provider: "openai" }],
      }),
    );
    await waitFor(() => {
      expect(mocks.invalidateQueries).toHaveBeenCalledTimes(1);
    });
  });

  it("does not display a retired trial banner or synthesize a legacy free shortcut", () => {
    mocks.managedModesEnabled = true;
    render(<ModelPicker />);
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(2);
    expect(screen.queryByText(/Upgrade from چاره Pro trial/)).toBeNull();
    expect(
      document.querySelector<HTMLElement>(
        '[data-model-provider="auto"][data-model-name="free-pro"]',
      ),
    ).toBeNull();
  });

  it("does not select چاره Free when quota is exhausted", () => {
    mocks.configuredProviders = ["auto"];
    mocks.settings.recentModels = [{ provider: "auto", name: "free-pro" }];
    mocks.freeModelQuota.isQuotaExceeded = true;
    mocks.freeModelQuota.messagesRemaining = 0;
    mocks.freeModelQuota.quotaStatus = {
      messagesUsed: 5,
      messagesLimit: 5,
      messagesRemaining: 0,
      isQuotaExceeded: true,
      resetTime: new Date("2026-06-26T00:00:00Z").getTime(),
    };

    render(<ModelPicker />);

    fireEvent.click(screen.getByText("چاره Free").closest("button")!);

    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it("moves Build mode to Agent when selecting چاره Free", async () => {
    mocks.configuredProviders = ["auto"];
    mocks.settings.recentModels = [{ provider: "auto", name: "free-pro" }];
    render(<ModelPicker />);

    fireEvent.click(screen.getByText("چاره Free").closest("button")!);

    await waitFor(() => {
      expect(mocks.updateSettings).toHaveBeenCalledWith({
        selectedModel: expect.objectContaining({
          name: "free-pro",
          provider: "auto",
        }),
        selectedChatMode: "local-agent",
        defaultChatMode: "local-agent",
      });
    });
  });

  it("updates an established chat model and fallback mode atomically", async () => {
    mocks.configuredProviders = ["auto"];
    mocks.settings.recentModels = [{ provider: "auto", name: "free-pro" }];
    mocks.pathname = "/chat";
    mocks.search = { id: 42 };
    mocks.chat = {
      id: 42,
      messages: [{ id: 1 }],
      modelSelection: {
        provider: "openai",
        name: "gpt-5",
        effortLevel: "high",
      },
    };

    render(<ModelPicker />);
    fireEvent.click(screen.getByText("چاره Free").closest("button")!);

    await waitFor(() => {
      expect(mocks.setChatSelection).toHaveBeenCalledWith({
        chatMode: "local-agent",
        modelSelection: expect.objectContaining({
          name: "free-pro",
          provider: "auto",
        }),
      });
    });
    expect(mocks.setChatMode).not.toHaveBeenCalled();
    expect(mocks.setChatModelSelection).not.toHaveBeenCalled();
  });

  it("shows چاره Free quota as unavailable when the quota fetch fails", () => {
    mocks.configuredProviders = ["auto"];
    mocks.settings.recentModels = [{ provider: "auto", name: "free-pro" }];
    mocks.freeModelQuota.error = new Error("quota unavailable");
    mocks.freeModelQuota.quotaStatus = null;

    render(<ModelPicker />);

    expect(screen.getByText("Unavailable")).toBeTruthy();
    expect(screen.queryByText("10/10 left")).toBeNull();
  });
});
