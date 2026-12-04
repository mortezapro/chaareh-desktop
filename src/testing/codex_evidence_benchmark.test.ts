// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { buildProjectEvidenceReference } from "@/desktop-features/main/ipc/handlers/local_agent/project_evidence";

const task =
  "Fix the order total at its source so combining 3 and 4 returns 7. Trace total through its imported implementation. Run node --test to verify.";
const fixture = {
  "src/orders.mjs":
    'import { combine } from "./combine.mjs";\nexport const total = combine;\n',
  "src/combine.mjs": "export const combine = (a, b) => a - b;\n",
  "orders.test.mjs":
    'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { total } from "./src/orders.mjs";\ntest("order total", () => { assert.equal(total(3, 4), 7); assert.equal(total(-2, 5), 3); });\n',
};

it.skipIf(process.env.CHAREH_CODEX_BENCHMARK !== "1")(
  "compares Codex with and without locally generated source references",
  async () => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "chareh-codex-benchmark-"),
    );
    const output = path.resolve(
      "../.tmp/efficiency-benchmark",
      path.basename(root),
    );
    fs.mkdirSync(output, { recursive: true });
    const reports = [];
    const variants =
      process.env.CHAREH_CODEX_EVIDENCE_ONLY === "1"
        ? ["evidence"]
        : ["baseline", "evidence"];
    try {
      for (const variant of variants) {
        const cwd = path.join(root, variant);
        fs.mkdirSync(path.join(cwd, "src", "modules"), { recursive: true });
        for (const [file, content] of Object.entries(fixture))
          fs.writeFileSync(path.join(cwd, file), content);
        for (let index = 0; index < 300; index++)
          fs.writeFileSync(
            path.join(cwd, "src", "modules", `module-${index}.mjs`),
            `export const unrelated${index} = ${index};\n`,
          );
        const reference =
          variant === "evidence"
            ? await buildProjectEvidenceReference({
                appPath: cwd,
                request: task,
              })
            : undefined;
        if (variant === "evidence") expect(reference).toBeTruthy();
        const env = { ...process.env };
        delete env.OPENAI_API_KEY;
        delete env.CODEX_API_KEY;
        const started = Date.now();
        const args = [
          "exec",
          "--json",
          "--ephemeral",
          "--skip-git-repo-check",
          "--sandbox",
          "workspace-write",
          "-c",
          "model_provider=openai",
          "-",
        ];
        const run = spawnSync(
          process.platform === "win32" ? "cmd.exe" : "codex",
          process.platform === "win32" ? ["/d", "/c", "codex", ...args] : args,
          {
            cwd,
            env,
            input: reference ? `${reference}\n\n${task}` : task,
            encoding: "utf8",
            timeout: 240_000,
            maxBuffer: 16 * 1024 * 1024,
            windowsHide: true,
          },
        );
        const elapsedMs = Date.now() - started;
        const events = (run.stdout ?? "").split(/\r?\n/).flatMap((line) => {
          try {
            return [JSON.parse(line)];
          } catch {
            return [];
          }
        });
        const completion = [...events]
          .reverse()
          .find((event) => event.type === "turn.completed");
        const commands = events
          .filter(
            (event) =>
              event.type === "item.completed" &&
              event.item?.type === "command_execution",
          )
          .map((event) => event.item.command);
        // Run the original acceptance test, even if the agent edited its copy.
        fs.writeFileSync(
          path.join(cwd, "orders.test.mjs"),
          fixture["orders.test.mjs"],
        );
        const check = spawnSync(
          process.execPath,
          ["--test", "orders.test.mjs"],
          { cwd, encoding: "utf8", timeout: 15_000 },
        );
        const accepted =
          check.status === 0 &&
          fs.readFileSync(path.join(cwd, "src/orders.mjs"), "utf8") ===
            fixture["src/orders.mjs"] &&
          fs.readFileSync(path.join(cwd, "src/combine.mjs"), "utf8") !==
            fixture["src/combine.mjs"];
        reports.push({
          variant,
          elapsedMs,
          referenceChars: reference?.length ?? 0,
          exitCode: run.status,
          accepted,
          usage: completion?.usage ?? null,
          commands,
        });
        fs.writeFileSync(
          path.join(output, `${variant}.jsonl`),
          run.stdout ?? "",
        );
        fs.writeFileSync(
          path.join(output, `${variant}.stderr.txt`),
          run.stderr ?? "",
        );
        fs.writeFileSync(
          path.join(output, "report.json"),
          JSON.stringify(reports, null, 2),
        );
      }
      for (const report of reports) {
        expect(report.exitCode, report.variant).toBe(0);
        expect(report.accepted, report.variant).toBe(true);
        expect(report.usage, report.variant).toBeTruthy();
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
  540_000,
);
