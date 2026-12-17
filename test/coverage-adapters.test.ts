import { markBuilt } from "../src/built/index.js"
import { readFile } from "node:fs/promises"
import { rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  createMessageResolver,
  createNormalizer,
  createRedactionPolicy,
  defineError,
  enrichError,
  normalizeError,
  type ErrorParser,
  type NormalizedError,
  type ParserContext,
} from "../src/index.js"
import { createDatabaseErrorParser, type DatabaseDriver } from "../src/database/index.js"
import { createFetchErrorParser, normalizeHttpResponse } from "../src/fetch/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"
import { issuesResult, readIssueItems } from "../src/issue-list/index.js"
import { attachSourceSnippet } from "../src/node/index.js"
import {
  createStandardSchemaParser,
  normalizeValidationIssues,
  VALIDATION_INVALID_INPUT,
} from "../src/standard-schema/index.js"
import { createStripeErrorParser, stripeErrors } from "../src/stripe/index.js"
import { createValibotParser, normalizeValibotIssues } from "../src/valibot/index.js"
import { tempDir } from "./temp-dir.js"

/** The real parser context a normalizer hands to parsers, captured for direct parser calls. */
function parserContext(): ParserContext {
  let context: ParserContext | undefined
  const spy: ErrorParser = {
    id: "spy",
    priority: 1,
    contract: 1 as const,
    match: (_input, ctx) => {
      context = ctx
      return false
    },
    parse: () => undefined,
  }
  createNormalizer({ parsers: [spy] }).normalize({})
  if (context === undefined) throw new Error("no context")
  return context
}

describe("parser contract", () => {
  it("every adapter parse() returns undefined for input it does not recognize", () => {
    const parsers: ErrorParser[] = [
      createStripeErrorParser(),
      createFetchErrorParser(),
      createDatabaseErrorParser({ driver: "postgres" }),
      createStandardSchemaParser(),
      createValibotParser(),
    ]
    for (const parser of parsers)
      for (const input of [undefined, null, 7, "text", {}, { issues: [] }]) {
        expect(parser.match(input, parserContext())).toBe(false)
        expect(parser.parse(input, parserContext())).toBeUndefined()
      }
  })

  it("uses the given id and priority, and the documented defaults otherwise", () => {
    const made = (o: { id?: string; priority?: number }): ErrorParser[] => [
      createStripeErrorParser(o),
      createFetchErrorParser(o),
      createDatabaseErrorParser({ driver: "mysql", ...o }),
      createStandardSchemaParser(o),
      createValibotParser(o),
    ]
    expect(made({}).map((p) => [p.id, p.priority])).toEqual([
      ["stripe", 100],
      ["fetch.network", 90],
      ["database.mysql", 80],
      ["standard-schema", 50],
      ["valibot", 60],
    ])
    expect(made({ id: "mine", priority: 3 }).map((p) => [p.id, p.priority])).toEqual(
      Array.from({ length: 5 }, () => ["mine", 3]),
    )
  })
})

