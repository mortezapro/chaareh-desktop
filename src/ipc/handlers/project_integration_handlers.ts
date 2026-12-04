import { deploymentDatabaseEnv } from "@/project_database/deployment";
import {
  ProjectIntegrationSchema,
  ProjectIntegrationStatusSchema,
  ProjectDeploymentSchema,
  projectIntegrationContracts,
} from "../types/project_integration";
import {
  projectDeploymentRequest,
  projectIntegrationRequest,
} from "../shared/backend_plugin_client";
import { createTypedHandler } from "./base";
import { z } from "zod";
import { db } from "../../db";
import { apps } from "../../db/schema";
import { eq } from "drizzle-orm";
import { getcharehAppPath } from "../../paths/paths";
import { access } from "node:fs/promises";
import path from "node:path";
import { runBufferedProcess } from "../utils/buffered_process";
import {
  appOperationCoordinator,
  readAppResource,
} from "../services/app_operation_coordinator";

async function buildAndPushProject(
  appId: number,
  input: Record<string, unknown>,
) {
  if (input.buildFromSource !== true) return;
  const image =
    typeof input.containerImage === "string" ? input.containerImage.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,511}$/.test(image)) {
    throw new Error("برای Build محلی، آدرس معتبر Docker image لازم است.");
  }
  const app = await db.query.apps.findFirst({ where: eq(apps.id, appId) });
  if (!app) throw new Error("پروژه پیدا نشد.");
  const appPath = getcharehAppPath(app.path);
  const dockerfile =
    typeof input.dockerfile === "string" && input.dockerfile.trim()
      ? input.dockerfile.trim()
      : "Dockerfile";
  if (path.isAbsolute(dockerfile) || dockerfile.includes("..")) {
    throw new Error("مسیر Dockerfile معتبر نیست.");
  }
  await access(path.join(appPath, dockerfile));
  await appOperationCoordinator.run(
    {
      appId,
      operation: "build-and-push-deployment",
      resources: [readAppResource("app-path"), readAppResource("repository")],
      refuseWhenRecording: "publish this app",
    },
    async () => {
      for (const args of [
        ["build", "--file", dockerfile, "--tag", image, "."],
        ["push", image],
      ]) {
        const result = await runBufferedProcess({
          command: "docker",
          args,
          cwd: appPath,
          timeoutMs: 30 * 60 * 1000,
          maxOutputBytes: 2 * 1024 * 1024,
        });
        if (result.code !== 0) {
          throw new Error(
            result.stderr.trim() || "Docker build/push ناموفق بود.",
          );
        }
      }
    },
  );
}

export function registerProjectIntegrationHandlers() {
  createTypedHandler(
    projectIntegrationContracts.list,
    async (_event, { appId }) =>
      z
        .object({ integrations: z.array(ProjectIntegrationSchema) })
        .parse(await projectIntegrationRequest(appId)),
  );
  createTypedHandler(
    projectIntegrationContracts.get,
    async (_event, { appId, provider }) =>
      ProjectIntegrationSchema.parse(
        await projectIntegrationRequest(appId, provider),
      ),
  );
  createTypedHandler(
    projectIntegrationContracts.save,
    async (_event, { appId, provider, input }) =>
      ProjectIntegrationSchema.parse(
        await projectIntegrationRequest(appId, provider, "save", input),
      ),
  );
  createTypedHandler(
    projectIntegrationContracts.test,
    async (_event, { appId, provider }) =>
      z
        .object({ ok: z.boolean(), status: ProjectIntegrationStatusSchema })
        .parse(await projectIntegrationRequest(appId, provider, "test")),
  );
  createTypedHandler(
    projectIntegrationContracts.remove,
    async (_event, { appId, provider }) => {
      await projectIntegrationRequest(appId, provider, "remove");
    },
  );
  createTypedHandler(
    projectIntegrationContracts.listDeployments,
    async (_event, { appId }) =>
      z
        .object({ deployments: z.array(ProjectDeploymentSchema) })
        .parse(await projectDeploymentRequest(appId)),
  );
  createTypedHandler(
    projectIntegrationContracts.createDeployment,
    async (_event, { appId, input }) => {
      await deploymentDatabaseEnv(appId, "other");
      await buildAndPushProject(appId, input);
      const {
        buildFromSource: _buildFromSource,
        dockerfile: _dockerfile,
        ...backendInput
      } = input;
      return ProjectDeploymentSchema.parse(
        await projectDeploymentRequest(appId, backendInput),
      );
    },
  );
  for (const [contract, action] of [
    [projectIntegrationContracts.refreshDeployment, "refresh"],
    [projectIntegrationContracts.retryDeployment, "retry"],
    [projectIntegrationContracts.cancelDeployment, "cancel"],
    [projectIntegrationContracts.rollbackDeployment, "rollback"],
  ] as const) {
    createTypedHandler(contract, async (_event, { appId, deploymentId }) =>
      ProjectDeploymentSchema.parse(
        await projectDeploymentRequest(appId, undefined, deploymentId, action),
      ),
    );
  }
  createTypedHandler(
    projectIntegrationContracts.deploymentLogs,
    async (_event, { appId, deploymentId }) =>
      z
        .object({
          deploymentId: z.string(),
          provider: z.enum(["liara", "arvancloud"]),
          logs: z.unknown(),
        })
        .parse(
          await projectDeploymentRequest(
            appId,
            undefined,
            deploymentId,
            "logs",
          ),
        ),
  );
}
