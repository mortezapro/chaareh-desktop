// @vitest-environment node
import { afterEach, expect, test, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
const state = vi.hoisted(() => ({ directory: "" }));
vi.mock("electron", () => ({ app: { isPackaged: false } }));
vi.mock("@/paths/paths", () => ({ getUserDataPath: () => state.directory }));
vi.mock("@/main/chareh_account_auth", () => ({
  accountSessionToken: async () => "central-session",
  accountManagedIdentity: async () => "account",
}));
vi.mock("../services/managed_admission", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/managed_admission")>()),
  confirmManagedAdmission: vi.fn(async () => {}),
}));
vi.mock("../services/task_observations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/task_observations")>()),
  awaitTaskApproval: vi.fn(async () => {}),
}));
import {
  createManagedModel,
  managedCatalogModel,
  managedStreamError,
  managedJSON,
} from "./managed_ai";

test("retries ambiguous tool-result delivery with the same idempotency key", async () => {
  const keys: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      keys.push(init.headers["Idempotency-Key"]);
      if (keys.length === 1) throw new TypeError("fetch failed");
      return new Response(null, { status: 204 });
    }),
  );
  await managedJSON("/runs/run/tool-results", { results: [] });
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});

test("does not replay a conversation creation after an ambiguous network failure", async () => {
  const fetch = vi.fn(async () => {
    throw new TypeError("fetch failed");
  });
  vi.stubGlobal("fetch", fetch);
  await expect(
    managedJSON("/conversations", { title: "test" }),
  ).rejects.toThrow("fetch failed");
  expect(fetch).toHaveBeenCalledTimes(1);
});
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { budgetMessages } from "@/lib/budget-messages";
import {
  awaitTaskApproval,
  taskApproval,
  resolveTaskApproval,
  requestTaskReestimate,
  taskObservation,
} from "../services/task_observations";
import {
  getManagedBinding,
  updateManagedBinding,
} from "../services/managed_task_store";
test("uses a neutral managed model identity", () => {
  expect(managedCatalogModel.apiName).toBe("chareh/ai");
  expect(managedCatalogModel.displayName).toBe("چاره پرو · پیشرفته");
});

