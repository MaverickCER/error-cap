import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ErrorDefinitionInput } from "../src/definitions/index.js"

// Modules are loaded inside each test, so module-level constants are evaluated while a test runs.
let d: typeof import("../src/definitions/index.js")

beforeEach(async () => {
  vi.resetModules()
  d = await import("../src/definitions/index.js")
})

const base: ErrorDefinitionInput = {
  namespace: "APP",
  code: "BROKEN",
  category: "runtime",
  publicMessage: "It broke.",
  troubleshooting: null,
}
/** Builds from input a JavaScript caller could pass, including values the types forbid. */
const make = (over: Record<string, unknown> = {}) =>
  d.defineError({ ...base, ...over } as ErrorDefinitionInput)
const throwsExactly = (run: () => unknown, message: string) => {
  expect(run).toThrow(TypeError)
  expect(run).toThrow(new RegExp(`^${message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`))
}
const long = (length: number, char = "a") => char.repeat(length)

describe("segments", () => {
  it.each([
    ["A", true],
    ["A1_B2", true],
    ["1A", false],
    ["_A", false],
    ["aA", false],
    ["A_", false],
    ["Aa", false],
    ["A__B", false],
  ])("%#", (text, ok) => {
    expect(d.isCodeSegments(text, "X")).toBe(ok)
    expect(d.isCodeSegments("X", text)).toBe(ok)
  })

  it("bounds each half", () => {
    expect(d.isCodeSegments(long(32, "A"), long(64, "B"))).toBe(true)
    expect(d.isCodeSegments(long(33, "A"), "B")).toBe(false)
    expect(d.isCodeSegments("A", long(65, "B"))).toBe(false)
  })
})

describe("category", () => {
  it.each([
    "validation",
    "unknown",
    "not-found",
    "a:b",
    "ab:cd",
    "a1-:b2-",
    `${long(32)}:b`,
    `a:${long(64)}`,
  ])("accepts %#", (value) => {
    expect(d.isCategory(value)).toBe(true)
  })

  it.each([
    "nope",
    "xvalidation",
    "validationx",
    "1a:b",
    "a:1b",
    "a:b!",
    "!a:b",
    "a",
    "a:",
    `${long(33)}:b`,
    `a:${long(65)}`,
    ["validation"],
    ["a:b"],
    undefined,
  ])("rejects %#", (value) => {
    expect(d.isCategory(value)).toBe(false)
  })
})

describe("message id", () => {
  it.each(["a", "1", "ab", "a b", "It failed.", long(500)])("accepts %#", (value) => {
    expect(d.isMessageId(value)).toBe(true)
  })

  it.each([
    "",
    " ",
    "\n",
    "\u007f",
    " a",
    "a ",
    " ab",
    "ab ",
    "\na",
    "a\n",
    "\u0000ab",
    "ab\u0000",
    "a\u0000b",
    "a\u007fb",
    long(501),
    ["a"],
    5,
  ])("rejects %#", (value) => {
    expect(d.isMessageId(value)).toBe(false)
  })
})

describe("group, level and action", () => {
  it.each(["a", "ab", "a1-", "a:b", "ab:c1-", "a:b:c:d", long(32), `a:${long(32)}`])(
    "accepts the group %#",
    (value) => {
      expect(d.isGroup(value)).toBe(true)
    },
  )

  it.each([
    "",
    "1a",
    "!a",
    "a!",
    ":a",
    "a:",
    "a:1",
    "a:!b",
    "a:b!",
    "a:b:c:d:e",
    long(33),
    `a:${long(33)}`,
    ["a"],
  ])("rejects the group %#", (value) => {
    expect(d.isGroup(value)).toBe(false)
  })

  it("accepts levels and actions by exact value only", () => {
    expect(d.isLevel("trace")).toBe(true)
    expect(d.isLevel("fatal")).toBe(true)
    expect(d.isLevel(["fatal"])).toBe(false)
    expect(d.isLevel("")).toBe(false)
    expect(d.isTroubleshootingAction("retry")).toBe(true)
    expect(d.isTroubleshootingAction("wait")).toBe(true)
    expect(d.isTroubleshootingAction(["retry"])).toBe(false)
    expect(d.isTroubleshootingAction("")).toBe(false)
  })
})

