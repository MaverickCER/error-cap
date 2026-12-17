import { createNormalizer } from "./full.js"
import { afterEach, describe, expect, it } from "vitest"

import { createParserRegistry } from "../src/parsers/index.js"
import { defineError } from "../src/definitions/index.js"

const Known = defineError({
  namespace: "MUTN",
  code: "KNOWN",
  category: "unknown",
  publicMessage: "Known.",
  troubleshooting: null,
  developerMessage: "Template for {part}.",
  developerFix: "Fix {part}.",
  parameters: { part: { type: "text", reason: "test" } },
})

const named = (name: string): Error => Object.assign(new Error("boom"), { name })

describe("thrownType grammar", () => {
  const typeOf = (name: string): string | undefined =>
    createNormalizer().normalize(named(name)).diagnostics?.thrownType

  it.each([
    ["A", "A"],
    ["AB1", "AB1"],
    ["Type.Name_1", "Type.Name_1"],
    ["A".repeat(64), "A".repeat(64)],
  ])("keeps the valid name %s", (name, expected) => {
    expect(typeOf(name)).toBe(expected)
  })

  it.each(["1Bad", "_Bad", "Fine!", "!Fine", "A b", "A".repeat(65), "", "A-B"])(
    "replaces the invalid name %j with Error",
    (name) => {
      expect(typeOf(name)).toBe("Error")
    },
  )
})

describe("originalCode grammar in authored mode", () => {
  const codeOf = (code: unknown, diagnostics: "full" | "authored"): string | undefined =>
    createNormalizer({ diagnostics }).normalize(Object.assign(new Error("x"), { code })).diagnostics
      ?.originalCode

  it.each(["E_ABC:1.x-y", "A", "9", "a".repeat(64)])("keeps the code %s", (code) => {
    expect(codeOf(code, "authored")).toBe(code)
  })

  it.each(["", "has space", "ok!", "!ok", "a".repeat(65), "é"])(
    "drops the code %j in authored mode and keeps it in full mode",
    (code) => {
      expect(codeOf(code, "authored")).toBeUndefined()
      if (code !== "") expect(codeOf(code, "full")).toBe(code)
    },
  )

  it("keeps a numeric code in authored mode", () => {
    expect(codeOf(404, "authored")).toBe("404")
  })
})

describe("what each diagnostics mode takes from a value", () => {
  const foreign = Object.assign(new Error("thrown text"), { code: "MUTN.KNOWN", fix: "secret fix" })

  it("keeps a call's fix and a thrown message only when the mode is full", () => {
    const full = createNormalizer({ definitions: [Known] }).normalize(foreign).diagnostics
    expect(full?.message).toBe("thrown text")
    expect(full?.fix).toBe("secret fix")
    const authored = createNormalizer({ definitions: [Known], diagnostics: "authored" }).normalize(
      foreign,
    ).diagnostics
    expect(authored?.message).toBe("Template for ....")
    expect(authored?.fix).toBe("Fix ....")
  })

  it("keeps the fix of an error its own definition created in authored mode", () => {
    const made = Known.create({ fix: "own fix", parameters: { part: "x" } })
    const authored = createNormalizer({ definitions: [Known], diagnostics: "authored" }).normalize(
      made,
    ).diagnostics
    expect(authored?.fix).toBe("own fix")
    expect(authored?.message).toBe("Template for x.")
  })

  it("uses the template when a full-mode value has no message, and the thrown message when it has one", () => {
    const n = createNormalizer({ definitions: [Known] })
    const bare = n.normalize(Object.assign(Object.create(null), { code: "MUTN.KNOWN" }))
    expect(bare.diagnostics?.message).toBe("Template for ....")
    expect(n.normalize(foreign).diagnostics?.message).toBe("thrown text")
  })

  it("records where a template was cut", () => {
    const Long = defineError({
      namespace: "MUTN",
      code: "LONG",
      category: "unknown",
      publicMessage: "Long.",
      troubleshooting: null,
      developerMessage: "x".repeat(300),
    })
    const error = createNormalizer({
      definitions: [Long],
      diagnostics: "authored",
      limits: { maxStringLength: 50 },
    }).normalize(Long.create())
    expect(error.truncated).toContainEqual(
      expect.objectContaining({ kind: "string-length", where: "diagnostics.message" }),
    )
  })

  it("keeps a parser's metadata in authored mode", () => {
    const n = createNormalizer({
      diagnostics: "authored",
      parsers: createParserRegistry([
        {
          id: "mut.meta",
          priority: 1,
          contract: 1 as const,
          match: (input) => input === "go",
          parse: () => ({ definition: Known, diagnostics: { metadata: { seen: "yes" } } }),
        },
      ]),
    })
    expect(n.normalize("go").diagnostics?.metadata).toEqual({ seen: "yes" })
  })
})

describe("a created error whose definition is not registered", () => {
  it("becomes CORE.UNKNOWN with only its type recorded", () => {
    const Unregistered = defineError({
      namespace: "MUTN",
      code: "LOOSE",
      category: "unknown",
      publicMessage: "Loose.",
      troubleshooting: null,
      parameters: { part: { type: "text", reason: "test" } },
    })
    const error = createNormalizer().normalize(
      Unregistered.create({ parameters: { part: "p" }, retry: { retryable: true } }),
    )
    expect(error.identity.code).toBe("CORE.UNKNOWN")
    expect(error.public.parameters).toBeUndefined()
    expect(error.retry.retryable).toBe("unknown")
    expect(error.truncated).toBeUndefined()
  })
})

describe("Error.isError", () => {
  const marker = {}
  afterEach(() => {
    Reflect.deleteProperty(Error, "isError")
  })

  it("makes a value it accepts count as an error", () => {
    Object.defineProperty(Error, "isError", {
      value: (v: unknown) => v === marker,
      configurable: true,
      writable: true,
    })
    expect(createNormalizer().normalize(marker).diagnostics?.thrownType).toBe("Error")
  })

  it("leaves a value unbranded when the runtime has no Error.isError", () => {
    Reflect.deleteProperty(Error, "isError")
    expect(createNormalizer().normalize(marker).diagnostics?.thrownType).toBe("object")
  })
})

describe("a parser reading an array", () => {
  it("records the cut under the parser", () => {
    const n = createNormalizer({
      limits: { maxInspectedProperties: 4 },
      parsers: createParserRegistry([
        {
          id: "mut.array",
          priority: 1,
          contract: 1 as const,
          match: () => true,
          parse: (_input, context) => {
            context.readArray(Array.from({ length: 10 }, (_, i) => i))
            return { definition: Known }
          },
        },
      ]),
    })
    const error = n.normalize({ a: 1, b: 2, c: 3 })
    expect(error.truncated).toContainEqual(
      expect.objectContaining({ kind: "property-limit", where: "parser" }),
    )
  })
})
