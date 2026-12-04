import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getGitUncommittedFiles: vi.fn(),
  getCurrentCommitHash: vi.fn(),
  gitAddAll: vi.fn(),
  gitCommit: vi.fn(),

  readSettings: vi.fn(),
}));

vi.mock("electron-log", () => ({
  default: {
    scope: () => ({
      error: vi.fn(),
      warn: vi.fn(),
    }),
  },
}));

vi.mock("@/ipc/utils/git_utils", () => ({
  getGitUncommittedFiles: mocks.getGitUncommittedFiles,
  getCurrentCommitHash: mocks.getCurrentCommitHash,
  gitAddAll: mocks.gitAddAll,
  gitCommit: mocks.gitCommit,
}));

vi.mock("../../../../../../main/settings", () => ({
  readSettings: mocks.readSettings,
}));

import { commitAllChanges } from "./file_operations";

describe("commitAllChanges", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getGitUncommittedFiles.mockResolvedValue(["src/App.tsx"]);
    mocks.getCurrentCommitHash.mockResolvedValue("current-head");
    mocks.gitCommit.mockResolvedValue("commit-hash");
  });

  it("uses the file-count fallback for a whitespace-only chat summary", async () => {
    const result = await commitAllChanges(
      {
        appId: 1,
        appPath: "/mock/app",
      },
      "   ",
    );

    expect(mocks.gitAddAll).toHaveBeenCalledWith({ path: "/mock/app" });
    expect(mocks.gitCommit).toHaveBeenCalledWith({
      path: "/mock/app",
      message: "(1 files changed)",
    });
    expect(result).toEqual({ commitHash: "commit-hash" });
  });

  it("serializes the complete same-app checkpoint and rechecks status", async () => {
    let releaseFirst!: () => void;
    const firstCommit = new Promise<string>((resolve) => {
      releaseFirst = () => resolve("first-hash");
    });
    mocks.getGitUncommittedFiles
      .mockResolvedValueOnce(["first.ts"])
      .mockResolvedValueOnce([]);
    mocks.gitCommit.mockReturnValueOnce(firstCommit);

    const first = commitAllChanges({
      appId: 9,
      appPath: "/mock/app",
      fileMutationCount: 1,
    });
    const second = commitAllChanges({
      appId: 9,
      appPath: "/mock/app",
      fileMutationCount: 1,
    });
    await vi.waitFor(() => expect(mocks.gitCommit).toHaveBeenCalledOnce());
    expect(mocks.getGitUncommittedFiles).toHaveBeenCalledTimes(1);

    releaseFirst();
    await expect(first).resolves.toEqual({ commitHash: "first-hash" });
    await expect(second).resolves.toEqual({ commitHash: "current-head" });
    expect(mocks.getGitUncommittedFiles).toHaveBeenCalledTimes(2);
    expect(mocks.gitAddAll).toHaveBeenCalledOnce();
  });

  it("does not attribute an existing commit to a clean no-op turn", async () => {
    mocks.getGitUncommittedFiles.mockResolvedValue([]);

    await expect(
      commitAllChanges({
        appId: 1,
        appPath: "/mock/app",
        fileMutationCount: 0,
      }),
    ).resolves.toEqual({ commitHash: undefined });

    expect(mocks.getCurrentCommitHash).not.toHaveBeenCalled();
  });

  it("keeps a clean mutated turn successful when HEAD cannot be resolved", async () => {
    mocks.getGitUncommittedFiles.mockResolvedValue([]);
    mocks.getCurrentCommitHash.mockRejectedValue(new Error("missing HEAD"));

    await expect(
      commitAllChanges({
        appId: 1,
        appPath: "/mock/app",
        fileMutationCount: 1,
      }),
    ).resolves.toEqual({ commitHash: undefined });
  });
});
