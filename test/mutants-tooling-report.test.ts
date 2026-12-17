import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { defineError } from "../src/definitions/index.js"
import { runCli } from "../src/docs/run.js"
import { planErrorReport } from "../src/report-plan/index.js"
import { createErrorReport, markdownText } from "../src/report/index.js"
import { parseReportArguments, unsafeReportPaths } from "../src/tooling/index.js"
import { tempDir } from "./temp-dir.js"

vi.mock("../src/report-plan/index.js", async (original) => {
  const real = await original<typeof import("../src/report-plan/index.js")>()
  return { ...real, planErrorReport: vi.fn(real.planErrorReport) }
})

const Full = defineError({
  namespace: "MUTT",
  code: "FULL",
  category: "not-found",
  title: "Full",
  summary: "A summary.",
  publicMessage: "Gone {name}.",
  developerMessage: "dev {name}",
  troubleshooting: { action: "retry", text: "Again." },
  parameters: { name: { type: "text", reason: "test" } },
  developerFix: "Fix it.",
  context: "Shown here.",
  since: "1.2.0",
  httpStatus: 404,
  deprecated: { since: "2.0.0", replacedBy: "MUTT.NEXT", retired: true },
})
const bare = (version: number, publicMessage: string) =>
  defineError({
    namespace: "MUTT",
    code: "BARE",
    version,
    category: "unknown",
    publicMessage,
    troubleshooting: null,
  })

const pageOf = (path: string, sources: Parameters<typeof planErrorReport>[0]["sources"]) =>
  planErrorReport({ package: "p", sources }).files.find((f) => f.path === path)?.text

const barePage = (message: string): string =>
  [
    "# MUTT.BARE",
    "",
    "Code: `MUTT.BARE`",
    "",
    "| Field | Value |",
    "|---|---|",
    "| Category | unknown |",
    "| Level | error |",
    `| Message | ${message} |`,
    "| Message id | mutt.bare |",
    "| Retry | unknown |",
    "",
  ].join("\n")

describe("generated pages, byte for byte", () => {
  it("writes every part of a full definition", () => {
    expect(pageOf("errors/MUTT.FULL.md", [Full])).toBe(
      [
        "# Full",
        "",
        "Code: `MUTT.FULL`",
        "",
        "A summary.",
        "",
        "| Field | Value |",
        "|---|---|",
        "| Category | not-found |",
        "| Level | info |",
        "| Message | Gone \\{name\\}. |",
        "| Message id | mutt.full |",
        "| Retry | unknown |",
        "| HTTP status | 404 |",
        "| Since | 1.2.0 |",
        "| Parameters | name: text |",
        "",
        "## What the reader can do",
        "",
        "Again. (retry)",
        "",
        "## What the developer does",
        "",
        "Fix it.",
        "",
        "## Deprecated",
        "",
        "Since 2.0.0; use [MUTT.NEXT](MUTT.NEXT.md). It is no longer emitted.",
        "",
        "## Note for translators",
        "",
        "Shown here.",
        "",
      ].join("\n"),
    )
  })

  it("writes only the table for a bare one, and joins two versions with a blank line", () => {
    expect(pageOf("errors/MUTT.BARE.md", [bare(1, "One.")])).toBe(barePage("One."))
    expect(pageOf("errors/MUTT.BARE.md", [bare(2, "Two."), bare(1, "One.")])).toBe(
      `${barePage("One.")}\n${barePage("Two.")}`,
    )
  })

  it("says a deprecated error that is not retired ends with a period", () => {
    const old = defineError({
      namespace: "MUTT",
      code: "OLD",
      category: "unknown",
      publicMessage: "Old.",
      troubleshooting: null,
      deprecated: { since: "3.0.0", retired: false },
    })
    expect(pageOf("errors/MUTT.OLD.md", [old])?.endsWith("## Deprecated\n\nSince 3.0.0.\n")).toBe(
      true,
    )
  })
})

describe("report entries", () => {
  it("carry the developer message, summary and since", () => {
    const found = createErrorReport({ package: "p", sources: [Full], omitCore: true }).errors[0]
    expect(found).toMatchObject({
      developerMessage: "dev {name}",
      summary: "A summary.",
      since: "1.2.0",
    })
  })

  it("escapes markdown and joins lines", () => {
    expect(markdownText("a\r\nb|c")).toBe("a b\\|c")
  })
})

describe("tooling", () => {
  it("has the exact English words, frozen", async () => {
    vi.resetModules()
    const { defaultToolingMessages } = await import("../src/tooling/index.js")
    expect(defaultToolingMessages).toStrictEqual({
      reportNeedsFlags:
        "error-cap report needs --definitions <module>, --out <dir> and exactly one of --check or --write.",
    })
    expect(Object.isFrozen(defaultToolingMessages)).toBe(true)
  })

  it("adds no baseUrl key when there is none", () => {
    expect(
      parseReportArguments(["report", "--definitions", "d", "--out", "o", "--check"]),
    ).toStrictEqual({ ok: true, definitions: "d", out: "o", mode: "check", name: "package" })
  })

  it("refuses empty segments but not a colon inside a name", () => {
    const unsafe = (path: string) => unsafeReportPaths({ files: [{ path, text: "" }] })
    expect(unsafe("a//b")).toStrictEqual(["a//b"])
    expect(unsafe("errors/C:x.md")).toStrictEqual([])
    expect(unsafe("C:x.md")).toStrictEqual(["C:x.md"])
  })
})

describe("the report command's words", () => {
  let dir = ""
  let logs: string[] = []
  let errors: string[] = []

  beforeEach(() => {
    dir = tempDir("ec-mutants-tooling-")
    logs = []
    errors = []
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void logs.push(a.join(" ")))
    vi.spyOn(console, "error").mockImplementation(
      (...a: unknown[]) => void errors.push(a.join(" ")),
    )
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const report = (mode: string) => {
    const module = join(dir, "defs.mjs")
    writeFileSync(module, "export default []\n")
    return runCli(["report", "--definitions", module, "--out", join(dir, "out"), mode])
  }

  it("prints the usage whole", async () => {
    vi.resetModules()
    const fresh = await import("../src/docs/run.js")
    expect(await fresh.runCli(["--help"])).toBe(0)
    expect(logs).toStrictEqual([
      "Usage: error-cap docs --project <tsconfig.json> --definitions <module.mjs> (--check | --write) [--prune]\n" +
        "       error-cap report --definitions <module.mjs> --out <dir> (--check | --write) [--name <package>] [--base-url <url>]",
    ])
  })

  it("counts the files written and checked", async () => {
    mkdirSync(join(dir, "out"))
    expect(await report("--write")).toBe(0)
    const count = planErrorReport({ package: "package", sources: [] }).files.length
    expect(logs).toStrictEqual([`${count} files written.`])
    logs = []
    expect(await report("--check")).toBe(0)
    expect(logs).toStrictEqual([`${count} files checked.`])
  })

  it("refuses a plan that leaves the folder, and writes nothing", async () => {
    vi.mocked(planErrorReport).mockReturnValueOnce({
      files: [
        { path: "../first.md", text: "x" },
        { path: "../second.md", text: "y" },
      ],
    })
    expect(await report("--write")).toBe(2)
    expect(errors).toStrictEqual(["Refusing to use a path outside the output folder: ../first.md"])
    expect(logs).toStrictEqual([])
    expect(() => readFileSync(join(dir, "first.md"))).toThrow(/ENOENT/)
  })
})
