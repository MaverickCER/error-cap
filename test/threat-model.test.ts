import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const root = join(import.meta.dirname, "..")
const model = readFileSync(join(root, "specs/threat-model.md"), "utf8")

const rows = [...model.matchAll(/^\| (\d+) +\|/gm)].map((m) => Number(m[1]))
const links = [...model.matchAll(/^- (\d+) \| (test\/[\w.-]+) \| (.+)$/gm)].map((m) => ({
  threat: Number(m[1]),
  file: m[2] as string,
  title: m[3] as string,
}))

function hasTitle(source: string, title: string): boolean {
  return [`describe("${title}"`, `it("${title}"`, `test("${title}"`].some((needle) =>
    source.replace(/\s+/g, " ").includes(needle),
  )
}

describe("the threat model is tested", () => {
  it("lists the threats in order, with no gap", () => {
    expect(rows.length).toBeGreaterThanOrEqual(23)
    expect(rows).toEqual(Array.from({ length: rows.length }, (_, i) => i + 1))
  })

  it.each(rows)("threat %i has a linked test whose title exists", (threat) => {
    const mine = links.filter((l) => l.threat === threat)
    expect(mine.length).toBeGreaterThan(0)
    for (const link of mine) {
      const path = join(root, link.file)
      expect(existsSync(path), `${link.file} exists`).toBe(true)
      expect(hasTitle(readFileSync(path, "utf8"), link.title), `${link.file}: ${link.title}`).toBe(
        true,
      )
    }
  })

  it("links no threat that the table does not list", () => {
    for (const link of links) expect(rows).toContain(link.threat)
  })
})
