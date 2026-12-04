// @vitest-environment node
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  handlers: new Map<
    string,
    (event: unknown, input: unknown) => Promise<unknown>
  >(),
  json: vi.fn(),
  request: vi.fn(),
  funding: vi.fn(),
}));
vi.mock("./base", () => ({
  createTypedHandler: (
    contract: {
      channel: string;
      input: { parse: (input: unknown) => unknown };
    },
    handler: (event: unknown, input: unknown) => Promise<unknown>,
  ) =>
    mocks.handlers.set(contract.channel, async (event, input) =>
      handler(event, contract.input.parse(input)),
    ),
}));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/db/schema", () => ({ chats: {} }));
vi.mock("../utils/managed_ai", () => ({
  managedJSON: mocks.json,
  managedRequest: mocks.request,
}));
vi.mock("../services/credit_billing", () => ({ creditFunding: mocks.funding }));
import { registerManagedAIHandlers } from "./managed_ai_handlers";
import { managedAIContracts } from "../types/managed_ai";
const id = "11111111-1111-4111-8111-111111111111";
beforeAll(registerManagedAIHandlers);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.funding.mockResolvedValue({
    teamId: id,
    maxSpendMicrocredits: "200000000",
  });
});

it("pins explicitly personal starts rather than silently restoring team preferences", async () => {
  mocks.json.mockResolvedValue({
    id,
    conversationId: id,
    status: "queued",
    step: 0,
    deadline: "2026-10-23T12:00:00Z",
  });
  await mocks.handlers.get(managedAIContracts.start.channel)!(
    {},
    {
      conversationId: id,
      content: "hello",
      expectedVersion: 0,
      teamId: null,
      maxSpendMicrocredits: "100000000",
    },
  );
  expect(mocks.json).toHaveBeenCalledWith(`/conversations/${id}/runs`, {
    content: "hello",
    expectedVersion: 0,
    teamId: null,
    maxSpendMicrocredits: "100000000",
  });
});

it("preserves nullable raw-token terms and exact preview counts", async () => {
  mocks.json.mockResolvedValue({
    accountingVersion: "raw_tokens",
    unit: "raw_tokens",
    teamId: null,
    walletId: null,
    fundingKind: "welcome",
    asOf: "2026-10-23T12:00:00Z",
    estimatedInputTokens: "9007199254740993",
    estimatedMinMicrocredits: null,
    estimatedMaxMicrocredits: null,
    maxSpendMicrocredits: null,
    tariffVersion: null,
    availableMicrocredits: null,
    reservedMicrocredits: null,
    authorizedMicrocredits: null,
    memberRemainingMicrocredits: null,
    warningPolicy: { version: "budget_preview_v1", percent: 80 },
    warnings: [],
    estimateOnly: true,
    privateData: "secret",
  });
  const result = await mocks.handlers.get(managedAIContracts.preview.channel)!(
    {},
    { start: { content: "hello", teamId: null } },
  );
  expect(result).toMatchObject({
    estimatedInputTokens: "9007199254740993",
    maxSpendMicrocredits: null,
  });
  expect(result).not.toHaveProperty("privateData");
  expect(mocks.json).toHaveBeenCalledWith("/preview", {
    start: {
      content: "hello",
      teamId: null,
      maxSpendMicrocredits: "200000000",
    },
  });
});

it("recovers pause deadlines through the run contract", async () => {
  mocks.json.mockResolvedValue({
    id,
    conversationId: id,
    status: "budget_paused",
    step: 0,
    deadline: "2026-10-23T13:00:00Z",
    resumeBefore: "2026-10-23T12:30:00Z",
  });
  expect(
    await mocks.handlers.get(managedAIContracts.run.channel)!(
      {},
      { runId: id },
    ),
  ).toMatchObject({ resumeBefore: "2026-10-23T12:30:00Z" });
  await expect(
    mocks.handlers.get(managedAIContracts.preview.channel)!(
      {},
      { start: { content: "hello", teamId: "invalid" } },
    ),
  ).rejects.toThrow();
  expect(mocks.json).toHaveBeenCalledTimes(1);
});
