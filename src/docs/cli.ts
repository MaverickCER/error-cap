#!/usr/bin/env node
import { runCli } from "./run.js"

runCli(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (failed: unknown) => {
    console.error(failed instanceof Error ? failed.message : String(failed))
    process.exitCode = 1
  },
)