describe("database code tables", () => {
  const codes: Record<DatabaseDriver, [Record<string, unknown>, Record<string, string>]> = {
    postgres: [
      { severity: "ERROR" },
      {
        "23505": "UNIQUE_VIOLATION",
        "23503": "CONSTRAINT_VIOLATION",
        "40001": "SERIALIZATION_FAILURE",
        "40P01": "DEADLOCK",
        "08001": "CONNECTION_FAILED",
        "53300": "RESOURCE_EXHAUSTED",
      },
    ],
    sqlite: [
      {},
      {
        SQLITE_CONSTRAINT_UNIQUE: "UNIQUE_VIOLATION",
        SQLITE_CONSTRAINT_PRIMARYKEY: "UNIQUE_VIOLATION",
        SQLITE_CONSTRAINT_FOREIGNKEY: "CONSTRAINT_VIOLATION",
        SQLITE_BUSY: "BUSY",
        SQLITE_LOCKED: "BUSY",
        SQLITE_CANTOPEN: "CONNECTION_FAILED",
        SQLITE_CANTOPEN_ISDIR: "CONNECTION_FAILED",
        SQLITE_BUSY_SNAPSHOT: "BUSY",
        SQLITE_LOCKED_SHAREDCACHE: "BUSY",
        SQLITE_CONSTRAINT_ROWID: "UNIQUE_VIOLATION",
      },
    ],
    mysql: [
      { sqlState: "23000" },
      {
        ER_DUP_ENTRY: "UNIQUE_VIOLATION",
        ER_LOCK_DEADLOCK: "DEADLOCK",
        ER_NO_REFERENCED_ROW_2: "CONSTRAINT_VIOLATION",
        ER_ROW_IS_REFERENCED_2: "CONSTRAINT_VIOLATION",
        ER_BAD_NULL_ERROR: "CONSTRAINT_VIOLATION",
        ER_NO_REFERENCED_ROW: "CONSTRAINT_VIOLATION",
        ER_ROW_IS_REFERENCED: "CONSTRAINT_VIOLATION",
        ER_DUP_KEY: "UNIQUE_VIOLATION",
        ER_DUP_UNIQUE: "UNIQUE_VIOLATION",
        ER_DUP_ENTRY_WITH_KEY_NAME: "UNIQUE_VIOLATION",
        PROTOCOL_CONNECTION_LOST: "CONNECTION_FAILED",
      },
    ],
  }

  it.each(Object.keys(codes) as DatabaseDriver[])("maps every %s code", (driver) => {
    const [shape, table] = codes[driver]
    const n = createNormalizer({ parsers: [createDatabaseErrorParser({ driver })] })
    for (const [code, name] of Object.entries(table))
      expect([code, n.normalize({ code, ...shape }).identity.code]).toEqual([
        code,
        `DATABASE.${name}`,
      ])
  })

  it("leaves codes outside the table, and other drivers' codes, unknown", () => {
    const cases: [DatabaseDriver, Record<string, unknown>][] = [
      ["postgres", { code: "42601", severity: "ERROR" }],
      ["postgres", { code: 23505, severity: "ERROR" }],
      ["sqlite", { code: "SQLITE_IOERR" }],
      ["sqlite", { code: "ER_DUP_ENTRY", errno: 1 }],
      ["mysql", { code: "ER_PARSE_ERROR", errno: 1064 }],
    ]
    for (const [driver, input] of cases) {
      const n = createNormalizer({ parsers: [createDatabaseErrorParser({ driver })] })
      expect(n.normalize(input).identity.code).toBe("CORE.UNKNOWN")
    }
  })

  it("records constraint, table and schema names in diagnostics only", () => {
    const n = createNormalizer({ parsers: [createDatabaseErrorParser({ driver: "postgres" })] })
    const e = n.normalize({ code: "23505", schema: "tenant_a", table: "t1", constraint: 5 })
    expect(e.diagnostics?.metadata).toMatchObject({ schema: "tenant_a", table: "t1" })
    expect(e.diagnostics?.metadata).not.toHaveProperty("constraint")
    expect(JSON.stringify(e.public)).not.toContain("tenant_a")
  })
})

describe("fetch parser", () => {
  const n = createNormalizer({ parsers: [createFetchErrorParser()] })

  it("ignores a cause whose code is unknown or not a string", () => {
    for (const cause of [{ code: "EWHATEVER" }, { code: 5 }, "ECONNREFUSED", null])
      expect(n.normalize({ cause }).identity.code).toBe("CORE.UNKNOWN")
  })

  it("prefers a known own code and records it", () => {
    const e = n.normalize({ code: "EAI_AGAIN", cause: { code: "ECONNREFUSED" } })
    expect(e.identity.code).toBe("NETWORK.DNS_FAILED")
    expect(e.diagnostics?.originalCode).toBe("EAI_AGAIN")
    expect(e.diagnostics?.source).toBe("fetch")
  })
})

