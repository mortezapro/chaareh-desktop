import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { app } from "electron";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { spawnStreaming } from "@/ipc/utils/spawn_streaming";
import { buildWindowsCommandInvocation } from "@/ipc/utils/windows_command";

const require = createRequire(import.meta.url);

export interface ClaudeSubscriptionStatus {
  available: boolean;
  authenticated: boolean;
  authMethod: string | null;
  error: string | null;
}

export interface ClaudeSubscriptionModel {
  id: string;
  displayName: string;
  reasoningEfforts: string[];
  defaultReasoningEffort: string;
}

export interface ClaudeSubscriptionTurnInput {
  disableTools?: boolean;
  sessionId: string | null;
  prompt: string;
  cwd: string;
  model: string;
  effortLevel: string;
  readOnly: boolean;
  signal: AbortSignal;
  onDelta: (delta: string) => Promise<void> | void;
}

export interface ClaudeSubscriptionTurnResult {
  sessionId: string;
  content: string;
}

type ClaudeAuthStatus = {
  loggedIn?: boolean;
  authMethod?: string;
};

type ClaudeStreamEvent = {
  type?: string;
  subtype?: string;
  session_id?: string;
  result?: string;
  event?: { delta?: { text?: string } };
  message?: { content?: Array<{ type?: string; text?: string }> };
};

/** Extract text from Claude Code's documented stream-json event shapes. */
export function extractClaudeText(event: ClaudeStreamEvent): string {
  if (event.event?.delta?.text) return event.event.delta.text;
  if (event.type !== "assistant") return "";
  return (event.message?.content ?? [])
    .filter((block) => block.type === "text")
    .map((block) => block.text ?? "")
    .join("");
}

function resolveClaudeExecutable(): string {
  const platformPackage = `@anthropic-ai/claude-code-${process.platform}-${process.arch}`;
  if (app.isPackaged) {
    return path.join(
      process.resourcesPath,
      "app.asar.unpacked",
      "node_modules",
      ...platformPackage.split("/"),
      process.platform === "win32" ? "claude.exe" : "claude",
    );
  }
  return path.join(
    path.dirname(require.resolve(`${platformPackage}/package.json`)),
    process.platform === "win32" ? "claude.exe" : "claude",
  );
}

class ClaudeSubscriptionService {
  private status: ClaudeSubscriptionStatus = {
    available: true,
    authenticated: false,
    authMethod: null,
    error: null,
  };

  async getStatus(): Promise<ClaudeSubscriptionStatus> {
    try {
      const result = await spawnStreaming({
        command: resolveClaudeExecutable(),
        args: ["auth", "status", "--json"],
        cwd: app.getPath("home"),
      });
      const auth = JSON.parse(result.stdout) as ClaudeAuthStatus;
      if (typeof auth.loggedIn !== "boolean") {
        throw new Error("پاسخ وضعیت کلاد معتبر نیست.");
      }
      this.status = {
        available: true,
        authenticated: auth.loggedIn,
        authMethod: auth.authMethod ?? null,
        error: null,
      };
    } catch {
      this.status = {
        available: false,
        authenticated: false,
        authMethod: null,
        error:
          "برنامهٔ کلاد کد در دسترس نیست. نصب برنامه یا اتصال شبکه را بررسی کنید.",
      };
    }
    return this.status;
  }

  async startLogin(): Promise<void> {
    const executable = resolveClaudeExecutable();
    if (!existsSync(executable)) {
      throw new charehError(
        "برنامهٔ کلاد کد در دسترس نیست. نصب برنامه را بررسی کنید.",
        charehErrorKind.External,
      );
    }
    // Claude Code owns its OAuth browser flow and stores the resulting
    // credential itself. This process intentionally never receives the token.
    const invocation = buildWindowsCommandInvocation(executable, [
      "auth",
      "login",
      "--claudeai",
    ]);
    const child = spawn(invocation.command, invocation.args, {
      cwd: app.getPath("home"),
      shell: false,
      windowsHide: true,
      stdio: "ignore",
      detached: true,
    });
    // The status action surfaces installation errors to the user. Avoid an
    // unhandled child-process error if the executable disappears in between.
    child.once("error", () => undefined);
    child.unref();
  }

