import { describe, expect, it } from "vitest"
import {
  createNormalizer,
  defineError,
  deserializeError,
  fail,
  fromProblemDetails,
  normalizeError,
  rebuildError,
  serializeError,
  toClientError,
  tryCatch,
  type ErrorDefinition,
  type ErrorParser,
  type NormalizedError,
  type ParameterSpec,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"
import { createStandardSchemaParser } from "../src/standard-schema/index.js"
import { createValibotParser } from "../src/valibot/index.js"

const base = {
  namespace: "APP",
  category: "validation" as const,
  troubleshooting: null,
}

const Typed = defineError({
  ...base,
  code: "TYPED",
  publicMessage: "Values {flag} {count} {ratio} {day} {color} {note}",
  parameters: {
    flag: { type: "boolean" },
    count: { type: "integer" },
    ratio: { type: "number", min: 0, max: 1 },
    day: { type: "date" },
    color: { type: "enum", values: ["red", "blue"] },
    note: { type: "text", reason: "The person reads back what they typed.", maxLength: 20 },
  },
})

const Plain = defineError({ ...base, code: "PLAIN", publicMessage: "Plain." })

/** A small seeded generator, so a failure can be reproduced from its seed. */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz"

/** A value no code of this package or test writes: letters with a marker, so a match means it travelled. */
function word(next: () => number): string {
  let text = "zq"
  for (let i = 0; i < 12; i++) text += LETTERS[Math.floor(next() * 26)]
  return text
}

/** An arbitrary caller value. `canaries` collects what must not appear. */
function value(next: () => number, canaries: string[], depth = 0): unknown {
  const marker = word(next)
  const digits = String(1_000_000_000_000 + Math.floor(next() * 1e11))
  const pick = Math.floor(next() * (depth > 2 ? 4 : 7))
  if (pick === 0) {
    canaries.push(marker)
    return `${marker} and more text`
  }
  if (pick === 1) {
    canaries.push(digits)
    return Number(digits)
  }
  if (pick === 2) {
    canaries.push(marker)
    return marker
  }
  if (pick === 3) {
    canaries.push(digits)
    return digits
  }
  if (pick === 4) return [value(next, canaries, depth + 1), value(next, canaries, depth + 1)]
  canaries.push(marker)
  return { [`${marker} key`]: value(next, canaries, depth + 1), inner: marker }
}

/** Everything a client can receive for one error. */
function clientOutputs(error: NormalizedError): string {
  return JSON.stringify([
    toClientError(error),
    toHttpResponse(error, { correlationHeader: "x-id" }),
    toProblemDetails(error),
  ])
}

const NAMES = ["flag", "count", "ratio", "day", "color", "undeclared", "message", "details"]

function assertAbsent(output: string, canaries: readonly string[], seed: number): void {
  for (const canary of canaries) expect(output, `seed ${seed}`).not.toContain(canary)
}

describe("client output holds no caller value that no declaration allows", () => {
  const Parsed = defineError({
    ...base,
    code: "PARSED",
    publicMessage: "Parsed {count}.",
    parameters: { count: { type: "integer" } },
  })

  it("for arbitrary values given to create, fail, a thrown value and a parser", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed)
      const canaries: string[] = []
      const record = (): Record<string, unknown> =>
        Object.fromEntries(NAMES.filter(() => next() < 0.7).map((n) => [n, value(next, canaries)]))
      // `note` is declared as text, so it is left out here.
      const init = {
        parameters: record(),
        details: record(),
        metadata: record(),
        fields: [{ path: [`${word(next)} x`], code: word(next) }],
        message: `${word(next)} override`,
        retry: { retryable: true, reason: word(next) },
      }
      canaries.push(
        init.message.split(" ")[0] as string,
        init.retry.reason,
        (init.fields[0]?.path[0] as string).split(" ")[0] as string,
        init.fields[0]?.code as string,
      )
      const thrownText = word(next)
      canaries.push(thrownText)
      const parser: ErrorParser = {
        contract: 1,
        id: "p",
        priority: 1,
        match: (input) => input === "parse me",
        parse: () => ({
          definition: Parsed,
          parameters: init.parameters,
          details: init.details,
          fields: init.fields as never,
          retry: init.retry,
          diagnostics: { message: thrownText, metadata: init.metadata },
        }),
      }
      for (const definition of [Typed, Plain] as ErrorDefinition[]) {
        const thrown = definition.create(init as never)
        const normalizer = createNormalizer({ definitions: [definition] })
        assertAbsent(clientOutputs(normalizer.normalize(thrown)), canaries, seed)
        assertAbsent(clientOutputs(fail(definition, init as never)[1]), canaries, seed)
        const foreign = Object.assign(new Error(thrownText), {
          code: definition.identity.code,
          ...init,
        })
        assertAbsent(clientOutputs(normalizer.normalize(foreign)), canaries, seed)
        assertAbsent(clientOutputs(rebuildError(foreign, [definition])), canaries, seed)
      }
      assertAbsent(
        clientOutputs(createNormalizer({ parsers: [parser] }).normalize("parse me")),
        canaries,
        seed,
      )
    }
  })

  it("for arbitrary payloads read back", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const next = random(seed)
      const canaries: string[] = []
      const [a, b, c, d, e] = [word(next), word(next), word(next), word(next), word(next)]
      canaries.push(a, b, c, d, e)
      const sent = serializeError(fail(Plain)[1])
      const payload = {
        ...JSON.parse(JSON.stringify(sent)),
        public: {
          message: a,
          messageId: "app.plain",
          parameters: { undeclared: b },
          details: { note: c },
          fields: [{ path: [`${d} x`], code: e, message: a }],
        },
      }
      const read = deserializeError(payload, { definitions: [Plain] })
      expect(read.ok).toBe(true)
      assertAbsent(JSON.stringify(serializeError(read.error)), canaries, seed)
      const body = {
        code: "APP.PLAIN",
        detail: a,
        title: b,
        parameters: { undeclared: c },
        errors: [{ path: [`${d} x`], code: e, message: a, messageId: b }],
        retryable: true,
      }
      assertAbsent(clientOutputs(fromProblemDetails(body, [Plain])), canaries, seed)
      assertAbsent(clientOutputs(rebuildError(payload, [Plain])), canaries, seed)
      const unknown = deserializeError(payload)
      assertAbsent(JSON.stringify(serializeError(unknown.error)), canaries, seed)
    }
  })
})

