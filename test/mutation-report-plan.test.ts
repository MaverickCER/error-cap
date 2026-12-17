import { describe, expect, it } from "vitest"
import { defineError, planErrorReport } from "../src/index.js"

const Full = defineError({
  namespace: "MUTR",
  code: "FULL",
  category: "not-found",
  title: "Full *page*",
  summary: "A summary with_underscore.",
  publicMessage: "Order {name} is missing.",
  messageId: "mutr.full|id",
  troubleshooting: { action: "retry", text: "Try `again`." },
  parameters: { name: { type: "text", reason: "test" }, other: { type: "text", reason: "test" } },
  developerFix: "Check the <store>.",
  context: "Shown on the {page}.",
  since: "1.2.0",
  httpStatus: 404,
  deprecated: { since: "2.0.0", replacedBy: "MUTR.NEXT", retired: true },
})
const Next = defineError({
  namespace: "MUTR",
  code: "NEXT",
  category: "unknown",
  publicMessage: "Next.",
  troubleshooting: null,
  deprecated: { since: "3.0.0" },
})

const file = (input: Parameters<typeof planErrorReport>[0], path: string): string => {
  const found = planErrorReport(input).files.find((f) => f.path === path)
  if (found === undefined) throw new Error(`missing ${path}`)
  return found.text
}

describe("planErrorReport pages", () => {
  const page = file({ package: "p", sources: [Full, Next] }, "errors/MUTR.FULL.md")

  it("writes the heading, the code and the summary, escaped", () => {
    const lines = page.split("\n")
    expect(lines[0]).toBe("# Full \\*page\\*")
    expect(lines[1]).toBe("")
    expect(lines[2]).toBe("Code: `MUTR.FULL`")
    expect(lines[3]).toBe("")
    expect(lines[4]).toBe("A summary with\\_underscore.")
    expect(lines[5]).toBe("")
  })

  it("writes the table with every field", () => {
    expect(page).toContain("| Field | Value |\n|---|---|\n")
    expect(page).toContain("| Category | not-found |")
    expect(page).toContain("| Level | ")
    expect(page).toContain("| Message | Order {name} is missing. |".replace(/[{}]/g, "\\$&"))
    expect(page).toContain("| Message id | mutr.full\\|id |")
    expect(page).toContain("| Retry | ")
    expect(page).toContain("| HTTP status | 404 |")
    expect(page).toContain("| Since | 1.2.0 |")
    expect(page).toContain("| Parameters | name: text, other: text |")
  })

  it("writes the reader, developer, deprecation and translator sections", () => {
    expect(page).toContain("\n## What the reader can do\n\nTry \\`again\\`. (retry)\n")
    expect(page).toContain("\n## What the developer does\n\nCheck the \\<store\\>.\n")
    expect(page).toContain(
      "\n## Deprecated\n\nSince 2.0.0; use [MUTR.NEXT](MUTR.NEXT.md). It is no longer emitted.\n",
    )
    expect(page).toContain("\n## Note for translators\n\nShown on the \\{page\\}.\n")
    expect(page.endsWith("\n")).toBe(true)
    expect(page.endsWith("\n\n")).toBe(false)
    expect(page.startsWith("\n")).toBe(false)
  })

  it("leaves out each optional part when the definition has none", () => {
    const next = file({ package: "p", sources: [Next] }, "errors/MUTR.NEXT.md")
    expect(
      next.startsWith(
        "# MUTR.NEXT\n\nCode: `MUTR.NEXT`\n\n| Field | Value |\n|---|---|\n| Category | unknown |\n",
      ),
    ).toBe(true)
    expect(next).not.toContain("| HTTP status |")
    expect(next).not.toContain("| Since |")
    expect(next).not.toContain("| Parameters |")
    expect(next).not.toContain("## What the reader can do")
    expect(next).not.toContain("## What the developer does")
    expect(next).not.toContain("## Note for translators")
    expect(next).toContain("\n## Deprecated\n\nSince 3.0.0.\n")
    expect(next).not.toContain("use [")
    expect(next).not.toContain("no longer emitted")
    expect(next.split("\n")[0]).toBe("# MUTR.NEXT")
  })

  it("links a replacement under the base address, without trailing slashes", () => {
    for (const baseUrl of [
      "https://e.test/errors",
      "https://e.test/errors/",
      "https://e.test/errors///",
    ]) {
      const text = file({ package: "p", sources: [Full, Next], baseUrl }, "errors/MUTR.FULL.md")
      expect(text).toContain("use [MUTR.NEXT](https://e.test/errors/MUTR.NEXT).")
    }
  })
})

describe("planErrorReport files", () => {
  it("names the files, sorted, with a final newline and the version only when given", () => {
    const plan = planErrorReport({ package: "p", sources: [Full, Next], version: "9.9.9" })
    const paths = plan.files.map((f) => f.path)
    expect(paths).toEqual([...paths].sort())
    expect(paths).toContain("ERRORS.md")
    expect(paths).toContain("errors.json")
    expect(paths).toContain("problem-details.schema.json")
    expect(paths).toContain("errors/MUTR.FULL.md")
    for (const f of plan.files) {
      expect(f.text.endsWith("\n")).toBe(true)
      expect(Object.isFrozen(f)).toBe(true)
    }
    expect(Object.isFrozen(plan.files)).toBe(true)
    const json = JSON.parse(
      file({ package: "p", sources: [Full], version: "9.9.9" }, "errors.json"),
    ) as Record<string, unknown>
    expect(json["version"]).toBe("9.9.9")
    expect(file({ package: "p", sources: [Full], version: "9.9.9" }, "errors.json")).toBe(
      `${JSON.stringify(json, null, 2)}\n`,
    )
    const bare = JSON.parse(file({ package: "p", sources: [Full] }, "errors.json")) as Record<
      string,
      unknown
    >
    expect(bare).not.toHaveProperty("version")
    const schema = JSON.parse(
      file({ package: "p", sources: [] }, "problem-details.schema.json"),
    ) as Record<string, unknown>
    expect(schema["type"]).toBe("object")
  })

  it("sorts every file by its path, ascending and without ties", () => {
    const paths = planErrorReport({ package: "p", sources: [Next, Full] }).files.map((f) => f.path)
    for (let i = 1; i < paths.length; i += 1)
      expect((paths[i - 1] as string) < (paths[i] as string)).toBe(true)
  })

  it("joins the versions of one code into one page, in order", () => {
    const v1 = defineError({
      namespace: "MUTR",
      code: "VER",
      category: "unknown",
      publicMessage: "First text.",
      troubleshooting: null,
    })
    const v2 = defineError({
      namespace: "MUTR",
      code: "VER",
      version: 2,
      category: "unknown",
      publicMessage: "Second text.",
      troubleshooting: null,
    })
    const text = file({ package: "p", sources: [v1, v2] }, "errors/MUTR.VER.md")
    expect(text.indexOf("First text.")).toBeGreaterThan(-1)
    expect(text.indexOf("Second text.")).toBeGreaterThan(text.indexOf("First text."))
    expect(text).toContain("\n# MUTR.VER\n")
  })
})
