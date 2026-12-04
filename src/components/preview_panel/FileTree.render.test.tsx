import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { selectedFileAtom } from "@/atoms/viewAtoms";
import { editorTabsByAppAtom } from "@/atoms/editorWorkspaceAtoms";
import { FileTree } from "./FileTree";
const changes = vi.hoisted(() => ({
  git: [] as { path: string; status: string }[],
  unsaved: new Set<string>(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/hooks/useSearchAppFiles", () => ({
  useSearchAppFiles: () => ({
    results: [],
    loading: false,
    error: null,
  }),
}));

vi.mock("@/hooks/useUncommittedFiles", () => ({
  useUncommittedFiles: () => ({ uncommittedFiles: changes.git }),
}));

vi.mock("@/hooks/useUnsavedFiles", () => ({
  useUnsavedFiles: () => changes.unsaved,
}));

describe("FileTree", () => {
  beforeEach(() => {
    changes.git = [];
    changes.unsaved = new Set();
  });

  it("shows open files only in the project tree without a duplicate open-files section", () => {
    const store = createStore();
    const tabs = [{ path: "src/App.tsx", pinned: true }];
    store.set(editorTabsByAppAtom, new Map([[1, tabs]]));
    store.set(selectedFileAtom, { path: "src/App.tsx" });
    render(
      <Provider store={store}>
        <FileTree appId={1} files={["src/App.tsx"]} />
      </Provider>,
    );
    expect(screen.queryByText("فایل‌های باز")).toBeNull();
    expect(screen.queryByRole("button", { name: "src/App.tsx" })).toBeNull();
    expect(screen.getAllByText("App.tsx")).toHaveLength(1);
    expect(store.get(editorTabsByAppAtom).get(1)).toEqual(tabs);
  });

  it("filters paths by name and expands matching nested files", () => {
    render(
      <Provider store={createStore()}>
        <FileTree
          appId={1}
          files={["src/components/Button.tsx", "src/App.tsx"]}
        />
      </Provider>,
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Filter files by name" }),
      { target: { value: "BUTTON" } },
    );
    expect(screen.getByText("Button.tsx")).toBeTruthy();
    expect(screen.queryByText("App.tsx")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse all folders" }),
    );
    expect(screen.queryByText("Button.tsx")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand all folders" }));
    expect(screen.getByText("Button.tsx")).toBeTruthy();
  });

  it("filters Git and unsaved changes, then reveals the active unchanged file", () => {
    changes.git = [{ path: "src/changed.ts", status: "modified" }];
    changes.unsaved = new Set(["src/dirty.ts"]);
    const store = createStore();
    store.set(selectedFileAtom, { path: "src/clean.ts" });
    render(
      <Provider store={store}>
        <FileTree
          appId={1}
          files={["src/changed.ts", "src/dirty.ts", "src/clean.ts"]}
        />
      </Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Changed files only" }));
    expect(screen.getByText("changed.ts")).toBeTruthy();
    expect(screen.getByText("dirty.ts")).toBeTruthy();
    expect(screen.queryByText("clean.ts")).toBeNull();
    fireEvent.change(
      screen.getByRole("textbox", { name: "Filter files by name" }),
      { target: { value: "missing" } },
    );
    expect(
      screen.getByText("No changed files match the current filters."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reveal active file" }));
    expect(screen.getByText("clean.ts")).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Changed files only" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });
  it("renders folders collapsed by default", () => {
    render(
      <Provider>
        <FileTree
          appId={1}
          files={["src/components/Button.tsx", "src/App.tsx"]}
        />
      </Provider>,
    );

    const srcDirectory = screen.getByTestId("file-tree-dir");
    expect(srcDirectory.closest(".file-tree")?.getAttribute("dir")).toBe("ltr");
    expect(srcDirectory.getAttribute("data-path")).toBe("src");
    expect(srcDirectory.getAttribute("aria-expanded")).toBe("false");
    expect(srcDirectory.getAttribute("tabindex")).toBe("0");
    expect(screen.queryByText("components")).toBeNull();
    expect(screen.queryByText("App.tsx")).toBeNull();

    fireEvent.keyDown(srcDirectory, { key: "Enter" });

    expect(srcDirectory.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("components")).not.toBeNull();
    expect(screen.getByText("App.tsx")).not.toBeNull();
    expect(screen.queryByText("Button.tsx")).toBeNull();

    fireEvent.keyDown(srcDirectory, { key: " " });
    expect(srcDirectory.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("App.tsx")).toBeNull();
  });

  it("scopes expansion by app and preserves it across remounts", () => {
    const store = createStore();
    const files = ["src/App.tsx"];
    const view = render(
      <Provider store={store}>
        <FileTree appId={1} files={files} />
      </Provider>,
    );

    fireEvent.click(screen.getByTestId("file-tree-dir"));
    expect(screen.getByText("App.tsx")).not.toBeNull();

    view.rerender(
      <Provider store={store}>
        <FileTree appId={2} files={files} />
      </Provider>,
    );
    expect(screen.queryByText("App.tsx")).toBeNull();

    view.unmount();
    render(
      <Provider store={store}>
        <FileTree appId={1} files={files} />
      </Provider>,
    );
    expect(screen.getByText("App.tsx")).not.toBeNull();
  });

  it("reveals and identifies a file selected outside the tree", async () => {
    const store = createStore();
    store.set(selectedFileAtom, { path: "src/components/Button.tsx" });

    render(
      <Provider store={store}>
        <FileTree appId={1} files={["src/components/Button.tsx"]} />
      </Provider>,
    );

    await waitFor(() => expect(screen.getByText("Button.tsx")).not.toBeNull());
    expect(
      screen.getByTestId("file-tree-file").getAttribute("aria-current"),
    ).toBe("page");
  });
});
