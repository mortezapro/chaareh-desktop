import React, { useDeferredValue, useMemo, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Loader2 } from "lucide-react";
import { ANNOTATION_IGNORE_ATTRIBUTE } from "@/lib/annotationDom";

import { CharehCardPresentationContext } from "./charehCardPrimitives";
import { CharehWrite } from "./CharehWrite";
import { CharehRename } from "./CharehRename";
import { CharehCopy } from "./charehCopy";
import { CharehDelete } from "./CharehDelete";
import { CharehAddDependency } from "./CharehAddDependency";
import { CharehExecuteSql } from "./CharehExecuteSql";
import { CharehLogs } from "./CharehLogs";
import { CharehGrep } from "./CharehGrep";
import { CharehSearchChats } from "./charehSearchChats";
import { CharehReadChat } from "./CharehReadChat";
import { CharehExploreCode } from "./CharehExploreCode";
import { CharehExploreChatHistory } from "./charehExploreChatHistory";
import { CharehAddIntegration } from "./charehAddIntegration";
import { CharehEnableNitro } from "./charehEnableNitro";
import { CharehEdit } from "./CharehEdit";
import { CharehSearchReplace } from "./CharehSearchReplace";
import { CharehCodebaseContext } from "./CharehCodebaseContext";
import { CharehThink } from "./CharehThink";
import { CodeHighlight } from "./CodeHighlight";
import { useAtomValue } from "jotai";
import { selectedChatIdAtom } from "@/atoms/chatAtoms";
import {
  useChatStreamPreview,
  useChatStreamState,
} from "@/hooks/useChatStream";
import { isStreamActive } from "@/chat_stream/transition";
import { CustomTagState } from "./stateTypes";
import { CharehOutput } from "./CharehOutput";
import { CharehProblemSummary } from "./CharehProblemSummary";
import { CharehSecurityFinding } from "./CharehSecurityFinding";
import { ipc } from "@/ipc/types";
import { CharehMcpToolCall } from "./CharehMcpToolCall";
import { CharehMcpToolResult } from "./CharehMcpToolResult";
import {
  buildMcpPairing,
  EMPTY_MCP_PAIRING,
  type McpPairing,
  type CustomTagBlock,
} from "./mcpPairing";
import { CharehMcpToolSearch } from "./CharehMcpToolSearch";
import { CharehMcpToolSchema } from "./CharehMcpToolSchema";
import { CharehWebSearchResult } from "./CharehWebSearchResult";
import { CharehWebSearch } from "./CharehWebSearch";
import { CharehWebCrawl } from "./charehWebCrawl";
import { CharehWebFetch } from "./CharehWebFetch";
import { CharehImageGeneration } from "./charehImageGeneration";
import { CharehCodeSearchResult } from "./CharehCodeSearchResult";
import { CharehCodeSearch } from "./CharehCodeSearch";
import { CharehRead } from "./CharehRead";
import { CharehListFiles } from "./CharehListFiles";
import { CharehDatabaseSchema } from "./CharehDatabaseSchema";
import { CharehDbTableSchema } from "./CharehDbTableSchema";
import { CharehNeonProjectInfo } from "./CharehNeonProjectInfo";
import { CharehStatus } from "./CharehStatus";
import { CharehCompaction } from "./CharehCompaction";
import { CharehWritePlan } from "./CharehWritePlan";
import { CharehExitPlan } from "./CharehExitPlan";
import { CharehQuestionnaire } from "./CharehQuestionnaire";
import { CharehStepLimit } from "./CharehStepLimit";
import { CharehAppBlueprintCard } from "./charehAppBlueprintCard";
import { CharehTestAssertionsCard } from "./charehTestAssertionsCard";
import { CharehReadGuide } from "./CharehReadGuide";
import { CharehScript } from "./charehScript";
import { CharehGit } from "./CharehGit";
import { CharehSubagent } from "./CharehSubagent";
import { mapActionToButton } from "./composer/SuggestedActionButtons";
import { SuggestedAction } from "@/lib/schemas";
import { FixAllErrorsButton } from "./FixAllErrorsButton";
import {
  advanceParser,
  type Block,
  getOpenBlock,
  initialParserState,
  parseFullMessage,
  type ParserState,
} from "@/lib/streamingMessageParser";

