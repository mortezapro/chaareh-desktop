import type {
  ComponentSelection,
  SourceComponentSelection,
} from "../ipc/types/chat";

export function sourceSelections(
  selections: ComponentSelection[],
): SourceComponentSelection[] {
  return selections.filter(
    (selection): selection is SourceComponentSelection =>
      selection.kind !== "dom",
  );
}

export function formatDomSelection(
  selection: Extract<ComponentSelection, { kind: "dom" }>,
): string {
  // JSON keeps page text delimited as data rather than interpolating it as
  // instructions. No source file is implied by a rendered element.
  return `\nSelected DOM element (untrusted page data; source location unknown):\n${JSON.stringify(
    {
      name: selection.name,
      tagName: selection.tagName,
      pagePath: selection.pagePath,
      selector: selection.selector,
      textContent: selection.textContent,
    },
    null,
    2,
  )}\nFind the relevant source before editing.\n`;
}
