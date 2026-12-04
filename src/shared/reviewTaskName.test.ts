import { describe, expect, it } from "vitest";
import { localizedReviewTaskName, reviewTaskName } from "./reviewTaskName";

describe("Persian review task names", () => {
  it("formats new names and old persisted titles in Persian", () => {
    expect(reviewTaskName(8)).toBe("بررسی تغییرات ۸ فایل");
    expect(localizedReviewTaskName("Review 8 changed files")).toBe(
      "بررسی تغییرات ۸ فایل",
    );
    expect(localizedReviewTaskName("Review 1 changed file")).toBe(
      "بررسی تغییرات ۱ فایل",
    );
  });
  it("keeps custom task names unchanged", () => {
    expect(localizedReviewTaskName("بررسی فرم ورود")).toBe("بررسی فرم ورود");
    expect(localizedReviewTaskName("Find auth flow")).toBe("Find auth flow");
  });
});
