import {
  beginDatabaseTestSession,
  finishDatabaseTestSession,
  releaseDatabaseTestSession,
  removeTestDatabaseDirectory,
  recoverDatabaseTestSession,
} from "@/project_database/test_recovery";
import path from "node:path";
import os from "node:os";
import {
  getDatabaseConnection,
  requireDatabaseConnection,
} from "@/project_database/service";
import { databaseUrl, databaseTarget } from "@/shared/project_database";
import { sqliteRequest } from "@/project_database/adapter";
import { parseEnvFile, serializeEnvFile } from "../utils/app_env_var_utils";
import fs from "node:fs";

import { getcharehAppPath } from "../../paths/paths";
import { apps } from "../../db/schema";

import {
  getEnvFilePath,
  readEnvFileIfExists,
} from "../utils/app_env_var_utils";

import { runningApps, stopAppByInfo } from "../utils/process_manager";
import { cleanUpPort, executeApp } from "./app_runtime_service";
import { appRunActorService } from "./app_run_actor_service";
import { getAppPort } from "../../../shared/ports";
import type { TestIsolation } from "../types/tests";
import { assertMutationPathAllowed } from "../utils/path_utils";

type AppRow = typeof apps.$inferSelect;

/** How long to wait for the dev server to come back after a branch swap. */
const SERVER_READY_TIMEOUT_MS = 120_000;
const SERVER_READY_POLL_MS = 500;

/**
 * The outcome of preparing isolation. When `infraError` is set, the run must
 * NOT proceed (we never run tests against real data) — the caller dead-ends and
 * shows the message. `teardown` always restores the app to its real database,
 * and is safe to call exactly once whether preparation succeeded or failed.
 */
/**
 * Everything the preview recorder needs to establish an authenticated session
 * in-iframe BEFORE recording, and that the generated `signIn` fixture mirrors at
 * replay time. Absent when the app has no supported auth or provisioning failed
 * (the flow then proceeds unauthenticated).
 */
export type IsolationAuthSetup = {
  mode: "neon-better-auth";
  email: string;
  password: string;
};

export interface TeardownOptions {
  /**
   * Don't restart the dev server after restoring `.env.local`. For a caller
   * that is about to stop or restart the app itself — otherwise the app is
   * restarted twice, once here and once by them.
   */
  skipRestart?: boolean;
}

export interface TeardownResult {
  /**
   * False when `.env.local` couldn't be put back. The app is still pointed at
   * the temporary test branch, so anything that would relaunch it has to say so
   * rather than quietly starting the user's app against isolated data.
   */
  envRestored: boolean;
}

export interface PreparedIsolation {
  isolation: TestIsolation;
  infraError?: { message: string };
  /**
   * Extra env vars to inject into the test runner (e.g. the isolated test
   * user's credentials the generated test signs in with). Never contains
   * privileged keys.
   */
  testCredentials?: Record<string, string>;
  /**
   * Credentials + endpoint the recorder uses to sign the preview in before
   * recording. Undefined when the app has no supported auth or provisioning
   * failed. Never contains privileged keys.
   */
  authSetup?: IsolationAuthSetup;
  teardown: (options?: TeardownOptions) => Promise<TeardownResult>;
}

type EmitOutput = (chunk: string, phase: "setup" | "running") => void;

const NOOP_TEARDOWN = async () => {
  // No isolation was set up, so there is nothing to restore.
  return { envRestored: true };
};