test("aggregates confirmed usage when the server corrects an invalid tool batch", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-correction-"));
  const runId = "22222222-2222-4222-8222-222222222222";
  const conversationId = "11111111-1111-4111-8111-111111111111";
  await updateManagedBinding("account:991", () => ({
    conversationId,
    runId,
    requestId: "correction",
  }));
  const events = [
    ["step.started", { step: 1 }],
    ["usage.settled", { prompt_tokens: 10, completion_tokens: 2 }],
    ["run.queued", { status: "queued" }],
    ["step.started", { step: 2 }],
    ["text.delta", { text: "Done" }],
    ["usage.settled", { prompt_tokens: 20, completion_tokens: 3 }],
    ["run.completed", { status: "completed" }],
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith(`/runs/${runId}`))
        return Response.json({
          id: runId,
          conversationId,
          status: "running",
          step: 1,
        });
      if (url.endsWith("/events"))
        return new Response(
          events
            .map(
              ([type, data], i) =>
                `id: ${i + 1}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
            )
            .join(""),
        );
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const result = await createManagedModel().doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    providerOptions: {
      charehManaged: { chatId: 991, requestId: "correction" },
    },
  });
  const parts = [];
  for await (const part of result.stream) parts.push(part);
  expect(parts).toContainEqual(
    expect.objectContaining({ type: "text-delta", delta: "Done" }),
  );
  expect(parts).toContainEqual(
    expect.objectContaining({
      type: "finish",
      usage: expect.objectContaining({
        inputTokens: expect.objectContaining({ total: 30 }),
        outputTokens: expect.objectContaining({ total: 5 }),
      }),
    }),
  );
});

test("sends the selected Swift mode in preview and run admission", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-swift-"));
  const conversationId = "11111111-1111-4111-8111-111111111111";
  const starts: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/models"))
        return Response.json({
          generationEnabled: true,
          models: [{ id: "chareh/ai-fast" }],
        });
      if (url.endsWith("/conversations"))
        return Response.json({ id: conversationId });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 } });
      if (url.endsWith("/preview")) {
        starts.push(JSON.parse(String(init?.body)).start);
        return Response.json({
          ...previewFixture,
          tariffVersion: "chareh-fast-v1",
        });
      }
      if (url.endsWith("/runs")) {
        starts.push(JSON.parse(String(init?.body)));
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId,
          status: "queued",
        });
      }
      if (url.endsWith("/events"))
        return new Response("id: 1\nevent: run.completed\ndata: {}\n\n");
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const result = await createManagedModel("chareh/ai-fast").doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    maxOutputTokens: 32768,
    providerOptions: { charehManaged: { chatId: 990, requestId: "swift" } },
  });
  for await (const part of result.stream) {
    if (part.type === "error") throw part.error;
  }
  expect(starts).toHaveLength(2);
  expect(starts[0].trace).toEqual(starts[1].trace);
  expect(starts[1].trace).toMatchObject({
    requestId: expect.stringMatching(/^[a-f0-9]{64}$/),
    purpose: "main",
    promptVersion: "managed.v1",
  });
  for (const start of starts)
    expect(start).toMatchObject({
      model: "chareh/ai-fast",
      maxTokens: 32768,
      streamProtocol: "checkpoint_v1",
    });
});

test("rejects unavailable Swift mode before starting a paid run", async () => {
  const fetchMock = vi.fn(async (_url: string) =>
    Response.json({ generationEnabled: true, models: [{ id: "chareh/ai" }] }),
  );
  vi.stubGlobal("fetch", fetchMock);
  await expect(
    createManagedModel("chareh/ai-fast").doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    }),
  ).rejects.toThrow("فعال نشده");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/models$/);
});

test("preserves classified quota failures through SDK stream wrappers", () => {
  const cause = new charehError(
    budgetMessages.welcome_daily_limit,
    charehErrorKind.Precondition,
  );
  const wrapped = new Error("Failed to process successful response", { cause });
  expect(managedStreamError(wrapped)).toBe(cause);
  const unknown = new Error("Unclassified failure");
  expect(managedStreamError(unknown)).toBe(unknown);
});

test("a failed central run exposes its quota explanation instead of a successful-response parse error", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-quota-"));
  const runId = "22222222-2222-4222-8222-222222222222";
  const conversationId = "11111111-1111-4111-8111-111111111111";
  await updateManagedBinding("account:880", () => ({
    conversationId,
    runId,
    requestId: "quota",
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith(`/runs/${runId}`))
        return Response.json({ id: runId, conversationId, status: "failed" });
      if (url.endsWith("/events"))
        return new Response(
          'id: 1\nevent: run.failed\ndata: {"code":"welcome_daily_limit"}\n\n',
        );
      throw new Error("Unexpected route");
    }),
  );
  const result = await createManagedModel().doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    providerOptions: { charehManaged: { chatId: 880, requestId: "quota" } },
  });
  const consume = async () => {
    for await (const part of result.stream) {
      if (part.type === "error") throw part.error;
    }
  };
  await expect(consume()).rejects.toThrow(budgetMessages.welcome_daily_limit);
});
const previewFixture = {
  accountingVersion: "credits_v1",
  unit: "credits",
  teamId: null,
  walletId: null,
  fundingKind: "paid",
  asOf: "2026-10-23T12:00:00Z",
  estimatedInputTokens: "10",
  estimatedMinMicrocredits: "1",
  estimatedMaxMicrocredits: "10",
  maxSpendMicrocredits: "100000000",
  tariffVersion: "chareh-v1",
  availableMicrocredits: "100000000",
  reservedMicrocredits: "0",
  authorizedMicrocredits: "100000000",
  memberRemainingMicrocredits: null,
  warningPolicy: { version: "budget_preview_v1", percent: 80 },
  warnings: [],
  estimateOnly: true,
};

test.each([
  ["run.failed", "failed", "invalid_completion"],
  ["run.cancelled", "cancelled", "run_cancelled"],
  ["run.interrupted", "interrupted", "run_interrupted"],
])(
  "resolves legacy %s events without losing the failure reason",
  async (event, status, code) => {
    state.directory = await mkdtemp(path.join(tmpdir(), "managed-terminal-"));
    const runId = "22222222-2222-4222-8222-222222222222";
    const conversationId = "11111111-1111-4111-8111-111111111111";
    await updateManagedBinding("account:881", () => ({
      conversationId,
      runId,
      requestId: "terminal",
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith(`/runs/${runId}`))
          return Response.json({
            id: runId,
            conversationId,
            status,
            errorCode: status === "failed" ? code : null,
          });
        if (url.endsWith("/events"))
          return new Response(`id: 1\nevent: ${event}\ndata: {}\n\n`);
        throw new Error(`Unexpected route ${url}`);
      }),
    );
    const result = await createManagedModel().doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
      providerOptions: {
        charehManaged: { chatId: 881, requestId: "terminal" },
      },
    });
    await expect(
      (async () => {
        for await (const part of result.stream) {
          if (part.type === "error") throw part.error;
        }
      })(),
    ).rejects.toThrow(budgetMessages[code]);
  },
);

test("token budget pause ends the stream without cancelling the saved run", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-token-pause-"));
  const runId = "22222222-2222-4222-8222-222222222222",
    conversationId = "11111111-1111-4111-8111-111111111111";
  await updateManagedBinding("account:882", () => ({
    conversationId,
    runId,
    requestId: "paused",
  }));
  const routes: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      routes.push(url);
      if (url.endsWith(`/runs/${runId}`))
        return Response.json({
          id: runId,
          conversationId,
          status: "budget_paused",
          errorCode: "task_budget_limit",
        });
      if (url.endsWith("/events"))
        return new Response(
          'id: 4\nevent: run.budget_paused\ndata: {"errorCode":"task_budget_limit"}\n\n',
        );
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const result = await createManagedModel().doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
    providerOptions: { charehManaged: { chatId: 882, requestId: "paused" } },
  });
  await expect(
    (async () => {
      for await (const part of result.stream) {
        if (part.type === "error") throw part.error;
      }
    })(),
  ).rejects.toThrow(budgetMessages.task_budget_limit);
  expect(routes.some((url) => url.endsWith("/cancel"))).toBe(false);
  expect((await getManagedBinding("account:882"))?.lastEvent).toBe("4");
  expect(taskObservation("account:882")?.phase).toBe("budget_paused");
});

test("shares task budget across synthesis passes and child runs but not a new user turn", async () => {
  state.directory = await mkdtemp(
    path.join(tmpdir(), "managed-task-identity-"),
  );
  const taskIds: string[] = [];
  const conversationId = "11111111-1111-4111-8111-111111111111";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/conversations"))
        return Response.json({ id: conversationId });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 }, messages: [] });
      if (url.endsWith("/preview")) return Response.json(previewFixture);
      if (url.endsWith("/runs")) {
        const start = JSON.parse(String(init.body));
        taskIds.push(start.taskId);
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId,
          status: "queued",
        });
      }
      if (url.includes("/runs/") && !url.endsWith("/events"))
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId,
          status: "completed",
        });
      if (url.endsWith("/events"))
        return new Response("id: 1\nevent: run.completed\ndata: {}\n\n");
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const model = createManagedModel();
  const call = async (
    chatId: number,
    requestId: string,
    text: string,
    approvalChatId?: number,
  ) => {
    const result = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text }] }],
      providerOptions: {
        charehManaged: {
          chatId,
          requestId,
          ...(approvalChatId ? { approvalChatId } : {}),
        },
      },
    });
    for await (const _ of result.stream) {
      /*drain*/
    }
  };
  await call(883, "root-turn", "Build a dashboard");
  await call(883, "root-turn", "Synthetic todo follow-up");
  await call(884, "child-turn", "Inspect routes", 883);
  expect(taskIds).toHaveLength(3);
  expect(new Set(taskIds).size).toBe(1);
  await call(883, "new-turn", "Build a different feature");
  expect(taskIds[3]).not.toBe(taskIds[0]);
});

test("a preview failure leaves a recoverable explanation and starts no run", async () => {
  state.directory = await mkdtemp(
    path.join(tmpdir(), "managed-preview-failure-"),
  );
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith("/conversations"))
        return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 }, messages: [] });
      if (url.endsWith("/preview"))
        return Response.json(
          { error: { message: "Estimate temporarily unavailable" } },
          { status: 503 },
        );
      throw Error("Unexpected route");
    }),
  );
  await expect(
    createManagedModel().doStream({
      prompt: [
        { role: "user", content: [{ type: "text", text: "Prepare a task" }] },
      ],
      providerOptions: {
        charehManaged: { chatId: 779, requestId: "preview-failure" },
      },
    }),
  ).rejects.toThrow();
  expect(calls.some((url) => url.endsWith("/runs"))).toBe(false);
  expect(taskObservation("account:779")).toMatchObject({
    phase: "interrupted",
    error: "cost_preview_failed",
  });
});

test("re-estimates the same task with a revised cap and requires a fresh decision before starting", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-reestimate-"));
  const actual = await vi.importActual<
    typeof import("../services/task_observations")
  >("../services/task_observations");
  vi.mocked(awaitTaskApproval)
    .mockImplementationOnce(actual.awaitTaskApproval)
    .mockImplementationOnce(actual.awaitTaskApproval);
  const previews: Record<string, unknown>[] = [];
  const starts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/conversations"))
        return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 }, messages: [] });
      if (url.endsWith("/preview")) {
        const start = JSON.parse(String(init.body)).start;
        previews.push(start);
        return Response.json({
          ...previewFixture,
          warnings: ["member_limit"],
          maxSpendMicrocredits: start.maxSpendMicrocredits,
        });
      }
      if (url.endsWith("/runs")) {
        starts.push(JSON.parse(String(init.body)));
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId: "11111111-1111-4111-8111-111111111111",
          status: "queued",
        });
      }
      if (url.endsWith("/events"))
        return new Response("id: 1\nevent: run.completed\ndata: {}\n\n", {
          headers: { "Content-Type": "text/event-stream" },
        });
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const completion = createManagedModel()
    .doStream({
      prompt: [
        {
          role: "user",
          content: [{ type: "text", text: "Build the same task" }],
        },
      ],
      providerOptions: {
        charehManaged: { chatId: 778, requestId: "revise-budget" },
      },
    })
    .then(async (result) => {
      for await (const _part of result.stream) {
        /* drain */
      }
    });
  await vi.waitFor(() => expect(taskApproval("account:778")).not.toBeNull());
  const old = taskApproval("account:778")!;
  requestTaskReestimate("account:778", old.id, "25500000");
  await vi.waitFor(() =>
    expect(taskApproval("account:778")?.id).not.toBe(old.id),
  );
  await vi.waitFor(() => expect(taskApproval("account:778")).not.toBeNull());
  expect(starts).toHaveLength(0);
  expect(previews).toHaveLength(2);
  expect(previews[1]).toEqual({
    ...previews[0],
    maxSpendMicrocredits: "25500000",
    customSpendingCap: true,
  });
  expect(() => resolveTaskApproval("account:778", old.id, true)).toThrow();
  const fresh = taskApproval("account:778")!;
  expect(fresh.preview.maxSpendMicrocredits).toBe("25500000");
  resolveTaskApproval("account:778", fresh.id, true);
  await completion;
  expect(starts).toEqual([previews[1]]);
});

test.each([true, false])(
  "starts no paid run before the real cost decision (approve=%s)",
  async (approved) => {
    const chatId = approved ? 777 : 977;
    const approvalKey = `account:${chatId}`;
    state.directory = await mkdtemp(path.join(tmpdir(), "managed-cost-"));
    const actual = await vi.importActual<
      typeof import("../services/task_observations")
    >("../services/task_observations");
    vi.mocked(awaitTaskApproval).mockImplementationOnce(
      actual.awaitTaskApproval,
    );
    const calls: string[] = [];
    const payloads: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push(url);
        if (url.endsWith("/conversations"))
          return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
        if (url.endsWith("/messages"))
          return Response.json({ conversation: { version: 0 }, messages: [] });
        if (url.endsWith("/preview")) {
          payloads.push(JSON.parse(String(init.body)).start);
          return Response.json({
            ...previewFixture,
            warnings: ["member_limit"],
          });
        }
        if (url.endsWith("/runs")) {
          payloads.push(JSON.parse(String(init.body)));
          return Response.json({
            id: "22222222-2222-4222-8222-222222222222",
            conversationId: "11111111-1111-4111-8111-111111111111",
            status: "queued",
          });
        }
        if (url.endsWith("/events"))
          return new Response("id: 1\nevent: run.completed\ndata: {}\n\n", {
            headers: { "Content-Type": "text/event-stream" },
          });
        throw new Error(`Unexpected route ${url}`);
      }),
    );
    const completion = createManagedModel()
      .doStream({
        prompt: [
          { role: "user", content: [{ type: "text", text: "Build my task" }] },
        ],
        providerOptions: {
          charehManaged: { chatId, requestId: "cost-review" },
        },
      })
      .then(
        async (result) => {
          for await (const _part of result.stream) {
            /* drain */
          }
          return "completed";
        },
        () => "cancelled",
      );
    await vi.waitFor(() => expect(taskApproval(approvalKey)).not.toBeNull());
    expect(calls.some((url) => url.endsWith("/runs"))).toBe(false);
    expect(
      (await getManagedBinding(approvalKey))?.pendingStart,
    ).toBeUndefined();
    const approval = taskApproval(approvalKey)!;
    expect(approval.preview).toEqual({
      ...previewFixture,
      warnings: ["member_limit"],
    });
    resolveTaskApproval(approvalKey, approval.id, approved);
    expect(await completion).toBe(approved ? "completed" : "cancelled");
    expect(calls.filter((url) => url.endsWith("/runs"))).toHaveLength(
      approved ? 1 : 0,
    );
    if (approved) expect(payloads[1]).toEqual(payloads[0]);
    expect(taskApproval(approvalKey)).toBeNull();
  },
);

test("cancels the persisted run when the local caller aborts without starting another run", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-ai-"));
  const abort = new AbortController();
  const calls: string[] = [];
  let ready!: () => void;
  const connected = new Promise<void>((resolve) => {
    ready = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url.endsWith("/conversations"))
        return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 }, messages: [] });
      if (url.endsWith("/preview")) return Response.json(previewFixture);
      if (url.endsWith("/runs"))
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId: "11111111-1111-4111-8111-111111111111",
          status: "queued",
        });
      if (url.endsWith("/cancel")) return new Response(null, { status: 204 });
      if (url.endsWith("/events"))
        return new Response(
          new ReadableStream({
            start(controller) {
              init.signal?.addEventListener(
                "abort",
                () =>
                  controller.error(new DOMException("Aborted", "AbortError")),
                { once: true },
              );
              ready();
            },
          }),
        );
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const result = await createManagedModel().doStream({
    abortSignal: abort.signal,
    prompt: [{ role: "user", content: [{ type: "text", text: "Hello" }] }],
    providerOptions: {
      charehManaged: { chatId: 999, requestId: "cancel-test" },
    },
  });
  const consume = (async () => {
    try {
      for await (const _part of result.stream) {
        /* drain */
      }
    } catch {
      /* caller cancellation */
    }
  })();
  await connected;
  abort.abort();
  await consume;
  await vi.waitFor(() =>
    expect(calls.filter((url) => url.endsWith("/cancel"))).toHaveLength(1),
  );
  expect(calls.filter((url) => url.endsWith("/runs"))).toHaveLength(1);
  expect(calls.filter((url) => url.endsWith("/events"))).toHaveLength(1);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  if (state.directory)
    await rm(state.directory, { recursive: true, force: true });
});
test("adapts central durable events to the AI SDK without exposing provider credentials", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-ai-"));
  const calls: string[] = [];
  const submitted: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push(url);
      expect(new Headers(init.headers).get("Authorization")).toBe(
        "Bearer central-session",
      );
      if (url.endsWith("/conversations"))
        return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 }, messages: [] });
      if (url.endsWith("/preview")) {
        submitted.push(JSON.parse(String(init.body)).start);
        return Response.json({
          ...previewFixture,
          warnings: ["large_context"],
        });
      }
      if (url.endsWith("/runs")) {
        submitted.push(JSON.parse(String(init.body)));
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId: "11111111-1111-4111-8111-111111111111",
          status: "queued",
        });
      }
      if (url.endsWith("/events"))
        return new Response(
          'id: 1\nevent: text.delta\ndata: {"text":"Hello"}\n\nid: 2\nevent: usage.settled\ndata: {"prompt_tokens":10,"completion_tokens":2,"prompt_cache_hit_tokens":0,"prompt_cache_miss_tokens":10}\n\nid: 3\nevent: run.completed\ndata: {}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        );
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const result = await createManagedModel().doStream({
    prompt: [
      { role: "system", content: "Project instructions" },
      {
        role: "user",
        content: [{ type: "text", text: "Compacted decisions" }],
      },
      {
        role: "assistant",
        content: [{ type: "text", text: "Earlier answer" }],
      },
      { role: "user", content: [{ type: "text", text: "Hi" }] },
    ],
    providerOptions: {
      charehManaged: { chatId: 123, requestId: "request-one" },
    },
  });
  const parts: unknown[] = [];
  for await (const part of result.stream) parts.push(part);
  expect(parts).toContainEqual(
    expect.objectContaining({ type: "text-delta", delta: "Hello" }),
  );
  expect(calls.filter((url) => url.endsWith("/runs"))).toHaveLength(1);
  expect(submitted).toHaveLength(2);
  expect(submitted[0]).toEqual(submitted[1]);
  expect(submitted[1].modelMessages).toEqual([
    { role: "system", content: "Project instructions" },
    { role: "user", content: "Compacted decisions" },
    { role: "assistant", content: "Earlier answer" },
    { role: "user", content: "Hi" },
  ]);
});

test("sends refreshed context and tool calls on continuation", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-ai-"));
  const conversationId = "11111111-1111-4111-8111-111111111111";
  const runId = "22222222-2222-4222-8222-222222222222";
  let continuation: Record<string, unknown> | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/conversations"))
        return Response.json({ id: conversationId });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 }, messages: [] });
      if (url.endsWith("/preview")) return Response.json(previewFixture);
      if (url.endsWith("/runs"))
        return Response.json({ id: runId, conversationId, status: "queued" });
      if (url.endsWith(`/runs/${runId}`))
        return Response.json({
          id: runId,
          conversationId,
          status: "awaiting_tool_results",
          lastEventId: 2,
        });
      if (url.endsWith("/tool-results")) {
        continuation = JSON.parse(String(init.body));
        return Response.json({ accepted: true });
      }
      if (url.endsWith("/events?after=2"))
        return new Response(
          'id: 3\nevent: text.delta\ndata: {"text":"Verified"}\n\nid: 4\nevent: run.completed\ndata: {}\n\n',
        );
      if (url.endsWith("/events"))
        return new Response(
          'id: 1\nevent: tool_call.delta\ndata: {"index":0,"callId":"call-1","name":"read_file","text":"{}"}\n\nid: 2\nevent: run.awaiting_tool_results\ndata: {}\n\n',
        );
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const model = createManagedModel();
  const providerOptions = {
    charehManaged: { chatId: 124, requestId: "continuation-request" },
  };
  const first = await model.doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "Inspect" }] }],
    providerOptions,
  });
  for await (const _ of first.stream) {
    /* consume tool events */
  }
  const next = await model.doStream({
    providerOptions,
    tools: [
      {
        type: "function",
        name: "write_file",
        inputSchema: {
          type: "object",
          properties: { path: { type: "string" } },
          required: ["path"],
        },
      },
    ],
    prompt: [
      { role: "system", content: "Updated project instructions" },
      {
        role: "user",
        content: [{ type: "text", text: "Compacted task decisions" }],
      },
      {
        role: "assistant",
        content: [
          {
            type: "tool-call",
            toolCallId: "call-1",
            toolName: "read_file",
            input: {},
          },
        ],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "call-1",
            toolName: "read_file",
            output: { type: "text", value: "file contents" },
          },
        ],
      },
      { role: "user", content: [{ type: "text", text: "Injected reminder" }] },
    ],
  });
  for await (const _ of next.stream) {
    /* consume final answer */
  }
  expect(continuation?.results).toEqual([
    { role: "tool", tool_call_id: "call-1", content: "file contents" },
  ]);
  expect(continuation?.tools).toEqual([
    {
      type: "function",
      function: {
        name: "write_file",
        parameters: {
          type: "object",
          properties: { path: { type: "string" } },
          required: ["path"],
        },
      },
    },
  ]);
  expect(continuation?.modelMessages).toEqual([
    { role: "system", content: "Updated project instructions" },
    { role: "user", content: "Compacted task decisions" },
    {
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "call-1",
          type: "function",
          function: { name: "read_file", arguments: "{}" },
        },
      ],
    },
    { role: "tool", tool_call_id: "call-1", content: "file contents" },
    { role: "user", content: "Injected reminder" },
  ]);
});

test("reconnects at its cursor and repairs missing preview from checkpoint without duplicating text or creating another run", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-ai-"));
  const urls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      if (url.endsWith("/conversations"))
        return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      if (url.endsWith("/messages"))
        return Response.json({ conversation: { version: 0 }, messages: [] });
      if (url.endsWith("/preview")) return Response.json(previewFixture);
      if (url.endsWith("/runs"))
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId: "11111111-1111-4111-8111-111111111111",
          status: "queued",
        });
      if (url.endsWith("/events"))
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  'id: 1\nevent: text.delta\ndata: {"text":"Hello "}\n\n',
                ),
              );
              setTimeout(
                () => controller.error(new Error("connection lost")),
                5,
              );
            },
          }),
        );
      if (url.endsWith("/events?after=1"))
        return new Response(
          'id: 1\nevent: text.delta\ndata: {"text":"Hello "}\n\nid: 3\nevent: run.completed\ndata: {"checkpoint":true,"message":{"content":"Hello world"}}\n\n',
        );
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const result = await createManagedModel().doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
    providerOptions: { charehManaged: { chatId: 50, requestId: "reconnect" } },
  });
  let text = "";
  for await (const part of result.stream)
    if (part.type === "text-delta") text += part.delta;
  expect(text).toBe("Hello world");
  expect(urls.filter((url) => url.endsWith("/runs"))).toHaveLength(1);
  expect(urls.some((url) => url.endsWith("/events?after=1"))).toBe(true);
});

test.each([false, true])(
  "recovers the pending tool batch after restart without restarting the request (checkpoint=%s)",
  async (useCheckpoint) => {
    state.directory = await mkdtemp(path.join(tmpdir(), "managed-ai-"));
    const conversationId = "11111111-1111-4111-8111-111111111111";
    const runId = "22222222-2222-4222-8222-222222222222";
    await updateManagedBinding("account:51", () => ({
      conversationId,
      runId,
      requestId: "original",
      recover: true,
      stepStart: "10",
    }));
    const urls: string[] = [];
    let accepted = false;
    let rejectResults = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        urls.push(url);
        if (url.endsWith(`/runs/${runId}`))
          return Response.json({
            id: runId,
            conversationId,
            status: "awaiting_tool_results",
            lastEventId: 12,
          });
        if (url.endsWith("/events?after=10"))
          return new Response(
            useCheckpoint
              ? 'id: 12\nevent: run.awaiting_tool_results\ndata: {"checkpoint":true,"message":{"tool_calls":[{"id":"pending","function":{"name":"read_file","arguments":"{}"}}]}}\n\n'
              : 'id: 11\nevent: tool_call.delta\ndata: {"index":0,"callId":"pending","name":"read_file","text":"{}"}\n\nid: 12\nevent: run.awaiting_tool_results\ndata: {}\n\n',
          );
        if (url.endsWith("/tool-results")) {
          expect(JSON.parse(String(init.body)).results).toEqual([
            {
              role: "tool",
              tool_call_id: "pending",
              content: "current contents",
            },
          ]);
          if (rejectResults) {
            rejectResults = false;
            return Response.json(
              {
                error: {
                  code: "invalid_model_context",
                  message: "Retry results",
                },
              },
              { status: 400 },
            );
          }
          accepted = true;
          return Response.json({ accepted: true });
        }
        if (url.endsWith("/events?after=12")) {
          expect(accepted).toBe(true);
          return new Response(
            'id: 13\nevent: text.delta\ndata: {"text":"Recovered"}\n\nid: 14\nevent: run.completed\ndata: {}\n\n',
          );
        }
        throw new Error(`Recovery must not start or fund another run: ${url}`);
      }),
    );
    const model = createManagedModel();
    const providerOptions = {
      charehManaged: { chatId: 51, requestId: "new-desktop-turn" },
    };
    const first = await model.doStream({
      providerOptions,
      prompt: [{ role: "user", content: [{ type: "text", text: "Resume" }] }],
    });
    const parts = [];
    for await (const part of first.stream) parts.push(part);
    expect(parts).toContainEqual(
      expect.objectContaining({ type: "tool-call", toolCallId: "pending" }),
    );
    const continuation: Parameters<typeof model.doStream>[0] = {
      providerOptions,
      prompt: [
        { role: "user", content: [{ type: "text", text: "Resume" }] },
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: "pending",
              toolName: "read_file",
              input: {},
            },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: "pending",
              toolName: "read_file",
              output: { type: "text", value: "current contents" },
            },
          ],
        },
      ],
    };
    await expect(model.doStream(continuation)).rejects.toThrow();
    expect((await getManagedBinding("account:51"))?.stepStart).toBe("10");
    const next = await model.doStream(continuation);
    let text = "";
    for await (const part of next.stream)
      if (part.type === "text-delta") text += part.delta;
    expect(text).toBe("Recovered");
    expect((await getManagedBinding("account:51"))?.requestId).toBe("original");
    expect(urls.filter((url) => url.endsWith("/tool-results"))).toHaveLength(2);
  },
);

test("replays an approved start with its original payload and idempotency key when the POST response was lost", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-ai-"));
  const posts: { key: string | null; body: string }[] = [];
  let previews = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/conversations"))
        return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      if (url.endsWith("/messages"))
        return Response.json({
          conversation: { version: posts.length },
          messages: [],
        });
      if (url.endsWith("/preview")) {
        previews++;
        return Response.json(previewFixture);
      }
      if (url.endsWith("/runs")) {
        posts.push({
          key: new Headers(init.headers).get("Idempotency-Key"),
          body: String(init.body),
        });
        if (posts.length === 1)
          throw new Error("response lost after server accepted");
        return Response.json({
          id: "22222222-2222-4222-8222-222222222222",
          conversationId: "11111111-1111-4111-8111-111111111111",
          status: "queued",
        });
      }
      if (url.endsWith("/events"))
        return new Response(
          'id: 1\nevent: text.delta\ndata: {"text":"saved"}\n\nid: 2\nevent: run.completed\ndata: {}\n\n',
        );
      throw new Error(`Unexpected route ${url}`);
    }),
  );
  const model = createManagedModel();
  await expect(
    model.doStream({
      prompt: [
        { role: "user", content: [{ type: "text", text: "Original request" }] },
      ],
      providerOptions: {
        charehManaged: { chatId: 52, requestId: "start-original" },
      },
    }),
  ).rejects.toThrow();
  expect((await getManagedBinding("account:52"))?.pendingStart).toBeDefined();
  await updateManagedBinding("account:52", (binding) => ({
    ...binding!,
    recover: true,
  }));
  const recovered = await model.doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "Resume" }] }],
    providerOptions: { charehManaged: { chatId: 52, requestId: "start-new" } },
  });
  for await (const _ of recovered.stream) {
    /* drain replay */
  }
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  expect(previews).toBe(1);
  expect((await getManagedBinding("account:52"))?.pendingStart).toBeUndefined();
});

test("reports a budget pause immediately and preserves the run for resuming", async () => {
  state.directory = await mkdtemp(path.join(tmpdir(), "managed-ai-"));
  const conversationId = "11111111-1111-4111-8111-111111111111";
  const runId = "22222222-2222-4222-8222-222222222222";
  await updateManagedBinding("account:53", () => ({
    conversationId,
    runId,
    requestId: "budget",
  }));
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith(`/runs/${runId}`))
      return Response.json({
        id: runId,
        conversationId,
        status: "budget_paused",
      });
    if (url.endsWith("/events"))
      return new Response(
        new ReadableStream({
          start(controller) {
            const encode = (value: string) => new TextEncoder().encode(value);
            controller.enqueue(
              encode("id: 1\nevent: run.budget_paused\ndata: {}\n\n"),
            );
          },
        }),
      );
    throw new Error(`Unexpected route ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  const result = await createManagedModel().doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "Work" }] }],
    providerOptions: { charehManaged: { chatId: 53, requestId: "budget" } },
  });
  await expect(
    (async () => {
      for await (const _ of result.stream) {
        /* drain until the pause */
      }
    })(),
  ).rejects.toThrow(budgetMessages.task_budget_limit);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
