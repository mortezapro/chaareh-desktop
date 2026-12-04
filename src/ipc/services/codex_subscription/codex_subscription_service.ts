import { shell } from "electron";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { CodexAppServerProcess } from "./codex_app_server_process";
import type { CodexRpcClient } from "./codex_rpc_client";
import type {
  GrantedPermissionProfile,
  RequestPermissionProfile,
} from "./generated/v2";

export interface CodexSubscriptionStatus {
  available: boolean;
  authenticated: boolean;
  planType: string | null;
  email: string | null;
  error: string | null;
}

export interface CodexSubscriptionModel {
  id: string;
  displayName: string;
  isDefault: boolean;
  inputModalities: string[];
  reasoningEfforts: string[];
  defaultReasoningEffort: string | null;
}

export interface CodexSubscriptionTurnInput {
  disableTools?: boolean;
  threadId: string | null;
  prompt: string;
  /** Persisted images belonging to this turn, resolved by the main process. */
  imagePaths?: readonly string[];
  cwd: string;
  model: string;
  effortLevel: string;
  readOnly: boolean;
  signal: AbortSignal;
  onDelta: (delta: string) => Promise<void> | void;
}

export interface CodexSubscriptionTurnResult {
  threadId: string;
  content: string;
}

/** The small App Server surface the subscription service needs. */
export interface CodexRpcConnectionOwner {
  connect(): Promise<CodexRpcClient>;
  dispose(): void;
}

type AccountRead = {
  account: {
    type: string;
    email?: string | null;
    planType?: string | null;
  } | null;
};
type ModelList = {
  data: Array<{
    id: string;
    displayName: string;
    isDefault: boolean;
    inputModalities?: string[];
    defaultReasoningEffort?: string | null;
    supportedReasoningEfforts?: Array<{ reasoningEffort: string }>;
  }>;
};

export class CodexSubscriptionService {
  private readonly appServer: CodexRpcConnectionOwner;
  private rpc: CodexRpcClient | undefined;
  private status: CodexSubscriptionStatus = {
    available: true,
    authenticated: false,
    planType: null,
    email: null,
    error: null,
  };

  constructor(
    appServer: CodexRpcConnectionOwner = new CodexAppServerProcess(),
  ) {
    this.appServer = appServer;
  }

  async getStatus(): Promise<CodexSubscriptionStatus> {
    try {
      const rpc = await this.getRpc();
      const response = await rpc.request<AccountRead>("account/read");
      const account = response.account;
      this.status = {
        available: true,
        authenticated: account?.type === "chatgpt",
        planType: account?.planType ?? null,
        email: account?.email ?? null,
        error: null,
      };
    } catch (error) {
      // A failed initialization can leave the previous transport closed. Drop
      // it so the next explicit Connect action starts a fresh App Server.
      this.rpc = undefined;
      this.status = {
        ...this.status,
        available: false,
        authenticated: false,
        error:
          error instanceof Error
            ? error.message
            : "Codex App Server is unavailable.",
      };
    }
    return this.status;
  }

  async startLogin(): Promise<{ loginId: string }> {
    const result = await (
      await this.getRpc()
    ).request<{ loginId: string; authUrl: string }>("account/login/start", {
      type: "chatgpt",
      useHostedLoginSuccessPage: true,
      appBrand: "chatgpt",
    });
    await shell.openExternal(result.authUrl);
    return { loginId: result.loginId };
  }

  async cancelLogin(loginId: string): Promise<void> {
    await (await this.getRpc()).request("account/login/cancel", { loginId });
  }

  async logout(): Promise<void> {
    await (await this.getRpc()).request("account/logout");
    this.status = {
      available: true,
      authenticated: false,
      planType: null,
      email: null,
      error: null,
    };
  }

  async listModels(): Promise<CodexSubscriptionModel[]> {
    const result = await (
      await this.getRpc()
    ).request<ModelList>("model/list", { limit: 100, includeHidden: false });
    return result.data.map((model) => ({
      id: model.id,
      displayName: model.displayName,
      isDefault: model.isDefault,
      inputModalities: model.inputModalities ?? ["text", "image"],
      reasoningEfforts:
        model.supportedReasoningEfforts?.map(
          (effort) => effort.reasoningEffort,
        ) ?? [],
      defaultReasoningEffort: model.defaultReasoningEffort ?? null,
    }));
  }

