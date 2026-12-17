import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { defineError, normalizeError, serializeError } from "../src/index.js"
import { toHttpResponse } from "../src/http/index.js"
import { planErrorReport, unsafeReportPaths } from "../src/tooling/index.js"
import { readSource } from "./repo-source.js"

describe("a correlation header name never takes over a header that means something else", () => {
  const error = normalizeError(new Error("x"), { context: { correlationId: "abc" } })
  it.each([
    "set-cookie",
    "Access-Control-Allow-Origin",
    "connection",
    "keep-alive",
    "transfer-encoding",
    "upgrade",
    "proxy-connection",
    "content-length",
    "content-type",
    "cache-control",
    "location",
    "strict-transport-security",
    "referrer-policy",
    "x-content-type-options",
  ])("refuses %s", (name) => {
    const plain = toHttpResponse(error).headers
    expect(toHttpResponse(error, { correlationHeader: name }).headers).toEqual(plain)
  })
  it("keeps an ordinary name", () => {
    expect(
      toHttpResponse(error, { correlationHeader: "X-Request-Id" }).headers["x-request-id"],
    ).toBe("abc")
  })
})

describe("files the report writes are documents named from checked codes", () => {
  const made = defineError({
    namespace: "APP",
    code: "THING",
    category: "unknown",
    publicMessage: "m",
    troubleshooting: null,
  })
  const plan = planErrorReport({ package: "tool", sources: [made] })
  it("writes only Markdown and JSON, which no server runs as code", () => {
    expect(plan.files.length).toBeGreaterThan(1)
    for (const file of plan.files) expect(file.path).toMatch(/^[\w./-]+\.(md|json)$/)
  })
  it("plans no path that leaves the output folder", () => {
    expect(unsafeReportPaths(plan)).toEqual([])
    for (const path of ["../x.md", "/etc/x.md", "a/../../x.md"])
      expect(unsafeReportPaths({ files: [{ path, text: "" }] })).not.toEqual([])
  })
})

describe("patterns and templates come from the package and the app, never from input", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
    )
  it("a message that looks like a pattern or a placeholder is only text", () => {
    const error = normalizeError(new Error("(a+)+$ {name} ${x}"), { diagnostics: "full" })
    expect(JSON.stringify(serializeError(error, { diagnostics: true }))).toContain("(a+)+$ {name}")
  })
  it("builds no pattern outside the redaction and source-scanning modules", () => {
    const builders = files("src")
      .filter((file) => file.endsWith(".ts") && /new RegExp\(/.test(readSource(file)))
      .sort()
    expect(builders).toEqual(["src/redaction/redaction.ts"])
  })
})

describe("the parts that run other code are written down", () => {
  it("SECURITY.md names the two commands that load and run code", () => {
    const text = readFileSync("SECURITY.md", "utf8")
    expect(text).toContain("## Commands that load code")
    expect(text).toContain("definitions module")
    expect(text).toContain("typescript")
  })
})
