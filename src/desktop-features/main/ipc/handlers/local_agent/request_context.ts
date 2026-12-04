import { createHash } from "node:crypto";

export type RequestBlock = {
  id: string;
  version: number;
  kind: "core" | "guide" | "rules" | "memory" | "map" | "language";
  source: string;
  scope: string;
  authority: "system" | "reference";
  content: string;
  hash: string;
};

export function contextHash(content: string) {
  return createHash("sha256").update(content).digest("hex");
}

export function requestBlock(block: Omit<RequestBlock, "hash">): RequestBlock {
  return { ...block, hash: contextHash(block.content) };
}

/** Only accepts app-authored blocks, never transcript messages. */
export function consolidateRequestBlocks(blocks: readonly RequestBlock[]) {
  const latest = new Map<string, RequestBlock>();
  const seen = new Set<string>();
  const retained: RequestBlock[] = [];
  let removedBytes = 0;
  const identity = (block: RequestBlock) => [
    block.kind,
    block.source,
    block.scope,
    block.authority,
  ];
  const replaceable = (block: RequestBlock) =>
    block.kind === "memory" || block.kind === "map";

  for (const block of blocks) {
    if (!replaceable(block)) continue;
    const key = JSON.stringify([...identity(block), block.id]);
    const prior = latest.get(key);
    if (!prior || block.version > prior.version) latest.set(key, block);
  }
  for (const block of blocks) {
    const key = JSON.stringify(identity(block));
    const exact = JSON.stringify([key, block.hash, block.content]);
    const current = latest.get(JSON.stringify([...identity(block), block.id]));
    if ((current && current.version > block.version) || seen.has(exact)) {
      removedBytes += Buffer.byteLength(block.content);
      continue;
    }
    seen.add(exact);
    retained.push(block);
  }
  return {
    blocks: retained,
    removedBytes,
    removedBlocks: blocks.length - retained.length,
  };
}

export function managedContextPolicy(env = process.env) {
  const mode = env.CHAREH_MANAGED_CONTEXT_MODE;
  const configuredStage = Number(env.CHAREH_MANAGED_CONTEXT_STAGE ?? 4);
  return {
    mode: mode === "optimized" || mode === "shadow" ? mode : "legacy",
    stage: [1, 2, 3, 4].includes(configuredStage) ? configuredStage : 4,
    version: 1,
  } as const;
}

export function inputSize(value: string) {
  return { chars: value.length, bytes: Buffer.byteLength(value) };
}
