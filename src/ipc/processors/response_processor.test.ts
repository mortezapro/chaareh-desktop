import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import {
  CommandExecutionError,
  SOCKET_FIREWALL_WARNING_MESSAGE,
} from "@/ipc/utils/socket_firewall";
import { ExecuteAddDependencyError } from "./executeAddDependency";

const mocks = vi.hoisted(() => ({
  executeAddDependencyMock: vi.fn(),
  queueCloudSandboxSnapshotSyncMock: vi.fn(),
  readSettingsMock: vi.fn(),
}));

const { executeAddDependencyMock, queueCloudSandboxSnapshotSyncMock } = mocks;

const dbUpdates: Array<Record<string, unknown>> = [];

vi.mock("node:fs", async () => ({
  default: {
    existsSync: vi.fn().mockReturnValue(false),
    realpathSync: vi.fn((filePath: string) => filePath),
    lstatSync: vi.fn(() => {
      throw Object.assign(new Error("missing"), { code: "ENOENT" });
    }),
    mkdirSync: vi.fn(),
    writeFileSync: vi.fn(),
    promises: {
      readFile: vi.fn().mockResolvedValue(""),
      realpath: vi.fn(async (filePath: string) => filePath),
      lstat: vi.fn(),
    },
  },
}));

vi.mock("../../db", () => ({
  db: {
    query: {
      chats: {
        findFirst: vi.fn(),
      },
      messages: {
        findFirst: vi.fn(),
      },
    },
    update: vi.fn(() => ({
      set: vi.fn((data: Record<string, unknown>) => {
        dbUpdates.push(data);
        return {
          where: vi.fn().mockResolvedValue(undefined),
        };
      }),
    })),
  },
}));

vi.mock("../../paths/paths", () => ({
  getcharehAppPath: vi.fn((appPath: string) => `/mock/apps/${appPath}`),
}));

vi.mock("../utils/git_utils", () => ({
  gitAdd: vi.fn(),
  gitCommit: vi.fn(),
  gitRemove: vi.fn(),
  gitAddAll: vi.fn(),
  getGitUncommittedFiles: vi.fn().mockResolvedValue([]),
  hasStagedChanges: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/main/settings", () => ({
  readSettings: mocks.readSettingsMock,
}));

vi.mock("../utils/cloud_sandbox_provider", () => ({
  queueCloudSandboxSnapshotSync: mocks.queueCloudSandboxSnapshotSyncMock,
}));

vi.mock("./executeAddDependency", async () => {
  const actual = await vi.importActual<typeof import("./executeAddDependency")>(
    "./executeAddDependency",
  );

  return {
    ...actual,
    executeAddDependency: mocks.executeAddDependencyMock,
  };
});

import { db } from "../../db";
import { gitAdd, gitCommit, hasStagedChanges } from "../utils/git_utils";
import { processFullResponseActions } from "./response_processor";
import { resolveSelfAlias } from "../utils/path_test_utils";

