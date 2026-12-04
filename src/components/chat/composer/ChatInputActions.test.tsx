import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ChatInputActions } from "./ChatInputActions";
import type { CodeProposal } from "@/lib/schemas";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../CodeHighlight", () => ({
  CodeHighlight: ({ children }: { children: ReactNode }) => (
    <pre>{children}</pre>
  ),
}));

const proposal: CodeProposal = {
  type: "code-proposal",
  title: "Review changes",
  securityRisks: [],
  packagesAdded: [],
  filesChanged: [
    {
      name: "App.tsx",
      path: "src/App.tsx",
      summary: "Updated title",
      type: "write",
      isServerFunction: false,
    },
  ],
  sqlQueries: [
    { description: "Remove records", content: "DELETE FROM accounts;" },
  ],
};
const props = () => ({
  proposal,
  onApprove: vi.fn(),
  onReject: vi.fn(),
  isApprovable: true,
  isApproving: false,
  isRejecting: false,
});

describe("chat proposal actions", () => {
  it("keeps approval and rejection wired to the supplied commands", () => {
    const actions = props();
    render(<ChatInputActions {...actions} />);
    fireEvent.click(screen.getByTestId("approve-proposal-button"));
    fireEvent.click(screen.getByTestId("reject-proposal-button"));
    expect(actions.onApprove).toHaveBeenCalledOnce();
    expect(actions.onReject).toHaveBeenCalledOnce();
  });

  it("disables both actions while an approval is in progress", () => {
    const actions = props();
    render(<ChatInputActions {...actions} isApproving />);
    expect(
      (screen.getByTestId("approve-proposal-button") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("reject-proposal-button") as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("keeps file details and destructive SQL warnings behind the existing disclosure", () => {
    render(<ChatInputActions {...props()} />);
    expect(screen.queryByText("App.tsx")).toBeNull();
    fireEvent.click(screen.getByText("Review changes..."));
    expect(screen.getByText("App.tsx")).toBeTruthy();
    expect(screen.getByText("destructiveDataChange")).toBeTruthy();
    expect(screen.queryByText("DELETE FROM accounts;")).toBeNull();
    fireEvent.click(screen.getByText("Remove records"));
    expect(screen.getByText("DELETE FROM accounts;")).toBeTruthy();
  });
});
