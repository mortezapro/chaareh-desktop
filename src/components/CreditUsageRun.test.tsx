import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreditUsageRun } from "./CreditUsageRun";

const mocks = vi.hoisted(() => ({ usageRun: vi.fn() }));
vi.mock("@/ipc/types/credits", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ipc/types/credits")>()),
  creditClient: { usageRun: mocks.usageRun },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

const runId = "11111111-1111-4111-8111-111111111111";
const teamId = "22222222-2222-4222-8222-222222222222";
const report = {
  runId,
  teamId: null,
  status: "completed",
  fundingKind: "paid",
  accountingVersion: "credits_v1",
  asOf: "2026-10-23T12:00:00Z",
  startedAt: "2026-10-23T11:00:00Z",
  updatedAt: "2026-10-23T12:00:00Z",
  totals: { totalTokens: "9007199254740993", chargedMicrocredits: "211200" },
  steps: [
    {
      stepId: runId,
      number: 1,
      usageStatus: "unknown",
      model: null,
      tariffVersion: null,
      tariff: null,
      accountingVersion: "credits_v1",
      startedAt: "2026-10-23T11:00:00Z",
      finishedAt: null,
      cachedInputTokens: null,
      uncachedInputTokens: null,
      outputTokens: null,
      reasoningTokens: null,
      totalTokens: null,
      reserved: "300000",
      chargedMicrocredits: "0",
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function renderReport() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CreditUsageRun runId={runId} />
    </QueryClientProvider>,
  );
}

describe("financial run report", () => {
  it("shows the public product name for a recorded model", async () => {
    mocks.usageRun.mockResolvedValue({
      ...report,
      steps: [
        { ...report.steps[0], model: "chareh/ai", tariffVersion: "chareh-v1" },
      ],
    });
    renderReport();
    expect(await screen.findByText("هوش مصنوعی چاره")).toBeTruthy();
    expect(screen.queryByText("chareh/ai")).toBeNull();
  });
  it("renders exact totals, unknown usage and refresh without financial mutations", async () => {
    mocks.usageRun.mockResolvedValue(report);
    renderReport();
    await screen.findByText("usageRun.tokens: 9,007,199,254,740,993");
    expect(screen.getByText("usageRun.uncertain")).toBeTruthy();
    fireEvent.click(screen.getByText("usageRun.step 1 · usageRun.unknown"));
    expect(screen.getByText("usageRun.help")).toBeTruthy();
    expect(screen.getByText("0.3 aiCredits.credits")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "aiCredits.load" }));
    await waitFor(() => expect(mocks.usageRun).toHaveBeenCalledTimes(2));
    expect(mocks.usageRun).toHaveBeenCalledWith({ runId, teamId: undefined });
  });

  it("does not display stale financial data after refresh is denied", async () => {
    mocks.usageRun
      .mockResolvedValueOnce(report)
      .mockRejectedValueOnce(new Error("Access denied"));
    renderReport();
    await screen.findByText("usageRun.tokens: 9,007,199,254,740,993");
    fireEvent.click(screen.getByRole("button", { name: "aiCredits.load" }));
    await screen.findByRole("alert");
    expect(
      screen.queryByText("usageRun.tokens: 9,007,199,254,740,993"),
    ).toBeNull();
  });

  it("uses a separate query for the selected team scope", async () => {
    mocks.usageRun.mockResolvedValue({ ...report, teamId, steps: [] });
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <CreditUsageRun runId={runId} teamId={teamId} />
      </QueryClientProvider>,
    );
    await screen.findByText("usageRun.empty");
    expect(mocks.usageRun).toHaveBeenCalledWith({ runId, teamId });
  });
});
