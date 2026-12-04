import { eq } from "drizzle-orm";
import { db } from "@/db";
import { chats } from "@/db/schema";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { getModelClient } from "@/ipc/utils/get_model_client";
import { resolveModelSelection } from "@/ipc/utils/model_effort";
import { getBuiltinLanguageModelCatalog } from "@/ipc/shared/remote_language_model_catalog";
import type { SubagentPersona } from "@/ipc/types";
import { readSettings } from "@/main/settings";
import type { AgentContext } from "../tools/types";
import { logger } from "./subagent_events";

export const MODELS = {
  explorer: { provider: "openai", name: "gpt-5.6-luna", effort: "high" },
  implementer: { provider: "openai", name: "gpt-5.6-luna", effort: "high" },
} as const;

export type RootImplementerProviderContext = Partial<
  Pick<AgentContext, "databaseProvider" | "frameworkType">
>;

export async function prepareImplementerRunContext(
  rootCtx: AgentContext,
): Promise<{
  systemPrompt?: string;
  contextOverrides?: Partial<AgentContext>;
  rootContextOverrides?: RootImplementerProviderContext;
}> {
  if (!rootCtx.refreshImplementerContext) {
    return {
      systemPrompt: rootCtx.implementerFallbackSystemPrompt,
      contextOverrides: { databaseProvider: null },
    };
  }
  try {
    const { systemPrompt, ...contextOverrides } =
      await rootCtx.refreshImplementerContext();
    return {
      systemPrompt,
      contextOverrides,
      rootContextOverrides: {
        databaseProvider: contextOverrides.databaseProvider,
        frameworkType: contextOverrides.frameworkType,
      },
    };
  } catch (error) {
    logger.warn(
      "Failed to refresh Implementer provider context; using the capability-aware fallback prompt",
      error,
    );
    return {
      systemPrompt: rootCtx.implementerFallbackSystemPrompt,
      contextOverrides: { databaseProvider: null },
    };
  }
}

export function syncRootImplementerProviderContext(
  rootCtx: AgentContext,
  rootContextOverrides: RootImplementerProviderContext | undefined,
): void {
  if (!rootContextOverrides) return;
  // Root-owned finalization must use
  // the same provider identity and availability that the child just refreshed.
  // Mutation bookkeeping remains owned by rootCtx.
  Object.assign(rootCtx, rootContextOverrides);
}

export async function managedSelectionForChat(
  chatId: number,
): Promise<AgentContext["managedModelSelection"]> {
  const chat = await db.query.chats.findFirst({ where: eq(chats.id, chatId) });
  const selection = chat?.modelSelection ?? readSettings().selectedModel;
  return selection.provider === "chareh-managed"
    ? resolveModelSelection({ model: selection })
    : undefined;
}

export async function reviewerSelectionForChat(
  chatId: number,
): Promise<NonNullable<AgentContext["managedModelSelection"]>> {
  const chat = await db.query.chats.findFirst({ where: eq(chats.id, chatId) });
  if (!chat)
    throw new charehError("گفت‌وگو پیدا نشد.", charehErrorKind.NotFound);
  return (
    chat.modelSelection ??
    resolveModelSelection({ model: readSettings().selectedModel })
  );
}

export function personaModelSettings(
  persona: SubagentPersona,
  managedModelSelection?: AgentContext["managedModelSelection"],
): ReturnType<typeof readSettings> & {
  selectedModel: import("@/lib/schemas").ModelSelection;
} {
  if (persona === "reviewer") {
    if (!managedModelSelection)
      throw new charehError(
        "مدل گفت‌وگو برای بررسی تغییرات مشخص نشده است.",
        charehErrorKind.Precondition,
      );
    return { ...readSettings(), selectedModel: managedModelSelection };
  }
  const defaults = MODELS[persona];
  return {
    ...readSettings(),
    selectedModel: managedModelSelection ?? {
      provider: defaults.provider,
      name: defaults.name,
      effortLevel: defaults.effort,
    },
    thinkingBudget: defaults.effort,
  };
}

export async function preflightPersonaModel(
  persona: SubagentPersona,
  managedModelSelection?: AgentContext["managedModelSelection"],
): Promise<void> {
  if (persona === "reviewer" && managedModelSelection) {
    if (managedModelSelection.provider === "codex-subscription") {
      const { codexSubscriptionService } =
        await import("@/ipc/services/codex_subscription/codex_subscription_service");
      if (!(await codexSubscriptionService.getStatus()).authenticated)
        throw new charehError(
          "برای بررسی تغییرات، ابتدا به حساب کدکس وارد شوید.",
          charehErrorKind.Auth,
        );
      return;
    }
    if (managedModelSelection.provider === "claude-subscription") {
      const { claudeSubscriptionService } =
        await import("@/ipc/services/claude_subscription/claude_subscription_service");
      if (!(await claudeSubscriptionService.getStatus()).authenticated)
        throw new charehError(
          "برای بررسی تغییرات، ابتدا به حساب کلاد وارد شوید.",
          charehErrorKind.Auth,
        );
      return;
    }
  }
  if (managedModelSelection) {
    const settings = personaModelSettings(persona, managedModelSelection);
    await getModelClient(
      settings.selectedModel,
      settings,
      settings.selectedModel,
    );
    return;
  }
  if (persona === "reviewer") {
    throw new charehError(
      "مدل گفت‌وگو برای بررسی تغییرات مشخص نشده است.",
      charehErrorKind.Precondition,
    );
  }
  const defaults = MODELS[persona];
  const catalog = await getBuiltinLanguageModelCatalog();
  const available = catalog.modelsByProvider[defaults.provider]?.some(
    (model) => model.apiName === defaults.name,
  );
  if (!available) {
    throw new charehError(
      `${persona} requires ${defaults.name}, which is not currently available. Check your چاره Pro model access and try again.`,
      charehErrorKind.Precondition,
    );
  }
  try {
    const settings = personaModelSettings(persona);
    await getModelClient(settings.selectedModel, settings);
  } catch (error) {
    throw new charehError(
      `${persona} could not start because ${defaults.name} is not configured. Check your چاره Pro model access and try again.`,
      charehErrorKind.Precondition,
      { cause: error },
    );
  }
}
