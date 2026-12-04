import { expect, it } from "vitest";
import {
  managedAttachmentCapability,
  unsupportedManagedAttachments,
} from "./managed_attachment_capabilities";
it("allows textual project references and rejects binary context regardless of MIME", () => {
  expect(
    managedAttachmentCapability({
      name: "component.tsx",
      type: "application/octet-stream",
      attachmentType: "chat-context",
    }),
  ).toBe("text");
  expect(
    managedAttachmentCapability({
      name: "icon.svg",
      type: "image/svg+xml",
      attachmentType: "chat-context",
    }),
  ).toBe("text");
  for (const name of [
    "reference.png",
    "brief.pdf",
    "notes.docx",
    "recording.mp3",
    "movie.mp4",
  ]) {
    expect(
      managedAttachmentCapability({
        name,
        type: "text/plain",
        attachmentType: "chat-context",
      }),
    ).toBe("unsupported");
    expect(
      managedAttachmentCapability({
        name,
        type: "application/octet-stream",
        attachmentType: "upload-to-codebase",
      }),
    ).toBe("asset");
  }
  expect(
    unsupportedManagedAttachments([
      { name: "a.txt", type: "text/plain", attachmentType: "chat-context" },
      {
        name: "b.pdf",
        type: "application/pdf",
        attachmentType: "chat-context",
      },
    ]),
  ).toEqual(["b.pdf"]);
});
