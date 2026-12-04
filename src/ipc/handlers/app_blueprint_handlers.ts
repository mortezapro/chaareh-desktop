import crypto from "node:crypto";
import log from "electron-log";
import { eq } from "drizzle-orm";
import { createTypedHandler } from "./base";
import {
  appBlueprintContracts,
  type AppBlueprintData,
  type AppBlueprintVisual,
} from "../types/app_blueprint";
import { broadcastToRegisteredWindows } from "../utils/window_broadcast";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { db } from "../../db";
import { apps, chats } from "../../db/schema";
import { migrateLegacyThemeId } from "@/shared/design-profile/migrations";

const logger = log.scope("app_blueprint_handlers");

// In-memory store for app blueprint data (keyed by chatId)
const appBlueprintStore = new Map<
  number,
  AppBlueprintData & { approved: boolean }
>();

export function getAppBlueprintForChat(chatId: number) {
  return appBlueprintStore.get(chatId);
}

export function setAppBlueprintForChat(chatId: number, data: AppBlueprintData) {
  appBlueprintStore.set(chatId, { ...data, approved: false });
}

export function deleteAppBlueprintForChat(chatId: number) {
  appBlueprintStore.delete(chatId);
}

export function updateAppBlueprintVisuals(
  chatId: number,
  visuals: AppBlueprintVisual[],
) {
  const plan = appBlueprintStore.get(chatId);
  if (plan) {
    plan.visuals = visuals;
  }
}

export function registerAppBlueprintHandlers() {
  createTypedHandler(appBlueprintContracts.approve, async (event, params) => {
    const plan = appBlueprintStore.get(params.chatId);
    if (!plan) {
      logger.warn(
        `No app blueprint found for chat ${params.chatId} on approve`,
      );
      return;
    }

    // Flip the per-app needs_app_blueprint flag so future chats in this app
    // skip the blueprint flow. Persist DB state BEFORE flipping the in-memory
    // `plan.approved` flag — if the DB write throws, the blueprint stays
    // unapproved in memory and the user can retry.
    const chat = await db.query.chats.findFirst({
      where: eq(chats.id, params.chatId),
      columns: { appId: true },
    });
    if (chat) {
      await db
        .update(apps)
        .set({
          needsAppBlueprint: false,
          themeId: plan.themeId || null,
          designProfileJson:
            plan.designProfile ?? migrateLegacyThemeId(plan.themeId || null),
        })
        .where(eq(apps.id, chat.appId));
    } else {
      logger.warn(
        `Chat ${params.chatId} not found when clearing needsAppBlueprint`,
      );
    }

    plan.approved = true;
    logger.info(`App blueprint approved for chat ${params.chatId}`);

    // Notify renderer that approval is confirmed
    broadcastToRegisteredWindows(event.sender, "app-blueprint:approved", {
      chatId: params.chatId,
    });
  });

  createTypedHandler(appBlueprintContracts.editField, async (_, params) => {
    const plan = appBlueprintStore.get(params.chatId);
    if (!plan) {
      logger.warn(
        `No app blueprint found for chat ${params.chatId} when editing field ${params.field}`,
      );
      return;
    }

    if (plan.approved) {
      throw new charehError(
        `Cannot edit approved app blueprint for chat ${params.chatId}`,
        charehErrorKind.Precondition,
      );
    }

    switch (params.field) {
      case "appName":
        plan.appName = params.value;
        break;
      case "templateId":
        plan.templateId = params.value;
        break;
      case "themeId":
        plan.themeId = params.value;
        break;
      case "designDirection":
        plan.designDirection = params.value;
        break;
      case "primaryColor":
        plan.primaryColor = params.value;
        break;
      default:
        logger.warn(`Unknown app blueprint field: ${params.field}`);
    }
  });

  createTypedHandler(appBlueprintContracts.editVisual, async (_, params) => {
    const plan = appBlueprintStore.get(params.chatId);
    if (!plan) {
      logger.warn(
        `No app blueprint found for chat ${params.chatId} when editing visual ${params.field}`,
      );
      return;
    }

    if (plan.approved) {
      throw new charehError(
        `Cannot edit approved app blueprint for chat ${params.chatId}`,
        charehErrorKind.Precondition,
      );
    }

    const visual = plan.visuals.find((v) => v.id === params.visualId);
    if (!visual) {
      logger.warn(
        `Visual ${params.visualId} not found in app blueprint for chat ${params.chatId}`,
      );
      return;
    }

    visual[params.field] = params.value;
  });

  createTypedHandler(
    appBlueprintContracts.editDesignProfile,
    async (_, params) => {
      const plan = appBlueprintStore.get(params.chatId);
      if (!plan) return;
      if (plan.approved) {
        throw new charehError(
          "Cannot edit an approved app blueprint",
          charehErrorKind.Precondition,
        );
      }
      plan.designProfile = params.profile;
      plan.themeId = params.profile.customThemeId
        ? `custom:${params.profile.customThemeId}`
        : (params.profile.designSystemId ?? "");
    },
  );

  createTypedHandler(appBlueprintContracts.addVisual, async (_, params) => {
    const plan = appBlueprintStore.get(params.chatId);
    if (!plan) {
      throw new charehError(
        `No app blueprint found for chat ${params.chatId} when adding visual`,
        charehErrorKind.NotFound,
      );
    }

    if (plan.approved) {
      throw new charehError(
        `Cannot add visual to approved app blueprint for chat ${params.chatId}`,
        charehErrorKind.Precondition,
      );
    }

    const visualId = `visual_${crypto.randomUUID().split("-")[0]}`;
    plan.visuals.push({
      id: visualId,
      type: params.type,
      description: params.description,
      prompt: params.prompt,
    });

    return { visualId };
  });

  createTypedHandler(appBlueprintContracts.removeVisual, async (_, params) => {
    const plan = appBlueprintStore.get(params.chatId);
    if (!plan) {
      logger.warn(
        `No app blueprint found for chat ${params.chatId} when removing visual`,
      );
      return;
    }

    if (plan.approved) {
      throw new charehError(
        `Cannot remove visual from approved app blueprint for chat ${params.chatId}`,
        charehErrorKind.Precondition,
      );
    }

    plan.visuals = plan.visuals.filter((v) => v.id !== params.visualId);
  });
}
