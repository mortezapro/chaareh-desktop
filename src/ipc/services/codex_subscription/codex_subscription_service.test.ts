import { describe, expect, it, vi } from "vitest";
import {
  CodexRpcClient,
  type CodexRpcMessage,
  type CodexRpcTransport,
} from "./codex_rpc_client";
import {
  CodexSubscriptionService,
  type CodexRpcConnectionOwner,
} from "./codex_subscription_service";

vi.mock("electron", () => ({ shell: { openExternal: vi.fn() } }));

class FakeTransport implements CodexRpcTransport {
  private readonly messageListeners = new Set<
    (message: CodexRpcMessage) => void
  >();
  private readonly closeListeners = new Set<(error?: Error) => void>();

  send(message: CodexRpcMessage): void {
    if (
      "id" in message &&
      "method" in message &&
      message.method === "model/list"
    ) {
      queueMicrotask(() => {
        this.receive({ id: message.id, result: { data: [] } });
      });
    }
  }

  onMessage(listener: (message: CodexRpcMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onClose(listener: (error?: Error) => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  protected receive(message: CodexRpcMessage): void {
    for (const listener of this.messageListeners) listener(message);
  }
}

describe("CodexSubscriptionService", () => {
  it("registers approval handlers once when concurrent callers share a connection", async () => {
    const rpc = new CodexRpcClient(new FakeTransport());
    const appServer: CodexRpcConnectionOwner = {
      connect: vi.fn(async () => rpc),
      dispose: vi.fn(),
    };
    const service = new CodexSubscriptionService(appServer);

    await expect(
      Promise.all([service.listModels(), service.listModels()]),
    ).resolves.toEqual([[], []]);
  });
});

class TurnTransport extends FakeTransport {
  readonly requests: Array<{ method: string; params?: unknown }> = [];

  override send(message: CodexRpcMessage): void {
    if (!("id" in message) || !("method" in message)) return;
    this.requests.push(message);
    if (message.method === "thread/start") {
      queueMicrotask(() =>
        this.receive({
          id: message.id,
          result: { thread: { id: "thread-1" } },
        }),
      );
    } else if (message.method === "thread/resume") {
      queueMicrotask(() => this.receive({ id: message.id, result: {} }));
    } else if (message.method === "turn/start") {
      queueMicrotask(() =>
        this.receive({ id: message.id, result: { turn: { id: "turn-1" } } }),
      );
      setTimeout(() => {
        this.receive({
          method: "item/agentMessage/delta",
          params: { threadId: "thread-1", turnId: "turn-1", delta: "done" },
        });
        this.receive({
          method: "turn/completed",
          params: {
            threadId: "thread-1",
            turn: { id: "turn-1", status: "completed" },
          },
        });
      }, 0);
    } else {
      super.send(message);
    }
  }
}

describe("Codex image delivery", () => {
  it("isolates evidence-only review threads from shell, network, and user MCP tools", async () => {
    const transport = new TurnTransport();
    const service = new CodexSubscriptionService({
      connect: async () => new CodexRpcClient(transport),
      dispose: vi.fn(),
    });
    await service.runTurn({
      threadId: null,
      prompt: "Review supplied evidence",
      cwd: "E:/temp/review",
      model: "current-model",
      effortLevel: "medium",
      readOnly: true,
      disableTools: true,
      signal: new AbortController().signal,
      onDelta: vi.fn(),
    });
    expect(
      transport.requests.find((request) => request.method === "thread/start")
        ?.params,
    ).toMatchObject({
      model: "current-model",
      ephemeral: true,
      sandbox: "read-only",
      config: {
        "features.shell_tool": false,
        "features.multi_agent": false,
        web_search: "disabled",
        mcp_servers: {},
      },
    });
  });

  it.each([null, "thread-1"])(
    "sends annotated and ordinary images on new/resumed threads (%s)",
    async (threadId) => {
      const transport = new TurnTransport();
      const rpc = new CodexRpcClient(transport);
      const service = new CodexSubscriptionService({
        connect: async () => rpc,
        dispose: vi.fn(),
      });
      const onDelta = vi.fn();
      const base = {
        threadId,
        prompt: "Inspect my annotations",
        cwd: "E:/project",
        model: "gpt-5.2",
        effortLevel: "medium",
        readOnly: true,
        signal: new AbortController().signal,
        onDelta,
      };
      const images = [
        "E:/project/.chareh/media/annotated screenshot.png",
        "E:/project/.chareh/media/photo.jpg",
      ];
      const result = await service.runTurn({
        ...base,
        imagePaths: [...images, images[0]],
      });
      expect(result).toEqual({ threadId: "thread-1", content: "done" });
      expect(onDelta).toHaveBeenCalledWith("done");
      expect(
        transport.requests.find((r) => r.method === "turn/start")?.params,
      ).toMatchObject({
        input: [
          { type: "text", text: expect.stringContaining(base.prompt) },
          ...images.map((path) => ({ type: "localImage", path })),
        ],
        sandboxPolicy: { type: "readOnly" },
      });
      await service.runTurn({
        ...base,
        threadId: result.threadId,
        prompt: "Continue without another image",
      });
      const turns = transport.requests.filter((r) => r.method === "turn/start");
      expect(turns[1].params).toMatchObject({
        input: [
          {
            type: "text",
            text: expect.stringContaining("Continue without another image"),
          },
        ],
      });
    },
  );
});
