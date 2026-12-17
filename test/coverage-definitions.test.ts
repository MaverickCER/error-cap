import { afterEach, describe, expect, it } from "vitest"
import {
  CORE_UNKNOWN,
  coreErrors,
  DefinitionRegistry,
  defineError,
  defineErrorCatalog,
  type ErrorDefinition,
  type ErrorDefinitionInput,
} from "../src/index.js"
import {
  isCategory,
  isErrorDefinition,
  isGroup,
  isLevel,
  isMessageId,
  isTroubleshootingAction,
  isValidIdentity,
  isValidRetry,
} from "../src/definitions/index.js"

const input = {
  namespace: "APP",
  code: "BROKEN",
  category: "runtime",
  publicMessage: "It broke.",
  troubleshooting: null,
} as const satisfies ErrorDefinitionInput

const define = (overrides: Record<string, unknown>): ErrorDefinition =>
  defineError({ ...input, ...overrides } as ErrorDefinitionInput)

describe("defineError validation", () => {
  it.each([
    ["a non-string namespace", { namespace: 5 }, 'Invalid namespace "5"'],
    ["a long namespace", { namespace: "A".repeat(33) }, "Invalid namespace"],
    ["a non-string code", { code: null }, 'Invalid code "null"'],
    ["a long code", { code: "A".repeat(65) }, "Invalid code"],
    ["a zero version", { version: 0 }, "version must be a positive integer."],
    ["a fractional version", { version: 1.5 }, "version must be a positive integer."],
    ["a non-string category", { category: 1 }, 'Invalid category "1"'],
    ["an empty message", { publicMessage: "" }, "publicMessage must be"],
    ["a non-string message", { publicMessage: 1 }, "publicMessage must be"],
    ["a long message", { publicMessage: "m".repeat(501) }, "publicMessage must be"],
    ["bad retry", { retry: { retryable: "no" } }, "Invalid retry metadata."],
    [
      "a bad parameter",
      { parameters: { "1st": { type: "boolean" } } },
      'Invalid parameter name "1st".',
    ],
    ["a bad message id", { messageId: " lead" }, 'Invalid messageId " lead".'],
    ["missing troubleshooting", { troubleshooting: undefined }, "troubleshooting is required"],
    [
      "non-string advice",
      { troubleshooting: { text: 1, action: "retry" } },
      "troubleshooting.text must be",
    ],
    [
      "empty advice",
      { troubleshooting: { text: "", action: "retry" } },
      "troubleshooting.text must be",
    ],
    [
      "long advice",
      { troubleshooting: { text: "t".repeat(501), action: "retry" } },
      "troubleshooting.text must be",
    ],
    [
      "a bad action",
      { troubleshooting: { text: "t", action: "panic" } },
      'Invalid troubleshooting action "panic".',
    ],
    [
      "a bad help id",
      { troubleshooting: { text: "t", action: "retry", id: "a\tb" } },
      "Invalid troubleshooting id",
    ],
    ["a bad alias", { alias: "9 lives" }, 'Invalid alias "9 lives".'],
    ["a bad level", { level: "loud" }, 'Invalid level "loud".'],
    ["a bad group", { groups: ["Upper"] }, "groups must be at most 10"],
    [
      "too many groups",
      { groups: Array.from({ length: 11 }, (_, i) => `g${i}`) },
      "groups must be at most 10",
    ],
  ])("rejects %s", (_name, overrides, message) => {
    expect(() => define(overrides)).toThrow(TypeError)
    expect(() => define(overrides)).toThrow(message)
  })
})

