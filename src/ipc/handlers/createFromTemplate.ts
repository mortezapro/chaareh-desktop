import path from "path";
import fs from "fs-extra";
import { app } from "electron";
import { copyDirectoryRecursive } from "../utils/file_utils";
import { gitClone, getCurrentCommitHash } from "../utils/git_utils";
import { readSettings } from "@/main/settings";
import { getTemplateOrThrow } from "../utils/template_utils";
import log from "electron-log";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

const logger = log.scope("createFromTemplate");
import { reactStarterFiles } from "../utils/react_starter";

export async function createFromTemplate({
  fullAppPath,
  templateId: requestedTemplateId,
}: {
  fullAppPath: string;
  templateId?: string | null;
}) {
  if (requestedTemplateId === null) {
    // A blank app still needs a runnable manifest so the preview runtime does
    // not invoke pnpm in an empty directory. The starter remains intentionally
    // small and can be replaced by the first build prompt immediately.
    const sourceScaffoldPath = path.join(__dirname, "..", "..", "scaffold");
    const repoScaffoldPath = path.join(process.cwd(), "scaffold");
    await copyDirectoryRecursive(
      fs.existsSync(sourceScaffoldPath) ? sourceScaffoldPath : repoScaffoldPath,
      fullAppPath,
    );
    return;
  }
  const settings = readSettings();
  const templateId = requestedTemplateId ?? settings.selectedTemplateId;

  if (templateId === "react") {
    await fs.ensureDir(fullAppPath);
    for (const [relative, contents] of Object.entries(reactStarterFiles)) {
      const target = path.join(fullAppPath, relative);
      await fs.ensureDir(path.dirname(target));
      await fs.writeFile(target, contents, "utf8");
    }
    return;
  }
  if (templateId === "express") {
    await createExpressStarter(fullAppPath);
    return;
  }

  const template = await getTemplateOrThrow(templateId);
  if (!template.githubUrl) {
    throw new charehError(
      `Template ${templateId} has no GitHub URL`,
      charehErrorKind.External,
    );
  }
  const repoCachePath = await cloneRepo(
    template.githubUrl,
    settings.githubAccessToken?.value,
    template.githubSubdirectory,
  );
  await copyRepoToApp(
    template.githubSubdirectory
      ? path.join(repoCachePath, template.githubSubdirectory)
      : repoCachePath,
    fullAppPath,
  );
  if (templateId === "next") {
    await applyNextStarterExperience(fullAppPath);
  }
}

async function createExpressStarter(appPath: string): Promise<void> {
  await fs.ensureDir(path.join(appPath, "public"));
  await Promise.all([
    fs.writeFile(
      path.join(appPath, "package.json"),
      `${JSON.stringify(
        {
          name: "express-app",
          private: true,
          type: "module",
          scripts: {
            dev: "node --watch server.js",
            start: "node server.js",
          },
          dependencies: {
            express: "^5.2.1",
          },
        },
        null,
        2,
      )}\n`,
      "utf8",
    ),
    fs.writeFile(
      path.join(appPath, "server.js"),
      `import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const dirname = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(dirname, "public")));

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.listen(port, () => {
  console.log(\`Express server listening on http://localhost:\${port}\`);
});
`,
      "utf8",
    ),
    fs.writeFile(
      path.join(appPath, "public", "index.html"),
      `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Express.js Starter</title>
  </head>
  <body>
    <main>
      <h1>Express.js Starter</h1>
      <p>Your Express server is ready. Start building routes in <code>server.js</code>.</p>
    </main>
  </body>
</html>
`,
      "utf8",
    ),
  ]);
}

const nextStarterPage = `export default function Page() {
  return (
    <main className="chareh-page" dir="rtl">
      <div className="chareh-mark">چ</div>
      <h1>چاره</h1>
      <p>اینجا نقطه‌ی شروع ایده‌ی توست.</p>
      <div className="chareh-rule" />
      <small>با آرامش بساز، با چاره پیش برو.</small>
    </main>
  );
}
`;

