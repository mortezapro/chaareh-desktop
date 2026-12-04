import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import { detectRuntime } from "@/ipc/services/runtime_adapters/detect_runtime";
import { randomUUID } from "node:crypto";
import { getcharehAppPath } from "@/paths/paths";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
import {
  runningApps,
  setCurrentlySelectedAppId,
} from "@/ipc/utils/process_manager";
import {
  ensureProxyForRunningApp,
  formatCloudSandboxError,
} from "@/ipc/services/app_runtime_service";
import { getIpcAppRuntimeOutput } from "@/ipc/services/app_runtime_transport";
import { endRecordingForApp } from "@/ipc/services/recording_registry";
import { sameInvocationRef } from "@/state_machines/invocation_ref";
import {
  createCloudSandboxShareLink,
  getCloudSandboxStatus,
} from "@/ipc/utils/cloud_sandbox_provider";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import { appRunActorService } from "@/ipc/services/app_run_actor_service";
import type { AppContractHandler } from "./handler_types";
import { ensureAppOffTestBranch } from "./test_branch_recovery";
import { logger } from "./logging";

export const handleGetRuntimeInfo: AppContractHandler<
  typeof appContracts.getRuntimeInfo
> = async (_, appId) =>
  appOperationCoordinator.run(
    {
      appId,
      operation: "inspect-runtime",
      resources: [readAppResource("app-path")],
    },
    async () => {
      const record = await db.query.apps.findFirst({
        where: eq(apps.id, appId),
      });
      if (!record)
        throw new charehError("App not found", charehErrorKind.NotFound);
      if (record.startCommand?.trim())
        return {
          framework: "node" as const,
          label: "Custom command",
          requiresNode: false,
        };
      const { framework, label, requiresNode } = await detectRuntime(
        getcharehAppPath(record.path),
      );
      return { framework, label, requiresNode };
    },
  );

export const handleRunApp: AppContractHandler<
  typeof appContracts.runApp
> = async (_, params) => {
  // A recording owns the resources ensureAppOffTestBranch uses for its whole
  // lifetime. End it first, just like Stop/Restart, so Run cannot queue behind
  // a session that only the user ending that very session would release.
  await endRecordingForApp(params.appId, "app-stopped", {
    skipRestart: true,
  });

  // Restart refuses to relaunch onto a `.env.local` isolation teardown
  // couldn't restore; so must Run, or the refusal is trivially routed around
  // by stopping the app and starting it again.
  await ensureAppOffTestBranch(params.appId);
  await appRunActorService.dispatchStart(params.appId, {
    operationId: params.invocationRef?.operationId ?? randomUUID(),
    startedAt: Date.now(),
  });
};

export const handleStopApp: AppContractHandler<
  typeof appContracts.stopApp
> = async (_, { appId }) => {
  // A recording session holds this app's lock until it ends, so stopping
  // would sit behind it for up to 30 minutes. The recording exists to observe
  // the running app; the app stopping ends it. `skipRestart` because the app
  // is on its way down — teardown still restores `.env.local`, it just
  // doesn't bring the dev server back up for us to stop again.
  const { envRestored } = await endRecordingForApp(appId, "app-stopped", {
    skipRestart: true,
  });
  if (!envRestored) {
    // Not a refusal — the app is going down either way, and refusing would
    // leave it running. The user already gets this as an error toast via
    // `recording:ended`; this is the main-process trail for diagnosing why a
    // later Run comes up on the wrong database.
    logger.error(
      `App ${appId}: isolation teardown couldn't restore .env.local while stopping; the app is still pointed at the temporary test branch`,
    );
  }
  const snapshot = await appRunActorService.getRunState(appId);
  if (snapshot.type === "idle") return;
  await appRunActorService.dispatchStop(appId, {
    operationId: randomUUID(),
    startedAt: Date.now(),
    activeInvocationRef: snapshot.invocationRef,
  });
};

export const handleGetCloudSandboxStatus: AppContractHandler<
  typeof appContracts.getCloudSandboxStatus
