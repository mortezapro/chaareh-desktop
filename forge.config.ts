import { windowsSign } from "./windowsSign";
import {
  removeUnusedAppPackageFiles,
  removeUnusedCopiedResources,
} from "./src/lib/packaging_cleanup";
import type { ForgeConfig } from "@electron-forge/shared-types";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { MakerDeb } from "@electron-forge/maker-deb";
import { MakerRpm } from "@electron-forge/maker-rpm";
import { MakerAppImage } from "./makers/MakerAppImage";
import { VitePlugin } from "@electron-forge/plugin-vite";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import { AutoUnpackNativesPlugin } from "@electron-forge/plugin-auto-unpack-natives";
import { readFileSync } from "fs";
import { cp } from "fs/promises";
import { createRequire } from "module";
import path from "node:path";

console.log("AZURE_CODE_SIGNING_DLIB", process.env.AZURE_CODE_SIGNING_DLIB);

const require = createRequire(import.meta.url);
const { isPrereleaseVersion } =
  require("./scripts/release-version-utils.js") as {
    isPrereleaseVersion: (version: string) => boolean;
  };
const packageJson = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version: string };

const pgRuntimeDependencies = [
  "pg",
  "pg-cloudflare",
  "pg-connection-string",
  "pg-int8",
  "pg-pool",
  "pg-protocol",
  "pg-types",
  "pgpass",
  "postgres-array",
  "postgres-bytea",
  "postgres-date",
  "postgres-interval",
  "split2",
  "xtend",
] as const;

const mysqlRuntimeDependencies = [
  "mysql2",
  "aws-ssl-profiles",
  "generate-function",
  "iconv-lite",
  "is-property",
  "long",
  "lru.min",
  "named-placeholders",
  "safer-buffer",
  "sql-escaper",
] as const;

const recastRuntimeDependencies = [
  "recast",
  "ast-types",
  "esprima",
  "source-map",
  "tiny-invariant",
  "tslib",
  "@babel/parser",
  "@babel/generator",
  "@babel/types",
  "@babel/helper-string-parser",
  "@babel/helper-validator-identifier",
  "@jridgewell/gen-mapping",
  "@jridgewell/trace-mapping",
  "@jridgewell/sourcemap-codec",
  "@jridgewell/resolve-uri",
  "jsesc",
] as const;

/**
 * What ssh2 needs at runtime, and only that.
 *
 * Its optional native helpers — cpu-features, nan, buildcheck — are left out
 * on purpose. ssh2 guards those requires and falls back to pure JavaScript,
 * so leaving them behind costs some speed and avoids shipping a binding
 * compiled against whatever Node the build machine happened to have.
 */
const ssh2RuntimeDependencies = [
  "ssh2",
  "asn1",
  "safer-buffer",
  "bcrypt-pbkdf",
  "tweetnacl",
] as const;

function isRuntimeDependency(
  file: string,
  packages: readonly string[],
): boolean {
  const normalizedFile = file.replaceAll("\\", "/");
  return packages.some((dependency) => {
    const modulePath = `/node_modules/${dependency}`;
    return (
      normalizedFile === modulePath ||
      normalizedFile.startsWith(`${modulePath}/`)
    );
  });
}

