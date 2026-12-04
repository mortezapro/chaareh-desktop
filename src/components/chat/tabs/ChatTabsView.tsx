import type { DragEvent, RefObject } from "react";
import { Loader2, MoreHorizontal, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ChatSummary } from "@/lib/schemas";
import type { ClosedTabRecord } from "@/atoms/chatAtoms";
import { getActiveWindowSessionId } from "@/window_infrastructure/chat_tab_session_storage";
import { cn } from "@/lib/utils";
import { AppAvatar } from "@/components/AppAvatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useChatStreamState } from "@/hooks/useChatStream";
import { isStreamActive } from "@/chat_stream/transition";
import { CHAT_TAB_TRANSFER_MIME } from "./constants";
import {
  getChatTitleExcerpt,
  reorderVisibleChatIds,
  isSameIdOrder,
} from "./helpers";

interface ChatTabsViewProps {
  containerRef: RefObject<HTMLDivElement | null>;
  enableMultiWindow: boolean;
  hasHydratedTabSession: boolean;
  adoptCrossWindowTab: (transferId: string) => Promise<void>;
  visibleTabs: ChatSummary[];
  selectedChatId: number | null;
  appById: Map<number, { name: string }>;
  draggingChatId: number | null;
  orderedChatIds: number[];
  handleCloseTab: (chatId: number) => void;
  handleTabDragStart: (
    event: DragEvent<HTMLDivElement>,
    chat: ChatSummary,
    isActive: boolean,
  ) => void;
  setDraggingChatId: (chatId: number | null) => void;
  setRecentViewedChatIds: (ids: number[]) => void;
  setGroupTabsByApp: (enabled: boolean) => void;
  notifiedChatIds: Set<number>;
  handleTabClick: (chat: ChatSummary, fromOverflow?: boolean) => void;
  openChatInNewWindow: (chatId: number) => void;
  handleCloseOtherTabs: (chatId: number) => void;
  handleCloseTabsToRight: (chatId: number) => void;
  groupTabsByApp: boolean;
  handleToggleGroupByApp: () => void;
  hasMultipleApps: boolean;
  reopenClosedTab: () => void;
  hasClosedTabs: boolean;
  lastClosedTab: ClosedTabRecord | null;
  isMac: boolean;
  overflowTabs: ChatSummary[];
  overflowTabsForMenu: ChatSummary[];
}
function ChatTabActivity({
  chatId,
  notified,
}: {
  chatId: number;
  notified: boolean;
}) {
  const { t } = useTranslation("chat");
  const streamState = useChatStreamState(chatId) ?? { type: "idle" };
  if (isStreamActive(streamState)) {
    return (
      <span
        className="flex items-center text-purple-600"
        aria-label={t("chatInProgress")}
        title={t("chatInProgress")}
      >
        <Loader2 size={12} className="animate-spin" />
      </span>
    );
  }
  if (!notified) return null;
  return (
    <span
      className="flex items-center"
      aria-label={t("newActivity")}
      title={t("newActivity")}
    >
      <span className="h-2 w-2 rounded-full bg-blue-500" />
    </span>
  );
}

