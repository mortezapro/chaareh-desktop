import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Leaf = [path: string, value: string];

function getLeaves(value: unknown, path = ""): Leaf[] {
  if (typeof value === "string") return [[path, value]];

  return Object.entries(value as Record<string, unknown>).flatMap(
    ([key, child]) => getLeaves(child, path ? `${path}.${key}` : key),
  );
}

function readLocale(language: string, namespace: string) {
  return JSON.parse(
    readFileSync(
      resolve(process.cwd(), `src/i18n/locales/${language}/${namespace}.json`),
      "utf8",
    ),
  ) as unknown;
}

describe("Persian locale", () => {
  it("has every UI key and preserves interpolation tokens", () => {
    for (const namespace of ["common", "settings", "chat", "home", "errors"]) {
      const english = Object.fromEntries(
        getLeaves(readLocale("en", namespace)),
      );
      const persian = Object.fromEntries(
        getLeaves(readLocale("fa", namespace)),
      );

      expect(Object.keys(persian).sort()).toEqual(Object.keys(english).sort());

      for (const [key, englishValue] of Object.entries(english)) {
        const persianValue = persian[key];
        expect(persianValue).toBeTruthy();
        expect(persianValue.match(/\{\{[^}]+\}\}/g)?.sort()).toEqual(
          englishValue.match(/\{\{[^}]+\}\}/g)?.sort(),
        );
      }
    }
  });

  it("does not contain common UTF-8 mojibake markers", () => {
    for (const namespace of ["common", "settings", "chat", "home", "errors"]) {
      const source = readFileSync(
        resolve(process.cwd(), `src/i18n/locales/fa/${namespace}.json`),
        "utf8",
      );

      expect(source).not.toMatch(/[ÃÂØÙÛÚ]|â€|ï»¿/);
    }
  });
});
