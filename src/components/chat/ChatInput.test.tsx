import { act, fireEvent, render, screen } from "@testing-library/react";
import { cloneElement, type ReactElement, type ReactNode } from "react";
import { createStore, Provider } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChatInput } from "./ChatInput";
import {
  attachmentsAtom,
  chatInputValuesByIdAtom,
  type QueuedMessageItem,
} from "@/atoms/chatAtoms";
import {
  chatAnnotationsAtom,
  type ChatAnnotation,
} from "@/atoms/chatAnnotationAtoms";
import { selectedAppIdAtom } from "@/atoms/appAtoms";
import { selectedComponentsPreviewAtom } from "@/atoms/previewAtoms";
import type { FileAttachment } from "@/ipc/types";
import type { StreamRequest } from "@/chat_stream/renderer_facade";
import { MAX_CHAT_PROMPT_CHARS } from "@/shared/chatAttachmentLimits";
import { dismissedImageGenerationJobIdsAtom } from "@/atoms/imageGenerationAtoms";

const mocks = vi.hoisted(() => ({
  streamMessage: vi.fn<(request: StreamRequest) => Promise<boolean>>(),
  queueMessage: vi.fn(),
  updateQueuedMessage: vi.fn(),
  removeQueuedMessage: vi.fn(),
  reorderQueuedMessages: vi.fn(),
  cancelStream: vi.fn(),
  clearPauseOnly: vi.fn(),
  setError: vi.fn(),
  previewEvent: vi.fn(),
  capture: vi.fn(),
  showError: vi.fn(),
  isStreaming: false,
  isPaused: false,
  queuedMessages: [] as QueuedMessageItem[],
  provider: "openai",
  storedChatMode: null as null | "plan",
  isChatModeLoading: false,
  imageJobs: [] as {
    id: string;
    status: string;
    targetAppId: number;
    result?: { fileName: string };
  }[],
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({ settings: { autoExpandPreviewPanel: false } }),
}));
vi.mock("@/hooks/useChatMessages", () => ({ useChatMessages: () => [] }));
vi.mock("@/hooks/useChatMode", () => ({
  useChatMode: () => ({
    chat: { appId: 1 },
    selectedMode: "local-agent",
    storedChatMode: mocks.storedChatMode,
    selectedModel: { provider: mocks.provider, name: "model" },
    isLoading: mocks.isChatModeLoading,
    setChatMode: vi.fn(),
  }),
}));
vi.mock("@/hooks/useStreamChat", () => ({
  useStreamChat: () => ({
    ...mocks,
    isCancellationSettling: false,
    error: null,
    pauseQueue: vi.fn(),
    resumeQueue: vi.fn(),
  }),
}));
vi.mock("@/hooks/useProposal", () => ({
  useProposal: () => ({
    proposalResult: null,
    isLoading: false,
    error: null,
    refreshProposal: vi.fn(),
  }),
}));
vi.mock("@/hooks/useRunApp", () => ({
  useRunApp: () => ({ refreshAppIframe: vi.fn(), restartApp: vi.fn() }),
}));
vi.mock("@/hooks/useVersions", () => ({
  useVersions: () => ({ refreshVersions: vi.fn() }),
}));
vi.mock("@/hooks/useChats", () => ({
  useChats: () => ({ invalidateChats: vi.fn() }),
}));
vi.mock("@/hooks/useChatModeToggle", () => ({
  useChatModeToggle: () => undefined,
}));
vi.mock("@/hooks/useUserBudgetInfo", () => ({
  useUserBudgetInfo: () => ({ userBudget: null }),
}));
vi.mock("@/hooks/useVoiceToText", () => ({
  useVoiceToText: () => ({
    isRecording: false,
    isTranscribing: false,
    toggleRecording: vi.fn(),
  }),
}));
vi.mock("@/hooks/useCountTokens", () => ({
  useCountTokens: () => ({ result: null }),
}));
vi.mock("@/hooks/useOpenPreviewIfSetupRequired", () => ({
  useOpenPreviewIfSetupRequired: () => vi.fn(),
}));
vi.mock("@/preview_iframe/usePreviewIframe", () => ({
  useSendPreviewIframeEvent: () => mocks.previewEvent,
}));
vi.mock("@/user_input/hooks", () => ({ usePendingToolConsents: () => [] }));
vi.mock("@/user_input/read_model", () => ({
  getUserInputReadModel: () => ({ respond: vi.fn() }),
}));
vi.mock("@/image_generation/hooks", () => ({
  useChatImageGenerationJobs: () => mocks.imageJobs,
}));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ navigate: vi.fn() }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("posthog-js/react", () => ({
  usePostHog: () => ({ capture: mocks.capture }),
}));
vi.mock("@/lib/toast", () => ({
  showError: mocks.showError,
  showWarning: vi.fn(),
  showExtraFilesToast: vi.fn(),
}));
vi.mock("@/components/ui/tooltip", () => ({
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
vi.mock("./LexicalChatInput", () => ({
  LexicalChatInput: ({
    value,
    onChange,
    onSubmit,
  }: {
    value: string;
    onChange: (text: string) => void;
    onSubmit: () => Promise<void>;
  }) => (
    <textarea
      aria-label="Draft"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") void onSubmit();
      }}
    />
  ),
}));
vi.mock("./QueuedMessagesList", () => ({
  QueuedMessagesList: ({
    messages,
    onEdit,
    onDelete,
  }: {
    messages: QueuedMessageItem[];
    onEdit: (id: string) => void;
    onDelete: (id: string) => void;
  }) => (
    <>
      {messages.map((message) => (
        <div key={message.id}>
          <button onClick={() => onEdit(message.id)}>Edit {message.id}</button>
          <button onClick={() => onDelete(message.id)}>
            Delete {message.id}
          </button>
        </div>
      ))}
    </>
  ),
}));

function annotation(id: string, createdAt = 1): ChatAnnotation {
  return {
    id,
    chatId: 1,
    messageId: 5,
    selectedText: "quote",
    comment: id,
    createdAt,
    startOffset: 0,
    selectionLength: 5,
  };
}
function attachment(name: string): FileAttachment {
  return {
    file: new File([name], name, { type: "text/plain" }),
    type: "chat-context",
  };
}
function mount(strictMode = false) {
  const store = createStore();
  store.set(selectedAppIdAtom, 1);
  store.set(chatInputValuesByIdAtom, new Map([[1, "original draft"]]));
  const view = render(
    <Provider store={store}>
      <ChatInput chatId={1} />
    </Provider>,
    { reactStrictMode: strictMode },
  );
  const draft = () => store.get(chatInputValuesByIdAtom).get(1);
  const submit = async () => {
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText("Draft"), { key: "Enter" });
    });
  };
  return { store, view, draft, submit };
}

