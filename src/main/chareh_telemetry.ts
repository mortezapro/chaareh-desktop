import { apiBaseURL, validatedApiBase } from "@/main/api_config";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import log from "electron-log";

const logger = log.scope("chareh_telemetry");
const MAX_QUEUE = 10_000;
const MAX_BATCH = 100;
const QUEUE_FILE = "chareh-telemetry-queue.json";
const STATE_FILE = "chareh-telemetry-state.json";

type Settings = {
  telemetryConsent?: string;
  telemetryUserId?: string;
};
type GeneralEventType = "app_started";
type UpdateEventType =
  | "started"
  | "available"
  | "downloaded"
  | "installed"
  | "failed"
  | "rolled_back";
type CrashEventType = "app_crashed";
export type CharehTelemetryEventType =
  | GeneralEventType
  | UpdateEventType
  | CrashEventType;
type Endpoint = "events" | "update" | "crash";
type Event = {
  eventId: string;
  clientId: string;
  eventType: CharehTelemetryEventType;
  occurredAt: string;
  appVersion: string;
  channel: "stable" | "beta";
  platform: string;
  arch: string;
  errorCode?: string;
  endpoint: Endpoint;
};
type State = { lastVersion?: string };

const ERROR_CODES = new Set([
  "network_error",
  "timeout",
  "signature_invalid",
  "checksum_mismatch",
  "disk_full",
  "permission_denied",
  "installer_failed",
  "renderer_crash",
  "renderer_oom",
  "native_crash",
  "unexpected_previous_session_end",
  "unknown",
]);
let queue: Event[] | undefined;
let flushPromise: Promise<void> | null = null;
let retryTimer: NodeJS.Timeout | null = null;
let retryAttempt = 0;
let activeSettings: Settings | null = null;

function baseUrl() {
  return process.env.chareh_TELEMETRY_URL
    ? validatedApiBase(process.env.chareh_TELEMETRY_URL)
    : apiBaseURL();
}

function file(name: string) {
  return path.join(app.getPath("userData"), name);
}
function read<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file(name), "utf8")) as T;
  } catch {
    return fallback;
  }
}
function atomicWrite(name: string, value: unknown) {
  const destination = file(name);
  const temporary = `${destination}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(value), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(temporary, destination);
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      /* best effort */
    }
    logger.warn("Could not persist telemetry state", error);
  }
}
function getQueue() {
  if (!queue) {
    const stored = read<unknown>(QUEUE_FILE, []);
    queue = Array.isArray(stored)
      ? stored.flatMap((raw): Event[] => {
          if (typeof raw !== "object" || raw === null) return [];
          const value = raw as Partial<Event>;
          if (
            !value.eventId ||
            !value.clientId ||
            !value.occurredAt ||
            !value.appVersion ||
            !value.channel ||
            !value.platform ||
            !value.arch ||
            !value.eventType ||
            !value.endpoint ||
            endpointFor(value.eventType) !== value.endpoint
          )
            return [];
          return [
            {
              eventId: value.eventId,
              clientId: value.clientId,
              eventType: value.eventType,
              occurredAt: value.occurredAt,
              appVersion: value.appVersion,
              channel: value.channel,
              platform: value.platform,
              arch: value.arch,
              errorCode: normalizeErrorCode(value.errorCode),
              endpoint: value.endpoint,
            },
          ];
        })
      : [];
  }
  return queue;
}
function enabled(settings: Settings | null) {
  return (
    settings?.telemetryConsent === "opted_in" && !!settings.telemetryUserId
  );
}
function endpointFor(eventType: CharehTelemetryEventType): Endpoint {
  if (eventType === "app_started") return "events";
  if (eventType === "app_crashed") return "crash";
  return "update";
}
function normalizeErrorCode(value: string | undefined) {
  if (!value) return undefined;
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_");
  return ERROR_CODES.has(normalized) ? normalized : "unknown";
}
function make(
  settings: Settings,
  eventType: CharehTelemetryEventType,
  errorCode?: string,
): Event {
  return {
    eventId: randomUUID(),
    clientId: settings.telemetryUserId!,
    eventType,
    occurredAt: new Date().toISOString(),
    appVersion: app.getVersion(),
    channel: "stable",
    platform: process.platform,
    arch: process.arch,
    errorCode: normalizeErrorCode(errorCode),
    endpoint: endpointFor(eventType),
  };
}
function scheduleRetry() {
  if (retryTimer || !enabled(activeSettings)) return;
  const delay = Math.min(300_000, 1_000 * 2 ** Math.min(retryAttempt++, 8));
  const jittered = Math.round(delay * (0.75 + Math.random() * 0.5));
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flush();
  }, jittered);
  retryTimer.unref?.();
}
function requestFor(batch: Event[]) {
  const endpoint = batch[0].endpoint;
  const publicEvents = batch.map(({ endpoint: _endpoint, ...event }) => event);
  return {
    url: `${baseUrl()}/telemetry/${endpoint}`,
    body: endpoint === "events" ? { events: publicEvents } : publicEvents[0],
  };
}
async function runFlush() {
  while (enabled(activeSettings) && getQueue().length > 0) {
    const first = getQueue()[0];
    const batch = getQueue()
      .filter((event) => event.endpoint === first.endpoint)
      .slice(0, first.endpoint === "events" ? MAX_BATCH : 1);
    const sentIDs = new Set(batch.map((event) => event.eventId));
    const request = requestFor(batch);
    try {
      const response = await fetch(request.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request.body),
      });
      if (!response.ok) {
        logger.debug("Telemetry endpoint rejected batch", response.status);
        scheduleRetry();
        return;
      }
      queue = getQueue().filter((event) => !sentIDs.has(event.eventId));
      atomicWrite(QUEUE_FILE, queue);
      retryAttempt = 0;
    } catch {
      scheduleRetry();
      return;
    }
  }
}
function flush() {
  if (!enabled(activeSettings) || flushPromise) return flushPromise;
  flushPromise = runFlush().finally(() => {
    flushPromise = null;
  });
  return flushPromise;
}

export function recordCharehTelemetry(
  settings: Settings,
  eventType: CharehTelemetryEventType,
  details: { errorCode?: string } = {},
) {
  activeSettings = settings;
  if (!enabled(settings)) {
    if (settings.telemetryConsent === "opted_out") {
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      queue = [];
      atomicWrite(QUEUE_FILE, []);
    }
    return;
  }
  const current = getQueue();
  current.push(make(settings, eventType, details.errorCode));
  if (current.length > MAX_QUEUE) {
    const dropped = current.length - MAX_QUEUE;
    current.splice(0, dropped);
    logger.warn("Telemetry queue capacity reached", { dropped });
  }
  atomicWrite(QUEUE_FILE, current);
  void flush();
}

export function startCharehTelemetry(settings: Settings) {
  activeSettings = settings;
  if (!enabled(settings)) return;
  const state = read<State>(STATE_FILE, {});
  if (state.lastVersion && state.lastVersion !== app.getVersion())
    recordCharehTelemetry(settings, "installed");
  recordCharehTelemetry(settings, "app_started");
  atomicWrite(STATE_FILE, { lastVersion: app.getVersion() });
  void flush();
}

export async function stopCharehTelemetry(timeoutMs = 2_000) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const pending = flush();
  if (!pending) return;
  await Promise.race([
    pending,
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
