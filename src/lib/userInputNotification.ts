import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import type { UserSettings } from "@/lib/schemas";
import { ipc } from "@/ipc/types";
import type { App } from "@/ipc/types";

interface ShowUserInputNotificationParams {
  appId: number | null;
  chatId: number;
  queryClient: QueryClient;
  settings: UserSettings | null | undefined;
  body: string;
  requireInteraction?: boolean;
}

/**
 * Show a desktop notification for an agent tool that's awaiting user input.
 * No-op unless: notifications are enabled in settings, permission is granted,
 * and the window is not focused.
 */
export function showUserInputNotification({
  appId,
  chatId,
  queryClient,
  settings,
  body,
  requireInteraction,
}: ShowUserInputNotificationParams): void {
  const enabled = settings?.enableChatEventNotifications === true;
  if (!enabled) return;
  if (Notification.permission !== "granted") return;
  if (document.hasFocus()) return;

  const app = appId
    ? queryClient.getQueryData<App | null>(queryKeys.apps.detail({ appId }))
    : null;

  const notification = new Notification(app?.name ?? "چاره", {
    body,
    requireInteraction,
  });
  notification.onclick = async () => {
    try {
      await ipc.windowInfrastructure.focusChat({ chatId });
    } catch (error) {
      console.error("Failed to open chat from notification:", error);
    } finally {
      notification.close();
    }
  };
}
