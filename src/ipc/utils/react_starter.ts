/** Bundled, versioned starter. Never downloads a mutable remote template. */
export const REACT_STARTER_VERSION = 3;
export const reactStarterFiles: Record<string, string> = {
  "AI_RULES.md": `# Actual project stack
React 19, TypeScript and Vite. The only application dependencies initially installed are react and react-dom.
The entry is src/main.tsx, which renders src/App.tsx and imports src/index.css.
Tailwind, shadcn/ui, React Router and icon libraries are NOT preinstalled. Do not assume otherwise.
Use the existing CSS and components. For a simple starter layout, prefer editing App.tsx and index.css directly; do not create routing or additional page layers unless the user needs them.
Install additional dependencies only when needed by the requested behavior. Preserve existing user changes and verify the project builds.
For small layout changes, batch the relevant reads and edits; a todo list, broad project exploration and repeated file rereads are unnecessary.
Layouts must remain usable on narrow screens: below 768px, collapse or hide the sidebar by default and let the main area use the available width. Avoid horizontal overflow. Use a semantic main region.
`,
  "package.json":
    JSON.stringify(
      {
        name: "chareh-react-app",
        version: "0.0.0",
        private: true,
        type: "module",
        scripts: {
          dev: "vite --host 0.0.0.0",
          build: "tsc --noEmit && vite build",
          preview: "vite preview --host 0.0.0.0",
        },
        dependencies: { react: "19.1.1", "react-dom": "19.1.1" },
        devDependencies: {
          "@types/react": "19.1.10",
          "@types/react-dom": "19.1.9",
          "@vitejs/plugin-react": "5.0.0",
          typescript: "5.9.2",
          vite: "7.1.2",
        },
      },
      null,
      2,
    ) + "\n",
  ".gitignore": "node_modules/\ndist/\n.chareh/\n.env\n.env.*\n!.env.example\n",
  "index.html":
    '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>چاره</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>',
  "vite.config.ts":
    'import {defineConfig} from "vite";\nimport react from "@vitejs/plugin-react";\nexport default defineConfig({plugins:[react()]});\n',
  "tsconfig.json": JSON.stringify(
    {
      compilerOptions: {
        target: "ES2022",
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        module: "ESNext",
        moduleResolution: "Bundler",
        jsx: "react-jsx",
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        allowImportingTsExtensions: true,
      },
      include: ["src", "vite.config.ts"],
    },
    null,
    2,
  ),
  "src/main.tsx":
    'import {StrictMode} from "react";\nimport {createRoot} from "react-dom/client";\nimport App from "./App";\nimport "./index.css";\ncreateRoot(document.getElementById("root")!).render(<StrictMode><App/></StrictMode>);\n',
  "src/App.tsx":
    "export default function App(){return <main><h1>چاره</h1><p>اینجا نقطه شروع ایده توست.</p></main>;}\n",
  "src/index.css":
    "*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial,sans-serif;background:#fff;color:#17152d}main{min-height:100vh;display:grid;place-content:center;text-align:center;padding:24px}p{color:#73798b}\n",
};
