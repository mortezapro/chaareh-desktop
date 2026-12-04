import { deploymentDatabaseEnv } from "@/project_database/deployment";
import { and, eq } from "drizzle-orm";
import log from "electron-log";
import { db } from "@/db";
import { apps, coolifyAppConnections } from "@/db/schema";
import {
  charehError,
  charehErrorKind,
  ischarehError,
} from "@/errors/chareh_error";
import { getClient, readConnection, readConnectionState } from "./store";
import { readSettings } from "@/main/settings";
import { getcharehAppPath } from "@/paths/paths";
import {
  declaresStart,
  detectFrameworkType,
} from "@/ipc/utils/framework_utils";
import { buildConfigForFramework } from "@/coolify_deploy/build_config";
import {
  CoolifyClient,
  isCoolifyStatus,
  type CoolifyBuildConfig,
} from "@/ipc/utils/coolify_client";
import {
  applyCoolifyConnectionChange,
  coolifyConnectionRow,
  type CoolifyConnectionChange,
} from "./connection";
import {
  coolifyKeyName,
  ensureDeployKey,
  readPrivateKey,
  deployKeyFilePath,
  repoKeyName,
} from "@/ipc/utils/coolify_deploy_key";
import { getGitHubApiBase } from "@/ipc/handlers/github_handlers";
import {
  getCurrentCommitHash,
  getGitUncommittedFiles,
} from "@/ipc/utils/git_utils";
import { systemClock, type Clock } from "@/state_machines/clock";
import type { CoolifyDeployStage } from "./state";

const logger = log.scope("coolify_deploy_commands");

const POLL_INTERVAL_MS = 5_000;
const POLL_TIMEOUT_MS = 15 * 60 * 1000;
/** About a minute of unreachable instance before the deploy gives up. */
const MAX_POLL_FAILURES = 12;
const GITHUB_TIMEOUT_MS = 30_000;
/** How often the log says a build is still going when nothing has changed. */
const HEARTBEAT_MS = 30_000;

function elapsedLabel(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

const TERMINAL_STATUSES = ["finished", "failed", "error", "cancelled-by-user"];

/** How the pipeline reports progress back to the machine. */
export interface DeployReporter {
  stage(stage: CoolifyDeployStage): void;
  log(chunk: string): void;
  deploymentStarted(deploymentUuid: string): void;
}

export interface DeployResult {
  url: string | null;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new charehError(
      "Deployment cancelled.",
      charehErrorKind.UserCancelled,
    );
  }
}

function githubSignal(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(GITHUB_TIMEOUT_MS)]);
}

/** Reads a body under the same classifier, since it can stall after headers. */
async function githubBody(
  read: () => Promise<string>,
  signal: AbortSignal,
): Promise<string> {
  try {
    return await read();
  } catch (err) {
    throw githubError(err, signal);
  }
}

/** Cancels with the deployment, and independently if GitHub goes quiet. */
async function githubFetch(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: githubSignal(signal) });
  } catch (err) {
    throw githubError(err, signal);
  }
}

function githubError(err: unknown, signal: AbortSignal): charehError {
  if (signal.aborted) {
    return new charehError(
      "Deployment cancelled.",
      charehErrorKind.UserCancelled,
    );
  }
  const timedOut = err instanceof Error && err.name === "TimeoutError";
  return new charehError(
    `Could not reach GitHub to register the deploy key: ${
      timedOut
        ? `no response within ${GITHUB_TIMEOUT_MS / 1000}s`
        : err instanceof Error
          ? err.message
          : String(err)
    }`,
    charehErrorKind.External,
  );
}

function sleep(clock: Clock, ms: number): Promise<void> {
  return new Promise((resolve) => clock.schedule(resolve, ms));
}

/**
 * Applies a change to the app's Coolify record, fenced to one connection.
 *
 * Read-modify-write rather than a partial update, so the record cannot end up
 * describing an application on one server and an address on another. What
 * makes that safe is the fence, not the absence of other writers: a disconnect
 * landing between the read and the write deletes the row this was pinned to,
 * so the write then matches nothing rather than putting a stale record back.
 *
 * Fenced on the row the deploy started against, by id. Naming the host instead
 * described where it deploys rather than which connection it is, and those
 * differ the moment one is replaced by another to the same place: disconnect
 * mid-deploy, reconnect to the same server and project, and a write meant for
 * the connection that was abandoned lands on its replacement — hanging the old
 * application and address on it. Nothing announces that, and a later deploy
 * adopts the old application and leaves whatever domain it holds in place.
 */
