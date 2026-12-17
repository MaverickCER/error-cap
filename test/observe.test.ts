import { readFile } from "node:fs/promises"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  createErrorStore,
  createNormalizer,
  defineError,
  deserializeError,
  extractSnippet,
  fingerprintOf,
  logLevelOf,
  normalizeError,
  parseOrigin,
  renderSnippet,
  serializeError,
  stringifyError,
  toLogProperties,
  withSnippet,
  tryCatch,
  enrichError,
} from "../src/index.js"
import { attachSourceSnippet } from "../src/node/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"
import { normalizeValidationIssues } from "../src/standard-schema/index.js"
import { tempDir } from "./temp-dir.js"

const refund = defineError({
  namespace: "PAY",
  code: "REFUND_FAILED",
  category: "payment",
  publicMessage: "The refund could not be completed.",
  troubleshooting: {
    text: "We could not refund you. Our team has been told.",
    action: "contact-support",
  },
  level: "fatal",
  groups: ["payments", "payments:refunds"],
  developerFix: "Check the processor dashboard for the payment id.",
})

describe("level", () => {
  it("is explicit when the owner sets it and derived otherwise", () => {
    expect(refund.level).toBe("fatal")
    expect(normalizeError(new Error("x")).level).toBe("error")
    expect(normalizeValidationIssues([{ message: "m", path: ["email"] }]).level).toBe("info")
    const n = createNormalizer({ parsers: [createStripeErrorParser()] })
    expect(
      n.normalize({
        error: {
          raw: {},
          type: "card_error",
          code: "card_declined",
          decline_code: "insufficient_funds",
        },
      }).level,
    ).toBe("info")
    expect(n.normalize({ error: { raw: {}, type: "authentication_error" } }).level).toBe("fatal")
    expect(n.normalize({ error: { raw: {}, type: "rate_limit_error" } }).level).toBe("warning")
    expect(normalizeError(Object.assign(new Error("x"), { code: "ABORT_ERR" })).level).toBe("info")
  })
  it("names LogTape's methods so the error can pick its own log call", () => {
    const e = createNormalizer({ definitions: [refund] }).normalize(refund.create())
    expect(logLevelOf(e)).toBe("fatal")
    expect(toLogProperties(e)).toMatchObject({
      level: "fatal",
      groups: ["payments", "payments:refunds"],
    })
  })
  it("rejects an invalid level and survives the wire", () => {
    expect(() =>
      defineError({
        namespace: "A",
        code: "B",
        category: "unknown",
        publicMessage: "m",
        troubleshooting: null,
        level: "loud" as never,
      }),
    ).toThrow()
    const e = createNormalizer({ definitions: [refund] }).normalize(refund.create())
    const back = deserializeError(stringifyError(e))
    expect(back.ok && back.error.level).toBe("fatal")
    expect(deserializeError({ ...JSON.parse(stringifyError(e)), level: "loud" }).ok).toBe(false)
  })
})

describe("groups", () => {
  it("combine the package's groups with the consumer's, deduplicated and validated", () => {
    const n = createNormalizer({
      definitions: [refund],
      groups: ["storefront", "payments", "storefront:checkout"],
    })
    expect(n.normalize(refund.create()).groups).toEqual([
      "payments",
      "payments:refunds",
      "storefront",
      "storefront:checkout",
    ])
    const byDef = createNormalizer({
      definitions: [refund],
      groups: (d) => (d.category === "payment" ? ["money"] : []),
    })
    expect(byDef.normalize(refund.create()).groups).toContain("money")
    expect(
      createNormalizer({
        groups: () => {
          throw new Error("x")
        },
      }).normalize("x").groups,
    ).toEqual([])
    expect(() => createNormalizer({ groups: ["Bad Group"] })).toThrow(TypeError)
    expect(() =>
      defineError({
        namespace: "A",
        code: "B",
        category: "unknown",
        publicMessage: "m",
        troubleshooting: null,
        groups: ["UPPER"],
      }),
    ).toThrow()
    expect(normalizeError("x", { groups: () => ["Bad Group", "ok-group"] }).groups).toEqual([
      "ok-group",
    ])
  })
  it("round-trip and reject malformed groups", () => {
    const e = createNormalizer({ definitions: [refund] }).normalize(refund.create())
    expect(deserializeError({ ...JSON.parse(stringifyError(e)), groups: ["Bad"] }).ok).toBe(false)
    expect(
      deserializeError({
        ...JSON.parse(stringifyError(e)),
        groups: Array.from({ length: 11 }, () => "a"),
      }).ok,
    ).toBe(false)
  })
})

