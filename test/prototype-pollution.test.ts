import { describe, expect, it } from "vitest"
import {
  containsSecret,
  createMessageResolver,
  createNormalizer,
  defineError,
  deserializeError,
  fail,
  fromProblemDetails,
  guard,
  isBuiltError,
  normalizeError,
  rebuildError,
  serializeError,
  toClientError,
  toLogProperties,
  toOtelAttributes,
  tryCatch,
  type NormalizedError,
  type NormalizeOptions,
  type ResolvedMessage,
} from "../src/index.js"
import { define, ownRead, ownView } from "../src/built/index.js"
import { READ } from "./pollution-names.js"
import { normalizeHttpResponse } from "../src/fetch/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"
import cases from "./fixtures/mutants-gitleaks/cases.json" with { type: "json" }

// A polluted `Object.prototype` must not change what the library publishes, returns or logs.
const LISTED = defineError({
  namespace: "APP",
  code: "LISTED",
  category: "validation",
  publicMessage: "Check the fields.",
  troubleshooting: null,
})
const UPSTREAM = "upstream secret text"
// A look-alike of a built error: the library did not make it, so its text is never published.
const forged = (): unknown => ({
  identity: { code: "APP.LISTED", namespace: "APP", shortCode: "LISTED", version: 1 },
  public: { code: "APP.LISTED", message: UPSTREAM, category: "validation" },
  causes: [],
})

const boom = new Error("Bearer abcDEF123456ghiJKL789")
const thrown = Object.assign(new Error("db failed"), { code: "E1" })
const problem = { type: "about:blank", title: UPSTREAM, status: 500, code: "APP.LISTED" }
const stored = { code: "APP.LISTED", identity: { code: "APP.LISTED" } }

/** What the library publishes for objects it did not build. */
function forgedOutputs(): string {
  return JSON.stringify(
    [forged(), { message: UPSTREAM }].map((value) => [
      isBuiltError(value),
      toClientError(value as never),
      toHttpResponse(value as never).body,
      toProblemDetails(value as never),
    ]),
  )
}