async function recordConnectionChange(
  appId: number,
  connectionId: number,
  change: CoolifyConnectionChange,
): Promise<void> {
  const next = applyCoolifyConnectionChange(
    await readConnectionState(appId),
    change,
  );
  const row = coolifyConnectionRow(next);
  if (!row) return;
  // The whole row every time, fenced to the row this deploy started on. A
  // deploy can run for fifteen minutes, and an app disconnected or pointed at
  // a different Coolify meanwhile matches nothing here rather than receiving
  // an application id and URL that exist only on the instance it left.
  await db
    .update(coolifyAppConnections)
    .set(row)
    .where(
      and(
        eq(coolifyAppConnections.id, connectionId),
        eq(coolifyAppConnections.appId, appId),
      ),
    );
}

/**
 * Puts چاره's public key on the repository as a deploy key.
 *
 * "Already in use" from GitHub does not mean it is on *this* repository — a
 * deploy key belongs to exactly one repo across all of GitHub — so confirm
 * rather than assume, or the clone fails later as "repository not found".
 */
async function ensureGithubDeployKey({
  owner,
  repo,
  report,
  signal,
}: {
  owner: string;
  repo: string;
  report: DeployReporter;
  signal: AbortSignal;
}): Promise<{ keyName: string; publicKey: string }> {
  const keyName = repoKeyName(owner, repo);
  // Returns the public half and throws if it cannot be read, so there is no
  // second read here and no branch for a null that cannot arrive.
  const publicKey = await ensureDeployKey(keyName);
  const accessToken = readSettings().githubAccessToken?.value;
  if (!accessToken) {
    throw new charehError(
      "Not authenticated with GitHub, so the deploy key could not be added to " +
        `${owner}/${repo}. Reconnect GitHub and try again.`,
      charehErrorKind.Auth,
    );
  }

  const res = await githubFetch(
    `${getGitHubApiBase()}/repos/${owner}/${repo}/keys`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "چاره deploy key (Coolify)",
        key: publicKey,
        read_only: true,
      }),
    },
    signal,
  );

  if (res.ok) {
    report.log(`Added the deploy key to ${owner}/${repo}.\n`);
    return { keyName, publicKey };
  }
  const body = await githubBody(() => res.text(), signal);
  if (res.status === 422 && /already in use/i.test(body)) {
    // Paged, because the answer decides whether the user is told their key
    // belongs to another repository — and that message asks them to delete a
    // key. A default page is thirty, so a repository holding more than that
    // could hide our own key behind it and earn the user destructive advice
    // about a key that was already correct.
    const PER_PAGE = 100;
    const keys: Array<{ key?: string }> = [];
    for (let page = 1; ; page++) {
      const listed = await githubFetch(
        `${getGitHubApiBase()}/repos/${owner}/${repo}/keys?per_page=${PER_PAGE}&page=${page}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/vnd.github+json",
          },
        },
        signal,
      );
      // A failed lookup is not evidence the key belongs elsewhere; saying so would
      // send the user to delete a key that is very likely already correct.
      if (!listed.ok) {
        throw new charehError(
          `GitHub rejected the deploy key for ${owner}/${repo} as already in use, ` +
            `and listing that repository's keys to check whether it is ours failed ` +
            `(${listed.status}). Try again in a moment.`,
          charehErrorKind.External,
        );
      }
      const listedBody = await githubBody(() => listed.text(), signal);
      let pageKeys: Array<{ key?: string }>;
      try {
        const parsed: unknown = JSON.parse(listedBody);
        // Parsing is not enough: GitHub answers errors as a JSON object, and an
        // object reaching .some below is a TypeError naming neither GitHub nor
        // the key — which is the whole point of classifying this.
        if (!Array.isArray(parsed)) throw new Error("not a key list");
        pageKeys = parsed as Array<{ key?: string }>;
      } catch {
        // A proxy or a sign-in page answers 200 with HTML. Left bare that is a
        // SyntaxError with no mention of GitHub or the deploy key, which is the
        // whole explanation the user gets for a failed deploy.
        throw new charehError(
          `GitHub returned something other than a key list for ${owner}/${repo}, ` +
            `so چاره could not tell whether the deploy key it holds is already ` +
            `registered there. Try again in a moment.`,
          charehErrorKind.External,
        );
      }
      keys.push(...pageKeys);
      // A short page is the last one. Stopping on it rather than on an empty
      // one saves a request, and a full page that happens to be the last costs
      // exactly that one extra.
      if (pageKeys.length < PER_PAGE) break;
    }

    // GitHub returns the key without its trailing comment.
    const ours = publicKey.split(/\s+/).slice(0, 2).join(" ");
    if (keys.some((k) => (k.key ?? "").startsWith(ours))) {
      report.log(`Deploy key already present on ${owner}/${repo}.\n`);
      return { keyName, publicKey };
    }
    throw new charehError(
      `The deploy key for ${owner}/${repo} is already registered on a different ` +
        `repository, so GitHub will not accept it here. Remove it from the other ` +
        `repository's deploy keys, or delete ${deployKeyFilePath(keyName)} to ` +
        `generate a new ` +
        `one — چاره registers a regenerated key with Coolify under a new name.`,
      charehErrorKind.Validation,
    );
  }
  if (res.status === 401 || res.status === 403) {
    // The guard above only proves a token exists. One that is revoked,
    // expired, or blocked by an org's SAML enforcement is the same problem
    // for the user as having none, and rules/chareh-errors.md puts both under
    // Auth — the Coolify client classifies its equivalent the same way.
    throw new charehError(
      `GitHub rejected the stored account when registering the deploy key ` +
        `for ${owner}/${repo} (${res.status}). Reconnect GitHub and try again.`,
      charehErrorKind.Auth,
    );
  }
  throw new charehError(
    `Could not add the deploy key to ${owner}/${repo} (${res.status}): ${body.slice(0, 200)}`,
    charehErrorKind.External,
  );
}

