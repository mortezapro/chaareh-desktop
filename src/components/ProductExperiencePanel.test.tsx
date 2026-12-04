import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ProductExperiencePanel,
  ProductRunFeedback,
} from "./ProductExperiencePanel";
const mocks = vi.hoisted(() => ({
  onboarding: vi.fn(),
  notifications: vi.fn(),
  serviceStatus: vi.fn(),
  recoveringRuns: vi.fn(),
  setOnboarding: vi.fn(),
  feedback: vi.fn(),
  saveFeedback: vi.fn(),
}));
vi.mock("@/ipc/types/credits", async (original) => ({
  ...(await original<typeof import("@/ipc/types/credits")>()),
  creditClient: mocks,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const wrap = (child: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      {child}
    </QueryClientProvider>,
  );
describe("product account UI", () => {
  it("fills an example only after the user's action and dismisses only the guide", async () => {
    mocks.onboarding.mockResolvedValue({
      dismissed: false,
      revision: 1,
      asOf: "2026-10-23T00:00:00Z",
      firstRunCompleted: false,
      hasPaidSubscription: false,
      availableMicrocredits: "9007199254740993",
      welcome: null,
    });
    mocks.notifications.mockResolvedValue({ unread: "0", items: [] });
    mocks.serviceStatus.mockResolvedValue({ components: [] });
    mocks.recoveringRuns.mockResolvedValue([]);
    mocks.setOnboarding.mockResolvedValue({});
    const sample = vi.fn();
    wrap(<ProductExperiencePanel onSample={sample} />);
    await screen.findByText("productExperience.useSample");
    expect(sample).not.toHaveBeenCalled();
    expect(mocks.setOnboarding).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("productExperience.useSample"));
    expect(sample).toHaveBeenCalledWith("productExperience.sample");
    fireEvent.click(screen.getByText("productExperience.hideGuide"));
    await waitFor(() =>
      expect(mocks.setOnboarding).toHaveBeenCalledWith({
        dismissed: true,
        expectedRevision: 1,
      }),
    );
  });
  it("never submits feedback automatically and sends no conversation content", async () => {
    const runId = "11111111-1111-4111-8111-111111111111";
    mocks.feedback.mockResolvedValue({
      runId,
      revision: 2,
      category: "partial",
      comment: "prior comment",
      deleted: false,
    });
    mocks.saveFeedback.mockResolvedValue({
      runId,
      revision: 3,
      category: "completed",
      comment: "new comment",
      deleted: false,
    });
    wrap(<ProductRunFeedback runId={runId} />);
    await screen.findByText("productExperience.save");
    expect(mocks.saveFeedback).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "new comment" },
    });
    fireEvent.click(screen.getByText("productExperience.save"));
    await waitFor(() => expect(mocks.saveFeedback).toHaveBeenCalledTimes(1));
    const input = mocks.saveFeedback.mock.calls[0][0];
    expect(input).toMatchObject({
      runId,
      comment: "new comment",
      expectedRevision: 2,
      delete: false,
    });
    expect(input).not.toHaveProperty("prompt");
    expect(input).not.toHaveProperty("messages");
  });
});
