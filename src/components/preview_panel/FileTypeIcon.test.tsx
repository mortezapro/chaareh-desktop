import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FileTypeIcon, getFileIconType } from "./FileTypeIcon";

describe("file type icons", () => {
  it.each([
    ["views/home.blade.php", "blade"],
    ["C:\\app\\App.TSX", "tsx"],
    ["src/App.vue", "vue"],
    [".env.local", "config"],
    ["Dockerfile", "config"],
    ["README", "file"],
    ["app.py", "py"],
  ])("recognizes %s", (path, type) => expect(getFileIconType(path)).toBe(type));

  it("renders distinct decorative file badges and a fallback", () => {
    const { container } = render(
      <div>
        {[
          "a.html",
          "a.php",
          "a.blade.php",
          "a.js",
          "a.jsx",
          "a.vue",
          "a.py",
          "unknown.xyz",
        ].map((path) => (
          <FileTypeIcon key={path} path={path} />
        ))}
      </div>,
    );
    const icons = container.querySelectorAll("svg");
    expect(icons).toHaveLength(8);
    expect(
      new Set([...icons].map((icon) => icon.getAttribute("data-file-type")))
        .size,
    ).toBe(8);
    for (const icon of icons)
      expect(icon.getAttribute("aria-hidden")).toBe("true");
  });
});
