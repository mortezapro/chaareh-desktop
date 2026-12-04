import { useState, useCallback } from "react";
import { useSettings } from "@/hooks/useSettings";
import { detectIsMac } from "@/hooks/useChatModeToggle";
import { useTranslation } from "react-i18next";

function sendTestNotification(body: string) {
  if (
    typeof window.Notification !== "undefined" &&
    window.Notification.permission === "granted"
  ) {
    new window.Notification("چاره", {
      body,
    });
  }
}

export function useEnableNotifications() {
  const { t } = useTranslation("settings");
  const { settings, updateSettings } = useSettings();
  const [showMacGuide, setShowMacGuide] = useState(false);
  const isEnabled = settings?.enableChatEventNotifications === true;
  const isMac = detectIsMac();
  const openMacGuide = useCallback(() => {
    if (isMac) {
      setShowMacGuide(true);
    }
  }, [isMac]);

  const enable = useCallback(async () => {
    if (typeof window.Notification === "undefined") return;
    if (window.Notification.permission === "denied") {
      openMacGuide();
      return;
    }
    if (window.Notification.permission === "default") {
      const permission = await window.Notification.requestPermission();
      if (permission !== "granted") {
        openMacGuide();
        return;
      }
    }
    await updateSettings({ enableChatEventNotifications: true });
    sendTestNotification(t("notifications.testBody"));
    openMacGuide();
  }, [updateSettings, openMacGuide, t]);

  const disable = useCallback(async () => {
    await updateSettings({ enableChatEventNotifications: false });
  }, [updateSettings]);

  return { isEnabled, enable, disable, showMacGuide, setShowMacGuide };
}
