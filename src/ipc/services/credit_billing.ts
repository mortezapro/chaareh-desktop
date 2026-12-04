import { app, shell } from "electron";
import {
  accountSessionToken,
  accountManagedIdentity,
} from "@/main/chareh_account_auth";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

type Funding = {
  teamId?: string;
  maxSpendMicrocredits: string;
  customSpendingCap?: boolean;
};
const choices = new Map<string, Funding>();
// Central account identity scopes preferences; signing into another account
// never inherits a prior account's team funding. Existing runs keep their scope.
export async function creditFunding(): Promise<Funding> {
  const identity = await accountManagedIdentity();
  const selection = choices.get(identity) || {
    maxSpendMicrocredits: "0",
  };
  if (selection.teamId) await validateTeamFunding(selection.teamId);
  if (identity !== (await accountManagedIdentity()))
    throw new charehError("Account changed. Try again.", charehErrorKind.Auth);
  return { ...selection };
}
async function validateTeamFunding(teamId: string) {
  const result = (await creditJSON("/teams")) as {
    teams: { id: string; usage_enabled?: boolean; closed_at?: string | null }[];
  };
  const team = result.teams.find((value) => value.id === teamId);
  if (!team || team.closed_at || team.usage_enabled === false)
    throw new charehError(
      "Team funding is no longer available. Choose an authorized workspace.",
      charehErrorKind.Validation,
    );
}
export async function setCreditFunding(input: Funding) {
  if (BigInt(input.maxSpendMicrocredits) < 0n)
    throw new charehError(
      "Choose a nonnegative spending cap; zero allows the available balance.",
      charehErrorKind.Validation,
    );
  const identity = await accountManagedIdentity();
  if (input.teamId) await validateTeamFunding(input.teamId);
  if (identity !== (await accountManagedIdentity()))
    throw new charehError("Account changed. Try again.", charehErrorKind.Auth);
  choices.set(identity, {
    ...input,
    customSpendingCap: true,
  });
}
export async function openTeamManagement(teamId: string) {
  // Authorize the destination; external URLs never carry the session token.
  await creditJSON(`/teams/${teamId}`);
  const origin = new URL(
    process.env.chareh_DASHBOARD_URL || "https://app.chaareh.com",
  );
  const local =
    !app.isPackaged &&
    origin.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(origin.hostname);
  if (
    (!local && origin.protocol !== "https:") ||
    origin.username ||
    origin.password
  )
    throw new charehError(
      "Invalid dashboard origin.",
      charehErrorKind.Validation,
    );
  await shell.openExternal(
    new URL(`/teams/${teamId}`, origin.origin).toString(),
  );
}
function baseURL() {
  return (
    process.env.chareh_PLUGIN_API_URL ||
    (!app.isPackaged
      ? "http://127.0.0.1:8080/v1"
      : "https://api.chaareh.com/v1")
  ).replace(/\/$/, "");
}
// Only main-process callers choose these fixed routes. No renderer contract
// accepts a URL, HTTP method, bearer token, tariff, price or grant quantity.
export async function creditJSON(
  route: string,
  body?: object,
  key?: string,
): Promise<unknown> {
  const token = await accountSessionToken();
  const response = await fetch(`${baseURL()}${route}`, {
    method: body ? "POST" : "GET",
    signal: AbortSignal.timeout(35000),
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = response.status === 204 ? undefined : await response.json();
  if (!response.ok)
    throw new charehError(
      result?.error?.message || "Billing request failed.",
      response.status === 401
        ? charehErrorKind.Auth
        : charehErrorKind.Validation,
    );
  return result;
}
export async function openCreditPayment(orderId: string, key: string) {
  const result = (await creditJSON(
    `/billing/orders/${orderId}/pay`,
    {},
    key,
  )) as { url: string };
  const url = new URL(result.url, "https://app.chaareh.com");
  const gateway =
    url.protocol === "https:" &&
    url.hostname === "www.zarinpal.com" &&
    /^\/pg\/StartPay\/[A-Za-z0-9-]+$/.test(url.pathname);
  const simulator =
    !app.isPackaged &&
    url.origin === "https://app.chaareh.com" &&
    /^\/api\/billing\/local\/[0-9a-f-]+$/.test(url.pathname);
  if (
    (!gateway && !simulator) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new charehError(
      "The payment gateway returned an invalid redirect.",
      charehErrorKind.External,
    );
  if (simulator) {
    const local = process.env.chareh_DASHBOARD_URL || "http://localhost:3000";
    const origin = new URL(local);
    if (
      origin.protocol !== "http:" ||
      !["localhost", "127.0.0.1"].includes(origin.hostname)
    )
      throw new charehError(
        "Invalid local dashboard origin.",
        charehErrorKind.Validation,
      );
    await shell.openExternal(new URL(url.pathname, origin).toString());
  } else await shell.openExternal(url.toString());
}