const nextStarterStyles = `@font-face { font-family: "Vazirmatn"; src: url("/fonts/Vazirmatn-Regular.woff2") format("woff2"); font-weight: 400; font-display: swap; }
@font-face { font-family: "Vazirmatn"; src: url("/fonts/Vazirmatn-Bold.woff2") format("woff2"); font-weight: 700; font-display: swap; }
:root { font-family: "Vazirmatn", Tahoma, Arial, sans-serif; color: #17152d; background: #fff; }
* { box-sizing: border-box; } html, body { margin: 0; min-height: 100%; } body { background: #fff; }
.chareh-page { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 64px 24px; text-align: center; }
.chareh-mark { width: 56px; height: 56px; display: grid; place-items: center; margin-bottom: 36px; border-radius: 16px; background: #29235c; color: #fff; font-size: 25px; font-weight: 700; }
.chareh-page h1 { margin: 0; font-size: 48px; line-height: 1.2; letter-spacing: -.03em; } .chareh-page p { margin: 20px 0 0; color: #73798b; font-size: 18px; line-height: 2; } .chareh-rule { width: 64px; height: 1px; margin-top: 46px; background: #d9dbe5; } .chareh-page small { margin-top: 20px; color: #9a9eac; font-size: 14px; }
@media (max-width: 600px) { .chareh-page h1 { font-size: 40px; } }
`;

/** Give the official Next.js starter the same branded, RTL first impression as
 * the built-in React starter while leaving the rest of the template intact. */
async function applyNextStarterExperience(appPath: string): Promise<void> {
  const appDirectories = [
    path.join(appPath, "app"),
    path.join(appPath, "src", "app"),
  ];
  const pageCandidates = ["page.tsx", "page.jsx", "page.js"];
  const appDirectory = appDirectories.find((directory) =>
    pageCandidates.some((name) => fs.existsSync(path.join(directory, name))),
  );
  if (!appDirectory) return;
  const pageName = pageCandidates.find((name) =>
    fs.existsSync(path.join(appDirectory, name)),
  );
  if (!pageName) return;

  const pagePath = path.join(appDirectory, pageName);
  const page = nextStarterPage;
  await fs.writeFile(pagePath, page, "utf8");

  const stylesPath = path.join(appDirectory, "globals.css");
  await fs.writeFile(stylesPath, nextStarterStyles, "utf8");
  const fontSource = [
    path.join(process.cwd(), "assets", "fonts"),
    path.join(__dirname, "..", "..", "assets", "fonts"),
  ].find((candidate) => fs.existsSync(candidate));
  if (fontSource) {
    const fontDestination = path.join(appPath, "public", "fonts");
    await fs.ensureDir(fontDestination);
    await Promise.all(
      ["Vazirmatn-Regular.woff2", "Vazirmatn-Bold.woff2"].map((font) =>
        fs.copy(path.join(fontSource, font), path.join(fontDestination, font)),
      ),
    );
  }

  const layoutName = ["layout.tsx", "layout.jsx", "layout.js"].find((name) =>
    fs.existsSync(path.join(appDirectory, name)),
  );
  const layoutPath = layoutName ? path.join(appDirectory, layoutName) : "";
  if (layoutPath) {
    let layout = await fs.readFile(layoutPath, "utf8");
    if (!layout.includes("./globals.css")) {
      layout = `import "./globals.css";\n${layout}`;
    }
    await fs.writeFile(
      layoutPath,
      layout.replace(/<html\s+lang="[^"]*"/, '<html lang="fa" dir="rtl"'),
      "utf8",
    );
  }
}

