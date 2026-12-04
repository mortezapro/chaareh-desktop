import { createTypedHandler } from "@/ipc/handlers/base";
import { appContracts } from "@/ipc/types/app";
import { LocalFileHistory } from "@/ipc/services/local_file_history";
import { miscContracts } from "@/ipc/types/misc";
import { systemContracts } from "@/ipc/types/system";
import fs from "node:fs";
import path from "node:path";
import { getUserDataPath } from "@/paths/paths";
import { startAppGarbageCollection } from "@/ipc/utils/process_manager";
import { IS_TEST_BUILD } from "@/ipc/utils/test_utils";
import { registerCloudSandboxSyncUpdateListener } from "@/ipc/services/app_runtime_service";
import { createLoggedHandler } from "@/ipc/handlers/safe_handle";
import { registerTrustedIpcHandler } from "@/ipc/handlers/trusted_handle";
import { reconcileCloudSandboxes } from "@/ipc/utils/cloud_sandbox_provider";
import {
  handleSaveAppScreenshot,
  handleListAppScreenshots,
  handleListAppThumbnails,
} from "../services/app_operations/screenshots";
import { logger } from "../services/app_operations/logging";
import {
  handleRenameApp,
  handlePreviewAppFolderName,
} from "../services/app_operations/naming";
import {
  handleCreateApp,
  handleCopyApp,
} from "../services/app_operations/creation";
import {
  handleSearchAppFiles,
  handleSearchApp,
} from "../services/app_operations/search";
import {
  handleDeleteApp,
  handleDeleteApps,
} from "../services/app_operations/deletion";
import {
  handleGetRuntimeInfo,
  handleRunApp,
  handleStopApp,
  handleGetCloudSandboxStatus,
  handleCreateCloudSandboxShareLink,
  handleRestartApp,
  handleRespondToAppInput,
  handleSelectAppForPreview,
} from "../services/app_operations/runtime";
import {
  handleRestartchareh,
  handleGetEnvVars,
} from "../services/app_operations/system";
import {
  handleGetApp,
  handleListApps,
  handleAddToFavorite,
  handleSetTestingEnabled,
  handleUpdateAppCommands,
} from "../services/app_operations/metadata";
import {
  handleReadAppFile,
  handleMutateAppPath,
} from "../services/app_operations/files";
import {
  createListFileHistoryHandler,
  createReadFileHistoryHandler,
  createEditAppFileHandler,
} from "../services/app_operations/editing";
import { handleResetAll } from "../services/app_operations/reset";
import {
  handleRenameBranch,
  handleGetCurrentCommitHash,
} from "../services/app_operations/versions";
import { handleAddLog, handleClearLogs } from "../services/app_operations/logs";
import {
  handleSelectAppLocation,
  handleChangeAppLocation,
} from "../services/app_operations/locations";
import {
  handleTestGetAppProcessId,
  handleTestSetNeedsAppBlueprint,
  handleTestSetNeonAuthFixture,
} from "../services/app_operations/test_support";
const handle = createLoggedHandler(logger);

