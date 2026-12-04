// @vitest-environment node
import { afterAll, beforeAll, expect, it, vi } from "vitest";
const h = vi.hoisted(() => {
  process.env.NODE_ENV = "development";
  return { ipcHandlers: new Map() };
});
vi.mock("electron", async () => {
  const { createElectronMock } = await import("@/testing/electron_mock");
  return createElectronMock(h);
});
import {
  setupChatFlowHarness,
  type ChatFlowHarness,
} from "./chat_flow_harness";
import { cancelAllActiveStreams } from "@/ipc/handlers/chat_stream_handlers";
import { messages } from "@/db/schema";
let harness: ChatFlowHarness;
beforeAll(async () => {
  harness = await setupChatFlowHarness({
    electronMock: h,
    chatMode: "local-agent",
    settings: { enableCodeExplorer: false, enableAppBlueprint: false },
  });
}, 60000);
afterAll(async () => {
  await harness?.dispose();
});
it("preserves a completed tool result when the subsequent model step is cancelled", async () => {
  const operation = harness.streamChat("tc=local-agent/cancel-todos");
  await vi.waitFor(
    async () => {
      const rows = await harness.db.select().from(messages);
      expect(
        rows.some(
          (row) =>
            row.role === "assistant" &&
            JSON.stringify(row.aiMessagesJson).includes("tool-result"),
        ),
      ).toBe(true);
    },
    { timeout: 20000, interval: 100 },
  );
  await cancelAllActiveStreams();
  await operation;
  const rows = await harness.db.select().from(messages);
  const assistant = rows.filter((row) => row.role === "assistant").at(-1);
  expect(assistant?.aiMessagesJson).toBeTruthy();
  expect(JSON.stringify(assistant?.aiMessagesJson)).toContain("update_todos");
  expect(JSON.stringify(assistant?.aiMessagesJson)).toContain("tool-result");
}, 30000);
