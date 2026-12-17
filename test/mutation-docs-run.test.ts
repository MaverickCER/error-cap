import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { runCli } from "../src/docs/run.js"
import { planErrorReport } from "../src/report-plan/index.js"
import { tempDir } from "./temp-dir.js"

vi.mock("../src/report-plan/index.js", async (original) => {
  const real = await original<typeof import("../src/report-plan/index.js")>()
  return { ...real, planErrorReport: vi.fn(real.planErrorReport) }
})

const REPORT_USAGE_LINE =
  "       error-cap report --definitions <module.mjs> --out <dir> (--check | --write) [--name <package>] [--base-url <url>]"
const NEEDS =
  "error-cap report needs --definitions <module>, --out <dir> and exactly one of --check or --write."

let dir = ""
let logs: string[] = []
let errors: string[] = []

beforeEach(() => {
  dir = tempDir("ec-docs-run-")
  logs = []
  errors = []
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void logs.push(a.join(" ")))
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.push(a.join(" ")))
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

function module(text: string): string {
  const file = join(dir, `defs-${Math.random().toString(36).slice(2)}.mjs`)
  writeFileSync(file, text)
  return file
}

describe("the usage text", () => {
  it("is printed whole, one line per command, for --help and for an unknown command", async () => {
    expect(await runCli(["--help"])).toBe(0)
    expect(logs).toHaveLength(1)
    const lines = (logs[0] ?? "").split("\n")
    expect(lines).toHaveLength(2)
    expect(lines[0]?.startsWith("Usage: error-cap docs ")).toBe(true)
    expect(lines[1]).toBe(REPORT_USAGE_LINE)
    expect(await runCli(["nothing"])).toBe(2)
  })

  it("is printed for `report --help` and the command does not run", async () => {
    expect(await runCli(["report", "--help", "--definitions", "/nonexistent.mjs"])).toBe(0)
    expect(logs[0]).toContain(REPORT_USAGE_LINE)
    expect(errors).toEqual([])
  })
})

describe("report: its arguments", () => {
  const defs = (): string => module("export default []\n")

  it.each([
    ["no definitions", (_d: string, o: string) => ["report", "--out", o, "--check"]],
    ["no out", (d: string) => ["report", "--definitions", d, "--check"]],
    ["no mode", (d: string, o: string) => ["report", "--definitions", d, "--out", o]],
    [
      "both modes",
      (d: string, o: string) => ["report", "--definitions", d, "--out", o, "--check", "--write"],
    ],
  ])("exits 2 with the usage message for %s", async (_name, args) => {
    expect(await runCli(args(defs(), join(dir, "out")))).toBe(2)
    expect(errors).toEqual([NEEDS])
  })

  it("exits 2 with no message of its own when the module cannot be used", async () => {
    const code = await runCli([
      "report",
      "--definitions",
      "/nonexistent/x.mjs",
      "--out",
      join(dir, "o"),
      "--check",
    ])
    expect(code).toBe(2)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain("Cannot use the definitions module /nonexistent/x.mjs.")
  })

  it('names the package from --name, and "package" when none is given', async () => {
    const d = defs()
    const out = join(dir, "named")
    expect(
      await runCli(["report", "--definitions", d, "--out", out, "--write", "--name", "orders"]),
    ).toBe(0)
    expect(readFileSync(join(out, "ERRORS.md"), "utf8")).toContain("orders")
    const plain = join(dir, "plain")
    expect(await runCli(["report", "--definitions", d, "--out", plain, "--write"])).toBe(0)
    expect(readFileSync(join(plain, "ERRORS.md"), "utf8")).toContain("# Errors of package\n")
    expect(readFileSync(join(plain, "ERRORS.md"), "utf8")).not.toContain("orders")
  })

  it("passes --base-url on when given and no base address when not", async () => {
    const d = defs()
    const plan = vi.mocked(planErrorReport)
    plan.mockClear()
    await runCli([
      "report",
      "--definitions",
      d,
      "--out",
      join(dir, "a"),
      "--write",
      "--base-url",
      "https://docs.example/errors",
    ])
    await runCli(["report", "--definitions", d, "--out", join(dir, "b"), "--write"])
    expect(plan.mock.calls[0]?.[0]).toMatchObject({ baseUrl: "https://docs.example/errors" })
    expect(plan.mock.calls[1]?.[0]).not.toHaveProperty("baseUrl")
  })

  it("exits 2 and says why when the report cannot be planned", async () => {
    // The first read (the normalizer check) works; the second (the plan) throws.
    const d = module(
      'let n = 0\nexport default [{ get definitions() { if (++n > 1) throw new Error("second read"); return [] } }]\n',
    )
    const code = await runCli(["report", "--definitions", d, "--out", join(dir, "o"), "--check"])
    expect(code).toBe(2)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain("Cannot plan the report. Error: second read")
  })
})