describe("defineError defaults", () => {
  it.each([
    ["validation", "info"],
    ["rate-limit", "warning"],
    ["database", "error"],
    ["acme:billing", "error"],
  ])("gives %s the level %s", (category, level) => {
    expect(define({ category }).level).toBe(level)
  })

  it("is info when the reader fixes the input, unless a level is chosen", () => {
    const troubleshooting = { text: "Correct it.", action: "fix-input" }
    expect(define({ troubleshooting }).level).toBe("info")
    expect(define({ troubleshooting, level: "fatal" }).level).toBe("fatal")
  })

  it("derives ids, de-duplicates groups and leaves unset fields absent", () => {
    const definition = define({
      troubleshooting: { text: "Try.", action: "retry" },
      groups: ["app", "app", "app:save"],
    })
    expect(definition.messageId).toBe("app.broken")
    expect(definition.troubleshooting?.id).toBe("app.broken.troubleshooting")
    expect(definition.groups).toEqual(["app", "app:save"])
    expect(definition.surfaces).toEqual(["thrown", "returned", "experienced"])
    expect(definition.retry).toEqual({ retryable: "unknown" })
    for (const field of ["context", "developerFix", "docs", "alias", "deprecated", "owner"])
      expect(definition).not.toHaveProperty(field)
  })

  it("copies and freezes what the author passes", () => {
    const keys = ["row"]
    const deprecated = { since: "1.0.0" }
    const definition = define({
      messageId: "Something broke",
      context: "note",
      diagnosticMetadataKeys: keys,
      deprecated,
    })
    keys.push("secret")
    expect(definition.diagnosticMetadataKeys).toEqual(["row"])
    expect(definition.context).toBe("note")
    expect(definition.deprecated).not.toBe(deprecated)
    expect(Object.isFrozen(definition.deprecated)).toBe(true)
    expect(Object.isFrozen(definition)).toBe(true)
  })
})

describe("definition.create", () => {
  const host = Error as unknown as { captureStackTrace?: unknown }
  const original = host.captureStackTrace
  afterEach(() => {
    host.captureStackTrace = original
  })

  it("attaches each given field as a read-only own property", () => {
    const definition = define({})
    const cause = new Error("root")
    const error = definition.create({
      cause,
      parameters: { a: 1 },
      details: { b: 2 },
      metadata: { c: 3 },
      fix: "Do this.",
    })
    expect(error.message).toBe("It broke.")
    expect(error.cause).toBe(cause)
    expect(Object.entries(error)).toEqual([
      ["identity", definition.identity],
      ["parameters", { a: 1 }],
      ["details", { b: 2 }],
      ["metadata", { c: 3 }],
      ["fix", "Do this."],
    ])
    expect(Object.getOwnPropertyDescriptor(error, "identity")?.writable).toBe(false)
  })

  it("adds no cause and no extra properties by default", () => {
    const error = define({}).create()
    expect("cause" in error).toBe(false)
    expect(Object.keys(error)).toEqual(["identity"])
  })

  it("works on runtimes without Error.captureStackTrace", () => {
    host.captureStackTrace = undefined
    const error = define({}).create()
    expect(error.message).toBe("It broke.")
    expect(Object.keys(error)).toEqual(["identity"])
  })
})

describe("guards", () => {
  it("recognizes only defineError products as definitions", () => {
    expect(isErrorDefinition(CORE_UNKNOWN)).toBe(true)
    expect(isErrorDefinition({ ...CORE_UNKNOWN })).toBe(false)
    expect(isErrorDefinition(null)).toBe(false)
    expect(isErrorDefinition("CORE.UNKNOWN")).toBe(false)
  })

  it("checks categories, groups, levels, ids and actions", () => {
    expect([isCategory("timeout"), isCategory("a:b"), isCategory("A:b"), isCategory(1)]).toEqual([
      true,
      true,
      false,
      false,
    ])
    expect([isGroup("a:b"), isGroup("A"), isGroup(1)]).toEqual([true, false, false])
    expect([isLevel("fatal"), isLevel("warn"), isLevel(1)]).toEqual([true, false, false])
    expect([isMessageId("a"), isMessageId(""), isMessageId(1)]).toEqual([true, false, false])
    expect([isTroubleshootingAction("wait"), isTroubleshootingAction(1)]).toEqual([true, false])
  })

  const identity = { namespace: "APP", code: "APP.BROKEN", version: 1 }
  it.each([
    ["valid", identity, true],
    ["null", null, false],
    ["a string", "APP.BROKEN", false],
    ["no namespace", { ...identity, namespace: undefined }, false],
    ["a numeric code", { ...identity, code: 1 }, false],
    ["a string version", { ...identity, version: "1" }, false],
    ["a zero version", { ...identity, version: 0 }, false],
    ["a lower-case namespace", { ...identity, namespace: "app", code: "app.BROKEN" }, false],
    [
      "a long namespace",
      { ...identity, namespace: "A".repeat(33), code: `${"A".repeat(33)}.B` },
      false,
    ],
    ["a foreign prefix", { ...identity, code: "OTHER.BROKEN" }, false],
    ["a very long code", { ...identity, code: `APP.${"B".repeat(100)}` }, false],
    ["a bad short code", { ...identity, code: "APP.broken" }, false],
  ])("isValidIdentity: %s", (_name, value, expected) => {
    expect(isValidIdentity(value)).toBe(expected)
  })

  it.each([
    ["a full record", { retryable: true, retryAfterMs: 0, reason: "rate.limit" }, true],
    ["null", null, false],
    ["a number", 1, false],
    ["no retryable", {}, false],
    ["a string delay", { retryable: false, retryAfterMs: "1" }, false],
    ["a NaN delay", { retryable: false, retryAfterMs: Number.NaN }, false],
    ["a numeric reason", { retryable: false, reason: 1 }, false],
    ["a long reason", { retryable: false, reason: "a".repeat(101) }, false],
    ["a spaced reason", { retryable: false, reason: "not ok" }, false],
  ])("isValidRetry: %s", (_name, value, expected) => {
    expect(isValidRetry(value)).toBe(expected)
  })
})

