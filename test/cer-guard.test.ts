import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import * as root from "../src/index.js"
import * as result from "../src/result-entry/index.js"
import * as http from "../src/http/index.js"
import * as stripe from "../src/stripe/index.js"
import * as fetchEntry from "../src/fetch/index.js"
import * as conformance from "../src/conformance/index.js"
import * as database from "../src/database/index.js"
import * as standardSchema from "../src/standard-schema/index.js"
import * as valibot from "../src/valibot/index.js"
import * as tooling from "../src/tooling/index.js"
import * as node from "../src/node/index.js"
import * as docs from "../src/docs/index.js"

const cer = readFileSync(new URL("../specs/cer.md", import.meta.url), "utf8")
const entries: Record<string, object> = {
  ".": root,
  "./result": result,
  "./http": http,
  "./stripe": stripe,
  "./fetch": fetchEntry,
  "./database": database,
  "./conformance": conformance,
  "./standard-schema": standardSchema,
  "./valibot": valibot,
  "./tooling": tooling,
  "./node": node,
  "./docs": docs,
}

/** The text of the two tables that carry one row per export or per module. */
function section(title: string): string[] {
  const start = cer.indexOf(`\n## ${title}\n`)
  expect(start, `specs/cer.md has a "${title}" section`).toBeGreaterThan(-1)
  const next = cer.indexOf("\n## ", start + 5)
  const body = cer.slice(start, next === -1 ? undefined : next)
  return body
    .split("\n")
    .filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l))
    .slice(1)
}

describe("specs/cer.md covers every export and module", () => {
  const exportRows = section("Per export")
  const moduleRows = section("Per module")

  it("names every exported value in a row of the per-export table", () => {
    const missing: string[] = []
    for (const [entry, mod] of Object.entries(entries))
      for (const name of Object.keys(mod))
        if (!exportRows.some((row) => row.includes(`\`${name}\``))) missing.push(`${entry} ${name}`)
    expect(missing).toEqual([])
  })

  it("gives every row a source link and a read date", () => {
    const bad = [...exportRows, ...moduleRows].filter(
      (row) => !/\]\(https:\/\/[^)\s]+\)/.test(row) || !/\b2026-\d\d-\d\d\b/.test(row),
    )
    expect(bad).toEqual([])
  })

  it("has a row for every file and folder directly under src", () => {
    const missing = readdirSync(new URL("../src", import.meta.url)).filter(
      (name) => !moduleRows.some((row) => row.includes(`\`${name}\``)),
    )
    expect(missing).toEqual([])
  })

  it("lists feature gaps", () => {
    expect(cer).toContain("### Feature gaps found")
  })
})
