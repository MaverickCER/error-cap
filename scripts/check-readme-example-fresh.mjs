#!/usr/bin/env node
// Fails when README.md's "See it run" output no longer matches a run of examples/refund/demo.mjs.
// It builds its own copy of the library, so it does not depend on dist/ or on the order of checks.

import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "tsup"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const command = "$ node examples/refund/demo.mjs"
const work = mkdtempSync(path.join(tmpdir(), "error-cap-readme-"))

try {
  await build({
    entry: { index: path.join(root, "src/index.ts") },
    outDir: work,
    format: ["esm"],
    splitting: false,
    dts: false,
    silent: true,
    config: false,
  })
  const demo = readFileSync(path.join(root, "examples/refund/demo.mjs"), "utf8")
  writeFileSync(
    path.join(work, "demo.mjs"),
    demo.replace('from "@maverickcer/error-cap"', 'from "./index.js"'),
  )
  writeFileSync(path.join(work, "package.json"), '{ "type": "module" }')
  const actual = execFileSync(process.execPath, [path.join(work, "demo.mjs")], { encoding: "utf8" })
  const readme = readFileSync(path.join(root, "README.md"), "utf8").replaceAll("\r\n", "\n")
  const block = readme.split(`\`\`\`text\n${command}\n`)[1]?.split("\n```")[0]
  if (block?.trim() !== actual.trim()) {
    process.stderr.write(
      `README.md's "See it run" block is out of date. Paste this under "${command}":\n${actual}`,
    )
    process.exitCode = 1
  } else {
    process.stdout.write("README example is fresh.\n")
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
