import { builtinModules } from "node:module";
import { defineConfig } from "vite";
export default defineConfig({
  build: {
    lib: {
      entry: "src/project_database/sqlite_worker.ts",
      fileName: "sqlite_worker",
      formats: ["cjs"],
    },
    rollupOptions: {
      external: [
        ...builtinModules,
        ...builtinModules.map((name) => `node:${name}`),
        "better-sqlite3",
      ],
    },
  },
});
