import { createRequire } from "node:module";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import { app } from "electron";
import log from "electron-log";
import {
  type CodexRpcMessage,
  type CodexRpcTransport,
  CodexRpcClient,
} from "./codex_rpc_client";

const logger = log.scope("codex_app_server");
const require = createRequire(import.meta.url);

function resolveCodexExecutable(): string {
  const target =
    process.platform === "win32"
      ? process.arch === "arm64"
        ? "aarch64-pc-windows-msvc"
        : "x86_64-pc-windows-msvc"
      : process.platform === "darwin"
        ? process.arch === "arm64"
          ? "aarch64-apple-darwin"
          : "x86_64-apple-darwin"
        : process.arch === "arm64"
          ? "aarch64-unknown-linux-musl"
          : "x86_64-unknown-linux-musl";
  const packageName = `@openai/codex-${process.platform === "win32" ? "win32" : process.platform}-${process.arch}`;
  let packageRoot: string;
  if (app.isPackaged && process.platform === "win32") {
    // The platform package is copied to resources by Forge. Do not resolve it
    // through app.asar: Node's package resolver cannot reliably resolve the
    // optional platform package from the bundled Vite main chunk.
    packageRoot = path.join(process.resourcesPath, "codex-win32-x64");
  } else {
    const packageJson = require.resolve(`${packageName}/package.json`);
    packageRoot = path.dirname(packageJson);
  }
  return path.join(
    packageRoot,
    "vendor",
    target,
    "bin",
    process.platform === "win32" ? "codex.exe" : "codex",
  );
}

/** Main-process owner for the local, packaged Codex App Server. */
export class CodexAppServerProcess implements CodexRpcTransport {
  private process: ChildProcessWithoutNullStreams | undefined;
  private readonly messageListeners = new Set<
    (message: CodexRpcMessage) => void
  >();
  private readonly closeListeners = new Set<(error?: Error) => void>();
  private client: CodexRpcClient | undefined;
  private connecting: Promise<CodexRpcClient> | undefined;

  async connect(): Promise<CodexRpcClient> {
    if (this.client) return this.client;
    if (this.connecting) return this.connecting;
    this.connecting = this.connectInternal().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private async connectInternal(): Promise<CodexRpcClient> {
    const child = spawn(resolveCodexExecutable(), ["app-server"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.process = child;
    createInterface({ input: child.stdout }).on("line", (line) =>
      this.receive(line),
    );
    createInterface({ input: child.stderr }).on("line", (line) =>
      logger.warn(line),
    );
    child.once("error", (error) => this.close(error));
    child.once("exit", (code, signal) =>
      this.close(
        new Error(`Codex App Server exited (${code ?? signal ?? "unknown"}).`),
      ),
    );

    const client = new CodexRpcClient(this);
    await client.request("initialize", {
      clientInfo: {
        name: "چاره",
        title: "چاره",
        // Vite bundles main-process files into `.vite/build`; a relative
        // package.json require points outside the packaged app there.
        version: app.getVersion(),
      },
    });
    // Generated protocol type: `initialized` is the one client notification
    // with no params field. Do not route it through notify(), which correctly
    // supplies `{}` for ordinary parameterized RPC methods.
    this.send({ method: "initialized" });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    // Do not publish the client before the entire handshake completes. The
    // settings page mounts more than one consumer, so a concurrent account
    // read otherwise observes a half-initialized connection.
    this.client = client;
    return client;
  }

  send(message: CodexRpcMessage): void {
    if (!this.process?.stdin.writable)
      throw new Error("Codex App Server is not running.");
    this.process.stdin.write(`${JSON.stringify(message)}\n`);
  }

  onMessage(listener: (message: CodexRpcMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onClose(listener: (error?: Error) => void): () => void {
    this.closeListeners.add(listener);
    return () => this.closeListeners.delete(listener);
  }

  dispose(): void {
    this.client?.dispose();
    this.client = undefined;
    this.process?.kill();
    this.process = undefined;
  }

  private receive(line: string): void {
    try {
      const message = JSON.parse(line) as CodexRpcMessage;
      for (const listener of this.messageListeners) listener(message);
    } catch {
      logger.warn("Ignored malformed JSONL message from Codex App Server.");
    }
  }

  private close(error: Error): void {
    if (!this.process && !this.client) return;
    this.process = undefined;
    this.client = undefined;
    for (const listener of this.closeListeners) listener(error);
  }
}