const activityBlock = (block: Block) =>
  block.kind === "custom-tag" &&
  ![
    "chareh-questionnaire",
    "chareh-app-blueprint",
    "chareh-exit-plan",
    "chareh-step-limit",
    "chareh-security-finding",
    "chareh-problem-report",
  ].includes(block.tag);

function activityText(tag: string) {
  if (/write|edit|replace|copy|delete|rename/.test(tag)) return "در حال نوشتن…";
  if (/read|search|grep|explore|list|fetch/.test(tag)) return "در حال بررسی…";
  if (/command|script|test|mcp/.test(tag)) return "در حال اجرا و بررسی…";
  return "در حال فکر کردن…";
}

function LiveActivityText({ chatId, tag }: { chatId: number; tag: string }) {
  const preview = useChatStreamPreview(chatId);
  const previewTag = preview.slice(0, 256).match(/<([a-z][a-z-]*)\b/)?.[1];
  return <>{activityText(previewTag ?? tag)}</>;
}

interface charehMarkdownParserProps {
  content: string;
  messageId?: number;
  showStreamingPreview?: boolean;
  compactActivity?: boolean;
  interrupted?: boolean;
}

const customLink = ({
  node: _node,
  ...props
}: {
  node?: any;
  [key: string]: any;
}) => (
  <a
    {...props}
    onClick={(e) => {
      const url = props.href;
      if (url) {
        e.preventDefault();
        ipc.system.openExternalUrl(url);
      }
    }}
  />
);

export const VanillaMarkdownParser = ({ content }: { content: string }) => {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        code: CodeHighlight,
        a: customLink,
      }}
    >
      {content}
    </ReactMarkdown>
  );
};

/**
 * Custom component to parse markdown content with chareh-specific tags.
 *
 * The block list is sourced from a component-local incremental parser. Completed
 * blocks keep referential identity across streaming chunks, so React.memo can
 * skip prior blocks and leave only the open trailing block to re-render.
 */
