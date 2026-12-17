import { normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import { markBuilt } from "../src/built/index.js"
import {
  createRedactionPolicy,
  defineError,
  fail,
  normalizeErrorsBaseUrl,
  serializeError,
  toClientError,
  tryCatch,
  type TryCatchOptions,
} from "../src/index.js"
import {
  isProblemDetails,
  toHttpResponse,
  toProblemDetails,
  toProblemResponse,
} from "../src/http/index.js"

const Order = defineError({
  namespace: "APP",
  code: "ORDER",
  category: "validation",
  publicMessage: "Incorrect password: try again, or mail help@acme.com.",
  troubleshooting: null,
})
const Shipped = defineError({
  namespace: "APP",
  code: "SHIPPED",
  category: "validation",
  publicMessage: "Shipped.",
  troubleshooting: null,
  parameters: { orderId: { type: "text", reason: "test" } },
})
const messageOf = (text: string) => normalizeError(new Error(text)).diagnostics?.message
const body = (length: number) => "Ab3".repeat(length).slice(0, length)
const CARD = "4111 1111 1111 1111"

describe("card numbers beside other values", () => {
  it.each([
    [`client 10.0.0.1 4111111111111111 declined`],
    [`client 10.0.0.1 ${CARD} declined`],
    [`${CARD} 10.0.0.1`],
    [`123-45-6789 ${CARD}`],
    [`${CARD} 123-45-6789`],
    [`2001:db8::1 ${CARD}`],
    [`charge ${CARD} 12/27`],
    [`order 20261214 ${CARD}`],
    [`4111-1111-1111-1111-12`],
    [`amex 3782 822463 10005 0827`],
  ])("hides the card in %j", (text) => {
    expect(messageOf(text)).not.toMatch(/4111|822463/)
  })

  it("keeps it out of public details", () => {
    const [, error] = fail(Order, { details: { note: `from 10.0.0.1 ${CARD} 10/27` } })
    expect(JSON.stringify(serializeError(error))).not.toContain("1111 1111")
  })

  it("leaves a list of small numbers alone", () => {
    const text = "sizes 1 2 3 4 5 6 7 8 9 10 11 12 13 14"
    expect(messageOf(text)).toBe(text)
  })
})

describe("more credential shapes", () => {
  it.each([
    [
      "a PGP key block",
      "-----BEGIN PGP PRIVATE KEY BLOCK-----\nQmFkS2V5\n-----END PGP PRIVATE KEY BLOCK-----",
      "QmFkS2V5",
    ],
    ["an encrypted JWE", "eyJhbGciOiJkaXIifQ..aXZpdg.Y2lwaGVy.dGFn", "Y2lwaGVy"],
    ["an IPv6 after a label", "client_ip:2001:db8::1", "db8"],
    ["a percent-encoded token", `key%3Dghp_${body(36)}`, body(36)],
    ["a JSON-escaped token", `{"a":"x\\nAKIAIOSFODNN7EXAMPLE"}`, "IOSFODNN7"],
  ])("hides %s", (_name, text, secret) => {
    expect(messageOf(text)).not.toContain(secret)
  })

  it("applies a sticky custom pattern everywhere", () => {
    const redaction = createRedactionPolicy({ patterns: [/sekret\d+/y] })
    const error = normalizeError(new Error("a sekret1 and sekret2"), { redaction })
    expect(error.diagnostics?.message).toBe("a [REDACTED] and [REDACTED]")
  })

  it("keeps the host of a URL whose user name looks like a key", () => {
    expect(messageOf(["https://x-access-token", "abc123@github.com/o/r.git"].join(":"))).toBe(
      "https://[REDACTED]@github.com/o/r.git",
    )
  })
})

describe("definition text survives serialization", () => {
  it("matches what toClientError says", () => {
    const [, error] = fail(Order)
    const client = toClientError(error).message
    expect(serializeError(error).public.message).toBe(client)
    expect(toHttpResponse(error, { status: 400 }).body.public.message).toBe(client)
  })
})

describe("tryCatch keeps the caller's redaction when serializing fails", () => {
  it("does not publish a value the policy hides", () => {
    const [, error] = tryCatch(
      (): never => {
        throw Order.create({ details: { customerNote: "Jane lives at number 4" } })
      },
      {
        definitions: [Order],
        serialize: {
          redaction: createRedactionPolicy({ keys: ["customerNote"] }),
          limits: { maxInspectedProperties: 5 },
        },
      },
    )
    expect(JSON.stringify(error)).not.toContain("Jane")
  })

  it("types options that may hold a timeout as possibly asynchronous", () => {
    const run = (options: TryCatchOptions): void => {
      // @ts-expect-error the result may be a promise, so it cannot be destructured straight away
      const [data] = tryCatch(() => 1, options)
      void data
    }
    expect(typeof run).toBe("function")
  })
})

describe("problem details members", () => {
  const problem = toProblemDetails(fail(Order)[1], { status: 400 })

  it.each([
    ["a header in retryAfterSeconds", { retryAfterSeconds: "1\r\nset-cookie: a=b" }],
    ["a fraction", { retryAfterSeconds: 1.5 }],
    ["a negative delay", { retryAfterSeconds: -1 }],
    ["errors that are not a list", { errors: 5 }],
    ["a numeric messageId", { messageId: 7 }],
    ["parameters that are not a record", { parameters: [] }],
  ])("rejects %s", (_name, extra) => {
    expect(isProblemDetails({ ...problem, ...extra })).toBe(false)
  })

  it("keeps an enormous delay a plain number of seconds", () => {
    const [, error] = fail(Order)
    const slow = markBuilt({ ...error, retry: { retryable: true as const, retryAfterMs: 1e300 } })
    expect(toProblemDetails(slow, { status: 429 }).retryAfterSeconds).toBe(31_536_000)
    expect(toHttpResponse(slow, { status: 429 }).headers["retry-after"]).toBe("31536000")
    expect(toProblemResponse(toProblemDetails(slow, { status: 429 })).status).toBe(429)
  })
})

describe("never throwing", () => {
  it.each([[{ context: { requestId: "" } }], [{ limits: { maxCauseDepth: 0 } }]])(
    "fail keeps the code with the bad options %j",
    (options) => {
      expect(fail(Order, {}, options)[1].identity.code).toBe("APP.ORDER")
    },
  )

  it("serializes a huge tree that was normalized with raised limits", () => {
    const details = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [
        `k${i}`,
        Object.fromEntries(Array.from({ length: 12 }, (_u, j) => [`f${j}`, j])),
      ]),
    )
    const errors = Array.from({ length: 50 }, () => Order.create({ details }))
    const error = normalizeError(new AggregateError(errors, "many"), {
      definitions: [Order],
      limits: { maxInspectedProperties: 1_000_000 },
    })
    expect(() => toHttpResponse(error, { status: 500 })).not.toThrow()
    expect((serializeError(error, { diagnostics: true }).truncated ?? []).length).toBeGreaterThan(0)
  })

  it("trims trailing slashes in linear time", () => {
    const start = performance.now()
    normalizeErrorsBaseUrl(`https://a.com/${"/".repeat(256_000)}x`)
    expect(performance.now() - start).toBeLessThan(20_000)
  })
})

describe("large diagnostics leave public fields alone", () => {
  it("keeps ids and a cause's public values", () => {
    const metadata = Object.fromEntries(
      Array.from({ length: 35 }, (_, i) => [`m${i}`, "word ".repeat(14_000)]),
    )
    const error = normalizeError(
      Order.create({ metadata, cause: Shipped.create({ parameters: { orderId: "o1" } }) }),
      { definitions: [Order, Shipped], context: { requestId: "r1", correlationId: "c1" } },
    )
    expect(error.context).toEqual({ requestId: "r1", correlationId: "c1" })
    expect(error.causes[0]?.public.parameters).toEqual({ orderId: "o1" })
  })
})
