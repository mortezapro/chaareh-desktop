// @vitest-environment node

import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

describe("release workflow", () => {
  it("publishes and verifies the configured desktop repository and Windows filename", () => {
    const forge = fs.readFileSync("forge.config.ts", "utf8");
    const verifier = fs.readFileSync(
      "scripts/verify-release-assets.js",
      "utf8",
    );
    expect(forge).toContain('owner: "mortezapro"');
    expect(forge).toContain('name: "chaareh-desktop"');
    expect(verifier).toContain('const owner = "mortezapro"');
    expect(verifier).toContain('const repo = "chaareh-desktop"');
    // Both signed and unsigned makers must override the localized app name.
    expect(
      forge.match(/setupExe: `chareh-\$\{packageJson.version\}\.Setup.exe`/g),
    ).toHaveLength(2);
    expect(verifier).toContain("`chareh-${version}.Setup.exe`");
  });
  it.each(["\n", "\r\n"])(
    "verifies the draft inside the write-scoped publish job with %j line endings",
    (lineEnding) => {
      const workflow = fs
        .readFileSync(
          path.join(process.cwd(), ".github/workflows-disabled/release.yml"),
          "utf8",
        )
        .replace(/\r?\n/g, lineEnding);
      const publishJob = workflow.slice(workflow.indexOf("  publish:"));

      expect(publishJob).toMatch(/permissions:\r?\n      contents: write/);
      expect(publishJob).toMatch(
        /Upload provenance manifests to draft release[\s\S]*Verify release tag still points to this workflow commit[\s\S]*Verify all release assets are uploaded/,
      );
      expect(workflow).not.toMatch(/^  verify-assets:/m);
    },
  );
});