/** Prepare an isolated SQLite copy or a separately configured network test database. */
export async function prepareIsolatedTestDatabase({
  app,
  emit,
  runtimeMode,
  signal,
}: {
  app: AppRow;
  emit: EmitOutput;
  runtimeMode: string;
  signal?: AbortSignal;
}): Promise<PreparedIsolation> {
  await recoverDatabaseTestSession(app.id);
  const config = await getDatabaseConnection(app.id);
  if (!config) return { isolation: { mode: "none" }, teardown: NOOP_TEARDOWN };
  if (runtimeMode !== "host")
    return {
      isolation: { mode: "none" },
      infraError: {
        message:
          "Database tests and recording require the host runtime for isolated database switching.",
      },
      teardown: NOOP_TEARDOWN,
    };
  const appPath = getcharehAppPath(app.path);
  await assertMutationPathAllowed({ appPath, relativePath: ".env.local" });
  const snapshot = await readEnvFileIfExists({ appPath });
  let temporaryDirectory: string | undefined;
  let modified = false;
  let restored = false;
  const teardown = async (
    options: TeardownOptions = {},
  ): Promise<TeardownResult> => {
    if (restored) return { envRestored: true };
    try {
      if (modified) await restoreEnvFile(appPath, snapshot);
      if (modified && !options.skipRestart)
        await restartAppInPlace({ app, appPath });
      if (temporaryDirectory)
        await removeTestDatabaseDirectory(temporaryDirectory);
      await finishDatabaseTestSession(app.id);
      restored = true;
      return { envRestored: true };
    } catch {
      releaseDatabaseTestSession(app.id);
      return { envRestored: false };
    }
  };
  try {
    if (signal?.aborted) throw new Error("Test run stopped.");
    let isolated = config;
    if (config.provider === "sqlite") {
      temporaryDirectory = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "chareh-database-test-"),
      );
      const filename = path.join(temporaryDirectory, "test.sqlite");
      await sqliteRequest({ filename: config.filename!, backup: filename });
      isolated = { provider: "sqlite", filename };
    } else {
      isolated = await requireDatabaseConnection(app.id, "test");
      if (databaseTarget(isolated) === databaseTarget(config))
        throw new Error("A separate test database is required.");
    }
    if (signal?.aborted) throw new Error("Test run stopped.");
    const env = parseEnvFile(snapshot ?? "");
    for (const [key, value] of Object.entries({
      DATABASE_URL: databaseUrl(isolated),
      DATABASE_TLS: String(Boolean(isolated.tls)),
      DATABASE_CA_BASE64: isolated.ca
        ? Buffer.from(isolated.ca).toString("base64")
        : "",
    })) {
      const existing = env.find((entry) => entry.key === key);
      if (existing) existing.value = value;
      else env.push({ key, value });
    }
    await beginDatabaseTestSession(app.id, snapshot, temporaryDirectory);
    modified = true;
    await fs.promises.writeFile(
      getEnvFilePath({ appPath }),
      serializeEnvFile(env),
      { mode: 0o600 },
    );
    await restartAppInPlace({ app, appPath });
    await waitForServerReady(app.id, signal);
    emit("Using an isolated test database.\n", "setup");
    return {
      isolation: {
        mode:
          config.provider === "sqlite" ? "sqlite-copy" : "separate-database",
      },
      teardown,
    };
  } catch {
    await teardown();
    return {
      isolation: { mode: "none" },
      infraError: {
        message:
          "Could not prepare an isolated test database. Configure a separate test connection for MySQL/PostgreSQL. The run was stopped.",
      },
      teardown,
    };
  }
}
/** Restore `.env.local` to a previous snapshot (or remove it if there was none). */
async function restoreEnvFile(
  appPath: string,
  snapshot: string | null,
): Promise<void> {
  const envPath = getEnvFilePath({ appPath });
  await assertMutationPathAllowed({ appPath, relativePath: ".env.local" });
  if (snapshot === null) {
    await fs.promises.rm(envPath, { force: true });
    return;
  }
  await fs.promises.writeFile(envPath, snapshot);
}

/**
 * Stop (if running) and (re)start the app's dev server in place.
 *
 * The caller must already own the app's runtime, runtime-config, and provider
 * resources: both call sites here — setup and teardown — run inside the
 * `tests:run` operation across the whole isolation lifecycle. We must NOT start
 * another coordinated runtime operation here because it would wait behind the
 * outer run while that run awaited this restart — a deadlock Stop can't break.
 */