describe("typed public parameters", () => {
  const good = {
    flag: false,
    count: -999_999_999_999,
    ratio: 0.5,
    day: "2026-02-28T10:00:00Z",
    color: "red",
    note: "a\u0000b\nc",
  }

  it("publishes each value that fits its declaration", () => {
    const [, error] = fail(Typed, { parameters: good })
    expect({ ...error.public.parameters }).toEqual({ ...good, note: "abc" })
    expect(error.public.message).toBe("Values false -999999999999 0.5 2026-02-28T10:00:00Z red abc")
  })

  it.each([
    ["flag", "true"],
    ["flag", 1],
    ["count", "5"],
    ["count", 1.5],
    ["count", 1e12],
    ["count", Number.NaN],
    ["ratio", 2],
    ["ratio", -0.1],
    ["ratio", Number.POSITIVE_INFINITY],
    ["day", "yesterday"],
    ["day", "2026-02-30"],
    ["day", 20260101],
    ["color", "green"],
    ["note", 5],
    ["note", { toString: () => "x" }],
  ])("drops %s = %s", (name, given) => {
    const [, error] = fail(Typed, { parameters: { [name]: given } })
    expect(error.public.parameters).toBeUndefined()
  })

  it("cuts text to its maxLength without splitting a character", () => {
    const [, error] = fail(Typed, { parameters: { note: `${"a".repeat(19)}\u{1f600}` } })
    expect(error.public.parameters?.["note"]).toBe("a".repeat(19))
  })

  it("publishes text as given", () => {
    const [, error] = fail(Typed, { parameters: { note: "a@b.example" } })
    expect(error.public.parameters?.["note"]).toBe("a@b.example")
  })

  it("runs no getter", () => {
    let ran = 0
    const parameters = Object.defineProperty({}, "flag", {
      enumerable: true,
      get: () => ++ran,
    })
    fail(Typed, { parameters })
    expect(ran).toBe(0)
  })

  it.each<[string, unknown]>([
    ["a list of names", ["a"]],
    ["an unknown type", { a: { type: "object" } }],
    ["text without a reason", { a: { type: "text" } }],
    ["a maxLength over 2000", { a: { type: "text", reason: "r", maxLength: 2001 } }],
    ["an empty enum", { a: { type: "enum", values: [] } }],
    ["a non-text enum value", { a: { type: "enum", values: [1] } }],
    ["min over max", { a: { type: "integer", min: 2, max: 1 } }],
    ["a bound that is not finite", { a: { type: "number", max: Number.NaN } }],
    ["a bad name", { "a b": { type: "boolean" } }],
    ["a spec that is not an object", { a: "boolean" }],
  ])("defineError refuses %s", (_label, parameters) => {
    expect(() =>
      defineError({
        ...base,
        code: "BAD",
        publicMessage: "Bad.",
        parameters: parameters as Record<string, ParameterSpec>,
      }),
    ).toThrow(TypeError)
  })

  it("refuses an undeclared placeholder", () => {
    expect(() => defineError({ ...base, code: "BAD", publicMessage: "{x}" })).toThrow(RangeError)
  })
})

