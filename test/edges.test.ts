import { createNormalizer, normalizeError } from "./full.js"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createMessageResolver,
  createRedactionPolicy,
  defineError,
  fail,
  coreErrors,
  tryCatch,
} from "../src/index.js"

describe("custom redaction keys in any script", () => {
  const hidden = (keys: string[], key: string): unknown =>
    createNormalizer({
      redaction: createRedactionPolicy({ keys }),
      parsers: [
        {
          id: "t:meta",
          priority: 1,
          contract: 1 as const,
          match: () => true,
          parse: () => ({
            definition: createNormalizer().definitions.find("CORE.UNKNOWN")!,
            diagnostics: { metadata: { [key]: "plain words" } },
          }),
        },
      ],
    }).normalize({}).diagnostics?.metadata?.[key]

  it.each([
    ["пароль", "пароль"],
    ["秘密メモ", "秘密-メモ"],
    ["Клиент_Заметка", "клиент заметка"],
    ["note", "note（任意）"],
    ["ключ", "ключ"],
  ])("hides %#", (custom, key) => {
    expect(hidden([custom], key)).toBe("[REDACTED]")
  })

  it("does not widen a non-Latin key to its Latin remainder", () => {
    expect(hidden(["ключ_id"], "id")).toBe("plain words")
  })

  it("rejects a key with no letter or digit", () => {
    expect(() => createRedactionPolicy({ keys: ["--"] })).toThrow(
      "keys must contain a letter or a digit.",
    )
  })
})

describe("thrown functions", () => {
  it("runs no code of the thrown function", () => {
    const toString = vi.fn(() => "mine")
    const error = normalizeError(Object.assign(() => 1, { toString }))
    expect(toString).not.toHaveBeenCalled()
    expect(error.diagnostics).toMatchObject({
      thrownType: "function",
      metadata: { thrownType: "function" },
    })
  })
})

describe("context truncation", () => {
  it("records a shortened context field", () => {
    const error = normalizeError(new Error("x"), {
      context: { feature: "word ".repeat(30) },
      limits: { maxStringLength: 20 },
    })
    expect(error.context?.feature).toHaveLength(20)
    expect(error.truncated).toContainEqual({ kind: "string-length", where: "context.feature" })
  })
})

describe("field messages", () => {
  it("fills each field from its own problem code", () => {
    const [, error] = fail(coreErrors.UNKNOWN)
    const resolver = createMessageResolver({
      messages: {
        "validation.min_value": { en: "Larger" },
        "validation.max_value": { en: "Smaller" },
      },
      defaultLocale: "en",
    })
    expect(resolver.resolve(error).fields).toBeUndefined()
    const Form = defineError({
      namespace: "APP",
      code: "FORM",
      category: "validation",
      publicMessage: "Check the form.",
      troubleshooting: null,
    })
    const [, listed] = fail(Form, {
      fields: [
        { path: ["a"], code: "min_value" },
        { path: ["b"], code: "max_value" },
      ],
    })
    expect(resolver.resolve(listed).fields?.map((f) => f.message)).toEqual(["Larger", "Smaller"])
  })
})

describe("tryCatch with a broken AbortController", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("still runs the work and reports its failure", async () => {
    vi.stubGlobal(
      "AbortController",
      class {
        constructor() {
          throw new Error("no controller here")
        }
      },
    )
    await expect(tryCatch(async () => 1, { timeoutMs: 1000 })).resolves.toEqual([1, undefined])
    const [, error] = await tryCatch(async () => Promise.reject(new Error("work failed")), {
      diagnostics: "full",
    })
    expect(error?.diagnostics?.message).toBe("work failed")
  })
})

describe("many short digit groups", () => {
  it("is searched in time proportional to its length", () => {
    const text = "1 ".repeat(32_000)
    const started = Date.now()
    for (let i = 0; i < 4; i++) normalizeError(new Error(text))
    // Copying the group list for each start takes seconds per call; one pass takes milliseconds.
    expect(Date.now() - started).toBeLessThan(5_000)
  })
})

describe("tryCatch with rules that cannot be applied to every part", () => {
  it("publishes the definition text and no values", async () => {
    const declined = defineError({
      namespace: "APP",
      code: "DECLINED",
      category: "payment",
      publicMessage: "Card for Alice failed",
      troubleshooting: null,
      parameters: { a: { type: "text", reason: "test" } },
    })
    const redaction = { patterns: [/Alice/g], paths: [], replacement: "X" } as never
    const [, error] = await tryCatch(
      async () => {
        throw declined.create({ parameters: { a: 1 } })
      },
      { definitions: [declined], serialize: { redaction } },
    )
    // The public text is the definition's, so no redaction rule reads it.
    expect(error?.public.message).toBe("Card for Alice failed")
    expect(error?.public).not.toHaveProperty("parameters")
  })
})

describe("refused work", () => {
  it("calls nothing when then is not a function", async () => {
    const call = vi.fn()
    const controller = new AbortController()
    controller.abort()
    await tryCatch({ then: { call } } as never, { signal: controller.signal })
    expect(call).not.toHaveBeenCalled()
  })
})
