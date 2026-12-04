import {
  ComponentSelectionSchema,
  type ComponentSelection,
} from "@/ipc/types/chat";
import { normalizePath } from "../../shared/normalizePath";

/** Preview messages are untrusted, including source instrumentation metadata. */
export function parseComponentSelection(
  data: unknown,
): ComponentSelection | null {
  if (
    !data ||
    typeof data !== "object" ||
    !("component" in data) ||
    !("type" in data) ||
    data.type !== "chareh-component-selected"
  )
    return null;
  const component = data.component;
  if (!component || typeof component !== "object") return null;
  if ("kind" in component && component.kind === "dom") {
    const parsed = ComponentSelectionSchema.safeParse(component);
    return parsed.success ? parsed.data : null;
  }
  if (!("id" in component) || typeof component.id !== "string") return null;
  const match = /^(.*):(\d+):(\d+)$/.exec(component.id);
  if (!match) return null;
  const relativePath = normalizePath(match[1]);
  // Source hints must never read outside the selected app.
  if (
    !relativePath ||
    /^(?:\/|[a-z]:)/i.test(relativePath) ||
    relativePath.split("/").includes("..")
  )
    return null;
  const parsed = ComponentSelectionSchema.safeParse({
    ...component,
    relativePath,
    lineNumber: Number(match[2]),
    columnNumber: Number(match[3]),
  });
  if (
    !parsed.success ||
    parsed.data.kind === "dom" ||
    !Number.isSafeInteger(parsed.data.lineNumber) ||
    parsed.data.lineNumber < 1 ||
    !Number.isSafeInteger(parsed.data.columnNumber) ||
    parsed.data.columnNumber < 0
  )
    return null;
  return parsed.data;
}
