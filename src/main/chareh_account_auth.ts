import { apiBaseURL, apiFetch } from "./api_config";
import { app, safeStorage, shell } from "electron";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "path";

type StoredSession = {
  accessToken: string;
  sessionToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  workspaceId: string;
  userId: string;
};
type PendingAuth = { state: string; verifier: string; createdAt: number };
type AuthResult = {
  accessToken: string;
  sessionToken: string;
  workspaceId: string;
  user: { id: string };
};
class AuthenticationResponseError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "AuthenticationResponseError";
  }
}
const filename = () =>
  path.join(app.getPath("userData"), "chareh-account-session.bin");
const pendingFilename = () =>
  path.join(app.getPath("userData"), "chareh-account-auth-pending.bin");
// The API permits requests for up to 15 seconds. Keep the desktop timeout
// above that limit so the client does not abort a request the server can still
// legitimately complete.
const AUTH_REQUEST_TIMEOUT_MS = 20_000;
const baseURL = apiBaseURL;

let privacyRevision = 0;
let pendingConsentChanges = 0;

async function write(session: StoredSession | null) {
  privacyRevision++;
  const file = filename();
  if (!session) {
    await fs.promises.rm(file, { force: true });
    return;
  }
  if (!safeStorage.isEncryptionAvailable())
    throw new Error("Secure OS storage is unavailable.");
  await fs.promises.writeFile(
    file,
    safeStorage.encryptString(JSON.stringify(session)),
  );
}
async function writePending(pending: PendingAuth | null) {
  if (!pending) {
    await fs.promises.rm(pendingFilename(), { force: true });
    return;
  }
  if (!safeStorage.isEncryptionAvailable())
    throw new Error("Secure OS storage is unavailable.");
  await fs.promises.writeFile(
    pendingFilename(),
    safeStorage.encryptString(JSON.stringify(pending)),
  );
}
async function readPending(): Promise<PendingAuth | null> {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return JSON.parse(
      safeStorage.decryptString(await fs.promises.readFile(pendingFilename())),
    );
  } catch {
    return null;
  }
}
async function read(): Promise<StoredSession | null> {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return JSON.parse(
      safeStorage.decryptString(await fs.promises.readFile(filename())),
    );
  } catch {
    return null;
  }
}
async function request(pathname: string, init: RequestInit = {}) {
  const response = await apiFetch(`${baseURL()}${pathname}`, {
    ...init,
    signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
    redirect: "error",
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  const body =
    response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    // The API's public error text and request ID are deliberately safe to
    // surface. They let support correlate a rejected token without ever
    // exposing the authorization code, PKCE verifier, or bearer token.
    const message =
      typeof body?.error?.message === "string"
        ? body.error.message
        : "Authentication request failed.";
    const requestId =
      typeof body?.requestId === "string"
        ? ` (request ID: ${body.requestId})`
        : "";
    throw new AuthenticationResponseError(
      response.status,
      `${message}${requestId}`,
    );
  }
  return body;
}
function keycloakConfig() {
  const issuer = process.env.chareh_KEYCLOAK_ISSUER?.replace(/\/$/, "");
  const clientId = process.env.chareh_KEYCLOAK_CLIENT_ID || "chareh-desktop";
  if (!issuer || !clientId)
    throw new Error("Hosted sign-in is not configured for this build.");
  return { issuer, clientId };
}
const base64url = (bytes: Buffer) => bytes.toString("base64url");

export async function startHostedLogin(connection?: "google" | "github") {
  const { issuer, clientId } = keycloakConfig();
  const state = base64url(randomBytes(32));
  const verifier = base64url(randomBytes(48));
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  await writePending({ state, verifier, createdAt: Date.now() });
  const url = new URL(`${issuer}/protocol/openid-connect/auth`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", "chareh://auth/callback");
  url.searchParams.set(
    "scope",
    "openid profile email offline_access chareh-api",
  );
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (connection) url.searchParams.set("kc_idp_hint", connection);
  await shell.openExternal(url.toString());
  return { started: true as const };
}

export async function completeHostedLogin(code: string, state: string) {
  const pending = await readPending();
  if (
    !pending ||
    pending.state !== state ||
    Date.now() - pending.createdAt > 10 * 60_000
  ) {
    await writePending(null);
    throw new Error(
      "This sign-in link is invalid or has expired. Please try again.",
    );
  }
  const { issuer, clientId } = keycloakConfig();
  const response = await fetch(`${issuer}/protocol/openid-connect/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: "chareh://auth/callback",
      code_verifier: pending.verifier,
    }),
    signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
    redirect: "error",
  });
  const result = await response.json().catch(() => null);
  await writePending(null);
  if (!response.ok || !result?.access_token) {
    const description =
      typeof result?.error_description === "string"
        ? result.error_description
        : typeof result?.error === "string"
          ? result.error
          : "The authorization server did not issue an access token.";
    throw new Error(`Hosted sign-in token exchange failed: ${description}`);
  }
  const expiresAt = Date.now() + Number(result.expires_in || 0) * 1000;
  await write({
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresAt,
    workspaceId: "",
    userId: "",
  });
  // A successful PKCE exchange is sufficient proof for this interactive flow.
  // Do not make the callback depend on a second API round trip: a temporary
  // API delay used to report a failed login after the session was persisted.
  // Account metadata is loaded lazily by accountStatus.
  return {
    signedIn: true as const,
    userId: null,
    workspaceId: null,
    email: null,
    name: null,
    provider: "keycloak",
  };
}
export async function requestOTP(phone: string) {
  await request("/auth/otp/request", {
    method: "POST",
    body: JSON.stringify({ phone }),
  });
  return { accepted: true as const };
}
export async function verifyOTP(input: {
  phone: string;
  code: string;
  deviceName?: string;
  devicePlatform?: string;
}) {
  const result = (await request("/auth/otp/verify", {
    method: "POST",
    body: JSON.stringify(input),
  })) as AuthResult;
  await write({
    accessToken: result.accessToken,
    sessionToken: result.sessionToken,
    workspaceId: result.workspaceId,
    userId: result.user.id,
  });
  return { userId: result.user.id, workspaceId: result.workspaceId };
}
export async function accountStatus() {
  const session = await read();
  if (!session)
    return {
      signedIn: false,
      userId: null,
      workspaceId: null,
      email: null,
      name: null,
      provider: null,
    };
  try {
    if (session.sessionToken) {
      const me = await request("/auth/session", {
        headers: { Authorization: `Bearer ${session.sessionToken}` },
      });
      return {
        signedIn: true,
        userId: me.id as string,
        workspaceId: me.workspaceId as string,
        email: typeof me.email === "string" ? me.email : null,
        name: typeof me.name === "string" ? me.name : null,
        provider: session.refreshToken ? "keycloak" : "phone",
      };
    }
    if (
      session.refreshToken &&
      session.expiresAt &&
      session.expiresAt - Date.now() < 60_000
    ) {
      const { issuer, clientId } = keycloakConfig();
      const response = await fetch(`${issuer}/protocol/openid-connect/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: clientId,
          refresh_token: session.refreshToken,
        }),
        signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
        redirect: "error",
      });
      const refreshed = await response.json();
      if (!response.ok || !refreshed.access_token)
        throw new AuthenticationResponseError(
          response.status,
          "Unable to refresh session.",
        );
      session.accessToken = refreshed.access_token;
      session.refreshToken = refreshed.refresh_token || session.refreshToken;
      session.expiresAt = Date.now() + Number(refreshed.expires_in || 0) * 1000;
      await write(session);
    }
    const me = await request("/auth/me", {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    return {
      signedIn: true,
      userId: me.id as string,
      workspaceId: me.workspaceId as string,
      email: typeof me.email === "string" ? me.email : null,
      name: typeof me.name === "string" ? me.name : null,
      provider: typeof me.provider === "string" ? me.provider : null,
    };
  } catch (error) {
    // Network timeouts and server errors are not an indication that the local
    // Keycloak session is invalid. Retain it so a transient outage cannot sign
    // the user out; discard only a definitive client/authentication response.
    const definitiveFailure =
      error instanceof AuthenticationResponseError &&
      error.status >= 400 &&
      error.status < 500;
    if (definitiveFailure) await write(null);
    return {
      signedIn: !definitiveFailure,
      userId: session.userId || null,
      workspaceId: session.workspaceId || null,
      email: null,
      name: null,
      provider: null,
    };
  }
}
export async function logoutAccount() {
  privacyRevision++;
  const session = await read();
  await write(null);
  if (session) {
    if (session.sessionToken) {
      try {
        await request("/auth/session/logout", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.sessionToken}` },
        });
      } catch {}
    }
    try {
      await request("/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
    } catch {
      /* local removal still protects the account */
    }
  }
  return { signedIn: false as const };
}
export async function accountAccessToken() {
  return (await read())?.accessToken ?? null;
}

export async function accountManagedIdentity(): Promise<string> {
  await accountSessionToken();
  const current = await read();
  if (!current?.userId) throw new Error("Central identity is unavailable.");
  return current.userId;
}

let managedSessionExchange: Promise<string> | null = null;
/** The opaque central session stays in main-process OS-protected storage. */
export async function accountSessionToken(): Promise<string> {
  const session = await read();
  if (!session) throw new Error("Sign in to your Chareh account first.");
  if (session.sessionToken) return session.sessionToken;
  if (!managedSessionExchange) {
    managedSessionExchange = (async () => {
      await accountStatus();
      const current = await read();
      if (!current) throw new Error("Sign in to your Chareh account first.");
      const exchanged = await request("/auth/session/exchange", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${current.accessToken}`,
          "Idempotency-Key": randomBytes(24).toString("hex"),
        },
        body: JSON.stringify({
          deviceName: "Chareh desktop",
          devicePlatform: process.platform,
        }),
      });
      if (
        typeof exchanged?.sessionToken !== "string" ||
        !/^[\w-]{43}$/.test(exchanged.sessionToken)
      )
        throw new Error("Invalid central session exchange.");
      if ((await read())?.accessToken !== current.accessToken) {
        await request("/auth/session/logout", {
          method: "POST",
          headers: { Authorization: `Bearer ${exchanged.sessionToken}` },
        }).catch(() => {});
        throw new Error("The account changed during sign-in.");
      }
      await write({
        ...current,
        sessionToken: exchanged.sessionToken,
        userId: exchanged.userId,
        workspaceId: exchanged.workspaceId,
      });
      return exchanged.sessionToken as string;
    })().finally(() => {
      managedSessionExchange = null;
    });
  }
  return managedSessionExchange;
}
export async function trainingConsent() {
  const token = await accountAccessToken();
  if (!token) return { available: false, enabled: false, version: "" };
  const result = await request("/auth/consent", {
    headers: { Authorization: `Bearer ${token}` },
  });
  return {
    available: true,
    enabled: Boolean(result.trainingDataConsent),
    version: String(result.version || ""),
  };
}
export async function setTrainingConsent(enabled: boolean, version: string) {
  privacyRevision++;
  pendingConsentChanges++;
  try {
    const token = await accountAccessToken();
    if (!token)
      throw new Error("Sign in before changing training-data consent.");
    const result = await request("/auth/consent", {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ trainingDataConsent: enabled, version }),
    });
    return {
      available: true as const,
      enabled: Boolean(result.trainingDataConsent),
      version: String(result.version || ""),
    };
  } finally {
    privacyRevision++;
    pendingConsentChanges--;
  }
}

/** Bind the consent check to the exact account token used for the upload. */
export async function consentedTrainingToken(
  version: string,
): Promise<string | null> {
  if (pendingConsentChanges > 0) return null;
  const revision = privacyRevision;
  const token = await accountAccessToken();
  if (!token) return null;
  const result = await request("/auth/consent", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (
    result.trainingDataConsent !== true ||
    result.version !== version ||
    (await accountAccessToken()) !== token ||
    revision !== privacyRevision
  )
    return null;
  return token;
}
