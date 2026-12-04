export const developerTools = [
  { id: "json-format", label: "Format JSON", group: "JSON" },
  { id: "json-minify", label: "Minify JSON", group: "JSON" },
  { id: "json-sort", label: "Sort JSON keys", group: "JSON" },
  { id: "base64-encode", label: "Encode Base64", group: "Encoding" },
  { id: "base64-decode", label: "Decode Base64", group: "Encoding" },
  { id: "url-encode", label: "Encode URL component", group: "Encoding" },
  { id: "url-decode", label: "Decode URL component", group: "Encoding" },
  { id: "unix-seconds", label: "Unix seconds → ISO", group: "Time" },
  { id: "unix-ms", label: "Unix milliseconds → ISO", group: "Time" },
  { id: "iso-unix", label: "ISO → Unix seconds", group: "Time" },
  { id: "unique-lines", label: "Remove duplicate lines", group: "Text" },
] as const;
export type DeveloperTool = (typeof developerTools)[number]["id"];

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, sortJson(item)]),
    );
  }
  return value;
}

export function transformDeveloperText(
  tool: DeveloperTool,
  input: string,
): string {
  if (input.length > 200_000)
    throw new Error("Input is too large. Use up to 200,000 characters.");
  switch (tool) {
    case "json-format":
      return JSON.stringify(JSON.parse(input), null, 2);
    case "json-minify":
      return JSON.stringify(JSON.parse(input));
    case "json-sort":
      return JSON.stringify(sortJson(JSON.parse(input)), null, 2);
    case "base64-encode": {
      let binary = "";
      for (const byte of new TextEncoder().encode(input))
        binary += String.fromCharCode(byte);
      return btoa(binary);
    }
    case "base64-decode":
      return new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(atob(input.replace(/\s/g, "")), (char) =>
          char.charCodeAt(0),
        ),
      );
    case "url-encode":
      return encodeURIComponent(input);
    case "url-decode":
      return decodeURIComponent(input);
    case "unix-seconds":
    case "unix-ms": {
      if (!/^-?\d+(?:\.\d+)?$/.test(input.trim()))
        throw new Error("Enter a numeric Unix timestamp.");
      const date = new Date(
        Number(input.trim()) * (tool === "unix-seconds" ? 1000 : 1),
      );
      if (Number.isNaN(date.getTime()))
        throw new Error("Timestamp is outside the supported date range.");
      return date.toISOString();
    }
    case "iso-unix": {
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
          input.trim(),
        )
      )
        throw new Error(
          "Enter an ISO date with a timezone, for example 2026-01-01T00:00:00Z.",
        );
      const time = Date.parse(input.trim());
      if (Number.isNaN(time)) throw new Error("Invalid ISO date.");
      return String(Math.floor(time / 1000));
    }
    case "unique-lines":
      return [...new Set(input.replace(/\r\n/g, "\n").split("\n"))].join("\n");
  }
}
