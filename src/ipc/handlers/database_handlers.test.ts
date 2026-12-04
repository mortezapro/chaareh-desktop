import { afterEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  handlers: new Map<
    string,
    (event: unknown, input: unknown) => Promise<unknown>
  >(),
  effect: vi.fn(),
}));
vi.mock("./base", () => ({
  createTypedHandler: (
    contract: { channel: string },
    handler: (event: unknown, input: unknown) => Promise<unknown>,
  ) => state.handlers.set(contract.channel, handler),
}));
vi.mock("@/project_database/service", () => ({
  listDatabaseConnections: state.effect,
  testDatabaseConnection: state.effect,
  connectDatabase: state.effect,
  disconnectDatabase: state.effect,
  requireDatabaseConnection: state.effect,
}));
vi.mock("@/project_database/adapter", () => ({
  introspectDatabase: state.effect,
}));
vi.mock("@/project_database/migrations", () => ({
  previewProjectMigrations: state.effect,
  applyProjectMigration: state.effect,
}));
import { activeRecordings } from "../services/recording_registry";
import { registerDatabaseHandlers } from "./database_handlers";
registerDatabaseHandlers();
afterEach(() => {
  activeRecordings.clear();
  vi.clearAllMocks();
});
describe("database recording admission", () => {
  it.each([
    "database:test",
    "database:connect",
    "database:disconnect",
    "database:schema",
    "database:apply-migration",
  ])(
    "refuses %s without touching the database while recording",
    async (channel) => {
      activeRecordings.set(71, {
        appId: 71,
        stop: vi.fn(),
        done: Promise.resolve({ envRestored: true }),
      });
      await expect(
        state.handlers.get(channel)!(
          {},
          {
            appId: 71,
            environment: "development",
            config: { provider: "sqlite", filename: "data/app.sqlite" },
            checksum: "a".repeat(64),
          },
        ),
      ).rejects.toMatchObject({ kind: "precondition" });
      expect(state.effect).not.toHaveBeenCalled();
    },
  );
});
