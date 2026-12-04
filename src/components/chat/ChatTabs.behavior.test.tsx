import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { cloneElement, type ReactElement, type ReactNode } from "react";
import { createStore, Provider, useAtomValue } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatTabs } from "./ChatTabs";
import {
  attachmentsAtom,
  chatInputValuesByIdAtom,
  chatTabSessionStorageAtom,
  recentViewedChatIdsAtom,
  selectedChatIdAtom,
  sessionOpenedChatIdsAtom,
} from "@/atoms/chatAtoms";
import { selectedAppIdAtom } from "@/atoms/appAtoms";
import {
  configureChatTabWindowSession,
  getActiveStoredChatTab,
  adoptStoredChatTab,
  removeActiveStoredChatTab,
  markSourceChatTabRemoval,
} from "@/window_infrastructure/chat_tab_session_storage";
import { earlyChatTabRemovalEvents } from "@/app_wiring/early_renderer_events";
import type {
  ChatTabTransferPayload,
  TabInstanceId,
  WindowSessionId,
} from "@/window_infrastructure/types";

const mocks = vi.hoisted(() => ({
  chats: [1, 2, 3].map((id) => ({
    id,
    appId: 10,
    title: `Chat ${id}`,
    createdAt: new Date(0),
    chatMode: null,
    isFavorite: false,
  })),
  apps: [{ id: 10, name: "App" }],
  selectChat: vi.fn(),
  navigate: vi.fn(),
  showError: vi.fn(),
  adopt: vi.fn(),
  acknowledge: vi.fn(),
  reject: vi.fn(),
  confirmRemoval: vi.fn(),
  ownership: vi.fn(),
  begin: vi.fn(),
  preview: {
    getSnapshot: vi.fn(),
    hasTarget: vi.fn(() => true),
    send: vi.fn(),
  },
  router: {
    state: { location: { pathname: "/chat", href: "/chat?id=1" } },
    subscribe: vi.fn(() => vi.fn()),
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/useChats", () => ({
  useChats: () => ({ chats: mocks.chats, loading: false }),
}));
vi.mock("@/hooks/useLoadApps", () => ({
  useLoadApps: () => ({ apps: mocks.apps }),
}));
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({ settings: { enableMultiWindow: true } }),
}));
vi.mock("@/hooks/useSelectChat", () => ({
  useSelectChat: () => ({ selectChat: mocks.selectChat }),
}));
vi.mock("@/hooks/useReopenClosedTab", () => ({
  useReopenClosedTab: () => ({
    reopenClosedTab: vi.fn(),
    hasClosedTabs: false,
    lastClosedTab: null,
  }),
}));
vi.mock("@/hooks/useChatModeToggle", () => ({ useIsMac: () => false }));
vi.mock("@/chat_stream/ChatStreamProvider", () => ({
  useStreamFinished: () => undefined,
}));
vi.mock("@/hooks/useChatStream", () => ({
  useChatStreamState: () => undefined,
}));
vi.mock("@/preview_iframe/PreviewIframeProvider", () => ({
  usePreviewIframeManager: () => mocks.preview,
}));
vi.mock("@/components/AppAvatar", () => ({ AppAvatar: () => null }));
vi.mock("@/lib/toast", () => ({ showError: mocks.showError }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useRouter: () => mocks.router,
  useRouterState: ({
    select,
  }: {
    select: (state: typeof mocks.router.state) => unknown;
  }) => select(mocks.router.state),
}));
vi.mock("@/ipc/types", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/ipc/types")>();
  return {
    ...actual,
    ipc: {
      ...actual.ipc,
      windowInfrastructure: {
        ...actual.ipc.windowInfrastructure,
        adoptChatTabTransfer: mocks.adopt,
        acknowledgeChatTabTransfer: mocks.acknowledge,
        rejectChatTabTransfer: mocks.reject,
        confirmSourceChatTabRemoval: mocks.confirmRemoval,
        setChatTabOwnership: mocks.ownership,
        beginChatTabTransfer: mocks.begin,
      },
    },
  };
});
vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
  Tooltip: ({ children }: { children: ReactNode }) => children,
  TooltipTrigger: ({
    render: element,
    children,
  }: {
    render: ReactElement<{ children?: ReactNode }>;
    children: ReactNode;
  }) => cloneElement(element, {}, children),
  TooltipContent: () => null,
}));
vi.mock("@/components/ui/context-menu", () => ({
  ContextMenu: ({ children }: { children: ReactNode }) => children,
  ContextMenuTrigger: ({ children }: { children: ReactNode }) => children,
  ContextMenuContent: () => null,
  ContextMenuCheckboxItem: () => null,
  ContextMenuItem: () => null,
  ContextMenuSeparator: () => null,
  ContextMenuShortcut: () => null,
}));