describe("identity", () => {
  const good = { namespace: "APP", code: "APP.X", version: 1 }

  it.each([
    good,
    { namespace: long(32, "A"), code: `${long(32, "A")}.${long(64, "B")}`, version: 2 },
  ])("accepts %#", (value) => {
    expect(d.isValidIdentity(value)).toBe(true)
  })

  it.each([
    null,
    undefined,
    "APP.X",
    Object.assign(() => undefined, good),
    { ...good, namespace: ["APP"] },
    // An array of one item has the length of a one-letter namespace.
    { namespace: ["A"], code: "A.X", version: 1 },
    { ...good, namespace: undefined },
    { ...good, code: { startsWith: () => true, slice: () => "X", length: 5 } },
    { ...good, code: undefined },
    { ...good, version: "1" },
    { ...good, version: 0 },
    { ...good, version: 1.5 },
    { namespace: long(33, "A"), code: `${long(33, "A")}.X`, version: 1 },
    { ...good, namespace: "app", code: "app.X" },
    { ...good, code: "APP_X" },
    { ...good, code: "APPXY" },
    { ...good, code: "OTHER.X" },
    { ...good, code: "APP.x" },
    { ...good, code: `APP.${long(65, "B")}` },
    { namespace: "A", code: `A.${long(95, "B")}`, version: 1 },
  ])("rejects %#", (value) => {
    expect(d.isValidIdentity(value)).toBe(false)
  })
})

describe("retry", () => {
  it.each([
    { retryable: true },
    { retryable: false },
    { retryable: "unknown" },
    { retryable: true, retryAfterMs: 0 },
    { retryable: true, reason: "a" },
    { retryable: true, reason: "1.a_b-c" },
    { retryable: true, reason: long(100) },
  ])("accepts %#", (value) => {
    expect(d.isValidRetry(value)).toBe(true)
  })

  it.each([
    null,
    undefined,
    "x",
    Object.assign(() => undefined, { retryable: true }),
    {},
    { retryable: "yes" },
    { retryable: 1 },
    { retryable: true, retryAfterMs: -1 },
    { retryable: true, retryAfterMs: Number.NaN },
    { retryable: true, retryAfterMs: Number.POSITIVE_INFINITY },
    { retryable: true, retryAfterMs: "5" },
    { retryable: true, reason: long(101) },
    { retryable: true, reason: "" },
    { retryable: true, reason: "-a" },
    { retryable: true, reason: "a!" },
    { retryable: true, reason: ["a"] },
  ])("rejects %#", (value) => {
    expect(d.isValidRetry(value)).toBe(false)
  })
})

