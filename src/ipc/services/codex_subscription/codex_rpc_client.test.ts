import { describe, expect, it } from "vitest";
import {
  CodexRpcClient,
  CodexRpcError,
  type CodexRpcMessage,
  type CodexRpcTransport,
} from "./codex_rpc_client";

class FakeTransport implements CodexRpcTransport {
  readonly sent: CodexRpcMessage[] = [];
  private readonly messageListeners = new Set<
    (message: CodexRpcMessage) => void
  >();
  private readonly closeListeners = new Set<(error?: Error) => void>();

  send(message: CodexRpcMessage): void {
    this.sent.push(message);
  }

  onMessage(listener: (message: CodexRpcMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onClose(listener: (error?: Error) => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  receive(message: CodexRpcMessage): void {
    for (const listener of this.messageListeners) listener(message);
  }

  close(error?: Error): void {
    for (const listener of this.closeListeners) listener(error);
  }
}

describe("CodexRpcClient", () => {
  it("correlates out-of-order responses", async () => {
    const transport = new FakeTransport();
    const client = new CodexRpcClient(transport);
    const first = client.request<string>("first");
    const second = client.request<string>("second");

    expect(transport.sent).toEqual([
      { id: 1, method: "first", params: {} },
      { id: 2, method: "second", params: {} },
    ]);

    transport.receive({ id: 2, result: "second result" });
    transport.receive({ id: 1, result: "first result" });

    await expect(second).resolves.toBe("second result");
    await expect(first).resolves.toBe("first result");
  });

  it("routes notifications without treating them as responses", () => {
    const transport = new FakeTransport();
    const client = new CodexRpcClient(transport);
    const received: unknown[] = [];
    client.onNotification("account/updated", (params) => received.push(params));

    transport.receive({
      method: "account/updated",
      params: { authMode: "chatgpt" },
    });

    expect(received).toEqual([{ authMode: "chatgpt" }]);
  });

  it("answers server requests and rejects unknown methods", async () => {
    const transport = new FakeTransport();
    const client = new CodexRpcClient(transport);
    client.registerRequestHandler(
      "item/commandExecution/requestApproval",
      () => ({ decision: "decline" }),
    );

    transport.receive({
      id: 40,
      method: "item/commandExecution/requestApproval",
      params: {},
    });
    transport.receive({ id: 41, method: "unknown/request", params: {} });
    await Promise.resolve();

    expect(transport.sent).toEqual([
      {
        id: 41,
        error: {
          code: -32601,
          message: "Unsupported Codex request: unknown/request",
        },
      },
      { id: 40, result: { decision: "decline" } },
    ]);
  });

  it("rejects pending calls with the server error and connection close", async () => {
    const transport = new FakeTransport();
    const client = new CodexRpcClient(transport);
    const failed = client.request("model/list");
    transport.receive({
      id: 1,
      error: { code: -32001, message: "Not authenticated" },
    });
    await expect(failed).rejects.toBeInstanceOf(CodexRpcError);

    const interrupted = client.request("thread/start");
    transport.close(new Error("process exited"));
    await expect(interrupted).rejects.toThrow("process exited");
    expect(() => client.notify("initialized")).toThrow("closed");
  });
});
