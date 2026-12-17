#!/usr/bin/env node
// Writes thin re-export shims for the .d.ts/.d.cts files tsup does not generate. Real per-file
// declarations (with working declaration maps) are emitted by `tsc -p tsconfig.build.json` into
// dist/.dts/, mirroring src/; this script points each package.json `exports` entry's filename at
// the right file inside that tree. Add an entry here for every new entry point.

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const ENTRIES = [
  { name: "index", dtsPath: "./.dts/index.js" },
  { name: "result", dtsPath: "./.dts/result-entry/index.js" },
  { name: "http", dtsPath: "./.dts/http/index.js" },
  { name: "stripe", dtsPath: "./.dts/stripe/index.js" },
  { name: "fetch", dtsPath: "./.dts/fetch/index.js" },
  { name: "database", dtsPath: "./.dts/database/index.js" },
  { name: "conformance", dtsPath: "./.dts/conformance/index.js" },
  { name: "standard-schema", dtsPath: "./.dts/standard-schema/index.js" },
  { name: "valibot", dtsPath: "./.dts/valibot/index.js" },
  { name: "tooling", dtsPath: "./.dts/tooling/index.js" },
  { name: "node", dtsPath: "./.dts/node/index.js" },
  { name: "docs", dtsPath: "./.dts/docs/index.js" },
]

// A `.d.cts` file must reference only `.d.cts` files, and a `.d.ts` file only `.d.ts` files: a CommonJS consumer
// that reaches a `.d.ts` file of an ES module package gets TS1479. So the CommonJS declarations are a copy of the
// tree with each relative specifier written as `.cjs` and each file named `.d.cts`.
const esmTree = path.join(root, "dist", ".dts")
const cjsTree = path.join(root, "dist", ".dts-cjs")

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

for (const file of walk(esmTree).filter((f) => f.endsWith(".d.ts"))) {
  const target = path.join(cjsTree, path.relative(esmTree, file)).replace(/\.d\.ts$/, ".d.cts")
  const text = readFileSync(file, "utf8")
    .replace(/(from\s*["']\.[^"']*)\.js(["'])/g, "$1.cjs$2")
    .replace(/(import\(\s*["']\.[^"']*)\.js(["']\s*\))/g, "$1.cjs$2")
    .replace(/\/\/# sourceMappingURL=.*$/m, "")
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, text, "utf8")
}

for (const { name, dtsPath } of ENTRIES) {
  const targetPath = path.join(root, "dist", name)
  mkdirSync(path.dirname(targetPath), { recursive: true })
  writeFileSync(`${targetPath}.d.ts`, `export * from "${dtsPath}";\n`, "utf8")
  writeFileSync(
    `${targetPath}.d.cts`,
    `export * from "${dtsPath.replace("/.dts/", "/.dts-cjs/").replace(/\.js$/, ".cjs")}";\n`,
    "utf8",
  )
  console.log(`[dts-shims] wrote dist/${name}.d.ts and dist/${name}.d.cts -> ${dtsPath}`)
}
