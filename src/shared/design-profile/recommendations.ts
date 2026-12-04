import type { ProjectDesignProfile } from "./schema";

export type RecommendationInput = {
  projectType?: string;
  description?: string;
  templateId?: string;
  platform?: "mobile" | "desktop" | "responsive";
  dataIntensity?: "low" | "medium" | "high";
  formIntensity?: "low" | "medium" | "high";
  users?: string;
  workflow?: string;
};

export type DesignRecommendation = {
  designSystemId: string;
  reasonFa: string;
  profile: ProjectDesignProfile;
  isCharehPick: boolean;
};

const mappings: {
  words: string[];
  ids: string[];
  reason: string;
  personality: ProjectDesignProfile["personality"];
}[] = [
  {
    words: ["admin", "مدیریت", "پنل"],
    ids: ["ant-design", "carbon", "fluent-2"],
    reason: "برای پنل‌های مدیریتی، فرم‌ها و جدول‌های پرتعداد مناسب است.",
    personality: "enterprise",
  },
  {
    words: ["crm", "مشتری", "فروش"],
    ids: ["lightning", "fluent-2", "carbon"],
    reason: "برای رکوردهای مشتری و گردش کار فروش طراحی شده است.",
    personality: "enterprise",
  },
  {
    words: ["developer", "توسعه", "کد"],
    ids: ["primer", "carbon", "fluent-2"],
    reason: "برای ابزارهای فنی و نمایش داده‌های توسعه‌دهندگان خوانا است.",
    personality: "developer",
  },
  {
    words: ["design", "طراحی", "creative"],
    ids: ["adobe-spectrum", "material-3"],
    reason: "برای ابزارهای خلاقانه و کنترل‌های دقیق انتخاب مناسبی است.",
    personality: "bold",
  },
  {
    words: ["project", "پروژه", "workflow"],
    ids: ["atlassian", "fluent-2", "ant-design"],
    reason: "برای کار تیمی، ناوبری و گردش کار چندمرحله‌ای مناسب است.",
    personality: "friendly",
  },
  {
    words: ["enterprise", "سازمانی", "analytics", "تحلیل"],
    ids: ["carbon", "fluent-2", "ant-design"],
    reason: "برای محیط‌های سازمانی و نمایش متراکم داده بهینه است.",
    personality: "enterprise",
  },
  {
    words: ["store", "فروشگاه", "shop"],
    ids: ["material-3", "ant-design", "fluent-2"],
    reason: "برای تجربه خرید واکنش‌گرا و مسیرهای اقدام روشن مناسب است.",
    personality: "friendly",
  },
];

export function recommendDesignProfiles(
  input: RecommendationInput,
): DesignRecommendation[] {
  const haystack = Object.values(input)
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase("fa");
  const projectType = input.projectType?.toLocaleLowerCase("fa") ?? "";
  const match =
    input.platform === "mobile"
      ? {
          ids: ["material-3", "apple-hig"],
          reason: "برای کنترل‌های لمسی و صفحه‌های کوچک مناسب است.",
          personality: "friendly" as const,
        }
      : (mappings.find((candidate) =>
          candidate.words.some((word) => projectType.includes(word)),
        ) ??
        mappings.find((candidate) =>
          candidate.words.some((word) => haystack.includes(word)),
        ) ??
        mappings[0]);
  return match.ids.slice(0, 3).map((designSystemId, index) => ({
    designSystemId,
    reasonFa:
      index === 0
        ? match.reason
        : "گزینه جایگزین سازگار با نیازهای این پروژه است.",
    isCharehPick: index === 0,
    profile: {
      schemaVersion: 1,
      designSystemId,
      designSystemVersion: "1",
      appearance: "system",
      personality: match.personality,
      fidelity: "balanced",
      influenceIds: [],
      customThemeId: null,
    },
  }));
}
