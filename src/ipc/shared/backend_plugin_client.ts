import { apiBaseURL, apiFetch } from "@/main/api_config";
import { promises as fsPromises } from "node:fs";
import path from "node:path";
import { app } from "electron";
import log from "electron-log";
import { z } from "zod";
import {
  BackendPluginActionResultSchema,
  BackendPluginCapabilitiesSchema,
  BackendPluginCatalogSchema,
  BackendPluginConnectResultSchema,
  BackendPluginDetailSchema,
  BackendPluginMcpToolsSchema,
  BackendPluginResourceResultSchema,
  BackendPluginSettingsSchema,
  BackendPluginStateSchema,
  type BackendPluginActionResult,
  type BackendPluginCapabilities,
  type BackendPluginCatalog,
  type BackendPluginConnectResult,
  type BackendPluginDetail,
  type BackendPluginResourceResult,
  type BackendPluginSettings,
  type BackendPluginState,
} from "@/ipc/types/backend_plugin";
import { getUserDataPath } from "@/paths/paths";
import { accountAccessToken } from "@/main/chareh_account_auth";

const logger = log.scope("backend_plugin_client");

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const STALE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_FILE = "backend-plugins-catalog-v1.json";
const AUTH_RENEWAL_SKEW_MS = 60_000;

const getBackendPluginBaseUrl = apiBaseURL;

type WorkspaceAccessToken = { value: string; expiresAt: number };
let workspaceAccessToken: WorkspaceAccessToken | null = null;
let workspaceAccessTokenPromise: Promise<WorkspaceAccessToken> | null = null;

async function accountSessionToken(): Promise<string | null> {
  // The normal Chareh account session is encrypted by Electron safeStorage.
  // It is exchanged for a short-lived, workspace-scoped plugin token and is
  // never written into catalog caches, deployment records or renderer state.
  return (
    (await accountAccessToken()) ||
    process.env.chareh_PLUGIN_AUTH_TOKEN?.trim() ||
    null
  );
}

