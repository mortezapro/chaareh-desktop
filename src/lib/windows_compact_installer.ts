import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const NSIS_URL =
  "https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis%402.0.1/nsis-bundle-3.12.tar.gz";
const NSIS_SHA256 =
  "fe36a357f3a220db893498e830fd80e0769768a18a99f4e4d2447b982538feed";

function nsisString(value: string): string {
  // NSIS interprets dollar signs even inside quoted strings.
  if (/[\r\n"]/u.test(value)) throw new Error("Invalid NSIS path");
  return value.replaceAll("$", () => "$$");
}

export function compactInstallerScript(
  payload: string,
  output: string,
  icon: string,
): string {
  return `Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
RequestExecutionLevel user
Name "Chareh Setup"
OutFile "${nsisString(output)}"
Icon "${nsisString(icon)}"
!include "FileFunc.nsh"
Page instfiles
AutoCloseWindow true
ShowInstDetails nevershow
Function .onInit
  \u0024{GetParameters} $0
  ClearErrors
  \u0024{GetOptions} $0 "--silent" $1
  IfErrors +2 0
    SetSilent silent
FunctionEnd
Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /r "${nsisString(payload)}\\*"
  \u0024{GetParameters} $0
  StrCmp $0 "/S" 0 +2
    StrCpy $0 "--silent"
  ClearErrors
  ExecWait '"$PLUGINSDIR\\Update.exe" --install "$PLUGINSDIR" $0' $1
  IfErrors 0 +2
    StrCpy $1 1
  SetErrorLevel $1
SectionEnd
`;
}

async function nsisCompiler(root: string): Promise<string> {
  const cache = path.join(
    root,
    "node_modules",
    ".cache",
    "chareh-nsis",
    NSIS_SHA256,
  );
  const compiler = path.join(cache, "nsis-bundle", "windows", "makensis.exe");
  try {
    await fs.access(compiler);
    return compiler;
  } catch {
    // Download only on the first Windows make; no system-wide installation.
  }
  const response = await fetch(NSIS_URL, {
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`NSIS download failed: ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(archive).digest("hex") !== NSIS_SHA256) {
    throw new Error("NSIS download checksum mismatch");
  }
  await fs.mkdir(cache, { recursive: true });
  const archivePath = path.join(cache, "nsis.tar.gz");
  await fs.writeFile(archivePath, archive);
  await run("tar.exe", ["-xzf", archivePath, "-C", cache]);
  await fs.access(compiler);
  return compiler;
}

/** Keep Squirrel's installation/update behavior, but compress its payload once,
 * with solid LZMA instead of nesting already-compressed ZIPs inside LZMA.
 * The publishable nupkg/RELEASES are deliberately left untouched.
 */
export async function createCompactWindowsInstaller(
  setupPath: string,
  root: string,
  sign?: (file: string) => Promise<void>,
): Promise<void> {
  const compiler = await nsisCompiler(root);
  const vendor = path.join(
    path.dirname(require.resolve("electron-winstaller/package.json")),
    "vendor",
  );
  const sevenZip = path.join(vendor, "7z.exe");
  const scratch = await fs.mkdtemp(
    path.join(path.dirname(setupPath), ".compact-"),
  );
  const exec = (exe: string, args: string[], cwd?: string) =>
    run(exe, args, {
      cwd,
      env: { ...process.env, NSISDIR: path.dirname(compiler) },
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
  try {
    const payload = path.join(scratch, "payload");
    const app = path.join(scratch, "app");
    await exec(sevenZip, ["x", setupPath, `-o${payload}`, "-y"]);
    const packages = (await fs.readdir(payload)).filter((file) =>
      file.endsWith("-full.nupkg"),
    );
    if (packages.length !== 1)
      throw new Error("Expected one Squirrel full package");
    const packageName = packages[0];
    const packagePath = path.join(payload, packageName);
    await exec(sevenZip, ["x", packagePath, `-o${app}`, "-y"]);
    await fs.unlink(packagePath);
    await exec(sevenZip, ["a", "-tzip", "-mx=0", packagePath, "."], app);
    await exec(sevenZip, ["t", packagePath]);
    // Squirrel verifies the embedded package against its embedded RELEASES.
    const hash = createHash("sha1");
    for await (const chunk of createReadStream(packagePath)) hash.update(chunk);
    const sha1 = hash.digest("hex").toUpperCase();
    const packageSize = (await fs.stat(packagePath)).size;
    await fs.writeFile(
      path.join(payload, "RELEASES"),
      `${sha1} ${packageName} ${packageSize}\n`,
    );
    // Invoke Squirrel's existing Update.exe directly after extraction. A stored
    // 1GB payload cannot be embedded by Squirrel's 32-bit PE resource writer.
    // Electron 40 requires Windows 10+, which already includes .NET 4.6+.
    const output = path.join(scratch, "Compact.exe");
    const script = path.join(scratch, "installer.nsi");
    await fs.writeFile(
      script,
      compactInstallerScript(
        payload,
        output,
        path.join(root, "assets/icon/logo.ico"),
      ),
    );
    await exec(compiler, ["/V2", "/NOCD", script]);
    if (sign) await sign(output);
    const before = (await fs.stat(setupPath)).size;
    const after = (await fs.stat(output)).size;
    if (after >= before)
      throw new Error("Compact installer is larger than the original");
    await fs.copyFile(output, setupPath);
    console.log(
      `Windows installer: ${(before / 1048576).toFixed(1)} -> ${(after / 1048576).toFixed(1)} MiB (${((1 - after / before) * 100).toFixed(1)}% smaller)`,
    );
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}
