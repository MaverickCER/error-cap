import { normalizeError } from "./full.js"
import { rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { type NormalizedError } from "../src/index.js"
import { normalizeHttpResponse, type HttpResponseInput } from "../src/fetch/index.js"
import {
  isProblemDetails,
  toHttpResponse,
  toProblemDetails,
  toProblemResponse,
} from "../src/http/index.js"
import { markBuilt } from "../src/built/index.js"
import { attachSourceSnippet } from "../src/node/index.js"
import { tempDir } from "./temp-dir.js"

const STATUS_MESSAGE = /^status must be an integer from 100 to 599\.$/

describe("normalizeHttpResponse, exact output", () => {
  const delay = (headers: HttpResponseInput["headers"]): number | undefined =>
    normalizeHttpResponse(headers === undefined ? { status: 503 } : { status: 503, headers }).retry
      .retryAfterMs

  it("accepts 100 to 599 and nothing outside", () => {
    for (const status of [100, 599])
      expect(normalizeHttpResponse({ status }).diagnostics?.metadata?.["http"]).toStrictEqual(
        expect.objectContaining({ status }),
      )
    for (const status of [99, 600, 200.5]) {
      expect(() => normalizeHttpResponse({ status })).not.toThrow()
      expect(normalizeHttpResponse({ status }).diagnostics?.metadata?.["http"]).toStrictEqual({})
    }
  })

  it("normalizes an empty object without a body and keeps the parser metadata", () => {
    expect(normalizeHttpResponse({ status: 500 }).diagnostics?.metadata).toEqual({
      http: { status: 500 },
    })
  })

  it("adds no retry field without a header", () => {
    expect("retryAfterMs" in normalizeHttpResponse({ status: 500 }).retry).toBe(false)
  })

  it("reads whole seconds of up to nine digits, with space around them, capped at a day", () => {
    expect(delay({ "Retry-After": " 10 " })).toBe(10_000)
    expect(delay({ "retry-after": "86400" })).toBe(86_400_000)
    expect(delay({ "retry-after": "86401" })).toBe(86_400_000)
    expect(delay({ "retry-after": "999999999" })).toBe(86_400_000)
    expect(delay({ "retry-after": "1000000000" })).toBeUndefined()
    expect(delay({ "retry-after": "a7" })).toBeUndefined()
    expect(delay({ "retry-after": "7a" })).toBeUndefined()
  })

  it("reads only the named header", () => {
    expect(delay({ "x-other": "3" })).toBeUndefined()
    expect(delay({ "x-other": "3", "retry-after": "7" })).toBe(7000)
    expect(delay({ get: (name) => (name === "retry-after" ? "4" : null) })).toBe(4000)
    expect(delay(undefined)).toBeUndefined()
  })

  it("redacts only the first 1000 characters of the status text", () => {
    const statusText = `${["Bear", "er"].join("")} ${"a1".repeat(600)} tail`
    const e = normalizeHttpResponse({ status: 500, statusText })
    expect(JSON.stringify(e.diagnostics?.metadata?.["http"])).not.toContain("tail")
  })
})

describe("http transport, exact output", () => {
  const error = normalizeError(new Error("boom"))
  const later: NormalizedError = markBuilt({
    ...error,
    retry: { retryable: true, retryAfterMs: 1001 },
  })

  it("accepts 100 to 599 and nothing outside", () => {
    for (const build of [toHttpResponse, toProblemDetails]) {
      for (const status of [200, 599]) expect(build(error, { status }).status).toBe(status)
      for (const status of [99, 600, 200.5]) {
        expect(() => build(error, { status })).toThrow(RangeError)
        expect(() => build(error, { status })).toThrow(STATUS_MESSAGE)
      }
    }
  })

  it("sends a JSON content type, and retry-after only with a delay", () => {
    expect(toHttpResponse(error, { status: 500 }).headers).toStrictEqual({
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    })
    expect(toHttpResponse(later, { status: 500 }).headers).toStrictEqual({
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
      "retry-after": "2",
    })
  })

  it("adds retryAfterSeconds only with a delay", () => {
    expect("retryAfterSeconds" in toProblemDetails(error, { status: 500 })).toBe(false)
    expect(toProblemDetails(later, { status: 500 }).retryAfterSeconds).toBe(2)
  })

  const problem = toProblemDetails(error, { status: 500 })
  const shaped = (extra: object): boolean => isProblemDetails({ ...problem, ...extra })

  it("accepts only a plain record as parameters", () => {
    expect(shaped({ parameters: { a: 1 } })).toBe(true)
    for (const parameters of [null, "x", 5, [], () => undefined])
      expect(shaped({ parameters })).toBe(false)
  })

  it("rejects arrays and functions that carry the members", () => {
    expect(isProblemDetails(Object.assign([], problem))).toBe(false)
    expect(isProblemDetails(Object.assign(() => undefined, problem))).toBe(false)
    expect(isProblemDetails(null)).toBe(false)
  })

  it("checks the bounds of status, retryable and retryAfterSeconds", () => {
    for (const status of [100, 599]) expect(shaped({ status })).toBe(true)
    for (const status of [99, 600]) expect(shaped({ status })).toBe(false)
    for (const retryable of [true, false, "unknown"]) expect(shaped({ retryable })).toBe(true)
    expect(shaped({ retryable: "" })).toBe(false)
    expect(shaped({ retryAfterSeconds: 0 })).toBe(true)
    expect(shaped({ retryAfterSeconds: -1 })).toBe(false)
  })

  it("throws a named error for something that is not a problem", () => {
    const call = (): unknown => toProblemResponse({ ...problem, status: 99 })
    expect(call).toThrow(TypeError)
    expect(call).toThrow(/^problem must be a problem details object\.$/)
  })

  it("sends content-language only for a language tag", () => {
    const language = (options: { locale?: string }): unknown =>
      toProblemResponse(problem, options).headers["content-language"]
    expect(language({ locale: "en-GB" })).toBe("en-GB")
    for (const options of [{}, { locale: "" }, { locale: "not a tag" }])
      expect("content-language" in toProblemResponse(problem, options).headers).toBe(false)
  })
})

describe("attachSourceSnippet, exact behaviour", () => {
  let folder = ""
  beforeAll(() => {
    folder = tempDir("error-cap-exact-")
  })
  afterAll(() => rmSync(folder, { recursive: true, force: true }))

  const at = (file: string): NormalizedError =>
    normalizeError({ message: "x", stack: `Error: x\n    at f (${file}:1:1)` })
  const write = (name: string): string => {
    const file = join(folder, name)
    writeFileSync(file, "throw 1")
    return file
  }

  it("returns the same error when there is nothing to name a file", async () => {
    const read = vi.fn(async () => "throw 1")
    for (const error of [
      normalizeError(new Error("x"), { diagnostics: "off" }),
      normalizeError("no stack"),
    ])
      await expect(attachSourceSnippet(error, { read })).resolves.toBe(error)
    expect(read).not.toHaveBeenCalled()
  })

  it("shows only what the reader returns for a path", async () => {
    const read = async (file: string): Promise<string | undefined> =>
      /\.[cm]?[jt]sx?$/.test(file) ? "throw 1" : undefined
    for (const name of ["a.js", "b.mjs", "c.cts", "d.tsx"]) {
      const result = await attachSourceSnippet(at(write(name)), { read })
      expect([name, result.diagnostics?.snippet?.at]).toStrictEqual([name, "t"])
    }
    for (const name of ["e.json", "f.js.map", "g.bin"]) {
      const error = at(write(name))
      await expect(attachSourceSnippet(error, { read })).resolves.toBe(error)
    }
  })

  it("lets a reader supply the text of any file", async () => {
    const result = await attachSourceSnippet(at("/app/data.bin"), { read: async () => "boom" })
    expect(result.diagnostics?.snippet).toStrictEqual({ before: "", at: "b", after: "oom" })
  })

  it("returns the same error when the reader finds nothing", async () => {
    const error = at("/app/a.js")
    await expect(attachSourceSnippet(error, { read: async () => undefined })).resolves.toBe(error)
  })
})
