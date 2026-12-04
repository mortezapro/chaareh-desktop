import type { DragEvent } from "react";
import type { ChatSummary } from "@/lib/schemas";
import type { ChatTabTransferContext } from "./transferTypes";
import { ipc } from "@/ipc/types";
import { showError } from "@/lib/toast";
import { attachmentsAtom } from "@/atoms/chatAtoms";
import {
  getActiveStoredChatTabs,
  getActiveWindowSessionId,
} from "@/window_infrastructure/chat_tab_session_storage";
import { CHAT_TAB_TRANSFER_MIME } from "./constants";
import { shouldPrepareCrossWindowTransfer } from "./helpers";

export function beginChatTabDrag(
  event: DragEvent<HTMLDivElement>,
  chat: ChatSummary,
  isActive: boolean,
  {
    enableMultiWindow,
    store,
    setDraggingChatId,
    capturePresentation,
    presentationByChatIdRef,
    neutralPresentation,
    reportAttachmentsBlocked,
  }: Pick<
    ChatTabTransferContext,
    | "store"
    | "capturePresentation"
    | "presentationByChatIdRef"
    | "neutralPresentation"
  > & {
    enableMultiWindow: boolean;
    setDraggingChatId: (chatId: number | null) => void;
    reportAttachmentsBlocked: () => void;
  },
): void {
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", String(chat.id));
  setDraggingChatId(chat.id);
  const hasAttachments = isActive && store.get(attachmentsAtom).length > 0;
  if (hasAttachments) {
    reportAttachmentsBlocked();
  }
  if (!shouldPrepareCrossWindowTransfer(enableMultiWindow, hasAttachments)) {
    return;
  }
  let storedTabs;
  let storedTab;
  try {
    storedTabs = getActiveStoredChatTabs();
    storedTab = storedTabs.find((tab) => tab.chatId === chat.id);
  } catch (error) {
    event.preventDefault();
    setDraggingChatId(null);
    showError(error);
    return;
  }
  if (!storedTab) {
    event.preventDefault();
    setDraggingChatId(null);
    return;
  }
  const transferId = crypto.randomUUID();
  const presentation = isActive
    ? capturePresentation(chat.id, chat.appId)
    : (presentationByChatIdRef.current.get(chat.id) ??
      neutralPresentation(chat.id));
  presentationByChatIdRef.current.set(chat.id, presentation);
  event.dataTransfer.setData(
    CHAT_TAB_TRANSFER_MIME,
    JSON.stringify({
      transferId,
      sourceWindowSessionId: getActiveWindowSessionId(),
    }),
  );
  void ipc.windowInfrastructure
    .beginChatTabTransfer({
      transferId,
      tabs: storedTabs,
      payload: {
        tabInstanceId: storedTab.tabInstanceId,
        chatId: chat.id,
        appId: chat.appId,
        presentation,
      },
    })
    .catch(showError);
}