> = async (event, params) => {
  const { appId } = params;
  const appInfo = runningApps.get(appId);

  if (!appInfo || appInfo.mode !== "cloud" || !appInfo.cloudSandboxId) {
    return null;
  }
  const sandboxId = appInfo.cloudSandboxId;
  const invocationRef = appInfo.invocationRef;

  try {
    const status = await getCloudSandboxStatus(sandboxId);
    const latestAppInfo = runningApps.get(appId);
    const sameInvocation = invocationRef
      ? !!latestAppInfo?.invocationRef &&
        sameInvocationRef(latestAppInfo.invocationRef, invocationRef)
      : !latestAppInfo?.invocationRef;
    if (
      latestAppInfo !== appInfo ||
      latestAppInfo.cloudSandboxId !== sandboxId ||
      !sameInvocation
    ) {
      return null;
    }
    const previewChanged =
      appInfo.cloudPreviewUrl !== status.previewUrl ||
      appInfo.cloudPreviewAuthToken !== status.previewAuthToken;
    appInfo.cloudPreviewUrl = status.previewUrl;
    appInfo.cloudPreviewAuthToken = status.previewAuthToken;

    if (previewChanged && appInfo.proxyWorker) {
      await ensureProxyForRunningApp({
        appId,
        output: invocationRef
          ? appRunActorService.outputFor(appId, invocationRef)
          : getIpcAppRuntimeOutput(event.sender),
        originalUrl: status.previewUrl,
        mode: "cloud",
        invocationRef,
      });
    } else {
      appInfo.originalUrl = status.previewUrl;
    }

    return {
      ...status,
      localSyncErrorMessage: appInfo.cloudSyncErrorMessage ?? null,
    };
  } catch (error) {
    logger.error(
      `Failed to fetch cloud sandbox status for app ${appId}:`,
      error,
    );
    throw new charehError(
      formatCloudSandboxError(error),
      charehErrorKind.External,
    );
  }
};

export const handleCreateCloudSandboxShareLink: AppContractHandler<
  typeof appContracts.createCloudSandboxShareLink
> = async (_, params) => {
  const { appId, expiresInSeconds } = params;
  const appInfo = runningApps.get(appId);

  if (!appInfo || appInfo.mode !== "cloud" || !appInfo.cloudSandboxId) {
    throw new charehError(
      `App ${appId} is not running in cloud mode`,
      charehErrorKind.External,
    );
  }

  try {
    return await createCloudSandboxShareLink(appInfo.cloudSandboxId, {
      expiresInSeconds,
    });
  } catch (error) {
    logger.error(
      `Failed to create cloud sandbox share link for app ${appId}:`,
      error,
    );
    throw new charehError(
      formatCloudSandboxError(error),
      charehErrorKind.External,
    );
  }
};

export const handleRestartApp: AppContractHandler<
  typeof appContracts.restartApp
> = async (_, params) => {
  // Same reasoning as stopApp: the restart tears down the dev server the
  // recording is observing, and the session would otherwise hold the app's
  // lock until the 30-minute cap. Isolation setup restarts the server through
  // `executeApp` directly, so it doesn't end the session it is preparing.
  // `skipRestart` because this handler is itself the restart; without it
  // teardown brings the dev server back and then so do we.
  await endRecordingForApp(params.appId, "app-stopped", {
    skipRestart: true,
  });
  await ensureAppOffTestBranch(params.appId);
  await appRunActorService.dispatchRestart(params.appId, {
    operationId: params.invocationRef?.operationId ?? randomUUID(),
    startedAt: Date.now(),
    removeNodeModules: params.removeNodeModules ?? false,
    recreateSandbox: params.recreateSandbox ?? false,
  });
};

export const handleRespondToAppInput: AppContractHandler<
  typeof appContracts.respondToAppInput
> = async (_, params) => {
  const { appId, response } = params;
  if (response !== "y" && response !== "n") {
    throw new charehError(
      `Invalid response: ${response}`,
      charehErrorKind.Validation,
    );
  }
  const appInfo = runningApps.get(appId);

  if (!appInfo) {
    throw new charehError(
      `App ${appId} is not running`,
      charehErrorKind.External,
    );
  }

  const { process } = appInfo;
  if (!process) {
    throw new Error(
      `App ${appId} is running in ${appInfo.mode} mode and does not accept stdin responses.`,
    );
  }

  if (!process.stdin) {
    throw new charehError(
      `App ${appId} process has no stdin available`,
      charehErrorKind.External,
    );
  }

  try {
    // Write the response to stdin with a newline
    process.stdin.write(`${response}\n`);
    logger.debug(`Sent response '${response}' to app ${appId} stdin`);
  } catch (error: any) {
    logger.error(`Error sending response to app ${appId}:`, error);
    throw new charehError(
      `Failed to send response to app: ${error.message}`,
      charehErrorKind.External,
    );
  }
};

export const handleSelectAppForPreview: AppContractHandler<
  typeof appContracts.selectAppForPreview
> = async (_, params) => {
  const { appId } = params;
  if (appId !== null) {
    logger.debug(`App ${appId} selected for preview`);
    setCurrentlySelectedAppId(appId);
  } else {
    logger.debug("No app selected for preview");
    setCurrentlySelectedAppId(null);
  }
};
