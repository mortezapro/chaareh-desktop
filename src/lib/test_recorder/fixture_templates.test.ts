import { describe, expect, it } from "vitest";

import {
  generateTestUserFixtureSource,
  readFixtureMode,
} from "./fixture_templates";

describe("generateTestUserFixtureSource", () => {
  it("stamps the auth mode on the generated fixture", () => {
    expect(
      readFixtureMode(generateTestUserFixtureSource("neon-better-auth")),
    ).toBe("neon-better-auth");
  });

  it("reports a user-authored fixture as not chareh-generated", () => {
    expect(readFixtureMode(`export async function signIn() {}\n`)).toBeNull();
  });
});
