import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { spawnMock, streamingMock, killMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  streamingMock: vi.fn(),
  killMock: vi.fn(),
}));
vi.mock("node:child_process", () => ({
  default: { spawn: spawnMock },
  spawn: spawnMock,
}));
vi.mock("../../utils/spawn_streaming", () => ({
  spawnStreaming: streamingMock,
}));
vi.mock("tree-kill", () => ({ default: killMock }));
import {
  LocalRuntimeSession,
  findRuntimeExecutable,
  waitForRuntimeHttp,
} from "./local_runtime_session";
import type { DetectedRuntime } from "./detect_runtime";

class Child extends EventEmitter {
  pid = ++nextPid;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
}
let nextPid = 100_000;
let root: string;
let tools: string;
const children = new Map<number, Child>();
const sessions: LocalRuntimeSession[] = [];
const fetchMock = vi.fn();

async function file(name: string, content = "") {
  const target = path.join(root, name);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, { mode: 0o755 });
  return target;
}
function session(
  framework: DetectedRuntime["framework"],
  extra: Partial<DetectedRuntime> = {},
) {
  const options = {
    runtime: {
      framework,
      label: framework,
      requiresNode: false,
      cwd: root,
      ...extra,
    },
    port: 32123,
    env: { PATH: tools },
    onOutput: vi.fn(),
    onPrimaryProcess: vi.fn(),
    onExit: vi.fn(),
  };
  const runtime = new LocalRuntimeSession(options);
  sessions.push(runtime);
  return { runtime, options };
}

