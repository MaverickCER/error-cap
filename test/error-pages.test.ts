import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { describe, expect, it } from "vitest"
import * as database from "../src/database/index.js"
import * as fetchEntry from "../src/fetch/index.js"
import * as root from "../src/index.js"
import * as standardSchema from "../src/standard-schema/index.js"
import * as stripe from "../src/stripe/index.js"
import * as valibot from "../src/valibot/index.js"
import { ERROR_DOCS_BASE } from "../src/definitions/index.js"
import { tempDir } from "./temp-dir.js"

/** Every default docs address a definition of the package carries, found by walking what each entry exports. */
function addresses(value: unknown, found: Set<string>, depth = 0): void {
  if (typeof value !== "object" || value === null || depth > 2) return
  const docs = (value as { docs?: unknown }).docs
  if (typeof docs === "string" && docs.startsWith(ERROR_DOCS_BASE)) found.add(docs)
  for (const child of Object.values(value)) addresses(child, found, depth + 1)
}

describe("the published error pages", () => {
  it("hold a page for every default docs address", async () => {
    const found = new Set<string>()
    for (const entry of [root, database, fetchEntry, standardSchema, stripe, valibot])
      addresses({ ...entry }, found)
    expect(found.size).toBeGreaterThan(20)
    const script = pathToFileURL(join(process.cwd(), "scripts/build-error-pages.mjs")).href
    const { buildErrorPages } = (await import(script)) as {
      buildErrorPages: (out: string) => Promise<readonly string[]>
    }
    const out = tempDir("ec-pages-")
    await buildErrorPages(out)
    const missing = [...found].filter((url) => {
      const code = url.slice(ERROR_DOCS_BASE.length + 1)
      return !existsSync(join(out, "errors", code, "index.html"))
    })
    expect(missing).toEqual([])
    const page = readFileSync(join(out, "errors", "CORE.UNKNOWN", "index.html"), "utf8")
    expect(page).toContain('<html lang="en">')
    expect(page).toContain("<title>CORE.UNKNOWN</title>")
  })
  it("list each code once, as headings and tables a reader can follow", async () => {
    const script = pathToFileURL(join(process.cwd(), "scripts/build-error-pages.mjs")).href
    const { buildErrorPages } = (await import(script)) as {
      buildErrorPages: (out: string) => Promise<readonly string[]>
    }
    const out = tempDir("ec-pages-")
    const codes = await buildErrorPages(out)
    expect(codes).toEqual([...new Set(codes)])
    const index = readFileSync(join(out, "errors", "index.html"), "utf8")
    expect(index.split('href="CORE.UNKNOWN/"').length).toBe(2)
    const core = readFileSync(join(out, "errors", "CORE.UNKNOWN", "index.html"), "utf8")
    expect(core.split("<h1>").length).toBe(2)
    const page = readFileSync(join(out, "errors", "STRIPE.CARD_DECLINED", "index.html"), "utf8")
    expect(page).toContain("<h1>STRIPE.CARD_DECLINED</h1>")
    expect(page).toContain("<h2>What the reader can do</h2>")
    expect(page).toContain('<th scope="row">Message id</th>')
    expect(page).toContain("<td>stripe.card_declined</td>")
    expect(page).toContain("<p>Code: <code>STRIPE.CARD_DECLINED</code></p>")
    expect(page).not.toMatch(/<pre|\|---|\\_/)
  })
  it("are linked from the committed site entry", () => {
    expect(readFileSync("docs/index.html", "utf8")).toContain(
      'href="https://maverickcer.github.io/error-cap/errors/"',
    )
  })
})
