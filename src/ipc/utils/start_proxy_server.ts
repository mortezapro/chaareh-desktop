// startProxy.js – helper to launch proxy.js as a worker

import { Worker } from "worker_threads";
import path from "path";
import log from "electron-log";
import { charehError, charehErrorKind } from "@/errors/chareh_error";
import {
  PROXY_FALLBACK_MAX_ATTEMPTS,
  getProxyFallbackPortStart,
} from "../../../shared/ports";

const logger = log.scope("start_proxy_server");

export async function startProxy(
  targetOrigin: string,
  opts: {
    port: number;
    onStarted?: (proxyUrl: string) => void;
    onError?: (error: charehError) => void;
    fixedHeaders?: Record<string, string>;
    authBootstrapToken: string;
  },
): Promise<Worker> {
  if (!/^https?:\/\//.test(targetOrigin))
    throw new charehError(
      "startProxy: targetOrigin must be absolute http/https URL",
      charehErrorKind.Validation,
    );
  const { port, onStarted, onError, fixedHeaders, authBootstrapToken } = opts;
  const fallbackPortStart = getProxyFallbackPortStart();
  logger.info("Starting proxy on port", port);

  const worker = new Worker(
    path.resolve(__dirname, "..", "..", "worker", "proxy_server.js"),
    {
      workerData: {
        targetOrigin,
        port,
        fallbackPortStart,
        maxPortAttempts: PROXY_FALLBACK_MAX_ATTEMPTS,
        fixedHeaders,
        authBootstrapToken,
      },
    },
  );

  return new Promise<Worker>((resolve, reject) => {
    let settled = false;
    const rejectStartup = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    worker.on("message", (m) => {
      logger.info("[proxy]", m);
      if (typeof m === "string" && m.startsWith("proxy-server-start url=")) {
        if (settled) return;
        settled = true;
        const url = m.substring("proxy-server-start url=".length);
        onStarted?.(url);
        resolve(worker);
      } else if (typeof m === "string" && m.startsWith("proxy-server-error")) {
        logger.error("[proxy] failed to bind:", m);
        const error = new charehError(
          `Could not start the preview proxy: every port from ${port} to ${fallbackPortStart + PROXY_FALLBACK_MAX_ATTEMPTS - 1} is in use. Free up a port and restart the app.`,
          charehErrorKind.Conflict,
        );
        onError?.(error);
        rejectStartup(error);
      }
    });
    worker.on("error", (error) => {
      logger.error("[proxy] error:", error);
      rejectStartup(error);
    });
    worker.on("exit", (code) => {
      logger.info("[proxy] exit", code);
      if (!settled) {
        rejectStartup(
          new Error(
            `Preview proxy worker exited before startup (code ${code})`,
          ),
        );
      }
    });
  });
}
