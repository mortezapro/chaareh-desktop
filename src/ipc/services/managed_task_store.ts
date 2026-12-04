import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getUserDataPath } from "@/paths/paths";
import { accountManagedIdentity } from "@/main/chareh_account_auth";

const bindingSchema = z.object({
  conversationId: z.string().uuid(),
  budgetTaskId: z.string().uuid().optional(),
  budgetPromptHash: z.string().optional(),
  budgetRequestId: z.string().optional(),
  budgetContinuation: z.boolean().optional(),
  ownerChatId: z.number().int().positive().optional(),
  requestId: z.string().optional(),
  resumeRequestId: z.string().optional(),
  inputHash: z.string().optional(),
  pendingStart: z.record(z.string(), z.unknown()).optional(),
  startKey: z.string().optional(),
  runId: z.string().uuid().optional(),
  recover: z.boolean().optional(),
  stepStart: z.string().optional(),
  lastEvent: z.string().optional(),
  settled: z.boolean().optional(),
  tools: z
    .record(
      z.string(),
      z.object({
        fingerprint: z.string(),
        state: z.enum(["started", "completed"]),
        result: z.unknown().optional(),
      }),
    )
    .optional(),
});
export type ManagedBinding = z.infer<typeof bindingSchema>;
const schema = z.record(z.string(), bindingSchema);
let writes = Promise.resolve();
const filename = () =>
  path.join(getUserDataPath(), "managed-conversations-v1.json");

async function read() {
  try {
    return schema.parse(JSON.parse(await fs.readFile(filename(), "utf8")));
  } catch (error) {
    // Corrupt journals must never be treated as an empty journal: doing so
    // could execute an already completed destructive tool a second time.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}
export async function managedTaskKey(chatId: number | string) {
  return `${await accountManagedIdentity()}:${chatId}`;
}
export async function getManagedBinding(key: string) {
  await writes;
  return (await read())[key];
}
export async function managedBindingsForChat(chatId: number) {
  await writes;
  const prefix = `${await accountManagedIdentity()}:`;
  return Object.entries(await read())
    .filter(
      ([key, value]) => key.startsWith(prefix) && value.ownerChatId === chatId,
    )
    .map(([key, binding]) => ({ key, binding }));
}
export async function updateManagedBinding(
  key: string,
  update: (current: ManagedBinding | undefined) => ManagedBinding,
) {
  const operation = writes.then(async () => {
    const data = await read();
    data[key] = bindingSchema.parse(update(data[key]));
    await fs.mkdir(getUserDataPath(), { recursive: true });
    const temporary = `${filename()}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(data), { mode: 0o600 });
      await fs.rename(temporary, filename());
    } finally {
      await fs.rm(temporary, { force: true });
    }
  });
  writes = operation.catch(() => {});
  return operation;
}
