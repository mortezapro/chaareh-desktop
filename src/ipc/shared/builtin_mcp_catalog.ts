import type { McpCatalogEntry } from "@/ipc/types/mcp_catalog";

export const AZURE_DEVOPS_CATALOG_SLUG = "azure-devops-server";
export const AZURE_DEVOPS_BUILTIN_COMMAND = "builtin";
export const AZURE_DEVOPS_DISPLAY_NAME = "آژور دوآپس سازمانی";

export const BUILTIN_MCP_CATALOG_ENTRIES: McpCatalogEntry[] = [
  {
    slug: AZURE_DEVOPS_CATALOG_SLUG,
    name: AZURE_DEVOPS_DISPLAY_NAME,
    description:
      "مدیریت بردها، اسپرینت‌ها، تیم‌ها و آیتم‌های کاری سازمان از همین دستگاه.",
    category: "ابزارهای توسعه",
    featured: true,
    transport: "stdio",
    command: AZURE_DEVOPS_BUILTIN_COMMAND,
    args: [AZURE_DEVOPS_CATALOG_SLUG],
    env: {
      AZURE_DEVOPS_API_VERSION: "7.0",
    },
    inputs: [
      {
        kind: "env",
        name: "AZURE_DEVOPS_SERVER_URL",
        label: "نشانی مجموعه آژور دوآپس",
        secret: false,
      },
      {
        kind: "env",
        name: "AZURE_DEVOPS_PAT",
        label: "توکن دسترسی شخصی",
        secret: true,
      },
      {
        kind: "env",
        name: "AZURE_DEVOPS_API_VERSION",
        label: "نسخه رابط برنامه‌نویسی (پیش‌فرض ۷٫۰)",
        required: false,
        secret: false,
      },
      {
        kind: "env",
        name: "AZURE_DEVOPS_DEFAULT_PROJECT",
        label: "پروژه پیش‌فرض (اختیاری)",
        required: false,
        secret: false,
      },
      {
        kind: "env",
        name: "AZURE_DEVOPS_DEFAULT_TEAM",
        label: "تیم پیش‌فرض (اختیاری)",
        required: false,
        secret: false,
      },
    ],
  },
];

export function mergeBuiltinMcpCatalog(
  remoteEntries: McpCatalogEntry[],
): McpCatalogEntry[] {
  const builtinSlugs = new Set(BUILTIN_MCP_CATALOG_ENTRIES.map((e) => e.slug));
  return [
    ...BUILTIN_MCP_CATALOG_ENTRIES,
    ...remoteEntries.filter((entry) => !builtinSlugs.has(entry.slug)),
  ];
}
