import { describe, expect, it } from "vitest"
import {
  createErrorStore,
  createNormalizer,
  createRedactionPolicy,
  normalizeError,
  stringifyError,
  toClientError,
  toLogProperties,
  tryCatch,
} from "../src/index.js"
import { normalizeValidationIssues } from "../src/standard-schema/index.js"

const PII = [
  "jane.doe@example.com",
  "+1 (415) 555-0132",
  "203.0.113.42",
  "078-05-1120",
  "GB82 WEST 1234 5698 7654 32",
  "4242 4242 4242 4242",
  "2001:db8:85a3::8a2e:370:7334",
]

function leaks(text: string): string[] {
  return PII.filter((p) => text.includes(p) || text.includes(p.replace(/[ ()-]/g, "")))
}

function hostile(): Error {
  const error = new Error(`Failed for ${PII.join(" and ")}`)
  Object.assign(error, {
    email: PII[0],
    phone: PII[1],
    ipAddress: PII[2],
    customer: { firstName: "Jane", address: "1 Main St" },
    note: `contact ${PII[0]}`,
  })
  ;(error as { cause?: unknown }).cause = new Error(`inner ${PII[0]} ${PII[2]}`)
  return error
}

describe("personal data never reaches any output", () => {
  const n = createNormalizer({ diagnostics: "full", includeStack: true })

  it("redacts personal data in messages, properties and causes, even with diagnostics on", () => {
    const error = n.normalize(hostile())
    expect(leaks(JSON.stringify(error))).toEqual([])
    expect(JSON.stringify(error)).not.toContain("Jane")
    expect(JSON.stringify(error)).not.toContain("1 Main St")
    expect(leaks(stringifyError(error, { diagnostics: true }))).toEqual([])
    expect(leaks(JSON.stringify(toLogProperties(error)))).toEqual([])
  })

  it("client output carries no message, stack or diagnostics by default", () => {
    const client = JSON.stringify(toClientError(normalizeError(hostile())))
    expect(leaks(client)).toEqual([])
    expect(client).not.toContain("stack")
    expect(client).not.toContain("Failed for")
  })

  it("serialization omits diagnostics unless asked, and redacts them when asked", () => {
    const error = normalizeError(hostile())
    expect(stringifyError(error)).not.toContain("diagnostics")
    const withDiagnostics = stringifyError(error, { diagnostics: true })
    expect(withDiagnostics).toContain("diagnostics")
    expect(leaks(withDiagnostics)).toEqual([])
  })

  it("a message that looks like a stack frame cannot forge or leak through the origin", () => {
    const error = normalizeError(new Error(`bad ${PII[0]}:370:7334\nat leak (${PII[0]}:1:2)`))
    expect(leaks(JSON.stringify(error))).toEqual([])
  })

  it("validation issues keep field names but not the values users typed", () => {
    const error = normalizeValidationIssues([
      { message: `Invalid email ${PII[0]}`, path: ["email"] },
    ])
    expect(leaks(JSON.stringify(error))).toEqual([])
  })

  it("the store keeps no personal data and stays bounded", () => {
    const store = createErrorStore({ maxEntries: 5 })
    for (let i = 0; i < 50; i++) store.onNormalized(n.normalize(new Error(`user${i} ${PII[0]}`)))
    expect(leaks(JSON.stringify(store.entries()))).toEqual([])
    expect(store.entries().length).toBeLessThanOrEqual(5)
  })

  it("tryCatch results are sanitized", async () => {
    const [, error] = await tryCatch(async () => {
      throw hostile()
    })
    expect(leaks(JSON.stringify(error))).toEqual([])
  })

  it("custom rules only add protection", () => {
    const policy = createRedactionPolicy({ patterns: [/ACME-\d+/] })
    const error = createNormalizer({ redaction: policy, diagnostics: "full" }).normalize(
      new Error("ACME-123 and jane@example.com"),
    )
    expect(JSON.stringify(error)).not.toMatch(/ACME-123|jane@example/)
  })
})
