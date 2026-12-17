import { describe, expect, it } from "vitest"
import { buildError } from "../src/build-error/index.js"
import { defineError, type NormalizedError } from "../src/index.js"
import { normalizeHttpResponse } from "../src/fetch/index.js"
import { toHttpResponse, toProblemDetails, toProblemResponse } from "../src/http/index.js"

const Item = defineError({
  namespace: "FUZZ",
  code: "ITEM",
  category: "not-found",
  publicMessage: "Item {name} is missing.",
  troubleshooting: null,
  parameters: { name: { type: "text", reason: "test" } },
  httpStatus: 404,
})

// A small seeded generator, so a failure repeats.
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const ALPHABET = [
  "a",
  "Z",
  "0",
  " ",
  "\r",
  "\n",
  "\u2028",
  "\u2029",
  "\u0000",
  "\u007f",
  "\u0085",
  ":",
  "/",
  "%",
  "\\",
  '"',
  "<",
  "é",
  "😀",
  "\u200b",
  "\u202e",
]
const text = (r: () => number, max: number): string => {
  let out = ""
  for (let i = Math.floor(r() * max); i > 0; i--) out += ALPHABET[Math.floor(r() * ALPHABET.length)]
  return out
}
const hostile = (r: () => number): unknown => {
  const pick = Math.floor(r() * 9)
  if (pick === 0) return undefined
  if (pick === 1) return null
  if (pick === 2) return Number.NaN
  if (pick === 3) return Math.floor((r() - 0.3) * 1000)
  if (pick === 4) return text(r, 40)
  if (pick === 5) return {}
  if (pick === 6) return () => hostile(r)
  if (pick === 7) return Symbol("s")
  return [r()]
}

// eslint-disable-next-line no-control-regex -- control characters are what this pattern looks for
const noControl = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/

describe("the http helpers survive hostile options", () => {
  it("never throw a raw TypeError, always give valid headers and JSON, never a control character", () => {
    const r = rng(20261215)
    for (let i = 0; i < 400; i++) {
      const id = text(r, 30)
      const error: NormalizedError = buildError(
        Item,
        { parameters: { name: text(r, 30) } },
        { context: { correlationId: id } },
      )
      const options = {
        status: hostile(r),
        correlationHeader: r() < 0.5 ? text(r, 12) : "x-request-id",
        instance: hostile(r),
        typeBase: hostile(r),
        cacheControl: hostile(r),
        retryAfter: hostile(r),
        extensions: r() < 0.3 ? hostile(r) : undefined,
      }
      for (const run of [
        () => toHttpResponse(error, options as never),
        () => {
          const problem = toProblemDetails(error, options as never)
          return toProblemResponse(problem, options as never)
        },
      ]) {
        try {
          const response = run()
          expect(Number.isInteger(response.status)).toBe(true)
          expect(response.status).toBeGreaterThanOrEqual(200)
          expect([204, 205, 304]).not.toContain(response.status)
          for (const [name, value] of Object.entries(response.headers)) {
            expect(name).toMatch(/^[!#$%&'*+.^_`|~0-9a-z-]+$/)
            expect(value).not.toMatch(noControl)
          }
          const json = JSON.parse(JSON.stringify(response.body)) as Record<string, unknown>
          expect(typeof json).toBe("object")
          const instance = (json as { instance?: unknown }).instance
          if (typeof instance === "string") {
            expect(instance).not.toMatch(noControl)
            expect(instance.length).toBeLessThanOrEqual(2048)
          }
        } catch (error_) {
          // A refusal is a RangeError or TypeError that names the option, never one about undefined.
          expect(error_).toBeInstanceOf(Error)
          expect((error_ as Error).message).not.toMatch(
            /undefined|reading '|is not a function|null/i,
          )
        }
      }
    }
  })
  it("normalizeHttpResponse never throws on a hostile status, headers or body", () => {
    const r = rng(7)
    for (let i = 0; i < 300; i++) {
      const given = {
        status: hostile(r),
        statusText: hostile(r),
        headers: r() < 0.5 ? hostile(r) : { "retry-after": hostile(r) },
        body: hostile(r),
      }
      expect(() => normalizeHttpResponse(given as never)).not.toThrow()
    }
  })
})