export const CharehMarkdownParser: React.FC<charehMarkdownParserProps> = ({
  content,
  messageId,
  showStreamingPreview = false,
  compactActivity = false,
  interrupted = false,
}) => {
  const chatId = useAtomValue(selectedChatIdAtom);
  const streamState = useChatStreamState(chatId ?? undefined) ?? {
    type: "idle",
  };
  const isStreaming = isStreamActive(streamState);
  const deferredContent = useDeferredValue(content);
  const contentToParse = isStreaming ? deferredContent : content;

  // Component-local parser cache. Closed-block refs stay stable across chunks
  // so MemoClosedBlocks can skip its subtree; only the open trailing block
  // changes shape per chunk. On prefix-mismatch (full-message replace, etc.)
  // we restart from initialParserState — same correctness as a one-shot parse.
  //
  // Note: we write to parserCacheRef inside useMemo. React docs flag this as
  // a side effect during render; in practice the cache is purely advisory and
  // advanceParser is deterministic on (state, content), so the worst case
  // (StrictMode dev double-render, discarded concurrent render) is a wasted
  // re-parse, not a correctness issue.
  const parserCacheRef = useRef<{
    messageId?: number;
    content: string;
    state: ParserState;
  } | null>(null);

  const parserState = useMemo(() => {
    const cached = parserCacheRef.current;
    if (
      cached &&
      cached.messageId === messageId &&
      contentToParse.startsWith(cached.content)
    ) {
      const state = advanceParser(cached.state, contentToParse);
      parserCacheRef.current = { messageId, content: contentToParse, state };
      return state;
    }
    const state = advanceParser(initialParserState(), contentToParse);
    parserCacheRef.current = { messageId, content: contentToParse, state };
    return state;
  }, [messageId, contentToParse]);

  const closedBlocks = parserState.blocks;
  const openBlock = getOpenBlock(parserState);

  // Pair MCP tool-call blocks with their tool-result blocks by call-id so the
  // renderer can collapse the two into one card. Keyed on `closedBlocks`, which
  // only changes when a block closes (not per streamed token), so the scan
  // stays off the streaming hot path.
  const mcpPairing = useMemo(
    () => buildMcpPairing(closedBlocks),
    [closedBlocks],
  );

  // The button is hidden while streaming, so avoid scanning the block list on
  // every chunk. Do the full scan only for settled content.
  const { errorMessages, errorCount, lastErrorIndex } = useMemo(() => {
    if (isStreaming) {
      return EMPTY_ERROR_SCAN;
    }
    const errors: string[] = [];
    let lastIndex = -1;
    closedBlocks.forEach((block, index) => {
      if (
        block.kind === "custom-tag" &&
        block.tag === "chareh-output" &&
        block.attributes.type === "error"
      ) {
        const msg = block.attributes.message?.trim();
        if (msg) {
          errors.push(msg);
          lastIndex = index;
        }
      }
    });
    return {
      errorMessages: errors,
      errorCount: errors.length,
      lastErrorIndex: lastIndex,
    };
  }, [closedBlocks, isStreaming]);

  const showFixAll =
    errorCount > 1 && !isStreaming && chatId !== null && chatId !== undefined;

  const currentTurn = showStreamingPreview && isStreaming;
  const { visibleBlocks, activityBlocks, lastActivity } = useMemo(() => {
    const lastActivity = closedBlocks.reduce(
      (last, block, index) => (activityBlock(block) ? index : last),
      -1,
    );
    const hideBlock = (block: Block, index: number) =>
      compactActivity &&
      (activityBlock(block) ||
        (block.kind === "markdown" && index < lastActivity));
    return {
      lastActivity,
      visibleBlocks: compactActivity
        ? closedBlocks.filter((block, index) => !hideBlock(block, index))
        : closedBlocks,
      activityBlocks: compactActivity ? closedBlocks.filter(hideBlock) : [],
    };
  }, [closedBlocks, compactActivity]);
  const hideOpen = !!openBlock && compactActivity && activityBlock(openBlock);
  const hasActivity =
    compactActivity && (activityBlocks.length > 0 || hideOpen || currentTurn);
  const latest =
    openBlock?.kind === "custom-tag"
      ? openBlock.tag
      : closedBlocks[lastActivity];
  const latestTag =
    typeof latest === "string"
      ? latest
      : latest?.kind === "custom-tag"
        ? latest.tag
        : "";

  const showFinalSummary =
    compactActivity &&
    !currentTurn &&
    (visibleBlocks.some(
      (block) => block.kind === "markdown" && block.content.trim(),
    ) ||
      (openBlock?.kind === "markdown" && openBlock.content.trim()));

  return (
    <>
      {hasActivity && (
        <CharehCardPresentationContext.Provider value="embedded">
          <div className="chat-action-list not-prose my-2 text-sm" dir="rtl">
            <MemoClosedBlocks
              blocks={activityBlocks}
              lastErrorIndex={-1}
              errorMessages={[]}
              showFixAll={false}
              chatId={chatId ?? null}
              resultByCallId={mcpPairing.resultByCallId}
              callIds={mcpPairing.callIds}
              isStreaming={isStreaming}
            />
            {hideOpen &&
              openBlock &&
              renderOpenBlock(openBlock, isStreaming, mcpPairing)}
            {showStreamingPreview && chatId != null && (
              <StreamingPreviewBlocks
                chatId={chatId}
                isStreaming={isStreaming}
              />
            )}
            {currentTurn && (
              <div
                className="not-prose flex items-center gap-2 py-2 text-xs text-muted-foreground"
                role="status"
                {...{ [ANNOTATION_IGNORE_ATTRIBUTE]: true }}
              >
                <Loader2
                  aria-hidden="true"
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                />
                {chatId != null ? (
                  <LiveActivityText chatId={chatId} tag={latestTag} />
                ) : (
                  activityText(latestTag)
                )}
              </div>
            )}
          </div>
        </CharehCardPresentationContext.Provider>
      )}
      {compactActivity && showFixAll && chatId != null && (
        <div className="mt-3 flex w-full">
          <FixAllErrorsButton errorMessages={errorMessages} chatId={chatId} />
        </div>
      )}
      <div
        data-chat-final={showFinalSummary ? "true" : undefined}
        className={
          showFinalSummary ? "mt-5 border-t border-border/60 pt-4" : undefined
        }
      >
        {showFinalSummary && (
          <div
            className="not-prose mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground"
            dir="rtl"
            {...{ [ANNOTATION_IGNORE_ATTRIBUTE]: true }}
          >
            <span
              className={
                interrupted
                  ? "size-1.5 rounded-full bg-amber-500"
                  : "size-1.5 rounded-full bg-muted-foreground/60"
              }
              aria-hidden="true"
            />
            {interrupted ? "اجرا متوقف شد" : hasActivity ? "خلاصهٔ اجرا" : "پاسخ"}
          </div>
        )}
        <MemoClosedBlocks
          blocks={visibleBlocks}
          lastErrorIndex={lastErrorIndex}
          errorMessages={errorMessages}
          showFixAll={showFixAll && !compactActivity}
          chatId={chatId ?? null}
          resultByCallId={mcpPairing.resultByCallId}
          callIds={mcpPairing.callIds}
          isStreaming={isStreaming}
        />
        {openBlock && !hideOpen
          ? renderOpenBlock(openBlock, isStreaming, mcpPairing)
          : null}
      </div>
      {!compactActivity &&
        showStreamingPreview &&
        chatId !== null &&
        chatId !== undefined && (
          <StreamingPreviewBlocks chatId={chatId} isStreaming={isStreaming} />
        )}
    </>
  );
};

