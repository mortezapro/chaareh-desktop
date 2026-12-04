import type { ParseKeys } from "i18next";

export interface Template {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  githubUrl?: string;
  githubSubdirectory?: string;
  isOfficial: boolean;
  isExperimental?: boolean;
  requiresNeon?: boolean;
}

// API Template interface from the external API
export interface ApiTemplate {
  githubOrg: string;
  githubRepo: string;
  title: string;
  description: string;
  imageUrl: string;
}

export const DEFAULT_TEMPLATE_ID = "react";

export const localTemplateTranslationKeys: Partial<
  Record<string, { title: ParseKeys<"home">; description: ParseKeys<"home"> }>
> = {
  react: {
    title: "pages.templates.local.react.title",
    description: "pages.templates.local.react.description",
  },
  express: {
    title: "pages.templates.local.express.title",
    description: "pages.templates.local.express.description",
  },
  next: {
    title: "pages.templates.local.next.title",
    description: "pages.templates.local.next.description",
  },
  "vite-react-js": {
    title: "pages.templates.local.viteReactJs.title",
    description: "pages.templates.local.viteReactJs.description",
  },
  "vite-vue-js": {
    title: "pages.templates.local.viteVueJs.title",
    description: "pages.templates.local.viteVueJs.description",
  },
};

export const DEFAULT_TEMPLATE = {
  id: "react",
  title: "React TypeScript (Vite)",
  description: "Bundled React, TypeScript and Vite starter.",
  imageUrl:
    "https://github.com/user-attachments/assets/5b700eab-b28c-498e-96de-8649b14c16d9",
  isOfficial: true,
};

// Kept as an empty compatibility set for flows that apply Neon setup to
// templates. None of the bundled templates currently require Neon.
export const NEON_TEMPLATE_IDS = new Set<string>();

export const localTemplatesData: Template[] = [
  DEFAULT_TEMPLATE,
  {
    id: "express",
    imageUrl: DEFAULT_TEMPLATE.imageUrl,
    title: "Express.js Starter",
    description: "JavaScript web server starter.",
    isOfficial: true,
  },
  {
    id: "next",
    title: "Next.js Template",
    description: "Uses Next.js, React.js, Shadcn, Tailwind and TypeScript.",
    imageUrl:
      "https://github.com/user-attachments/assets/96258e4f-abce-4910-a62a-a9dff77965f2",
    githubUrl: "https://github.com/vercel/next.js",
    githubSubdirectory: "examples/hello-world",
    isOfficial: true,
  },
  {
    id: "vite-react-js",
    title: "React JavaScript (Vite)",
    description: "Official Vite React template using JavaScript.",
    imageUrl:
      "https://github.com/user-attachments/assets/5b700eab-b28c-498e-96de-8649b14c16d9",
    githubUrl: "https://github.com/vitejs/vite",
    githubSubdirectory: "packages/create-vite/template-react",
    isOfficial: true,
  },
  {
    id: "vite-vue-js",
    title: "Vue JavaScript (Vite)",
    description: "Official Vite Vue template using JavaScript.",
    imageUrl:
      "https://github.com/user-attachments/assets/ed86f322-40bf-4fd5-81dc-3b1d8a16e12b",
    githubUrl: "https://github.com/vitejs/vite",
    githubSubdirectory: "packages/create-vite/template-vue",
    isOfficial: true,
  },
];