describe("origin and snippet", () => {
  it("reads the first frame outside node_modules and runtime internals from V8, Firefox and Safari stacks", () => {
    const v8 =
      "Error: x\n    at node:internal/foo (node:internal/foo.js:1:1)\n    at lib (/app/node_modules/dep/index.js:5:5)\n    at charge (/app/src/pay.ts:42:17)\n    at /app/src/other.ts:1:1"
    expect(parseOrigin(v8)).toEqual({
      file: "/app/src/pay.ts",
      line: 42,
      column: 17,
      function: "charge",
    })
    expect(parseOrigin("Error: x\n    at /app/src/only.ts:3:9")).toEqual({
      file: "/app/src/only.ts",
      line: 3,
      column: 9,
    })
    expect(
      parseOrigin("charge@https://x.test/app.js:10:20\nmain@https://x.test/app.js:1:1"),
    ).toEqual({ file: "https://x.test/app.js", line: 10, column: 20, function: "charge" })
    expect(parseOrigin("nothing useful")).toBeUndefined()
    expect(parseOrigin("x\n".repeat(10_000))).toBeUndefined()
  })
  it("normalizing a native error records the origin in diagnostics only", () => {
    const e = normalizeError(new Error("boom"))
    expect(e.diagnostics?.origin?.file).toContain("observe.test")
    expect(JSON.stringify(serializeError(e))).not.toContain("observe.test")
    expect(
      normalizeError(new Error("x"), { includeStack: false }).diagnostics?.stack,
    ).toBeUndefined()
    expect(
      normalizeError(new Error("x"), { includeStack: false }).diagnostics?.origin,
    ).toBeDefined()
  })
  it("extracts 100 characters each side and marks the exact character", () => {
    const source = `${"a".repeat(150)}\nconst key = "sk_live_abcdefgh12345"\nthrow new Error("x")\n${"b".repeat(150)}`
    const snippet = extractSnippet(source, 3, 7)
    expect(snippet?.at).toBe("n")
    expect(snippet?.before.length).toBeLessThanOrEqual(100)
    expect(snippet?.after.length).toBeLessThanOrEqual(100)
    expect(snippet?.before).not.toContain("sk_live_abcdefgh")
    expect(renderSnippet(snippet ?? { before: "", at: "", after: "" })).toContain("throw ⟦n⟧ew")
    const plain = "0123456789\nabcdefghij"
    expect(extractSnippet(plain, 2, 3)).toEqual({
      before: "0123456789\nab",
      at: "c",
      after: "defghij",
    })
    expect(extractSnippet(plain, 1, 1)).toEqual({ before: "", at: "0", after: plain.slice(1) })
  })
  it("returns nothing for positions outside the text and keeps surrogate pairs whole", () => {
    expect(extractSnippet("abc", 2, 1)).toBeUndefined()
    expect(extractSnippet("abc", 1, 9)).toBeUndefined()
    expect(extractSnippet("abc", 0, 1)).toBeUndefined()
    expect(extractSnippet("a😀b", 1, 2)?.at).toBe("😀")
  })
  it("withSnippet adds it to diagnostics and the Node helper reads the real file", async () => {
    const dir = tempDir("ec-")
    const file = join(dir, "pay.ts")
    writeFileSync(file, 'line one\nthrow new Error("x")\n')
    const base = normalizeError(new Error("x"))
    const fake = Object.freeze({
      ...base,
      diagnostics: Object.freeze({ ...base.diagnostics, origin: { file, line: 2, column: 1 } }),
    })
    const readIt = (f: string): Promise<string | undefined> => readFile(f, "utf8")
    const withIt = await attachSourceSnippet(fake, { read: readIt })
    expect(withIt.diagnostics?.snippet?.at).toBe("t")
    expect(withIt.diagnostics?.snippet?.before).toBe("line one\n")
    expect(withSnippet(fake, "short")).toBe(fake)
    const missing = Object.freeze({
      ...fake,
      diagnostics: { origin: { file: join(dir, "nope.ts"), line: 1, column: 1 } },
    })
    expect(await attachSourceSnippet(missing, { read: readIt })).toBe(missing)
    expect(
      await attachSourceSnippet(normalizeError("plain string"), { read: readIt }),
    ).toBeDefined()
    const custom = await attachSourceSnippet(fake, { read: async () => "mapped original\nsource" })
    expect(custom.diagnostics?.snippet?.after).toBeDefined()
    expect(JSON.stringify(serializeError(withIt))).not.toContain("snippet")
    expect(JSON.stringify(serializeError(withIt, { diagnostics: true }))).toContain("snippet")
    const round = deserializeError(stringifyError(withIt, { diagnostics: true }), {
      diagnostics: true,
    })
    expect(round.ok && round.error.diagnostics?.snippet?.at).toBe("t")
  })
})

describe("origin of a created error", () => {
  it("points at the caller of create, not at error-cap's factory", () => {
    const failed = defineError({
      namespace: "PAY",
      code: "FAILED",
      category: "payment",
      publicMessage: "It failed.",
      troubleshooting: { text: "Try again.", action: "retry" },
    })
    const e = normalizeError(failed.create(), { definitions: [failed] })
    expect(e.diagnostics?.origin?.file).toContain("observe.test")
  })
})

