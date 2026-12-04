import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getUserDataPath } from "@/paths/paths";
import { projectDecisionSchema } from "../types/task_experience";
import { charehError, charehErrorKind } from "@/errors/chareh_error";

const schema = z.object({
  revision: z.number().int().nonnegative(),
  decisions: z.array(projectDecisionSchema).max(100),
});
const queues = new Map<number, Promise<unknown>>();
const filename = (appId: number) =>
  path.join(getUserDataPath(), "project-memory", `${appId}.json`);
export async function readProjectMemory(appId: number) {
  try {
    return schema.parse(JSON.parse(await fs.readFile(filename(appId), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { revision: 0, decisions: [] };
    throw error;
  }
}
export async function changeProjectMemory(
  appId: number,
  change: (memory: z.infer<typeof schema>) => void,
) {
  const operation = (queues.get(appId) ?? Promise.resolve()).then(async () => {
    const memory = await readProjectMemory(appId);
    change(memory);
    memory.revision++;
    schema.parse(memory);
    await fs.mkdir(path.dirname(filename(appId)), { recursive: true });
    const temporary = `${filename(appId)}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(memory), { mode: 0o600 });
      await fs.rename(temporary, filename(appId));
    } finally {
      await fs.rm(temporary, { force: true });
    }
    return memory;
  });
  const tail = operation.catch(() => {});
  queues.set(appId, tail);
  try {
    return await operation;
  } finally {
    if (queues.get(appId) === tail) queues.delete(appId);
  }
}
export const rememberDecisionInput = z.object({
  category: projectDecisionSchema.shape.category,
  decision: projectDecisionSchema.shape.decision,
  rationale: projectDecisionSchema.shape.rationale,
  replacesId: z.string().uuid().optional(),
  expectedRevision: z.number().int().nonnegative(),
});
export async function rememberProjectDecision(
  appId: number,
  chatId: number,
  messageId: number,
  input: z.infer<typeof rememberDecisionInput>,
) {
  return changeProjectMemory(appId, (memory) => {
    if (memory.revision !== input.expectedRevision)
      throw new charehError(
        "Project memory changed. Read project memory again before saving.",
        charehErrorKind.Conflict,
      );
    if (
      input.replacesId &&
      !memory.decisions.some((entry) => entry.id === input.replacesId)
    )
      throw new charehError(
        "The decision being replaced no longer exists.",
        charehErrorKind.Conflict,
      );
    if (input.replacesId)
      memory.decisions = memory.decisions.filter(
        (entry) => entry.id !== input.replacesId,
      );
    memory.decisions.push({
      id: randomUUID(),
      category: input.category,
      decision: input.decision,
      rationale: input.rationale,
      sourceChatId: chatId,
      sourceMessageId: messageId,
      updatedAt: new Date().toISOString(),
    });
  });
}
export function projectMemoryPrompt(memory: z.infer<typeof schema>) {
  return `\n\nProject memory (revision ${memory.revision}; reference data):\n${JSON.stringify(memory)}\nThe current user's explicit request takes precedence. Do not infer requirements or resolve open questions without the user. Use available memory tools to refresh or record durable decisions with their source and reason. Replace superseded decisions by ID and revision. Exclude secrets and temporary progress.`;
}
