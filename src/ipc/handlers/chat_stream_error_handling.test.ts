// @vitest-environment node
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { eq } from "drizzle-orm";

const h = vi.hoisted(() => {
  process.env.NODE_ENV = "development";
  return { ipcHandlers: new Map(), modeFailure: null as Error | null };
});
vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock(h);
});
vi.mock("electron-log", () => {
  const methods = {
    log: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  return {
    default: {
      ...methods,
      scope: () => methods,
      transports: { file: { level: false }, console: { level: false } },
    },
  };
});
vi.mock("./chat_mode_resolution", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("./chat_mode_resolution")>();
  return {
    ...actual,
    resolveChatModeForTurn: (
      ...args: Parameters<typeof actual.resolveChatModeForTurn>
    ) => {
      if (h.modeFailure) throw h.modeFailure;
      return actual.resolveChatModeForTurn(...args);
    },
  };
});
import {
  setupChatFlowHarness,
  type ChatFlowHarness,
} from "@/testing/chat_flow_harness";
import { chats } from "@/db/schema";

describe("chat stream error handling", () => {
  let harness: ChatFlowHarness;
  beforeAll(async () => {
    harness = await setupChatFlowHarness({ electronMock: h });
  }, 30_000);
  afterEach(() => {
    h.modeFailure = null;
  });
  afterAll(async () => {
    await harness?.dispose();
  });

  it("reports an error before model initialization without masking it with a ReferenceError", async () => {
    const result = await harness.streamChat("hello", { chatId: 2_147_483_647 });
    expect(result.result).toBe("error");
    expect(result.event("chat:response:error")?.payload).toMatchObject({
      error: expect.stringContaining("Chat not found"),
    });
    expect(JSON.stringify(result.events)).not.toContain(
      "selectedModel is not defined",
    );
  });

  it("preserves the original failure after the turn's model has been resolved", async () => {
    h.modeFailure = new Error("Provider is unavailable for this turn");
    const result = await harness.streamChat("hello");
    expect(result.result).toBe("error");
    expect(result.event("chat:response:error")?.payload).toMatchObject({
      error: expect.stringContaining("Provider is unavailable for this turn"),
    });
    expect(JSON.stringify(result.events)).not.toContain(
      "selectedModel is not defined",
    );
  });

  it("keeps Codex failures on the provider's Persian error projection", async () => {
    harness.db
      .update(chats)
      .set({
        modelSelection: {
          provider: "codex-subscription",
          name: "gpt-5.2",
          effortLevel: "medium",
        },
      })
      .where(eq(chats.id, harness.chatId))
      .run();
    h.modeFailure = new Error("private provider diagnostic");
    const result = await harness.streamChat("hello");
    expect(result.event("chat:response:error")?.payload).toMatchObject({
      error: "در ارتباط با دستیار هوشمند خطایی رخ داد. لطفاً دوباره تلاش کنید.",
    });
    expect(JSON.stringify(result.events)).not.toContain(
      "private provider diagnostic",
    );
  });
});
