import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import vm from "node:vm"
import * as acorn from "acorn"
import { build } from "tsup"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  CORE_CALLBACK_FAILED,
  CORE_CANCELLED,
  CORE_INVALID_INPUT,
  CORE_TIMEOUT,
  CORE_UNKNOWN,
  all,
  defineError,
  fail,
  fromProblemDetails,
  guard,
  isError,
  match,
  ok,
  rebuildError,
} from "../src/result-entry/index.js"
import { toClientError } from "../src/client/index.js"
import type { NormalizedError } from "../src/result-entry/index.js"
import { tempDir } from "./temp-dir.js"

const root = path.resolve(import.meta.dirname, "..")

const Charge = defineError({
  namespace: "BILL",
  code: "CHARGE_FAILED",
  category: "payment",
  publicMessage: "The charge of {amount} failed for {account}.",
  troubleshooting: null,
  parameters: {
    amount: { type: "text", reason: "test" },
    account: { type: "text", reason: "test" },
  },
  retry: { retryable: false },
})

const Plain = defineError({
  namespace: "BILL",
  code: "PLAIN",
  category: "payment",
  publicMessage: "Not done.",
  troubleshooting: null,
  retry: { retryable: false },
})

/** Every object in a value, followed through arrays and plain members. */
function everyObject(value: unknown, out: object[] = []): object[] {
  if (typeof value === "object" && value !== null && !out.includes(value)) {
    out.push(value)
    for (const member of Object.values(value)) everyObject(member, out)
  }
  return out
}

describe("fail keeps no thrown message or stack", () => {
  it("a library error keeps only the cause's type and code", () => {
    const cause = Object.assign(new TypeError("CAUSE-MESSAGE with jane@example.com"), {
      code: "E_IO",
    })
    const [, error] = fail(Plain, { cause })
    const text = JSON.stringify(error)
    expect(text).not.toContain("CAUSE-MESSAGE")
    expect(text).not.toContain("jane@example.com")
    expect(text).not.toContain(" at ")
    for (const node of everyObject(error)) {
      const d = (node as { diagnostics?: { message?: unknown; stack?: unknown } }).diagnostics
      expect(d?.message).toBeUndefined()
      expect(d?.stack).toBeUndefined()
    }
    expect(text).toContain("TypeError")
    expect(text).toContain("E_IO")
  })
})

describe('diagnostics: "off" leaves no block anywhere; a cause code off grammar is dropped', () => {
  it("fail diagnostics", () => {
    const cause = Object.assign(new Error("y"), { code: "E_FINE" })
    const [, off] = fail(
      Plain,
      { cause, aggregate: [new Error("a"), new TypeError("b")] as unknown as NormalizedError[] },
      { diagnostics: "off" },
    )
    expect(off.aggregate?.errors).toHaveLength(2)
    expect(off.causes).toHaveLength(1)
    for (const node of everyObject(off))
      expect(Object.keys(node), JSON.stringify(node)).not.toContain("diagnostics")
    // A child that was built earlier keeps the block it was built with: "off" governs what this call builds.
    const [, prebuilt] = fail(Plain, { cause: new Error("x") })
    const [, parent] = fail(Plain, { aggregate: [prebuilt] }, { diagnostics: "off" })
    expect(parent.aggregate?.errors[0]).toBe(prebuilt)
    expect(Object.keys(parent)).not.toContain("diagnostics")
    const odd = Object.assign(new Error("y"), { code: "has spaces and ünïcode" })
    const [, authored] = fail(Plain, { cause: odd })
    expect(JSON.stringify(authored)).not.toContain("ünïcode")
    expect(JSON.stringify(authored)).not.toContain("has spaces")
    const [, kept] = fail(Plain, { cause })
    expect(JSON.stringify(kept)).toContain("E_FINE")
  })
})

describe("Placeholders are filled in the default message", () => {
  it("public message is filled from parameters", () => {
    const [, filled] = fail(Charge, { parameters: { amount: "5 EUR", account: "A-1" } })
    expect(filled.public.message).toBe("The charge of 5 EUR failed for A-1.")
    const [, partial] = fail(Charge, { parameters: { amount: "5 EUR" } })
    expect(partial.public.message).toBe("The charge of 5 EUR failed for ....")
    const Braces = defineError({
      namespace: "BILL",
      code: "BRACES",
      category: "payment",
      publicMessage: "Write {{name}} as {name}.",
      troubleshooting: null,
      parameters: { name: { type: "text", reason: "test" } },
      retry: { retryable: false },
    })
    const [, once] = fail(Braces, { parameters: { name: "{amount}" } })
    expect(once.public.message).toBe("Write {name} as {amount}.")
  })
})