describe("ChatInput submission contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.streamMessage.mockResolvedValue(true);
    mocks.queueMessage.mockReturnValue(true);
    mocks.isStreaming = false;
    mocks.isPaused = false;
    mocks.queuedMessages = [];
    mocks.provider = "openai";
    mocks.storedChatMode = null;
    mocks.isChatModeLoading = false;
    mocks.imageJobs = [];
  });

  it("keeps the submitted draft until acceptance and blocks a second pending submit", async () => {
    const { draft, submit } = mount();
    await submit();
    await submit();
    expect(draft()).toBe("original draft");
    expect(mocks.streamMessage).toHaveBeenCalledOnce();
    act(() => mocks.streamMessage.mock.calls[0][0].onAccepted?.());
    expect(draft()).toBe("");
  });

  it("clears only the accepted snapshot while preserving later text, files, and component selections", async () => {
    const { store, draft, submit } = mount();
    const first = attachment("first.txt"),
      later = attachment("later.txt");
    const selected = {
      id: "first",
      name: "First",
      relativePath: "src/App.tsx",
      lineNumber: 1,
      columnNumber: 1,
    };
    act(() => {
      store.set(attachmentsAtom, [first]);
      store.set(selectedComponentsPreviewAtom, [selected]);
    });
    await submit();
    act(() => {
      store.set(chatInputValuesByIdAtom, new Map([[1, "later draft"]]));
      store.set(attachmentsAtom, [first, later]);
      store.set(selectedComponentsPreviewAtom, [{ ...selected, id: "later" }]);
      mocks.streamMessage.mock.calls[0][0].onAccepted?.();
    });
    expect(draft()).toBe("later draft");
    expect(store.get(attachmentsAtom)).toEqual([later]);
    expect(store.get(selectedComponentsPreviewAtom)[0].id).toBe("later");
  });

  it("restores rejected annotations exactly once without losing newer comments or another chat", async () => {
    const { store, draft, submit } = mount();
    const submitted = annotation("submitted"),
      newer = annotation("newer", 2),
      otherChat = { ...annotation("other"), chatId: 2 };
    act(() =>
      store.set(
        chatAnnotationsAtom,
        new Map([
          [1, [submitted]],
          [2, [otherChat]],
        ]),
      ),
    );
    await submit();
    expect(store.get(chatAnnotationsAtom).has(1)).toBe(false);
    act(() => {
      store.set(
        chatAnnotationsAtom,
        new Map([
          [1, [newer]],
          [2, [otherChat]],
        ]),
      );
      const request = mocks.streamMessage.mock.calls[0][0];
      void request.onAcceptanceRejected?.("rejected");
      request.onSettled?.({ success: false });
    });
    expect(store.get(chatAnnotationsAtom).get(1)).toEqual([submitted, newer]);
    expect(store.get(chatAnnotationsAtom).get(2)).toEqual([otherChat]);
    expect(draft()).toBe("original draft");
  });

  it("clears queued-on-settlement payloads once and preserves a newer draft on duplicate receipts", async () => {
    const { store, draft, submit } = mount();
    await submit();
    const request = mocks.streamMessage.mock.calls[0][0];
    act(() => request.onSettled?.({ success: true, queued: true }));
    expect(draft()).toBe("");
    act(() => {
      store.set(chatInputValuesByIdAtom, new Map([[1, "new draft"]]));
      request.onAccepted?.();
    });
    expect(draft()).toBe("new draft");
  });

  it.each([true, false])(
    "clears a streaming draft only when queue admission succeeds (%s)",
    async (queued) => {
      mocks.isStreaming = true;
      mocks.queueMessage.mockReturnValue(queued);
      const { store, draft, submit } = mount();
      const file = attachment("queue.txt");
      act(() => store.set(attachmentsAtom, [file]));
      await submit();
      expect(mocks.queueMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt: "original draft",
          attachments: [file],
        }),
      );
      expect(mocks.streamMessage).not.toHaveBeenCalled();
      expect(draft()).toBe(queued ? "" : "original draft");
      expect(store.get(attachmentsAtom)).toEqual(queued ? [] : [file]);
    },
  );

  it("autosaves the first queued edit before restoring the next item's extras", async () => {
    const file = attachment("queued.txt");
    mocks.queuedMessages = [
      { id: "one", prompt: "one", attachments: [file] },
      { id: "two", prompt: "two" },
    ];
    const { store, draft, submit } = mount();
    fireEvent.click(screen.getByText("Edit one"));
    fireEvent.change(screen.getByLabelText("Draft"), {
      target: { value: "edited one" },
    });
    fireEvent.click(screen.getByText("Edit two"));
    expect(mocks.updateQueuedMessage).toHaveBeenCalledWith("one", {
      prompt: "edited one",
      attachments: [file],
      selectedComponents: [],
    });
    expect(draft()).toBe("two");
    expect(store.get(attachmentsAtom)).toEqual([]);
    await submit();
    expect(mocks.updateQueuedMessage).toHaveBeenLastCalledWith("two", {
      prompt: "two",
      attachments: [],
      selectedComponents: [],
    });
    expect(draft()).toBe("");
    expect(mocks.streamMessage).not.toHaveBeenCalled();
  });

  it("keeps oversized text and attachments without dispatching", async () => {
    const { store, draft, submit } = mount();
    const oversized = "a".repeat(MAX_CHAT_PROMPT_CHARS + 1);
    const file = attachment("keep.txt");
    act(() => store.set(attachmentsAtom, [file]));
    act(() => store.set(chatInputValuesByIdAtom, new Map([[1, oversized]])));
    await submit();
    expect(mocks.showError).toHaveBeenCalled();
    expect(mocks.streamMessage).not.toHaveBeenCalled();
    expect(draft()).toBe(oversized);
    expect(store.get(attachmentsAtom)).toEqual([file]);
  });

  it("keeps unsupported managed attachments and annotations in the composer", async () => {
    mocks.provider = "chareh-managed";
    const { store, draft, submit } = mount();
    const file: FileAttachment = {
      file: new File(["pdf"], "reference.pdf", { type: "application/pdf" }),
      type: "chat-context",
    };
    const comment = annotation("keep comment");
    act(() => {
      store.set(attachmentsAtom, [file]);
      store.set(chatAnnotationsAtom, new Map([[1, [comment]]]));
    });
    await submit();
    expect(mocks.showError).toHaveBeenCalledWith(
      "taskExperience.attachmentUnsupported",
    );
    expect(mocks.streamMessage).not.toHaveBeenCalled();
    expect(draft()).toBe("original draft");
    expect(store.get(attachmentsAtom)).toEqual([file]);
    expect(store.get(chatAnnotationsAtom).get(1)).toEqual([comment]);
  });

  it("forwards an implicit mode as null even when chat mode is loading", async () => {
    mocks.storedChatMode = "plan";
    mocks.isChatModeLoading = true;
    const { submit } = mount();
    await submit();
    expect(mocks.streamMessage.mock.calls[0][0].requestedChatMode).toBeNull();
  });

  it("dismisses only submitted successful image jobs for the selected app", async () => {
    mocks.imageJobs = [
      {
        id: "submitted",
        status: "success",
        targetAppId: 1,
        result: { fileName: "one.png" },
      },
      {
        id: "other-app",
        status: "success",
        targetAppId: 2,
        result: { fileName: "other.png" },
      },
      { id: "pending", status: "pending", targetAppId: 1 },
    ];
    const { store, view, submit } = mount();
    await submit();
    expect(mocks.streamMessage.mock.calls[0][0].prompt).toBe(
      "original draft @media:one.png",
    );
    mocks.imageJobs = [
      ...mocks.imageJobs,
      {
        id: "later",
        status: "success",
        targetAppId: 1,
        result: { fileName: "later.png" },
      },
    ];
    view.rerender(
      <Provider store={store}>
        <ChatInput chatId={1} />
      </Provider>,
    );
    act(() => mocks.streamMessage.mock.calls[0][0].onAccepted?.());
    expect([...store.get(dismissedImageGenerationJobIdsAtom)]).toEqual([
      "submitted",
    ]);
  });

  it("preserves rejected attachments and selected components", async () => {
    const { store, submit } = mount();
    const file = attachment("keep.txt");
    const component = {
      id: "keep",
      name: "Keep",
      relativePath: "src/App.tsx",
      lineNumber: 1,
      columnNumber: 1,
    };
    act(() => {
      store.set(attachmentsAtom, [file]);
      store.set(selectedComponentsPreviewAtom, [component]);
    });
    await submit();
    act(() =>
      mocks.streamMessage.mock.calls[0][0].onSettled?.({ success: false }),
    );
    expect(store.get(attachmentsAtom)).toEqual([file]);
    expect(store.get(selectedComponentsPreviewAtom)).toEqual([component]);
    expect(mocks.previewEvent).not.toHaveBeenCalled();
  });

  it("clears matching component selections only after durable acceptance", async () => {
    const { store, submit } = mount();
    const component = {
      id: "selected",
      name: "Selected",
      relativePath: "src/App.tsx",
      lineNumber: 1,
      columnNumber: 1,
    };
    act(() => store.set(selectedComponentsPreviewAtom, [component]));
    await submit();
    expect(store.get(selectedComponentsPreviewAtom)).toEqual([component]);
    act(() => mocks.streamMessage.mock.calls[0][0].onAccepted?.());
    expect(store.get(selectedComponentsPreviewAtom)).toEqual([]);
    expect(mocks.previewEvent).toHaveBeenCalledWith({
      type: "PICKER_DEACTIVATED",
    });
  });

  it("stops once while preserving the actor-owned queued messages", () => {
    mocks.isStreaming = true;
    mocks.isPaused = true;
    mocks.queuedMessages = [{ id: "queued", prompt: "queued" }];
    const { draft } = mount();
    fireEvent.click(screen.getByText("Edit queued"));
    fireEvent.click(screen.getByRole("button", { name: "cancelGeneration" }));
    fireEvent.click(screen.getByRole("button", { name: "stoppingGeneration" }));
    expect(mocks.cancelStream).toHaveBeenCalledOnce();
    expect(mocks.removeQueuedMessage).not.toHaveBeenCalled();
    expect(mocks.queuedMessages).toEqual([{ id: "queued", prompt: "queued" }]);
    expect(draft()).toBe("");
  });

  it("discards editing extras on unmount without deleting the queued message", () => {
    const file = attachment("queued.txt");
    mocks.queuedMessages = [
      { id: "queued", prompt: "queued", attachments: [file] },
    ];
    const { store, view } = mount();
    fireEvent.click(screen.getByText("Edit queued"));
    expect(store.get(attachmentsAtom)).toEqual([file]);
    view.unmount();
    expect(store.get(attachmentsAtom)).toEqual([]);
    expect(mocks.removeQueuedMessage).not.toHaveBeenCalled();
  });

  it("submits annotation-only payloads and does not restore accepted comments on a later failed settlement", async () => {
    const { store, submit } = mount(true);
    act(() => {
      store.set(chatInputValuesByIdAtom, new Map([[1, ""]]));
      store.set(
        chatAnnotationsAtom,
        new Map([[1, [annotation("only comment")]]]),
      );
    });
    await submit();
    const request = mocks.streamMessage.mock.calls[0][0];
    expect(request.prompt).toContain("only comment");
    act(() => {
      request.onAccepted?.();
      request.onSettled?.({ success: false });
    });
    expect(store.get(chatAnnotationsAtom).has(1)).toBe(false);
  });

  it("leaves editing mode when its message is dequeued by the actor", () => {
    const file = attachment("queued.txt");
    mocks.queuedMessages = [
      { id: "queued", prompt: "queued", attachments: [file] },
    ];
    const { store, view, draft } = mount();
    fireEvent.click(screen.getByText("Edit queued"));
    mocks.queuedMessages = [];
    view.rerender(
      <Provider store={store}>
        <ChatInput chatId={1} />
      </Provider>,
    );
    expect(draft()).toBe("");
    expect(store.get(attachmentsAtom)).toEqual([]);
    expect(mocks.removeQueuedMessage).not.toHaveBeenCalled();
  });
});