describe("processFullResponseActions add dependency errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbUpdates.length = 0;
    vi.mocked(fs.realpathSync).mockImplementation((filePath) =>
      String(filePath),
    );
    vi.mocked(fs.promises.realpath).mockImplementation(async (filePath) =>
      String(filePath),
    );

    vi.mocked(db.query.chats.findFirst).mockResolvedValue({
      id: 1,
      appId: 1,
      app: {
        id: 1,
        path: "test-app",
      },
    } as any);
    vi.mocked(db.query.messages.findFirst).mockResolvedValue({
      id: 1,
      content:
        '<chareh-add-dependency packages="react"></chareh-add-dependency>',
    } as any);
  });

  it("stores the relevant combined PTY verdict in the appended error card", async () => {
    executeAddDependencyMock.mockRejectedValue(
      new ExecuteAddDependencyError({
        error: new CommandExecutionError({
          message:
            "Command 'npx sfw@2.0.4 npm install --legacy-peer-deps react' exited with code 1",
          stdout:
            "Progress: resolved 12, reused 0, downloaded 0, added 0\nSocket Firewall blocked react<malware>\nPolicy: malware package",
          exitCode: 1,
        }),
        warningMessages: [],
      }),
    );

    await processFullResponseActions(
      '<chareh-add-dependency packages="react"></chareh-add-dependency>',
      1,
      {
        chatSummary: "   ",
        messageId: 1,
      },
    );

    const contentUpdate = dbUpdates.find(
      (update) => typeof update.content === "string",
    );

    expect(contentUpdate?.content).toContain(
      'message="Failed to add dependencies: react. Socket Firewall blocked react&lt;malware&gt;"',
    );
    expect(contentUpdate?.content).toContain(
      "Socket Firewall blocked react&lt;malware&gt;\nPolicy: malware package",
    );
    expect(contentUpdate?.content).not.toContain(
      "Progress: resolved 12, reused 0, downloaded 0, added 0",
    );
  });

  it("preserves warning messages when a later processing step throws", async () => {
    executeAddDependencyMock.mockResolvedValue({
      installResults: "installed",
      warningMessages: [SOCKET_FIREWALL_WARNING_MESSAGE],
    });
    vi.mocked(gitAdd).mockRejectedValueOnce(new Error("git add failed"));

    const result = await processFullResponseActions(
      '<chareh-add-dependency packages="react"></chareh-add-dependency>',
      1,
      {
        chatSummary: undefined,
        messageId: 1,
      },
    );

    expect(result).toMatchObject({
      error: "Error: git add failed",
      warningMessages: [SOCKET_FIREWALL_WARNING_MESSAGE],
    });
  });

  it("describes legacy dependency commits as installs or updates", async () => {
    executeAddDependencyMock.mockResolvedValue({
      installResults: "updated",
      warningMessages: [],
    });
    vi.mocked(hasStagedChanges).mockResolvedValueOnce(true);

    await processFullResponseActions(
      '<chareh-add-dependency packages="react"></chareh-add-dependency>',
      1,
      {
        chatSummary: undefined,
        messageId: 1,
      },
    );

    expect(gitCommit).toHaveBeenCalledWith({
      path: "/mock/apps/test-app",
      message: "wrote 1 file(s), installed or updated react package(s)",
    });
  });

  it("commits only dependency groups completed before a later failure", async () => {
    executeAddDependencyMock.mockRejectedValue(
      new ExecuteAddDependencyError({
        error: new Error("zod failed"),
        warningMessages: [],
        completedPackages: ["react"],
        installResults: "updated react",
      }),
    );
    vi.mocked(hasStagedChanges).mockResolvedValueOnce(true);

    await processFullResponseActions(
      '<chareh-add-dependency packages="react zod@999.0.0"></chareh-add-dependency>',
      1,
      {
        chatSummary: undefined,
        messageId: 1,
      },
    );

    expect(gitCommit).toHaveBeenCalledWith({
      path: "/mock/apps/test-app",
      message: "wrote 1 file(s), installed or updated react package(s)",
    });
    const contentUpdate = dbUpdates.find(
      (update) => typeof update.content === "string",
    );
    expect(contentUpdate?.content).toContain(
      'message="Partially installed or updated dependencies: react. zod failed"',
    );
  });

  it("uses a fallback subject when a failed dependency operation stages project files", async () => {
    executeAddDependencyMock.mockRejectedValue(new Error("install failed"));
    vi.mocked(fs.existsSync).mockReturnValueOnce(true);
    vi.mocked(hasStagedChanges).mockResolvedValueOnce(true);

    await processFullResponseActions(
      '<chareh-add-dependency packages="react"></chareh-add-dependency>',
      1,
      {
        chatSummary: undefined,
        messageId: 1,
      },
    );

    expect(gitCommit).toHaveBeenCalledWith({
      path: "/mock/apps/test-app",
      message: "updated project files",
    });
  });

  it("queues delete tags for cloud sync even when the local path is already missing", async () => {
    vi.mocked(hasStagedChanges).mockResolvedValueOnce(true);

    const result = await processFullResponseActions(
      `
      <chareh-write path="src/file1.js">console.log("Hello");</chareh-write>
      <chareh-delete path="src/missing.js"></chareh-delete>
      `,
      1,
      {
        chatSummary: undefined,
        messageId: 1,
      },
    );

    expect(result).toMatchObject({
      updatedFiles: true,
    });
    expect(queueCloudSandboxSnapshotSyncMock).toHaveBeenCalledWith({
      appId: 1,
      changedPaths: ["src/file1.js"],
      deletedPaths: ["src/missing.js"],
    });
  });

  it("queues the canonical physical delete path through an in-project alias", async () => {
    vi.mocked(hasStagedChanges).mockResolvedValueOnce(true);
    vi.mocked(fs.realpathSync).mockImplementation((filePath) =>
      resolveSelfAlias("/mock/apps/test-app", filePath),
    );
    vi.mocked(fs.promises.realpath).mockImplementation(async (filePath) =>
      resolveSelfAlias("/mock/apps/test-app", filePath),
    );

    const result = await processFullResponseActions(
      `
      <chareh-write path="src/file1.js">console.log("Hello");</chareh-write>
      <chareh-delete path="self/src/missing.js"></chareh-delete>
      `,
      1,
      {
        chatSummary: undefined,
        messageId: 1,
      },
    );

    expect(result).toMatchObject({ updatedFiles: true });
    expect(queueCloudSandboxSnapshotSyncMock).toHaveBeenCalledWith({
      appId: 1,
      changedPaths: ["src/file1.js"],
      deletedPaths: ["src/missing.js"],
    });
  });
});
