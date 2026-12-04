import { app } from "electron";

export const PRODUCTION_API_URL = "https://api.chaareh.com/v1";

export function validatedApiBase(configured?: string): string {
  const url = new URL(
    configured ||
      (app.isPackaged ? PRODUCTION_API_URL : "http://127.0.0.1:8080/v1"),
  );
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const production = new URL(PRODUCTION_API_URL);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.origin !== production.origin && (app.isPackaged || !loopback)) ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && !app.isPackaged && loopback))
  ) {
    throw new Error("Untrusted API destination.");
  }
  return url.toString().replace(/\/$/, "");
}

export function apiBaseURL(): string {
  return validatedApiBase(
    process.env.chareh_PLUGIN_API_URL || process.env.chareh_API_URL,
  );
}

export function apiFetch(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const target = new URL(url);
  const base = new URL(apiBaseURL());
  const local =
    !app.isPackaged &&
    ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
  if (
    target.username ||
    target.password ||
    (target.origin !== base.origin && !local)
  ) {
    throw new Error("Untrusted API destination.");
  }
  validatedApiBase(target.origin);
  return fetch(url, { ...init, redirect: "error" });
}
