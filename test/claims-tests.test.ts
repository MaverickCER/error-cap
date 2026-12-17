import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const root = path.resolve(import.meta.dirname, "..")
const testDir = path.join(root, "test")

interface Row {
  readonly number: number
  readonly claim: string
  readonly items: readonly { readonly file: string; readonly title: string }[]
}

/** The table rows of a Markdown file: `| # | claim | tests |`. */
function rowsOf(file: string): Row[] {
  const rows: Row[] = []
  for (const line of readFileSync(path.join(root, file), "utf8").split("\n")) {
    const cells = line.split("|").map((c) => c.trim())
    const number = Number(cells[1])
    if (cells.length < 5 || !Number.isInteger(number) || number <= 0) continue
    const items = [...(cells[3] ?? "").matchAll(/`([a-z0-9-]+): ([^`]+)`/g)].map((m) => ({
      file: m[1] as string,
      title: m[2] as string,
    }))
    rows.push({ number, claim: cells[2] ?? "", items })
  }
  return rows
}

/** Every `it`, `test` and `describe` title written as a string literal in a test file. */
function titlesOf(name: string): Set<string> {
  const text = readFileSync(path.join(testDir, `${name}.test.ts`), "utf8")
  const titles = new Set<string>()
  for (const m of text.matchAll(
    /\b(?:it|test|describe)(?:\.each\([^)]*\))?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g,
  ))
    titles.add((m[2] as string).replace(/\\(["'`])/g, "$1"))
  return titles
}

const rows = rowsOf("specs/claims-tests.md")
const coverage = rowsOf("specs/claims-coverage.md")

describe("every claim names a test that exists", () => {
  it("the table has rows numbered in order", () => {
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.map((r) => r.number)).toEqual(rows.map((_, i) => i + 1))
    for (const row of rows) expect(row.claim.length, `row ${row.number}`).toBeGreaterThan(0)
  })

  it("each row names a test", () => {
    for (const row of rows)
      expect(row.items.length, `row ${row.number} (${row.claim}) names no test`).toBeGreaterThan(0)
  })

  it("each named file and title exists in test/", () => {
    const files = new Set(readdirSync(testDir).filter((f) => f.endsWith(".test.ts")))
    const missing: string[] = []
    for (const row of rows)
      for (const { file, title } of row.items) {
        if (!files.has(`${file}.test.ts`))
          missing.push(`row ${row.number}: no file test/${file}.test.ts`)
        else if (!titlesOf(file).has(title))
          missing.push(`row ${row.number}: no test titled "${title}" in test/${file}.test.ts`)
      }
    expect(missing).toEqual([])
  })

  it("a test file does not stand in for a title it lacks", () => {
    // The reader of this table trusts the title, so a title must be a complete literal, not a prefix of one.
    expect(titlesOf("claims-tests").size).toBeGreaterThan(0)
    expect(titlesOf("claims-core").has("built mark")).toBe(true)
    expect(titlesOf("claims-core").has("built")).toBe(false)
  })
})

describe("the coverage table states every claim", () => {
  it("has one row per claim, naming the same tests and what each asserts", () => {
    expect(coverage.map((r) => r.number)).toEqual(rows.map((r) => r.number))
    const text = readFileSync(path.join(root, "specs/claims-coverage.md"), "utf8")
    expect(text).not.toMatch(/\bTODO\b|\bTBD\b/)
    for (const row of rows) {
      const line =
        text.split("\n").find((l) => new RegExp(`^\\|\\s*${row.number}\\s*\\|`).test(l)) ?? ""
      const cells = line.split("|").map((c) => c.trim())
      expect(cells.length, `coverage row ${row.number}`).toBeGreaterThanOrEqual(7)
      for (const { file, title } of row.items)
        expect(cells[3], `coverage row ${row.number}`).toContain(`${file}: ${title}`)
      expect((cells[4] ?? "").length, `row ${row.number} says what is asserted`).toBeGreaterThan(20)
      expect((cells[5] ?? "").length, `row ${row.number} says what makes it fail`).toBeGreaterThan(
        20,
      )
    }
  })
})
