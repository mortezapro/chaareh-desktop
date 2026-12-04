import { userInputRegistry } from "@/user_input/main";

export function clearPendingLocalAgentInputsForChat(chatId: number): void {
  userInputRegistry.sweepChat(chatId);
}
