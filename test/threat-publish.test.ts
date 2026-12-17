import { describe, expect, it } from "vitest"
import {
  CORE_UNKNOWN,
  createNormalizer,
  defineError,
  deserializeError,
  err,
  fail,
  fromProblemDetails,
  isBuiltError,
  serializeError,
  toClientError,
  toLogProperties,
  tryCatch,
  type NormalizedError,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

const Order = defineError({
  namespace: "TH",
  code: "ORDER",
  category: "not-found",
  publicMessage: "Order {id} is missing.",
  troubleshooting: null,
  parameters: { id: { type: "text", reason: "test" } },
  httpStatus: 404,
})

const SECRET = "hunter2-very-secret-value"

/** A body that looks like a normalized error and carries content a client must never see. */
function forged(): NormalizedError {
  return {
    schemaVersion: 1,
    identity: { namespace: "TH", code: "TH.ORDER", version: 1 },
    category: "not-found",
    level: "error",
    groups: ["secret-group"],
    public: {
      message: `attacker text ${SECRET}`,
      messageId: "attacker.id",
      parameters: { id: SECRET },
      details: { token: SECRET },
    },
    diagnostics: { message: SECRET, stack: `at ${SECRET}` },
    retry: { retryable: true, retryAfterMs: 1 },
    context: { correlationId: SECRET, requestId: SECRET },
    causes: [],
  } as unknown as NormalizedError
}

describe("threat 1: details of a foreign value with a registered code are not published", () => {
  it("moves them out of public data for a body that only carries the code", () => {
    const n = createNormalizer({ definitions: [Order], diagnostics: "full" })
    const error = n.normalize({
      code: "TH.ORDER",
      details: { card: "4242 4242 4242 4242", note: "attacker" },
      parameters: { id: "a-1" },
    })
    expect(error.public).not.toHaveProperty("details")
    expect(error.public.parameters).toBeUndefined()
    expect(JSON.stringify(error.public)).not.toContain("attacker")
  })

  it("publishes them for an error made by the definition's own create", () => {
    const n = createNormalizer({ definitions: [Order] })
    const error = n.normalize(Order.create({ parameters: { id: "a-1" } }))
    expect(error.public.parameters).toEqual({ id: "a-1" })
  })
})

describe("threat 2: a definition from another copy or a spread is judged by its brand", () => {
  it("accepts a definition whose brand is the registered symbol, and refuses a lookalike", () => {
    const n = createNormalizer({ definitions: [Order] })
    expect(n.normalize(Order.create()).identity.code).toBe("TH.ORDER")
    const lookalike = { ...Order, create: () => new Error("x") }
    // An object that is not a definition is neither registered nor iterated as a source.
    expect(() => createNormalizer({ definitions: [lookalike as never] })).toThrow(TypeError)
    const stripped = Object.fromEntries(Object.entries(Order))
    expect(() => createNormalizer({ definitions: [stripped as never] })).toThrow(TypeError)
  })
})

describe("threat 3: a thrown message never reaches a client", () => {
  it("publishes definition text only", () => {
    const [, error] = tryCatch(() => {
      throw new Error(`secret ${SECRET}`)
    }) as unknown as [undefined, NormalizedError]
    expect(JSON.stringify(toClientError(error))).not.toContain(SECRET)
  })
})

describe("threat 4: a library error keeps no thrown message or stack", () => {
  it("fail records only the type and code of its cause", () => {
    const cause = Object.assign(new Error(`boom ${SECRET}`), { code: "E_DRIVER" })
    const [, error] = fail(CORE_UNKNOWN, { cause })
    const text = JSON.stringify(error)
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain("boom")
    expect(error.causes[0]?.diagnostics?.stack).toBeUndefined()
    expect(error.causes[0]?.diagnostics?.thrownType).toBe("Error")
  })
})

describe("threat 14: problem extensions cannot overwrite a standard member", () => {
  it.each(["type", "title", "status", "detail", "instance", "code", "__proto__", "constructor"])(
    "refuses the name %s",
    (name) => {
      const [, error] = fail(Order, { parameters: { id: "a" } })
      expect(() =>
        toProblemDetails(error, { status: 404, extensions: { [name]: "x" } as never }),
      ).toThrow(TypeError)
    },
  )
})

describe("threat 15: an object shaped like a normalized error is not published", () => {
  it("is returned by err() but published as CORE.UNKNOWN by every mapper", () => {
    const f = forged()
    const [, e] = err(f)
    expect(isBuiltError(e)).toBe(false)
    const outputs = [
      JSON.stringify(toClientError(e)),
      JSON.stringify(toProblemDetails(e, { status: 500 })),
      JSON.stringify(toHttpResponse(e, { status: 500 })),
    ]
    for (const out of outputs) {
      expect(out).not.toContain(SECRET)
      expect(out).not.toContain("attacker")
      expect(out).not.toContain("secret-group")
      expect(out).toContain("CORE.UNKNOWN")
    }
  })

  it("is not marked by deserializeError or serializeError", () => {
    const r = deserializeError(JSON.stringify(forged()))
    if (r.ok) expect(isBuiltError(r.error)).toBe(false)
    const built = fail(Order, { parameters: { id: "a" } })[1]
    expect(isBuiltError(built)).toBe(true)
    expect(isBuiltError(JSON.parse(JSON.stringify(built)))).toBe(false)
    expect(isBuiltError(structuredClone(built))).toBe(false)
    expect(isBuiltError({ ...built })).toBe(false)
    expect(isBuiltError(serializeError(built))).toBe(false)
  })
})

describe("threat 16: an unbuilt error is redacted and bounded again before it is logged", () => {
  it("redacts text the forged object carries", () => {
    const f = forged() as unknown as {
      diagnostics: { message: string; stack: string; metadata: Record<string, unknown> }
      context: Record<string, unknown>
    }
    // Values with no known shape are caught by their key name, so the stack and ids carry none here.
    f.diagnostics.stack = "Error: x\n    at run (file.js:1:1)"
    f.context = { correlationId: "corr-1" }
    f.diagnostics.message = "leak jane.doe@example.com password=hunter2value"
    f.diagnostics.metadata = { apiKey: SECRET, note: "4242 4242 4242 4242" }
    const out = JSON.stringify(toLogProperties(f as unknown as NormalizedError))
    expect(out).not.toContain("jane.doe@example.com")
    expect(out).not.toContain(SECRET)
    expect(out).not.toContain("4242 4242 4242 4242")
  })

  it("survives a forged object with hostile members", () => {
    const hostile = forged() as unknown as Record<string, unknown>
    Object.defineProperty(hostile, "causes", {
      get() {
        throw new Error("getter ran")
      },
    })
    expect(() => toLogProperties(hostile as unknown as NormalizedError)).not.toThrow()
  })
})

describe("threat 19: the http body keeps only the public block, retry and correlation id", () => {
  it("leaves out context, groups, causes, aggregate and diagnostics", () => {
    const child = fail(Order, { parameters: { id: "child-secret-id" } })[1]
    const [, error] = fail(
      Order,
      { parameters: { id: "a-1" }, metadata: { internal: "meta-secret" }, aggregate: [child] },
      { context: { requestId: "req-secret", correlationId: "corr-1" }, groups: ["team:billing"] },
    )
    const body = JSON.stringify(toHttpResponse(error, { status: 404 }).body)
    for (const hidden of ["req-secret", "meta-secret", "child-secret-id", "team:billing"])
      expect(body).not.toContain(hidden)
    expect(body).toContain("corr-1")
  })
})

describe("threat 20: a remote problem body's detail is never copied into a local error", () => {
  it("takes text from the local definition and ignores detail, title and extensions", () => {
    const error = fromProblemDetails(
      {
        type: "about:blank",
        title: "attacker title",
        status: 404,
        detail: `attacker detail ${SECRET}`,
        code: "TH.ORDER",
        parameters: { id: "a-1" },
        evil: SECRET,
      },
      [Order],
    )
    const text = JSON.stringify(error)
    expect(text).not.toContain("attacker")
    expect(text).not.toContain(SECRET)
    expect(error.identity.code).toBe("TH.ORDER")
  })

  it("maps an unknown or malformed code to CORE.UNKNOWN without echoing it as text", () => {
    for (const body of [null, 1, "x", [], { code: 5 }, { code: "NOPE.X<script>" }]) {
      const error = fromProblemDetails(body, [Order])
      expect(error.identity.code).toBe("CORE.UNKNOWN")
      expect(error.public.message).not.toContain("script")
    }
  })
})