describe("normalizeHttpResponse", () => {
  const after = (headers: unknown, now?: () => number): number | undefined =>
    normalizeHttpResponse(
      { status: 503, headers: headers as Record<string, string> },
      now === undefined ? {} : { now },
    ).retry.retryAfterMs

  it("ignores absent, non-string, unrelated and unparsable Retry-After values", () => {
    expect(after(null)).toBeUndefined()
    expect(after({ "content-type": "text/html" })).toBeUndefined()
    expect(after({ "retry-after": 5 })).toBeUndefined()
    expect(after({ get: () => 5 })).toBeUndefined()
    expect(after({ "retry-after": "soon" }, () => 0)).toBeUndefined()
    expect(after({ "retry-after": "1.5" })).toBeUndefined()
  })

  it("never runs a header getter and survives headers that refuse to list keys", () => {
    let ran = false
    const getter = {
      get "retry-after"() {
        ran = true
        return "9"
      },
    }
    expect(after(getter)).toBeUndefined()
    expect(ran).toBe(false)
    const hostile = new Proxy(
      {},
      {
        ownKeys: () => {
          throw new Error("no")
        },
      },
    )
    expect(after(hostile)).toBeUndefined()
  })

  it("never reports a negative delay for a date in the past", () => {
    expect(after({ "retry-after": " Thu, 01 Jan 2026 00:00:00 GMT " }, () => 4e12)).toBe(0)
  })

  it("keeps the delay a body parser already set", () => {
    const parser: ErrorParser = {
      id: "own-delay",
      priority: 1,
      contract: 1 as const,
      match: () => true,
      parse: () => ({
        definition: stripeErrors.RATE_LIMITED,
        retry: { retryable: true, retryAfterMs: 5 },
      }),
    }
    const e = normalizeHttpResponse(
      { status: 429, headers: { "retry-after": "7" } },
      { normalizer: createNormalizer({ parsers: [parser] }) },
    )
    expect(e.retry.retryAfterMs).toBe(5)
  })

  it("adds no diagnostics when the normalizer builds none, and still reads Retry-After", () => {
    const e = normalizeHttpResponse(
      { status: 500, headers: { "retry-after": "2" } },
      { diagnostics: "off" },
    )
    expect("diagnostics" in e).toBe(false)
    expect(e.retry.retryAfterMs).toBe(2000)
    expect(Object.isFrozen(e)).toBe(true)
  })

  it("adds the http record when the body left no other metadata, and caps the status text", () => {
    const body = new Error("x")
    Object.defineProperty(body, "name", { value: 5 })
    const e = normalizeHttpResponse(
      { status: 500, statusText: "a".repeat(300), body },
      { diagnostics: "full" },
    )
    expect(e.diagnostics?.metadata).toEqual({
      http: { status: 500, statusText: "a".repeat(100) },
    })
  })
})

describe("http transport", () => {
  const invalid = normalizeValidationIssues([{ message: "Required", path: ["email"] }])

  it("passes the redaction policy and the limits to the serializer", () => {
    const sent = enrichError(invalid, { correlationId: "corr-4815" })
    const redaction = createRedactionPolicy({ patterns: [/4815/], replacement: "[HIDDEN]" })
    const hidden = toHttpResponse(sent, { status: 422, redaction })
    expect(hidden.body.context?.correlationId).toBe("corr-[HIDDEN]")
    const small = toHttpResponse(sent, { status: 422, limits: { maxStringLength: 5 } })
    expect(small.body.context?.correlationId).toBe("corr-")
  })

  it("omits optional headers that do not apply", () => {
    const e = markBuilt({
      ...normalizeError("x"),
      retry: { retryable: true as const, retryAfterMs: 1 },
    })
    const r = toHttpResponse(e, { status: 503, retryAfter: false, correlationHeader: "X-Id" })
    expect(Object.keys(r.headers)).toEqual([
      "content-type",
      "x-content-type-options",
      "content-security-policy",
      "referrer-policy",
      "cache-control",
    ])
    expect(Object.isFrozen(r.headers)).toBe(true)
  })

  it("carries the next step, message id, field errors and parameters into problem details", () => {
    const fields = toProblemDetails(invalid, { status: () => 422, typeBase: "https://e.test/" })
    expect(fields.type).toBe("https://e.test/VALIDATION.INVALID_INPUT")
    expect(fields.messageId).toBe("validation.invalid_input")
    const resolver = createMessageResolver({
      defaultLocale: "en",
      messages: { "validation.invalid_input.troubleshooting": { en: "Fix the marked fields." } },
    })
    const localized = toProblemDetails(invalid, { status: 422, resolver })
    expect(localized.nextStep?.text).toBe("Fix the marked fields.")
    expect(localized.nextStep?.action).toBe("fix-input")
    expect(localized).not.toHaveProperty("messageId")
    expect(fields.errors).toEqual([expect.objectContaining({ path: ["email"] })])
    expect(fields).not.toHaveProperty("parameters")

    const balance = defineError({
      namespace: "PAY",
      code: "LOW",
      category: "payment",
      publicMessage: "You need {amount} more.",
      parameters: { amount: { type: "integer" } },
      troubleshooting: null,
    })
    const parser: ErrorParser = {
      id: "balance",
      priority: 1,
      contract: 1 as const,
      match: () => true,
      parse: () => ({ definition: balance, parameters: { amount: 3 } }),
    }
    const p = toProblemDetails(createNormalizer({ parsers: [parser] }).normalize({}), {
      status: 402,
    })
    expect(p.parameters).toEqual({ amount: 3 })
    expect(p.detail).toBe("You need 3 more.")
    expect(p).not.toHaveProperty("nextStep")
    expect(p).not.toHaveProperty("errors")
    expect(p).not.toHaveProperty("instance")
  })

  it("rejects non-integer statuses", () => {
    expect(() => toHttpResponse(invalid, { status: 200.5 })).toThrow(RangeError)
    expect(() => toProblemDetails(invalid, { status: () => 600 })).toThrow(RangeError)
  })
})