describe("guard never rejects, keeps no thrown text, honours signal and timeout", () => {
  it("guard", async () => {
    const [value, none] = await guard(async () => 7)
    expect([value, none]).toEqual([7, undefined])
    const [, thrown] = await guard(async () => {
      throw Object.assign(new RangeError("GUARD-TEXT secret@example.com"), { code: "E_X" })
    })
    expect(thrown?.identity.code).toBe(CORE_UNKNOWN.identity.code)
    expect(JSON.stringify(thrown)).not.toContain("GUARD-TEXT")
    expect(JSON.stringify(thrown)).toContain("RangeError")
    const [, sync] = guard((): number => {
      throw new Error("SYNC-TEXT")
    })
    expect(JSON.stringify(sync)).not.toContain("SYNC-TEXT")
    const controller = new AbortController()
    const waiting = guard(() => new Promise<never>(() => {}), { signal: controller.signal })
    controller.abort()
    const [, cancelled] = await waiting
    expect(isError(cancelled, CORE_CANCELLED)).toBe(true)
    const [, late] = await guard(() => new Promise<never>(() => {}), { timeoutMs: 10 })
    expect(isError(late, CORE_TIMEOUT)).toBe(true)
    const [, bad] = await guard(5 as never)
    expect(isError(bad, CORE_INVALID_INPUT)).toBe(true)
  })
})

describe("fromProblemDetails copies no remote text into public and never throws", () => {
  it("problem body to error", () => {
    const body = {
      type: "https://evil.example/x",
      title: "REMOTE-TITLE",
      detail: "REMOTE-DETAIL",
      code: "BILL.PLAIN",
      parameters: { amount: "REMOTE-PARAM" },
      errors: [{ path: ["a"], message: "REMOTE-FIELD" }],
    }
    const known = fromProblemDetails(body, [Plain])
    expect(known.identity.code).toBe("BILL.PLAIN")
    expect(known.public.message).toBe("Not done.")
    const unknown = fromProblemDetails({ ...body, code: "OTHER.CODE" })
    expect(unknown.identity.code).toBe("CORE.UNKNOWN")
    for (const error of [known, unknown]) {
      expect(JSON.stringify(error.public)).not.toContain("REMOTE")
      expect(JSON.stringify(toClientError(error))).not.toContain("REMOTE")
    }
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("trap")
        },
        ownKeys() {
          throw new Error("trap")
        },
      },
    )
    for (const input of [undefined, null, 5, "text", [], hostile])
      expect(fromProblemDetails(input).identity.code).toBe("CORE.UNKNOWN")
    expect(
      rebuildError({ code: "BILL.PLAIN", public: { message: "REMOTE" } }, [Plain]).public.message,
    ).toBe("Not done.")
  })
})

describe("Maintainer errors show only the generic sentence", () => {
  it("a maintainer definition publishes no values", () => {
    const Internal = defineError({
      namespace: "BILL",
      code: "LEDGER_BROKEN",
      category: "database",
      audience: "maintainer",
    })
    const [, error] = fail(Internal, {
      parameters: { ledger: "LEDGER-VALUE" },
      details: { row: "ROW-VALUE" },
    })
    expect(error.public.message).toBe("Something went wrong on our side.")
    expect(error.public.parameters).toBeUndefined()
    expect(error.public).not.toHaveProperty("details")
    expect(JSON.stringify(toClientError(error))).not.toContain("-VALUE")
    expect(JSON.stringify(error.diagnostics?.metadata)).toContain("LEDGER-VALUE")
  })
})

describe("all and match behave as stated", () => {
  it("all, match", () => {
    expect(all([ok(1), ok("a")])).toEqual([[1, "a"], undefined])
    expect(all([])).toEqual([[], undefined])
    const first = fail(Plain)
    const second = fail(Charge)
    const stopped = all([ok(1), first, second])
    expect(stopped).toBe(first)
    expect(isError(all([ok(1), "x" as never])[1], CORE_INVALID_INPUT)).toBe(true)
    expect(isError(all("x" as never)[1], CORE_INVALID_INPUT)).toBe(true)
    expect(match(ok(2), { ok: (n) => `n=${n}`, err: () => "failed" })).toEqual(["n=2", undefined])
    expect(match(first, { ok: () => "ok", err: (e) => e.identity.code })).toEqual([
      "BILL.PLAIN",
      undefined,
    ])
    const thrown = match(ok(1), {
      ok: () => {
        throw new Error("HANDLER-TEXT")
      },
      err: () => 0,
    })
    expect(isError(thrown[1], CORE_CALLBACK_FAILED)).toBe(true)
    expect(JSON.stringify(thrown)).not.toContain("HANDLER-TEXT")
    expect(isError(match("x" as never, { ok: () => 1, err: () => 2 })[1], CORE_INVALID_INPUT)).toBe(
      true,
    )
  })
})