describe("field problems", () => {
  it("keeps identifier segments and listed codes, and hides the rest", () => {
    const [, error] = fail(Plain, {
      fields: [
        { path: ["address", 0, "a@b.example"], code: "required" },
        { path: ["x", 1_000_000_000], code: "nope" as never },
      ],
    })
    expect(error.public.fields).toEqual([
      { path: ["address", 0, "?"], code: "required" },
      { path: ["x", "?"], code: "invalid" },
    ])
  })

  it.each([createStandardSchemaParser(), createValibotParser()])(
    "comes from the $id parser with no validator text",
    (parser) => {
      const error = createNormalizer({ parsers: [parser] }).normalize({
        issues: [
          {
            kind: "validation",
            type: "min_length",
            message: "zqsecret is too short",
            requirement: 8,
            path: [{ key: "password" }],
          },
        ],
      })
      expect(error.public.fields?.[0]?.path).toEqual(["password"])
      expect(clientOutputs(error)).not.toContain("zqsecret")
      expect(JSON.stringify(error.diagnostics)).not.toContain("zqsecret")
    },
  )

  it("sends nothing of a maintainer error's fields", () => {
    const Hidden = defineError({
      namespace: "APP",
      code: "HIDDEN",
      category: "runtime",
      audience: "maintainer",
    })
    const [, error] = fail(Hidden, { fields: [{ path: ["a"], code: "required" }] })
    expect(error.public.fields).toBeUndefined()
  })
})

describe("by default no thrown text is kept", () => {
  const boom = (): Error => {
    const error = new Error(
      "zqthrown failed\n    at zqfake (/zq/fake.js:1:1)\nzqlast line",
    ) as Error & { zqprop?: string }
    error.zqprop = "zqprop-value"
    return error
  }

  it("normalizeError keeps frames and no message line", () => {
    const error = normalizeError(boom())
    const text = JSON.stringify(error.diagnostics)
    expect(text).not.toContain("zqthrown")
    expect(text).not.toContain("zqfake")
    expect(text).not.toContain("zqlast")
    expect(error.diagnostics?.message).toBeUndefined()
    expect(error.diagnostics?.thrownType).toBe("Error")
    const lines = (error.diagnostics?.stack ?? "").split("\n")
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(line).toMatch(/^\s*at /)
    expect(error.diagnostics?.origin?.file).toContain("client-default-deny")
  })

  it("keeps no stack when the message cannot be told apart from the frames", () => {
    const error = new Error("zqfirst\n    at zqfake (/zq/fake.js:1:1)")
    void error.stack
    error.message = "changed"
    expect(JSON.stringify(normalizeError(error).diagnostics)).not.toContain("zqfake")
  })

  it("keeps the frames of a stack with no header", () => {
    const thrown = { message: "zqmsg", stack: "run@https://x.example/a.js:3:9\n@[native code]\n" }
    expect(normalizeError(thrown).diagnostics?.stack).toBe("run@https://x.example/a.js:3:9")
  })

  it("keeps no line of a stack that is only text", () => {
    const thrown = { message: "", stack: "Error: zqmsg@x.js:1:2" }
    expect(normalizeError(thrown).diagnostics?.stack).toBeUndefined()
  })

  it("normalizeError, tryCatch and thrown primitives keep nothing of the text", () => {
    const outputs = [
      normalizeError(boom()),
      normalizeError("zqthrown primitive"),
      tryCatch(() => {
        throw boom()
      })[1],
    ]
    for (const error of outputs) expect(JSON.stringify(error)).not.toContain("zqthrown")
  })

  it("keeps the message when full is asked for", () => {
    const error = normalizeError(boom(), { diagnostics: "full" })
    expect(error.diagnostics?.message).toContain("zqthrown")
  })

  it("keeps details given to create as server metadata", () => {
    const error = normalizeError(Plain.create({ details: { orderId: "o1" } }), {
      definitions: [Plain],
    })
    expect(error.diagnostics?.metadata?.["orderId"]).toBe("o1")
    expect(error.public).not.toHaveProperty("details")
  })
})
