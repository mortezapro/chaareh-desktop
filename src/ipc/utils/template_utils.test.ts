import { afterEach, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ app: { isPackaged: true } }));
import { getAllTemplates, fetchApiTemplates } from "./template_utils";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("uses bundled templates when the backend has no templates endpoint", async () => {
  vi.stubEnv("chareh_TEMPLATES_API_URL", "");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect(await fetchApiTemplates()).toEqual([]);
  expect((await getAllTemplates()).length).toBeGreaterThan(0);
  expect(fetcher).not.toHaveBeenCalled();
});
