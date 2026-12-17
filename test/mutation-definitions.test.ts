import { describe, expect, it } from "vitest"
import { buildError } from "../src/build-error/index.js"
import {
  coreErrors,
  defineError,
  defineErrors,
  ERROR_DOCS_BASE,
  isErrorDefinition,
} from "../src/definitions/index.js"

const base = {
  namespace: "MUTD",
  code: "BASE",
  category: "unknown",
  publicMessage: "Base.",
  troubleshooting: null,
} as const

describe("isErrorDefinition", () => {
  const real = defineError(base)
  it("accepts a definition and carries the shared mark", () => {
    expect(isErrorDefinition(real)).toBe(true)
    expect(Reflect.get(real, Symbol.for("error-cap.definition"))).toBe(true)
  })
  it("refuses a copy missing any part, and a hostile object", () => {
    const mark = { [Symbol.for("error-cap.definition")]: true }
    for (const key of [
      "identity",
      "create",
      "publicMessage",
      "messageId",
      "parameters",
      "category",
    ] as const) {
      const copy = { ...mark, ...real, [key]: undefined }
      expect(isErrorDefinition(copy)).toBe(false)
    }
    expect(isErrorDefinition({ ...mark, ...real })).toBe(true)
    expect(isErrorDefinition({ ...real })).toBe(false)
    expect(isErrorDefinition(null)).toBe(false)
    expect(isErrorDefinition("x")).toBe(false)
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("no")
        },
      },
    )
    expect(isErrorDefinition(hostile)).toBe(false)
  })
})

describe("defineError checks", () => {
  it("bounds the optional text at 2000 characters, non-empty", () => {
    for (const name of ["developerMessage", "title", "summary", "since"] as const) {
      expect(() => defineError({ ...base, [name]: "x".repeat(2000) })).not.toThrow()
      expect(() => defineError({ ...base, [name]: "x".repeat(2001) })).toThrow(
        `${name} must be a non-empty string of at most 2000 characters.`,
      )
      expect(() => defineError({ ...base, [name]: "" })).toThrow(
        `${name} must be a non-empty string of at most 2000 characters.`,
      )
      expect(() => defineError({ ...base, [name]: 5 as never })).toThrow(TypeError)
    }
  })

  it("bounds httpStatus", () => {
    expect(() => defineError({ ...base, httpStatus: 100 })).not.toThrow()
    expect(() => defineError({ ...base, httpStatus: 599 })).not.toThrow()
    for (const httpStatus of [99, 600, 200.5, Number.NaN])
      expect(() => defineError({ ...base, httpStatus })).toThrow(
        "httpStatus must be an integer from 100 to 599.",
      )
  })

  it("names an invalid audience", () => {
    expect(() => defineError({ ...base, audience: "admin" as never })).toThrow(
      'Invalid audience "admin".',
    )
  })
})

describe("create", () => {
  const user = defineError({ ...base, parameters: { a: { type: "text", reason: "test" } } })
  const maintainer = defineError({ ...base, code: "MAINT", audience: "maintainer" })

  it("attaches what a user error was given, as own enumerable read-only data", () => {
    const retry = { retryable: true } as const
    const error = user.create({
      parameters: { a: "1" },
      details: { d: 1 },
      metadata: { m: 1 },
      retry,
      aggregate: [],
      fix: "f",
    }) as unknown as Record<string, unknown>
    for (const key of ["parameters", "details", "metadata", "retry", "errors", "fix"]) {
      const descriptor = Object.getOwnPropertyDescriptor(error, key)
      expect(descriptor?.enumerable).toBe(true)
      expect(descriptor?.writable).toBe(false)
    }
    expect(error["retry"]).toBe(retry)
    expect(error["errors"]).toEqual([])
    expect(error["fix"]).toBe("f")
  })

  it("attaches nothing that was not given", () => {
    const error = user.create()
    expect(Object.keys(error).sort()).toEqual(["identity"])
    const descriptor = Object.getOwnPropertyDescriptor(error, Symbol.for("error-cap.created"))
    expect(descriptor?.value).toBe(true)
    expect(descriptor?.enumerable).toBe(false)
  })

  it("moves a maintainer error's values to the metadata and publishes none", () => {
    const error = maintainer.create({
      parameters: { p: 1 },
      details: { d: 2 },
      metadata: { m: 3 },
      retry: { retryable: false },
      aggregate: [],
      fix: "f",
    }) as unknown as Record<string, unknown>
    expect(error["metadata"]).toEqual({ p: 1, d: 2, m: 3 })
    expect(error).not.toHaveProperty("parameters")
    expect(error).not.toHaveProperty("details")
    expect(Object.keys(error).sort()).toEqual(["errors", "fix", "identity", "metadata", "retry"])
    const bare = maintainer.create() as unknown as Record<string, unknown>
    expect(bare["metadata"]).toEqual({})
  })

  it("lets a later value win in the merged metadata", () => {
    const error = maintainer.create({
      metadata: { k: "m" },
      details: { k: "d" },
      parameters: { k: "p" },
    }) as unknown as Record<string, unknown>
    expect(error["metadata"]).toEqual({ k: "p" })
  })
})

describe("defineErrors docs", () => {
  const entry = { category: "unknown", publicMessage: "E.", troubleshooting: null } as const
  it("builds the docs link under the base without trailing slashes, and keeps an own link", () => {
    for (const docsBase of ["https://d.test/e", "https://d.test/e/", "https://d.test/e///"]) {
      const catalog = defineErrors({
        namespace: "MUTD",
        docsBase,
        errors: { A: entry, B: { ...entry, docs: "https://own.test/b" } },
      })
      expect(catalog.errors.A.docs).toBe("https://d.test/e/MUTD.A")
      expect(catalog.errors.B.docs).toBe("https://own.test/b")
    }
    expect(defineErrors({ namespace: "MUTD", errors: { A: entry } }).errors.A.docs).toBeUndefined()
  })
})

describe("the core definitions", () => {
  it("each points at its page and tells the developer what to do", () => {
    for (const definition of Object.values(coreErrors)) {
      expect(definition.docs).toBe(`${ERROR_DOCS_BASE}/${definition.identity.code}`)
      expect(definition.developerFix).toMatch(/\S{3}/)
    }
    expect(
      buildError(coreErrors.TIMEOUT ?? Object.values(coreErrors)[0]!).public.message.length,
    ).toBeGreaterThan(0)
  })
})
