// @vitest-environment node
import http from "node:http";
import { afterEach, expect, it } from "vitest";
import {
  assertRuntimePortAvailable,
  waitForRuntimeHttp,
} from "./local_runtime_session";

const servers: http.Server[] = [];
async function server(status: number, headers: http.OutgoingHttpHeaders = {}) {
  const instance = http.createServer((_req, res) => {
    res.writeHead(status, headers);
    res.end("response");
  });
  servers.push(instance);
  await new Promise<void>((resolve) =>
    instance.listen(0, "127.0.0.1", resolve),
  );
  const address = instance.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}`, port: address.port };
}
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (instance) =>
        new Promise<void>((resolve) => {
          instance.closeAllConnections();
          instance.close(() => resolve());
        }),
    ),
  );
});

it("recognizes an actual API server whose root returns 404", async () => {
  const { url } = await server(404);
  await expect(
    waitForRuntimeHttp(url, new AbortController().signal, 1000),
  ).resolves.toBeUndefined();
});
it("does not follow a login redirect outside the app", async () => {
  const { url } = await server(302, {
    Location: "http://127.0.0.1:1/must-not-be-contacted",
  });
  await expect(
    waitForRuntimeHttp(url, new AbortController().signal, 1000),
  ).resolves.toBeUndefined();
});
it("refuses an occupied port and leaves its existing server alive", async () => {
  const { url, port } = await server(200);
  await expect(assertRuntimePortAvailable(port)).rejects.toThrow(
    "already in use",
  );
  expect((await fetch(url)).status).toBe(200);
});
it("times out on a server that only returns 500", async () => {
  const { url } = await server(500);
  await expect(
    waitForRuntimeHttp(url, new AbortController().signal, 50),
  ).rejects.toThrow("did not become ready");
});
it("cancels an in-flight HTTP check promptly", async () => {
  const instance = http.createServer(() => {});
  servers.push(instance);
  await new Promise<void>((resolve) =>
    instance.listen(0, "127.0.0.1", resolve),
  );
  const address = instance.address() as { port: number };
  const controller = new AbortController();
  const check = waitForRuntimeHttp(
    `http://127.0.0.1:${address.port}`,
    controller.signal,
    10_000,
  );
  controller.abort();
  await expect(check).rejects.toThrow("stopped");
});
