import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  createRedactionPolicy,
  normalizeError,
  parseOrigin,
  serializeError,
  tryCatch,
  type NormalizedError,
} from "../src/index.js"
import { attachSourceSnippet } from "../src/node/index.js"
import { normalizeValibotIssues } from "../src/valibot/index.js"
import { tempDir } from "./temp-dir.js"

const bad = <T = never>(value: unknown): T => value as T
const failure = async (result: unknown): Promise<NormalizedError> =>
  ((await result) as [undefined, NormalizedError])[1]
const message = (text: string): string => normalizeError(new Error(text)).diagnostics?.message ?? ""
const jwt = `eyJhbGciOiJIUzI1NiJ9.${"SECRETPAYLOAD".repeat(400)}.signature`

describe("a long secret never survives truncation", () => {
  const pem = `-----BEGIN PRIVATE KEY-----\n${"A".repeat(1700)}\n-----END PRIVATE KEY-----\n`
  it.each([
    ["a long token", "w ".repeat(900) + jwt],
    ["a long password in a URL", `postgres://admin:${"hunter2".repeat(500)}@db/x`],
    ["a token after redaction shrank the text", `${pem}${"word ".repeat(150)}${jwt}`],
  ])("leaves no part of %s", (_name, text) => {
    expect(message(text)).not.toMatch(/SECRETPAYLOAD|hunter2/)
  })
})

describe("redaction patterns stay linear", () => {
  it.each(["eyJ-", "a.", "token-", "://", "eyJ.", "-----BEGIN ", "password "])(
    "handles many copies of %j",
    (unit) => {
      const text = unit.repeat(Math.ceil(4000 / unit.length))
      const details = Array.from({ length: 200 }, () => text)
      const start = performance.now()
      normalizeError(
        new AggregateError(
          details.map((d) => new Error(d)),
          text,
        ),
      )
      expect(performance.now() - start).toBeLessThan(20_000)
    },
  )
  it("still redacts tokens, URL credentials and assignments", () => {
    const out = message(
      "a x-eyJhbGciOiJI.eyJzdWIiOiIxIn0.sig b postgres://u:pw1@h c client_secret_v2 = zzz9",
    )
    expect(out).not.toMatch(/eyJ|pw1|zzz9/)
  })
})

describe("stack formats", () => {
  const origin = (frame: string): ReturnType<typeof parseOrigin> =>
    parseOrigin(`Error: m\n${frame}`)
  it("drops the async marker", () => {
    expect(origin("    at async outer (file:///a/b.mjs:3:6)")).toMatchObject({
      file: "file:///a/b.mjs",
      function: "outer",
    })
    expect(origin("    at async file:///a/b.mjs:3:6")?.file).toBe("file:///a/b.mjs")
  })
  it("keeps parentheses that are part of a path", () => {
    expect(origin("    at /srv/app/(auth)/page.js:1:2")?.file).toBe("/srv/app/(auth)/page.js")
    expect(origin("    at (/srv/x.js:1:2)")?.file).toBe("/srv/x.js")
  })
  it("skips eval and native frames", () => {
    const stack = [
      "    at eval (eval at <anonymous> (file:///a.js:5:6), <anonymous>:1:2)",
      "    at forEach (native:1:11)",
      "    at run (/app/a.js:9:9)",
    ].join("\n")
    expect(origin(stack)?.line).toBe(9)
  })
  it("reads Safari and Firefox function names with spaces", () => {
    expect(parseOrigin("global code@https://x.example/a.js:2:3")?.function).toBe("global code")
  })
  it("takes frames from the end, after any message lines", () => {
    const stack =
      "Error: changed\n    at fake (/forged/evil.js:1:2)\nmore\n    at run (/app/a.js:3:4)"
    expect(parseOrigin(stack)?.file).toBe("/app/a.js")
  })
  it("redacts the whole file name before cutting it", () => {
    const file = `http://u:${"hunter2".repeat(90)}@h/app.js`
    expect(JSON.stringify(origin(`    at f (${file}:1:2)`))).not.toContain("hunter2")
  })
  it("opens no file itself: a forged stack names a path only to the caller's reader", async () => {
    const secret = join(tempDir("ecread-"), "secret.cfg")
    writeFileSync(secret, "api_password_value_is_here\n")
    const forged = normalizeError({ message: "m", stack: `Error: m\n    at x (${secret}:1:1)` })
    const read = vi.fn(async () => undefined)
    const out = await attachSourceSnippet(forged, { read })
    expect(read).toHaveBeenCalledWith(secret)
    expect(out.diagnostics?.snippet).toBeUndefined()
  })
})

