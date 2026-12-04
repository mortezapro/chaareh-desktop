# chareh-local-component-tagger

A Vite plugin that automatically adds `data-chareh-id` and `data-chareh-name` attributes to your React components. This is useful for identifying components in the DOM, for example for testing or analytics.

## Installation

```bash
npm install chareh-local-component-tagger
# or
yarn add chareh-local-component-tagger
# or
pnpm add chareh-local-component-tagger
```

## Usage

Add the plugin to your `vite.config.ts` file:

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import charehTagger from "chareh-local-component-tagger";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), charehTagger()],
});
```

The plugin will automatically add `data-chareh-id` and `data-chareh-name` to all your React components.

The `data-chareh-id` will be a unique identifier for each component instance, in the format `path/to/file.tsx:line:column`.

The `data-chareh-name` will be the name of the component.

## Testing & Publishing

Bump it to an alpha version and test in چاره app, eg. `"version": "0.0.1-alpha.0",`

Then publish it:

```sh
cd packages/chareh-local-component-tagger/ && npm run prepublishOnly && npm publish
```

Update the scaffold like this:

```sh
cd scaffold && pnpm remove chareh-local-component-tagger && pnpm add -D chareh-local-component-tagger
```

Run the E2E tests and make sure it passes.

Then, bump to a normal version, e.g. "0.1.0" and then re-publish. We'll try to match the main چاره app version where possible.