describe("stripe evidence", () => {
  const n = createNormalizer({ parsers: [createStripeErrorParser()] })

  it("keeps a string payment intent, doc url and camelCase fields in diagnostics only", () => {
    // Adapter strings that are not identifiers, such as a link, are kept only with "full".
    const full = createNormalizer({ parsers: [createStripeErrorParser()], diagnostics: "full" })
    const e = full.normalize({
      raw: {},
      type: "card_error",
      declineCode: "expired_card",
      requestId: "req_9",
      doc_url: "https://stripe.test/docs/expired",
      payment_intent: "pi_9",
      status: 402,
    })
    expect(e.identity.code).toBe("STRIPE.CARD_EXPIRED")
    expect(e.diagnostics?.metadata).toMatchObject({
      docUrl: "https://stripe.test/docs/expired",
      paymentIntentId: "pi_9",
      requestId: "req_9",
      statusCode: 402,
    })
    expect(JSON.stringify(e.public)).not.toMatch(/pi_9|req_9|stripe\.test/)
  })

  it("drops empty and non-finite evidence", () => {
    const e = n.normalize({
      raw: {},
      type: "api_error",
      code: "",
      statusCode: Number.NaN,
      payment_intent: 4,
    })
    expect(e.identity.code).toBe("STRIPE.API_ERROR")
    expect(e.diagnostics?.originalCode).toBe("api_error")
    expect(e.diagnostics?.metadata).not.toHaveProperty("statusCode")
    expect(e.diagnostics?.metadata).not.toHaveProperty("paymentIntentId")
  })

  it("matches overrides by type key, and lists override definitions in produces", () => {
    const own = defineError({
      namespace: "APP",
      code: "BILLING_DOWN",
      category: "unavailable",
      publicMessage: "Billing is down.",
      troubleshooting: null,
    })
    const parser = createStripeErrorParser({ overrides: { "type:api_error": own } })
    expect(parser.produces).toContain(own)
    expect(
      createNormalizer({ parsers: [parser] }).normalize({ raw: {}, type: "StripeAPIError" })
        .identity.code,
    ).toBe("APP.BILLING_DOWN")
  })
})