/**
 * Coolify's deployment log as something a person can read.
 *
 * The field is a JSON array of entries, so piping it straight through shows
 * the user a blob of escaped newlines and quoting rather than what the
 * builder said — and the out-of-memory match below reads the same string, so
 * it too was matching around JSON punctuation rather than log lines.
 *
 * Anything that is not that shape comes back untouched: an instance version
 * that reports plain text should not lose its log to a parse failure.
 */
function readableDeploymentLog(logs: string): string {
  try {
    const parsed: unknown = JSON.parse(logs);
    if (!Array.isArray(parsed)) return logs;
    const lines = parsed
      .map((entry) =>
        typeof entry === "string"
          ? entry
          : typeof (entry as { output?: unknown })?.output === "string"
            ? (entry as { output: string }).output
            : null,
      )
      .filter((line): line is string => line !== null);
    return lines.length > 0 ? lines.join("\n") : logs;
  } catch {
    return logs;
  }
}

/**
 * Whether the instance currently configured still knows the app's server.
 *
 * A failed lookup answers "yes": it is not evidence the app moved, and
 * treating a network blip as one would refuse a deploy that would have
 * worked.
 */
async function serverIsOnThisInstance(
  client: CoolifyClient,
  serverUuid: string,
): Promise<boolean> {
  try {
    const servers = await client.listServers();
    return servers.some((server) => server.uuid === serverUuid);
  } catch {
    return true;
  }
}

/**
 * Returns a usable application uuid, recreating one that has been deleted in
 * Coolify. Without the not-found check a stale uuid is kept forever and every
 * later request targets a missing application, so retries cannot recover.
 */
