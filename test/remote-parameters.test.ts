import { describe, expect, it } from "vitest"
import {
  defineError,
  deserializeError,
  fromProblemDetails,
  normalizeError,
  rebuildError,
  serializeError,
  toLogProperties,
} from "../src/index.js"
import type { ErrorDefinition, ErrorParser, NormalizedError } from "../src/index.js"

// Every way a value from somewhere else is read back. A string it chose reaches no default log.
const make = (code: string, audience: "user" | "maintainer") =>
  defineError({
    namespace: "APP",
    code,
    category: "unknown",
    audience,
    publicMessage: audience === "user" ? "Item {item} {note}." : "Something went wrong.",
    troubleshooting: null,
    ...(audience === "user"
      ? {
          parameters: {
            item: { type: "integer" as const },
            note: { type: "text" as const, reason: "a note" },
          },
        }
      : {}),
    developerMessage: "item {item} {note} from {host}",
    developerFix: "Check {note} and {secret}.",
  })
const DEFINITIONS = [make("REMOTE", "user"), make("REMOTE_OPS", "maintainer")]

let seed = 20261216
const next = (): number => (seed = (seed * 48271) % 2147483647)
const PIECES = ["dog", "Rex", " ", "@", "/", ": ", "'", "\n", "password=", "{note}"]
const hostile = (): string => {
  let out = "Rex "
  for (let i = next() % 10; i >= 0; i--) out += PIECES[next() % PIECES.length] ?? ""
  return out
}

const parser = (definition: ErrorDefinition, parameters: Record<string, unknown>): ErrorParser => ({
  contract: 1,
  id: "app.remote",
  priority: 100,
  produces: [definition],
  match: () => true,
  parse: () => ({ definition, parameters, details: {} }),
})

type Reader = (definition: ErrorDefinition, values: Record<string, unknown>) => NormalizedError

const stored = (definition: ErrorDefinition, values: Record<string, unknown>): unknown => {
  const made = normalizeError(definition.create(), { definitions: [definition] })
  const forged = JSON.parse(JSON.stringify(serializeError(made))) as Record<string, object>
  forged["public"] = { ...forged["public"], parameters: values }
  return forged
}

const READERS: ReadonlyArray<readonly [string, Reader]> = [
  [
    "fromProblemDetails",
    (d, parameters) => fromProblemDetails({ code: d.identity.code, parameters }, [d]),
  ],
  [
    "rebuildError from a problem body",
    (d, parameters) => rebuildError({ code: d.identity.code, parameters }, [d]),
  ],
  [
    "rebuildError from a stored error",
    (d, parameters) => rebuildError({ identity: d.identity, public: { parameters } }, [d]),
  ],
  [
    "deserializeError",
    (d, values) => deserializeError(stored(d, values), { definitions: [d] }).error,
  ],
  [
    "deserializeError from text",
    (d, values) => deserializeError(JSON.stringify(stored(d, values)), { definitions: [d] }).error,
  ],
  [
    "an adapter",
    (d, parameters) => normalizeError(new Error("x"), { parsers: [parser(d, parameters)] }),
  ],
]

const logged = (error: NormalizedError): string =>
  JSON.stringify([error, toLogProperties(error), serializeError(error, { diagnostics: true })])

describe.each(DEFINITIONS.map((d) => [d.identity.code, d] as const))("%s", (_code, definition) => {
  it.each(READERS)("%s keeps no string it was given, in 40 seeded cases", (_reader, read) => {
    for (let round = 0; round < 40; round++) {
      const text = hostile()
      const values = { item: 7, note: text, host: text, secret: text, [text]: text }
      const error = read(definition, values)
      expect(error.identity.code).toBe(definition.identity.code)
      expect(logged(error), JSON.stringify(text)).not.toContain("Rex")
    }
  })
  it.each(READERS)("%s still keeps a declared number", (_reader, read) => {
    const error = read(definition, { item: 7 })
    expect(error.public.parameters).toEqual(
      definition.audience === "user" ? { item: 7 } : undefined,
    )
  })
})

describe("an adapter under full diagnostics", () => {
  it("keeps the declared text it read", () => {
    const [definition] = DEFINITIONS as [ErrorDefinition]
    const error = normalizeError(new Error("x"), {
      diagnostics: "full",
      parsers: [parser(definition, { item: 7, note: "read back" })],
    })
    expect(error.public.parameters).toEqual({ item: 7, note: "read back" })
  })
})
