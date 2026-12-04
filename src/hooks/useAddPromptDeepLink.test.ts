import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useAddPromptDeepLink } from "./useAddPromptDeepLink";

const link = vi.hoisted(() => ({
  lastDeepLink: {
    type: "add-prompt",
    timestamp: 1,
    payload: { title: "عنوان", description: "", content: "متن" },
  },
  clearLastDeepLink: vi.fn(),
}));

vi.mock("@/contexts/DeepLinkContext", () => ({ useDeepLink: () => link }));
vi.mock("@/lib/toast", () => ({ showInfo: vi.fn() }));

it("keeps a prompt link pending until the prompts panel can open it", () => {
  const { result, rerender } = renderHook(
    ({ enabled }) => useAddPromptDeepLink(enabled),
    { initialProps: { enabled: false } },
  );
  expect(result.current.dialogOpen).toBe(false);
  expect(link.clearLastDeepLink).not.toHaveBeenCalled();

  rerender({ enabled: true });

  expect(result.current.dialogOpen).toBe(true);
  expect(result.current.prefillData).toEqual(link.lastDeepLink.payload);
  expect(link.clearLastDeepLink).toHaveBeenCalledOnce();
});
