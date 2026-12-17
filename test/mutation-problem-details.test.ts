import { describe, expect, it } from "vitest"
import { defineError, fromProblemDetails, rebuildError } from "../src/index.js"

const Order = defineError({
  namespace: "MUTP",
  code: "ORDER",
  category: "not-found",
  publicMessage: "Order {name} is missing.",
  troubleshooting: null,
  parameters: { name: { type: "text", reason: "test" } },
  alias: "OLD_ORDER",
  retry: { retryable: "unknown" },
})

const issuesOf = (body: object) =>
  fromProblemDetails({ code: "MUTP.ORDER", ...body }, [Order]).public.fields

describe("fromProblemDetails: retry advice", () => {
  const retryOf = (body: object) =>
    fromProblemDetails({ code: "MUTP.ORDER", ...body }, [Order]).retry

  it("reads a boolean flag and a delay in whole seconds", () => {
    expect(retryOf({ retryable: true })).toEqual({ retryable: true })
    expect(Object.keys(retryOf({ retryable: false }))).toEqual(["retryable"])
    expect(retryOf({ retryable: false })).toEqual({ retryable: false })
    expect(retryOf({ retryAfterSeconds: 7 })).toEqual({ retryable: "unknown", retryAfterMs: 7000 })
    expect(retryOf({ retryable: true, retryAfterSeconds: 7 })).toEqual({
      retryable: true,
      retryAfterMs: 7000,
    })
  })

  it("accepts a delay of zero up to one year, and nothing outside it", () => {
    expect(retryOf({ retryAfterSeconds: 0 })).toEqual({ retryable: "unknown", retryAfterMs: 0 })
    expect(retryOf({ retryAfterSeconds: 31_536_000 })).toEqual({
      retryable: "unknown",
      retryAfterMs: 31_536_000_000,
    })
    for (const seconds of [
      31_536_001,
      -1,
      1.5,
      Number.NaN,
      Number.MAX_SAFE_INTEGER + 2,
      "5",
      null,
      {},
    ]) {
      expect(retryOf({ retryAfterSeconds: seconds })).toEqual({ retryable: "unknown" })
    }
  })

  it("ignores a flag that is not a boolean, and keeps the definition's advice when there is none", () => {
    expect(retryOf({ retryable: "yes" })).toEqual({ retryable: "unknown" })
    expect(retryOf({})).toEqual({ retryable: "unknown" })
    expect(retryOf({ retryable: "yes", retryAfterSeconds: 3 })).toEqual({
      retryable: "unknown",
      retryAfterMs: 3000,
    })
  })
})

describe("fromProblemDetails: field problems", () => {
  const listed = (path: unknown[], code = "invalid") => ({ path, code })

  it("keeps the path and a listed code, from the code or the message id", () => {
    expect(
      issuesOf({
        errors: [
          { path: ["a", 0, "b"], code: "taken" },
          { path: ["c"], messageId: "validation.email" },
          { path: ["d"], messageId: "orders.bad", code: "nope" },
          { path: [] },
        ],
      }),
    ).toEqual([listed(["a", 0, "b"], "taken"), listed(["c"], "email"), listed(["d"]), listed([])])
  })

  it("skips what is not a problem and hides a segment that is no identifier or index", () => {
    expect(
      issuesOf({
        errors: ["x", null, 5, { path: "a" }, { path: [true, -1, 1.5, "a b", 0, "ok"] }],
      }),
    ).toEqual([listed(["?", "?", "?", "?", 0, "ok"])])
  })

  it("bounds the path, each segment and the number of problems", () => {
    const eleven = Array.from({ length: 11 }, () => "p")
    expect(issuesOf({ errors: [{ path: eleven }] })).toEqual([listed(eleven.slice(0, 10))])
    const long = "s".repeat(64)
    expect(issuesOf({ errors: [{ path: [long, `${long}s`, 9999, 10_000] }] })).toEqual([
      listed([long, "?", 9999, "?"]),
    ])
    expect(
      issuesOf({ errors: Array.from({ length: 60 }, (_, i) => ({ path: [i] })) }),
    ).toHaveLength(50)
  })

  it("adds no fields when there are no problems", () => {
    for (const errors of [undefined, [], "x", [{ path: 1 }], {}]) {
      expect(issuesOf({ errors })).toBeUndefined()
    }
  })
})

describe("fromProblemDetails: the code", () => {
  it("uses a definition from the sources, the aliases included, and the CORE ones always", () => {
    expect(fromProblemDetails({ code: "MUTP.ORDER" }, [Order]).identity.code).toBe("MUTP.ORDER")
    expect(fromProblemDetails({ code: "OLD_ORDER" }, [Order]).identity.code).toBe("MUTP.ORDER")
    expect(fromProblemDetails({ code: "CORE.TIMEOUT" }).identity.code).toBe("CORE.TIMEOUT")
    expect(fromProblemDetails({ code: "MUTP.ORDER" }).identity.code).toBe("CORE.UNKNOWN")
  })

  it("keeps an unknown remote code only when it has the shape of one", () => {
    expect(fromProblemDetails({ code: "OTHER.CODE" }).diagnostics?.originalCode).toBe("OTHER.CODE")
    expect(fromProblemDetails({ code: "bad code" }).diagnostics ?? {}).not.toHaveProperty(
      "originalCode",
    )
    expect(fromProblemDetails({ code: 5 }).diagnostics ?? {}).not.toHaveProperty("originalCode")
    expect(
      fromProblemDetails({ code: "MUTP.ORDER" }, [Order]).diagnostics ?? {},
    ).not.toHaveProperty("originalCode")
  })

  it("gives CORE.UNKNOWN for anything that is not an object body, never throwing", () => {
    for (const body of [
      null,
      undefined,
      "x",
      5,
      [],
      Object.assign([], { code: "CORE.TIMEOUT", retryable: true }),
    ]) {
      const error = fromProblemDetails(body)
      expect(error.identity.code).toBe("CORE.UNKNOWN")
      expect(error.retry).toEqual({ retryable: "unknown" })
      expect(error.diagnostics ?? {}).not.toHaveProperty("metadata")
    }
    const hostile = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error("no")
        },
      },
    )
    expect(fromProblemDetails(hostile).identity.code).toBe("CORE.UNKNOWN")
  })

  it("never copies the remote text, and keeps only declared parameters", () => {
    const error = fromProblemDetails(
      { code: "MUTP.ORDER", detail: "remote text", title: "t", parameters: { other: "X" } },
      [Order],
    )
    expect(error.public.message).toBe("Order ... is missing.")
    expect(error.public).not.toHaveProperty("parameters")
  })
})

