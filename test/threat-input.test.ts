import { normalizeError } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  createRedactionPolicy,
  defineError,
  deserializeError,
  serializeError,
  stringifyError,
  toClientError,
  toLogProperties,
  type NormalizedError,
} from "../src/index.js"

const Probe = defineError({
  namespace: "TI",
  code: "PROBE",
  category: "validation",
  publicMessage: "Bad value {name}.",
  troubleshooting: null,
  parameters: { name: { type: "text", reason: "test" } },
})
const probed = (
  init: { readonly name?: string; readonly parameters?: unknown; readonly details?: unknown },
  redaction?: ReturnType<typeof createRedactionPolicy>,
) =>
  normalizeError(
    Probe.create({
      ...(init.parameters !== undefined
        ? { parameters: init.parameters }
        : init.name !== undefined
          ? { parameters: { name: init.name } }
          : {}),
      ...(init.details !== undefined ? { details: init.details } : {}),
    } as never),
    { definitions: [Probe], ...(redaction ? { redaction } : {}) },
  )
const kinds = (e: NormalizedError): string[] => (e.truncated ?? []).map((t) => t.kind)
const body = (n: number): string => "A1b2C3d4E5".repeat(Math.ceil(n / 10)).slice(0, n)
const GH = `ghp_${body(36)}`

/** Deterministic pseudo-random text so a failure can be replayed. */
function noise(seed: number, length: number, alphabet: string): string {
  let s = seed >>> 0 || 1
  let out = ""
  for (let i = 0; i < length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    out += alphabet[s % alphabet.length]
  }
  return out
}

function timed(run: () => unknown): number {
  const start = performance.now()
  run()
  return performance.now() - start
}

describe("threat 5: secrets do not reach diagnostics, logs or serialized errors", () => {
  const KEYS = [
    "password",
    "Password",
    "PASSWORD",
    "pass_word",
    "pass-word",
    "pass word",
    "api_key",
    "apiKey",
    "API-KEY",
    "x-api-key",
    "Authorization",
    "client_secret",
    "refreshToken",
    "access_token",
    "set-cookie",
    "private_key",
  ]
  it.each(KEYS)("redacts a value under the key %s at any depth", (key) => {
    const secret = "plainvalue-without-shape"
    const error = normalizeError(new Error("x"), {
      diagnostics: "full",
      metadata: { a: { b: [{ c: { [key]: secret } }] }, [key]: secret },
    } as never)
    expect(JSON.stringify(error)).not.toContain(secret)
  })

  it("redacts shaped tokens, in plain text, after a separator and next to punctuation", () => {
    for (const text of [GH, `token=${GH}`, `(${GH})`, `"${GH}"`, `${GH}\n${GH}`]) {
      const message = normalizeError(new Error(`see ${text} end`)).diagnostics?.message ?? ""
      expect(message).not.toContain("ghp_")
    }
  })

  it("redacts a card number written with spaces, dashes or dots, and an email with odd local parts", () => {
    for (const card of [
      "4242 4242 4242 4242",
      "4242-4242-4242-4242",
      "4242.4242.4242.4242",
      "4242424242424242",
    ]) {
      const message = normalizeError(new Error(`pay ${card} now`)).diagnostics?.message ?? ""
      expect(message).not.toContain("4242")
    }
    for (const email of ["a.b+c@example.com", "A@B.CO", "x_y@sub.domain.example.org"]) {
      const message = normalizeError(new Error(`mail ${email}`)).diagnostics?.message ?? ""
      expect(message).not.toContain("@")
    }
  })

  it("a custom path, key and pattern apply, and a throwing shouldRedact redacts the value", () => {
    const policy = createRedactionPolicy({
      keys: ["ticket"],
      paths: ["diagnostics.metadata.deep.*"],
      patterns: [/ZZ-\d+/],
      shouldRedact: ({ key }) => {
        if (key === "boom") throw new Error("callback failed")
        return false
      },
    })
    const error = probed(
      {
        name: "n",
        details: {
          ticket: "t-1",
          deep: { any: "v-2" },
          boom: "v-3",
          note: "id ZZ-99 here",
          ok: "visible",
        },
      },
      policy,
    )
    const text = JSON.stringify(error.diagnostics?.metadata)
    for (const hidden of ["t-1", "v-2", "v-3", "ZZ-99"]) expect(text).not.toContain(hidden)
    expect(text).toContain("visible")
  })

  it("a sticky or already-used pattern is copied, so it still finds every match and keeps no state", () => {
    const used = /key-\d+/gy
    used.lastIndex = 5
    const policy = createRedactionPolicy({ patterns: [used] })
    for (let i = 0; i < 3; i++) {
      const message = normalizeError(new Error("a key-1 b key-22 c"), { redaction: policy })
        .diagnostics?.message
      expect(message).not.toMatch(/key-\d/)
    }
    expect(used.lastIndex).toBe(5)
  })

  it("search limit: text up to the limit is searched whole; text past it is marked incomplete and the cut is never shown", () => {
    const at = (length: number) => normalizeError(new Error(`${GH} `.concat("w".repeat(length))))
    expect(kinds(at(60_000))).not.toContain("incomplete-scan")
    const over = at(70_000)
    expect(kinds(over)).toContain("incomplete-scan")
    expect(over.diagnostics?.message).not.toContain("ghp_")
    // A secret that straddles the point where the search stops never appears in what is shown.
    for (const offset of [64_400, 64_500, 64_512, 65_000, 65_530, 65_536, 65_600]) {
      const text = `${"w".repeat(offset)}${GH}${"w ".repeat(5000)}`
      const out = normalizeError(new Error(text)).diagnostics?.message ?? ""
      expect(out).not.toContain("ghp_")
      expect(out.length).toBeLessThanOrEqual(2000)
    }
  })

  it("a diagnostic value past the search limit shows only searched text", () => {
    const error = probed({ name: "n", details: { note: "word ".repeat(20_000) } })
    const note = error.diagnostics?.metadata?.["note"] as string
    expect(note.length).toBeLessThanOrEqual(2000)
    expect(kinds(error)).toContain("incomplete-scan")
  })
})

