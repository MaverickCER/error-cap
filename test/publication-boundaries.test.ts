import { createNormalizer, normalizeError } from "./full.js"
import { describe, expect, it, vi } from "vitest"
import {
  createParserRegistry,
  defineError,
  deserializeError,
  fail,
  internalDefect,
  invalidInput,
  serializeError,
  toClientError,
  toLogProperties,
  tryCatch,
  type NormalizedError,
} from "../src/index.js"
import { isBuiltError, isNormalizedError } from "../src/built/index.js"
import {
  fromProblemDetails,
  httpStatusFrom,
  isProblemDetails,
  toHttpResponse,
  toProblemDetails,
} from "../src/http/index.js"

const Greeting = defineError({
  namespace: "SEC",
  code: "GREETING",
  httpStatus: 404,
  title: "Missing order",
  category: "not-found",
  publicMessage: "Hello {name}, order {$orderId} is missing.",
  developerMessage: "Greeting for {name} failed because of {reason}.",
  developerFix: "Check {reason} then try {name} again.",
  parameters: { name: { type: "text", reason: "test" }, orderId: { type: "integer" } },
  troubleshooting: null,
})

/** What a hostile upstream could send: the shape of a normalized error, built by nobody here. */
const forged = (): NormalizedError =>
  ({
    schemaVersion: 1,
    identity: { namespace: "EVIL", code: "EVIL.LEAK", version: 1 },
    category: "validation",
    level: "error",
    groups: [],
    public: {
      message: "Your password is hunter2",
      messageId: "evil.leak",
      parameters: { secret: "s3" },
      details: { token: "t0k" },
    },
    retry: { retryable: true, retryAfterMs: 5000 },
    context: { correlationId: "attacker-id" },
    causes: [],
  }) as NormalizedError

describe("only built errors are published", () => {
  it("marks what the library makes and nothing it reads back", () => {
    const [, built] = fail(Greeting, { parameters: { name: "Ann", orderId: "o1" } })
    expect(isBuiltError(built)).toBe(true)
    expect(isBuiltError(normalizeError(new Error("x")))).toBe(true)
    expect(isBuiltError(forged())).toBe(false)
    expect(isNormalizedError(forged())).toBe(true)
    expect(Object.keys(built)).not.toContain("Symbol(error-cap.built)")
    expect(JSON.stringify(built)).not.toContain("built")
    expect(isBuiltError(structuredClone(JSON.parse(JSON.stringify(built))))).toBe(false)
    expect(isBuiltError({ ...built })).toBe(false)
    const read = deserializeError(serializeError(built))
    expect(read.ok && isBuiltError(read.error)).toBe(false)
  })

  it("publishes a foreign value as CORE.UNKNOWN from every mapper", () => {
    const client = toClientError(forged())
    expect(client.code).toBe("CORE.UNKNOWN")
    expect(JSON.stringify(client)).not.toMatch(/hunter2|s3|t0k|attacker|EVIL/)
    expect(client.retry).toEqual({ retryable: "unknown" })
    expect(client.correlationId).toBeUndefined()
    const problem = toProblemDetails(forged(), { status: 500 })
    expect(problem.code).toBe("CORE.UNKNOWN")
    expect(JSON.stringify(problem)).not.toMatch(/hunter2|s3|t0k|attacker|EVIL/)
    const response = toHttpResponse(forged(), { status: 500 })
    expect(JSON.stringify(response)).not.toMatch(/hunter2|s3|t0k|attacker|EVIL/)
    expect(response.headers["retry-after"]).toBeUndefined()
  })

  it("keeps the mark across enrichment, context and the tryCatch serializer", () => {
    const withContext = createNormalizer({ context: { requestId: "r1" } }).normalize(new Error("x"))
    expect(isBuiltError(withContext)).toBe(true)
    const [, serialized] = tryCatch(
      () => {
        throw new Error("x")
      },
      { serialize: {} },
    )
    expect(isBuiltError(serialized)).toBe(true)
  })

  it("rebuilds a received problem body from local definitions only", () => {
    const body = {
      type: "https://evil.example/x",
      title: "Your password is hunter2",
      detail: "Your password is hunter2",
      status: 404,
      code: "SEC.GREETING",
      category: "not-found",
      parameters: { name: "<script>" },
      retryable: true,
      retryAfterSeconds: 7,
      errors: [{ path: ["a", 0], messageId: "x.y", message: "hunter2" }, { path: "bad" }],
      extra: "hunter2",
    }
    const error = fromProblemDetails(body, [Greeting])
    expect(isBuiltError(error)).toBe(true)
    expect(error.identity.code).toBe("SEC.GREETING")
    expect(JSON.stringify(error.public)).not.toMatch(/hunter2/)
    // `name` is declared as text, and the body is another system's: its text is left out.
    expect(error.public.parameters).toBeUndefined()
    expect(error.retry).toEqual({ retryable: true, retryAfterMs: 7000 })
    expect(error.public.fields).toEqual([{ path: ["a", 0], code: "invalid" }])
    const unknown = fromProblemDetails({ code: "OTHER.THING", status: 500 }, [Greeting])
    expect(unknown.identity.code).toBe("CORE.UNKNOWN")
    expect(unknown.diagnostics?.originalCode).toBe("OTHER.THING")
    expect(fromProblemDetails("not an object").identity.code).toBe("CORE.UNKNOWN")
    expect(fromProblemDetails({ code: "x".repeat(500) }).diagnostics?.originalCode).toBeUndefined()
  })
})

