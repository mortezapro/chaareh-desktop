import faErrors from "@/i18n/locales/fa/errors.json";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TaskExperiencePanel } from "./TaskExperiencePanel";
import english from "@/i18n/locales/en/chat.json";
const mocks = vi.hoisted(() => ({
  snapshot: vi.fn(),
  approve: vi.fn(),
  reestimate: vi.fn(),
  setCap: vi.fn(),
  increaseCap: vi.fn(),
  extendTokenBudget: vi.fn(),
  recover: vi.fn(),
  cancelRecovery: vi.fn(),
  memory: vi.fn(),
  forget: vi.fn(),
  streamMessage: vi.fn(),
  cancelStream: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock("@/ipc/types/task_experience", () => ({ taskExperienceClient: mocks }));
vi.mock("@/ipc/types/managed_ai", () => ({
  managedAIClient: { cancel: mocks.cancel },
}));
vi.mock("@/hooks/useStreamChat", () => ({
  useStreamChat: () => ({
    streamMessage: mocks.streamMessage,
    cancelStream: mocks.cancelStream,
  }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, args?: Record<string, unknown>) => {
      let value: unknown = english;
      for (const part of key.split("."))
        value = (value as Record<string, unknown>)?.[part];
      return typeof value === "string"
        ? value.replace(/\{\{(\w+)\}\}/g, (_, name) =>
            String(args?.[name] ?? ""),
          )
        : key;
    },
    i18n: { language: "en" },
  }),
}));
const run = {
  id: "22222222-2222-4222-8222-222222222222",
  conversationId: "11111111-1111-4111-8111-111111111111",
  status: "awaiting_tool_results",
  unit: "credits",
  maxSpendMicrocredits: "100000000",
  usedMicrocredits: "1000000",
  reservedMicrocredits: "2000000",
};
const base = {
  observation: {
    phase: "checking",
    updatedAt: "2026-10-23T12:00:00Z",
    tool: "run_tests",
    completedTools: 3,
  },
  run: null,
  relatedRuns: [],
  recoverable: false,
  pendingStart: false,
  cap: "100000000",
  approval: null,
};
let cache: QueryClient;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.snapshot.mockResolvedValue(base);
  mocks.memory.mockResolvedValue({ revision: 0, decisions: [] });
  mocks.streamMessage.mockResolvedValue(true);
  cache = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});
afterEach(() => {
  cleanup();
  cache.clear();
});
function mount(isStreaming = false, expanded = true, onRetry?: () => void) {
  const result = render(
    <QueryClientProvider client={cache}>
      <TaskExperiencePanel
        chatId={42}
        isStreaming={isStreaming}
        onRetry={onRetry}
      />
    </QueryClientProvider>,
  );
  if (expanded)
    fireEvent.click(
      screen.getByRole("button", { name: english.taskExperience.title }),
    );
  return result;
}
it("keeps cost controls collapsed until the user opens the compact status", async () => {
  mount(false, false);
  const toggle = screen.getByRole("button", {
    name: english.taskExperience.title,
  });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("button", { name: "Project memory" })).toBeNull();
  fireEvent.click(toggle);
  expect(
    await screen.findByRole("button", { name: "Project memory" }),
  ).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.queryByRole("button", { name: "Project memory" })).toBeNull();
});

