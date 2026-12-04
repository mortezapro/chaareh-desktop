import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserSettingsSchema } from "@/lib/schemas";
import { useModelPickerSelection } from "./useModelPickerSelection";

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));
vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));

describe("model selection persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  function setup() {
    const options = {
      settings: UserSettingsSchema.parse({
        selectedModel: { provider: "openai", name: "old" },
        providerSettings: {},
        selectedTemplateId: "react",
        enableAutoUpdate: true,
      }),
      selectedMode: "local-agent" as const,
      chatId: 42,
      chatLoading: false,
      establishedChat: true,
      recentModels: [],
      setChatSelection: vi.fn().mockResolvedValue(undefined),
      updateSettings: vi.fn().mockResolvedValue(undefined),
    };
    return options;
  }
  const model = { provider: "openai", name: "new" };

  it("does not save global preferences or invalidate tokens when the chat write fails", async () => {
    const options = setup();
    options.setChatSelection.mockRejectedValue(new Error("chat write failed"));
    const { result } = renderHook(() => useModelPickerSelection(options));
    await expect(result.current({ model })).rejects.toThrow(
      "chat write failed",
    );
    expect(options.updateSettings).not.toHaveBeenCalled();
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });

  it("waits for chat acceptance before persisting preferences", async () => {
    const options = setup();
    let accept!: () => void;
    options.setChatSelection.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          accept = resolve;
        }),
    );
    const { result } = renderHook(() => useModelPickerSelection(options));
    const pending = result.current({ model });
    expect(options.updateSettings).not.toHaveBeenCalled();
    accept();
    await pending;
    expect(options.updateSettings).toHaveBeenCalledWith({
      recentModels: [model],
    });
    expect(mocks.invalidateQueries).toHaveBeenCalledOnce();
  });

  it("does not write while the active chat is still loading", async () => {
    const options = { ...setup(), chatLoading: true };
    const { result } = renderHook(() => useModelPickerSelection(options));
    await result.current({ model });
    expect(options.setChatSelection).not.toHaveBeenCalled();
    expect(options.updateSettings).not.toHaveBeenCalled();
  });
});
