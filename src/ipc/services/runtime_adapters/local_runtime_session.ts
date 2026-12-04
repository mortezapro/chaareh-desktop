import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import { constants } from "node:fs";
import treeKill from "tree-kill";
import {
  spawnStreaming,
  type SpawnStreamingResult,
} from "../../utils/spawn_streaming";
import { buildWindowsCommandInvocation } from "../../utils/windows_command";
import {
  readRuntimeFile,
  runtimeFileExists,
  runtimePrecondition,
  containedRuntimePath,
  type DetectedRuntime,
} from "./detect_runtime";

export interface RuntimeCommand {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
}

function terminateRuntimeProcess(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(force);
      clearTimeout(deadline);
      resolve();
    };
    child.once("close", finish);
    const force = setTimeout(
      () => treeKill(child.pid!, "SIGKILL", () => {}),
      3000,
    );
    const deadline = setTimeout(() => {
      child.removeListener("close", finish);
      reject(
        new Error(`Runtime process ${child.pid} did not stop after SIGKILL.`),
      );
    }, 8000);
    treeKill(child.pid!, "SIGTERM", () => {});
  });
}

export async function findRuntimeExecutable(
  name: string,
  env = process.env,
): Promise<string | null> {
  const suffixes =
    process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  for (const directory of (env.PATH || env.Path || "")
    .split(path.delimiter)
    .filter(Boolean)) {
    for (const suffix of suffixes) {
      const candidate = path.resolve(
        directory.replace(/^"|"$/g, ""),
        `${name}${suffix}`,
      );
      try {
        await fs.access(
          candidate,
          process.platform === "win32" ? constants.F_OK : constants.X_OK,
        );
        if ((await fs.stat(candidate)).isFile()) return candidate;
      } catch {
        /* Try the next PATH entry. */
      }
    }
  }
  return null;
}

export async function allocateRuntimePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

export async function assertRuntimePortAvailable(port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const server = net.createServer();
    server.once("error", () =>
      reject(
        runtimePrecondition(
          `Port ${port} is already in use. Stop the conflicting server before running this app. Chareh will not terminate another application's process.`,
        ),
      ),
    );
    server.listen(port, "127.0.0.1", () =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });
}

/** HTTP readiness is independent of framework log formatting and stderr/stdout. */
export async function waitForRuntimeHttp(
  url: string,
  signal: AbortSignal,
  timeoutMs = 120_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!signal.aborted && Date.now() < deadline) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(
      abort,
      Math.min(1000, Math.max(1, deadline - Date.now())),
    );
    try {
      const response = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
      });
      await response.body?.cancel();
      // API-only servers may return 404 at /. Login redirects are ready too.
      if (response.status >= 200 && response.status < 500) return;
    } catch {
      /* A refused connection is normal during compilation/startup. */
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
    if (!signal.aborted)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(poll);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const poll = setTimeout(done, 200);
        signal.addEventListener("abort", done, { once: true });
      });
  }
  throw runtimePrecondition(
    signal.aborted
      ? "Runtime startup was stopped."
      : `The server did not become ready at ${url}. Check the runtime logs and project environment configuration.`,
  );
}

export interface LocalRuntimeSessionOptions {
  signal?: AbortSignal;
  runtime: DetectedRuntime;
  port: number;
  env: NodeJS.ProcessEnv;
  onOutput(stream: "stdout" | "stderr", message: string): void;
  onPrimaryProcess(child: ChildProcess): void;
  onExit(code: number | null, signal: NodeJS.Signals | null): void;
}

/**
 * One lifecycle owns dependency setup and every service. Stop aborts admission
 * synchronously and drains all children before the coordinator can release it.
 */
export class LocalRuntimeSession {
  private readonly abortController = new AbortController();
  private readonly children = new Set<ChildProcess>();
  private stopped = false;
  private stopPromise?: Promise<void>;
  private exitPublished = false;
  private dotnetSdkMajor = 0;

  private readonly onAbort = () => this.cancel();

  constructor(private readonly options: LocalRuntimeSessionOptions) {
    if (options.signal?.aborted) this.cancel();
    else
      options.signal?.addEventListener("abort", this.onAbort, { once: true });
  }

  processes(): ChildProcess[] {
    return [...this.children];
  }

  cancel(): void {
    this.options.signal?.removeEventListener("abort", this.onAbort);
    this.stopped = true;
    this.abortController.abort();
  }

  stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.cancel();
    this.stopPromise = (async () => {
      const results = await Promise.allSettled(
        [...this.children].map(terminateRuntimeProcess),
      );
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
    })().catch((error) => {
      this.stopPromise = undefined;
      throw error;
    });
    return this.stopPromise;
  }

  private assertActive(): void {
    if (this.stopped) throw runtimePrecondition("Runtime startup was stopped.");
  }

  private track(child: ChildProcess): void {
    this.children.add(child);
    child.once("close", () => this.children.delete(child));
  }

  private async run(
    command: RuntimeCommand,
    label: string,
    timeoutMs = 600_000,
  ): Promise<SpawnStreamingResult> {
    this.assertActive();
    this.options.onOutput(
      "stdout",
      `[${this.options.runtime.label}] ${label}\n`,
    );
    const result = await spawnStreaming({
      ...command,
      env: command.env || this.options.env,
      signal: this.abortController.signal,
      timeoutMs,
      onProcess: (child) => this.track(child),
      onOutput: (chunk) => this.options.onOutput("stdout", chunk),
    });
    this.assertActive();
    if (result.code !== 0 || result.timedOut || result.aborted) {
      throw runtimePrecondition(
        `${label} failed${result.timedOut ? " (timed out)" : ""}. Check the runtime logs.\n${(result.stderr || result.stdout).slice(-2000)}`,
      );
    }
    return result;
  }

  private async tool(
    name: string,
    versionArgs = ["--version"],
  ): Promise<string> {
    this.assertActive();
    const executable = await findRuntimeExecutable(name, this.options.env);
    this.assertActive();
    if (!executable)
      throw runtimePrecondition(
        `${this.options.runtime.label} requires ${name}. Install it and make it available on PATH, then run the app again.`,
      );
    const result = await this.run(
      { command: executable, args: versionArgs, cwd: this.options.runtime.cwd },
      `Checking ${name}`,
      15_000,
    );
    if (name === "dotnet") {
      const version = /^(\d+)\.\d+\.\d+/m.exec(result.stdout.trim());
      if (!version)
        throw runtimePrecondition(
          "ASP.NET Core requires the .NET SDK. Only a runtime, or no SDK, was found. Install the SDK version requested by the project.",
        );
      this.dotnetSdkMajor = Number(version[1]);
    }
    return executable;
  }

  private async startService(
    command: RuntimeCommand,
    primary: boolean,
  ): Promise<void> {
    this.assertActive();
    const invocation = buildWindowsCommandInvocation(
      command.command,
      command.args,
    );
    const child = spawn(invocation.command, invocation.args, {
      cwd: command.cwd,
      env: command.env || this.options.env,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.track(child);
    if (primary) this.options.onPrimaryProcess(child);
    child.stdout?.on("data", (chunk) =>
      this.options.onOutput("stdout", chunk.toString()),
    );
    child.stderr?.on("data", (chunk) =>
      this.options.onOutput("stderr", chunk.toString()),
    );
    child.once("close", (code, signal) => {
      if (this.stopped || this.exitPublished) return;
      this.exitPublished = true;
      void this.stop()
        .then(() => this.options.onExit(code, signal))
        .catch((error) =>
          this.options.onOutput(
            "stderr",
            `Runtime cleanup failed: ${String(error)}\n`,
          ),
        );
    });
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    this.assertActive();
  }

  async start(): Promise<string> {
    const { runtime, port } = this.options;
    const url = `http://127.0.0.1:${port}`;
    const command = (
      executable: string,
      args: string[],
      env?: NodeJS.ProcessEnv,
    ): RuntimeCommand => ({ command: executable, args, cwd: runtime.cwd, env });
    try {
      if (runtime.framework === "laravel") {
        const php = await this.tool("php");
        const composer = await this.tool("composer");
        const laravelEnv = await readRuntimeFile(
          path.join(runtime.cwd, ".env"),
        );
        if (
          !this.options.env.APP_KEY &&
          !/^APP_KEY\s*=\s*(?:"[^"]+"|'[^']+'|[^\s#'"]+)\s*(?:#.*)?$/m.test(
            laravelEnv || "",
          )
        ) {
          throw runtimePrecondition(
            "Laravel needs a configured .env and APP_KEY. Prepare the project's environment before running it; Chareh does not create secrets or run database migrations automatically.",
          );
        }
        await this.run(
          command(composer, ["install", "--no-interaction", "--prefer-dist"]),
          "Installing Composer dependencies",
        );
        if (runtime.vite) {
          const manager = runtime.packageManager || "npm";
          const executable = await this.tool(manager);
          const node = await this.tool("node");
          const installArgs =
            manager === "npm"
              ? [
                  (await runtimeFileExists(
                    path.join(runtime.cwd, "package-lock.json"),
                  ))
                    ? "ci"
                    : "install",
                  "--no-audit",
                  "--no-fund",
                ]
              : [
                  "install",
                  ...(manager === "pnpm" &&
                  (await runtimeFileExists(
                    path.join(runtime.cwd, "pnpm-lock.yaml"),
                  ))
                    ? ["--frozen-lockfile"]
                    : []),
                ];
          await this.run(
            command(executable, installArgs),
            "Installing Vite dependencies",
          );
          const viteEntry = path.join(
            runtime.cwd,
            "node_modules",
            "vite",
            "bin",
            "vite.js",
          );
          if (!(await runtimeFileExists(viteEntry)))
            throw runtimePrecondition(
              "Vite was not installed in node_modules. Check the project dependencies; Yarn PnP projects require a custom start command.",
            );
          const vitePort = await allocateRuntimePort();
          await this.startService(
            command(
              node,
              [
                viteEntry,
                "--host",
                "127.0.0.1",
                "--port",
                String(vitePort),
                "--strictPort",
              ],
              { ...this.options.env, APP_URL: url },
            ),
            false,
          );
          await waitForRuntimeHttp(
            `http://127.0.0.1:${vitePort}`,
            this.abortController.signal,
          );
        }
        await this.startService(
          command(php, [
            "artisan",
            "serve",
            "--host=127.0.0.1",
            `--port=${port}`,
            "--tries=1",
            "--no-interaction",
          ]),
          true,
        );
      } else if (runtime.framework === "aspnet") {
        const dotnet = await this.tool("dotnet");
        if (runtime.reload !== false && this.dotnetSdkMajor < 7)
          throw runtimePrecondition(
            "Automatic ASP.NET Core reload requires .NET SDK 7 or newer. Install a compatible SDK or set reload to false in .chareh/runtime.json.",
          );
        const args =
          runtime.reload === false
            ? [
                "run",
                "--project",
                runtime.project!,
                "--no-launch-profile",
                "--",
                "--urls",
                url,
              ]
            : [
                "watch",
                "--non-interactive",
                "--project",
                runtime.project!,
                "run",
                "--",
                "--no-launch-profile",
                "--",
                "--urls",
                url,
              ];
        await this.startService(
          command(dotnet, args, {
            ...this.options.env,
            ASPNETCORE_URLS: url,
            ASPNETCORE_ENVIRONMENT: "Development",
            DOTNET_ENVIRONMENT: "Development",
            DOTNET_NOLOGO: "1",
            DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER: "1",
            DOTNET_WATCH_SUPPRESS_BROWSER_REFRESH: "1",
          }),
          true,
        );
      } else {
        await this.startPython(command);
      }
      await waitForRuntimeHttp(url, this.abortController.signal);
      this.assertActive();
      return url;
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  private async startPython(
    command: (
      executable: string,
      args: string[],
      env?: NodeJS.ProcessEnv,
    ) => RuntimeCommand,
  ): Promise<void> {
    const { runtime, port } = this.options;
    const venv = path.join(runtime.cwd, ".venv");
    let exists = false;
    try {
      await fs.lstat(venv);
      exists = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (exists) await containedRuntimePath(runtime.cwd, ".venv");
    if (!exists) {
      let python = await findRuntimeExecutable(
        process.platform === "win32" ? "python" : "python3",
        this.options.env,
      );
      if (!python)
        python = await findRuntimeExecutable("python", this.options.env);
      if (!python)
        throw runtimePrecondition(
          "Install Python 3 with venv support and add it to PATH, then run the app again.",
        );
      await this.run(
        command(python, ["-m", "venv", venv]),
        "Creating project-local Python environment",
        120_000,
      );
    }
    const python = path.join(
      venv,
      process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
    );
    try {
      await fs.access(python);
    } catch {
      throw runtimePrecondition(
        "The project's .venv is incomplete or belongs to another operating system. Recreate it using Python 3.",
      );
    }
    const env = {
      ...this.options.env,
      VIRTUAL_ENV: venv,
      PYTHONUNBUFFERED: "1",
      PIP_NO_INPUT: "1",
      PIP_DISABLE_PIP_VERSION_CHECK: "1",
      FLASK_DEBUG: "0",
      PIP_REQUIRE_VIRTUALENV: "true",
      PATH: [
        path.dirname(python),
        this.options.env.PATH || this.options.env.Path,
      ]
        .filter(Boolean)
        .join(path.delimiter),
      PYTHONPATH: [
        runtime.appDirectory || runtime.cwd,
        this.options.env.PYTHONPATH,
      ]
        .filter(Boolean)
        .join(path.delimiter),
    };
    if (
      (await readRuntimeFile(path.join(runtime.cwd, "requirements.txt"))) !==
      null
    ) {
      await this.run(
        command(
          python,
          ["-m", "pip", "install", "-r", "requirements.txt"],
          env,
        ),
        "Installing Python dependencies",
      );
    } else if (
      (await readRuntimeFile(path.join(runtime.cwd, "pyproject.toml"))) !== null
    ) {
      await this.run(
        command(python, ["-m", "pip", "install", "-e", "."], env),
        "Installing Python project",
      );
    }
    let args: string[];
    if (runtime.framework === "django")
      args = [
        "manage.py",
        "runserver",
        `127.0.0.1:${port}`,
        ...(runtime.reload === false ? ["--noreload"] : []),
      ];
    else if (runtime.framework === "flask")
      args = [
        "-m",
        "flask",
        "--app",
        runtime.entrypoint!,
        "run",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--no-debugger",
        runtime.reload === false ? "--no-reload" : "--reload",
      ];
    else
      args = [
        "-m",
        "uvicorn",
        runtime.entrypoint!,
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        ...(runtime.factory ? ["--factory"] : []),
        ...(runtime.reload === false ? [] : ["--reload"]),
      ];
    await this.startService(command(python, args, env), true);
  }
}
