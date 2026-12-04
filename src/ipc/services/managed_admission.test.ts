// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ showMessageBox: vi.fn() }));
vi.mock("electron", () => ({
  dialog: { showMessageBox: mocks.showMessageBox },
}));
import {
  confirmManagedAdmission,
  parseManagedAdmission,
  canUseManagedBudget,
  rememberManagedBudget,
} from "./managed_admission";
const preview = {
  accountingVersion: "credits_v1",
  unit: "credits",
  teamId: null,
  walletId: "11111111-1111-4111-8111-111111111111",
  fundingKind: "paid",
  asOf: "2026-10-23T12:00:00Z",
  estimatedInputTokens: "100",
  estimatedMinMicrocredits: "1000000",
  estimatedMaxMicrocredits: "2000000",
  maxSpendMicrocredits: "100000000",
  tariffVersion: "chareh-v1",
  availableMicrocredits: "9007199254740993",
  reservedMicrocredits: "0",
  authorizedMicrocredits: "9007199254740993",
  memberRemainingMicrocredits: null,
  warningPolicy: { version: "budget_preview_v1", percent: 80 },
  warnings: [],
  estimateOnly: true,
};
describe("native local-agent admission", () => {
  it("uses the selected budget without another prompt for a covered estimate", () => {
    expect(canUseManagedBudget(preview)).toBe(true);
    expect(
      canUseManagedBudget({ ...preview, warnings: ["large_context"] }),
    ).toBe(true);
    expect(
      canUseManagedBudget({ ...preview, maxSpendMicrocredits: "500000" }),
    ).toBe(false);
    expect(
      canUseManagedBudget({ ...preview, authorizedMicrocredits: "500000" }),
    ).toBe(false);
  });
  it("never lets a remembered review bypass current funds or member limits", () => {
    const warned = { ...preview, warnings: ["large_context"] };
    rememberManagedBudget("owner:chat1", warned);
    expect(canUseManagedBudget(warned, "owner:chat1")).toBe(true);
    expect(canUseManagedBudget(warned, "other:chat1")).toBe(true);
    expect(
      canUseManagedBudget(
        { ...warned, warnings: ["member_limit"] },
        "owner:chat1",
      ),
    ).toBe(false);
    expect(
      canUseManagedBudget(
        { ...warned, warnings: ["insufficient_credits"] },
        "owner:chat1",
      ),
    ).toBe(false);
  });
  it.each([
    { estimatedMinMicrocredits: null },
    { estimatedMaxMicrocredits: null },
    { maxSpendMicrocredits: null },
    { authorizedMicrocredits: null },
    { estimatedMinMicrocredits: "3000000" },
  ])("rejects incomplete or inconsistent credit estimates: %j", (patch) => {
    expect(() => parseManagedAdmission({ ...preview, ...patch })).toThrow();
  });
  it("reports an exhausted wallet without rejecting the cost preview format", () => {
    const empty = {
      ...preview,
      maxSpendMicrocredits: "0",
      authorizedMicrocredits: "0",
      availableMicrocredits: "0",
      warnings: ["insufficient_credits"],
    };
    expect(() => parseManagedAdmission(empty)).not.toThrow();
    expect(canUseManagedBudget(empty)).toBe(false);
  });
  it("requires explicit confirmation with cancel as the default", async () => {
    mocks.showMessageBox.mockResolvedValue({ response: 0 });
    await expect(confirmManagedAdmission(preview)).rejects.toThrow();
    expect(mocks.showMessageBox).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultId: 0,
        cancelId: 0,
        detail: expect.stringContaining("9,007,199,254"),
      }),
    );
    mocks.showMessageBox.mockResolvedValue({ response: 1 });
    await expect(confirmManagedAdmission(preview)).resolves.toBeUndefined();
  });
  it("rejects invalid financial data before showing confirmation", async () => {
    mocks.showMessageBox.mockClear();
    await expect(
      confirmManagedAdmission({
        ...preview,
        availableMicrocredits: 9007199254740992,
      }),
    ).rejects.toThrow();
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
  });
});