async function restartAppInPlace({
  app,
  appPath,
}: {
  app: AppRow;
  appPath: string;
}): Promise<number | undefined> {
  return appRunActorService.executeAlreadyLockedExternalRestart(
    app.id,
    async ({ invocationRef, output }) => {
      const appInfo = runningApps.get(app.id);
      if (appInfo) {
        // This restart belongs to the session's own lifecycle. The stopped
        // process's `close` listener still sees the map entry as current, so
        // unmarked it would report `app-stopped` and cancel the recording this
        // very restart is setting up (or tearing down).
        await stopAppByInfo(app.id, appInfo, { recordingOwnedRestart: true });
      }
      await cleanUpPort(getAppPort(app.id));
      await executeApp({
        appPath,
        appId: app.id,
        output,
        isNeon: !!app.neonProjectId,
        installCommand: app.installCommand,
        startCommand: app.startCommand,
        invocationRef,
      });
      return runningApps.get(app.id)?.processId;
    },
  );
}

/**
 * Wait until the app's proxy URL is populated again and the dev server answers
 * an HTTP request. The URLs are set asynchronously once the dev server prints
 * its address, so we poll rather than assume they're immediately ready.
 *
 * Probe the original dev-server URL when available. The preview proxy buffers
 * and rewrites HTML responses; that extra processing is irrelevant to server
 * readiness and can make Node's fetch reject even after the upstream app has
 * returned a successful response. We still require `proxyUrl` before returning
 * because Playwright uses the proxy URL as its base URL.
 */
async function waitForServerReady(
  appId: number,
  signal?: AbortSignal,
  expectedProcessId?: number,
): Promise<void> {
  const deadline = Date.now() + SERVER_READY_TIMEOUT_MS;
  // Track why each poll fell short so a timeout can report the last-observed
  // state instead of a bare "didn't come back online" with no cause.
  let lastReason = "the dev server never started";
  while (Date.now() < deadline) {
    if (signal?.aborted) {
      throw new Error("Test run stopped.");
    }
    const appInfo = runningApps.get(appId);
    if (!appInfo) {
      // The process exited (or was never registered) — nothing is running.
      lastReason = "the dev server process is no longer running";
      await delay(SERVER_READY_POLL_MS, signal);
      continue;
    }
    if (
      expectedProcessId !== undefined &&
      appInfo.processId !== expectedProcessId
    ) {
      // A different process is registered than the one we just started —
      // usually the dev server crashed and is mid-restart.
      lastReason = "the dev server restarted unexpectedly while starting up";
      await delay(SERVER_READY_POLL_MS, signal);
      continue;
    }
    const baseUrl = appInfo.proxyUrl;
    if (!baseUrl) {
      // Process is up but hasn't printed its address yet.
      lastReason =
        "the dev server started but never reported a URL to connect to";
      await delay(SERVER_READY_POLL_MS, signal);
      continue;
    }
    const healthCheckUrl = appInfo.originalUrl ?? baseUrl;
    if (await isResponding(healthCheckUrl, signal)) {
      return;
    }
    lastReason = `the dev server at ${healthCheckUrl} isn't responding to requests`;
    await delay(SERVER_READY_POLL_MS, signal);
  }
  const timeoutSeconds = Math.round(SERVER_READY_TIMEOUT_MS / 1000);
  throw new Error(
    `The app didn't come back online with the isolated test database within ${timeoutSeconds}s (${lastReason}). Check the app's terminal output for startup errors.`,
  );
}

async function isResponding(
  url: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  // Forward an outer Stop to the in-flight fetch so pressing Stop cancels the
  // health check immediately instead of waiting up to the 3s fetch timeout.
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    // Any HTTP response (even a 404/500) means the server is up and serving.
    await fetch(url, { signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Sleep for `ms`, resolving early if `signal` aborts. Being abort-aware here
 * lets a Stop pressed mid-poll take effect immediately instead of waiting out
 * the full poll interval.
 */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
