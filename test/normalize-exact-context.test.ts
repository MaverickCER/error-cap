import { describe, expect, it } from "vitest"
import { mergeContext, parseContext } from "../src/context/index.js"
import { createRedactionPolicy, enrichError, normalizeError } from "../src/index.js"
import { resolveLimits } from "../src/limits/index.js"
import { Collector, newPass } from "../src/safe/index.js"

const bad = <T = never>(value: unknown): T => value as T
const MESSAGE = /^Invalid context: use only known string fields and an ISO timestamp\.$/
const error = normalizeError("x")

describe("timestamps", () => {
  it.each([
    "2026-12-14",
    "2026-12-14T10:20Z",
    "2026-12-14T10:20:30Z",
    "2026-12-14T10:20:30.5Z",
    "2026-12-14T10:20:30.123456789+05:30",
    "2026-12-14T10:20:30-0530",
  ])("accepts %s", (timestamp) => {
    expect(enrichError(error, { timestamp }).context).toStrictEqual({ timestamp })
  })
  // Each of these is text `Date.parse` may read, or a shape that is not ISO 8601.
  it.each([
    "x 2026-12-14",
    "12026-12-14",
    "2026-12-14 (x)",
    "2026-12-14 ",
    "2026-12-14Z",
    "2026-12-14T10:20:30.1234567890Z",
    "2026-13-14",
    // A time of day with no zone does not say when it happened.
    "2026-12-14T10:20",
    "2026-12-14T10:20:30",
  ])("rejects %j", (timestamp) => {
    expect(() => enrichError(error, { timestamp })).toThrow(MESSAGE)
  })
  it("is not redacted", () => {
    const redaction = createRedactionPolicy({ patterns: [/2026/] })
    const timestamp = "2026-12-14"
    expect(enrichError(error, { timestamp }, { redaction }).context).toStrictEqual({ timestamp })
  })
})

describe("context shape", () => {
  it.each([
    ["a string", "ab"],
    ["a number", 5],
    ["null", null],
    ["an array", []],
    ["a number field", { requestId: 5 }],
  ])("rejects %s", (_label, context) => {
    expect(() => enrichError(error, bad(context))).toThrow(MESSAGE)
  })
  it("rejects a key whose descriptor disappears", () => {
    let reads = 0
    const context = new Proxy(
      { requestId: "r" },
      {
        getOwnPropertyDescriptor: (target, key) =>
          reads++ === 0 ? Reflect.getOwnPropertyDescriptor(target, key) : undefined,
      },
    )
    const pass = newPass(resolveLimits(), createRedactionPolicy())
    expect(parseContext(context, pass, new Collector())).toBeUndefined()
  })
  it("records which field was cut", () => {
    const c = new Collector()
    const pass = newPass(resolveLimits({ maxStringLength: 2 }), createRedactionPolicy())
    parseContext({ requestId: "abcd" }, pass, c)
    expect(c.records).toEqual([{ kind: "string-length", where: "context.requestId" }])
  })
})

describe("merging", () => {
  it("adds only the keys that have a value", () => {
    expect(Object.keys(mergeContext(undefined, { requestId: "r" }, "keep"))).toEqual(["requestId"])
  })
  it("keeps the existing value by default", () => {
    const first = enrichError(error, { requestId: "a" })
    expect(enrichError(first, { requestId: "b" }).context).toStrictEqual({ requestId: "a" })
  })
})
