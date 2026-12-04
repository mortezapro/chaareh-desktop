import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CharehCard, CharehStateIndicator } from "./charehCardPrimitives";

describe("CharehCard", () => {
  it("lifts the card surface on hover in dark mode", () => {
    render(<CharehCard data-testid="card">Content</CharehCard>);

    const card = screen.getByTestId("card");
    expect(card.className).toContain("dark:bg-(--background-lighter)");
    expect(card.className).toContain("dark:hover:bg-muted/50");
  });
});

describe("CharehStateIndicator", () => {
  it("renders warning state with an amber indicator", () => {
    const { container } = render(
      <CharehStateIndicator state="warning" warningLabel="Needs attention" />,
    );

    expect(screen.getByText("Needs attention")).toBeTruthy();
    expect(container.querySelector(".text-amber-600")).toBeTruthy();
  });
});