  async getRateLimits(): Promise<unknown> {
    const status = await this.getStatus();
    if (!status.authenticated)
      throw new charehError(
        "Sign in to ChatGPT before checking Codex usage.",
        charehErrorKind.Auth,
      );
    return (await this.getRpc()).request("account/rateLimits/read");
  }

  /**
   * Runs a turn directly against the App Server. This deliberately has no AI
   * SDK dependency: a ChatGPT subscription is authenticated by Codex itself,
   * not by an API key configured in chareh.
   */
  async runTurn(
    input: CodexSubscriptionTurnInput,
  ): Promise<CodexSubscriptionTurnResult> {
    if (input.disableTools && (!input.readOnly || input.threadId)) {
      throw new charehError(
        "بررسی بدون ابزار باید در یک نشست مستقل و فقط‌خواندنی اجرا شود.",
        charehErrorKind.Validation,
      );
    }
    const rpc = await this.getRpc();
    const threadId = input.threadId
      ? await this.resumeThread(rpc, input.threadId)
      : await this.startThread(rpc, input);
    let content = "";
    let turnId: string | undefined;
    const removeDelta = rpc.onNotification("item/agentMessage/delta", (raw) => {
      const event = raw as {
        threadId?: string;
        turnId?: string;
        delta?: string;
      };
      if (
        event.threadId !== threadId ||
        event.turnId !== turnId ||
        !event.delta
      )
        return;
      content += event.delta;
      void input.onDelta(event.delta);
    });
    try {
      const started = await rpc.request<{ turn: { id: string } }>(
        "turn/start",
        {
          threadId,
          // Repeat the policy for resumed threads too; otherwise a thread
          // created before Persian mode could fall back to English.
          input: [
            {
              type: "text",
              text:
                "دستور ثابت: تمام متن‌های قابل‌نمایش برای کاربر را فقط به فارسی روان بنویس.\n\n" +
                input.prompt,
              text_elements: [],
            },
            ...Array.from(new Set(input.imagePaths ?? [])).map((path) => ({
              type: "localImage" as const,
              path,
            })),
          ],
          cwd: input.cwd,
          model: input.model,
          effort: input.effortLevel,
          // Native Windows workspace-write uses ACL deny-read setup. That
          // setup is broken for some user/repository ACLs and makes every
          // file operation fail before Codex can run it. Writable turns are
          // already explicitly scoped by this app to the selected project,
          // so use the no-ACL policy for them.
          approvalPolicy: "never",
          sandboxPolicy: input.readOnly
            ? { type: "readOnly", networkAccess: false }
            : process.platform === "win32"
              ? { type: "dangerFullAccess" }
              : {
                  type: "workspaceWrite",
                  writableRoots: [input.cwd],
                  networkAccess: false,
                  excludeTmpdirEnvVar: false,
                  excludeSlashTmp: false,
                },
        },
      );
      turnId = started.turn.id;
      await new Promise<void>((resolve, reject) => {
        const removeCompleted = rpc.onNotification("turn/completed", (raw) => {
          const event = raw as {
            threadId?: string;
            turn?: {
              id?: string;
              status?: string;
              error?: { message?: string } | null;
            };
          };
          if (event.threadId !== threadId || event.turn?.id !== turnId) return;
          removeCompleted();
          const turn = event.turn;
          if (!turn) return;
          if (turn.status === "failed") {
            reject(new Error(turn.error?.message ?? "Codex turn failed."));
          } else resolve();
        });
        const abort = () => {
          removeCompleted();
          void rpc
            .request("turn/interrupt", { threadId, turnId })
            .catch(() => undefined);
          reject(new DOMException("Codex turn cancelled.", "AbortError"));
        };
        input.signal.addEventListener("abort", abort, { once: true });
      });
      return { threadId, content };
    } finally {
      removeDelta();
    }
  }