describe("defineError validation", () => {
  it("bounds namespace, code and version", () => {
    expect(make({ namespace: long(32, "A") }).namespace).toHaveLength(32)
    expect(make({ code: long(64, "B") }).shortCode).toHaveLength(64)
    for (const namespace of [long(33, "A"), "app", ["APP"]])
      throwsExactly(
        () => make({ namespace }),
        `Invalid namespace "${String(namespace)}". Use upper-case letters, digits and underscores.`,
      )
    for (const code of [long(65, "B"), "bad", ["X"]])
      throwsExactly(
        () => make({ code }),
        `Invalid code "${String(code)}". Use upper-case letters, digits and underscores.`,
      )
    expect(make({ version: 1 }).identity.version).toBe(1)
    for (const version of [0, 1.5])
      throwsExactly(() => make({ version }), "version must be a positive integer.")
  })

  it("checks category, message, retry and parameters", () => {
    throwsExactly(() => make({ category: "nope" }), 'Invalid category "nope".')
    expect(make({ publicMessage: long(500) }).publicMessage).toHaveLength(500)
    for (const publicMessage of ["", long(501), 5])
      throwsExactly(
        () => make({ publicMessage }),
        "publicMessage must be a non-empty string of at most 500 characters.",
      )
    throwsExactly(() => make({ retry: { retryable: 1 } }), "Invalid retry metadata.")
    const names = Object.fromEntries(["a", "A1_", long(64)].map((n) => [n, { type: "boolean" }]))
    expect(make({ parameters: names }).parameters).toEqual(names)
    for (const name of ["", "1a", "_a", "a!", "!a", long(65)])
      throwsExactly(
        () => make({ parameters: { [name]: { type: "boolean" } } }),
        `Invalid parameter name "${name}".`,
      )
  })

  it("requires troubleshooting or null", () => {
    throwsExactly(
      () => make({ troubleshooting: undefined }),
      "troubleshooting is required: give { text, action } or null when the reader can do nothing.",
    )
    expect("troubleshooting" in make()).toBe(false)
  })

  it("builds troubleshooting", () => {
    const help = (over: Record<string, unknown>) =>
      make({ troubleshooting: { text: "Try.", action: "retry", ...over } }).troubleshooting
    expect(help({})).toEqual({ id: "app.broken.troubleshooting", text: "Try.", action: "retry" })
    expect(help({ id: "help.id" })?.id).toBe("help.id")
    expect(help({ text: long(500) })?.text).toHaveLength(500)
    for (const text of ["", long(501), 5])
      throwsExactly(
        () => help({ text }),
        "troubleshooting.text must be a non-empty string of at most 500 characters.",
      )
    throwsExactly(() => help({ action: "dance" }), 'Invalid troubleshooting action "dance".')
    throwsExactly(() => help({ id: " x" }), 'Invalid troubleshooting id " x".')
  })

  it("checks message id, alias, level and groups", () => {
    expect(make().messageId).toBe("app.broken")
    throwsExactly(() => make({ messageId: " x" }), 'Invalid messageId " x".')
    expect("alias" in make()).toBe(false)
    for (const alias of ["a", "Ab_./:-9", long(96)]) expect(make({ alias }).alias).toBe(alias)
    for (const alias of ["", "1a", "/a", "a!", "!a", long(97)])
      throwsExactly(() => make({ alias }), `Invalid alias "${alias}".`)
    throwsExactly(() => make({ level: "loud" }), 'Invalid level "loud".')
    const ten = Array.from({ length: 10 }, (_, i) => `g${i}`)
    expect(make({ groups: ten }).groups).toEqual(ten)
    const message = 'groups must be at most 10 names like "payments" or "payments:refunds".'
    throwsExactly(() => make({ groups: [...ten, "g10"] }), message)
    throwsExactly(() => make({ groups: ["ok", "Bad"] }), message)
  })

  it.each([
    ["validation", "info"],
    ["cancellation", "info"],
    ["not-found", "info"],
    ["conflict", "warning"],
    ["rate-limit", "warning"],
    ["timeout", "warning"],
    ["network", "warning"],
    ["unavailable", "warning"],
    ["authorization", "warning"],
    ["authentication", "warning"],
    ["payment", "warning"],
    ["integrity", "warning"],
    ["database", "error"],
  ])("derives the level %#", (category, level) => {
    expect(make({ category }).level).toBe(level)
  })

  it("attaches each create field as a locked, visible, removable property", () => {
    const definition = make()
    const bare = definition.create()
    expect(Object.keys(bare)).toEqual(["identity"])
    expect("cause" in bare).toBe(false)
    const init = {
      cause: "c",
      parameters: { p: 1 },
      details: { d: 1 },
      metadata: { m: 1 },
      fix: "f",
    }
    const error = definition.create(init)
    expect(error.cause).toBe("c")
    const expected = { identity: definition.identity, ...init }
    for (const key of ["identity", "parameters", "details", "metadata", "fix"] as const)
      expect(Object.getOwnPropertyDescriptor(error, key)).toEqual({
        value: expected[key],
        enumerable: true,
        writable: false,
        configurable: true,
      })
  })

  it("brands only its own objects", () => {
    const definition = make()
    expect(d.isErrorDefinition(definition)).toBe(true)
    for (const value of [null, undefined, 5, "x", { ...definition }])
      expect(d.isErrorDefinition(value)).toBe(false)
  })
})

describe("core definitions", () => {
  const retryLater = "Something went wrong and the details could not be shown. Try again later."
  const ourSide =
    "Something went wrong on our side. Try again later. If it keeps happening, contact support."

  it("are exactly these", () => {
    const rows = Object.entries(d.coreErrors).map(([key, e]) => [
      key,
      e.identity.code,
      e.category,
      e.publicMessage,
      e.troubleshooting?.text,
      e.troubleshooting?.action,
      e.retry.retryable,
      e.owner,
    ])
    const row = (
      key: string,
      category: string,
      message: string,
      text: string,
      action: string,
      retryable: boolean | string,
    ) => [key, `CORE.${key}`, category, message, text, action, retryable, "error-cap"]
    expect(rows).toEqual([
      row(
        "INVALID_INPUT",
        "runtime",
        "The request could not be started.",
        ourSide,
        "contact-support",
        false,
      ),
      row(
        "UNSUPPORTED_RUNTIME",
        "runtime",
        "This device or server cannot do that.",
        "Try again from a different browser or device. If it keeps happening, contact support.",
        "use-another-method",
        false,
      ),
      row(
        "UNKNOWN",
        "unknown",
        "An unexpected error occurred.",
        "We are having trouble completing that. Try again later. If it keeps happening, contact support.",
        "retry-later",
        "unknown",
      ),
      row(
        "CANCELLED",
        "cancellation",
        "The operation was cancelled.",
        "Start the action again if you still want it.",
        "retry",
        "unknown",
      ),
      row(
        "TIMEOUT",
        "timeout",
        "The operation timed out.",
        "It took too long. Check your connection and try again.",
        "check-connection",
        "unknown",
      ),
      row(
        "DESERIALIZATION_FAILED",
        "serialization",
        "The error could not be read.",
        retryLater,
        "retry-later",
        false,
      ),
      row(
        "UNSUPPORTED_SCHEMA",
        "serialization",
        "The error uses an unsupported schema version.",
        retryLater,
        "retry-later",
        false,
      ),
      row(
        "INTERNAL_DEFECT",
        "runtime",
        "Something went wrong on our side.",
        ourSide,
        "contact-support",
        false,
      ),
      row(
        "CALLBACK_FAILED",
        "runtime",
        "Something went wrong on our side.",
        undefined as never,
        undefined as never,
        false,
      ),
    ])
  })
})