vi.mock("../ChatInputControls", () => ({ ChatInputControls: () => null }));
vi.mock("./TokenBar", () => ({ TokenBar: () => null }));
vi.mock("./AgentConsentBanner", () => ({ AgentConsentBanner: () => null }));
vi.mock("./CancellationBanner", () => ({ CancellationBanner: () => null }));
vi.mock("./TodoList", () => ({ TodoList: () => null }));
vi.mock("./QuestionnaireInput", () => ({ QuestionnaireInput: () => null }));
vi.mock("./TestAssertionsInput", () => ({ TestAssertionsInput: () => null }));
vi.mock("./SelectedComponentDisplay", () => ({
  SelectedComponentsDisplay: () => null,
}));
vi.mock("./AuxiliaryActionsMenu", () => ({ AuxiliaryActionsMenu: () => null }));
vi.mock("./ChatImageGenerationStrip", () => ({
  ChatImageGenerationStrip: () => null,
}));
vi.mock("@/components/ImageGeneratorDialog", () => ({
  ImageGeneratorDialog: () => null,
}));
vi.mock("@/components/preview_panel/VisualEditingChangesDialog", () => ({
  VisualEditingChangesDialog: () => null,
}));
vi.mock("./ChatAnnotationsTray", () => ({ ChatAnnotationsTray: () => null }));
vi.mock("./ReferencedAppsBar", () => ({ ReferencedAppsBar: () => null }));
vi.mock("./AttachmentsList", () => ({ AttachmentsList: () => null }));
vi.mock("./DragDropOverlay", () => ({ DragDropOverlay: () => null }));
vi.mock("./FileAttachmentTypeDialog", () => ({
  FileAttachmentTypeDialog: () => null,
}));
vi.mock("./ChatErrorBox", () => ({ ChatErrorBox: () => null }));
