import { db } from "@/db";
import { apps } from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { appContracts } from "@/ipc/types/app";
import path from "node:path";
import { getcharehAppPath } from "@/paths/paths";
import { promises as fsPromises } from "node:fs";
import {
  appOperationCoordinator,
  readAppResource,
} from "@/ipc/services/app_operation_coordinator";
import {
  chareh_SCREENSHOT_DIR_NAME,
  MAX_SCREENSHOTS_PER_APP,
  SCREENSHOT_FILENAME_REGEX,
} from "@/ipc/utils/media_path_utils";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import type { AppContractHandler } from "./handler_types";
import { logger } from "./logging";

/**
 * Read screenshot entries for a single app directory, filtered by filename
 * pattern and stat'd for mtime. Swallows per-file errors (races with prune).
 */
export async function readScreenshotEntries(
  screenshotDir: string,
): Promise<{ name: string; mtimeMs: number }[]> {
  let entries: string[];
  try {
    entries = await fsPromises.readdir(screenshotDir);
  } catch {
    return [];
  }
  const results: { name: string; mtimeMs: number }[] = [];
  for (const entry of entries) {
    if (!SCREENSHOT_FILENAME_REGEX.test(entry)) continue;
    try {
      const stat = await fsPromises.stat(path.join(screenshotDir, entry));
      results.push({ name: entry, mtimeMs: stat.mtimeMs });
    } catch {
      // File disappeared between readdir and stat — skip.
    }
  }
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results;
}

export const handleSaveAppScreenshot: AppContractHandler<
  typeof appContracts.saveAppScreenshot
> = async (_, params) => {
  const { appId, dataUrl, commitHash } = params;

  // Validate data URL format
  if (!/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl)) {
    throw new charehError(
      "Invalid screenshot data URL format",
      charehErrorKind.Validation,
    );
  }

  // Enforce a max size of 5 MB
  const MAX_DATA_URL_LENGTH = 5 * 1024 * 1024;
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new charehError(
      "Screenshot data URL exceeds maximum allowed size",
      charehErrorKind.Validation,
    );
  }

  if (!SCREENSHOT_FILENAME_REGEX.test(`${commitHash}.png`)) {
    logger.warn(
      `Skipping screenshot save for app ${appId}: unexpected commit hash format`,
    );
    return;
  }

  await appOperationCoordinator.run(
    {
      appId,
      operation: "save-app-screenshot",
      resources: [readAppResource("app-path"), "media"],
    },
    async () => {
      const appRecord = await db.query.apps.findFirst({
        where: eq(apps.id, appId),
      });
      if (!appRecord) {
        throw new charehError("App not found", charehErrorKind.NotFound);
      }

      const appPath = getcharehAppPath(appRecord.path);
      const screenshotDir = path.join(appPath, chareh_SCREENSHOT_DIR_NAME);
      await fsPromises.mkdir(screenshotDir, { recursive: true });

      const base64Data = dataUrl.replace(/^data:image\/\w+;base64,/, "");
      const buffer = Buffer.from(base64Data, "base64");
      await fsPromises.writeFile(
        path.join(screenshotDir, `${commitHash}.png`),
        buffer,
      );

      // Prune: keep only the newest MAX_SCREENSHOTS_PER_APP by mtime.
      try {
        const screenshots = await readScreenshotEntries(screenshotDir);
        for (const extra of screenshots.slice(MAX_SCREENSHOTS_PER_APP)) {
          await fsPromises
            .unlink(path.join(screenshotDir, extra.name))
            .catch(() => {});
        }
      } catch (err) {
        logger.warn(`Failed to prune screenshots for app ${appId}`, err);
      }
    },
  );
};

export const handleListAppScreenshots: AppContractHandler<
  typeof appContracts.listAppScreenshots
> = async (_, params) => {
  const { appId } = params;

  const appRecord = await db.query.apps.findFirst({
    where: eq(apps.id, appId),
  });
  if (!appRecord) {
    throw new charehError("App not found", charehErrorKind.NotFound);
  }

  const appPath = getcharehAppPath(appRecord.path);
  const screenshotDir = path.join(appPath, chareh_SCREENSHOT_DIR_NAME);

  const entries = await readScreenshotEntries(screenshotDir);
  const screenshots = entries.map(({ name }) => ({
    commitHash: name.slice(0, -".png".length),
    url: `chareh-media://media/${encodeURIComponent(appRecord.path)}/${chareh_SCREENSHOT_DIR_NAME}/${name}`,
  }));
  return { screenshots };
};

export const handleListAppThumbnails: AppContractHandler<
  typeof appContracts.listAppThumbnails
> = async (_, params) => {
  const { appIds } = params;
  if (appIds.length === 0) {
    return { thumbnails: [] };
  }

  const records = await db.query.apps.findMany({
    where: inArray(apps.id, appIds),
  });
  const recordById = new Map(records.map((r) => [r.id, r]));

  const thumbnails = await Promise.all(
    appIds.map(async (appId) => {
      const record = recordById.get(appId);
      if (!record) {
        return { appId, thumbnailUrl: null };
      }
      const appPath = getcharehAppPath(record.path);
      const screenshotDir = path.join(appPath, chareh_SCREENSHOT_DIR_NAME);
      const entries = await readScreenshotEntries(screenshotDir);
      const latest = entries[0];
      if (!latest) {
        return { appId, thumbnailUrl: null };
      }
      const thumbnailUrl = `chareh-media://media/${encodeURIComponent(record.path)}/${chareh_SCREENSHOT_DIR_NAME}/${latest.name}`;
      return { appId, thumbnailUrl };
    }),
  );

  return { thumbnails };
};