describe("the built entries", () => {
  let work = ""
  const file = (name: string): string => path.join(work, name)

  beforeAll(async () => {
    work = tempDir("error-cap-claims-")
    const common = { silent: true, config: false, dts: false, splitting: false } as const
    await build({
      ...common,
      entry: { result: path.join(root, "src/result-entry/index.ts") },
      outDir: work,
      format: ["esm", "cjs"],
      platform: "neutral",
      target: "es2020",
    })
    await build({
      ...common,
      entry: { index: path.join(root, "src/index.ts") },
      outDir: path.join(work, "full"),
      format: ["esm", "cjs"],
      platform: "node",
      target: "node20",
    })
    writeFileSync(file("package.json"), '{ "type": "module" }')
  }, 120_000)

  afterAll(() => {
    rmSync(work, { recursive: true, force: true })
  })

  it("the result entry parses as ES2020 and runs with no Node or DOM global", async () => {
    for (const name of ["result.js", "result.cjs"])
      expect(() =>
        acorn.parse(readFileSync(file(name), "utf8"), {
          ecmaVersion: 2020,
          sourceType: name.endsWith(".js") ? "module" : "script",
        }),
      ).not.toThrow()
    // A bare context holds only the language's own globals: no require, process, Buffer, window or document.
    const sandbox = vm.createContext({})
    const script = new vm.Script(
      `${readFileSync(file("result.cjs"), "utf8")}
       ;(async () => {
         const [, error] = await module.exports.guard(async () => { throw new Error("SANDBOX-TEXT") })
         return JSON.stringify({ code: error.identity.code, text: JSON.stringify(error), globals: [typeof process, typeof require, typeof window, typeof document, typeof Buffer].join() })
       })()`,
    )
    vm.runInContext("var module = { exports: {} }; var exports = module.exports;", sandbox)
    const run = (await script.runInContext(sandbox)) as string
    const seen = JSON.parse(run) as { code: string; text: string; globals: string }
    expect(seen.globals).toBe("undefined,undefined,undefined,undefined,undefined")
    expect(seen.code).toBe("CORE.UNKNOWN")
    expect(seen.text).not.toContain("SANDBOX-TEXT")
  })

  it("definitions work across entries, copies, ESM and CommonJS", async () => {
    const esm = (await import(
      path.join(work, "full", "index.js")
    )) as typeof import("../src/index.js")
    const cjs = createRequire(import.meta.url)(
      path.join(work, "full", "index.cjs"),
    ) as typeof import("../src/index.js")
    const resultCjs = createRequire(import.meta.url)(
      path.join(work, "result.cjs"),
    ) as typeof import("../src/result-entry/index.js")
    const definition = defineError({
      namespace: "BILL",
      code: "ACROSS",
      category: "payment",
      publicMessage: "Across.",
      troubleshooting: null,
      retry: { retryable: false },
    })
    for (const copy of [esm, cjs, resultCjs]) {
      const [, made] = copy.fail(definition) as readonly [undefined, NormalizedError]
      expect(made.identity.code, "built by another copy").toBe("BILL.ACROSS")
      expect(copy.isError(made, definition)).toBe(true)
      expect(isError(made, definition)).toBe(true)
    }
    const fromCjs = defineError({
      ...{},
      namespace: "BILL",
      code: "CJS",
      category: "payment",
      publicMessage: "x",
      troubleshooting: null,
      retry: { retryable: false },
    })
    const normalized = esm
      .createNormalizer({ definitions: [fromCjs] })
      .normalize({ code: "BILL.CJS" })
    expect(normalized.identity.code).toBe("BILL.CJS")
    const defined = cjs.defineError({
      namespace: "BILL",
      code: "OTHER_COPY",
      category: "payment",
      publicMessage: "Other copy.",
      troubleshooting: null,
      retry: { retryable: false },
    })
    expect(
      esm.createNormalizer({ definitions: [defined] }).normalize({ code: "BILL.OTHER_COPY" })
        .identity.code,
    ).toBe("BILL.OTHER_COPY")
  })
})