describe("defineErrorCatalog", () => {
  it("returns frozen errors and definitions", () => {
    const BROKEN = defineError(input)
    const catalog = defineErrorCatalog({ namespace: "APP", errors: { BROKEN } })
    expect(catalog.definitions).toEqual([BROKEN])
    expect(catalog.errors.BROKEN).toBe(BROKEN)
    expect(Object.isFrozen(catalog.errors)).toBe(true)
  })

  it.each([
    ["a forged entry", "APP", { BROKEN: { ...CORE_UNKNOWN } }, "was not created by defineError"],
    ["a foreign namespace", "APP", { UNKNOWN: CORE_UNKNOWN }, 'cannot hold "CORE.UNKNOWN"'],
    ["a wrong key", "CORE", { OTHER: CORE_UNKNOWN }, 'must equal the definition code "UNKNOWN"'],
  ])("rejects %s", (_name, namespace, errors, message) => {
    expect(() => defineErrorCatalog({ namespace, errors })).toThrow(message)
  })
})

describe("DefinitionRegistry", () => {
  const v1 = define({ alias: "legacy/broken" })
  const v2 = define({ alias: "legacy/broken", version: 2 })

  it("knows every core definition and accepts one passed again", () => {
    const registry = new DefinitionRegistry([coreErrors.TIMEOUT])
    for (const core of Object.values(coreErrors))
      expect(registry.find(core.identity.code)).toBe(core)
  })

  it("rejects forged definitions and duplicate versions", () => {
    expect(() => new DefinitionRegistry([{ definitions: [{ ...v1 }] }])).toThrow(
      "Only definitions created by defineError",
    )
    expect(() => new DefinitionRegistry([v1, v1])).toThrow("Duplicate definition APP.BROKEN@1.")
    expect(() => new DefinitionRegistry([define({ namespace: "CORE", code: "UNKNOWN" })])).toThrow(
      "Duplicate definition CORE.UNKNOWN@1.",
    )
  })

  it.each([
    ["ascending", [v1, v2]],
    ["descending", [v2, v1]],
  ])("finds the highest version by code or alias, registered %s", (_name, sources) => {
    const registry = new DefinitionRegistry(sources)
    expect(registry.find("APP.BROKEN")).toBe(v2)
    expect(registry.find("APP.BROKEN", 1)).toBe(v1)
    expect(registry.find("APP.BROKEN", 3)).toBeUndefined()
    expect(registry.find("legacy/broken")).toBe(v2)
    expect(registry.find("legacy/broken", 1)).toBe(v1)
    expect(registry.find("APP.MISSING")).toBeUndefined()
  })

  it("refuses an alias two codes claim", () => {
    const other = define({ code: "OTHER", alias: "legacy/broken" })
    expect(() => new DefinitionRegistry([v1, other])).toThrow(
      'Alias "legacy/broken" is already used by APP.BROKEN.',
    )
  })

  it("prefers a real code over an alias spelled the same", () => {
    const shadow = define({ code: "SHADOW", alias: "CORE.UNKNOWN" })
    expect(new DefinitionRegistry([shadow]).find("CORE.UNKNOWN")).toBe(CORE_UNKNOWN)
  })
})