  async logout(): Promise<void> {
    const result = await spawnStreaming({
      command: resolveClaudeExecutable(),
      args: ["auth", "logout"],
      cwd: app.getPath("home"),
    });
    if (result.code !== 0)
      throw new charehError(
        "قطع اتصال از کلاد انجام نشد. دوباره تلاش کنید.",
        charehErrorKind.External,
      );
    this.status = {
      available: true,
      authenticated: false,
      authMethod: null,
      error: null,
    };
  }

  async listModels(): Promise<ClaudeSubscriptionModel[]> {
    return [
      {
        id: "sonnet",
        displayName: "Claude Sonnet",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
        defaultReasoningEffort: "high",
      },
      {
        id: "opus",
        displayName: "Claude Opus",
        reasoningEfforts: ["low", "medium", "high", "xhigh"],
        defaultReasoningEffort: "high",
      },
      {
        id: "haiku",
        displayName: "Claude Haiku",
        reasoningEfforts: ["low", "medium", "high"],
        defaultReasoningEffort: "medium",
      },
    ];
  }

  async runTurn(
    input: ClaudeSubscriptionTurnInput,
  ): Promise<ClaudeSubscriptionTurnResult> {
    const status = await this.getStatus();
    if (!status.authenticated) {
      throw new charehError(
        "پیش از استفاده، به حساب کلاد پرو یا مکس وارد شوید.",
        charehErrorKind.Auth,
      );
    }
    const args = [
      "-p",
      "--output-format",
      "stream-json",
      "--include-partial-messages",
      "--model",
      input.model,
      "--effort",
      input.effortLevel,
      "--permission-mode",
      input.readOnly ? "plan" : "acceptEdits",
      "--permission-prompts",
      "none",
      ...(input.disableTools
        ? [
            "--tools",
            "",
            "--strict-mcp-config",
            "--mcp-config",
            '{"mcpServers":{}}',
          ]
        : []),
      ...(input.sessionId ? ["--resume", input.sessionId] : []),
      input.prompt,
    ];
    let pending = "";
    let sessionId = input.sessionId ?? "";
    let content = "";
    let receivedDelta = false;
    const consume = async (line: string) => {
      let event: ClaudeStreamEvent;
      try {
        event = JSON.parse(line) as ClaudeStreamEvent;
      } catch {
        return;
      }
      sessionId = event.session_id ?? sessionId;
      const delta = extractClaudeText(event);
      if (delta && event.event?.delta?.text) {
        receivedDelta = true;
        content += delta;
        await input.onDelta(delta);
      }
      if (
        event.type === "result" &&
        event.subtype === "success" &&
        event.result
      ) {
        if (!receivedDelta) {
          content = event.result;
          await input.onDelta(event.result);
        } else if (event.result.startsWith(content)) {
          content = event.result;
        }
      }
    };
    let parseChain = Promise.resolve();
    const result = await spawnStreaming({
      command: resolveClaudeExecutable(),
      args,
      cwd: input.cwd,
      signal: input.signal,
      onOutput: (chunk) => {
        pending += chunk;
        const lines = pending.split(/\r?\n/u);
        pending = lines.pop() ?? "";
        for (const line of lines)
          parseChain = parseChain.then(() => consume(line));
      },
    });
    await parseChain;
    if (pending) await consume(pending);
    if (result.aborted)
      throw new DOMException("پاسخ کلاد لغو شد.", "AbortError");
    if (result.code !== 0)
      throw new charehError(
        "دریافت پاسخ از کلاد انجام نشد. اتصال شبکه و وضعیت حساب را بررسی کنید.",
        charehErrorKind.External,
      );
    if (!sessionId)
      throw new charehError(
        "شناسهٔ نشست از کلاد دریافت نشد.",
        charehErrorKind.External,
      );
    return { sessionId, content };
  }
}

export const claudeSubscriptionService = new ClaudeSubscriptionService();
