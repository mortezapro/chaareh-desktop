import { act, fireEvent, render, screen } from "@testing-library/react";
import { cloneElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomeChatInput } from "./HomeChatInput";

const mocks = vi.hoisted(() => ({
  apps: [{ id: 1, name: "Existing" }],
  appsLoading: false,
  setInputValue: vi.fn(),
  setSelectedApp: vi.fn(),
  selectedApp: null as null | { id: number; name: string },
  transcription: null as null | ((text: string) => void),
}));

vi.mock("jotai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("jotai")>()),
  useAtom: (atom: { debugLabel?: string }) =>
    atom.debugLabel === "homeSelectedAppAtom"
      ? [mocks.selectedApp, mocks.setSelectedApp]
      : ["Build a notes app", mocks.setInputValue],
}));

vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({
    settings: {
      enablecharehPro: true,
    },
  }),
}));
vi.mock("@/hooks/useStreamChat", () => ({
  useStreamChat: () => ({ isStreaming: false }),
}));
vi.mock("@/hooks/useChatModeToggle", () => ({
  useChatModeToggle: () => undefined,
}));
vi.mock("@/hooks/useUserBudgetInfo", () => ({
  useUserBudgetInfo: () => ({ userBudget: { budget: 1 } }),
}));
vi.mock("@/hooks/useTypingPlaceholder", () => ({
  useTypingPlaceholder: () => "something",
}));
vi.mock("@/hooks/useLoadApps", () => ({
  useLoadApps: () => ({
    apps: mocks.apps,
    loading: mocks.appsLoading,
  }),
}));
vi.mock("@/hooks/useAttachments", () => ({
  useAttachments: () => ({
    attachments: [],
    isDraggingOver: false,
    pendingFiles: null,
    handleFileSelect: vi.fn(),
    removeAttachment: vi.fn(),
    handleDragOver: vi.fn(),
    handleDragLeave: vi.fn(),
    handleDrop: vi.fn(),
    handlePaste: vi.fn(),
    confirmPendingFiles: vi.fn(),
    cancelPendingFiles: vi.fn(),
  }),
}));
vi.mock("@/hooks/useVoiceToText", () => ({
  useVoiceToText: ({
    onTranscription,
  }: {
    onTranscription: (text: string) => void;
  }) => {
    mocks.transcription = onTranscription;
    return {
      isRecording: false,
      isTranscribing: false,
      toggleRecording: vi.fn(),
    };
  },
}));
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({
    render: trigger,
    children,
  }: {
    render: ReactElement;
    children: ReactNode;
  }) => cloneElement(trigger, {}, children),
  TooltipContent: () => null,
}));
vi.mock("./AttachmentsList", () => ({
  AttachmentsList: () => <button type="button">Remove attachment</button>,
}));
vi.mock("./DragDropOverlay", () => ({ DragDropOverlay: () => null }));
vi.mock("./FileAttachmentTypeDialog", () => ({
  FileAttachmentTypeDialog: () => null,
}));
vi.mock("./LexicalChatInput", () => ({
  LexicalChatInput: ({ disabled }: { disabled: boolean }) => (
    <button type="button" disabled={disabled}>
      Editor
    </button>
  ),
}));
vi.mock("../ChatInputControls", () => ({
  ChatInputControls: () => <button type="button">Change mode</button>,
}));
vi.mock("./AuxiliaryActionsMenu", () => ({
  AuxiliaryActionsMenu: ({
    additionalItems,
    submenuSide,
  }: {
    additionalItems?: ReactNode;
    submenuSide?: "left" | "right";
  }) => (
    <div data-submenu-side={submenuSide}>
      <button type="button">More actions</button>
      {additionalItems}
    </div>
  ),
}));
vi.mock("./HomePlanModeMenuItem", () => ({
  HomePlanModeMenuItem: () => <span>حالت برنامه‌ریزی</span>,
}));
vi.mock("../AppSearchDialog", () => ({ AppSearchDialog: () => null }));
vi.mock("@/pages/home", () => ({}));
vi.mock("@/ipc/types", () => ({
  ipc: { system: { openExternalUrl: vi.fn() } },
}));

describe("HomeChatInput", () => {
  it("places the plus menu opposite the send action and puts planning inside that menu", () => {
    render(<HomeChatInput onSubmit={vi.fn()} />);
    const menu = screen.getByRole("button", { name: "More actions" });
    expect(menu.closest(".desktop-composer-controls")).not.toBeNull();
    expect(menu.closest(".desktop-composer-actions")).toBeNull();
    expect(menu.parentElement?.getAttribute("data-submenu-side")).toBe("left");
    expect(
      menu.parentElement?.contains(screen.getByText("حالت برنامه‌ریزی")),
    ).toBe(true);
  });
  beforeEach(() => {
    mocks.apps = [{ id: 1, name: "Existing" }];
    mocks.appsLoading = false;
    mocks.setInputValue.mockReset();
    mocks.setSelectedApp.mockReset();
    mocks.selectedApp = null;
    mocks.transcription = null;
  });

  it("makes the entire snapshotted composer inert", () => {
    render(<HomeChatInput onSubmit={vi.fn()} disabled />);

    const composer = screen
      .getByTestId("home-chat-input-container")
      .querySelector('[aria-disabled="true"]');
    expect(composer?.hasAttribute("inert")).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Editor" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "تبدیل گفتار به متن",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("home-app-selector") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      composer?.contains(screen.getByRole("button", { name: "Change mode" })),
    ).toBe(true);
    expect(
      composer?.contains(screen.getByRole("button", { name: "More actions" })),
    ).toBe(true);
  });

  it("ignores a transcription that completes after the payload is locked", () => {
    render(<HomeChatInput onSubmit={vi.fn()} disabled />);

    act(() => mocks.transcription?.("late transcript"));

    expect(mocks.setInputValue).not.toHaveBeenCalled();
  });

  it("submits the prompt from the toolbar send action", async () => {
    const onSubmit = vi.fn(() => true);
    render(<HomeChatInput onSubmit={onSubmit} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    });

    expect(onSubmit).toHaveBeenCalledWith({
      attachments: [],
      selectedApp: undefined,
    });
  });

  it("clears the selected project with a separate keyboard-accessible button", () => {
    mocks.selectedApp = mocks.apps[0];
    render(<HomeChatInput onSubmit={vi.fn()} />);
    const clearButton = screen.getByTestId("home-app-selector-clear");
    expect(screen.getByTestId("home-app-selector").contains(clearButton)).toBe(
      false,
    );
    fireEvent.click(clearButton);
    expect(mocks.setSelectedApp).toHaveBeenCalledWith(null);
  });

  it("shows the app selector only when the loaded list contains an app", () => {
    mocks.appsLoading = true;
    const view = render(<HomeChatInput onSubmit={vi.fn()} />);

    expect(screen.queryByTestId("home-app-selector")).toBeNull();

    mocks.appsLoading = false;
    view.rerender(<HomeChatInput onSubmit={vi.fn()} />);
    expect(screen.getByTestId("home-app-selector")).toBeTruthy();

    mocks.apps = [];
    view.rerender(<HomeChatInput onSubmit={vi.fn()} />);
    expect(screen.queryByTestId("home-app-selector")).toBeNull();
  });
});
