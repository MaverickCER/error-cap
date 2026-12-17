import { normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  CORE_UNKNOWN,
  createRedactionPolicy,
  deserializeError,
  extractSnippet,
  parseOrigin,
  serializeError,
  stringifyError,
  tryCatch,
  type NormalizedError,
} from "../src/index.js"

const bad = <T = never>(value: unknown): T => value as T
const timed = (work: () => unknown): number => {
  const start = performance.now()
  work()
  return performance.now() - start
}
const failure = async (result: unknown): Promise<NormalizedError> =>
  ((await result) as [undefined, NormalizedError])[1]

describe("hostile input stays cheap", () => {
  it("bounds a huge object key", () => {
    const key = "secret".repeat(60_000)
    let out = ""
    const ms = timed(() => {
      out = JSON.stringify(normalizeError({ code: "CORE.TIMEOUT", details: { [key]: 1 } }))
    })
    expect(ms).toBeLessThan(10_000)
    expect(out.length).toBeLessThan(10_000)
  })
  it.each([
    `at${" ".repeat(2000)}x`,
    `at${" ".repeat(1990)}x\n`.repeat(100),
    `${"a@".repeat(1000)}:1:1 x`,
    `${":1".repeat(1000)}x\n`.repeat(100),
  ])("parses a hostile stack quickly (%#)", (stack) => {
    expect(timed(() => parseOrigin(stack))).toBeLessThan(10_000)
  })
})

describe("secrets cannot hide behind a cut", () => {
  const pem = `-----BEGIN PRIVATE KEY-----\n${"A".repeat(3000)}\n-----END PRIVATE KEY-----\n`
  it.each([
    ["4111 1111 1111 1111", /4111/],
    ["john.smith@example.com", /john\.smith/],
    ["123-45-6789", /123-45/],
  ])("leaves no part of %s", (secret, part) => {
    for (const short of [6, 10, 15]) {
      const text = `${pem}${" ".repeat(4000 - pem.length - short)}${secret} end`
      expect(normalizeError(new Error(text)).diagnostics?.message).not.toMatch(part)
    }
  })
  it("hides a snippet that starts inside a very long token or private key", () => {
    const token = `const token="ghp_${"abcdef0123".repeat(1100)}"`
    const key = `-----BEGIN PRIVATE KEY-----\n${"MIIEkeymaterial\n".repeat(900)}-----END PRIVATE KEY-----\n`
    expect(JSON.stringify(extractSnippet(token, 1, 10_600))).not.toContain("abcdef")
    expect(JSON.stringify(extractSnippet(key, 800, 3))).not.toContain("keymaterial")
  })
  it("treats the replacement as plain text", () => {
    const redaction = createRedactionPolicy({ replacement: "$&" })
    const e = normalizeError(new Error("mail a@b.com"), { redaction })
    expect(e.diagnostics?.message).toBe("mail $&")
  })
  it("never publishes details of an unknown error", () => {
    const e = normalizeError({ code: "CORE.UNKNOWN", details: { note: "Jane Roe" } })
    expect(JSON.stringify(e.public)).not.toContain("Jane Roe")
  })
})

describe("tryCatch with hostile inputs", () => {
  const boom = (): never => {
    throw new Error("secret")
  }
  it.each([{ timeoutMs: "5" }, { signal: {} }])(
    "handles the rejection of work it refuses to run (%#)",
    async (options) => {
      let handled = false
      const work = {
        then(_ok: unknown, no: (e: Error) => void) {
          handled = true
          no(new Error("boom secret"))
        },
      }
      const error = await failure(tryCatch(bad<PromiseLike<1>>(work), bad<object>(options)))
      expect(error.identity.code).toBe("CORE.INVALID_INPUT")
      await Promise.resolve()
      expect(handled).toBe(true)
    },
  )
  it("keeps the caller's redaction when a stack cannot be serialized", () => {
    const redaction = createRedactionPolicy({ keys: ["customerNote"] })
    const thrown = {
      code: "CORE.TIMEOUT",
      details: { customerNote: "Jane Roe" },
      message: "m",
      stack: "Error: m\n    at f (a.js:0:0)",
    }
    const [, error] = tryCatch(
      () => {
        throw thrown
      },
      { serialize: { diagnostics: true, redaction } },
    )
    expect(JSON.stringify(error)).not.toContain("Jane Roe")
  })
  it("settles when then returns a rejected promise", async () => {
    const work = {
      then: async () => {
        throw new Error("inside then")
      },
    }
    const error = await failure(tryCatch(bad<PromiseLike<1>>(work)))
    expect(error.identity.code).toBe("CORE.UNKNOWN")
  })
  it("settles when the signal's methods throw", async () => {
    const signal = bad<AbortSignal>({
      aborted: false,
      addEventListener: () => {},
      removeEventListener: () => {
        throw new Error("no")
      },
    })
    const [value] = await tryCatch(Promise.resolve(1), { signal })
    expect(value).toBe(1)
    const throwing = bad<AbortSignal>({
      get aborted(): boolean {
        throw new Error("no")
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    const error = await failure(tryCatch(boom, { signal: throwing }))
    expect(error.identity.code).toBe("CORE.INVALID_INPUT")
  })
})

describe("output stays serializable", () => {
  it.each(["a.js:0:0", "a.js:99999999999999999999:1"])("skips the frame %s", (frame) => {
    const e = normalizeError({ message: "m", stack: `Error: m\n    at f (${frame})` })
    expect(() => stringifyError(e, { diagnostics: true })).not.toThrow()
  })
  it("does not cut a Firefox frame that repeats the message", () => {
    const stack =
      "save@https://app.example/js/save.js:10:5\nmain@https://app.example/js/main.js:1:1"
    for (const message of ["app", "save", "https"]) {
      const origin = normalizeError({ message, stack }).diagnostics?.origin
      expect(origin?.file).toContain("save.js")
      expect(origin?.function).toBe("save")
    }
  })
  it("ignores bad numbers in a parser's truncation record", () => {
    const e = normalizeError("x", {
      parsers: [
        {
          id: "p",
          priority: 1,
          contract: 1 as const,
          match: () => true,
          parse: () =>
            bad({
              definition: CORE_UNKNOWN,
              truncations: [{ kind: "circular", where: 5, omitted: 0.5 }],
            }),
        },
      ],
    })
    expect(() => stringifyError(e)).not.toThrow()
  })
  it("survives a context value that redacts to nothing", () => {
    const redaction = createRedactionPolicy({ replacement: "" })
    const e = normalizeError("x", { redaction, context: { requestId: "a@b.com" } })
    expect(() => serializeError(e, { redaction })).not.toThrow()
  })
  it("does not run a getter on retry", () => {
    const payload = bad<Record<string, unknown>>(JSON.parse(stringifyError(normalizeError("x"))))
    let reads = 0
    payload["retry"] = {
      retryable: true,
      get reason(): string {
        return reads++ === 0 ? "ok" : "free text"
      },
    }
    const result = deserializeError(payload)
    expect(JSON.stringify(result)).not.toContain("free text")
    expect(reads).toBe(0)
  })
})
