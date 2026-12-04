/**
 * JSON-RPC client for a single Codex App Server stdio connection.
 *
 * The generated App Server protocol types deliberately stay at this boundary:
 * this transport owns framing, correlation, notifications, and requests made
 * by Codex back to the host. Product services own the meaning of each method.
 */
export interface CodexRpcTransport {
  send(message: CodexRpcMessage): void;
  onMessage(listener: (message: CodexRpcMessage) => void): () => void;
  onClose(listener: (error?: Error) => void): () => void;
}

export type CodexRpcId = number;

export interface CodexRpcRequest {
  id: CodexRpcId;
  method: string;
  params?: unknown;
}

export interface CodexRpcNotification {
  method: string;
  params?: unknown;
}

export interface CodexRpcSuccess {
  id: CodexRpcId;
  result: unknown;
}

export interface CodexRpcFailure {
  id: CodexRpcId;
  error: { code: number; message: string; data?: unknown };
}

export type CodexRpcMessage =
  | CodexRpcRequest
  | CodexRpcNotification
  | CodexRpcSuccess
  | CodexRpcFailure;

export class CodexRpcError extends Error {
  public readonly code: number;
  public readonly data: unknown;

  constructor(error: CodexRpcFailure["error"]) {
    super(error.message);
    this.name = "CodexRpcError";
    this.code = error.code;
    this.data = error.data;
  }
}

type NotificationListener = (params: unknown) => void;
type RequestHandler = (params: unknown) => Promise<unknown> | unknown;

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

function isResponse(
  message: CodexRpcMessage,
): message is CodexRpcSuccess | CodexRpcFailure {
  return "id" in message && ("result" in message || "error" in message);
}

function isRequest(message: CodexRpcMessage): message is CodexRpcRequest {
  return "id" in message && "method" in message;
}

/**
 * Correlates client requests and prevents one App Server connection from
 * leaking pending promises into the next after a process restart.
 */
export class CodexRpcClient {
  private readonly pending = new Map<CodexRpcId, PendingRequest>();
  private readonly notificationListeners = new Map<
    string,
    Set<NotificationListener>
  >();
  private readonly requestHandlers = new Map<string, RequestHandler>();
  private readonly unsubscribeMessage: () => void;
  private readonly unsubscribeClose: () => void;
  private nextId = 1;
  private closed = false;

  constructor(private readonly transport: CodexRpcTransport) {
    this.unsubscribeMessage = transport.onMessage((message) => {
      void this.handleMessage(message);
    });
    this.unsubscribeClose = transport.onClose((error) => {
      this.failPending(
        error ?? new Error("Codex App Server connection closed."),
      );
    });
  }

  /** Lets the process owner discard a stale connection after an App Server restart. */
  get isClosed(): boolean {
    return this.closed;
  }

  request<TResult>(method: string, params?: unknown): Promise<TResult> {
    this.assertOpen();
    const id = this.nextId++;
    const pending = new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        // The App Server requires `params` even for an empty parameter object.
        // JSON.stringify omits `undefined`, causing "missing field `params`".
        this.transport.send({ id, method, params: params ?? {} });
      } catch (error) {
        this.pending.delete(id);
        reject(error);
      }
    });
    return pending as Promise<TResult>;
  }

  notify(method: string, params?: unknown): void {
    this.assertOpen();
    this.transport.send({ method, params: params ?? {} });
  }

  onNotification(method: string, listener: NotificationListener): () => void {
    const listeners = this.notificationListeners.get(method) ?? new Set();
    listeners.add(listener);
    this.notificationListeners.set(method, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.notificationListeners.delete(method);
    };
  }

  /** Only one host response policy may own a server-initiated method. */
  registerRequestHandler(method: string, handler: RequestHandler): () => void {
    if (this.requestHandlers.has(method)) {
      throw new Error(
        `Codex RPC request handler already registered: ${method}`,
      );
    }
    this.requestHandlers.set(method, handler);
    return () => {
      if (this.requestHandlers.get(method) === handler) {
        this.requestHandlers.delete(method);
      }
    };
  }

  dispose(): void {
    this.failPending(new Error("Codex RPC client disposed."));
    this.unsubscribeMessage();
    this.unsubscribeClose();
    this.notificationListeners.clear();
    this.requestHandlers.clear();
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("Codex RPC client is closed.");
  }

  private failPending(error: Error): void {
    if (this.closed) return;
    this.closed = true;
    for (const request of this.pending.values()) request.reject(error);
    this.pending.clear();
  }

  private async handleMessage(message: CodexRpcMessage): Promise<void> {
    if (isResponse(message)) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if ("error" in message) pending.reject(new CodexRpcError(message.error));
      else pending.resolve(message.result);
      return;
    }

    if (isRequest(message)) {
      await this.handleServerRequest(message);
      return;
    }

    for (const listener of this.notificationListeners.get(message.method) ??
      []) {
      listener(message.params);
    }
  }

  private async handleServerRequest(request: CodexRpcRequest): Promise<void> {
    const handler = this.requestHandlers.get(request.method);
    if (!handler) {
      this.transport.send({
        id: request.id,
        error: {
          code: -32601,
          message: `Unsupported Codex request: ${request.method}`,
        },
      });
      return;
    }
    try {
      this.transport.send({
        id: request.id,
        result: await handler(request.params),
      });
    } catch (error) {
      this.transport.send({
        id: request.id,
        error: {
          code: -32000,
          message:
            error instanceof Error
              ? error.message
              : "Codex host request failed.",
        },
      });
    }
  }
}