const targetWindow = "10000000-0000-4000-8000-000000000001" as WindowSessionId;
const incomingTab = "20000000-0000-4000-8000-000000000002" as TabInstanceId;
function payload(): ChatTabTransferPayload {
  return {
    tabInstanceId: incomingTab,
    chatId: 2,
    appId: 10,
    presentation: {
      draftInput: "incoming draft",
      scrollTop: 0,
      selectedFile: null,
      editorCursor: null,
      stagedDiffFile: null,
      previewHistory: ["/incoming"],
      previewHistoryPosition: 0,
      previewRouteSource: "app",
      previewMode: "preview",
      isPreviewOpen: true,
      isChatPanelHidden: false,
      terminalOpen: true,
      selectedComponents: [],
    },
  };
}
function dataTransfer() {
  const values = new Map<string, string>();
  return {
    effectAllowed: "none",
    types: [] as string[],
    setData: (key: string, value: string) => values.set(key, value),
    getData: (key: string) => values.get(key) ?? "",
  };
}
function mount() {
  const store = createStore();
  store.set(chatTabSessionStorageAtom, {
    openChatIds: [1, 3],
    selectedChatId: 1,
    closedChatIds: [],
    updatedAt: 1,
  });
  store.set(selectedChatIdAtom, 1);
  store.set(selectedAppIdAtom, 10);
  store.set(chatInputValuesByIdAtom, new Map([[1, "original draft"]]));
  mocks.selectChat.mockImplementation(
    ({ chatId, appId }: { chatId: number; appId: number }) => {
      mocks.router.state.location = {
        pathname: "/chat",
        href: `/chat?id=${chatId}`,
      };
      store.set(selectedChatIdAtom, chatId);
      store.set(selectedAppIdAtom, appId);
    },
  );
  function Tabs() {
    return <ChatTabs selectedChatId={useAtomValue(selectedChatIdAtom)} />;
  }
  const view = render(
    <Provider store={store}>
      <Tabs />
    </Provider>,
  );
  async function drop() {
    const transfer = dataTransfer();
    transfer.setData(
      "application/x-chareh-chat-tab-transfer",
      JSON.stringify({
        transferId: "move",
        sourceWindowSessionId: "other-window",
      }),
    );
    await act(async () =>
      fireEvent.drop(screen.getByTestId("chat-tab-drop-zone"), {
        dataTransfer: transfer,
      }),
    );
  }
  return { store, view, drop };
}