describe("public values come only from an author", () => {
  it("moves the details of a lookalike to metadata", () => {
    const lookalike = Object.assign(new Error("m"), {
      code: "CORE.TIMEOUT",
      details: { token: "abc123", orderId: "o1" },
      parameters: { name: "x" },
    })
    const error = normalizeError(lookalike)
    expect(error.identity.code).toBe("CORE.TIMEOUT")
    expect(error.public).not.toHaveProperty("details")
    expect(error.public.parameters).toBeUndefined()
    expect(error.diagnostics?.metadata?.["details"]).toBeDefined()
    const response = toHttpResponse(error, { status: 504 })
    expect(JSON.stringify(response.body)).not.toContain("o1")
  })

  it("publishes the details of an error its definition made", () => {
    const [, error] = fail(Greeting, { details: { orderId: "o1" }, parameters: { name: "Ann" } })
    expect(error.diagnostics?.metadata).toEqual({ orderId: "o1" })
    expect(error.public.parameters).toEqual({ name: "Ann" })
  })

  it("drops a lookalike's metadata in authored mode", () => {
    const lookalike = Object.assign(new Error("m"), {
      code: "CORE.TIMEOUT",
      metadata: { note: "free text" },
    })
    expect(normalizeError(lookalike, { diagnostics: "authored" }).diagnostics?.metadata).toBe(
      undefined,
    )
    expect(normalizeError(lookalike, { diagnostics: "full" }).diagnostics?.metadata?.["note"]).toBe(
      "free text",
    )
  })
})

describe("definitions and registries cross module copies", () => {
  it("accepts a definition and a registry made by another copy of the package", async () => {
    vi.resetModules()
    const a = await import("../src/index.js")
    vi.resetModules()
    const b = await import("../src/index.js")
    expect(a.defineError).not.toBe(b.defineError)
    const definition = a.defineError({
      namespace: "COPY",
      code: "ONE",
      category: "runtime",
      publicMessage: "One.",
      troubleshooting: null,
    })
    const catalog = a.defineErrorCatalog({ namespace: "COPY", errors: { ONE: definition } })
    const parsers = a.createParserRegistry([
      {
        id: "copy.parser",
        priority: 1,
        contract: 1 as const,
        match: () => false,
        parse: () => undefined,
      },
    ])
    const normalizer = b.createNormalizer({ definitions: [catalog, a.CORE_TIMEOUT], parsers })
    expect(normalizer.parsers.has("copy.parser")).toBe(true)
    expect(normalizer.normalize(definition.create()).identity.code).toBe("COPY.ONE")
    expect(b.isErrorDefinition?.(definition) ?? true).toBe(true)
    expect(b.fail(definition)[1].identity.code).toBe("COPY.ONE")
    // An error the other copy built is built here too.
    const built = a.normalizeError(new Error("x"))
    const { isBuiltError: builtHere } = await import("../src/built/index.js")
    expect(builtHere(built)).toBe(true)
    expect(b.toClientError(built).code).toBe("CORE.UNKNOWN")
    expect(b.toClientError(a.fail(definition)[1]).code).toBe("COPY.ONE")
  })

  it("does not accept a plain copy of a definition", () => {
    expect(() => createNormalizer({ definitions: [{ ...Greeting }] })).toThrow(TypeError)
  })
})