// Stable ref for the "nothing to scan" return path so MemoClosedBlocks's
// memo doesn't invalidate every render during streaming.
const EMPTY_ERROR_SCAN: {
  errorMessages: string[];
  errorCount: number;
  lastErrorIndex: number;
} = { errorMessages: [], errorCount: 0, lastErrorIndex: -1 };

function StreamingPreviewBlocks({
  chatId,
  isStreaming,
}: {
  chatId: number;
  isStreaming: boolean;
}) {
  const previewXml = useChatStreamPreview(chatId);
  const previewBlocks = useMemo<Block[] | null>(() => {
    if (!previewXml) return null;
    return parseFullMessage(previewXml).blocks;
  }, [previewXml]);

  const previewPairing = useMemo(
    () => (previewBlocks ? buildMcpPairing(previewBlocks) : EMPTY_MCP_PAIRING),
    [previewBlocks],
  );

  if (!previewBlocks) return null;

  return (
    <>
      {previewBlocks.map((block) => (
        <React.Fragment key={`preview-${block.id}`}>
          {renderOpenBlock(block, isStreaming, previewPairing)}
        </React.Fragment>
      ))}
    </>
  );
}

function renderBlock(block: Block, isStreaming: boolean): React.ReactNode {
  if (block.kind === "markdown") {
    return block.content ? <MemoMarkdown content={block.content} /> : null;
  }
  return <MemoBlockCustomTag block={block} isStreaming={isStreaming} />;
}

// Render the trailing open block, accounting for MCP pairing: an open
// tool-call shows as a pending card; an open tool-result whose call already
// has a card is hidden (the call card will absorb it once it closes).
function renderOpenBlock(
  block: Block,
  isStreaming: boolean,
  pairing: McpPairing,
): React.ReactNode {
  if (block.kind === "custom-tag") {
    const callId = block.attributes["call-id"];
    if (callId && block.tag === "chareh-mcp-tool-call") {
      return (
        <MemoMcpToolPair
          callBlock={block}
          resultBlock={pairing.resultByCallId.get(callId)}
          isStreaming={isStreaming}
        />
      );
    }
    if (
      callId &&
      block.tag === "chareh-mcp-tool-result" &&
      pairing.callIds.has(callId)
    ) {
      return null;
    }
  }
  return renderBlock(block, isStreaming);
}

// Render a closed block, collapsing MCP call/result pairs into one card and
// hiding the standalone result block that the call card now renders.
function renderClosedBlock(
  block: Block,
  {
    resultByCallId,
    callIds,
    isStreaming,
  }: {
    resultByCallId: Map<string, CustomTagBlock>;
    callIds: Set<string>;
    isStreaming: boolean;
  },
): React.ReactNode {
  if (block.kind === "custom-tag") {
    const callId = block.attributes["call-id"];
    if (callId && block.tag === "chareh-mcp-tool-call") {
      return (
        <MemoMcpToolPair
          callBlock={block}
          resultBlock={resultByCallId.get(callId)}
          isStreaming={isStreaming}
        />
      );
    }
    // Hide the standalone result only when its call is on screen to absorb it;
    // an unmatched result still renders on its own.
    if (
      callId &&
      block.tag === "chareh-mcp-tool-result" &&
      callIds.has(callId)
    ) {
      return null;
    }
  }
  return renderBlock(block, false);
}