describe("ChatTabs transfer behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    configureChatTabWindowSession(targetWindow, {
      mayMigrateLegacySession: false,
    });
    mocks.router.state.location = { pathname: "/chat", href: "/chat?id=1" };
    mocks.adopt.mockResolvedValue(payload());
    mocks.acknowledge.mockResolvedValue(undefined);
    mocks.reject.mockResolvedValue({ aborted: true });
    mocks.confirmRemoval.mockResolvedValue(undefined);
    mocks.ownership.mockResolvedValue(undefined);
    mocks.begin.mockResolvedValue(undefined);
    mocks.preview.getSnapshot.mockReturnValue({
      history: ["/"],
      position: 0,
      currentUrlSource: "app",
    });
  });

  it("persists the incoming draft and tab identity before acknowledging a transfer", async () => {
    const { store, drop } = mount();
    await drop();
    await waitFor(() =>
      expect(mocks.acknowledge).toHaveBeenCalledWith({ transferId: "move" }),
    );
    expect(store.get(chatInputValuesByIdAtom).get(2)).toBe("incoming draft");
    expect(getActiveStoredChatTab(2)?.tabInstanceId).toBe(incomingTab);
    expect(store.get(selectedChatIdAtom)).toBe(2);
    expect(mocks.reject).not.toHaveBeenCalled();
  });

  it("rolls back only the adopted tab without overwriting later navigation or drafts", async () => {
    let abort!: (value: { aborted: boolean }) => void;
    mocks.acknowledge.mockRejectedValue(new Error("ack failed"));
    mocks.reject.mockImplementation(
      () =>
        new Promise((resolve) => {
          abort = resolve;
        }),
    );
    const { store, drop } = mount();
    await drop();
    await waitFor(() => expect(mocks.reject).toHaveBeenCalled());
    act(() => {
      mocks.selectChat({ chatId: 3, appId: 10 });
      store.set(
        chatInputValuesByIdAtom,
        (current) => new Map([...current, [3, "later draft"]]),
      );
      abort({ aborted: true });
    });
    await waitFor(() => expect(getActiveStoredChatTab(2)).toBeUndefined());
    expect(store.get(selectedChatIdAtom)).toBe(3);
    expect(store.get(chatInputValuesByIdAtom).get(1)).toBe("original draft");
    expect(store.get(chatInputValuesByIdAtom).get(3)).toBe("later draft");
    expect(store.get(chatInputValuesByIdAtom).has(2)).toBe(false);
    expect(store.get(sessionOpenedChatIdsAtom).has(2)).toBe(false);
  });

  it("retains the adopted tab when main cannot confirm a safe rollback", async () => {
    mocks.acknowledge.mockRejectedValue(new Error("ack failed"));
    mocks.reject.mockResolvedValue({ aborted: false });
    const { store, drop } = mount();
    await drop();
    await waitFor(() => expect(mocks.showError).toHaveBeenCalled());
    expect(getActiveStoredChatTab(2)?.tabInstanceId).toBe(incomingTab);
    expect(store.get(chatInputValuesByIdAtom).get(2)).toBe("incoming draft");
  });

  it("does not remove a newer independent tab when a stale source-removal receipt arrives", async () => {
    const { store } = mount();
    const oldTab = getActiveStoredChatTab(1)!;
    const newerTab = "30000000-0000-4000-8000-000000000003" as TabInstanceId;
    removeActiveStoredChatTab(oldTab.tabInstanceId);
    adoptStoredChatTab({ chatId: 1, tabInstanceId: newerTab });
    await act(async () =>
      earlyChatTabRemovalEvents.emit({
        transferId: "stale",
        tabInstanceId: oldTab.tabInstanceId,
        chatId: 1,
      }),
    );
    await waitFor(() => expect(mocks.confirmRemoval).toHaveBeenCalled());
    expect(getActiveStoredChatTab(1)?.tabInstanceId).toBe(newerTab);
    expect(store.get(chatInputValuesByIdAtom).get(1)).toBe("original draft");
    expect(store.get(recentViewedChatIdsAtom)).toContain(1);
  });

  it("restores the source draft and storage if removal confirmation fails", async () => {
    const { store } = mount();
    const tab = getActiveStoredChatTab(1)!;
    mocks.confirmRemoval.mockRejectedValue(new Error("confirmation failed"));
    await act(async () =>
      earlyChatTabRemovalEvents.emit({
        transferId: "remove",
        tabInstanceId: tab.tabInstanceId,
        chatId: 1,
      }),
    );
    await waitFor(() => expect(mocks.showError).toHaveBeenCalled());
    expect(store.get(chatInputValuesByIdAtom).get(1)).toBe("original draft");
    expect(store.get(recentViewedChatIdsAtom)).toContain(1);
    expect(getActiveStoredChatTab(1)?.tabInstanceId).toBe(tab.tabInstanceId);
  });

  it("keeps local dragging available but blocks cross-window transfer with attachments", () => {
    const { store } = mount();
    act(() =>
      store.set(attachmentsAtom, [
        { file: new File(["draft"], "draft.txt"), type: "chat-context" },
      ]),
    );
    const transfer = dataTransfer();
    fireEvent.dragStart(screen.getByTestId("chat-tab-1"), {
      dataTransfer: transfer,
    });
    expect(transfer.getData("text/plain")).toBe("1");
    expect(mocks.begin).not.toHaveBeenCalled();
    expect(mocks.showError).toHaveBeenCalledWith("moveTabAttachmentsBlocked");
  });

  it("restores the prior selected chat after main confirms rollback is safe", async () => {
    mocks.acknowledge.mockRejectedValue(new Error("ack failed"));
    const { store, drop } = mount();
    await drop();
    await waitFor(() => expect(getActiveStoredChatTab(2)).toBeUndefined());
    expect(store.get(selectedChatIdAtom)).toBe(1);
    expect(store.get(chatInputValuesByIdAtom).get(1)).toBe("original draft");
    expect(store.get(chatInputValuesByIdAtom).has(2)).toBe(false);
  });

  it("retains the destination when a durable source receipt proves the transfer already completed", async () => {
    mocks.acknowledge.mockImplementation(async () => {
      markSourceChatTabRemoval("move", incomingTab);
      throw new Error("ack receipt lost");
    });
    const { store, drop } = mount();
    await drop();
    await waitFor(() => expect(mocks.acknowledge).toHaveBeenCalled());
    expect(getActiveStoredChatTab(2)?.tabInstanceId).toBe(incomingTab);
    expect(store.get(chatInputValuesByIdAtom).get(2)).toBe("incoming draft");
    expect(mocks.reject).not.toHaveBeenCalled();
    expect(mocks.showError).not.toHaveBeenCalled();
  });

  it("sends the source's stable identity and draft without removing its local tab at drag start", () => {
    const { store } = mount();
    const source = getActiveStoredChatTab(1)!;
    const transfer = dataTransfer();
    fireEvent.dragStart(screen.getByTestId("chat-tab-1"), {
      dataTransfer: transfer,
    });
    expect(mocks.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          tabInstanceId: source.tabInstanceId,
          chatId: 1,
          presentation: expect.objectContaining({
            draftInput: "original draft",
          }),
        }),
      }),
    );
    expect(
      JSON.parse(transfer.getData("application/x-chareh-chat-tab-transfer")),
    ).toMatchObject({ sourceWindowSessionId: targetWindow });
    expect(getActiveStoredChatTab(1)?.tabInstanceId).toBe(source.tabInstanceId);
    expect(store.get(chatInputValuesByIdAtom).get(1)).toBe("original draft");
  });
});
