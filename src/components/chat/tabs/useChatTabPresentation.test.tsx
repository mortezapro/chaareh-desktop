import { renderHook } from "@testing-library/react";
import { createStore } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useChatTabPresentation } from "./useChatTabPresentation";
import { chatInputValuesByIdAtom, selectedChatIdAtom } from "@/atoms/chatAtoms";
import { selectedFileAtom } from "@/atoms/viewAtoms";
import { selectedComponentsPreviewAtom } from "@/atoms/previewAtoms";
import type { ChatSummary } from "@/lib/schemas";
import type { ChatTabPresentationState } from "@/window_infrastructure/types";

const chat = (id: number): ChatSummary => ({
  id,
  appId: 10,
  title: `Chat ${id}`,
  createdAt: new Date(0),
  chatMode: null,
  isFavorite: false,
});
const presentation = (id: string): ChatTabPresentationState => ({
  draftInput: id,
  scrollTop: 0,
  selectedFile: null,
  editorCursor: null,
  stagedDiffFile: null,
  previewHistory: ["/"],
  previewHistoryPosition: 0,
  previewRouteSource: "app",
  previewMode: "preview",
  isPreviewOpen: true,
  isChatPanelHidden: false,
  terminalOpen: false,
  selectedComponents: [
    {
      id,
      name: id,
      relativePath: "src/App.tsx",
      lineNumber: 1,
      columnNumber: 1,
    },
  ],
});

function setup() {
  const store = createStore();
  store.set(selectedChatIdAtom, 1);
  store.set(
    chatInputValuesByIdAtom,
    new Map([
      [1, "first draft"],
      [2, "second draft"],
    ]),
  );
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  const viewport = document.createElement("div");
  viewport.dataset.testid = "messages-list";
  document.body.append(viewport);
  const previewIframeManager = {
    getSnapshot: vi.fn().mockReturnValue({
      history: ["/"],
      position: 0,
      currentUrlSource: "app",
    }),
    send: vi.fn(),
    hasTarget: vi.fn(() => true),
  };
  const subscribe = vi.fn().mockReturnValue(vi.fn());
  const chatsById = new Map(
    [chat(1), chat(2), chat(3)].map((item) => [item.id, item]),
  );
  const view = renderHook(
    ({ selectedChatId }) =>
      useChatTabPresentation({
        selectedChatId,
        store,
        previewIframeManager,
        chatsById,
        pathname: "/chat",
        router: { subscribe },
      }),
    { initialProps: { selectedChatId: 1 }, reactStrictMode: true },
  );
  const flushFrames = () => {
    let count = 0;
    while (frames.length) {
      if (++count > 500) throw new Error("Animation frames did not settle");
      frames.shift()!(0);
    }
  };
  return {
    ...view,
    store,
    previewIframeManager,
    subscribe,
    viewport,
    flushFrames,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document
    .querySelectorAll('[data-testid="messages-list"]')
    .forEach((element) => element.remove());
});

describe("chat tab presentation", () => {
  it("captures live UI only for the currently presented chat", () => {
    const { result, store, viewport } = setup();
    store.set(selectedFileAtom, { path: "src/First.tsx", line: 5 });
    viewport.scrollTop = 200;
    expect(result.current.capturePresentation(1, 10)).toMatchObject({
      draftInput: "first draft",
      scrollTop: 200,
      selectedFile: { path: "src/First.tsx", line: 5 },
    });
    expect(result.current.capturePresentation(2, 10)).toMatchObject({
      draftInput: "second draft",
      scrollTop: 0,
      selectedFile: null,
    });
  });

  it("prevents an older scheduled restore from replacing a newer chat's components", () => {
    const { result, store, previewIframeManager, flushFrames } = setup();
    result.current.restorePresentation(presentation("old"), 10, { chatId: 1 });
    store.set(selectedChatIdAtom, 3);
    result.current.restorePresentation(presentation("new"), 10, { chatId: 3 });
    flushFrames();
    expect(
      store.get(selectedComponentsPreviewAtom).map((component) => component.id),
    ).toEqual(["new"]);
    expect(
      previewIframeManager.send.mock.calls.filter(
        ([, event]) => event.type === "SELECTION_RESTORE_QUEUED",
      ),
    ).toHaveLength(1);
  });

  it("invalidates scheduled component restoration when the binding unmounts", () => {
    const { result, store, unmount, flushFrames } = setup();
    result.current.restorePresentation(presentation("stale"), 10, {
      chatId: 1,
    });
    unmount();
    flushFrames();
    expect(store.get(selectedComponentsPreviewAtom)).toEqual([]);
  });

  it("keeps the source snapshot captured before navigation instead of recapturing destination UI", () => {
    const { result, store, subscribe, rerender } = setup();
    store.set(selectedFileAtom, { path: "src/Source.tsx", line: 2 });
    const beforeNavigate = subscribe.mock.calls.at(-1)![1];
    beforeNavigate({
      fromLocation: { pathname: "/chat", search: { id: 1 } },
      toLocation: { pathname: "/chat", search: { id: 2 } },
    });
    store.set(selectedChatIdAtom, 2);
    store.set(selectedFileAtom, { path: "src/Destination.tsx", line: 8 });
    rerender({ selectedChatId: 2 });
    expect(
      result.current.presentationByChatIdRef.current.get(1)?.selectedFile,
    ).toEqual({ path: "src/Source.tsx", line: 2 });
  });
});
