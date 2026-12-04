import { ProjectDatabaseSettings } from "./ProjectDatabaseSettings";
export function DatabaseSection({ appId }: { appId: number }) {
  return <ProjectDatabaseSettings key={appId} appId={appId} />;
}