async function resolveApplication({
  client,
  savedUuid,
  privateKeyId,
  create,
  expectedServerUuid,
  onPreviousGone,
  report,
  signal,
}: {
  client: CoolifyClient;
  savedUuid: string | null;
  privateKeyId: number | null;
  create: () => Promise<string>;
  /** The server this app is pinned to, used to tell a 404 apart from a move. */
  expectedServerUuid: string;
  /** Called once the saved application is no longer the one to deploy to. */
  onPreviousGone: () => Promise<void>;
  report: DeployReporter;
  signal: AbortSignal;
}): Promise<string> {
  // Only when Coolify confirmed the removal. A request that failed or was
  // cancelled says nothing either way, and the message below is worth having
  // precisely because it is not a guess.
  let removedPrevious = false;
  // Not removedPrevious, which means "we deleted it". A 404 also shows the
  // application is gone; a failed delete shows nothing either way.
  let previousConfirmedGone = false;
  if (savedUuid) {
    try {
      const existing = await client.getApplication(savedUuid);
      // An application records the key it clones with and Coolify offers no
      // way to change it, so one created with a stale key has to be replaced.
      //
      // Coolify hides private_key_id from tokens without read:sensitive, so an
      // absent value means "cannot tell", not "different". Treating it as a
      // mismatch would delete and recreate the application on every deploy.
      if (
        privateKeyId !== null &&
        existing.private_key_id != null &&
        existing.private_key_id !== privateKeyId
      ) {
        report.log(
          "The application clones with an outdated key; recreating it.\n",
        );
        // Recreating regardless, since the old application cannot clone. But
        // say so when it survives: it keeps running, keeps the domain, and
        // the log would otherwise describe a replacement rather than a second
        // application the user has to remove in Coolify themselves.
        try {
          await client.deleteApplication(savedUuid);
          removedPrevious = true;
          previousConfirmedGone = true;
        } catch {
          // A cancelled request is not a request that did not happen. The
          // client cancels through the deploy's own signal, so a disconnect
          // lands here having quite possibly already been processed, and the
          // old wording told the user it had survived either way.
          report.log(
            signal.aborted
              ? "The request to remove the old application was cancelled, so " +
                  "it may or may not still be on your server. Check in " +
                  "Coolify before deploying again.\n"
              : "Could not remove the old application; it is still on your " +
                  "server and may still hold the domain. Delete it in " +
                  "Coolify.\n",
          );
        }
      } else {
        return savedUuid;
      }
    } catch (error) {
      if (!isCoolifyStatus(error, 404)) throw error;
      // A 404 says the application is not on *this* instance, which is not
      // the same as saying it was deleted. If the server it was pinned to is
      // not here either, the token now points somewhere else and the
      // application is still running where it always was — recreating would
      // build a second one, and recording it as gone would throw away the one
      // id that cannot be re-entered.
      if (!(await serverIsOnThisInstance(client, expectedServerUuid))) {
        throw new charehError(
          "This app deploys to a server that is not on the Coolify instance " +
            "you are connected to now. Its application is still running where " +
            "it was — connect back to that instance, or edit the connection " +
            "to move this app here.",
          charehErrorKind.Precondition,
        );
      }
      report.log(
        "The application no longer exists in Coolify; recreating it.\n",
      );
      previousConfirmedGone = true;
    }
    // Coolify calls above can park for a long time, so re-check before going
    // on to create an application: one abandoned meanwhile must not leave a
    // new application behind on the user's server for nobody.
    throwIfAborted(signal);
    // Reported now rather than only on success: if creating the replacement
    // fails, the panel would otherwise keep offering the address of an
    // application Coolify has already confirmed is gone. Handed back rather
    // than written here, so this stays free of the database.
    //
    // Guarded: a failed delete leaves the application running and holding the
    // domain, and forgetting its id would leave nothing able to name it again.
    if (previousConfirmedGone) await onPreviousGone();
  }
  if (!removedPrevious) return create();
  try {
    // Awaited inside the try on purpose: returning the promise would settle
    // it outside, where the catch below cannot see it fail.
    return await create();
  } catch (error) {
    // Logged, never wrapped. The error keeps its own kind and message, so a
    // cancellation is still UserCancelled and telemetry filters it exactly as
    // it did before. All this adds is the fact the user cannot see from the
    // failure alone: the application that was serving this app is gone, and
    // the deploy log is where they are looking when it happens.
    report.log(
      "The previous application was removed before this failed, so the app " +
        "is not running until a deploy succeeds.\n",
    );
    throw error;
  }
}

/**
 * Warns when the deploy would not build the code the user is looking at.
 *
 * Coolify clones from GitHub, so anything committed locally but not pushed is
 * invisible to it — the build succeeds against older code and the failure that
 * follows looks unrelated to the commits sitting unpushed.
 */