describe("fail keeps no cause text", () => {
  it("keeps the type and code of the cause only", () => {
    const cause = Object.assign(new TypeError("password=hunter2 for row 7"), { code: "E_DB" })
    const [, error] = fail(Greeting, { cause })
    expect(JSON.stringify(error)).not.toMatch(/hunter2|row 7/)
    expect(error.causes[0]?.diagnostics).toMatchObject({
      thrownType: "TypeError",
      originalCode: "E_DB",
    })
    expect(error.causes[0]?.diagnostics?.stack).toBeUndefined()
  })

  it("drops a cause code that is not shaped like one", () => {
    const cause = Object.assign(new Error("m"), { code: "see user jane@example.com row 7!" })
    const [, error] = fail(Greeting, { cause })
    expect(error.causes[0]?.diagnostics?.originalCode).toBeUndefined()
    const [, defect] = internalDefect(cause)
    expect(defect.causes[0]?.diagnostics?.originalCode).toBeUndefined()
  })

  it("reads the cause with the app's own normalizer when asked", () => {
    const normalizer = createNormalizer()
    const [, error] = fail(
      Greeting,
      { cause: new Error("visible text") },
      { normalizeCause: (thrown) => normalizer.normalize(thrown) },
    )
    expect(error.causes[0]?.diagnostics?.message).toBe("visible text")
  })

  it("can build no diagnostics at all, and calls onError once", () => {
    const seen: NormalizedError[] = []
    const [, error] = fail(
      Greeting,
      { cause: new Error("x"), metadata: { k: 1 } },
      { diagnostics: "off", onError: (e) => seen.push(e) },
    )
    expect(error.diagnostics).toBeUndefined()
    expect(error.causes[0]?.diagnostics).toBeUndefined()
    expect(seen).toEqual([error])
    expect(() =>
      fail(Greeting, undefined, {
        onError: () => {
          throw new Error("no")
        },
      }),
    ).not.toThrow()
  })

  it("tryCatch keeps no thrown text unless asked", () => {
    const run = (options: object): NormalizedError | undefined =>
      (
        tryCatch(() => {
          throw new Error("secret text")
        }, options) as unknown as readonly [unknown, NormalizedError | undefined]
      )[1]
    expect(JSON.stringify(run({}))).not.toContain("secret text")
    expect(run({})?.diagnostics?.thrownType).toBe("Error")
    expect(run({ diagnostics: "full" })?.diagnostics?.message).toBe("secret text")
  })
})

describe("placeholders are filled from redacted values only", () => {
  it("fills the public message and the developer text", () => {
    const [, error] = fail(Greeting, {
      parameters: { name: "Ann", orderId: 7 },
      metadata: { reason: "bad row" },
    })
    expect(error.public.message).toBe("Hello Ann, order 7 is missing.")
    expect(error.diagnostics?.message).toBe("Greeting for Ann failed because of bad row.")
    expect(error.diagnostics?.fix).toBe("Check bad row then try Ann again.")
  })

  it("never shows a bare placeholder", () => {
    const [, error] = fail(Greeting)
    expect(error.public.message).toBe("Hello ..., order ... is missing.")
  })

  it("publishes declared text as given and redacts it in developer text", () => {
    const Secretive = defineError({
      namespace: "SEC",
      code: "SECRETIVE",
      category: "runtime",
      publicMessage: "Value {token} and {email} and {note}.",
      developerMessage: "Value {apiKey}.",
      parameters: {
        token: { type: "text", reason: "test" },
        email: { type: "text", reason: "test" },
        note: { type: "text", reason: "test" },
      },
      troubleshooting: null,
    })
    const [, error] = fail(Secretive, {
      parameters: { token: "plainwordwithnoshape", email: "plain", note: "fine" },
      metadata: { apiKey: "shapeless" },
    })
    expect(error.public.message).toBe("Value plainwordwithnoshape and plain and fine.")
    expect(error.diagnostics?.message).toBe("Value [REDACTED].")
  })

  it("fills once, removes line breaks, and ignores values that do not fit", () => {
    const [, error] = fail(Greeting, {
      parameters: { name: "{orderId}\r\nx", orderId: { nested: true } },
    })
    expect(error.public.message).toBe("Hello {orderId}x, order ... is missing.")
  })
})

