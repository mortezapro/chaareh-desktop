import { themesData } from "../themes";

export type DesignSystemPreview = {
  accent: string;
  surface: string;
  foreground: string;
  radius: "subtle" | "medium" | "rounded";
  density: "compact" | "comfortable" | "spacious";
  platforms: ("mobile" | "desktop")[];
};

export type DesignSystemCatalogItem = {
  id: string;
  version: string;
  name: string;
  nameFa: string;
  descriptionFa: string;
  recommendedFor: string[];
  strengthsFa: string[];
  prompt: string;
  preview: DesignSystemPreview;
};

const legacyPrompts = new Map(
  themesData.map((theme) => [theme.id, theme.prompt]),
);
const item = (
  value: Omit<DesignSystemCatalogItem, "version" | "prompt">,
): DesignSystemCatalogItem => ({
  ...value,
  version: "1",
  prompt: legacyPrompts.get(value.id) ?? "",
});

export const designSystemCatalog: DesignSystemCatalogItem[] = [
  item({
    id: "default",
    name: "Chareh",
    nameFa: "چاره",
    descriptionFa: "سبکی متعادل و منعطف برای محصولات عمومی",
    recommendedFor: ["general", "storefront"],
    strengthsFa: ["انعطاف‌پذیری", "خوانایی"],
    preview: {
      accent: "#7c3aed",
      surface: "#fafafa",
      foreground: "#18181b",
      radius: "rounded",
      density: "comfortable",
      platforms: ["mobile", "desktop"],
    },
  }),
  item({
    id: "material-3",
    name: "Material Design 3",
    nameFa: "Material Design 3",
    descriptionFa: "مناسب اپلیکیشن‌های موبایل و تجربه‌های چندسکویی",
    recommendedFor: ["mobile", "storefront"],
    strengthsFa: ["دسترس‌پذیری", "رنگ‌های معنایی"],
    preview: {
      accent: "#6750a4",
      surface: "#fffbfe",
      foreground: "#1d1b20",
      radius: "rounded",
      density: "comfortable",
      platforms: ["mobile", "desktop"],
    },
  }),
  item({
    id: "fluent-2",
    name: "Fluent 2",
    nameFa: "Fluent 2",
    descriptionFa: "مناسب ابزارهای بهره‌وری و محیط‌های سازمانی",
    recommendedFor: ["enterprise", "crm", "project-management"],
    strengthsFa: ["بهره‌وری", "کنترل‌های کاربردی"],
    preview: {
      accent: "#0f6cbd",
      surface: "#fafafa",
      foreground: "#242424",
      radius: "medium",
      density: "compact",
      platforms: ["desktop"],
    },
  }),
  item({
    id: "apple-hig",
    name: "Apple HIG",
    nameFa: "Apple HIG",
    descriptionFa: "مناسب محصولات اپل و تجربه‌های موبایل مینیمال",
    recommendedFor: ["apple", "mobile"],
    strengthsFa: ["وضوح", "تعامل طبیعی"],
    preview: {
      accent: "#007aff",
      surface: "#f5f5f7",
      foreground: "#1d1d1f",
      radius: "rounded",
      density: "comfortable",
      platforms: ["mobile", "desktop"],
    },
  }),
  item({
    id: "carbon",
    name: "IBM Carbon",
    nameFa: "IBM Carbon",
    descriptionFa: "مناسب سامانه‌های سازمانی و داده‌محور",
    recommendedFor: ["dashboard", "enterprise", "analytics"],
    strengthsFa: ["نمایش داده", "تراکم بالا"],
    preview: {
      accent: "#0f62fe",
      surface: "#f4f4f4",
      foreground: "#161616",
      radius: "subtle",
      density: "compact",
      platforms: ["desktop"],
    },
  }),
  item({
    id: "ant-design",
    name: "Ant Design",
    nameFa: "Ant Design",
    descriptionFa: "مناسب پنل‌های مدیریت و فرم‌های پرتعداد",
    recommendedFor: ["admin", "dashboard", "storefront"],
    strengthsFa: ["فرم‌ها", "جدول‌ها"],
    preview: {
      accent: "#1677ff",
      surface: "#f5f5f5",
      foreground: "#1f1f1f",
      radius: "medium",
      density: "compact",
      platforms: ["desktop"],
    },
  }),
  item({
    id: "atlassian",
    name: "Atlassian Design System",
    nameFa: "Atlassian Design System",
    descriptionFa: "مناسب مدیریت پروژه و گردش کار تیمی",
    recommendedFor: ["project-management", "workflow"],
    strengthsFa: ["ناوبری", "گردش کار"],
    preview: {
      accent: "#0c66e4",
      surface: "#f7f8f9",
      foreground: "#172b4d",
      radius: "medium",
      density: "compact",
      platforms: ["desktop"],
    },
  }),
  item({
    id: "lightning",
    name: "Salesforce Lightning",
    nameFa: "Salesforce Lightning",
    descriptionFa: "مناسب CRM و صفحات رکوردهای تجاری",
    recommendedFor: ["crm", "enterprise"],
    strengthsFa: ["رکوردها", "فرایندهای فروش"],
    preview: {
      accent: "#0176d3",
      surface: "#f3f3f3",
      foreground: "#181818",
      radius: "medium",
      density: "compact",
      platforms: ["desktop"],
    },
  }),
  item({
    id: "adobe-spectrum",
    name: "Adobe Spectrum",
    nameFa: "Adobe Spectrum",
    descriptionFa: "مناسب ابزارهای طراحی و محصولات خلاقانه",
    recommendedFor: ["design-tool", "creative"],
    strengthsFa: ["ابزارهای خلاقانه", "تعامل دقیق"],
    preview: {
      accent: "#1473e6",
      surface: "#f8f8f8",
      foreground: "#2c2c2c",
      radius: "medium",
      density: "comfortable",
      platforms: ["desktop"],
    },
  }),
  item({
    id: "primer",
    name: "Primer",
    nameFa: "Primer",
    descriptionFa: "مناسب ابزارهای توسعه‌دهندگان و محصولات فنی",
    recommendedFor: ["developer-tool", "analytics"],
    strengthsFa: ["نمایش کد", "جدول‌های فنی"],
    preview: {
      accent: "#0969da",
      surface: "#f6f8fa",
      foreground: "#1f2328",
      radius: "medium",
      density: "compact",
      platforms: ["desktop"],
    },
  }),
];

export function getDesignSystem(id: string | null, version = "1") {
  return (
    designSystemCatalog.find(
      (entry) => entry.id === id && entry.version === version,
    ) ?? null
  );
}
