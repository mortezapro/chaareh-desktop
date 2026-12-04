import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  act,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BudgetPreviewControls } from "./BudgetPreviewControls";

const mocks = vi.hoisted(() => ({ preview: vi.fn() }));
vi.mock("@/ipc/types/managed_ai", () => ({
  managedAIClient: { preview: mocks.preview },
}));
const fixture = {
  unit: "credits",
  teamId: null,
  fundingKind: "paid",
  asOf: "2026-10-23T12:00:00Z",
  availableMicrocredits: "9007199254740993",
  reservedMicrocredits: "0",
  authorizedMicrocredits: "9007199254740993",
  estimatedMinMicrocredits: "1",
  estimatedMaxMicrocredits: "100000000",
  maxSpendMicrocredits: "100000000",
  warningPolicy: { version: "budget_preview_v1", percent: 80 },
  warnings: ["balance_pressure"],
};
function Harness({ prompt }: { prompt: string }) {
  const [approvalKey, setApprovalKey] = useState("");
  return (
    <>
      <BudgetPreviewControls
        previewKey={prompt}
        prompt={prompt}
        conversationId=""
        funding={{ maxSpendMicrocredits: "100000000" }}
        busy={false}
        approvalKey={approvalKey}
        setApprovalKey={setApprovalKey}
      />
      <output>{approvalKey}</output>
    </>
  );
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("requires explicit preview and approval, invalidates on edit and ignores a delayed old response", async () => {
  let resolveOld!: (value: unknown) => void;
  mocks.preview
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    )
    .mockResolvedValue(fixture);
  const client = new QueryClient();
  const tree = (prompt: string) => (
    <QueryClientProvider client={client}>
      <Harness prompt={prompt} />
    </QueryClientProvider>
  );
  const view = render(tree("old"));
  expect(mocks.preview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
  view.rerender(tree("new"));
  await act(async () => resolveOld(fixture));
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button"));
  const checkbox = await screen.findByRole("checkbox");
  expect((checkbox as HTMLInputElement).checked).toBe(false);
  expect(screen.getByText(/9,007,199,254.740993/)).toBeTruthy();
  fireEvent.click(checkbox);
  expect(view.container.querySelector("output")?.textContent).toBe("new");
  view.rerender(tree("changed"));
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(view.container.querySelector("output")?.textContent).toBe("");
  expect(mocks.preview.mock.calls[1][0].start.teamId).toBeNull();
});

it("does not format raw-token funding as credit estimates", async () => {
  mocks.preview.mockResolvedValue({
    ...fixture,
    unit: "raw_tokens",
    fundingKind: "welcome",
    estimatedMinMicrocredits: null,
    estimatedMaxMicrocredits: null,
    maxSpendMicrocredits: null,
    warnings: [],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness prompt="welcome" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button"));
  await screen.findByRole("checkbox");
  expect(
    screen.getByText(/سقف و تخمین اعتباری برای آن اعمال نمی‌شود/),
  ).toBeTruthy();
  expect(screen.queryByText(/برآورد فراخوانی بعدی/)).toBeNull();
});
