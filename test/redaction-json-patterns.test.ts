import { describe, expect, it, vi } from "vitest"
import { containsSecret, createRedactionPolicy, normalizeError } from "../src/index.js"
import { redactString } from "../src/redaction/redaction.js"

const R = "[REDACTED]"
const redact = (text: string, patterns: RegExp[], failed = vi.fn()): string =>
  redactString(text, createRedactionPolicy({ patterns }), failed)

describe("the app's patterns on the strings of a JSON text", () => {
  const anchored = /^cust-\d+$/
  it.each([
    ["at the top", '"cust-123"', `"${R}"`],
    ["nested", '{"a":{"b":"cust-123"}}', `{"a":{"b":"${R}"}}`],
    ["in an array", '["x","cust-123"]', `["x","${R}"]`],
  ])("an anchored pattern matches a value %s", (_name, text, expected) => {
    expect(redact(text, [anchored])).toBe(expected)
  })

  it("finds it for containsSecret and in full diagnostics", () => {
    const redaction = createRedactionPolicy({ patterns: [anchored] })
    expect(containsSecret('{"id":"cust-9"}', redaction)).toBe(true)
    const error = normalizeError(new Error('{"id":"cust-9"}'), { diagnostics: "full", redaction })
    expect(error.diagnostics?.message).toBe(`{"id":"${R}"}`)
  })

  it("carries no state from one value to the next with a g pattern", () => {
    expect(redact('["cust-1","cust-22","cust-333"]', [/^cust-\d+$/g])).toBe(
      `["${R}","${R}","${R}"]`,
    )
  })

  it("adds nothing for a zero-length match", () => {
    expect(redact('["ab","cd"]', [/^/g])).toBe('["ab","cd"]')
    expect(redact('["ab"]', [/(?=b)/g])).toBe('["ab"]')
  })

  it("replaces a value whose custom step throws, and says so", () => {
    const failed = vi.fn()
    class Broken extends RegExp {
      override [Symbol.replace](input: string): string {
        if (input === "boom") throw new Error("broken pattern")
        return input
      }
    }
    // A policy keeps copies of plain patterns, so the throwing one is set on the policy itself.
    const policy = { ...createRedactionPolicy(), patterns: [new Broken("x", "g")] }
    expect(redactString('["ok","boom"]', policy, failed)).toBe(`["ok","${R}"]`)
    expect(failed).toHaveBeenCalled()
  })

  it("replaces a value hit by the raw text and by itself once", () => {
    expect(redact('["cust-123"]', [/cust-\d+/, anchored])).toBe(`["${R}"]`)
  })

  it("changes nothing without a custom pattern", () => {
    expect(redact('{"a":"cust-123","b":["plain"]}', [])).toBe('{"a":"cust-123","b":["plain"]}')
  })
})