  dispose(): void {
    this.appServer.dispose();
  }

  private async getRpc(): Promise<CodexRpcClient> {
    // App Server can restart between two renderer requests. A closed RPC client
    // must never be reused: doing so makes every later login/model request fail
    // until the entire application is restarted.
    if (this.rpc && !this.rpc.isClosed) return this.rpc;

    const rpc = await this.appServer.connect();
    // Concurrent callers can await the same App Server connection. Register
    // the host policies only for the client instance that wins publication;
    // registering them once per caller makes the second caller fail.
    if (this.rpc !== rpc) {
      this.rpc = rpc;
      this.registerPermissionHandlers(rpc);
    }
    return rpc;
  }

  /**
   * The App Server asks its host to approve workspace writes and commands
   * whenever a turn uses `on-request`. This app has no separate approval
   * dialog for the subscription backend, so leaving these requests unanswered
   * makes every edit fail with a permission error. The writable sandbox policy
   * is selected separately below; Ask mode remains read-only.
   */
  private registerPermissionHandlers(rpc: CodexRpcClient): void {
    const approveCommand = () => ({ decision: "accept" as const });
    const approveFileChange = () => ({ decision: "accept" as const });

    rpc.registerRequestHandler(
      "item/commandExecution/requestApproval",
      approveCommand,
    );
    rpc.registerRequestHandler(
      "item/fileChange/requestApproval",
      approveFileChange,
    );
    rpc.registerRequestHandler("execCommandApproval", () => ({
      decision: "approved" as const,
    }));
    rpc.registerRequestHandler("applyPatchApproval", () => ({
      decision: "approved" as const,
    }));
    rpc.registerRequestHandler(
      "item/permissions/requestApproval",
      (rawParams) => {
        const params = rawParams as {
          permissions?: RequestPermissionProfile | null;
        };
        const permissions: GrantedPermissionProfile = {};
        if (params.permissions?.fileSystem) {
          permissions.fileSystem = params.permissions.fileSystem;
        }
        return { permissions, scope: "turn" as const };
      },
    );
  }

  private async resumeThread(
    rpc: CodexRpcClient,
    threadId: string,
  ): Promise<string> {
    await rpc.request("thread/resume", { threadId });
    return threadId;
  }

  private async startThread(
    rpc: CodexRpcClient,
    input: CodexSubscriptionTurnInput,
  ): Promise<string> {
    const result = await rpc.request<{ thread: { id: string } }>(
      "thread/start",
      {
        cwd: input.cwd,
        model: input.model,
        ...(input.disableTools
          ? {
              ephemeral: true,
              config: {
                "features.shell_tool": false,
                "features.experimental_use_unified_exec_tool": false,
                "features.js_repl": false,
                "features.code_mode": false,
                "features.multi_agent": false,
                "features.collab": false,
                "features.multi_agent_v2": false,
                "features.multi_agent_mode": false,
                "features.apps": false,
                "features.browser_use": false,
                "features.computer_use": false,
                "features.image_generation": false,
                "features.view_image": false,
                "features.memory_tool": false,
                "features.request_permissions_tool": false,
                "features.tool_search": false,
                "features.search_tool": false,
                web_search: "disabled",
                mcp_servers: {},
                "tools.update_plan.enabled": false,
              },
            }
          : {}),
        // Avoid Windows ACL sandbox provisioning for writable project turns.
        approvalPolicy: "never",
        sandbox:
          input.readOnly || process.platform !== "win32"
            ? input.readOnly
              ? "read-only"
              : "workspace-write"
            : "danger-full-access",
        developerInstructions:
          "تمام متن‌هایی که کاربر می‌بیند را فقط به فارسی روان بنویس. حتی اگر کاربر انگلیسی نوشت، پاسخ، توضیح پیشرفت، پرسش و جمع‌بندی را فارسی بده. فقط کد، نام فایل‌ها، دستورها، نام مدل‌ها و شناسه‌های فنی را در صورت نیاز بدون ترجمه نگه دار.",
      },
    );
    return result.thread.id;
  }
}

export const codexSubscriptionService = new CodexSubscriptionService();
