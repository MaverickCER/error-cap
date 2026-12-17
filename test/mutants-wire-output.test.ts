import { beforeEach, describe, expect, it, vi } from "vitest"
import type { NormalizedError } from "../src/index.js"

// The modules are loaded again inside each test, so module-level patterns and tables are built while
// the test runs.
async function load() {
  vi.resetModules()
  const [core, built, builder] = await Promise.all([
    import("../src/index.js"),
    import("../src/built/index.js"),
    import("../src/build-error/index.js"),
  ])
  const Plain = core.defineError({
    namespace: "WIREO",
    code: "PLAIN",
    category: "unknown",
    publicMessage: "Plain.",
    troubleshooting: null,
  })
  const plain = (): NormalizedError => core.normalizeError(Plain.create(), { diagnostics: "off" })
  /** A built copy of a built error with some members replaced. */
  const copy = (members: object): NormalizedError =>
    built.markBuilt({ ...plain(), ...members }) as NormalizedError
  return { ...core, buildError: builder.buildError, Plain, plain, copy }
}

let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

describe("toClientError", () => {
  it("leaves out an empty field list", () => {
    const resolver = {
      resolve: () => ({ message: "m", fields: [] }),
    } as never
    expect(Object.keys(m.toClientError(m.plain(), { resolver }))).not.toContain("fields")
  })

  it("has no correlation id member without an id", () => {
    expect(Object.keys(m.toClientError(m.plain()))).not.toContain("correlationId")
  })
})

describe("an error this library did not build", () => {
  it("is replaced by an unknown error with no diagnostics", async () => {
    const { publishable } = await import("../src/client/client.js")
    const replaced = publishable({} as NormalizedError)
    expect(replaced.identity.code).toBe("CORE.UNKNOWN")
    expect(replaced.diagnostics).toBeUndefined()
  })

  it("is redacted with the given policy before it is logged", () => {
    const foreign = JSON.parse(
      JSON.stringify(
        m.normalizeError(new Error("key hunter2hunter2 here"), { diagnostics: "full" }),
      ),
    ) as NormalizedError
    const redaction = m.createRedactionPolicy({ values: ["hunter2hunter2"] })
    const logged = m.toLogProperties(foreign, { redaction })
    expect(JSON.stringify(logged)).not.toContain("hunter2hunter2")
  })
})

describe("toLogProperties text", () => {
  const logged = (message: string) =>
    m.toLogProperties(m.copy({ diagnostics: { message } }))["errorMessage"]

  it("writes control and invisible characters as escapes", () => {
    expect(logged("a\nb\rc\td\u0001e‮f\u{e0041}g h")).toBe(
      "a\\nb\\rc\\td\\u0001e\\u202ef\\u{e0041}g h",
    )
  })

  it("keeps null values in the metadata", () => {
    const error = m.copy({ diagnostics: { metadata: { a: null } } })
    expect(m.toLogProperties(error)["metadata"]).toEqual({ a: null })
  })

  it("lists at most 50 causes and problems and counts them all", () => {
    const children = Array.from({ length: 51 }, () => m.plain())
    const out = m.toLogProperties(m.copy({ causes: children, aggregate: { errors: children } }))
    expect(out["causes"]).toHaveLength(50)
    expect(out["problems"]).toHaveLength(50)
    expect(out["causeCount"]).toBe(51)
    expect(out["aggregateCount"]).toBe(51)
  })
})

describe("serialization", () => {
  const wire = (): Record<string, unknown> =>
    JSON.parse(m.stringifyError(m.plain())) as Record<string, unknown>
  const restored = (value: unknown, options: object = {}): NormalizedError => {
    const result = m.deserializeError(value, options)
    expect(result.ok).toBe(true)
    return result.error
  }

  it("reads and writes schema version 1", () => {
    expect(m.READABLE_SCHEMA_VERSIONS).toEqual([1])
  })

  it("keeps the field problems of a received public block", () => {
    const fields = [{ path: ["a"], code: "required" }]
    const value = wire()
    const Fields = m.defineError({
      namespace: "WIREO",
      code: "PLAIN",
      category: "unknown",
      publicMessage: "Plain.",
      troubleshooting: null,
    })
    value["public"] = { message: "x", messageId: "wireo.plain", fields }
    expect(restored(value, { definitions: [Fields] }).public.fields).toEqual(fields)
  })

  it("keeps at most 20 truncation records", () => {
    const value = wire()
    value["truncated"] = Array.from({ length: 20 }, (_, i) => ({
      kind: "circular",
      where: `w${i}`,
    }))
    value["context"] = { feature: "f".repeat(3000) }
    expect(restored(value).truncated).toHaveLength(20)
  })

  it("has a property budget that grows with the number of errors allowed", () => {
    const value = wire()
    value["diagnostics"] = {
      metadata: Object.fromEntries(Array.from({ length: 12_000 }, (_, i) => [`k${i}`, 1])),
    }
    value["context"] = { feature: "kept" }
    const error = restored(value, { diagnostics: true })
    expect(error.context).toEqual({ feature: "kept" })
    expect(error.truncated?.map((record) => record.kind)).toEqual(["metadata-entries"])
  })

  it("adds no empty next step to a block cut to fit", () => {
    const long = m.defineError({
      namespace: "WIREO",
      code: "LONG",
      category: "unknown",
      publicMessage: "y".repeat(500),
      troubleshooting: null,
    })
    const error = m.buildError(long, {}, { diagnostics: "off" })
    const small = m.serializeError(error, { limits: { maxSerializedBytes: 600 } })
    expect(small.public.message).toBe("y".repeat(200))
    expect(Object.keys(small.public)).toEqual(["message", "messageId"])
  })

  it("keeps the cut block and its records when it fits exactly", () => {
    const long = m.defineError({
      namespace: "WIREO",
      code: "LONG",
      category: "unknown",
      publicMessage: "y".repeat(500),
      troubleshooting: null,
    })
    const error = m.copy({
      ...m.buildError(long, {}, { diagnostics: "off" }),
      truncated: [{ kind: "circular", where: "causes" }],
    })
    const small = m.serializeError(error, { limits: { maxSerializedBytes: 600 } })
    expect(small.truncated).toEqual([
      { kind: "circular", where: "causes" },
      { kind: "output-size" },
    ])
    const exact = JSON.stringify(small).length
    const again = m.serializeError(error, { limits: { maxSerializedBytes: exact } })
    expect(again.truncated).toEqual(small.truncated)
  })

  it("escapes characters a terminal can act on, including both halves of a tag", () => {
    const loud = m.defineError({
      namespace: "WIREO",
      code: "LOUD",
      category: "unknown",
      publicMessage: "a‮b\u{e0041}c",
      troubleshooting: null,
    })
    const text = m.stringifyError(m.buildError(loud, {}, { diagnostics: "off" }))
    expect(text).toContain('"message":"a\\u202eb\\udb40\\udc41c"')
    expect(text).toContain('"code":"WIREO.LOUD"')
  })
})
