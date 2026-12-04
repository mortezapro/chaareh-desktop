/**
 * Templates for the generated `e2e-tests/fixtures/test-user.ts` sign-in helper.
 * Auth-gated specs call `await signIn(page)` instead of driving the login UI;
 * the helper reads the isolated-session credentials چاره injects into the run.
 */

export type RecorderAuthMode = "none" | "neon-better-auth";

/**
 * Marker stamped into a generated fixture, naming its auth mode. How the writer
 * tells "mine, for this backend" from "mine, for the other one" from "the
 * user's own" when the app's auth setup changes.
 */
export function fixtureMarker(mode: Exclude<RecorderAuthMode, "none">): string {
  return `// chareh-generated-fixture: ${mode}`;
}

/** The auth mode a fixture declares, or null when it isn't chareh-generated. */
export function readFixtureMode(
  source: string,
): Exclude<RecorderAuthMode, "none"> | null {
  for (const mode of ["neon-better-auth"] as const) {
    if (source.includes(fixtureMarker(mode))) return mode;
  }
  return null;
}

// Written as arrays of plain double-quoted lines so the emitted source can
// contain backticks and ${...} verbatim without escaping.
const NEON_BETTER_AUTH_FIXTURE: string[] = [
  `import { expect, type Page } from "@playwright/test";`,
  ``,
  `/**`,
  ` * Sign in the chareh-provisioned test user by driving the app's own Better Auth`,
  ` * endpoint from the page itself, so Chromium accepts the HttpOnly session`,
  ` * cookie exactly as it does for an interactive sign-in.`,
  ` *`,
  ` * چاره provisions an isolated user per test run and injects its credentials`,
  ` * via chareh_TEST_USER_EMAIL / chareh_TEST_USER_PASSWORD.`,
  ` */`,
  `export async function signIn(page: Page): Promise<void> {`,
  `  const email = process.env.chareh_TEST_USER_EMAIL;`,
  `  const password = process.env.chareh_TEST_USER_PASSWORD;`,
  `  if (!email || !password) {`,
  `    throw new Error(`,
  `      "chareh_TEST_USER_EMAIL / chareh_TEST_USER_PASSWORD are not set. Run this test from چاره's Tests panel so an isolated user is provisioned.",`,
  `    );`,
  `  }`,
  `  const origin = new URL(`,
  `    process.env.chareh_TEST_BASE_URL || "http://localhost:32100",`,
  `  ).origin;`,
  `  if (page.url() === "about:blank" || new URL(page.url()).origin !== origin) {`,
  `    await page.goto(origin);`,
  `  }`,
  `  const result = await page.evaluate(`,
  `    async ({ email, password }) => {`,
  `      const response = await fetch("/api/auth/sign-in/email", {`,
  `        method: "POST",`,
  `        headers: { "Content-Type": "application/json" },`,
  `        credentials: "include",`,
  `        body: JSON.stringify({ email, password }),`,
  `      });`,
  `      return { ok: response.ok, status: response.status };`,
  `    },`,
  `    { email, password },`,
  `  );`,
  `  expect(`,
  `    result.ok,`,
  "    `Better Auth sign-in failed (${result.status})`,",
  `  ).toBeTruthy();`,
  `}`,
  ``,
];

/** Generate the `e2e-tests/fixtures/test-user.ts` source for the given auth mode. */
export function generateTestUserFixtureSource(
  mode: Exclude<RecorderAuthMode, "none">,
): string {
  const body = NEON_BETTER_AUTH_FIXTURE;
  return [fixtureMarker(mode), ...body].join("\n");
}