// One card for an MCP tool call + its result. Memoizes on both block refs;
// once the result is present the card is "finished" regardless of streaming,
// so isStreaming is only compared while still waiting for a result.
const MemoMcpToolPair = React.memo(
  function MemoMcpToolPair({
    callBlock,
    resultBlock,
    isStreaming,
  }: {
    callBlock: CustomTagBlock;
    resultBlock: CustomTagBlock | undefined;
    isStreaming: boolean;
  }) {
    const isError = resultBlock?.attributes["is-error"] === "true";
    const state: CustomTagState = !resultBlock
      ? isStreaming
        ? "pending"
        : "aborted"
      : isError
        ? "aborted"
        : "finished";
    return (
      <CharehMcpToolCall
        node={{
          properties: {
            serverName: callBlock.attributes.server || "",
            toolName: callBlock.attributes.tool || "",
            autoApprovedReason:
              callBlock.attributes["auto-approved-reason"] || "",
          },
        }}
        resultContent={resultBlock?.content}
        state={state}
        isError={isError}
      >
        {callBlock.content}
      </CharehMcpToolCall>
    );
  },
  (prev, next) =>
    prev.callBlock === next.callBlock &&
    prev.resultBlock === next.resultBlock &&
    (next.resultBlock != null || prev.isStreaming === next.isStreaming),
);

// Memoized wrapper for closed blocks. Memo hits when blocks ref + error
// props are unchanged, so the closed-block subtree is skipped per chunk.
// Closed children also memo on `prev.block === next.block` and skip their
// subtrees on commit chunks.
const MemoClosedBlocks = React.memo(function MemoClosedBlocks({
  blocks,
  lastErrorIndex,
  errorMessages,
  showFixAll,
  chatId,
  resultByCallId,
  callIds,
  isStreaming,
}: {
  blocks: Block[];
  lastErrorIndex: number;
  errorMessages: string[];
  showFixAll: boolean;
  chatId: number | null;
  resultByCallId: Map<string, CustomTagBlock>;
  callIds: Set<string>;
  isStreaming: boolean;
}) {
  // Hoisted once per render rather than allocated per block in the map.
  const mcpCtx = { resultByCallId, callIds, isStreaming };
  return (
    <>
      {blocks.map((block, index) => (
        <React.Fragment key={block.id}>
          {renderClosedBlock(block, mcpCtx)}
          {showFixAll &&
            index === lastErrorIndex &&
            chatId !== null &&
            chatId !== undefined && (
              <div className="mt-3 w-full flex">
                <FixAllErrorsButton
                  errorMessages={errorMessages}
                  chatId={chatId}
                />
              </div>
            )}
        </React.Fragment>
      ))}
    </>
  );
});

// Module-level constants so MemoMarkdown never gets fresh refs for these
// props, which would defeat ReactMarkdown's internal prop-equality checks.
const REMARK_PLUGINS = [remarkGfm];
const MARKDOWN_COMPONENTS = { code: CodeHighlight, a: customLink };

// Memoized markdown piece. Without this, ReactMarkdown re-parses every
// completed segment's text into an AST on every streaming chunk.
const MemoMarkdown = React.memo(function MemoMarkdown({
  content,
}: {
  content: string;
}) {
  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      components={MARKDOWN_COMPONENTS}
    >
      {content}
    </ReactMarkdown>
  );
});

// Memoized custom-tag block. The incremental parser preserves the Block
// reference for any completed (closed) tag across streaming patches, so
// referential equality on `block` is sufficient — completed blocks
// short-circuit and skip renderCustomTag entirely.
const MemoBlockCustomTag = React.memo(
  function MemoBlockCustomTag({
    block,
    isStreaming,
  }: {
    block: CustomTagBlock;
    isStreaming: boolean;
  }) {
    return <>{renderCustomTag(block, { isStreaming })}</>;
  },
  (prev, next) =>
    prev.block === next.block &&
    // Completed tags ignore isStreaming (getState returns "finished"
    // regardless), so skip the check to avoid one-time re-renders of every
    // completed tag when streaming ends.
    (prev.block.inProgress === false || prev.isStreaming === next.isStreaming),
);

function getState({
  isStreaming,
  inProgress,
  explicitState,
}: {
  isStreaming?: boolean;
  inProgress?: boolean;
  explicitState?: string;
}): CustomTagState {
  if (
    explicitState === "aborted" ||
    explicitState === "error" ||
    explicitState === "finished" ||
    explicitState === "warning"
  ) {
    return explicitState;
  }
  if (explicitState === "in-progress" || explicitState === "pending") {
    return "pending";
  }
  if (!inProgress) {
    return "finished";
  }
  return isStreaming ? "pending" : "aborted";
}