beforeEach(async () => {
  vi.clearAllMocks();
  root = await fs.mkdtemp(path.join(os.tmpdir(), "chareh-runtime-session-"));
  tools = path.join(root, "tools");
  for (const name of [
    "php",
    "dotnet",
    "composer",
    "npm",
    "node",
    "python",
    "python3",
  ]) {
    await file(
      `tools/${name}${process.platform === "win32" ? (name === "composer" ? ".bat" : name === "npm" ? ".cmd" : ".exe") : ""}`,
    );
  }
  fetchMock.mockImplementation(async () => new Response("ok", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  spawnMock.mockImplementation(() => {
    const child = new Child();
    children.set(child.pid, child);
    queueMicrotask(() => child.emit("spawn"));
    return child;
  });
  killMock.mockImplementation((pid, signal, callback) => {
    const child = children.get(pid);
    if (child) {
      child.signalCode = signal;
      queueMicrotask(() => child.emit("close", null, signal));
    }
    callback?.();
  });
  streamingMock.mockImplementation(async (input) => {
    if (input.args[0] === "install" || input.args[0] === "ci")
      await file("node_modules/vite/bin/vite.js");
    if (input.args[0] === "-m" && input.args[1] === "venv") {
      await file(
        ".venv/" +
          (process.platform === "win32" ? "Scripts/python.exe" : "bin/python"),
      );
    }
    return {
      code: 0,
      stdout: "9.0.100 [SDK]",
      stderr: "",
      timedOut: false,
      aborted: false,
    };
  });
});
afterEach(async () => {
  await Promise.all(sessions.splice(0).map((runtime) => runtime.stop()));
  children.clear();
  vi.unstubAllGlobals();
  await fs.rm(root, { recursive: true, force: true });
});

describe("local runtime sessions", () => {
  it("runs ASP.NET with a fixed loopback URL and no launch profile", async () => {
    const project = await file("Web & API.csproj");
    const { runtime, options } = session("aspnet", { project });
    expect(await runtime.start()).toBe("http://127.0.0.1:32123");
    expect(spawnMock).toHaveBeenCalledWith(
      expect.stringContaining("dotnet"),
      [
        "watch",
        "--non-interactive",
        "--project",
        project,
        "run",
        "--",
        "--no-launch-profile",
        "--",
        "--urls",
        "http://127.0.0.1:32123",
      ],
      expect.objectContaining({ shell: false, windowsHide: true }),
    );
    expect(options.onPrimaryProcess).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:32123",
      expect.anything(),
    );
  });
  it("runs Laravel PHP and Vite together without previewing Vite's URL", async () => {
    await file(".env", "APP_KEY=existing-secret");
    await file("package-lock.json", "{}");
    const { runtime, options } = session("laravel", { vite: true });
    expect(await runtime.start()).toBe("http://127.0.0.1:32123");
    expect(streamingMock).toHaveBeenCalledWith(
      expect.objectContaining({
        args: ["install", "--no-interaction", "--prefer-dist"],
      }),
    );
    expect(streamingMock).toHaveBeenCalledWith(
      expect.objectContaining({ args: ["ci", "--no-audit", "--no-fund"] }),
    );
    expect(spawnMock).toHaveBeenCalledTimes(2);
    expect(runtime.processes()).toHaveLength(2);
    expect(spawnMock.mock.calls[1][1]).toEqual([
      "artisan",
      "serve",
      "--host=127.0.0.1",
      "--port=32123",
      "--tries=1",
      "--no-interaction",
    ]);
    expect(JSON.stringify(options.onOutput.mock.calls)).not.toContain(
      "existing-secret",
    );
    await runtime.stop();
    expect(killMock).toHaveBeenCalledTimes(2);
    expect(options.onExit).not.toHaveBeenCalled();
  });
  it("does not generate Laravel secrets or migrate the database", async () => {
    const { runtime } = session("laravel");
    await expect(runtime.start()).rejects.toThrow(
      "configured .env and APP_KEY",
    );
    expect(spawnMock).not.toHaveBeenCalled();
    expect(
      streamingMock.mock.calls.some(
        ([input]) =>
          input.args.includes("key:generate") || input.args.includes("migrate"),
      ),
    ).toBe(false);
  });
  it.each(["fastapi", "flask", "django", "starlette"] as const)(
    "runs %s in a project-local venv",
    async (framework) => {
      await file("requirements.txt", framework);
      const { runtime } = session(framework, { entrypoint: "main:app" });
      await runtime.start();
      expect(streamingMock).toHaveBeenCalledWith(
        expect.objectContaining({
          args: ["-m", "pip", "install", "-r", "requirements.txt"],
          command: expect.stringContaining(`${path.sep}.venv${path.sep}`),
        }),
      );
      const [executable, args, options] = spawnMock.mock.calls[0];
      expect(executable).toContain(`${path.sep}.venv${path.sep}`);
      expect(args.join(" ")).toContain("127.0.0.1");
      expect(options.env.FLASK_DEBUG).toBe("0");
      expect(options.shell).toBe(false);
      if (framework === "flask") expect(args).toContain("--no-debugger");
    },
  );
  it("supports ASGI factories and pyproject dependencies", async () => {
    await file("pyproject.toml", '[project]\nname="web"');
    const { runtime } = session("fastapi", {
      entrypoint: "web:create_app",
      factory: true,
    });
    await runtime.start();
    expect(streamingMock).toHaveBeenCalledWith(
      expect.objectContaining({ args: ["-m", "pip", "install", "-e", "."] }),
    );
    expect(spawnMock.mock.calls[0][1]).toContain("--factory");
  });
  it("refuses external virtual environments before installing anything", async () => {
    await fs.symlink(
      os.tmpdir(),
      path.join(root, ".venv"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const { runtime } = session("fastapi", { entrypoint: "main:app" });
    await expect(runtime.start()).rejects.toThrow("inside the project");
    expect(streamingMock).not.toHaveBeenCalled();
  });
  it("does not start another child after cancellation", async () => {
    const { runtime } = session("aspnet", { project: "Web.csproj" });
    runtime.cancel();
    await expect(runtime.start()).rejects.toThrow("stopped");
    expect(spawnMock).not.toHaveBeenCalled();
    expect(streamingMock).not.toHaveBeenCalled();
  });
  it("kills the whole group and publishes one exit when an auxiliary service crashes", async () => {
    await file(".env", "APP_KEY=existing");
    const { runtime, options } = session("laravel", { vite: true });
    await runtime.start();
    const auxiliary = runtime.processes()[0] as unknown as Child;
    auxiliary.exitCode = 1;
    auxiliary.emit("close", 1, null);
    await vi.waitFor(() =>
      expect(options.onExit).toHaveBeenCalledWith(1, null),
    );
    expect(options.onExit).toHaveBeenCalledOnce();
    expect(runtime.processes()).toHaveLength(0);
  });
  it("reports missing tools as an actionable prerequisite error", async () => {
    const { runtime } = session("aspnet", { project: "Web.csproj" });
    await fs.rm(
      path.join(tools, process.platform === "win32" ? "dotnet.exe" : "dotnet"),
    );
    await expect(runtime.start()).rejects.toMatchObject({
      kind: "precondition",
      message: expect.stringContaining("requires dotnet"),
    });
  });
  it("supports disabling .NET source reload", async () => {
    const { runtime } = session("aspnet", {
      project: "Web.csproj",
      reload: false,
    });
    await runtime.start();
    expect(spawnMock.mock.calls[0][1][0]).toBe("run");
    expect(spawnMock.mock.calls[0][1]).not.toContain("watch");
  });
  it("fails early when dotnet has no SDK", async () => {
    streamingMock.mockResolvedValue({
      code: 0,
      stdout: "",
      stderr: "",
      timedOut: false,
      aborted: false,
    });
    const { runtime } = session("aspnet", { project: "Web.csproj" });
    await expect(runtime.start()).rejects.toThrow("requires the .NET SDK");
    expect(spawnMock).not.toHaveBeenCalled();
  });
  it("escalates a hung service from SIGTERM to SIGKILL", async () => {
    const { runtime } = session("aspnet", { project: "Web.csproj" });
    await runtime.start();
    const child = runtime.processes()[0] as unknown as Child;
    killMock.mockImplementation((_pid, _signal, callback) => callback?.());
    vi.useFakeTimers();
    try {
      const stopping = runtime.stop();
      await vi.advanceTimersByTimeAsync(3001);
      expect(killMock).toHaveBeenCalledWith(
        child.pid,
        "SIGKILL",
        expect.any(Function),
      );
      child.signalCode = "SIGKILL";
      child.emit("close", null, "SIGKILL");
      await stopping;
    } finally {
      vi.useRealTimers();
    }
  });
  it("resolves Windows native executables and Composer batch shims from PATH", async () => {
    expect(await findRuntimeExecutable("php", { PATH: tools })).toContain(
      "php",
    );
    expect(await findRuntimeExecutable("composer", { PATH: tools })).toContain(
      "composer",
    );
    expect(
      await findRuntimeExecutable("not-installed", { PATH: tools }),
    ).toBeNull();
  });
  it("accepts an API 404 as ready, but does not follow redirects", async () => {
    fetchMock.mockImplementationOnce(
      async () => new Response("not found", { status: 404 }),
    );
    await expect(
      waitForRuntimeHttp(
        "http://127.0.0.1:32123",
        new AbortController().signal,
      ),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ redirect: "manual" }),
    );
  });
  it("fails readiness on persistent server errors and on cancellation", async () => {
    fetchMock.mockImplementation(
      async () => new Response("error", { status: 500 }),
    );
    await expect(
      waitForRuntimeHttp(
        "http://127.0.0.1:32123",
        new AbortController().signal,
        10,
      ),
    ).rejects.toThrow("did not become ready");
    const controller = new AbortController();
    controller.abort();
    await expect(
      waitForRuntimeHttp("http://127.0.0.1:32123", controller.signal),
    ).rejects.toThrow("stopped");
  });
});
