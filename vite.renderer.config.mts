import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const ReactCompilerConfig = {};

// https://vite.dev/config/
export default defineConfig({
  define: {
    "import.meta.env.VITE_CHAREH_LEGACY_PROJECT_DETAILS": JSON.stringify(
      process.env.chareh_LEGACY_PROJECT_DETAILS ?? "",
    ),
  },
  server: {
    // Some Windows installations deny binding the IPv6 localhost address
    // (`::1`). Bind the desktop development server explicitly to IPv4.
    host: "127.0.0.1",
    // Port 5173 is reserved on this Windows host; use a fixed free port so
    // Forge's renderer and Electron agree on the development-server URL.
    port: 4173,
    strictPort: true,
    // Electron writes Chromium profile files under userData while the app is
    // running. Watching that directory makes Vite's Windows watcher race with
    // those temporary files and can crash Forge with EBUSY.
    watch: {
      ignored: [path.resolve(__dirname, "userData")],
    },
  },
  plugins: [
    react({
      babel: {
        plugins: [["babel-plugin-react-compiler", ReactCompilerConfig]],
      },
    }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "pg-schema-classifier": path.resolve(
        __dirname,
        "./packages/pg-schema-classifier/src/index.ts",
      ),
      "ts-pg-schema-diff": path.resolve(
        __dirname,
        "./packages/ts-pg-schema-diff/src/index.ts",
      ),
    },
  },
});
