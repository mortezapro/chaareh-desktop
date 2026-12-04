import { useQuery } from "@tanstack/react-query";
import { ipc } from "@/ipc/types";
import { queryKeys } from "@/lib/queryKeys";

export function useAppDesignProfile(appId: number | undefined) {
  return useQuery({
    queryKey: [...queryKeys.appTheme.byApp({ appId }), "design-profile"],
    queryFn: () => ipc.template.getAppDesignProfile({ appId: appId! }),
    enabled: !!appId,
  });
}
