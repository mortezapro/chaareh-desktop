import { managedAIContracts } from "../types/managed_ai";
import { createTypedHandler } from "./base";
import { managedJSON } from "../utils/managed_ai";
import { db } from "@/db";
import { eq } from "drizzle-orm";
import { chats } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { creditFunding } from "../services/credit_billing";
import { managedRequest } from "../utils/managed_ai";

export function registerManagedAIHandlers() {
  createTypedHandler(managedAIContracts.models, async () =>
    managedAIContracts.models.output.parse(await managedJSON("/models")),
  );
  createTypedHandler(managedAIContracts.usage, async () =>
    managedAIContracts.usage.output.parse(await managedJSON("/usage")),
  );
  createTypedHandler(managedAIContracts.preview, async (_event, input) =>
    managedAIContracts.preview.output.parse(
      await managedJSON("/preview", {
        ...input,
        start: { ...(await creditFunding()), ...input.start },
      }),
    ),
  );
  createTypedHandler(managedAIContracts.list, async () =>
    managedAIContracts.list.output.parse(await managedJSON("/conversations")),
  );
  createTypedHandler(managedAIContracts.messages, async (_event, input) =>
    managedAIContracts.messages.output.parse(
      await managedJSON(`/conversations/${input.conversationId}/messages`),
    ),
  );
  createTypedHandler(managedAIContracts.create, async (_event, input) =>
    managedAIContracts.create.output.parse(
      await managedJSON("/conversations", input),
    ),
  );
  createTypedHandler(managedAIContracts.start, async (_event, input) =>
    managedAIContracts.start.output.parse(
      await managedJSON(`/conversations/${input.conversationId}/runs`, {
        model: input.model,
        content: input.content,
        expectedVersion: input.expectedVersion,
        ...(await creditFunding()),
        ...(input.customSpendingCap !== undefined
          ? { customSpendingCap: input.customSpendingCap }
          : {}),
        ...(input.teamId !== undefined ? { teamId: input.teamId } : {}),
        ...(input.maxSpendMicrocredits
          ? { maxSpendMicrocredits: input.maxSpendMicrocredits }
          : {}),
      }),
    ),
  );
  createTypedHandler(managedAIContracts.run, async (_event, input) =>
    managedAIContracts.run.output.parse(
      await managedJSON(`/runs/${input.runId}`),
    ),
  );
  createTypedHandler(managedAIContracts.activeRuns, async () =>
    managedAIContracts.activeRuns.output.parse(await managedJSON("/runs")),
  );
  createTypedHandler(managedAIContracts.increaseCap, async (_event, input) => {
    const response = await managedRequest(
      `/runs/${input.runId}/budget`,
      { maxSpendMicrocredits: input.maxSpendMicrocredits },
      "POST",
      AbortSignal.timeout(30000),
      input.idempotencyKey,
    );
    return managedAIContracts.increaseCap.output.parse(await response.json());
  });
  createTypedHandler(managedAIContracts.cancel, async (_event, input) => {
    await managedJSON(`/runs/${input.runId}/cancel`, {});
  });
  createTypedHandler(managedAIContracts.remove, async (_event, input) => {
    await managedJSON(
      `/conversations/${input.conversationId}`,
      undefined,
      "DELETE",
    );
  });
  createTypedHandler(managedAIContracts.importLocal, async (_event, input) => {
    const chat = await db.query.chats.findFirst({
      where: eq(chats.id, input.chatId),
      with: { messages: true },
    });
    if (!chat)
      throw new charehError(
        "Local conversation not found.",
        charehErrorKind.NotFound,
      );
    return managedAIContracts.importLocal.output.parse(
      await managedJSON("/conversations/import", {
        sourceId: `electron:${chat.id}:${chat.createdAt.toISOString()}`,
        title: chat.title || "Imported desktop conversation",
        messages: chat.messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
      }),
    );
  });
}
