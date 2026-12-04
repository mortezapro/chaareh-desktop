import { expect } from "@playwright/test";
import { test } from "./helpers/test_helper";

test("community template selection requires consent and persists acceptance", async ({
  po,
  electronApp,
}) => {
  // Stub the catalog at the trusted production origin; retain API destination checks.
  await electronApp.evaluate(() => {
    const endpoint = "https://api.chaareh.com/v1/e2e-template-catalog";
    process.env.chareh_TEMPLATES_API_URL = endpoint;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (input, init) =>
      String(input) === endpoint
        ? Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  githubOrg: "testuser",
                  githubRepo: "community-template",
                  title: "Angular",
                  description: "Local community template fixture",
                  imageUrl:
                    "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
                },
              ]),
              { status: 200, headers: { "content-type": "application/json" } },
            ),
          )
        : originalFetch(input, init);
  });
  await po.navigation.goToTemplatesTab();
  const card = po.page.getByRole("heading", { name: "Angular", exact: true });
  const before = po.settings.recordSettings();
  await card.evaluate((el) => (el as HTMLElement).click());
  const consent = po.page.getByRole("alertdialog");
  await expect(consent).toBeVisible();
  await consent
    .getByRole("button", { name: "لغو کنید", exact: true })
    .press("Enter");
  expect(po.settings.recordSettings().selectedTemplateId).toBe(
    before.selectedTemplateId,
  );
  expect(po.settings.recordSettings().acceptedCommunityCode).toBe(
    before.acceptedCommunityCode,
  );
  await card.evaluate((el) => (el as HTMLElement).click());
  await consent
    .getByRole("button", { name: "قبول کنید", exact: true })
    .press("Enter");
  await expect
    .poll(() => po.settings.recordSettings().selectedTemplateId)
    .toBe("testuser/community-template");
  await expect
    .poll(() => po.settings.recordSettings().acceptedCommunityCode)
    .toBe(true);
});