// Based on https://github.com/electron/forge/blob/6b2d547a7216c30fde1e1fddd1118eee5d872945/packages/plugin/vite/src/VitePlugin.ts#L124
const ignore = (file: string) => {
  if (!file) return false;
  // Electron Packager uses backslashes for paths on Windows. Normalize once
  // so every runtime dependency rule behaves identically on all platforms.
  const normalizedFile = file.replaceAll("\\", "/");
  // `file` always starts with `/`
  // @see - https://github.com/electron/packager/blob/v18.1.3/src/copy-filter.ts#L89-L93
  if (normalizedFile === "/node_modules") {
    return false;
  }
  if (normalizedFile.startsWith("/drizzle")) {
    return false;
  }
  if (normalizedFile.startsWith("/scaffold")) {
    return false;
  }

  if (
    normalizedFile.startsWith("/worker") &&
    !normalizedFile.startsWith("/workers")
  ) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/stacktrace-js")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/stacktrace-js/dist")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/html-to-image")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/better-sqlite3")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/chareh-keychain-reader")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/node-pty")) {
    return false;
  }
  // Codex App Server is a local executable wrapper plus platform package. It
  // must remain outside the ASAR so its binary can be spawned by Electron.
  if (normalizedFile.startsWith("/node_modules/@openai/codex")) {
    return false;
  }
  if (
    normalizedFile.startsWith("/node_modules/@anthropic-ai/claude-code") ||
    normalizedFile.startsWith("node_modules/@anthropic-ai/claude-code")
  ) {
    return false;
  }
  if (isRuntimeDependency(normalizedFile, ssh2RuntimeDependencies)) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/mustardscript")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/@mustardscript")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/node-addon-api")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/bindings")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/file-uri-to-path")) {
    return false;
  }
  if (normalizedFile === "/node_modules/@typescript") {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/@typescript/typescript6")) {
    return false;
  }
  if (normalizedFile.startsWith("/node_modules/@typescript/old")) {
    return false;
  }
  if (isRuntimeDependency(normalizedFile, pgRuntimeDependencies)) {
    return false;
  }
  if (isRuntimeDependency(normalizedFile, mysqlRuntimeDependencies)) {
    return false;
  }
  if (isRuntimeDependency(normalizedFile, recastRuntimeDependencies)) {
    return false;
  }
  // Keep scoped package directories so Electron Packager descends into the
  // runtime dependencies listed above (the filter is also called for dirs).
  if (
    normalizedFile === "/node_modules/@babel" ||
    normalizedFile === "/node_modules/@jridgewell"
  ) {
    return false;
  }
  if (
    normalizedFile === "/node_modules/ws" ||
    normalizedFile.startsWith("/node_modules/ws/")
  ) {
    return false;
  }
  if (normalizedFile.startsWith("/.vite")) {
    return false;
  }

  return true;
};

const isEndToEndTestBuild = process.env.E2E_TEST_BUILD === "true";
const isWindowsSigningEnabled = process.env.WINDOWS_SIGN === "true";
const shouldSkipNativeRebuild =
  process.env.chareh_SKIP_NATIVE_REBUILD === "true";
const nativeRebuildModules = [
  "better-sqlite3",
  "node-pty",
  "mustardscript",
  ...(process.platform === "darwin" ? ["chareh-keychain-reader"] : []),
];
const claudeRuntimePackage = `@anthropic-ai/claude-code-${process.platform}-${process.arch}`;

async function copyClaudeRuntime(buildPath: string): Promise<void> {
  const source = path.join(
    process.cwd(),
    "node_modules",
    ...claudeRuntimePackage.split("/"),
  );
  const destination = path.join(
    buildPath,
    "node_modules",
    ...claudeRuntimePackage.split("/"),
  );
  await cp(source, destination, { recursive: true });
}

if (isWindowsSigningEnabled && !process.env.AZURE_CODE_SIGNING_DLIB) {
  throw new Error(
    "WINDOWS_SIGN is enabled but AZURE_CODE_SIGNING_DLIB is not set. " +
      "Ensure Azure Trusted Signing tools are installed.",
  );
}