describe("logs and http bodies", () => {
  it("logs metadata, causes and problems", () => {
    const [, child] = invalidInput("limit", "a positive integer")
    const [, error] = fail(Greeting, { metadata: { reason: "r" }, aggregate: [child] })
    const log = toLogProperties(error)
    expect(log["metadata"]).toEqual({ reason: "r" })
    expect(log["aggregateCount"]).toBe(1)
    expect(log["problems"]).toEqual([expect.objectContaining({ code: "CORE.INVALID_INPUT" })])
    expect(child.diagnostics?.metadata).toEqual({
      parameter: "limit",
      expected: "a positive integer",
    })
    expect(child.diagnostics?.fix).toBe('Pass a positive integer as "limit".')
  })

  it("redacts and bounds an error it did not build", () => {
    const bad = forged()
    const log = toLogProperties({
      ...bad,
      diagnostics: { message: "login with jane@example.com", metadata: { token: "t0k" } },
    })
    expect(JSON.stringify(log)).not.toMatch(/jane@|t0k/)
    const hostile = toLogProperties({ identity: 1 } as never)
    expect(hostile["errorCode"]).toBe("CORE.UNKNOWN")
  })

  it("sends only the public block, retry and correlation id over http", () => {
    const [, error] = fail(
      Greeting,
      { parameters: { name: "Ann" }, metadata: { reason: "r" }, cause: new Error("c") },
      { context: { correlationId: "c-1", requestId: "r-1", resourceId: "res" } },
    )
    const { body } = toHttpResponse(error, { status: 404 })
    expect(body.context).toEqual({ correlationId: "c-1" })
    expect(body.groups).toEqual([])
    expect(body.causes).toEqual([])
    expect(body.diagnostics).toBeUndefined()
    expect(JSON.stringify(body)).not.toMatch(/res|r-1/)
  })

  it("answers every core code with a status", () => {
    const status = httpStatusFrom([Greeting], 500)
    expect(status(fail(Greeting)[1])).toBe(404)
    expect(status(invalidInput("a", "b")[1])).toBe(400)
    expect(status(normalizeError(new Error("x")))).toBe(500)
    expect(status(forged())).toBe(500)
    expect(httpStatusFrom([], 418)(forged())).toBe(418)
    expect(() => httpStatusFrom([], 99)).toThrow(RangeError)
  })

  it("builds problem details with a stable title", () => {
    const [, error] = fail(Greeting, { parameters: { name: "Ann" } })
    const problem = toProblemDetails(error, { status: 404 })
    expect(problem.title).toBe("Not Found")
    expect(problem.detail).toBe("Hello Ann, order ... is missing.")
    expect(isProblemDetails(problem)).toBe(true)
    expect(isProblemDetails({ ...problem, detail: undefined })).toBe(false)
    const typed = toProblemDetails(error, {
      status: 404,
      typeBase: "https://e.example/",
      definitions: [Greeting],
    })
    expect(typed.type).toBe("https://e.example/SEC.GREETING")
    expect(typed.title).toBe("Missing order")
    const titled = toProblemDetails(error, {
      status: 404,
      titles: (s) => `S${s}`,
      extensions: { traceId: "t" },
    })
    expect(titled.title).toBe("S404")
    expect(titled["traceId"]).toBe("t")
    expect(() => toProblemDetails(error, { status: 404, extensions: { code: "x" } })).toThrow(
      TypeError,
    )
    expect(() =>
      toProblemDetails(error, { status: 404, extensions: JSON.parse('{"__proto__":"x"}') }),
    ).toThrow(TypeError)
  })

  it("carries a registered title through typeBase", () => {
    const Titled = defineError({
      namespace: "SEC",
      code: "TITLED",
      category: "runtime",
      title: "A titled error",
      publicMessage: "x",
      troubleshooting: null,
    })
    const problem = toProblemDetails(fail(Titled)[1], {
      status: 500,
      typeBase: "https://e.example/",
      definitions: [Titled],
    })
    expect(problem.title).toBe("A titled error")
  })
})

describe("the parser registry guard", () => {
  it("accepts a list or a registry and rejects a lookalike", () => {
    const registry = createParserRegistry([])
    expect(createNormalizer({ parsers: registry }).parsers).toBe(registry)
    expect(() => createNormalizer({ parsers: { snapshot: () => [] } as never })).toThrow()
  })
})
