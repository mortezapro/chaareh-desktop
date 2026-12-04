import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DeveloperToolbox } from "./DeveloperToolbox";

describe("DeveloperToolbox", () => {
  it("reports invalid JSON and clears stale output when input changes", () => {
    render(<DeveloperToolbox open onOpenChange={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: "Tool input" });
    fireEvent.change(input, { target: { value: '{"a":1}' } });
    fireEvent.click(screen.getByRole("button", { name: "Run tool" }));
    expect(
      (
        screen.getByRole("textbox", {
          name: "Tool output",
        }) as HTMLTextAreaElement
      ).value,
    ).toContain('"a": 1');
    fireEvent.change(input, { target: { value: "bad json" } });
    expect(
      (
        screen.getByRole("textbox", {
          name: "Tool output",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Run tool" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Copy output" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
  it("chains transformations in the scratchpad", () => {
    render(<DeveloperToolbox open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Encode Base64" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Tool input" }), {
      target: { value: "Hello" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run tool" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Use output as input" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Decode Base64" }));
    fireEvent.click(screen.getByRole("button", { name: "Run tool" }));
    expect(
      (
        screen.getByRole("textbox", {
          name: "Tool output",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("Hello");
  });
});
