import { ipc } from "@/ipc/types";
import type { ProjectIntegrationProvider } from "@/ipc/types/project_integration";

export function getProjectIntegrations(appId: number) {
  return ipc.projectIntegrations.list({ appId });
}

export function getIntegration(
  appId: number,
  provider: ProjectIntegrationProvider,
) {
  return ipc.projectIntegrations.get({ appId, provider });
}

export function saveIntegration(
  appId: number,
  provider: ProjectIntegrationProvider,
  input: Record<string, unknown>,
) {
  return ipc.projectIntegrations.save({ appId, provider, input });
}

export function testIntegration(
  appId: number,
  provider: ProjectIntegrationProvider,
) {
  return ipc.projectIntegrations.test({ appId, provider });
}

export function deleteIntegration(
  appId: number,
  provider: ProjectIntegrationProvider,
) {
  return ipc.projectIntegrations.remove({ appId, provider });
}

export function getProjectDeployments(appId: number) {
  return ipc.projectIntegrations.listDeployments({ appId });
}

export function createProjectDeployment(
  appId: number,
  input: Record<string, unknown>,
) {
  return ipc.projectIntegrations.createDeployment({ appId, input });
}

export function refreshProjectDeployment(appId: number, deploymentId: string) {
  return ipc.projectIntegrations.refreshDeployment({ appId, deploymentId });
}
export function retryProjectDeployment(appId: number, deploymentId: string) {
  return ipc.projectIntegrations.retryDeployment({ appId, deploymentId });
}
export function cancelProjectDeployment(appId: number, deploymentId: string) {
  return ipc.projectIntegrations.cancelDeployment({ appId, deploymentId });
}
export function rollbackProjectDeployment(appId: number, deploymentId: string) {
  return ipc.projectIntegrations.rollbackDeployment({ appId, deploymentId });
}
export function getProjectDeploymentLogs(appId: number, deploymentId: string) {
  return ipc.projectIntegrations.deploymentLogs({ appId, deploymentId });
}