describe("rebuildError", () => {
  it("reads the code from identity.code first, then from a plain code", () => {
    expect(
      rebuildError({ identity: { code: "MUTP.ORDER" }, code: "CORE.TIMEOUT" }, [Order]).identity
        .code,
    ).toBe("MUTP.ORDER")
    expect(rebuildError({ identity: { code: 5 }, code: "MUTP.ORDER" }, [Order]).identity.code).toBe(
      "MUTP.ORDER",
    )
    expect(rebuildError({ identity: null, code: "MUTP.ORDER" }, [Order]).identity.code).toBe(
      "MUTP.ORDER",
    )
    expect(rebuildError({ identity: "MUTP.ORDER", code: "OLD_ORDER" }, [Order]).identity.code).toBe(
      "MUTP.ORDER",
    )
    expect(rebuildError({ code: 5 }, [Order]).identity.code).toBe("CORE.UNKNOWN")
  })

  it("gives CORE.UNKNOWN for what is not an object, and keeps a shaped unknown code", () => {
    for (const value of [null, undefined, "MUTP.ORDER", 5])
      expect(rebuildError(value, [Order]).identity.code).toBe("CORE.UNKNOWN")
    expect(rebuildError({ code: "OTHER.X" }).diagnostics?.originalCode).toBe("OTHER.X")
    expect(rebuildError({ code: 7 }).diagnostics ?? {}).not.toHaveProperty("originalCode")
    expect(rebuildError({ code: "MUTP.ORDER" }, [Order]).diagnostics ?? {}).not.toHaveProperty(
      "originalCode",
    )
    const hostile = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error("no")
        },
      },
    )
    expect(rebuildError(hostile).identity.code).toBe("CORE.UNKNOWN")
  })

  it("reads declared parameters from public.parameters, or from the value when there is no public block", () => {
    // An enum is kept when read back; text from another system is not (see remote-parameters.test.ts).
    const Listed = defineError({
      namespace: "MUTP",
      code: "LISTED",
      category: "not-found",
      publicMessage: "Order {name} is missing.",
      troubleshooting: null,
      parameters: { name: { type: "enum", values: ["P", "top", "n"] } },
    })
    const viaPublic = rebuildError(
      { code: "MUTP.LISTED", public: { parameters: { name: "P" } }, parameters: { name: "top" } },
      [Listed],
    )
    expect(viaPublic.public.message).toBe("Order P is missing.")
    const viaTop = rebuildError({ code: "MUTP.LISTED", parameters: { name: "top" } }, [Listed])
    expect(viaTop.public.message).toBe("Order top is missing.")
    const emptyPublic = rebuildError(
      { code: "MUTP.LISTED", public: {}, parameters: { name: "top" } },
      [Listed],
    )
    expect(emptyPublic.public.message).toBe("Order ... is missing.")
    const nullPublic = rebuildError(
      { code: "MUTP.LISTED", public: null, parameters: { name: "top" } },
      [Listed],
    )
    expect(nullPublic.public.message).toBe("Order top is missing.")
    const undeclared = rebuildError(
      { code: "MUTP.LISTED", parameters: { name: "n", other: "no" } },
      [Listed],
    )
    expect(undeclared.public.parameters).toEqual({ name: "n" })
    expect(rebuildError({ code: "MUTP.LISTED" }, [Listed]).public).not.toHaveProperty("parameters")
  })

  it("keeps a stored retry advice only when the code matched", () => {
    const stored = { retryable: true, retryAfterMs: 2000 }
    expect(rebuildError({ code: "MUTP.ORDER", retry: stored }, [Order]).retry).toEqual(stored)
    expect(
      rebuildError({ code: "MUTP.ORDER", retry: { retryable: false } }, [Order]).retry,
    ).toEqual({ retryable: false })
    expect(
      rebuildError({ code: "MUTP.ORDER", retry: { retryAfterMs: -1 } }, [Order]).retry,
    ).toEqual({ retryable: "unknown" })
    expect(
      rebuildError({ code: "MUTP.ORDER", retry: { retryAfterMs: 1.5, retryable: true } }, [Order])
        .retry,
    ).toEqual({ retryable: true })
    expect(
      rebuildError({ code: "MUTP.ORDER", retry: { retryAfterSeconds: 4 } }, [Order]).retry,
    ).toEqual({
      retryable: "unknown",
      retryAfterMs: 4000,
    })
    expect(rebuildError({ code: "OTHER.X", retry: stored }).retry).toEqual({ retryable: "unknown" })
    expect(rebuildError({ code: "MUTP.ORDER", retry: "soon" }, [Order]).retry).toEqual({
      retryable: "unknown",
    })
    expect(rebuildError({ code: "MUTP.ORDER", retry: null }, [Order]).retry).toEqual({
      retryable: "unknown",
    })
  })
})