/** What a client, an HTTP response, a problem body and a log get, for errors made every way. */
function outputs(): string {
  const [, failed] = fail(LISTED, { metadata: { row: 1 } })
  const errors = [
    normalizeError(boom),
    normalizeError(thrown, { definitions: [LISTED] }),
    normalizeError(forged()),
    createNormalizer({ definitions: [LISTED] }).normalize(LISTED.create()),
    failed,
    fromProblemDetails(problem, [LISTED]),
    rebuildError(stored, [LISTED]),
    normalizeHttpResponse({ status: 500, body: forged() }),
    tryCatch(() => {
      throw thrown
    })[1] as never,
  ]
  const restored = deserializeError(JSON.stringify(serializeError(failed)))
  const text = JSON.stringify([
    errors.map((error) => [
      toClientError(error),
      toHttpResponse(error),
      toProblemDetails(error),
      toLogProperties(error as never),
      toOtelAttributes(error as never),
      isBuiltError(error),
    ]),
    String(restored),
    toLogProperties(restored as never),
    [forged(), { message: UPSTREAM }].map((value) => [
      isBuiltError(value),
      toClientError(value as never),
      toHttpResponse(value as never),
      toProblemDetails(value as never),
    ]),
    createMessageResolver({ defaultLocale: "en", messages: {} }).resolve(failed),
  ])
  // Where each error was made differs with the caller; the frames and positions are left out.
  return text.replace(/\\n\s+at .*?(?=\\n|")/g, "").replace(/:\d+:\d+/g, ":0:0")
}

/** The outputs while `Object.prototype[name]` is `value`; the property is removed again before returning. */
function polluted(name: string, value: unknown): string {
  const held = Reflect.getOwnPropertyDescriptor(Object.prototype, name)
  Reflect.set(Object.prototype, name, value)
  try {
    return outputs()
  } catch (error) {
    return `threw ${String(error instanceof Error ? error.message : error)}`
  } finally {
    if (held === undefined) Reflect.deleteProperty(Object.prototype, name)
  }
}

describe("a polluted Object.prototype", () => {
  const clean = outputs()

  it("changes nothing that is published, returned or logged", () => {
    expect(outputs()).toBe(clean)
    const changed: string[] = []
    for (const name of new Set(READ))
      for (const value of [true, "full", () => "polluted", { code: UPSTREAM }, [UPSTREAM]]) {
        if (name in Object.prototype) continue
        const got = polluted(name, value)
        if (got !== clean) {
          changed.push(`${name}=${typeof value}: ${got.startsWith("threw") ? got : "differs"}`)
          break
        }
      }
    expect(changed).toEqual([])
  })

  it("publishes nothing of a forged object, whatever name is inherited", () => {
    const expected = forgedOutputs()
    const leaked: string[] = []
    for (const name of new Set(READ))
      for (const value of [true, "full", UPSTREAM]) {
        if (name in Object.prototype) continue
        let got: string
        try {
          got = during(name, value, forgedOutputs)
        } catch {
          continue // a call that throws publishes nothing
        }
        if (got !== expected && got.includes(UPSTREAM) && value !== UPSTREAM) leaked.push(name)
        if (got.includes('"APP.LISTED"')) leaked.push(`${name} trusted`)
      }
    expect(leaked).toEqual([])
  })

  it.each([true, "full"])("publishes no forged text when value is %s", (value) => {
    const got = polluted("value", value)
    expect(got).not.toContain(UPSTREAM)
    let i = 0
    while (got[i] === clean[i] && i < clean.length) i++
    expect(got.slice(i - 100, i + 200)).toBe(clean.slice(i - 100, i + 200))
  })

  it("keeps a forged object CORE.UNKNOWN", () => {
    Reflect.set(Object.prototype, "value", true)
    try {
      const code = toClientError(forged() as never).code
      const built = isBuiltError(forged())
      Reflect.deleteProperty(Object.prototype, "value")
      expect(code).toBe("CORE.UNKNOWN")
      expect(built).toBe(false)
    } finally {
      Reflect.deleteProperty(Object.prototype, "value")
    }
  })

  it("leaves nothing behind", async () => {
    expect(Object.keys(Object.prototype)).toEqual([])
    await guard(async () => 1, { definition: LISTED })
  })
})

/** Runs `read` while `Object.prototype[name]` is `value`, and removes the property again. */
function during<T>(name: string, value: unknown, read: () => T): T {
  Reflect.set(Object.prototype, name, value)
  try {
    return read()
  } finally {
    Reflect.deleteProperty(Object.prototype, name)
  }
}

describe("reads that must not reach the prototype", () => {
  it("does not take an inherited value for the data of an accessor", () => {
    const hostile = {
      get row(): string {
        return "read"
      },
    }
    const logged = during("value", UPSTREAM, () => {
      const [, error] = fail(LISTED, { metadata: hostile })
      return JSON.stringify([toLogProperties(error), normalizeError(new Error("x"), {}).causes])
    })
    expect(logged).not.toContain(UPSTREAM)
  })

  it("does not take an inherited value for a problem body's accessor", () => {
    const body = {
      get code(): string {
        return "APP.OTHER"
      },
    }
    const code = during(
      "value",
      "APP.LISTED",
      () => fromProblemDetails(body, [LISTED]).identity.code,
    )
    expect(code).toBe("CORE.UNKNOWN")
  })

  it("keeps no thrown message in tryCatch when diagnostics is inherited as full", () => {
    const logged = during("diagnostics", "full", () => {
      const [, error] = tryCatch(() => {
        throw new Error(UPSTREAM)
      })
      return error?.diagnostics?.message
    })
    expect(logged).toBeUndefined()
  })

  it("puts no inherited diagnostics in an HTTP body", () => {
    const error = normalizeError(new Error("x"), { diagnostics: "off" })
    const body = during("diagnostics", { message: UPSTREAM }, () => toHttpResponse(error).body)
    expect(body).not.toContain(UPSTREAM)
  })

  it("keeps diagnostics when the builder falls back and diagnostics is inherited as off", () => {
    const kept = during("diagnostics", "off", () => {
      const [, error] = fail(LISTED, {}, { groups: ["Not A Group"] })
      return Object.hasOwn(error, "diagnostics")
    })
    expect(kept).toBe(true)
  })

  it("still hides each listed token when a capture group number is inherited", () => {
    // Recipes, as in mutants-gitleaks: a part is literal text or [alphabet, count].
    const texts = (cases as unknown as { detect: { parts: (string | [string, number])[] }[] }[])
      .flatMap((one) => one.detect)
      .map(({ parts }) =>
        parts
          .map((part) =>
            typeof part === "string"
              ? part
              : Array.from({ length: part[1] }, (_, k) => part[0][(k * 7) % part[0].length]).join(
                  "",
                ),
          )
          .join(""),
      )
    const hidden = (): boolean[] => texts.map((text) => containsSecret(text))
    const expected = hidden()
    expect(expected.filter(Boolean).length).toBeGreaterThan(100)
    expect(during("1", [0, 0], hidden)).toEqual(expected)
  })

  it("reads no inherited index past the end of its own lists", () => {
    const text = '"plain"'
    const level = { value: [], key: undefined }
    expect(during("-1", level, () => containsSecret(text))).toBe(false)
    expect(level.value).toEqual([])
  })
})

const ATTACK = "ATTACK jane@private.example"

/** What a client, a problem body, a response, a serialized copy and a log get for one plain error. */
function published(): string {
  const error = normalizeError(new Error("thrown words"))
  const made = createNormalizer().normalize(new Error("thrown words"))
  return JSON.stringify(
    [error, made].map((one) => [
      toClientError(one),
      toProblemDetails(one),
      toHttpResponse(one).headers,
      toLogProperties(one)["errorMessage"],
      serializeError(one).public,
    ]),
  )
}

describe("values inherited by a plain error", () => {
  it.each([
    ["fields", [{ path: ["email"], code: ATTACK }]],
    ["parameters", ATTACK],
    ["correlationId", ATTACK],
    ["diagnostics", "full"],
    ["context", { correlationId: ATTACK }],
    ["troubleshooting", { id: ATTACK, action: ATTACK }],
    ["public", { message: ATTACK }],
  ])("publishes and logs nothing of an inherited %s", (name, value) => {
    const got = during(name, value, published)
    expect(got).not.toContain("ATTACK")
    expect(got).not.toContain("thrown words")
  })
})

describe("options and ports written as classes, and subclassed errors", () => {
  class Options {
    readonly #mode = "full" as const
    get diagnostics(): "full" {
      return this.#mode
    }
  }

  it("reads an option a class defines, also through its own private field", () => {
    const error = createNormalizer(new Options()).normalize(new Error("kept words"))
    expect(error.diagnostics?.message).toBe("kept words")
    expect(toLogProperties(error)["errorMessage"]).toBe("kept words")
  })

  it("calls a method a class defines on its own instance", () => {
    class Resolver {
      readonly #said = "Said by the resolver."
      readonly contract = 1 as const
      readonly supportedLocales: readonly string[] = []
      text(): undefined {
        return undefined
      }
      resolve(error: NormalizedError): ResolvedMessage {
        return {
          message: this.#said,
          messageId: error.public.messageId,
          locale: "en",
          via: "exact",
        }
      }
    }
    class Client {
      readonly resolver = new Resolver()
    }
    const options = new Client()
    expect(toClientError(normalizeError(1), options).message).toBe("Said by the resolver.")
    class Reader {
      readonly #cause = "kept"
      normalizeCause(): NormalizedError {
        return normalizeError(this.#cause)
      }
    }
    const [, failed] = fail(LISTED, { cause: new Error("x") }, new Reader())
    expect(failed.causes).toHaveLength(1)
  })

  it("normalizes a subclassed error and takes options with no prototype", () => {
    class Refused extends Error {
      override readonly name = "Refused"
    }
    const options = Object.assign(Object.create(null) as NormalizeOptions, {
      diagnostics: "full" as const,
    })
    const error = createNormalizer(options).normalize(new Refused("kept words"))
    expect(error.diagnostics?.thrownType).toBe("Refused")
    expect(error.diagnostics?.message).toBe("kept words")
  })
})

describe("ownRead and ownView", () => {
  it("read own, class and prototype-less members, never one of Object.prototype", () => {
    class Base {
      get inherited(): string {
        return "class"
      }
    }
    const made = Object.assign(new Base(), { own: "own" })
    const bareObject = Object.assign(Object.create(null) as object, { own: "bare" })
    during("polluted", "root", () => {
      expect(ownRead(made, "own")).toBe("own")
      expect(ownRead(made, "inherited")).toBe("class")
      expect(ownRead(bareObject, "own")).toBe("bare")
      expect(ownRead(made, "polluted")).toBeUndefined()
      expect(ownRead({}, "polluted")).toBeUndefined()
      expect(ownRead(bareObject, "polluted")).toBeUndefined()
      expect(ownView(made)).toMatchObject({ own: "own", inherited: "class" })
      expect((ownView(made) as { polluted?: string }).polluted).toBeUndefined()
    })
  })

  it("lets a getter and a proxy trap throw as an ordinary read would", () => {
    const thrown = {
      get member(): string {
        throw new Error("getter")
      },
    }
    expect(() => ownRead(thrown, "member")).toThrow("getter")
    expect(() => ownView(thrown).member).toThrow("getter")
    const proxy = new Proxy(
      {},
      {
        getPrototypeOf(): never {
          throw new Error("trap")
        },
        getOwnPropertyDescriptor: () => undefined,
      },
    )
    expect(() => ownRead(proxy, "member")).toThrow("trap")
  })

  it("stops after a hundred prototypes, also on a proxy that never ends", () => {
    const endless = (): object =>
      new Proxy({}, { getPrototypeOf: () => endless(), getOwnPropertyDescriptor: () => undefined })
    expect(ownRead(endless(), "member")).toBeUndefined()
    let chain: object = { member: "found" }
    for (let i = 0; i < 99; i++) chain = Object.create(chain) as object
    expect(ownRead(chain, "member")).toBe("found")
    expect(ownRead(Object.create(chain) as object, "member")).toBeUndefined()
  })

  it("returns what is no object as it is, and binds only a class's method", () => {
    const own = (): void => {}
    expect(ownView(undefined)).toBeUndefined()
    expect(ownView(1)).toBe(1)
    expect(ownView(own)).toBe(own)
    expect(ownView({ own }).own).toBe(own)
  })

  it("defines a property whatever get and set are inherited", () => {
    const target: Record<string, unknown> = {}
    during("get", true, () => define(target, "made", { value: 1, enumerable: true }))
    expect(target["made"]).toBe(1)
  })
})
