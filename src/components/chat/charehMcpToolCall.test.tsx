import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CharehMcpToolCall } from "./CharehMcpToolCall";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => ({ autoApproved: "Auto-approved" })[key] ?? key,
  }),
}));

function node(extra?: Record<string, string>) {
  return {
    properties: {
      serverName: "my-server",
      toolName: "slow_add",
      ...extra,
    },
  };
}

describe("CharehMcpToolCall", () => {
  it("legacy (no state) renders a call-only card", () => {
    render(<CharehMcpToolCall node={node()}>{`{"a":1}`}</CharehMcpToolCall>);
    screen.getByText("فراخوانی ابزار");
    screen.getByText("my-server");
    screen.getByText("slow_add");
    expect(screen.queryByText("در حال اجرا")).toBeNull();
    expect(screen.queryByText("نتیجه")).toBeNull();
  });

  it("merged pending shows a running indicator", () => {
    render(
      <CharehMcpToolCall node={node()} state="pending">
        {`{"a":1}`}
      </CharehMcpToolCall>,
    );
    screen.getByText("ابزار");
    screen.getByText("در حال اجرا");
    expect(screen.queryByText("بدون نتیجه")).toBeNull();
  });

  it("merged finished drops the running indicator", () => {
    render(
      <CharehMcpToolCall node={node()} resultContent="3" state="finished">
        {`{"a":1}`}
      </CharehMcpToolCall>,
    );
    screen.getByText("ابزار");
    expect(screen.queryByText("در حال اجرا")).toBeNull();
    expect(screen.queryByText("بدون نتیجه")).toBeNull();
  });

  it("merged aborted (no result, stream ended)", () => {
    render(
      <CharehMcpToolCall node={node()} state="aborted">
        {`{"a":1}`}
      </CharehMcpToolCall>,
    );
    screen.getByText("بدون نتیجه");
    expect(screen.queryByText("در حال اجرا")).toBeNull();
  });

  it("shows a Failed label for an errored result", () => {
    render(
      <CharehMcpToolCall
        node={node()}
        resultContent="boom"
        state="aborted"
        isError
      >
        {`{"a":1}`}
      </CharehMcpToolCall>,
    );
    screen.getByText("ابزار");
    screen.getByText("ناموفق");
    expect(screen.queryByText("بدون نتیجه")).toBeNull();
  });

  it("preserves the auto-approved badge and reason in merged mode", () => {
    render(
      <CharehMcpToolCall
        node={node({ autoApprovedReason: "matches allowlist" })}
        resultContent="3"
        state="finished"
      >
        {`{"a":1}`}
      </CharehMcpToolCall>,
    );
    screen.getByText("Auto-approved");
    screen.getByText("matches allowlist");
  });
});
