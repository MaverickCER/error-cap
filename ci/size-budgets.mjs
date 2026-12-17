// Read by `internal-package-contract tool size`: one budget per entry point, in gzip bytes.
// The files are self-contained bundles from tsup.size.config.ts, so each budget is what that import
// costs on its own, including code it shares with other entry points. Unminified.
export default [
  { label: "core", file: "reports/size/index.js", maxGzipBytes: 54 * 1024 },
  { label: "result", file: "reports/size/result.js", maxGzipBytes: 35 * 1024 },
  { label: "http", file: "reports/size/http.js", maxGzipBytes: 44 * 1024 },
  { label: "stripe", file: "reports/size/stripe.js", maxGzipBytes: 9 * 1024 },
  { label: "fetch", file: "reports/size/fetch.js", maxGzipBytes: 38 * 1024 },
  { label: "conformance", file: "reports/size/conformance.js", maxGzipBytes: 40 * 1024 },
  { label: "database", file: "reports/size/database.js", maxGzipBytes: 8 * 1024 },
  { label: "standard-schema", file: "reports/size/standard-schema.js", maxGzipBytes: 37 * 1024 },
  { label: "valibot", file: "reports/size/valibot.js", maxGzipBytes: 38 * 1024 },
  { label: "tooling", file: "reports/size/tooling.js", maxGzipBytes: 9 * 1024 },
  { label: "node", file: "reports/size/node.js", maxGzipBytes: 20 * 1024 },
  { label: "docs", file: "reports/size/docs.js", maxGzipBytes: 39 * 1024 },
]