describe("fingerprint", () => {
  it("is stable for the same problem, ignores the message, and uses the snippet when known", () => {
    const a = normalizeError(new Error("order 1 failed"))
    const b = normalizeError(new Error("order 2 failed"))
    expect(fingerprintOf(a)).toBe(fingerprintOf(b))
    const base = normalizeError(new Error("x"))
    const fp = (src: string) =>
      fingerprintOf(
        withSnippet(
          Object.freeze({
            ...base,
            diagnostics: { origin: { file: "/a.ts", line: 1, column: 1 } },
          }),
          src,
        ),
      )
    expect(fp("alpha beta")).toBe(fp("alpha beta"))
    expect(fp("alpha beta")).not.toBe(fp("gamma delta"))
  })
  it("keeps unknown errors apart by name and code, and known ones by identity", () => {
    const x = fingerprintOf(
      normalizeError(Object.assign(new TypeError("a"), { code: "E1" }), {
        diagnostics: "full",
      }),
    )
    const y = fingerprintOf(normalizeError(Object.assign(new RangeError("a"), { code: "E2" })))
    expect(x).not.toBe(y)
    expect(x.startsWith("CORE.UNKNOWN@1|TypeError|E1")).toBe(true)
    expect(
      fingerprintOf(
        createNormalizer({ definitions: [refund] }).normalize(refund.create()),
      ).startsWith("PAY.REFUND_FAILED@1"),
    ).toBe(true)
  })
})

describe("error store", () => {
  const n = (store: ReturnType<typeof createErrorStore>) =>
    createNormalizer({ definitions: [refund], hooks: { onNormalized: store.onNormalized } })
  it("groups by fingerprint with counts and filters by level, group, code and category", () => {
    const store = createErrorStore()
    const norm = n(store)
    for (let i = 0; i < 3; i++) norm.normalize(refund.create())
    norm.normalize(new Error("x"))
    store.onNormalized(normalizeValidationIssues([{ message: "m", path: ["email"] }]))
    expect(store.total()).toBe(5)
    expect(store.entries().length).toBe(3)
    expect(store.entries().find((e) => e.error.identity.code === "PAY.REFUND_FAILED")?.count).toBe(
      3,
    )
    expect(
      store
        .entries({ minLevel: "error" })
        .map((e) => e.error.level)
        .sort(),
    ).toEqual(["error", "fatal"])
    expect(store.entries({ minLevel: "fatal" })).toHaveLength(1)
    expect(store.entries({ group: "payments" })).toHaveLength(1)
    expect(store.entries({ group: "payments:refunds" })).toHaveLength(1)
    expect(store.entries({ group: "stor" })).toHaveLength(0)
    expect(store.entries({ code: "VALIDATION.INVALID_INPUT" })).toHaveLength(1)
    expect(store.entries({ category: "validation" })).toHaveLength(1)
  })
  it("never reads a clock itself, drops the least recent, notifies and survives bad listeners", () => {
    const noClock = createErrorStore({ maxEntries: 2 })
    const norm = n(noClock)
    norm.normalize(refund.create())
    expect(noClock.entries()[0]?.firstSeen).toBeUndefined()
    let calls = 0
    const stop = noClock.subscribe(() => {
      calls++
      throw new Error("listener")
    })
    norm.normalize(new Error("a"))
    norm.normalize(new TypeError("b"))
    norm.normalize(new RangeError("c"))
    expect(noClock.entries().length).toBe(2)
    expect(noClock.total()).toBe(4)
    expect(calls).toBe(3)
    stop()
    norm.normalize(new Error("z"))
    expect(calls).toBe(3)
    let t = 10
    const timed = createErrorStore({ now: () => t })
    const tn = n(timed)
    tn.normalize(refund.create())
    t = 20
    tn.normalize(refund.create())
    expect(timed.entries()[0]).toMatchObject({ count: 2, firstSeen: 10, lastSeen: 20 })
    timed.clear()
    expect(timed.total()).toBe(0)
    expect(() => createErrorStore({ maxEntries: 0 })).toThrow()
  })
  it("tryCatch feeds it through the same hook", () => {
    const store = createErrorStore()
    const [, e] = tryCatch(
      () => {
        throw refund.create()
      },
      { definitions: [refund], hooks: { onNormalized: store.onNormalized } },
    )
    expect(e?.level).toBe("fatal")
    expect(store.entries({ minLevel: "fatal" })).toHaveLength(1)
  })
  it("enrichment keeps level and groups", () => {
    const e = enrichError(createNormalizer({ definitions: [refund] }).normalize(refund.create()), {
      operation: "refund",
    })
    expect(e.level).toBe("fatal")
    expect(e.groups).toContain("payments")
  })
})