async function warnIfBranchNotPushed({
  appPath,
  branch,
  report,
}: {
  appPath: string;
  branch: string;
  report: DeployReporter;
}): Promise<void> {
  // Two questions, asked separately. Reading the remote ref throws when the
  // branch has never been pushed, and sharing one try with the working-tree
  // check meant that throw silently skipped it — in the one case where
  // nothing at all is on GitHub and the warning matters most.
  try {
    const [local, remote] = await Promise.all([
      getCurrentCommitHash({ path: appPath, ref: "HEAD" }),
      getCurrentCommitHash({
        path: appPath,
        ref: `refs/remotes/origin/${branch}`,
      }),
    ]);
    if (local !== remote) {
      report.log(
        `Warning: this app has commits that are not on origin/${branch}. ` +
          `Coolify builds from GitHub, so those changes will not be deployed ` +
          `until they are pushed.\n`,
      );
    }
  } catch {
    // Most often there is no origin/<branch> yet. Coolify clones by branch
    // name, so the build is going to fail looking for it, and saying so here
    // beats the same failure arriving from inside a container minutes later.
    report.log(
      `Warning: could not find origin/${branch} locally. If that branch has ` +
        `never been pushed, Coolify has nothing to clone and this deployment ` +
        `will fail.\n`,
    );
  }

  // Uncommitted work does not move HEAD, so the comparison above says nothing
  // about it. Deploying what is on GitHub is the intent, but a user looking
  // at edits چاره has just made has no way to tell they are not in this
  // build.
  try {
    const uncommitted = await getGitUncommittedFiles({ path: appPath });
    if (uncommitted.length > 0) {
      report.log(
        `Warning: this app has ${uncommitted.length} uncommitted ` +
          `${uncommitted.length === 1 ? "file" : "files"}. Coolify builds ` +
          `from GitHub, so those edits are not in this deployment.\n`,
      );
    }
  } catch {
    // git is unhappy — not worth failing a deploy over.
  }
}

