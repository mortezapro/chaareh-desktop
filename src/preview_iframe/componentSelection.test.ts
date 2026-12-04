import { describe, expect, it } from "vitest";
import { parseComponentSelection } from "./componentSelection";
import { ComponentSelectionSchema } from "../ipc/types/chat";
import {
  formatDomSelection,
  sourceSelections,
} from "../shared/dom_selection_context";
import { ChatTabPresentationStateSchema } from "../window_infrastructure/types";

const dom = {
  kind: "dom" as const,
  id: "dom:button",
  name: "<button>",
  selector: "html > body > button",
  tagName: "button",
  pagePath: "/",
  textContent: "Save",
};
const message = (component: unknown) => ({
  type: "chareh-component-selected",
  component,
});

describe("component selection contract", () => {
  it("accepts DOM context through chat and tab presentation contracts", () => {
    expect(parseComponentSelection(message(dom))).toEqual(dom);
    expect(ComponentSelectionSchema.parse(dom)).toEqual(dom);
    expect(
      ChatTabPresentationStateSchema.shape.selectedComponents.parse([dom]),
    ).toEqual([dom]);
    expect(sourceSelections([dom])).toEqual([]);
    expect(formatDomSelection(dom)).toContain('"textContent": "Save"');
    expect(formatDomSelection(dom)).toContain("source location unknown");
  });
  it("keeps legacy source selections compatible", () => {
    const component = parseComponentSelection(
      message({ id: "src\\Page.tsx:12:3", name: "Page" }),
    )!;
    expect(component).toMatchObject({
      relativePath: "src/Page.tsx",
      lineNumber: 12,
      columnNumber: 3,
    });
    expect(sourceSelections([dom, component])).toEqual([component]);
  });
  it.each([
    "../secret:1:1",
    "C:\\secret:1:1",
    "/secret:1:1",
    "file:1x:2",
    "file:0:1",
  ])("rejects invalid source hint %s", (id) => {
    expect(parseComponentSelection(message({ id, name: "Bad" }))).toBeNull();
  });
  it("rejects oversized and malformed DOM context", () => {
    expect(
      parseComponentSelection(message({ ...dom, selector: "x".repeat(2049) })),
    ).toBeNull();
    expect(
      parseComponentSelection(message({ ...dom, tagName: "<script>" })),
    ).toBeNull();
    expect(parseComponentSelection(null)).toBeNull();
  });
});