describe("validation adapters", () => {
  it("turns symbol path keys into text and drops unusable segments", () => {
    const e = normalizeValidationIssues([
      {
        message: "m",
        path: [Symbol("a"), { key: Symbol("b") }, { key: {} }, null, true, {}, "c"],
      },
    ])
    expect(e.public.fields).toEqual([{ path: ["?", "?", "c"], code: "invalid" }])
  })

  it("accepts plain Valibot path keys and drops unusable segments", () => {
    const e = normalizeValibotIssues([
      { kind: "schema", type: "string", message: "m", path: ["a", 1, null, true, { key: "b" }] },
    ])
    expect(e.public.fields).toEqual([{ path: ["a", 1, "b"], code: "string" }])
  })

  it("sends a problem code only when it is listed, and survives a throwing callback", () => {
    const e = createNormalizer({
      parsers: [
        createStandardSchemaParser({
          problemCode: ({ message }) => {
            if (message === "boom") throw new Error("no")
            return message === "bad-id" ? ("form.email" as never) : "email"
          },
        }),
      ],
    }).normalize({
      issues: [
        { message: "boom", path: ["a"] },
        { message: "bad-id", path: ["b"] },
        { message: "ok", path: ["c"] },
      ],
    })
    expect(e.public.fields).toEqual([
      { path: ["a"], code: "invalid" },
      { path: ["b"], code: "invalid" },
      { path: ["c"], code: "email" },
    ])
  })

  it("uses the caller's parsers instead of the default one", () => {
    for (const normalize of [normalizeValidationIssues, normalizeValibotIssues]) {
      const e = normalize([{ kind: "schema", type: "string", message: "m" }], { parsers: [] })
      expect(e.identity.code).toBe("CORE.UNKNOWN")
    }
  })

  it("declines an issue list it cannot read instead of failing", () => {
    const issues = new Proxy([{ message: "m" }], {
      getOwnPropertyDescriptor(target, key) {
        if (key === "0") throw new Error("hostile")
        return Reflect.getOwnPropertyDescriptor(target, key)
      },
    })
    expect(readIssueItems({ issues }, parserContext())).toBeUndefined()
    const e = createNormalizer({ parsers: [createStandardSchemaParser()] }).normalize({ issues })
    expect(e.identity.code).toBe("CORE.UNKNOWN")
    expect(e.truncated).toContainEqual(expect.objectContaining({ kind: "inspection-failed" }))
  })

  it("declines when the property budget leaves no issue to read", () => {
    const e = normalizeValibotIssues([{ kind: "schema", type: "string", message: "m" }], {
      limits: { maxInspectedProperties: 2 },
    })
    expect(e.identity.code).toBe("CORE.UNKNOWN")
  })

  it("adds a truncation record only when issues were left out", () => {
    const counts = (kept: number, total: number) =>
      issuesResult(VALIDATION_INVALID_INPUT, { kept, total }, [], {}).truncations
    expect(counts(2, 2)).toBeUndefined()
    expect(counts(2, 5)).toEqual([{ kind: "validation-issues", omitted: 3 }])
  })
})

describe("attachSourceSnippet", () => {
  let dir: string
  let file: string
  beforeAll(() => {
    dir = tempDir("ecnode-")
    file = join(dir, "boom.js")
    writeFileSync(
      file,
      'const password = "hunter2"\nthrow new Error("boom")\n// jane@example.com\n',
    )
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const at = (location: string): NormalizedError => {
    const error = new Error("boom")
    Object.defineProperty(error, "stack", { value: `Error: boom\n    at run (${location}:2:7)` })
    return normalizeError(error)
  }

  it("reads the file, by path or file URL, and redacts the snippet", async () => {
    for (const location of [file, pathToFileURL(file).href]) {
      const e = await attachSourceSnippet(at(location), { read: (f) => readFile(f, "utf8") })
      expect(e.diagnostics?.snippet?.at).toBe("n")
      expect(e.diagnostics?.snippet?.before).toMatch(/throw $/)
      expect(e.diagnostics?.snippet?.after).toMatch(/^ew Error/)
      expect(JSON.stringify(e.diagnostics?.snippet)).not.toMatch(/jane@/)
      expect(Object.isFrozen(e)).toBe(true)
    }
  })

  it("applies a custom redaction policy", async () => {
    const e = await attachSourceSnippet(at(file), {
      read: (f) => readFile(f, "utf8"),
      redaction: createRedactionPolicy({ patterns: [/boom/], replacement: "[X]" }),
    })
    expect(e.diagnostics?.snippet?.after).toContain('Error("[X]")')
  })

  it("uses the reader with a plain path", async () => {
    const seen: string[] = []
    const e = await attachSourceSnippet(at(pathToFileURL(file).href), {
      read: (path) => {
        seen.push(path)
        return Promise.resolve("a\noriginal source")
      },
    })
    expect(seen).toEqual([file])
    expect(e.diagnostics?.snippet).toEqual({ before: "a\norigin", at: "a", after: "l source" })
  })

  it("returns the same error when nothing can be read", async () => {
    const none = normalizeError("no stack")
    const read = (f: string): Promise<string | undefined> => readFile(f, "utf8")
    expect(await attachSourceSnippet(none, { read })).toBe(none)
    const missing = at(join(dir, "missing.js"))
    expect(await attachSourceSnippet(missing, { read })).toBe(missing)
    const badUrl = at("file://remote-host/x.js")
    expect(await attachSourceSnippet(badUrl, { read })).toBe(badUrl)
    const present = at(file)
    expect(await attachSourceSnippet(present, { read: () => Promise.resolve(undefined) })).toBe(
      present,
    )
    expect(
      await attachSourceSnippet(present, { read: () => Promise.reject(new Error("denied")) }),
    ).toBe(present)
  })
})