export async function runDeployPipeline({
  appId,
  signal,
  report,
  resumeDeploymentUuid = null,
  clock = systemClock,
}: {
  appId: number;
  signal: AbortSignal;
  report: DeployReporter;
  /** A previous attempt's deployment, which may still be building. */
  resumeDeploymentUuid?: string | null;
  clock?: Clock;
}): Promise<DeployResult> {
  report.stage("preparing");

  const app = await db.query.apps.findFirst({ where: eq(apps.id, appId) });
  if (!app) {
    throw new charehError(`App ${appId} not found`, charehErrorKind.NotFound);
  }
  const settings = readSettings();
  const { state: connection, id: connectionId } = await readConnection(appId);
  if (
    !settings.coolify?.instanceUrl ||
    connection.kind === "none" ||
    connectionId === null
  ) {
    throw new charehError(
      "Connect a Coolify server for this app first.",
      charehErrorKind.Validation,
    );
  }
  if (!app.githubOrg || !app.githubRepo) {
    throw new charehError(
      "Coolify deploys from a git repository. Connect this app to GitHub first.",
      charehErrorKind.Validation,
    );
  }

  await warnIfBranchNotPushed({
    appPath: getcharehAppPath(app.path),
    branch: app.githubBranch ?? "main",
    report,
  });

  const client = getClient(signal);
  const resolvedAppPath = getcharehAppPath(app.path);
  const build: CoolifyBuildConfig = buildConfigForFramework(
    detectFrameworkType(resolvedAppPath),
    { declaresStart: declaresStart(resolvedAppPath) },
  );
  report.log(`Building as ${build.buildPack} on port ${build.portsExposes}.\n`);

  const { keyName, publicKey } = await ensureGithubDeployKey({
    owner: app.githubOrg,
    repo: app.githubRepo,
    report,
    signal,
  });
  throwIfAborted(signal);

  const key = await client.registerPrivateKey({
    // Named after the key material, so regenerating the local pair registers a
    // new entry instead of reusing one Coolify can never update.
    // The half already in hand, rather than a second read off disk with a
    // fallback that would fingerprint an empty string.
    name: coolifyKeyName(keyName, publicKey),
    description: "Key چاره uses to let Coolify clone this repository",
    privateKey: readPrivateKey(keyName),
  });
  throwIfAborted(signal);

  const gitRepository = `git@github.com:${app.githubOrg}/${app.githubRepo}.git`;
  const gitBranch = app.githubBranch ?? "main";
  const serverUuid = connection.serverUuid;

  report.stage("configuring");
  // Absent until Coolify has one; the guard above already ruled out "none".
  const savedApplicationUuid =
    connection.kind === "configured" ? null : connection.applicationUuid;
  const applicationUuid = await resolveApplication({
    client,
    signal,
    savedUuid: savedApplicationUuid,
    expectedServerUuid: serverUuid,
    onPreviousGone: () =>
      recordConnectionChange(appId, connectionId, { type: "APPLICATION_GONE" }),
    privateKeyId: key.id,
    report,
    create: async () => {
      const created = await client.createApplicationFromPrivateRepo({
        serverUuid: connection.serverUuid,
        projectUuid: connection.projectUuid,
        environmentName: connection.environmentName,
        privateKeyUuid: key.uuid,
        gitRepository,
        gitBranch,
        name: `chareh-${app.name}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
        build,
        domains: connection.domain,
      });
      report.log(`Application created (${created.uuid}).\n`);
      return created.uuid;
    },
  });
  const recreated = applicationUuid !== savedApplicationUuid;
  if (recreated) {
    // Recorded before the abort check, not after. Coolify has already created
    // this application; an abort landing between the two would throw away the
    // only record of something that exists, and the next deploy would build a
    // second one beside it. The write is still fenced, so a connection that
    // was cleared meanwhile matches no row rather than being resurrected.
    await recordConnectionChange(appId, connectionId, {
      type: "APPLICATION_RESOLVED",
      applicationUuid,
    });
    throwIfAborted(signal);
  } else {
    // Framework or domain may have changed since the application was created.
    // Only send a domain we actually have: passing null would clear the
    // address Coolify generated at creation and it cannot generate another.
    await client.updateApplication(applicationUuid, {
      ...(connection.domain ? { domains: connection.domain } : {}),
      build,
      source: { gitRepository, gitBranch },
    });
  }
  throwIfAborted(signal);

  // A deploy that silently lacks its database reports success and then fails
  // on the first query, so a failure here fails the whole deployment.
  const database = await deploymentDatabaseEnv(app.id, "coolify").catch(
    (error) => {
      if (ischarehError(error)) throw error;
      throw new charehError(
        `Could not resolve this app's database connection details: ${
          error instanceof Error ? error.message : String(error)
        }`,
        charehErrorKind.External,
      );
    },
  );
  if (
    database.some(
      (entry) =>
        entry.key === "DATABASE_URL" && entry.value.startsWith("/data/"),
    )
  ) {
    const storages = await client.listApplicationStorages(applicationUuid);
    if (
      !storages.persistent_storages?.some(
        (storage) => storage.mount_path === "/data",
      )
    ) {
      throw new charehError(
        "SQLite deployment requires a persistent volume mounted at /data. Configure it in Coolify and retry.",
        charehErrorKind.Precondition,
      );
    }
  }
  for (const { key: envKey, value } of database) {
    await client.setEnv(applicationUuid, envKey, value);
  }
  if (database.length > 0) {
    report.log(
      `Wired to the app's existing database: ${database
        .map((v) => v.key)
        .join(", ")}.\n`,
    );
  }
  throwIfAborted(signal);

  report.stage("building");

  // A previous attempt can fail while its build is still running — the poll
  // timeout does not stop it. Adopt that one rather than queueing a second
  // build on a server already busy with the first.
  // A deployment belongs to the application that ran it, so one from before a
  // recreate would report on an application that no longer exists.
  let deploymentUuid = (recreated ? null : resumeDeploymentUuid) ?? undefined;
  if (deploymentUuid) {
    // Tell the machine before probing. Everything below can throw, and the id
    // only survives a failure if the running state is already holding it —
    // otherwise the retry that was meant to adopt this build forgets it and
    // every later attempt is refused for a build that is still going.
    report.deploymentStarted(deploymentUuid);
    // Only a 404 means the deployment is genuinely gone. Reading any other
    // failure as "not running" would start a second build alongside the one
    // this retry exists to adopt, on a server already busy with it.
    const prior = await client.getDeployment(deploymentUuid).catch((error) => {
      if (isCoolifyStatus(error, 404)) return null;
      throw error;
    });
    if (prior && !TERMINAL_STATUSES.includes(prior.status ?? "")) {
      report.log("A previous deployment is still running; following it.\n");
    } else {
      deploymentUuid = undefined;
    }
  }
  if (!deploymentUuid) {
    const deployment = await client.startApplication(applicationUuid);
    deploymentUuid = deployment?.deployment_uuid;
    if (!deploymentUuid) {
      // Coolify answers 2xx with only a message when it declines to queue the
      // build, typically because one is already running for this application.
      // There is nothing to poll, and falling through would report "last
      // status: unknown" — a status never actually asked for — for a build
      // that is in fact running.
      throw new charehError(
        "Coolify accepted the deploy but returned no deployment to follow, " +
          "which usually means one is already running for this application. " +
          "Wait for it to finish, then deploy again.",
        charehErrorKind.External,
      );
    }
  }
  report.deploymentStarted(deploymentUuid);

  let status = "unknown";
  const pollStart = clock.now();
  // A blip mid-build should not fail the deploy, but an instance that stays
  // unreachable should say so rather than look like a build that never ends.
  let consecutiveFailures = 0;
  let lastPollError: unknown = null;
  let reportedStatus: string | null = null;
  let lastHeartbeat = pollStart;
  while (clock.now() - pollStart < POLL_TIMEOUT_MS) {
    await sleep(clock, POLL_INTERVAL_MS);
    throwIfAborted(signal);
    const entry = await client.getDeployment(deploymentUuid).catch((error) => {
      lastPollError = error;
      return null;
    });
    if (!entry) {
      if (++consecutiveFailures >= MAX_POLL_FAILURES) {
        throw new charehError(
          `Lost contact with Coolify while the build was running: ${
            lastPollError instanceof Error
              ? lastPollError.message
              : String(lastPollError)
          }`,
          charehErrorKind.External,
        );
      }
      continue;
    }
    consecutiveFailures = 0;
    status = entry.status ?? "unknown";
    // Say so when it changes, and otherwise that it is still going every so
    // often, rather than a line every five seconds for the whole build.
    if (status !== reportedStatus) {
      report.log(`  status: ${status}\n`);
      reportedStatus = status;
      lastHeartbeat = clock.now();
    } else if (clock.now() - lastHeartbeat >= HEARTBEAT_MS) {
      report.log(
        `  still ${status} (${elapsedLabel(clock.now() - pollStart)})\n`,
      );
      lastHeartbeat = clock.now();
    }
    if (TERMINAL_STATUSES.includes(status)) break;
  }

  if (status !== "finished") {
    let detail = "";
    {
      const entry = await client
        .getDeployment(deploymentUuid)
        .catch(() => null);
      const logs = entry?.logs;
      if (logs) {
        // Truncated after joining, so the cut lands on a line rather than in
        // the middle of a JSON structure.
        const readable = readableDeploymentLog(logs);
        report.log(`\n--- deployment log ---\n${readable.slice(-4000)}\n`);
        detail = " Check the deployment log above.";
        // A build killed rather than failed is nearly always the server
        // running out of memory or disk, which the log reports only as a
        // negative exit status.
        if (
          /exit status -1|signal: killed|\bKilled\b|cannot allocate memory|no space left on device/i.test(
            readable,
          )
        ) {
          detail +=
            " The build was killed rather than failing, which usually means" +
            " the server ran out of memory or disk. Building needs more" +
            " headroom than running the app does, so a server that hosts it" +
            " fine can still fail to build it.";
        }
      }
    }
    throw new charehError(
      `Deployment did not finish (last status: ${status}).${detail}`,
      charehErrorKind.External,
    );
  }

  const application = await client.getApplication(applicationUuid);
  const url = (application.fqdn ?? "").split(",")[0] || null;

  throwIfAborted(signal);
  await recordConnectionChange(appId, connectionId, {
    type: "DEPLOY_SUCCEEDED",
    appUrl: url,
    at: new Date(clock.now()),
  });
  logger.info(`Coolify deploy succeeded for app ${appId}`);
  return { url };
}