describe("threat 6: getters, proxies and toJSON never run", () => {
  it("reads own data only", () => {
    let ran = 0
    const hostile = {
      get message(): string {
        ran++
        return "from getter"
      },
      toJSON() {
        ran++
        return { leaked: true }
      },
      code: "E_X",
    }
    const error = normalizeError(hostile)
    expect(ran).toBe(0)
    expect(JSON.stringify(error)).not.toContain("leaked")
  })

  it("survives a proxy whose every trap throws", () => {
    const trap = () => {
      throw new Error("trap ran")
    }
    const proxy = new Proxy(
      {},
      { get: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, has: trap, getPrototypeOf: trap },
    )
    expect(() => normalizeError(proxy)).not.toThrow()
    expect(() => normalizeError(new Error("x", { cause: proxy }))).not.toThrow()
    expect(() => probed({ name: "n", details: { p: proxy } })).not.toThrow()
    expect(() => toLogProperties(proxy as never)).not.toThrow()
    expect(() => stringifyError(proxy as never)).toThrow(TypeError)
  })

  it("survives a throwing getter on a thrown error and on details", () => {
    const e = new Error("x")
    Object.defineProperty(e, "stack", {
      get: () => {
        throw new Error("stack getter")
      },
    })
    Object.defineProperty(e, "cause", {
      get: () => {
        throw new Error("cause getter")
      },
    })
    expect(() => normalizeError(e, { diagnostics: "full" })).not.toThrow()
    const details = Object.defineProperty({}, "k", {
      enumerable: true,
      get: () => {
        throw new Error("getter")
      },
    })
    expect(() => probed({ name: "n", details })).not.toThrow()
  })
})

