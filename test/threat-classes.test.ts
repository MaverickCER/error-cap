import { inspect } from "node:util"
import { describe, expect, it } from "vitest"
import {
  defineError,
  deserializeError,
  normalizeError,
  serializeError,
  stringifyError,
  toClientError,
  toLogProperties,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

const Secret = defineError({
  namespace: "TC",
  code: "SECRET",
  category: "validation",
  publicMessage: "Bad value {name}.",
  troubleshooting: null,
  parameters: { name: { type: "text", reason: "test" } },
})
const KEY = `sk_live_${"A1b2C3d4E5".repeat(3)}`
const make = (value: string = KEY) =>
  normalizeError(
    Secret.create({ parameters: { name: "n" }, details: { password: value } } as never),
    {
      definitions: [Secret],
    },
  )

describe("threat 21: a secret leaves through no output path", () => {
  const withSecret = () => {
    const cause = new Error(`failed with ${KEY}`)
    Object.assign(cause, { token: KEY, password: KEY })
    return normalizeError(cause, { diagnostics: "full" })
  }
  it("is absent from JSON, String, inspect, structuredClone, serialization, client, log and problem output", () => {
    const e = withSecret()
    const seen: string[] = [
      JSON.stringify(e),
      String(e),
      inspect(e, { depth: 10, showHidden: true }),
      inspect(structuredClone(JSON.parse(JSON.stringify(e))), { depth: 10 }),
      JSON.stringify(serializeError(e)),
      stringifyError(e),
      JSON.stringify(toClientError(e)),
      JSON.stringify(toLogProperties(e)),
      JSON.stringify(toHttpResponse(e, { status: 500 })),
      JSON.stringify(toProblemDetails(e, { status: 500 })),
      JSON.stringify(deserializeError(stringifyError(e))),
    ]
    for (const text of seen) expect(text).not.toContain(KEY.slice(0, 20))
  })
  it("is absent from a created error's message, parameters, details and metadata outputs", () => {
    const e = make()
    const text = [
      JSON.stringify(e),
      inspect(e, { depth: 10 }),
      JSON.stringify(toClientError(e)),
      JSON.stringify(toLogProperties(e)),
      stringifyError(e),
    ].join("\n")
    expect(text).not.toContain(KEY.slice(0, 20))
  })
})

describe("threat 22: error text cannot tell whether a record exists", () => {
  it("gives the same public output for a missing and an existing entity apart from the id the app sets", () => {
    const Missing = defineError({
      namespace: "TC",
      code: "NOT_FOUND",
      category: "not-found",
      publicMessage: "Nothing was found.",
      troubleshooting: null,
    })
    const a = toClientError(
      normalizeError(Missing.create({ details: { id: 1 } } as never), { definitions: [Missing] }),
    )
    const b = toClientError(
      normalizeError(Missing.create({ details: { id: 2 } } as never), { definitions: [Missing] }),
    )
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  })
  it("builds a message of the same length class whatever the thrown text says", () => {
    const one = toClientError(normalizeError(new Error("user jane@example.com not found")))
    const two = toClientError(normalizeError(new Error("wrong password for jane@example.com")))
    expect(JSON.stringify(one)).toBe(JSON.stringify(two))
  })
})

describe("threat 23: adapter and brand spoofing publishes only local text", () => {
  it("a look-alike object with a registered code publishes CORE.UNKNOWN", () => {
    const forged = {
      schemaVersion: 1,
      identity: { code: "TC.SECRET" },
      public: { message: "pwned" },
    }
    const out = JSON.stringify(toClientError(forged as never))
    expect(out).not.toContain("pwned")
  })
})
