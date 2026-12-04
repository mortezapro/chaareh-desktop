import { useEffect, useRef } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { editorCursorAtom } from "@/atoms/viewAtoms";
import { FileEditor } from "./FileEditor";

const mocks = vi.hoisted(() => {
  let blurListener: (() => void) | undefined;
  let cursorListener:
    | ((event: { position: { lineNumber: number; column: number } }) => void)
    | undefined;
  const editor = {
    focus: vi.fn(),
    trigger: vi.fn(),
    getModel: vi.fn(() => ({
      isDisposed: () => false,
      dispose: vi.fn(),
      getLineCount: () => 100,
    })),
    getPosition: vi.fn(() => null),
    setPosition: vi.fn(),
    revealPositionInCenter: vi.fn(),
    revealLineInCenter: vi.fn(),
    onDidChangeCursorPosition: vi.fn(
      (
        listener: (event: {
          position: { lineNumber: number; column: number };
        }) => void,
      ) => {
        cursorListener = listener;
        return { dispose: vi.fn() };
      },
    ),
    onDidBlurEditorText: vi.fn((listener: () => void) => {
      blurListener = listener;
      return { dispose: vi.fn() };
    }),
  };
  return {
    editor,
    save: vi.fn(),
    emitBlur() {
      blurListener?.();
    },
    emitCursor(lineNumber: number, column: number) {
      cursorListener?.({ position: { lineNumber, column } });
    },
  };
});

vi.mock("@monaco-editor/react", () => ({
  default: ({
    onMount,
    onChange,
  }: {
    onMount: (editor: typeof mocks.editor) => void;
    onChange: (value: string) => void;
  }) => {
    const mounted = useRef(false);
    useEffect(() => {
      if (mounted.current) return;
      mounted.current = true;
      onMount(mocks.editor);
    }, [onMount]);
    return (
      <textarea
        data-testid="monaco-editor"
        onChange={(event) => onChange(event.target.value)}
      />
    );
  },
}));

vi.mock("@/ipc/types", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/ipc/types")>();
  return {
    ...original,
    ipc: {
      ...original.ipc,
      app: { ...original.ipc.app, editAppFile: mocks.save },
    },
  };
});

vi.mock("@/hooks/useLoadAppFile", () => ({
  useLoadAppFile: () => ({
    content: "const value = 1;",
    loading: false,
    error: null,
  }),
}));

vi.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ theme: "light", isDarkMode: false }),
}));

describe("FileEditor cursor persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.save.mockReset();
    mocks.save.mockResolvedValue({});
  });

  it("saves edits blurred while the preceding save is still pending", async () => {
    let finishFirstSave!: (value: {}) => void;
    mocks.save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirstSave = resolve;
        }),
    );
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <Provider store={createStore()}>
          <FileEditor appId={1} filePath="src/pending-save.ts" />
        </Provider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(mocks.editor.onDidBlurEditorText).toHaveBeenCalled(),
    );
    fireEvent.change(view.getByTestId("monaco-editor"), {
      target: { value: "first edit" },
    });
    act(() => mocks.emitBlur());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    fireEvent.change(view.getByTestId("monaco-editor"), {
      target: { value: "latest edit" },
    });
    act(() => mocks.emitBlur());
    expect(mocks.save).toHaveBeenCalledTimes(1);
    await act(async () => finishFirstSave({}));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save).toHaveBeenLastCalledWith({
      appId: 1,
      filePath: "src/pending-save.ts",
      content: "latest edit",
    });
  });

  it("runs toolbar commands on this editor instance", async () => {
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <Provider store={createStore()}>
          <FileEditor appId={1} filePath="src/file.ts" />
        </Provider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(mocks.editor.onDidChangeCursorPosition).toHaveBeenCalled(),
    );
    fireEvent.click(view.getByRole("button", { name: "Find in file" }));
    expect(mocks.editor.focus).toHaveBeenCalled();
    expect(mocks.editor.trigger).toHaveBeenCalledWith(
      "editor-toolbar",
      "actions.find",
      null,
    );
  });

  it("writes cursor movement against the latest file props", async () => {
    const store = createStore();
    const queryClient = new QueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <Provider store={store}>
          <FileEditor appId={1} filePath="src/first.ts" persistCursor />
        </Provider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(mocks.editor.onDidChangeCursorPosition).toHaveBeenCalled(),
    );
    expect(
      view.getByTestId("monaco-editor").closest('[dir="ltr"]'),
    ).not.toBeNull();

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <Provider store={store}>
          <FileEditor appId={2} filePath="src/second.ts" persistCursor />
        </Provider>
      </QueryClientProvider>,
    );
    mocks.emitCursor(12, 4);

    expect(store.get(editorCursorAtom)).toEqual({
      appId: 2,
      path: "src/second.ts",
      lineNumber: 12,
      column: 4,
    });
  });

  it("does not let an initial line overwrite a matching restored cursor", async () => {
    const store = createStore();
    store.set(editorCursorAtom, {
      appId: 1,
      path: "src/file.ts",
      lineNumber: 22,
      column: 7,
    });

    render(
      <QueryClientProvider client={new QueryClient()}>
        <Provider store={store}>
          <FileEditor
            appId={1}
            filePath="src/file.ts"
            initialLine={5}
            persistCursor
          />
        </Provider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(mocks.editor.setPosition).toHaveBeenCalledWith({
        lineNumber: 22,
        column: 7,
      }),
    );
    expect(mocks.editor.setPosition).not.toHaveBeenCalledWith({
      lineNumber: 5,
      column: 1,
    });
  });

  it("honors a later line target in the same file", async () => {
    const store = createStore();
    store.set(editorCursorAtom, {
      appId: 1,
      path: "src/file.ts",
      lineNumber: 22,
      column: 7,
    });
    const queryClient = new QueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <Provider store={store}>
          <FileEditor
            appId={1}
            filePath="src/file.ts"
            initialLine={5}
            persistCursor
          />
        </Provider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(mocks.editor.setPosition).toHaveBeenCalledWith({
        lineNumber: 22,
        column: 7,
      }),
    );

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <Provider store={store}>
          <FileEditor
            appId={1}
            filePath="src/file.ts"
            initialLine={18}
            persistCursor
          />
        </Provider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(mocks.editor.setPosition).toHaveBeenCalledWith({
        lineNumber: 18,
        column: 1,
      }),
    );
  });
});