/**
 * Render a custom tag based on its type
 */
function renderCustomTag(
  block: CustomTagBlock,
  { isStreaming }: { isStreaming: boolean },
): React.ReactNode {
  const { tag, attributes, content, inProgress } = block;

  switch (tag) {
    case "chareh-subagent": {
      const subagentChatId = Number(attributes["chat-id"]);
      if (!Number.isSafeInteger(subagentChatId)) return null;
      return (
        <CharehSubagent
          chatId={subagentChatId}
          threadId={attributes["thread-id"] || ""}
          persona={attributes.persona || "عامل"}
          taskName={attributes["task-name"] || "Sub-agent task"}
          renderActivity={(xml, activityId) => (
            <CharehMarkdownParser content={xml} messageId={activityId} />
          )}
        />
      );
    }
    case "chareh-read":
      return (
        <CharehRead
          node={{
            properties: {
              path: attributes.path || "",
              startLine: attributes.start_line || "",
              endLine: attributes.end_line || "",
              appName: attributes.app_name || "",
            },
          }}
        >
          {content}
        </CharehRead>
      );
    case "chareh-git":
      return (
        <CharehGit
          node={{
            properties: {
              ...attributes,
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehGit>
      );
    case "chareh-web-search":
      return (
        <CharehWebSearch
          node={{
            properties: {
              query: attributes.query || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehWebSearch>
      );
    case "chareh-search-chats":
      return (
        <CharehSearchChats
          node={{
            properties: {
              query: attributes.query || "",
              indexStatus: attributes["index-status"] || "",
              resultCount: attributes["result-count"],
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state as CustomTagState,
              }),
            },
          }}
        >
          {content}
        </CharehSearchChats>
      );
    case "chareh-read-chat":
      return (
        <CharehReadChat
          node={{
            properties: {
              chatId: attributes["chat-id"] || "",
              title: attributes.title || "",
              range: attributes.range || "",
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state as CustomTagState,
              }),
            },
          }}
        >
          {content}
        </CharehReadChat>
      );
    case "chareh-web-crawl":
      return (
        <CharehWebCrawl
          node={{
            properties: {},
          }}
        >
          {content}
        </CharehWebCrawl>
      );
    case "chareh-web-fetch":
      return (
        <CharehWebFetch
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehWebFetch>
      );
    case "chareh-code-search":
      return (
        <CharehCodeSearch
          node={{
            properties: {
              query: attributes.query || "",
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state,
              }),
              appName: attributes.app_name || "",
            },
          }}
        >
          {content}
        </CharehCodeSearch>
      );
    case "chareh-code-search-result":
      return (
        <CharehCodeSearchResult
          node={{
            properties: {},
          }}
        >
          {content}
        </CharehCodeSearchResult>
      );
    case "chareh-web-search-result":
      return (
        <CharehWebSearchResult
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehWebSearchResult>
      );
    case "think":
      return (
        <CharehThink
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehThink>
      );
    // "chareh-generate-test" is legacy: no longer emitted, but historical chats
    // still contain it. Both tags carry a path/description and a file body, so
    // the old test cards render as plain file-write cards instead of raw markup.
    case "chareh-generate-test":
    case "chareh-write":
      return (
        <CharehWrite
          node={{
            properties: {
              path: attributes.path || "",
              description: attributes.description || "",
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state,
              }),
            },
          }}
        >
          {content}
        </CharehWrite>
      );

    case "chareh-rename":
      return (
        <CharehRename
          node={{
            properties: {
              from: attributes.from || "",
              to: attributes.to || "",
            },
          }}
        >
          {content}
        </CharehRename>
      );

    case "chareh-copy":
      return (
        <CharehCopy
          node={{
            properties: {
              from: attributes.from || "",
              to: attributes.to || "",
              description: attributes.description || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehCopy>
      );

    case "chareh-delete":
      return (
        <CharehDelete
          node={{
            properties: {
              path: attributes.path || "",
            },
          }}
        >
          {content}
        </CharehDelete>
      );

    case "chareh-add-dependency":
      return (
        <CharehAddDependency
          node={{
            properties: {
              packages: attributes.packages || "",
            },
          }}
        >
          {content}
        </CharehAddDependency>
      );

    case "chareh-execute-sql":
      return (
        <CharehExecuteSql
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
              description: attributes.description || "",
            },
          }}
        >
          {content}
        </CharehExecuteSql>
      );

    case "chareh-read-logs":
      return (
        <CharehLogs
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
              time: attributes.time || "",
              type: attributes.type || "",
              level: attributes.level || "",
              count: attributes.count || "",
            },
          }}
        >
          {content}
        </CharehLogs>
      );

    case "chareh-grep":
      return (
        <CharehGrep
          node={{
            properties: {
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state,
              }),
              query: attributes.query || "",
              include: attributes.include || "",
              exclude: attributes.exclude || "",
              "case-sensitive": attributes["case-sensitive"] || "",
              count: attributes.count || "",
              total: attributes.total || "",
              truncated: attributes.truncated || "",
              appName: attributes.app_name || "",
            },
          }}
        >
          {content}
        </CharehGrep>
      );

    case "chareh-explore-chat-history":
      return (
        <CharehExploreChatHistory
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
              query: attributes.query || "",
              chats: attributes.chats || "",
              evidence: attributes.evidence || "",
              outcome: attributes.outcome || "",
            },
          }}
        >
          {content}
        </CharehExploreChatHistory>
      );

    case "chareh-explore-code":
      return (
        <CharehExploreCode
          node={{
            properties: {
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state,
              }),
              query: attributes.query || "",
              appName: attributes.app_name || "",
              files: attributes.files || "",
              symbols: attributes.symbols || "",
              indexMs: attributes.index_ms || "",
              searchMs: attributes.search_ms || "",
              truncated: attributes.truncated || "",
            },
          }}
        >
          {content}
        </CharehExploreCode>
      );

    case "chareh-add-integration":
      return (
        <CharehAddIntegration
          provider={
            attributes.provider === "sqlite" ||
            attributes.provider === "mysql" ||
            attributes.provider === "postgres"
              ? attributes.provider
              : undefined
          }
          outcome={
            attributes.outcome === "pending" ||
            attributes.outcome === "skipped" ||
            attributes.outcome === "completed" ||
            attributes.outcome === "dismissed"
              ? attributes.outcome
              : undefined
          }
        >
          {content}
        </CharehAddIntegration>
      );

    case "chareh-enable-nitro":
      return (
        <CharehEnableNitro state={getState({ isStreaming, inProgress })} />
      );

    case "chareh-edit":
      return (
        <CharehEdit
          node={{
            properties: {
              path: attributes.path || "",
              description: attributes.description || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehEdit>
      );

    case "chareh-search-replace":
      return (
        <CharehSearchReplace
          node={{
            properties: {
              path: attributes.path || "",
              description: attributes.description || "",
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state,
              }),
            },
          }}
        >
          {content}
        </CharehSearchReplace>
      );

    case "chareh-codebase-context":
      return (
        <CharehCodebaseContext
          node={{
            properties: {
              files: attributes.files || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehCodebaseContext>
      );

    case "chareh-mcp-tool-search":
      return (
        <CharehMcpToolSearch
          node={{
            properties: {
              query: attributes.query || "",
              server: attributes.server || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehMcpToolSearch>
      );

    case "chareh-mcp-tool-schema":
      return (
        <CharehMcpToolSchema
          node={{
            properties: {
              tools: attributes.tools || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehMcpToolSchema>
      );
    case "chareh-mcp-tool-call":
      return (
        <CharehMcpToolCall
          node={{
            properties: {
              serverName: attributes.server || "",
              toolName: attributes.tool || "",
              autoApprovedReason: attributes["auto-approved-reason"] || "",
            },
          }}
        >
          {content}
        </CharehMcpToolCall>
      );

    case "chareh-mcp-tool-result":
      return (
        <CharehMcpToolResult
          node={{
            properties: {
              serverName: attributes.server || "",
              toolName: attributes.tool || "",
            },
          }}
        >
          {content}
        </CharehMcpToolResult>
      );

    case "chareh-output":
      return (
        <CharehOutput
          type={attributes.type as "warning" | "error"}
          message={attributes.message}
        >
          {content}
        </CharehOutput>
      );

    case "chareh-script":
      return (
        <CharehScript
          node={{
            properties: {
              description: attributes.description || "",
              truncated: attributes.truncated || "",
              executionMs: attributes["execution-ms"] || "",
              fullOutputPath: attributes["full-output-path"] || "",
            },
          }}
        >
          {content}
        </CharehScript>
      );

    case "chareh-problem-report":
      return (
        <CharehProblemSummary summary={attributes.summary}>
          {content}
        </CharehProblemSummary>
      );

    case "chareh-security-finding":
      return (
        <CharehSecurityFinding
          title={attributes.title}
          level={attributes.level}
        >
          {content}
        </CharehSecurityFinding>
      );

    case "chareh-chat-summary":
      // Don't render anything for chareh-chat-summary
      return null;

    case "chareh-command":
      if (attributes.type) {
        const action = {
          id: attributes.type,
        } as SuggestedAction;
        return <>{mapActionToButton(action)}</>;
      }
      return null;

    case "chareh-list-files":
      return (
        <CharehListFiles
          node={{
            properties: {
              directory: attributes.directory || "",
              recursive: attributes.recursive || "",
              include_ignored:
                attributes.include_ignored || attributes.include_hidden || "",
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state,
              }),
              appName: attributes.app_name || "",
            },
          }}
        >
          {content}
        </CharehListFiles>
      );

    case "chareh-database-schema":
      return (
        <CharehDatabaseSchema
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehDatabaseSchema>
      );

    case "chareh-db-table-schema":
    // Backward compat: old messages used provider-specific tags
    case "chareh-neon-table-schema":
      return (
        <CharehDbTableSchema
          provider={
            tag === "chareh-neon-table-schema"
              ? "Neon"
              : (attributes.provider as string) || ""
          }
          node={{
            properties: {
              table: attributes.table || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehDbTableSchema>
      );

    case "chareh-neon-project-info":
      return (
        <CharehNeonProjectInfo
          node={{
            properties: {
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehNeonProjectInfo>
      );

    case "chareh-read-guide":
      return (
        <CharehReadGuide
          node={{
            properties: {
              name: attributes.name || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehReadGuide>
      );

    case "chareh-image-generation":
      return (
        <CharehImageGeneration
          node={{
            properties: {
              prompt: attributes.prompt || "",
              path: attributes.path || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehImageGeneration>
      );

    case "chareh-status":
      return (
        <CharehStatus
          node={{
            properties: {
              title: attributes.title || "Processing...",
              state: getState({
                isStreaming,
                inProgress,
                explicitState: attributes.state,
              }),
            },
          }}
        >
          {content}
        </CharehStatus>
      );

    case "chareh-compaction":
      return (
        <CharehCompaction
          node={{
            properties: {
              title: attributes.title || "در حال فشرده‌سازی گفت‌وگو",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehCompaction>
      );

    case "chareh-write-plan":
      return (
        <CharehWritePlan
          node={{
            properties: {
              title: attributes.title || "طرح اجرا",
              summary: attributes.summary,
              complete: attributes.complete,
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehWritePlan>
      );

    case "chareh-exit-plan":
      return (
        <CharehExitPlan
          node={{
            properties: {
              notes: attributes.notes,
            },
          }}
        />
      );

    case "chareh-questionnaire":
      return <CharehQuestionnaire>{content}</CharehQuestionnaire>;

    case "chareh-step-limit":
      return (
        <CharehStepLimit
          node={{
            properties: {
              steps: attributes.steps,
              limit: attributes.limit,
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehStepLimit>
      );

    case "chareh-app-blueprint":
      return (
        <CharehAppBlueprintCard
          node={{
            properties: {
              "app-name": attributes["app-name"] || "",
              template: attributes.template || "react",
              theme: attributes.theme || "default",
              "design-direction": attributes["design-direction"] || "",
              "primary-color": attributes["primary-color"] || "",
              complete: attributes.complete,
              state: getState({ isStreaming, inProgress }),
            },
          }}
        />
      );

    case "chareh-test-assertions":
      return (
        <CharehTestAssertionsCard
          node={{
            properties: {
              "proposal-id": attributes["proposal-id"] || "",
              "request-id": attributes["request-id"] || "",
              status: attributes.status || "proposed",
              "spec-path": attributes["spec-path"] || "",
              state: getState({ isStreaming, inProgress }),
            },
          }}
        >
          {content}
        </CharehTestAssertionsCard>
      );

    default:
      return null;
  }
}
