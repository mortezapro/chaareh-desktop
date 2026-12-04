import { fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { ChatHeader } from "./ChatHeader";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => (key === "versionHistory" ? "تاریخچهٔ نسخه‌ها" : key),
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ navigate: vi.fn() }),
}));
vi.mock("@/hooks/useSelectChat", () => ({
  useSelectChat: () => ({ selectChat: vi.fn() }),
}));
vi.mock("@/hooks/useChats", () => ({
  useChats: () => ({ invalidateChats: vi.fn() }),
}));
vi.mock("@/hooks/useStreamChat", () => ({
  useStreamChat: () => ({ isStreaming: false }),
}));
vi.mock("@/hooks/useCurrentBranch", () => ({
  useCurrentBranch: () => ({
    branchInfo: { branch: "main" },
    refetchBranchInfo: vi.fn(),
  }),
}));
vi.mock("@/hooks/useVersionPreview", () => ({
  useVersionPreview: () => ({
    state: { type: "closed" },
    projection: {},
    send: vi.fn(),
  }),
}));
vi.mock("@/hooks/useRenameBranch", () => ({
  useRenameBranch: () => ({ renameBranch: vi.fn() }),
}));
vi.mock("./UncommittedFilesBanner", () => ({
  UncommittedFilesBanner: () => <button aria-label="Changed files">2</button>,
}));

describe("ChatHeader version history", () => {
  it("uses an accessible icon-only history toggle and reflects whether history is open", () => {
    const onVersionClick = vi.fn();
    const store = createStore();
    const header = (isVersionPaneOpen: boolean) => (
      <Provider store={store}>
        <ChatHeader
          isVersionPaneOpen={isVersionPaneOpen}
          isPreviewOpen={true}
          onTogglePreview={vi.fn()}
          onVersionClick={onVersionClick}
        />
      </Provider>
    );
    const { rerender } = render(header(false));
    const changes = screen.getByRole("button", { name: "Changed files" });
    expect(changes.previousElementSibling?.querySelector("svg")).not.toBeNull();
    const history = screen.getByRole("button", { name: "تاریخچهٔ نسخه‌ها" });
    expect(history.textContent).toBe("");
    expect(history.querySelector("svg")).not.toBeNull();
    expect(history.querySelector("button")).toBeNull();
    expect(history.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(history);
    expect(onVersionClick).toHaveBeenCalledOnce();
    rerender(header(true));
    expect(history.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "Changed files" })).toBeNull();
  });
});