describe("catalog", () => {
  it("holds its own definitions and rejects the rest", () => {
    const definition = make()
    const catalog = d.defineErrorCatalog({ namespace: "APP", errors: { BROKEN: definition } })
    expect(catalog.definitions).toEqual([definition])
    expect(new d.DefinitionRegistry([catalog]).find("APP.BROKEN")).toBe(definition)
    throwsExactly(
      () => d.defineErrorCatalog({ namespace: "APP", errors: { BROKEN: { ...definition } } }),
      'Catalog entry "BROKEN" was not created by defineError.',
    )
    throwsExactly(
      () => d.defineErrorCatalog({ namespace: "OTHER", errors: { BROKEN: definition } }),
      'Catalog "OTHER" cannot hold "APP.BROKEN".',
    )
    throwsExactly(
      () => d.defineErrorCatalog({ namespace: "APP", errors: { OTHER: definition } }),
      'Catalog key "OTHER" must equal the definition code "BROKEN".',
    )
  })
})

describe("registry", () => {
  it("starts with the core definitions", () => {
    const registry = new d.DefinitionRegistry()
    for (const core of Object.values(d.coreErrors))
      expect(registry.find(core.identity.code)).toBe(core)
    expect(() => new d.DefinitionRegistry([d.coreErrors.UNKNOWN])).not.toThrow()
  })

  it("rejects forged, repeated and shadowing definitions", () => {
    const definition = make()
    expect(new d.DefinitionRegistry([definition]).find("APP.BROKEN")).toBe(definition)
    throwsExactly(
      () => new d.DefinitionRegistry([{ definitions: [{ ...definition }] }]),
      "Only definitions created by defineError can be registered.",
    )
    throwsExactly(
      () => new d.DefinitionRegistry([definition, definition]),
      "Duplicate definition APP.BROKEN@1.",
    )
    throwsExactly(
      () => new d.DefinitionRegistry([make({ namespace: "CORE", code: "UNKNOWN" })]),
      "Duplicate definition CORE.UNKNOWN@1.",
    )
  })

  it("finds the highest or the exact version, in any registration order", () => {
    const [one, two, three] = [1, 2, 3].map((version) => make({ version }))
    for (const sources of [
      [one, two, three],
      [three, two, one],
      [two, three, one],
    ]) {
      const registry = new d.DefinitionRegistry(sources.flatMap((s) => (s ? [s] : [])))
      expect(registry.find("APP.BROKEN")).toBe(three)
      expect(registry.find("APP.BROKEN", 2)).toBe(two)
      expect(registry.find("APP.BROKEN", 4)).toBeUndefined()
      expect(registry.find("APP.NOPE")).toBeUndefined()
      expect(registry.find("APP.NOPE", 1)).toBeUndefined()
    }
  })

  it("resolves an alias to the newest definition that declares it", () => {
    const one = make({ alias: "old/code" })
    const two = make({ version: 2, alias: "old/code" })
    const three = make({ version: 3 })
    for (const sources of [
      [one, two, three],
      [three, two, one],
    ]) {
      const registry = new d.DefinitionRegistry(sources)
      expect(registry.find("old/code")).toBe(two)
      expect(registry.find("old/code", 1)).toBe(one)
      expect(registry.find("old/code", 3)).toBe(three)
    }
  })

  it("prefers a real code over an alias of the same text", () => {
    const real = make({ code: "REAL" })
    const other = make({ code: "OTHER", alias: "APP.REAL" })
    expect(new d.DefinitionRegistry([real, other]).find("APP.REAL")).toBe(real)
  })

  it("rejects one alias on two codes", () => {
    throwsExactly(
      () =>
        new d.DefinitionRegistry([make({ alias: "old" }), make({ code: "OTHER", alias: "old" })]),
      'Alias "old" is already used by APP.BROKEN.',
    )
  })
})