const config: ForgeConfig = {
  packagerConfig: {
    // Allow offline packaging with a previously downloaded Electron archive.
    ...(process.env.chareh_ELECTRON_ZIP_DIR
      ? { electronZipDir: process.env.chareh_ELECTRON_ZIP_DIR }
      : {}),
    // E2E test builds install local file: dependencies as links on Windows.
    // Dereference them so packaging does not require symlink privileges in the temp app.
    // Local file: native packages install as symlinks; dereference them so the
    // packaged app contains loadable runtime files.
    derefSymlinks: true,
    windowsSign: isWindowsSigningEnabled ? windowsSign : undefined,
    afterCopy: [
      async ({ buildPath, platform, arch }) => {
        await Promise.all([
          removeUnusedAppPackageFiles(buildPath, platform, arch),
          copyClaudeRuntime(buildPath),
        ]);
      },
    ],
    afterCopyExtraResources: [
      ({ buildPath, platform }) =>
        removeUnusedCopiedResources(buildPath, platform),
    ],
    protocols: [
      {
        name: "چاره",
        schemes: ["chareh"],
      },
    ],
    icon: "./assets/icon/logo",

    osxSign: isEndToEndTestBuild
      ? undefined
      : ({
          identity: process.env.APPLE_TEAM_ID,
          // Surface the actual signing error instead of silently continuing
          // (@electron/packager defaults continueOnError to true, which masks failures)
          continueOnError: false,
          // Skip provisioning profile search (not needed for Developer ID distribution,
          // and the cwd scan crashes on broken symlinks like CLAUDE.md)
          preEmbedProvisioningProfile: false,
        } as Record<string, unknown>),
    osxNotarize: isEndToEndTestBuild
      ? undefined
      : {
          appleId: process.env.APPLE_ID!,
          appleIdPassword: process.env.APPLE_PASSWORD!,
          teamId: process.env.APPLE_TEAM_ID!,
        },
    asar: {
      // Native modules and node-pty helper binaries must be loadable from disk.
      unpackDir: `{node_modules/chareh-keychain-reader,node_modules/node-pty,node_modules/mustardscript,node_modules/@mustardscript,node_modules/@openai/codex,node_modules/@openai/codex-*,node_modules/@anthropic-ai/claude-code,node_modules/@anthropic-ai/claude-code-*,node_modules/${claudeRuntimePackage}}`,
    },
    ignore,
    extraResource: [
      "resources/chareh-auth.env",
      "node_modules/dugite/git",
      "node_modules/@vscode",
      "node_modules/@openai/codex-win32-x64",
    ],
    // ignore: [/node_modules\/(?!(better-sqlite3|bindings|file-uri-to-path)\/)/],
  },
  rebuildConfig: shouldSkipNativeRebuild
    ? { onlyModules: [] }
    : {
        extraModules: nativeRebuildModules,
        force: true,
      },
  makers: [
    new MakerSquirrel(
      isWindowsSigningEnabled
        ? {
            windowsSign,
            iconUrl:
              "https://raw.githubusercontent.com/mortezapro/chaareh-desktop/main/assets/icon/logo.ico",
            setupIcon: "./assets/icon/logo.ico",
            setupExe: `chareh-${packageJson.version}.Setup.exe`,
          }
        : {
            iconUrl:
              "https://raw.githubusercontent.com/mortezapro/chaareh-desktop/main/assets/icon/logo.ico",
            setupIcon: "./assets/icon/logo.ico",
            setupExe: `chareh-${packageJson.version}.Setup.exe`,
          },
    ),
    new MakerZIP({}, ["darwin"]),
    new MakerRpm({
      options: {
        mimeType: ["x-scheme-handler/chareh"],
        icon: "./assets/icon/logo.png",
      },
    }),
    new MakerDeb({
      options: {
        mimeType: ["x-scheme-handler/chareh"],
        icon: "./assets/icon/logo.png",
      },
    }),
    new MakerAppImage({
      icon: "./assets/icon/logo.png",
    }),
  ],
  publishers: [
    {
      name: "@electron-forge/publisher-github",
      config: {
        repository: {
          owner: "mortezapro",
          name: "chaareh-desktop",
        },
        draft: true,
        force: true,
        prerelease: isPrereleaseVersion(packageJson.version),
      },
    },
  ],
  plugins: [
    new AutoUnpackNativesPlugin({}),
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: "src/main_bootstrap.ts",
          config: "vite.main.config.mts",
          target: "main",
        },
        {
          entry: "src/preload.ts",
          config: "vite.preload.config.mts",
          target: "preload",
        },
        {
          entry: "workers/code_explorer/code_explorer_worker.ts",
          config: "vite.code-explorer-worker.config.mts",
          target: "main",
        },
        {
          entry: "src/project_database/sqlite_worker.ts",
          config: "vite.database-worker.config.mts",
          target: "main",
        },
        {
          entry: "src/ipc/utils/sandbox/sandbox_worker.ts",
          config: "vite.sandbox-worker.config.mts",
          target: "main",
        },
      ],
      renderer: [
        {
          name: "main_window",
          config: "vite.renderer.config.mts",
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: isEndToEndTestBuild,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
