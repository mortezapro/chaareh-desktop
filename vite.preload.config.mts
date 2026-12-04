import { defineConfig } from "vite";

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        // The sandboxed BrowserWindow loads preload.js as a single script.
        entryFileNames: "[name].js",
        inlineDynamicImports: true,
      },
    },
  },
});
