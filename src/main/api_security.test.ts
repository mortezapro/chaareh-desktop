// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
const state = vi.hoisted(() => ({ directory: "", packaged: true }));
vi.mock("electron", () => ({
  app: {
    getPath: () => state.directory,
    getVersion: () => "1.0.0",
    get isPackaged() {
      return state.packaged;
    },
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(s),
    decryptString: (b: Buffer) => b.toString(),
  },
  shell: { openExternal: vi.fn() },
}));
import { setTrainingConsent, logoutAccount } from "./chareh_account_auth";
import { apiFetch, validatedApiBase } from "./api_config";
import { recordCharehTrainingInteraction } from "./chareh_training_data";
import { TRAINING_DATA_CONSENT_VERSION as version } from "../lib/trainingData";
const interaction = {
  settings: {
    telemetryUserId: "client",
    trainingDataConsent: "opted_in",
    trainingDataConsentVersion: version,
  },
  prompt: "PRIVATE PROMPT",
  response: "PRIVATE RESPONSE",
  model: "model",
  chatMode: "ask" as const,
  outcome: "completed" as const,
};
const sessionFile = () =>
  path.join(state.directory, "chareh-account-session.bin");
beforeEach(async () => {
  state.packaged = true;
  state.directory = await mkdtemp(path.join(os.tmpdir(), "chareh-security-"));
  vi.stubEnv("chareh_PLUGIN_API_URL", "https://api.chaareh.com/v1");
  await writeFile(
    sessionFile(),
    JSON.stringify({
      accessToken: "account-one",
      userId: "one",
      workspaceId: "workspace-one",
    }),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await rm(state.directory, { recursive: true, force: true });
});
it.each(["unset", "opted_out"])(
  "does not contact the network for local consent %s",
  async (consent) => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await recordCharehTrainingInteraction({
      ...interaction,
      settings: { ...interaction.settings, trainingDataConsent: consent },
    });
    expect(fetcher).not.toHaveBeenCalled();
  },
);
it("does not contact the network with an old consent version", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await recordCharehTrainingInteraction({
    ...interaction,
    settings: { ...interaction.settings, trainingDataConsentVersion: "old" },
  });
  expect(fetcher).not.toHaveBeenCalled();
});
it.each([false, "old", "network", "logout", "switch"])(
  "does not upload content when server consent/account is %s",
  async (scenario) => {
    const fetcher = vi.fn(async () => {
      if (scenario === "network") throw new Error("offline");
      if (scenario === "logout") await rm(sessionFile());
      if (scenario === "switch")
        await writeFile(
          sessionFile(),
          JSON.stringify({ accessToken: "account-two" }),
        );
      return Response.json({
        trainingDataConsent: scenario !== false,
        version: scenario === "old" ? "old" : version,
      });
    });
    vi.stubGlobal("fetch", fetcher);
    await recordCharehTrainingInteraction(interaction);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain("PRIVATE");
  },
);
it("uploads only after current server consent using the same account and trusted API", async () => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ trainingDataConsent: true, version }),
  );
  vi.stubGlobal("fetch", fetcher);
  await recordCharehTrainingInteraction(interaction);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][0]).toBe(
    "https://api.chaareh.com/v1/training-data/interactions",
  );
  expect(fetcher.mock.calls[1][1]).toMatchObject({
    redirect: "error",
    headers: { Authorization: "Bearer account-one" },
  });
});
it("rejects foreign and insecure API destinations before fetch", () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect(() =>
    apiFetch("https://evil.example/collect", {
      headers: { Authorization: "Bearer secret" },
    }),
  ).toThrow();
  expect(() => validatedApiBase("http://api.chaareh.com/v1")).toThrow();
  expect(() => validatedApiBase("http://127.0.0.1:8080/v1")).toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it("refuses redirects on authorized API requests", async () => {
  const fetcher = vi.fn(async (_url, init) => {
    expect(init.redirect).toBe("error");
    throw new TypeError("redirect rejected");
  });
  vi.stubGlobal("fetch", fetcher);
  await expect(
    apiFetch("https://api.chaareh.com/v1/auth/me", {
      headers: { Authorization: "Bearer secret" },
    }),
  ).rejects.toThrow("redirect rejected");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("permits explicitly configured loopback only in development", () => {
  state.packaged = false;
  expect(validatedApiBase("http://127.0.0.1:8080/v1")).toBe(
    "http://127.0.0.1:8080/v1",
  );
  expect(() => validatedApiBase("http://192.168.1.2/v1")).toThrow();
});

it("rejects a real HTTP redirect before a credential can reach its target", async () => {
  state.packaged = false;
  const { createServer } = await import("node:http");
  let targetHits = 0;
  const server = createServer((request, response) => {
    if (request.url === "/target") {
      targetHits++;
      response.end("unexpected");
      return;
    }
    response.writeHead(302, { Location: "/target" });
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test port");
    await expect(
      apiFetch(`http://127.0.0.1:${address.port}/redirect`, {
        headers: { Authorization: "Bearer private-token" },
      }),
    ).rejects.toThrow();
    expect(targetHits).toBe(0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

it("drops an upload when consent is revoked while its consent check is pending", async () => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT")
      return Response.json({ trainingDataConsent: false, version });
    await pending;
    return Response.json({ trainingDataConsent: true, version });
  });
  vi.stubGlobal("fetch", fetcher);
  const upload = recordCharehTrainingInteraction(interaction);
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await setTrainingConsent(false, version);
  release!();
  await upload;
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(fetcher.mock.calls)).not.toContain("PRIVATE");
});
it("sends nothing when logged out or when the configured API is untrusted", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("chareh_PLUGIN_API_URL", "https://attacker.invalid/v1");
  await recordCharehTrainingInteraction(interaction);
  expect(fetcher).not.toHaveBeenCalled();
  await rm(sessionFile());
  await recordCharehTrainingInteraction(interaction);
  expect(fetcher).not.toHaveBeenCalled();
});

it("sends no interaction while a consent change is in flight", async () => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetcher = vi.fn(async () => {
    await pending;
    return Response.json({ trainingDataConsent: false, version });
  });
  vi.stubGlobal("fetch", fetcher);
  const revocation = setTrainingConsent(false, version);
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await recordCharehTrainingInteraction(interaction);
  expect(fetcher).toHaveBeenCalledTimes(1);
  release!();
  await revocation;
});
it("removes local credentials before waiting for remote logout", async () => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetcher = vi.fn(async () => {
    await pending;
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetcher);
  const logout = logoutAccount();
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await recordCharehTrainingInteraction(interaction);
  expect(fetcher).toHaveBeenCalledTimes(1);
  release!();
  await logout;
});
