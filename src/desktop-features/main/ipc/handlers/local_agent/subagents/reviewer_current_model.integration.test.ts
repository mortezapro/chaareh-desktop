import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import fsSync from "node:fs";
import { eq } from "drizzle-orm";
import { chats, messages, agentThreads } from "@/db/schema";
import {
  setupHybridChatHarness,
  type HybridChatHarness,
} from "@/testing/hybrid_chat_harness";
import { h } from "@/testing/hybrid.setup";
import {
  gitAddAll,
  gitCommit,
  getCurrentCommitHash,
} from "@/ipc/utils/git_utils";
import { startReview } from "./subagent_review";
import { reviewerSelectionForChat } from "./subagent_models";
import { writeSettings } from "@/main/settings";

const review = JSON.stringify({
  status: "no_findings",
  findings: [],
  summary: "مشکلی در تغییرات پیدا نشد.",
});
const mocks = vi.hoisted(() => ({ getClient: vi.fn(), streamText: vi.fn() }));
vi.mock("@/ipc/utils/get_model_client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ipc/utils/get_model_client")>()),
  getModelClient: mocks.getClient,
}));
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  streamText: mocks.streamText,
}));
vi.mock("./reviewer_context", () => ({
  getReviewerOutputBudget: async () => 2048,
}));

describe("review button uses the current chat model", () => {
  let harness: HybridChatHarness;
  let sourceMessageId: number;
  beforeAll(async () => {
    mocks.getClient.mockImplementation(async (selection) => ({
      modelClient: {
        model: { id: selection.name },
        builtinProviderId: selection.provider,
      },
    }));
    mocks.streamText.mockImplementation(() => ({
      text: Promise.resolve(review),
      totalUsage: Promise.resolve({ inputTokens: 100, outputTokens: 20 }),
      steps: Promise.resolve([{ toolCalls: [] }]),
    }));
    harness = await setupHybridChatHarness({
      electronMock: h,
      settings: { isTestMode: true, enableAutoReview: false },
    });
    const base = await getCurrentCommitHash({ path: harness.appDir });
    await fs.writeFile(
      path.join(harness.appDir, "review-current.txt"),
      "changed content\n",
    );
    await gitAddAll({ path: harness.appDir });
    const target = await gitCommit({
      path: harness.appDir,
      message: "Changes to review",
    });
    const [message] = await harness.db
      .insert(messages)
      .values({
        chatId: harness.chatId,
        role: "assistant",
        content: "Updated the project.",
        sourceCommitHash: base,
        commitHash: target,
      })
      .returning();
    sourceMessageId = message.id;
  }, 60_000);
  afterAll(async () => {
    await harness?.dispose();
  });

  it.each(["lmstudio", "custom::local-api", "chareh-managed"])(
    "runs %s without requiring the fixed reviewer model",
    async (provider) => {
      const selection = {
        provider,
        name: `current-${provider}`,
        effortLevel: "medium",
      };
      await harness.db
        .update(chats)
        .set({ modelSelection: selection })
        .where(eq(chats.id, harness.chatId));
      const started = await startReview({
        chatId: harness.chatId,
        sourceMessageId,
        invocationSource: "review_button",
      });
      expect(started.provider).toBe(provider);
      expect(started.model).toBe(selection.name);
      await vi.waitFor(async () => {
        const thread = await harness.db.query.agentThreads.findFirst({
          where: eq(agentThreads.id, started.id),
        });
        expect(thread?.status).toBe("completed");
      });
      expect(mocks.getClient).toHaveBeenCalledWith(
        selection,
        expect.objectContaining({ selectedModel: selection }),
        selection,
      );
      const request = mocks.streamText.mock.calls.at(-1)![0];
      expect(request.model.id).toBe(selection.name);
      expect(request.tools).toEqual({});
    },
  );

  it("falls back to the user's current default when the chat has no model override", async () => {
    await harness.db
      .update(chats)
      .set({ modelSelection: null })
      .where(eq(chats.id, harness.chatId));
    writeSettings({
      selectedModel: { provider: "lmstudio", name: "default-local" },
    });
    const selection = await reviewerSelectionForChat(harness.chatId);
    expect(selection.provider).toBe("lmstudio");
    expect(selection.name).toBe("default-local");
  });

  it.each(["codex-subscription", "claude-subscription"])(
    "reviews with the current %s model without project write access",
    async (provider) => {
      const selection = {
        provider,
        name: "current-subscription-model",
        effortLevel: "medium",
      };
      await harness.db
        .update(chats)
        .set({ modelSelection: selection })
        .where(eq(chats.id, harness.chatId));
      const service =
        provider === "codex-subscription"
          ? (
              await import("@/ipc/services/codex_subscription/codex_subscription_service")
            ).codexSubscriptionService
          : (
              await import("@/ipc/services/claude_subscription/claude_subscription_service")
            ).claudeSubscriptionService;
      const status = vi.spyOn(service, "getStatus").mockResolvedValue({
        available: true,
        authenticated: true,
        planType: null,
        email: null,
        authMethod: null,
        error: null,
      });
      const run = vi.spyOn(service, "runTurn").mockResolvedValue({
        content: review,
        threadId: "review-thread",
        sessionId: "review-session",
      });
      try {
        const started = await startReview({
          chatId: harness.chatId,
          sourceMessageId,
          invocationSource: "review_button",
        });
        await vi.waitFor(async () => {
          const thread = await harness.db.query.agentThreads.findFirst({
            where: eq(agentThreads.id, started.id),
          });
          expect(thread?.status).toBe("completed");
        });
        const input = run.mock.calls[0][0];
        expect(input.model).toBe(selection.name);
        expect(input.readOnly).toBe(true);
        expect(input.disableTools).toBe(true);
        expect(input.cwd).not.toBe(harness.appDir);
        expect(fsSync.existsSync(input.cwd)).toBe(false);
        expect(input.prompt).toContain("changed content");
      } finally {
        status.mockRestore();
        run.mockRestore();
      }
    },
  );
});
