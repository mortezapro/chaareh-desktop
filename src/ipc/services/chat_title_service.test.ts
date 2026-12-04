// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/main/settings", () => ({ readSettings: vi.fn() }));
vi.mock("@/paths/paths", () => ({ getcharehAppPath: vi.fn() }));
vi.mock("@/window_infrastructure/main/query_invalidation_bus", () => ({
  queryInvalidationBus: {},
}));
vi.mock("./app_operation_coordinator", () => ({ appOperationCoordinator: {} }));

import {
  createChatTitleScheduler,
  needsChatTitle,
  normalizeGeneratedChatTitle,
  type ChatTitleWork,
} from "./chat_title_service";

const work: ChatTitleWork = {
  chatId: 1,
  appId: 2,
  originalTitle: null,
  firstMessageId: 3,
  prompt: "گفت‌وگو دربارهٔ ساخت فروشگاه",
};

describe("model-generated chat titles", () => {
  it("only replaces missing or placeholder titles", () => {
    for (const title of [null, "", "گفت‌وگوی جدید", "New Chat"])
      expect(needsChatTitle(title)).toBe(true);
    expect(needsChatTitle("ساخت فروشگاه")).toBe(false);
  });
  it("normalizes Persian model output and rejects invalid titles", () => {
    expect(normalizeGeneratedChatTitle("عنوان: «ساخت فروشگاه آنلاین»")).toBe(
      "ساخت فروشگاه آنلاین",
    );
    expect(
      normalizeGeneratedChatTitle(
        "<think>internal reasoning</think>\nطراحی ماشین حساب",
      ),
    ).toBe("طراحی ماشین حساب");
    for (const value of [
      "",
      "New Chat",
      "گفت‌وگوی جدید",
      "<script>سلام</script>",
    ])
      expect(normalizeGeneratedChatTitle(value)).toBeNull();
    expect(normalizeGeneratedChatTitle("آ".repeat(120))?.length).toBe(80);
  });
  it("deduplicates repeated list requests and saves the model's title", async () => {
    let resolve!: (value: string) => void;
    const generate = vi.fn(
      () =>
        new Promise<string>((done) => {
          resolve = done;
        }),
    );
    const save = vi.fn(async () => {});
    const load = vi.fn(async () => work);
    const schedule = createChatTitleScheduler({
      load,
      generate,
      save,
      onError: vi.fn(),
    });
    const first = schedule(1);
    const duplicate = schedule(1);
    expect(first).toBe(duplicate);
    await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce());
    resolve("ساخت فروشگاه آنلاین");
    await first;
    expect(save).toHaveBeenCalledWith(work, "ساخت فروشگاه آنلاین");
  });
  it("skips named and empty chats without calling the model", async () => {
    const generate = vi.fn();
    const schedule = createChatTitleScheduler({
      load: async () => null,
      generate,
      save: vi.fn(),
      onError: vi.fn(),
    });
    await schedule(1);
    expect(generate).not.toHaveBeenCalled();
  });
  it("does not break the list or retry repeatedly when naming fails", async () => {
    const generate = vi.fn().mockRejectedValue(new Error("offline"));
    const save = vi.fn();
    const onError = vi.fn();
    const schedule = createChatTitleScheduler({
      load: async () => work,
      generate,
      save,
      onError,
    });
    await schedule(1);
    await schedule(1);
    expect(generate).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
  });
  it("serializes title requests so opening a long chat list does not flood the local model", async () => {
    const events: number[] = [];
    const schedule = createChatTitleScheduler({
      load: async (id) => ({ ...work, chatId: id }),
      generate: async (input) => {
        events.push(input.chatId);
        await new Promise((resolve) => setTimeout(resolve, 5));
        events.push(-input.chatId);
        return "ساخت فروشگاه";
      },
      save: vi.fn(),
      onError: vi.fn(),
    });
    await Promise.all([schedule(1), schedule(2)]);
    expect(events).toEqual([1, -1, 2, -2]);
  });
});
