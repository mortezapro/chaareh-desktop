import { fireEvent, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { ipc } from "@/ipc/types";
import { FileHistory } from "./FileHistory";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ i18n: { language: "en" }, t: (key: string) => key }),
}));
vi.mock("@/ipc/types", () => ({
  ipc: {
    app: {
      listFileHistory: vi.fn(async () => [{ id: "version1", createdAt: 1000 }]),
      readFileHistory: vi.fn(async () => "old contents"),
    },
  },
}));

describe("FileHistory", () => {
  beforeEach(() => {
    vi.mocked(ipc.app.listFileHistory).mockResolvedValue([
      { id: "version1", createdAt: 1000 },
    ]);
    vi.mocked(ipc.app.readFileHistory).mockResolvedValue("old contents");
  });
  afterEach(cleanup);

  function openHistory() {
    const restore = vi.fn();
    const view = render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <FileHistory appId={1} filePath="src/a.ts" onRestore={restore} />
      </QueryClientProvider>,
    );
    fireEvent.click(view.getByRole("button", { name: "Local file history" }));
    return { view, restore };
  }

  it("keeps long content in its scroll area and allows wrapping", async () => {
    const content = "x".repeat(10000) + "\n" + "line\n".repeat(500);
    vi.mocked(ipc.app.readFileHistory).mockResolvedValue(content);
    const { view } = openHistory();
    const scroll = await view.findByTestId("history-code-scroll");
    expect(scroll.className).toContain("overflow-auto");
    expect(scroll.querySelector("code")?.textContent).toBe(content);
    const wrap = view.getByRole("button", { name: "Wrap long lines" });
    fireEvent.click(wrap);
    expect(wrap.getAttribute("aria-pressed")).toBe("true");
    expect(scroll.querySelector("pre")?.className).toContain(
      "whitespace-pre-wrap",
    );
  });

  it("shows an empty state and prevents restoring when there are no versions", async () => {
    vi.mocked(ipc.app.listFileHistory).mockResolvedValue([]);
    const { view } = openHistory();
    await view.findByText("No version to preview");
    expect(
      (
        view.getByRole("button", {
          name: "Restore into editor",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("allows retrying a failed preview without restoring stale contents", async () => {
    vi.mocked(ipc.app.readFileHistory).mockRejectedValueOnce(
      new Error("unavailable"),
    );
    const { view, restore } = openHistory();
    await view.findByRole("alert");
    expect(
      (
        view.getByRole("button", {
          name: "Restore into editor",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    await view.findByText("old contents");
    expect(restore).not.toHaveBeenCalled();
  });
  it("previews a selected version and restores it only on explicit action", async () => {
    const restore = vi.fn();
    const view = render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <FileHistory appId={1} filePath="src/a.ts" onRestore={restore} />
      </QueryClientProvider>,
    );
    fireEvent.click(view.getByRole("button", { name: "Local file history" }));
    const date = new Date(1000).toLocaleString("en");
    fireEvent.click(await view.findByRole("button", { name: date }));
    await view.findByText("old contents");
    expect(restore).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Restore into editor" }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith("old contents"));
  });
});
