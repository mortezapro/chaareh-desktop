import type { useStore } from "jotai";
import type { useNavigate, useRouter } from "@tanstack/react-router";
import type { useSelectChat } from "@/hooks/useSelectChat";
import type { usePreviewIframeManager } from "@/preview_iframe/PreviewIframeProvider";
import type { ChatSummary } from "@/lib/schemas";
import type { ChatTabPresentation } from "./useChatTabPresentation";
import type { ipc } from "@/ipc/types";

export interface ChatTabTransferContext extends ChatTabPresentation {
  store: ReturnType<typeof useStore>;
  chatsById: Map<number, ChatSummary>;
  locationHref: string;
  pathname: string;
  router: ReturnType<typeof useRouter>;
  navigate: ReturnType<typeof useNavigate>;
  previewIframeManager: ReturnType<typeof usePreviewIframeManager>;
  selectChat: ReturnType<typeof useSelectChat>["selectChat"];
  publishChatTabOwnership: () => Promise<void>;
}
export type SourceTabRemovalContext = Pick<
  ChatTabTransferContext,
  | "store"
  | "chatsById"
  | "navigate"
  | "selectChat"
  | "capturePresentation"
  | "restorePresentation"
  | "neutralPresentation"
  | "presentationByChatIdRef"
  | "presentedChatIdRef"
  | "scrollRestoreGenerationRef"
> & { orderedChatIds: number[] };
export type SourceTabRemoval = Parameters<
  Parameters<
    typeof ipc.events.windowInfrastructure.onRemoveTransferredChatTab
  >[0]
>[0];