export function ChatTabsView({
  containerRef,
  enableMultiWindow,
  hasHydratedTabSession,
  adoptCrossWindowTab,
  visibleTabs,
  selectedChatId,
  appById,
  draggingChatId,
  orderedChatIds,
  handleCloseTab,
  handleTabDragStart,
  setDraggingChatId,
  setRecentViewedChatIds,
  setGroupTabsByApp,
  notifiedChatIds,
  handleTabClick,
  openChatInNewWindow,
  handleCloseOtherTabs,
  handleCloseTabsToRight,
  groupTabsByApp,
  handleToggleGroupByApp,
  hasMultipleApps,
  reopenClosedTab,
  hasClosedTabs,
  lastClosedTab,
  isMac,
  overflowTabs,
  overflowTabsForMenu,
}: ChatTabsViewProps) {
  const { t } = useTranslation("chat");
  return (
    <TooltipProvider delay={500}>
      <div
        ref={containerRef}
        data-testid="chat-tab-drop-zone"
        className="flex min-h-8 min-w-0 items-end gap-1 px-2"
        onDragOver={(event) => {
          if (
            enableMultiWindow &&
            hasHydratedTabSession &&
            event.dataTransfer.types.includes(CHAT_TAB_TRANSFER_MIME)
          ) {
            event.preventDefault();
          }
        }}
        onDrop={(event) => {
          const raw = event.dataTransfer.getData(CHAT_TAB_TRANSFER_MIME);
          if (!enableMultiWindow || !hasHydratedTabSession || !raw) return;
          event.preventDefault();
          try {
            const transfer = JSON.parse(raw) as {
              transferId: string;
              sourceWindowSessionId: string;
            };
            if (transfer.sourceWindowSessionId !== getActiveWindowSessionId()) {
              void adoptCrossWindowTab(transfer.transferId);
            }
          } catch {
            // Ignore foreign or malformed drag payloads.
          }
        }}
      >
        <div className="flex min-w-0 flex-1 items-center overflow-hidden">
          {visibleTabs.map((chat) => {
            const isActive = selectedChatId === chat.id;
            const title = chat.title?.trim() || t("newChat");
            const app = appById.get(chat.appId);
            const appName = app?.name ?? `App ${chat.appId}`;
            const titleExcerpt = getChatTitleExcerpt(title);
            const isDragging = draggingChatId === chat.id;

            const tabIndex = orderedChatIds.indexOf(chat.id);
            const hasTabsToRight =
              tabIndex !== -1 && tabIndex < orderedChatIds.length - 1;
            const hasOtherTabs = orderedChatIds.length > 1;

            return (
              <ContextMenu key={chat.id}>
                <ContextMenuTrigger>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <div
                          draggable
                          data-testid={`chat-tab-${chat.id}`}
                          onAuxClick={(event) => {
                            // Middle-click (button 1) to close tab
                            if (event.button === 1) {
                              event.preventDefault();
                              handleCloseTab(chat.id);
                            }
                          }}
                          onDragStart={(event) =>
                            handleTabDragStart(event, chat, isActive)
                          }
                          onDragEnd={() => setDraggingChatId(null)}
                          onDragOver={(event) => {
                            if (
                              draggingChatId === null ||
                              draggingChatId === chat.id
                            ) {
                              return;
                            }
                            event.preventDefault();
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            if (
                              draggingChatId === null ||
                              draggingChatId === chat.id
                            ) {
                              return;
                            }

                            const nextIds = reorderVisibleChatIds(
                              orderedChatIds,
                              visibleTabs.length,
                              draggingChatId,
                              chat.id,
                            );
                            if (!isSameIdOrder(orderedChatIds, nextIds)) {
                              // Persist the manual order and drop out of grouped
                              // mode — a hand-arranged order wins over auto-grouping.
                              setRecentViewedChatIds(nextIds);
                              setGroupTabsByApp(false);
                            }
                            setDraggingChatId(null);
                          }}
                          className={cn(
                            "no-app-region-drag group relative flex h-8 min-w-[160px] max-w-52 items-center gap-1 px-2 py-0.5",
                            isActive
                              ? "z-10 rounded-t-md rounded-b-none border border-b-0 border-border bg-background text-foreground"
                              : "rounded-md bg-transparent text-muted-foreground hover:bg-muted/70",
                            isDragging && "opacity-60",
                          )}
                        />
                      }
                    >
                      <AppAvatar
                        appId={chat.appId}
                        name={appName}
                        className="h-4 w-4 rounded-sm text-[8px]"
                      />
                      <ChatTabActivity
                        chatId={chat.id}
                        notified={notifiedChatIds.has(chat.id)}
                      />
                      <button
                        type="button"
                        onPointerDown={(event) => {
                          if (event.button !== 0) return;
                          handleTabClick(chat);
                        }}
                        onClick={(event) => {
                          if (event.detail !== 0) return;
                          handleTabClick(chat);
                        }}
                        className="min-w-0 flex-1 text-left rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        aria-current={isActive ? "page" : undefined}
                      >
                        <div className="flex min-w-0 flex-col justify-center text-xs">
                          <span
                            className={cn(
                              "truncate leading-3",
                              isActive
                                ? "font-semibold text-foreground"
                                : "font-medium text-foreground/60",
                            )}
                          >
                            {appName}
                          </span>
                          <span
                            className={cn(
                              "truncate text-[11px] leading-3.5",
                              isActive
                                ? "text-muted-foreground"
                                : "text-muted-foreground/70",
                            )}
                          >
                            {title}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleCloseTab(chat.id);
                        }}
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                          isActive
                            ? "text-muted-foreground hover:bg-muted hover:text-foreground"
                            : "opacity-0 group-hover:opacity-100 hover:bg-background/60 focus-visible:opacity-100",
                        )}
                        aria-label={t("closeChatTab", { title })}
                      >
                        <X size={12} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent
                      side="bottom"
                      align="start"
                      sideOffset={6}
                      className="max-w-80 !rounded-lg !border !border-border !bg-popover !px-3.5 !py-2.5 !text-popover-foreground !shadow-lg [&>:last-child]:!hidden"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] leading-4 font-semibold">
                          {appName}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-4 break-words opacity-70">
                          {titleExcerpt}
                        </div>
                      </div>
                    </TooltipContent>
                  </Tooltip>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  {enableMultiWindow && (
                    <>
                      <ContextMenuItem
                        onClick={() => {
                          openChatInNewWindow(chat.id);
                        }}
                      >
                        {t("openChatInNewWindow")}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  )}
                  <ContextMenuItem onClick={() => handleCloseTab(chat.id)}>
                    {t("closeTab")}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    onClick={() => handleCloseOtherTabs(chat.id)}
                    disabled={!hasOtherTabs}
                  >
                    {t("closeOtherTabs")}
                  </ContextMenuItem>
                  <ContextMenuItem
                    onClick={() => handleCloseTabsToRight(chat.id)}
                    disabled={!hasTabsToRight}
                  >
                    {t("closeTabsToRight")}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuCheckboxItem
                    checked={groupTabsByApp}
                    onCheckedChange={handleToggleGroupByApp}
                    disabled={!hasMultipleApps && !groupTabsByApp}
                  >
                    {t("groupTabsByApp")}
                  </ContextMenuCheckboxItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    onClick={reopenClosedTab}
                    disabled={!hasClosedTabs}
                    title={t("reopenClosedTabTooltip")}
                  >
                    {hasClosedTabs && lastClosedTab?.title
                      ? t("reopenClosedTabWithTitle", {
                          title: lastClosedTab.title,
                        })
                      : t("reopenClosedTab")}
                    <ContextMenuShortcut title={t("reopenClosedTabTooltip")}>
                      {isMac ? "⇧⌘T" : "Ctrl+⇧+T"}
                    </ContextMenuShortcut>
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>

        {overflowTabs.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger
              className="no-app-region-drag flex h-7 w-8 items-center justify-center rounded-md border border-transparent bg-muted/50 text-muted-foreground hover:bg-muted"
              aria-label={t("openOverflowTabs", {
                count: overflowTabs.length,
              })}
            >
              <MoreHorizontal size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {overflowTabsForMenu.map((chat) => {
                const title = chat.title?.trim() || t("newChat");
                const appName =
                  appById.get(chat.appId)?.name ?? `App ${chat.appId}`;
                return (
                  <DropdownMenuItem
                    key={chat.id}
                    onClick={() => handleTabClick(chat, true)}
                    onAuxClick={(event) => {
                      if (event.button === 1) {
                        event.preventDefault();
                        handleCloseTab(chat.id);
                      }
                    }}
                    className="flex items-center gap-2"
                  >
                    <AppAvatar
                      appId={chat.appId}
                      name={appName}
                      className="h-5 w-5 rounded text-[9px]"
                    />
                    <ChatTabActivity
                      chatId={chat.id}
                      notified={notifiedChatIds.has(chat.id)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs leading-3.5 font-bold">
                        {appName}
                      </div>
                      <div className="truncate text-xs leading-4">{title}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleCloseTab(chat.id);
                      }}
                      className="flex h-6 w-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      aria-label={t("closeChatTab", { title })}
                    >
                      <X size={12} />
                    </button>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </TooltipProvider>
  );
}
