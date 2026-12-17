import { defineConfig } from "tsup"

// The bundle ships UNMINIFIED. Never add any `minify*` option here: minified code is a Socket.dev
// supply-chain alert and the NoMinify check fails the contract on it. `dts: false` because
// declarations (with working declaration maps) are emitted by `tsc -p tsconfig.build.json` and
// shimmed into place by scripts/emit-dts-shims.mjs.
export default defineConfig([
  {
    entry: {
      index: "src/index.ts",
      http: "src/http/index.ts",
      stripe: "src/stripe/index.ts",
      fetch: "src/fetch/index.ts",
      database: "src/database/index.ts",
      conformance: "src/conformance/index.ts",
      "standard-schema": "src/standard-schema/index.ts",
      valibot: "src/valibot/index.ts",
      node: "src/node/index.ts",
      docs: "src/docs/index.ts",
      cli: "src/docs/cli.ts",
    },
    format: ["esm", "cjs"],
    platform: "node",
    target: "node20",
    dts: false,
    sourcemap: true,
    treeshake: true,
  },
  {
    // The small entry for browsers and React Native: ES2020, so a build that uses a newer syntax fails here.
    entry: { result: "src/result-entry/index.ts", tooling: "src/tooling/index.ts" },
    format: ["esm", "cjs"],
    platform: "neutral",
    target: "es2020",
    dts: false,
    sourcemap: true,
    treeshake: true,
  },
])