// Keep transport registration and startup ordering here; request implementations
// live in services/app_operations (see docs/app_operations_architecture.md).
export function registerAppHandlers() {
  createTypedHandler(appContracts.getRuntimeInfo, handleGetRuntimeInfo);
  registerCloudSandboxSyncUpdateListener();

  createTypedHandler(systemContracts.restartchareh, handleRestartchareh);

  createTypedHandler(appContracts.createApp, handleCreateApp);

  createTypedHandler(appContracts.copyApp, handleCopyApp);

  createTypedHandler(appContracts.getApp, handleGetApp);

  createTypedHandler(appContracts.listApps, handleListApps);

  createTypedHandler(appContracts.readAppFile, handleReadAppFile);

  createTypedHandler(appContracts.mutateAppPath, handleMutateAppPath);

  // Do NOT use typed handler for this, it contains sensitive information.
  registerTrustedIpcHandler("get-env-vars", handleGetEnvVars);

  createTypedHandler(appContracts.runApp, handleRunApp);

  createTypedHandler(appContracts.stopApp, handleStopApp);

  createTypedHandler(
    appContracts.getCloudSandboxStatus,
    handleGetCloudSandboxStatus,
  );

  createTypedHandler(
    appContracts.createCloudSandboxShareLink,
    handleCreateCloudSandboxShareLink,
  );

  createTypedHandler(appContracts.restartApp, handleRestartApp);

  const fileHistory = new LocalFileHistory(
    path.join(getUserDataPath(), "file-history"),
  );
  createTypedHandler(
    appContracts.listFileHistory,
    createListFileHistoryHandler(fileHistory),
  );
  createTypedHandler(
    appContracts.readFileHistory,
    createReadFileHistoryHandler(fileHistory),
  );
  createTypedHandler(
    appContracts.editAppFile,
    createEditAppFileHandler(fileHistory),
  );

  createTypedHandler(appContracts.deleteApp, handleDeleteApp);

  createTypedHandler(appContracts.deleteApps, handleDeleteApps);

  createTypedHandler(appContracts.addToFavorite, handleAddToFavorite);

  createTypedHandler(appContracts.setTestingEnabled, handleSetTestingEnabled);

  createTypedHandler(appContracts.renameApp, handleRenameApp);

  // Resolves a display name to the exact folder name it would produce
  // (slug + collision suffix), so the UI can preview it before submitting.
  createTypedHandler(
    appContracts.previewAppFolderName,
    handlePreviewAppFolderName,
  );

  createTypedHandler(systemContracts.resetAll, handleResetAll);

  createTypedHandler(systemContracts.getAppVersion, async () => {
    // Read version from package.json at project root
    const packageJsonPath = path.resolve(__dirname, "..", "..", "package.json");
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8"));
    return { version: packageJson.version };
  });

  createTypedHandler(appContracts.renameBranch, handleRenameBranch);

  createTypedHandler(appContracts.respondToAppInput, handleRespondToAppInput);

  createTypedHandler(appContracts.searchAppFiles, handleSearchAppFiles);

  // search-app is not in app contracts - keep using handle
  handle("search-app", handleSearchApp);

  // Handler for adding logs to central store from renderer
  createTypedHandler(miscContracts.addLog, handleAddLog);

  // Handler for clearing logs for a specific app
  createTypedHandler(miscContracts.clearLogs, handleClearLogs);

  // select-app-location is not in app contracts - keep using handle
  handle("select-app-location", handleSelectAppLocation);

  createTypedHandler(appContracts.updateAppCommands, handleUpdateAppCommands);

  createTypedHandler(appContracts.changeAppLocation, handleChangeAppLocation);

  // Handler for selecting an app for preview (updates lastViewedAt to prevent GC)
  createTypedHandler(
    appContracts.selectAppForPreview,
    handleSelectAppForPreview,
  );

  // Screenshot handlers
  createTypedHandler(
    appContracts.getCurrentCommitHash,
    handleGetCurrentCommitHash,
  );

  createTypedHandler(appContracts.saveAppScreenshot, handleSaveAppScreenshot);

  createTypedHandler(appContracts.listAppScreenshots, handleListAppScreenshots);

  createTypedHandler(appContracts.listAppThumbnails, handleListAppThumbnails);

  void reconcileCloudSandboxes().catch((error) => {
    logger.warn("Failed to reconcile cloud sandboxes on startup:", error);
  });

  // Test-only: flip needs_app_blueprint for an imported app so E2E tests can
  // exercise the blueprint flow (imports default to 0; only createApp sets it).
  if (IS_TEST_BUILD) {
    registerTrustedIpcHandler(
      "test:get-app-process-id",
      handleTestGetAppProcessId,
    );
    registerTrustedIpcHandler(
      "test:set-needs-app-blueprint",
      handleTestSetNeedsAppBlueprint,
    );
    registerTrustedIpcHandler(
      "test:set-neon-auth-fixture",
      handleTestSetNeonAuthFixture,
    );
  }

  // Start the garbage collection for idle apps
  startAppGarbageCollection();
}
