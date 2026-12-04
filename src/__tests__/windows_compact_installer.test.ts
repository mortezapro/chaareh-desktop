import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  compactInstallerScript,
  createCompactWindowsInstaller,
} from "@/lib/windows_compact_installer";

const run = promisify(execFile);
const root = process.cwd();
const cache = path.join(root, "node_modules/.cache/chareh-nsis");
const compiler = existsSync(cache)
  ? (await fs.readdir(cache))
      .map((entry) =>
        path.join(cache, entry, "nsis-bundle/windows/makensis.exe"),
      )
      .find(existsSync)
  : undefined;
const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

it("escapes NSIS variables in paths and rejects script injection", () => {
  expect(
    compactInstallerScript("C:\\$data", "C:\\out.exe", "C:\\icon.ico"),
  ).toContain('File /r "C:\\$$data\\*"');
  expect(() => compactInstallerScript('bad"\nSection', "out", "icon")).toThrow(
    "Invalid NSIS path",
  );
});

// Native build-tool acceptance test: run after the first Windows make has cached
// NSIS. The fake updater records arguments and exits; it never installs the app.
describe.skipIf(process.platform !== "win32" || !compiler)(
  "compact Squirrel payload",
  () => {
    it("preserves package files, forwards silent installation and exit status", async () => {
      const dir = await fs.mkdtemp(
        path.join(os.tmpdir(), "chareh-compact-test-"),
      );
      directories.push(dir);
      const tool = compiler!;
      const env = { ...process.env, NSISDIR: path.dirname(tool) };
      const vendor = path.join(root, "node_modules/electron-winstaller/vendor");
      const zip = path.join(vendor, "7z.exe");
      const payload = path.join(dir, "payload");
      const app = path.join(dir, "app");
      await fs.mkdir(payload);
      await fs.mkdir(app);
      // Repeated data beyond ZIP's 32KiB dictionary demonstrates solid LZMA's
      // benefit without removing any payload bytes.
      const block = randomBytes(256 * 1024);
      const contents = Buffer.concat(Array(8).fill(block));
      await fs.writeFile(path.join(app, "runtime.bin"), contents);
      await run(
        zip,
        ["a", "-tzip", path.join(payload, "test-1.0.0-full.nupkg"), "."],
        { cwd: app },
      );
      await fs.writeFile(
        path.join(payload, "RELEASES"),
        "original release metadata",
      );
      const marker = path.join(dir, "arguments.txt");
      const updaterScript = path.join(dir, "updater.nsi");
      await fs.writeFile(
        updaterScript,
        `Unicode true
OutFile "${path.join(payload, "Update.exe")}"
RequestExecutionLevel user
SilentInstall silent
!include "FileFunc.nsh"
Section
  \u0024{GetParameters} $0
  FileOpen $1 "${marker}" w
  FileWrite $1 $0
  FileClose $1
  SetErrorLevel 23
SectionEnd
`,
      );
      await run(tool, ["/V2", updaterScript], { env });
      const payloadZip = path.join(dir, "payload.zip");
      await run(zip, ["a", "-tzip", payloadZip, "."], { cwd: payload });
      const setup = path.join(dir, "Setup.exe");
      await fs.copyFile(path.join(vendor, "Setup.exe"), setup);
      await run(path.join(vendor, "WriteZipToSetup.exe"), [setup, payloadZip]);
      const original = await fs.readFile(setup);
      const failedSign = vi.fn().mockRejectedValue(new Error("Signing failed"));
      await expect(
        createCompactWindowsInstaller(setup, root, failedSign),
      ).rejects.toThrow("Signing failed");
      expect(await fs.readFile(setup)).toEqual(original);
      const sign = vi.fn().mockResolvedValue(undefined);
      await createCompactWindowsInstaller(setup, root, sign);
      expect(sign).toHaveBeenCalledTimes(1);
      expect((await fs.stat(setup)).size).toBeLessThan(original.length);
      const extracted = path.join(dir, "extracted");
      await run(zip, ["x", setup, `-o${extracted}`, "-y"]);
      const packageEntry = (
        await fs.readdir(extracted, { recursive: true })
      ).find((entry) => entry.endsWith("test-1.0.0-full.nupkg"));
      expect(packageEntry).toBeDefined();
      const nupkg = path.join(extracted, packageEntry!);
      await run(zip, ["x", nupkg, `-o${extracted}/app`, "-y"]);
      expect(
        await fs.readFile(path.join(extracted, "app/runtime.bin")),
      ).toEqual(contents);
      const { createHash } = await import("node:crypto");
      const bytes = await fs.readFile(nupkg);
      const hash = createHash("sha1").update(bytes).digest("hex").toUpperCase();
      expect(
        await fs.readFile(path.join(path.dirname(nupkg), "RELEASES"), "utf8"),
      ).toBe(`${hash} test-1.0.0-full.nupkg ${bytes.length}\n`);
      await expect(run(setup, ["/S"])).rejects.toMatchObject({ code: 23 });
      expect(await fs.readFile(marker, "utf8")).toMatch(
        /^--install ".+" --silent$/,
      );
      await expect(
        run(setup, ["--silent", "--test-extra"]),
      ).rejects.toMatchObject({ code: 23 });
      expect(await fs.readFile(marker, "utf8")).toMatch(
        /^--install ".+" --silent --test-extra$/,
      );
      expect(
        (await fs.readdir(dir)).some((name) => name.startsWith(".compact-")),
      ).toBe(false);
    }, 120_000);
  },
);