describe("tryCatch with hostile options", () => {
  const hostile = (name: string): object =>
    Object.defineProperty({}, name, {
      enumerable: true,
      get: () => {
        throw new Error("no")
      },
    })
  it.each(["signal", "serialize"])("does not throw when reading %s throws", async (name) => {
    const boom = (): never => {
      throw new Error("x")
    }
    const options = name === "serialize" ? { serialize: hostile("diagnostics") } : hostile(name)
    const error = await failure(tryCatch(boom, bad<object>(options)))
    expect(error.identity.code).toMatch(/^CORE\./)
  })
  it("reads aborted safely every time", async () => {
    let reads = 0
    const signal = bad<AbortSignal>({
      get aborted(): boolean {
        if (reads++ > 0) throw new Error("aborted boom")
        return false
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    })
    const [value] = await tryCatch(() => 1, { signal })
    expect(value).toBe(1)
  })
  it("starts no timer once the result is in", async () => {
    const signal = bad<AbortSignal>({
      aborted: false,
      addEventListener: (_: string, listener: () => void) => listener(),
      removeEventListener: () => {},
    })
    const real = globalThis.setTimeout
    let timers = 0
    globalThis.setTimeout = bad((fn: () => void) => {
      timers++
      return real(fn, 0)
    })
    try {
      await tryCatch(new Promise(() => {}), { signal, timeoutMs: 20_000 })
    } finally {
      globalThis.setTimeout = real
    }
    expect(timers).toBe(0)
  })
  it("takes the failures of async hooks, parsers and refused thenables", async () => {
    let handled = 0
    const rejected = (): PromiseLike<never> => ({
      then: (_ok: unknown, no?: ((reason: unknown) => unknown) | null) => {
        handled++
        no?.(new Error("late"))
        return undefined as never
      },
    })
    normalizeError("x", { hooks: { onNormalized: bad(rejected) } })
    normalizeError("x", {
      parsers: [
        { id: "p", priority: 1, contract: 1 as const, match: () => true, parse: bad(rejected) },
      ],
    })
    await tryCatch(bad<PromiseLike<1>>({ then: () => rejected() }), bad<object>({ signal: 5 }))
    await new Promise((done) => setTimeout(done, 0))
    expect(handled).toBe(3)
  })
})

describe("limits fit real input", () => {
  it("keeps every field of a form with 50 problems", () => {
    // The shape Valibot gives an issue, written out so the test needs no validator installed.
    const issues = Array.from({ length: 50 }, (_, i) => ({
      kind: "validation",
      type: "email",
      input: "no",
      expected: null,
      received: '"no"',
      message: `Invalid email: Received "no"`,
      requirement: /@/,
      path: [{ type: "object", origin: "value", input: {}, key: `f${i}`, value: "no" }],
      lang: undefined,
      abortEarly: undefined,
      abortPipeEarly: undefined,
    }))
    const error = normalizeValibotIssues(issues)
    expect(error.identity.code).not.toBe("CORE.UNKNOWN")
    expect(JSON.stringify(error.public)).toContain("f49")
  })
  it("serializes when the whole public message is redacted away", () => {
    const redaction = createRedactionPolicy({ patterns: [/.+/], replacement: "" })
    const e = normalizeError("x", { redaction })
    expect(() => serializeError(e, { redaction })).not.toThrow()
  })
})
