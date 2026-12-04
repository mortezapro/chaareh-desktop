import home from "@/i18n/locales/en/home.json";

export function translateHomeForTest(
  key: string,
  options: Record<string, unknown> = {},
): string {
  const lookup = (path: string): unknown => {
    let value: unknown = home;
    for (const segment of path.split(".")) {
      if (typeof value !== "object" || value === null) return undefined;
      value = (value as Record<string, unknown>)[segment];
    }
    return value;
  };

  let value = lookup(key);
  if (typeof options.count === "number") {
    const pluralKey = key + "_" + (options.count === 1 ? "one" : "other");
    value = lookup(pluralKey) ?? value;
  }
  if (typeof value !== "string") return key;

  return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(options[name] ?? ""),
  );
}
