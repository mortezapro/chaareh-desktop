import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { buildProjectEvidence } from "./project_evidence";

it("finds the requested symbol, a related test and its dependency, then refreshes edited and deleted files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "project-evidence-"));
  const paths = ["billing.ts", "billing.test.ts", "math.ts", "dist/billing.ts"];
  try {
    await fs.mkdir(path.join(root, "dist"));
    await Promise.all([
      fs.writeFile(
        path.join(root, "billing.ts"),
        "import { sum } from './math';\n\n\n\nexport function computeInvoice() {}",
      ),
      fs.writeFile(path.join(root, "billing.test.ts"), "import './billing';"),
      fs.writeFile(path.join(root, "math.ts"), "export const sum = 1;"),
      fs.writeFile(
        path.join(root, "dist/billing.ts"),
        "export function computeInvoice() {}",
      ),
    ]);
    const options = { root, paths, request: "اصلاح computeInvoice" };
    await expect(
      buildProjectEvidence({ ...options, request: "Review billing behavior" }),
    ).resolves.toEqual([]);
    const first = await buildProjectEvidence(options);
    expect(first.map(({ path }) => path)).toEqual([
      "billing.ts",
      "billing.test.ts",
      "math.ts",
    ]);
    expect(first[0]).toMatchObject({
      symbol: "computeInvoice",
      startLine: 2,
      endLine: 5,
      reason: "symbol match",
    });
    await fs.writeFile(
      path.join(root, "billing.ts"),
      "export function calculateTotal() {}",
    );
    await fs.unlink(path.join(root, "math.ts"));
    const next = await buildProjectEvidence({
      ...options,
      request: "اصلاح `billing.ts`",
      selectedPaths: ["billing.test.ts"],
    });
    expect(next[0]).toMatchObject({
      path: "billing.test.ts",
      reason: "selected",
    });
    expect(next[1]).toMatchObject({
      path: "billing.ts",
      reason: "explicit path",
      endLine: 1,
    });
    expect(next[1].version).not.toBe(first[0].version);
    await expect(
      buildProjectEvidence({ ...options, signal: AbortSignal.abort() }),
    ).rejects.toThrow();
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
