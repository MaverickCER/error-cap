import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { defineError, normalizeError, planErrorReport } from "../src/index.js"
import { toHttpResponse, toProblemDetails, toProblemResponse } from "../src/http/index.js"
import { runCli } from "../src/docs/run.js"
import { tempDir } from "./temp-dir.js"

// eslint-disable-next-line no-control-regex -- the pattern names control characters on purpose
const CONTROLS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

const Multi = defineError({
  namespace: "INJ",
  code: "MULTI",
  category: "unknown",
  title: "Title\nwith break",
  summary: "Sum\r\n## Injected heading",
  publicMessage: "First line\n\n# Injected\u2028| a | b |\u2029after",
  troubleshooting: null,
})

describe("generated report pages hold each value on one line", () => {
  it("a multi-line message cannot add a heading or a table row to an error page", () => {
    const plan = planErrorReport({ package: "p", sources: [Multi] })
    const page = plan.files.find((f) => f.path === "errors/INJ.MULTI.md")?.text ?? ""
    expect(page).not.toMatch(/[\u2028\u2029\r]/)
    const lines = page.split("\n")
    expect(lines.filter((l) => l.startsWith("#"))).toEqual(["# Title with break"])
    const message = lines.find((l) => l.startsWith("| Message |"))
    expect(message).toBeDefined()
    expect(message).toContain("First line")
    expect(message).toContain("after")
  })
})

describe("response headers carry no control characters", () => {
  it("strips line breaks and controls from the correlation header value", () => {
    const error = normalizeError(new Error("x"), {
      context: { correlationId: "abc\r\nSet-Cookie: a=b\u2028\u0000" },
    })
    const { headers } = toHttpResponse(error, { status: 500, correlationHeader: "x-request-id" })
    for (const value of Object.values(headers)) expect(value).not.toMatch(CONTROLS)
    expect(headers["x-request-id"]).toBeDefined()
  })
  it("refuses a correlation header name with control characters or spaces", () => {
    const error = normalizeError(new Error("x"), { context: { correlationId: "abc" } })
    const { headers } = toHttpResponse(error, {
      status: 500,
      correlationHeader: "x-id\r\nX-Evil: 1",
    })
    expect(Object.keys(headers).sort()).toEqual([
      "cache-control",
      "content-security-policy",
      "content-type",
      "referrer-policy",
      "x-content-type-options",
    ])
  })
  it("toProblemResponse keeps every header value free of controls", () => {
    const problem = toProblemDetails(normalizeError(new Error("x")), { status: 500 })
    const { headers } = toProblemResponse(problem, { locale: "en\r\nX: 1" })
    for (const value of Object.values(headers)) expect(value).not.toMatch(CONTROLS)
  })
})

describe("report --write refuses a symbolic link inside the output folder", () => {
  const dirs: string[] = []
  afterEach(() => {
    vi.restoreAllMocks()
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  it("writes nothing through a link that points outside", async () => {
    const dir = tempDir("ec-link-")
    dirs.push(dir)
    vi.spyOn(console, "log").mockImplementation(() => undefined)
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const outside = join(dir, "outside")
    const out = join(dir, "out")
    mkdirSync(outside)
    mkdirSync(out)
    symlinkSync(outside, join(out, "errors"), "junction")
    const defs = join(dir, "defs.mjs")
    writeFileSync(defs, "export default []\n")
    const code = await runCli([
      "report",
      "--definitions",
      defs,
      "--out",
      out,
      "--name",
      "demo",
      "--write",
    ])
    expect(code).toBe(2)
    expect(readdirSync(outside)).toEqual([])
    expect(existsSync(join(out, "ERRORS.md"))).toBe(false)
    expect(String(err.mock.calls[0]?.[0])).toMatch(/link/i)
  })
})