async function cloneRepo(
  repoUrl: string,
  accessToken?: string,
  subdirectory?: string,
): Promise<string> {
  const url = new URL(repoUrl);
  if (url.protocol !== "https:") {
    throw new charehError(
      "Repository URL must use HTTPS.",
      charehErrorKind.External,
    );
  }
  if (url.hostname !== "github.com") {
    throw new charehError(
      "Repository URL must be a github.com URL.",
      charehErrorKind.Validation,
    );
  }

  // Pathname will be like "/org/repo" or "/org/repo.git"
  const pathParts = url.pathname.split("/").filter((part) => part.length > 0);

  if (pathParts.length !== 2) {
    throw new Error(
      "Invalid repository URL format. Expected 'https://github.com/org/repo'",
    );
  }

  const orgName = pathParts[0];
  const repoName = path.basename(pathParts[1], ".git"); // Remove .git suffix if present

  if (!orgName || !repoName) {
    // This case should ideally be caught by pathParts.length !== 2
    throw new Error(
      "Failed to parse organization or repository name from URL.",
    );
  }
  logger.info(`Parsed org: ${orgName}, repo: ${repoName} from ${repoUrl}`);

  const cachePath = path.join(
    app.getPath("userData"),
    "templates",
    orgName,
    repoName,
  );

  // A failed clone can leave a partial directory behind. Never treat that
  // directory as a usable cache on the next attempt.
  if (
    fs.existsSync(cachePath) &&
    !fs.existsSync(path.join(cachePath, ".git"))
  ) {
    await fs.remove(cachePath);
  }

  if (fs.existsSync(cachePath)) {
    try {
      logger.info(
        `Repo ${repoName} already exists in cache at ${cachePath}. Checking for updates.`,
      );

      // Construct GitHub API URL
      const apiUrl = `https://api.github.com/repos/${orgName}/${repoName}/commits/HEAD`;
      logger.info(`Fetching remote SHA from ${apiUrl}`);

      // Use native fetch for the template archive.
      const response = await fetch(apiUrl, {
        method: "GET",
        headers: {
          "User-Agent": "چاره", // GitHub API requires this
          Accept: "application/vnd.github.v3+json",
        },
      });
      // Handle non-200 responses
      if (!response.ok) {
        throw new Error(
          `GitHub API request failed with status ${response.status}: ${response.statusText}`,
        );
      }
      // Parse JSON directly (fetch handles streaming internally)
      const commitData = await response.json();
      const remoteSha = commitData.sha;
      if (!remoteSha) {
        throw new charehError(
          "SHA not found in GitHub API response.",
          charehErrorKind.NotFound,
        );
      }

      logger.info(`Successfully fetched remote SHA: ${remoteSha}`);

      // Compare with local SHA
      const localSha = await getCurrentCommitHash({ path: cachePath });

      if (remoteSha === localSha) {
        logger.info(
          `Local cache for ${repoName} is up to date (SHA: ${localSha}). Skipping clone.`,
        );
        return cachePath;
      } else {
        logger.info(
          `Local cache for ${repoName} (SHA: ${localSha}) is outdated (Remote SHA: ${remoteSha}). Removing and re-cloning.`,
        );
        fs.rmSync(cachePath, { recursive: true, force: true });
        // Continue to clone…
      }
    } catch (err) {
      logger.warn(
        `Error checking for updates or comparing SHAs for ${repoName} at ${cachePath}. Will attempt to re-clone. Error: `,
        err,
      );
      return cachePath;
    }
  }

  fs.ensureDirSync(path.dirname(cachePath));

  logger.info(`Cloning ${repoUrl} to ${cachePath}`);
  try {
    await gitClone({
      path: cachePath,
      url: repoUrl,
      depth: 1,
      accessToken,
      sparsePaths: subdirectory ? [subdirectory] : undefined,
    });
    logger.info(`Successfully cloned ${repoUrl} to ${cachePath}`);
  } catch (err) {
    logger.error(`Failed to clone ${repoUrl} to ${cachePath}: `, err);
    await fs.remove(cachePath).catch((cleanupError) => {
      logger.warn(
        `Failed to remove incomplete template clone ${cachePath}: `,
        cleanupError,
      );
    });
    throw err; // Re-throw the error after logging
  }
  return cachePath;
}

async function copyRepoToApp(repoCachePath: string, appPath: string) {
  logger.info(`Copying from ${repoCachePath} to ${appPath}`);
  try {
    await fs.copy(repoCachePath, appPath, {
      filter: (src, _dest) => {
        const excludedDirs = ["node_modules", ".git"];
        const relativeSrc = path.relative(repoCachePath, src);
        if (excludedDirs.includes(path.basename(relativeSrc))) {
          logger.info(`Excluding ${src} from copy`);
          return false;
        }
        return true;
      },
    });
    logger.info("Finished copying repository contents.");
  } catch (err) {
    logger.error(
      `Error copying repository from ${repoCachePath} to ${appPath}: `,
      err,
    );
    throw err; // Re-throw the error after logging
  }
}
