import { spawn } from "node:child_process";
import { setTimeout } from "node:timers/promises";

const port = Number(process.argv[2]);
const primaryPort = Number(process.argv[3]);
if (!Number.isInteger(port) || !Number.isInteger(primaryPort)) {
  throw new Error("Expected server port and primary port");
}
if (port !== primaryPort) {
  const deadline = Date.now() + 120_000;
  while (true) {
    try {
      const response = await fetch(`http://127.0.0.1:${primaryPort}/health`, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) break;
    } catch {}
    if (Date.now() > deadline)
      throw new Error("Primary E2E server did not start");
    await setTimeout(250);
  }
}
const child = spawn(process.execPath, ["dist/index.js", `--port=${port}`], {
  cwd: new URL("../testing/fake-llm-server/", import.meta.url),
  stdio: "inherit",
  windowsHide: true,
});
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