describe("threat 7: a crafted key does not change a prototype", () => {
  const polluted = (): boolean =>
    (({}) as Record<string, unknown>)["polluted"] !== undefined ||
    (Object.prototype as unknown as Record<string, unknown>)["polluted"] !== undefined
  const payload = JSON.parse(
    '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":2}},"prototype":{"polluted":3},"nested":{"__proto__":{"polluted":4}}}',
  ) as Record<string, unknown>

  it("through metadata, parameters, details and extensions", () => {
    const error = normalizeError(new Error("x"), {
      diagnostics: "full",
      metadata: payload,
    } as never)
    const made = probed({ name: "n", parameters: payload, details: payload })
    expect(polluted()).toBe(false)
    for (const out of [
      error.diagnostics?.metadata,
      made.diagnostics?.metadata,
      made.public.parameters,
    ]) {
      for (const key of ["__proto__", "constructor", "prototype"])
        expect(Object.prototype.hasOwnProperty.call(out ?? {}, key)).toBe(false)
    }
    expect(Object.getPrototypeOf(made.diagnostics?.metadata ?? {})).not.toBe(Object.prototype)
  })

  it("through deserialize and a forged payload", () => {
    const text = `{"schemaVersion":1,"identity":{"namespace":"TI","code":"TI.PROBE","version":1},"category":"validation","level":"error","groups":[],"public":{"message":"m","details":${JSON.stringify(payload)}},"retry":{"retryable":false},"causes":[],"__proto__":{"polluted":5}}`
    deserializeError(text)
    deserializeError(JSON.parse(text))
    expect(polluted()).toBe(false)
  })
})

describe("threat 8: huge and circular values are bounded", () => {
  it("handles a cycle, a very deep value, a very wide value and a long cause chain", () => {
    const cyc: Record<string, unknown> = { name: "n" }
    cyc["self"] = cyc
    const deep: Record<string, unknown> = {}
    let at = deep
    for (let i = 0; i < 50_000; i++) at = (at["k"] = {}) as Record<string, unknown>
    const wide = Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`k${i}`, i]))
    let chain: Error = new Error("end")
    for (let i = 0; i < 5000; i++) chain = new Error(`l${i}`, { cause: chain })
    const ms = timed(() => {
      for (const value of [cyc, deep, wide])
        expect(() => probed({ name: "n", details: value })).not.toThrow()
      const e = normalizeError(chain, { diagnostics: "full" })
      expect(JSON.stringify(serializeError(e, { diagnostics: true })).length).toBeLessThanOrEqual(
        65_536,
      )
    })
    expect(ms).toBeLessThan(15_000)
  })
})

describe("threat 10: a forged serialized payload becomes plain data only", () => {
  const good = {
    schemaVersion: 1,
    identity: { namespace: "TI", code: "TI.PROBE", version: 1 },
    category: "validation",
    level: "error",
    groups: [],
    public: { message: "m" },
    retry: { retryable: false },
    causes: [],
  }

  it("refuses an unsupported or missing version, bad JSON and oversize input", () => {
    for (const v of [0, 2, 99, "1", null, undefined, -1, 1.5])
      expect(deserializeError({ ...good, schemaVersion: v }).ok).toBe(false)
    expect(deserializeError("{not json").ok).toBe(false)
    const big = JSON.stringify({ ...good, public: { message: "m".repeat(200_000) } })
    const result = deserializeError(big)
    expect(result.ok).toBe(false)
  })

  it("does not mark, does not rebuild a class and does not run attacker functions", () => {
    const forged = {
      ...good,
      constructor: "Evil",
      toString: "x",
      __built: true,
      [Symbol.for("error-cap.built")]: true,
    }
    const result = deserializeError(JSON.stringify(forged))
    if (result.ok) {
      expect(
        Object.getPrototypeOf(result.error) === Object.prototype ||
          Object.getPrototypeOf(result.error) === null,
      ).toBe(true)
      expect(Object.getOwnPropertySymbols(result.error)).toHaveLength(0)
      expect(JSON.stringify(toClientError(result.error))).toContain("CORE.UNKNOWN")
    }
  })

  it("never throws on a hostile value", () => {
    for (const input of [
      null,
      undefined,
      1,
      true,
      [],
      {},
      "",
      "null",
      "[]",
      Symbol("s"),
      () => 1,
      10n,
    ])
      expect(() => deserializeError(input)).not.toThrow()
  })
})

