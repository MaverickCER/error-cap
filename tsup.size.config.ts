import { defineConfig } from "tsup"

// Builds each entry point as one self-contained file for the size budgets in ci/size-budgets.mjs.
// The published build shares chunks between entries, so a published entry file alone understates its cost.
export default defineConfig({
  entry: {
    index: "src/index.ts",
    result: "src/result-entry/index.ts",
    http: "src/http/index.ts",
    stripe: "src/stripe/index.ts",
    fetch: "src/fetch/index.ts",
    database: "src/database/index.ts",
    conformance: "src/conformance/index.ts",
    "standard-schema": "src/standard-schema/index.ts",
    valibot: "src/valibot/index.ts",
    tooling: "src/tooling/index.ts",
    node: "src/node/index.ts",
    docs: "src/docs/index.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "reports/size",
  splitting: false,
  treeshake: true,
  dts: false,
  clean: true,
  silent: true,
})