function isLocalDevelopmentPluginAPI(): boolean {
  if (app.isPackaged) return false;
  try {
    const host = new URL(getBackendPluginBaseUrl()).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

async function getWorkspaceAccessToken(): Promise<WorkspaceAccessToken> {
  if (
    workspaceAccessToken &&
    workspaceAccessToken.expiresAt - AUTH_RENEWAL_SKEW_MS > Date.now()
  ) {
    return workspaceAccessToken;
  }
  if (!workspaceAccessTokenPromise) {
    workspaceAccessTokenPromise = (async () => {
      // DEV_AUTH_BYPASS is rejected by the backend in production. Keeping this
      // exception local to a localhost development API prevents a release
      // build from ever synthesizing a sign-in identity.
      if (isLocalDevelopmentPluginAPI()) {
        workspaceAccessToken = {
          value: "development",
          expiresAt: Date.now() + 60 * 60 * 1000,
        };
        return workspaceAccessToken;
      }
      const sessionToken = await accountSessionToken();
      if (!sessionToken) {
        throw new BackendPluginApiError(
          "Sign in to Chareh before using plugins or deployment.",
          "workspace_required",
          401,
        );
      }
      const response = await apiFetch(
        `${getBackendPluginBaseUrl()}/auth/desktop/exchange`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${sessionToken}` },
          signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
        },
      );
      if (!response.ok) {
        // A self-hosted installation may not configure the optional desktop
        // entitlement issuer. Its normal Keycloak access token is already
        // accepted by the protected plugin endpoints, so keep the catalog and
        // plugins available instead of treating this optional exchange as a
        // sign-in failure.
        if (response.status === 503) {
          workspaceAccessToken = {
            value: sessionToken,
            expiresAt: Date.now() + 4 * 60 * 1000,
          };
          return workspaceAccessToken;
        }
        throw sanitizeResponseError(response.status, await response.text());
      }
      const parsed = z
        .object({ accessToken: z.string().min(1), expiresAt: z.string() })
        .parse(await response.json());
      const expiresAt = Date.parse(parsed.expiresAt);
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        throw new BackendPluginApiError(
          "Chareh returned an invalid workspace session.",
          "invalid_workspace_session",
          502,
        );
      }
      workspaceAccessToken = { value: parsed.accessToken, expiresAt };
      return workspaceAccessToken;
    })().finally(() => {
      workspaceAccessTokenPromise = null;
    });
  }
  return workspaceAccessTokenPromise;
}

export class BackendPluginApiError extends Error {
  constructor(
    message: string,
    readonly code = "backend_plugin_error",
    readonly status?: number,
  ) {
    super(message);
    this.name = "BackendPluginApiError";
  }
}

type BackendPluginMutationOptions = {
  body?: unknown;
  consentGranted?: boolean;
  pluginVersion?: number;
};

type CatalogCacheEntry = {
  body: BackendPluginCatalog;
  etag?: string;
  fetchedAt: number;
  expiresAt: number;
};

let catalogCache: CatalogCacheEntry | null = null;
let catalogFetchPromise: Promise<BackendPluginCatalog> | null = null;

function catalogCachePath(): string {
  return path.join(getUserDataPath(), CACHE_FILE);
}

function clampExpiry(value: string | undefined, fallbackMs: number): number {
  const parsed = value ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= Date.now()) {
    return Date.now() + fallbackMs;
  }
  return Math.min(parsed, Date.now() + MAX_CACHE_TTL_MS);
}

async function readCatalogCache(): Promise<CatalogCacheEntry | null> {
  if (catalogCache) {
    return catalogCache;
  }

  try {
    const raw = await fsPromises.readFile(catalogCachePath(), "utf8");
    const parsed = JSON.parse(raw) as CatalogCacheEntry;
    const body = BackendPluginCatalogSchema.parse(parsed.body);
    catalogCache = {
      body,
      etag: typeof parsed.etag === "string" ? parsed.etag : undefined,
      fetchedAt: Number(parsed.fetchedAt) || Date.now(),
      expiresAt: Number(parsed.expiresAt) || Date.now(),
    };
    return catalogCache;
  } catch {
    return null;
  }
}

async function writeCatalogCache(entry: CatalogCacheEntry): Promise<void> {
  try {
    const dir = getUserDataPath();
    await fsPromises.mkdir(dir, { recursive: true });
    await fsPromises.writeFile(catalogCachePath(), JSON.stringify(entry), {
      encoding: "utf8",
    });
  } catch (error) {
    logger.warn("Unable to persist backend plugin catalog", error);
  }
}

function sanitizeResponseError(status: number, rawBody: string): Error {
  let code = "backend_plugin_error";
  let message = `Managed plugin request failed with status ${status}.`;

  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { code?: string; message?: string };
      code?: string;
      message?: string;
    };
    const backendCode =
      parsed.error?.code ?? parsed.code ?? "backend_plugin_error";
    const backendMessage = parsed.error?.message ?? parsed.message ?? message;

    if (typeof backendCode === "string") {
      code = backendCode;
    }
    if (
      typeof backendMessage === "string" &&
      backendMessage.length > 0 &&
      backendMessage.length < 300
    ) {
      message = backendMessage;
    }
  } catch {
    // Keep the generic message and avoid reflecting an arbitrary upstream
    // body into the renderer.
  }

  if (status === 401 || status === 403) {
    return new BackendPluginApiError(
      "چاره couldn’t authorize the managed plugin request.",
      code,
      status,
    );
  }

  if (status === 404) {
    return new BackendPluginApiError(
      "The managed plugin was not found.",
      code,
      status,
    );
  }

  if (status === 429) {
    return new BackendPluginApiError(
      "چاره is rate limiting managed plugin requests. Please try again.",
      code,
      status,
    );
  }

  if (status >= 500) {
    return new BackendPluginApiError(
      "چاره’s managed plugin service is temporarily unavailable.",
      code,
      status,
    );
  }

  return new BackendPluginApiError(message, code, status);
}

async function backendPluginFetch(
  pathname: string,
  options: RequestInit = {},
): Promise<Response> {
  const { headers, ...rest } = options;
  const requestHeaders = new Headers(headers);
  requestHeaders.set(
    "Authorization",
    `Bearer ${(await getWorkspaceAccessToken()).value}`,
  );

  const response = await apiFetch(`${getBackendPluginBaseUrl()}${pathname}`, {
    ...rest,
    headers: requestHeaders,
    signal: rest.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  });
  // 304 is a successful conditional-cache response. It has no body, so it
  // must reach fetchCatalogRemote where the existing cached body is restored.
  if (!response.ok && response.status !== 304) {
    const rawBody = await response.text();
    throw sanitizeResponseError(response.status, rawBody);
  }

  return response;
}

async function parseJson<T>(
  response: Response,
  schema: z.ZodType<T>,
  fallbackMessage: string,
): Promise<T> {
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new BackendPluginApiError(
      `${fallbackMessage} returned an invalid JSON response.`,
      "invalid_json",
      response.status,
    );
  }

  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    logger.debug(`${fallbackMessage} failed schema validation`);
    throw new BackendPluginApiError(
      `${fallbackMessage} returned an unexpected response.`,
      "invalid_response",
      response.status,
    );
  }

  return parsed.data;
}

async function backendPluginMutation(
  pathname: string,
  method: "POST" | "PATCH",
  options: BackendPluginMutationOptions = {},
): Promise<Response> {
  const headers = new Headers();
  headers.set("Content-Type", "application/json");
  const idempotencyKey = crypto.randomUUID();
  headers.set("Idempotency-Key", idempotencyKey);
  if (options.consentGranted) {
    headers.set("X-Plugin-Consent", "granted");
  }
  if (options.pluginVersion !== undefined) {
    headers.set("X-Plugin-Version", String(options.pluginVersion));
  }

  const request = {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  } as const;
  let response: Response;
  try {
    response = await backendPluginFetch(pathname, request);
  } catch (error) {
    // One transport retry is safe because it reuses the same operation identity.
    response = await backendPluginFetch(pathname, request).catch(() => {
      throw error;
    });
  }
  if (response.status !== 202) return response;

  const pending = z
    .object({
      operationId: z.string().uuid(),
      status: z.literal("in_progress"),
    })
    .parse(await response.json());
  const deadline = Date.now() + DEFAULT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const statusResponse = await backendPluginFetch(
      `/plugins/operations/${pending.operationId}`,
    );
    const status = z
      .object({
        operationId: z.string().uuid(),
        status: z.enum(["in_progress", "succeeded", "failed", "unknown"]),
        responseStatus: z.number(),
        response: z.unknown(),
      })
      .parse(await statusResponse.json());
    if (status.status === "in_progress") continue;
    if (status.status === "unknown")
      throw new BackendPluginApiError(
        "The managed plugin operation may have completed and will not be retried automatically.",
        "operation_in_doubt",
        409,
      );
    return new Response(JSON.stringify(status.response), {
      status: status.responseStatus,
      headers: {
        "Content-Type": "application/json",
        "X-Idempotency-Key": idempotencyKey,
      },
    });
  }
  throw new BackendPluginApiError(
    "The managed plugin operation is still running.",
    "operation_in_progress",
    202,
  );
}

function normalizeDetail(raw: unknown): BackendPluginDetail {
  if (
    typeof raw === "object" &&
    raw !== null &&
    "plugin" in raw &&
    (raw as { plugin?: unknown }).plugin !== undefined
  ) {
    return BackendPluginDetailSchema.parse(raw);
  }

  const plugin = BackendPluginCatalogSchema.shape.plugins.element.parse(raw);
  return { plugin };
}

function normalizeConnectResult(raw: unknown): BackendPluginConnectResult {
  if (
    typeof raw === "object" &&
    raw !== null &&
    "connection" in raw &&
    (raw as { connection?: unknown }).connection !== undefined
  ) {
    return BackendPluginConnectResultSchema.parse(raw);
  }

  const parsed = z
    .object({
      plugin: BackendPluginStateSchema,
    })
    .strict()
    .parse(raw);
  return { connection: {}, plugin: parsed.plugin };
}

async function fetchCatalogRemote(
  cache: CatalogCacheEntry | null,
): Promise<BackendPluginCatalog> {
  const headers = new Headers();
  if (cache?.etag) {
    headers.set("If-None-Match", cache.etag);
  }

  const response = await backendPluginFetch("/plugins/catalog", {
    headers,
  });

  if (response.status === 304) {
    if (cache) {
      return cache.body;
    }
    throw new BackendPluginApiError(
      "The managed plugin catalog cache is unavailable.",
      "cache_miss",
      304,
    );
  }

  const body = await parseJson(
    response,
    BackendPluginCatalogSchema,
    "Managed plugin catalog",
  );
  const entry: CatalogCacheEntry = {
    body,
    etag: response.headers.get("ETag") ?? undefined,
    fetchedAt: Date.now(),
    expiresAt: clampExpiry(body.expiresAt, DEFAULT_CACHE_TTL_MS),
  };
  catalogCache = entry;
  await writeCatalogCache(entry);
  return body;
}

export async function getBackendPluginCatalog(): Promise<BackendPluginCatalog> {
  const cache = await readCatalogCache();
  if (cache && cache.expiresAt > Date.now()) {
    return cache.body;
  }

  if (!catalogFetchPromise) {
    catalogFetchPromise = (async () => {
      try {
        return await fetchCatalogRemote(cache);
      } catch (error) {
        logger.warn("Failed to refresh backend plugin catalog", error);
        const stale = cache ?? (await readCatalogCache());
        if (stale && Date.now() - stale.fetchedAt <= STALE_CACHE_TTL_MS) {
          return stale.body;
        }
        throw error;
      } finally {
        catalogFetchPromise = null;
      }
    })();
  }

  return catalogFetchPromise;
}

export async function getBackendPluginDetail(
  slug: string,
): Promise<BackendPluginDetail> {
  const response = await backendPluginFetch(
    `/plugins/${encodeURIComponent(slug)}`,
  );
  const raw = await response.json();
  return normalizeDetail(raw);
}

export async function getBackendPluginStatus(
  slug: string,
): Promise<BackendPluginState> {
  const response = await backendPluginFetch(
    `/plugins/${encodeURIComponent(slug)}/status`,
  );
  return parseJson(response, BackendPluginStateSchema, "Managed plugin status");
}

export async function getBackendPluginCapabilities(
  slug: string,
): Promise<BackendPluginCapabilities> {
  const response = await backendPluginFetch(
    `/plugins/${encodeURIComponent(slug)}/capabilities`,
  );
  return parseJson(
    response,
    BackendPluginCapabilitiesSchema,
    "Managed plugin capabilities",
  );
}

export async function getBackendPluginSettings(
  slug: string,
): Promise<BackendPluginSettings> {
  const response = await backendPluginFetch(
    `/plugins/${encodeURIComponent(slug)}/settings`,
  );
  return parseJson(
    response,
    BackendPluginSettingsSchema,
    "Managed plugin settings",
  );
}

export async function updateBackendPluginSettings(
  slug: string,
  settings: Record<string, unknown>,
): Promise<BackendPluginSettings> {
  let version: number | undefined;
  try {
    const current = await getBackendPluginSettings(slug);
    version = current.version;
  } catch {
    // The server accepts an omitted version by falling back to its own
    // optimistic-concurrency revision.
  }

  const response = await backendPluginMutation(
    `/plugins/${encodeURIComponent(slug)}/settings`,
    "PATCH",
    { body: settings, pluginVersion: version },
  );
  return parseJson(
    response,
    BackendPluginSettingsSchema,
    "Managed plugin settings update",
  );
}

export async function testBackendPluginSettings(
  slug: string,
): Promise<Record<string, unknown>> {
  const response = await backendPluginMutation(
    `/plugins/${encodeURIComponent(slug)}/settings/test`,
    "POST",
  );
  return parseJson(
    response,
    z.record(z.string(), z.unknown()),
    "Managed plugin settings test",
  );
}

export async function setBackendPluginEnabled(
  slug: string,
  enabled: boolean,
): Promise<BackendPluginState> {
  const endpoint = enabled ? "enable" : "disable";
  const response = await backendPluginMutation(
    `/plugins/${encodeURIComponent(slug)}/${endpoint}`,
    "POST",
  );
  const parsed = await parseJson(
    response,
    z.object({ plugin: BackendPluginStateSchema }).strict(),
    "Managed plugin activation",
  );
  return parsed.plugin;
}

export async function connectBackendPlugin(
  slug: string,
  input: Record<string, unknown> = {},
): Promise<BackendPluginConnectResult> {
  const response = await backendPluginMutation(
    `/plugins/${encodeURIComponent(slug)}/connect`,
    "POST",
    { body: input },
  );
  const raw = await response.json();
  return normalizeConnectResult(raw);
}

export async function disconnectBackendPlugin(
  slug: string,
): Promise<BackendPluginState> {
  const response = await backendPluginMutation(
    `/plugins/${encodeURIComponent(slug)}/disconnect`,
    "POST",
  );
  const parsed = await parseJson(
    response,
    z.object({ plugin: BackendPluginStateSchema }).strict(),
    "Managed plugin disconnect",
  );
  return parsed.plugin;
}

export async function refreshBackendPlugin(
  slug: string,
): Promise<BackendPluginState> {
  const response = await backendPluginMutation(
    `/plugins/${encodeURIComponent(slug)}/refresh`,
    "POST",
  );
  const parsed = await parseJson(
    response,
    z.object({ plugin: BackendPluginStateSchema }).strict(),
    "Managed plugin refresh",
  );
  return parsed.plugin;
}

export async function getBackendPluginResource(
  slug: string,
  resource: string,
  query: Record<string, string> = {},
): Promise<BackendPluginResourceResult> {
  const queryString = new URLSearchParams(query).toString();
  const suffix = queryString ? `?${queryString}` : "";
  const response = await backendPluginFetch(
    `/plugins/${encodeURIComponent(slug)}/resources/${encodeURIComponent(
      resource,
    )}${suffix}`,
  );
  return parseJson(
    response,
    BackendPluginResourceResultSchema,
    "Managed plugin resource",
  );
}

export async function executeBackendPluginAction(
  slug: string,
  action: string,
  input: Record<string, unknown> = {},
  consentGranted = false,
): Promise<BackendPluginActionResult> {
  const response = await backendPluginMutation(
    `/plugins/${encodeURIComponent(slug)}/actions/${encodeURIComponent(
      action,
    )}`,
    "POST",
    { body: input, consentGranted },
  );
  return parseJson(
    response,
    BackendPluginActionResultSchema,
    "Managed plugin action",
  );
}

export async function getBackendPluginMcpTools(
  slug: string,
): Promise<{ tools: Array<Record<string, unknown>> }> {
  const response = await backendPluginFetch(
    `/plugins/${encodeURIComponent(slug)}/mcp/tools`,
  );
  return parseJson(
    response,
    BackendPluginMcpToolsSchema,
    "Managed plugin MCP tools",
  );
}

export async function executeBackendPluginMcpTool(
  tool: string,
  input: Record<string, unknown> = {},
): Promise<unknown> {
  const response = await backendPluginMutation(
    `/mcp/tools/${encodeURIComponent(tool)}`,
    "POST",
    { body: input, consentGranted: true },
  );
  return response.json();
}

export async function projectIntegrationRequest(
  appId: number,
  provider?: string,
  action?: "save" | "test" | "remove",
  input?: Record<string, unknown>,
): Promise<unknown> {
  const base = `/apps/${encodeURIComponent(String(appId))}/integrations`;
  const providerPath = provider ? `/${encodeURIComponent(provider)}` : "";
  const suffix = action === "test" ? "/test" : "";
  if (!action) {
    const response = await backendPluginFetch(`${base}${providerPath}`);
    return response.json();
  }
  const method =
    action === "save" ? "PUT" : action === "remove" ? "DELETE" : "POST";
  const headers = new Headers({ "Content-Type": "application/json" });
  if (method !== "DELETE") headers.set("Idempotency-Key", crypto.randomUUID());
  const response = await backendPluginFetch(`${base}${providerPath}${suffix}`, {
    method,
    headers,
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  if (response.status === 204) return undefined;
  return response.json();
}

export async function projectDeploymentRequest(
  appId: number,
  input?: Record<string, unknown>,
  deploymentId?: string,
  action?: "refresh" | "retry" | "cancel" | "rollback" | "logs",
): Promise<unknown> {
  const base = `/apps/${encodeURIComponent(String(appId))}/deployments`;
  const path = deploymentId
    ? `${base}/${encodeURIComponent(deploymentId)}${action ? `/${action}` : ""}`
    : base;
  if (input === undefined && !action) {
    return (await backendPluginFetch(path)).json();
  }
  if (action === "logs") return (await backendPluginFetch(path)).json();
  const response = await backendPluginFetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  return response.json();
}

export function clearBackendPluginClientForTests() {
  catalogCache = null;
  catalogFetchPromise = null;
  workspaceAccessToken = null;
  workspaceAccessTokenPromise = null;
}