describe("threat 11: the library's own patterns run in linear time (a custom pattern is the app's code)", () => {
  const adversarial = [
    "a".repeat(60_000),
    "1".repeat(60_000),
    "1 ".repeat(30_000),
    "@".repeat(60_000),
    "a@".repeat(30_000),
    "a.".repeat(30_000),
    "ghp_".repeat(15_000),
    "sk-".repeat(20_000),
    `${"-".repeat(30_000)}BEGIN PRIVATE KEY`,
    "password=".repeat(7000),
    ":".repeat(60_000),
    "::1:".repeat(15_000),
    "1.".repeat(30_000),
    "4".repeat(19) + " ".repeat(40_000),
    noise(7, 60_000, "ab1 @.:-_="),
    noise(11, 60_000, "0123456789 -."),
  ]
  it.each(adversarial.map((s, i) => [i, s] as const))(
    "adversarial string %i is scanned within a time bound",
    (_i, text) => {
      const ms = timed(() => normalizeError(new Error(text)))
      expect(ms).toBeLessThan(5000)
    },
  )
})

describe("threat 12: text posing as a stack frame forges no origin", () => {
  it("a message that looks like a frame is not read as one", () => {
    const e = new Error("boom\n    at fake (/etc/passwd:1:1)")
    e.stack = `Error: boom\n    at fake (/etc/passwd:1:1)\n    at real (/app/src/real.js:5:5)`
    const origin = normalizeError(e, { diagnostics: "full" }).diagnostics?.origin
    expect(origin?.file).not.toBe("/etc/passwd")
  })
})

describe("threat 13: a line break in a message cannot forge a log line", () => {
  it("log properties keep each value as one flat property and the public text carries no control characters", () => {
    const text = "line one\nFORGED level=error\r\u001b[31m red \u0000 end"
    const made = probed({ name: text })
    const props = toLogProperties(made)
    expect(Object.keys(props).every((k) => !/[\n\r]/.test(k))).toBe(true)
    // eslint-disable-next-line no-control-regex -- the pattern is the control range under test
    expect(made.public.message).not.toMatch(/[\u0000-\u001f\u007f]/)
    expect(made.public.message).toContain("FORGED")
    // Every logged value, diagnostics included, stays on one line.
    const logged = toLogProperties(normalizeError(new Error(text), { diagnostics: "full" }))
    expect(logged["errorMessage"]).toContain("FORGED")
    for (const value of Object.values(logged))
      // eslint-disable-next-line no-control-regex -- the pattern is the control range under test
      if (typeof value === "string") expect(value).not.toMatch(/[\u0000-\u001f\u007f\u2028\u2029]/)
  })
})

describe("threat 17: a placeholder is filled once, from redacted values only", () => {
  it("a secret under a telling key never reaches the message", () => {
    const made = probed({ name: "x", details: { password: "hunter2" } })
    expect(made.public.message).not.toContain("hunter2")
    const named = normalizeError(Probe.create({ name: GH } as never), { definitions: [Probe] })
    expect(named.public.message).not.toContain("ghp_")
  })

  it.each([
    "{{name}}",
    "{name}",
    "{$name}",
    "{{",
    "}}",
    "{",
    "}",
    "{{{name}}}",
    "${name}",
    "{__proto__}",
    "{constructor}",
    "{toString}",
  ])("a value of %s is written as text and never read again", (value) => {
    const made = probed({ name: value })
    expect(made.public.message.startsWith("Bad value ")).toBe(true)
    expect(made.public.message.length).toBeLessThan(200)
  })

  it("a value naming another placeholder is not expanded", () => {
    const made = probed({ name: "{other}" })
    expect(made.public.message).toContain("{other}")
  })
})

describe("threat 18: a driver value in a cause code stays inside the code grammar", () => {
  it("a code outside the grammar is dropped from authored diagnostics", () => {
    for (const code of [
      "has space",
      "pw=hunter2",
      "x".repeat(65),
      "line\nbreak",
      "<script>",
      5,
      null,
      {},
    ]) {
      const e = Object.assign(new Error("x"), { code })
      const out = normalizeError(e, { diagnostics: "authored" })
      const text = JSON.stringify(out)
      expect(text).not.toContain("hunter2")
      expect(text).not.toContain("<script>")
      expect(text).not.toContain("line\\nbreak")
    }
    const ok = normalizeError(Object.assign(new Error("x"), { code: "ECONNRESET" }), {
      diagnostics: "authored",
    })
    expect(ok.diagnostics?.originalCode).toBe("ECONNRESET")
  })
})