it("does not append credit usage or unlimited allowance reports to chat details", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    run: { ...run, status: "completed", maxSpendMicrocredits: null },
    relatedRuns: [
      {
        ...run,
        id: "33333333-3333-4333-8333-333333333333",
        status: "completed",
        maxSpendMicrocredits: null,
      },
    ],
  });
  mount();
  await screen.findByRole("button", { name: "Project memory" });
  expect(
    screen.queryByText(new RegExp(english.taskExperience.spent)),
  ).toBeNull();
  expect(
    screen.queryByText(new RegExp(english.taskExperience.reserved)),
  ).toBeNull();
  expect(
    screen.queryByText(new RegExp(english.taskExperience.additionalRun)),
  ).toBeNull();
});
it("keeps resume and retry in the collapsed control bar", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    run: { ...run, status: "interrupted" },
  });
  const retry = vi.fn();
  cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={cache}>
      <TaskExperiencePanel chatId={7} isStreaming={false} onRetry={retry} />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByRole("button", { name: english.taskExperience.resume }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: english.taskExperience.title }),
  ).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(
    screen.getByRole("button", { name: english.taskExperience.retryStatus }),
  );
  expect(retry).toHaveBeenCalledOnce();
});
it("keeps retry unavailable during a stream while details are collapsed", () => {
  mount(true, false, vi.fn());
  expect(
    screen.getByRole("button", { name: english.taskExperience.title }),
  ).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.queryByRole("button", { name: english.taskExperience.retryStatus }),
  ).toBeNull();
});
it("extends a paused token budget from the collapsed resume control", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    run: { ...run, status: "budget_paused", errorCode: "task_budget_limit" },
    recoverable: true,
  });
  mount(false, false);
  fireEvent.click(
    await screen.findByRole("button", { name: english.taskExperience.resume }),
  );
  await waitFor(() => expect(mocks.extendTokenBudget).toHaveBeenCalledOnce());
  expect(mocks.extendTokenBudget).toHaveBeenCalledWith(
    expect.objectContaining({ runId: run.id }),
  );
  await waitFor(() => expect(mocks.recover).toHaveBeenCalledOnce());
  await waitFor(() => expect(mocks.streamMessage).toHaveBeenCalledOnce());
});
it("shows confirmed tool activity without claiming verification success", async () => {
  mount(true);
  expect(await screen.findByText(/Running checks/)).toBeTruthy();
  expect(screen.queryByText("run_tests")).toBeNull();
  expect(screen.getByText(/3 operations confirmed/)).toBeTruthy();
  expect(screen.queryByText("Verified")).toBeNull();
});
it("offers a working retry when the task status cannot be loaded", async () => {
  mocks.snapshot
    .mockRejectedValueOnce(new Error("Connection interrupted"))
    .mockResolvedValue(base);
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() => expect(mocks.snapshot).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
it("approves the exact estimate from inside the chat", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    approval: {
      id: "33333333-3333-4333-8333-333333333333",
      preview: {
        unit: "credits",
        teamId: null,
        estimatedMinMicrocredits: "1000000",
        estimatedMaxMicrocredits: "2000000",
        maxSpendMicrocredits: "100000000",
        authorizedMicrocredits: "100000000",
        warnings: [],
      },
    },
  });
  mount(true);
  expect(await screen.findByText("Review cost before running")).toBeTruthy();
  expect(screen.getByText("Estimated next model call")).toBeTruthy();
  expect(screen.getByText("1–2")).toBeTruthy();
  expect(screen.getByText(/not a quote for the whole task/)).toBeTruthy();
  expect(mocks.approve).not.toHaveBeenCalled();
  fireEvent.click(
    await screen.findByRole("button", { name: "Approve and run" }),
  );
  await waitFor(() =>
    expect(mocks.approve).toHaveBeenCalledWith({
      chatId: 42,
      approvalId: "33333333-3333-4333-8333-333333333333",
      approved: true,
    }),
  );
});
it("allows cancelling the estimate without starting or resuming work", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    approval: {
      id: "33333333-3333-4333-8333-333333333333",
      preview: {
        unit: "credits",
        teamId: null,
        estimatedMinMicrocredits: "1000000",
        estimatedMaxMicrocredits: "2000000",
        maxSpendMicrocredits: "100000000",
        authorizedMicrocredits: "100000000",
        warnings: [],
      },
    },
  });
  mount(true);
  await screen.findByText("Review cost before running");
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() =>
    expect(mocks.approve).toHaveBeenCalledWith({
      chatId: 42,
      approvalId: "33333333-3333-4333-8333-333333333333",
      approved: false,
    }),
  );
  expect(mocks.streamMessage).not.toHaveBeenCalled();
  expect(mocks.recover).not.toHaveBeenCalled();
});
it("cannot approve when the credit cost is unknown", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    approval: {
      id: "33333333-3333-4333-8333-333333333333",
      preview: {
        unit: "credits",
        teamId: null,
        estimatedMinMicrocredits: null,
        estimatedMaxMicrocredits: null,
        maxSpendMicrocredits: "100000000",
        authorizedMicrocredits: "100000000",
        warnings: [],
      },
    },
  });
  mount(true);
  expect(
    await screen.findByRole("button", { name: "Approve and run" }),
  ).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "cost estimate is unavailable",
  );
  expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
});
it("identifies a legacy team token allowance without inventing a credit price", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    approval: {
      id: "33333333-3333-4333-8333-333333333333",
      preview: {
        unit: "raw_tokens",
        fundingKind: "paid",
        teamId: "22222222-2222-4222-8222-222222222222",
        estimatedMinMicrocredits: null,
        estimatedMaxMicrocredits: null,
        maxSpendMicrocredits: null,
        authorizedMicrocredits: null,
        warnings: [],
      },
    },
  });
  mount(true);
  expect(await screen.findByText(/Team account/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Approve and run" })).toBeEnabled();
  expect(screen.queryByLabelText("Adjust this run’s spending cap")).toBeNull();
});
it("requires a refreshed estimate after changing the budget and preserves the approval identity", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    approval: {
      id: "33333333-3333-4333-8333-333333333333",
      preview: {
        unit: "credits",
        teamId: null,
        estimatedMinMicrocredits: "1000000",
        estimatedMaxMicrocredits: "2000000",
        maxSpendMicrocredits: "100000000",
        authorizedMicrocredits: "100000000",
        warnings: [],
      },
    },
  });
  mount(true);
  const field = await screen.findByLabelText("Adjust this run’s spending cap");
  fireEvent.change(field, { target: { value: "۲۵٫۵" } });
  expect(
    screen.getByRole("button", { name: "Approve and run" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Update estimate" }));
  await waitFor(() =>
    expect(mocks.reestimate).toHaveBeenCalledWith({
      chatId: 42,
      approvalId: "33333333-3333-4333-8333-333333333333",
      cap: "25500000",
    }),
  );
  expect(mocks.approve).not.toHaveBeenCalled();
});
it("shows an expired review without allowing approval", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    approval: {
      id: "33333333-3333-4333-8333-333333333333",
      expiresAt: "2001-01-01T00:00:00Z",
      preview: {
        unit: "credits",
        teamId: null,
        estimatedMinMicrocredits: "1000000",
        estimatedMaxMicrocredits: "2000000",
        maxSpendMicrocredits: "100000000",
        authorizedMicrocredits: "100000000",
        warnings: [],
      },
    },
  });
  mount(true);
  expect(
    await screen.findByRole("button", { name: "Approve and run" }),
  ).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("expired");
});
it("blocks execution when the cap cannot cover the lower estimate", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    approval: {
      id: "33333333-3333-4333-8333-333333333333",
      preview: {
        unit: "credits",
        teamId: null,
        estimatedMinMicrocredits: "2000000",
        estimatedMaxMicrocredits: "3000000",
        maxSpendMicrocredits: "1000000",
        authorizedMicrocredits: "100000000",
        warnings: [],
      },
    },
  });
  mount(true);
  expect(
    await screen.findByRole("button", { name: "Approve and run" }),
  ).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("Raise the cap");
});
it("raises the paused run's cap without choosing a different wallet or starting another run", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    run: { ...run, status: "budget_paused" },
  });
  mount(true);
  fireEvent.change(await screen.findByLabelText("Spending cap (credits)"), {
    target: { value: "200" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Increase run cap" }));
  await waitFor(() =>
    expect(mocks.increaseCap).toHaveBeenCalledWith({
      chatId: 42,
      runId: run.id,
      cap: "200000000",
      idempotencyKey: expect.any(String),
    }),
  );
  expect(mocks.streamMessage).not.toHaveBeenCalled();
  expect(mocks.setCap).not.toHaveBeenCalled();
});
it("routes a paused auxiliary model run to its own cap while retaining the main task", async () => {
  const auxiliary = {
    ...run,
    id: "44444444-4444-4444-8444-444444444444",
    status: "budget_paused",
  };
  mocks.snapshot.mockResolvedValue({ ...base, run, relatedRuns: [auxiliary] });
  mount(true);
  fireEvent.change(await screen.findByLabelText("Spending cap (credits)"), {
    target: { value: "200" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Increase run cap" }));
  await waitFor(() =>
    expect(mocks.increaseCap).toHaveBeenCalledWith(
      expect.objectContaining({ runId: auxiliary.id }),
    ),
  );
});
it("resumes in the original chat without redo and clears the recovery marker if admission fails", async () => {
  mocks.snapshot.mockResolvedValue({ ...base, run, recoverable: true });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Resume task" }));
  await waitFor(() => expect(mocks.streamMessage).toHaveBeenCalled());
  expect(mocks.recover).toHaveBeenCalledWith({ chatId: 42, runId: run.id });
  const input = mocks.streamMessage.mock.calls[0][0];
  expect(input.chatId).toBe(42);
  expect(input.redo).toBeUndefined();
  input.onAcceptanceRejected();
  expect(mocks.cancelRecovery).toHaveBeenCalledWith({ chatId: 42 });
});
it("shows project decisions with provenance and removes only the selected revision", async () => {
  const decision = {
    id: "33333333-3333-4333-8333-333333333333",
    category: "architecture",
    decision: "Use PostgreSQL",
    rationale: "User requested it",
    sourceChatId: 7,
    sourceMessageId: 9,
  };
  mocks.memory.mockResolvedValue({ revision: 2, decisions: [decision] });
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Project memory" }));
  expect(await screen.findByText("Use PostgreSQL")).toBeTruthy();
  expect(screen.getByText(/Chat 7, message 9/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Forget decision" }));
  await waitFor(() =>
    expect(mocks.forget).toHaveBeenCalledWith({
      chatId: 42,
      id: decision.id,
      revision: 2,
    }),
  );
});
it("keeps a failed recovery actionable and does not submit a new request", async () => {
  mocks.snapshot.mockResolvedValue({ ...base, run, recoverable: true });
  mocks.recover.mockRejectedValue(new Error("Original session required"));
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Resume task" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    faErrors.chat.generic,
  );
  expect(mocks.streamMessage).not.toHaveBeenCalled();
});

it("keeps unknown usage visible when its customer reservation was released", async () => {
  mocks.snapshot.mockResolvedValue({
    ...base,
    run: {
      ...run,
      accounting: {
        confirmedInputTokens: 100,
        confirmedOutputTokens: 20,
        activeReservations: 0,
        unknownSteps: 1,
        unknownReleasedSteps: 1,
      },
    },
  });
  mount(false, false);
  expect(await screen.findByText(/مصرف نامشخص، صفر محسوب نمی‌شود/)).toBeTruthy();
});
