import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Switch } from "./switch";

describe("Switch", () => {
  it("keeps its thumb positioning left-to-right inside an RTL page", () => {
    render(
      <div dir="rtl">
        <Switch aria-label="Example setting" defaultChecked />
      </div>,
    );

    expect(screen.getByRole("switch").getAttribute("dir")).toBe("ltr");
  });
});
