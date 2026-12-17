import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  CORE_CALLBACK_FAILED,
  all,
  createErrorReport,
  defineError,
  defineErrors,
  definitionsFromReport,
  fail,
  guard,
  invalidInput,
  isErr,
  isErrorDefinition,
  match,
  normalizeError,
  ok,
  planErrorReport,
  toLogProperties,
  toOtelAttributes,
  type NormalizedError,
} from "../src/index.js"
import { runCli } from "../src/docs/run.js"
import { problemDetailsSchema } from "../src/http/index.js"
import { tempDir } from "./temp-dir.js"

const Missing = defineError({
  namespace: "SURF",
  code: "MISSING",
  category: "not-found",
  publicMessage: "No such order.",
  troubleshooting: null,
})

describe("definition fields", () => {
  it("keeps the new fields on the definition and the report", () => {
    const def = defineError({
      namespace: "SURF",
      code: "FULL",
      category: "runtime",
      publicMessage: "Full.",
      troubleshooting: null,
      title: "Full error",
      summary: "A summary.",
      since: "0.1.0",
      httpStatus: 418,
      developerMessage: "Dev {x}.",
      deprecated: { since: "0.2.0", retired: true },
      messageId: "m".repeat(500),
    })
    expect(def).toMatchObject({ title: "Full error", summary: "A summary.", since: "0.1.0" })
    expect(def.httpStatus).toBe(418)
    expect(def.audience).toBe("user")
    expect(def.deprecated).toEqual({ since: "0.2.0", retired: true })
    const report = createErrorReport({ package: "p", sources: [def], omitCore: true })
    expect(report.errors[0]).toMatchObject({ title: "Full error", httpStatus: 418 })
    const [back] = definitionsFromReport(report)
    expect(back?.httpStatus).toBe(418)
    expect(back?.deprecated?.retired).toBe(true)
  })

  it.each([
    [{ httpStatus: 99 }],
    [{ httpStatus: 1.5 }],
    [{ title: "" }],
    [{ summary: 1 }],
    [{ audience: "robot" }],
    [{ messageId: "m".repeat(501) }],
  ])("rejects %j", (extra) => {
    expect(() =>
      defineError({
        namespace: "SURF",
        code: "BAD",
        category: "runtime",
        publicMessage: "x",
        troubleshooting: null,
        ...extra,
      } as never),
    ).toThrow(TypeError)
  })

  it("publishes no values of a maintainer error", () => {
    const def = defineError({
      namespace: "SURF",
      code: "INTERNAL",
      category: "runtime",
      audience: "maintainer",
    })
    expect(def.publicMessage).toBe("Something went wrong on our side.")
    expect(def.messageId).toBe("core.maintainer_only")
    expect(def.troubleshooting).toBeUndefined()
    const [, error] = fail(def, { parameters: { a: 1 }, details: { b: 2 }, metadata: { c: 3 } })
    expect(error.public.parameters).toBeUndefined()
    expect(error.public).not.toHaveProperty("details")
    expect(error.diagnostics?.metadata).toEqual({ a: 1, b: 2, c: 3 })
  })

  it("carries retry advice and siblings of one occurrence", () => {
    const [, one] = invalidInput("a", "a number")
    const [, two] = invalidInput("b", "a string")
    const [, error] = fail(Missing, {
      retry: { retryable: true, retryAfterMs: 2000 },
      aggregate: [one, two],
    })
    expect(error.retry).toEqual({ retryable: true, retryAfterMs: 2000 })
    expect(error.aggregate?.errors).toEqual([one, two])
    expect(toLogProperties(error)["problems"]).toHaveLength(2)
    const [, bad] = fail(Missing, { retry: { retryable: "maybe" } as never })
    expect(bad.retry).toEqual({ retryable: "unknown" })
  })

  it("builds a catalog from plain entries", () => {
    const catalog = defineErrors({
      namespace: "SURF",
      docsBase: "https://docs.example/errors/",
      groups: ["surf"],
      owner: "surf-pkg",
      errors: {
        A_ONE: { category: "not-found", publicMessage: "One.", troubleshooting: null },
        B_TWO: {
          audience: "maintainer",
          category: "runtime",
          docs: "https://other.example/x",
        },
      },
    })
    expect(catalog.errors.A_ONE.docs).toBe("https://docs.example/errors/SURF.A_ONE")
    expect(catalog.errors.B_TWO.docs).toBe("https://other.example/x")
    expect(catalog.errors.A_ONE.groups).toEqual(["surf"])
    expect(catalog.errors.B_TWO.owner).toBe("surf-pkg")
    expect(catalog.definitions).toHaveLength(2)
    expect(isErrorDefinition(catalog.errors.A_ONE)).toBe(true)
    expect(isErrorDefinition({ ...catalog.errors.A_ONE })).toBe(false)
    expect(isErrorDefinition(null)).toBe(false)
  })
})

describe("result helpers", () => {
  it("all gives every value or the first failure", () => {
    expect(all([ok(1), ok("a")])).toEqual([[1, "a"], undefined])
    const failed = fail(Missing)
    expect(all([ok(1), failed, invalidInput("x", "y")])).toBe(failed)
    expect(all([ok(1), "nope" as never])[1]?.identity.code).toBe("CORE.INVALID_INPUT")
    expect(all("nope" as never)[1]?.identity.code).toBe("CORE.INVALID_INPUT")
  })

  it("match runs the right handler and turns a throw into a failure", () => {
    expect(match(ok(2), { ok: (n) => n * 2, err: () => 0 })).toEqual([4, undefined])
    expect(match(fail(Missing), { ok: () => "ok", err: (e) => e.identity.code })).toEqual([
      "SURF.MISSING",
      undefined,
    ])
    const [, thrown] = match(ok(1), {
      ok: () => {
        throw new Error("secret text")
      },
      err: () => 0,
    })
    expect(thrown?.identity.code).toBe(CORE_CALLBACK_FAILED.identity.code)
    expect(JSON.stringify(thrown)).not.toContain("secret text")
    expect(thrown?.causes[0]?.diagnostics?.thrownType).toBe("Error")
    expect(match("x" as never, { ok: () => 1, err: () => 2 })[1]?.identity.code).toBe(
      "CORE.INVALID_INPUT",
    )
  })

  it("guard keeps the type and code of what was thrown, and stays synchronous without a wait", async () => {
    const sync = guard(() => {
      throw Object.assign(new TypeError("password=hunter2"), { code: "E_BAD" })
    }) as unknown as readonly [unknown, NormalizedError | undefined]
    expect(isErr(sync as never)).toBe(true)
    expect(JSON.stringify(sync)).not.toContain("hunter2")
    expect(sync[1]?.diagnostics).toMatchObject({ thrownType: "TypeError", originalCode: "E_BAD" })
    expect(guard(() => 3)).toEqual([3, undefined])
    const seen: NormalizedError[] = []
    const rejected = await guard(async () => Promise.reject(new Error("x")), {
      onError: (e) => seen.push(e),
    })
    expect(rejected[1]?.identity.code).toBe("CORE.UNKNOWN")
    expect(seen).toHaveLength(1)
    const timed = await guard(() => new Promise<never>(() => undefined), { timeoutMs: 5 })
    expect(timed[1]?.identity.code).toBe("CORE.TIMEOUT")
    const controller = new AbortController()
    const cancelled = guard(() => new Promise<never>(() => undefined), {
      signal: controller.signal,
    })
    controller.abort()
    expect((await cancelled)[1]?.identity.code).toBe("CORE.CANCELLED")
  })
})

describe("otel attributes", () => {
  it("gives the code, and the exception parts only when asked", () => {
    const error = normalizeError(new TypeError("boom"), { diagnostics: "full" })
    expect(toOtelAttributes(error)).toEqual({ "error.type": "CORE.UNKNOWN" })
    const exception = toOtelAttributes(error, { exception: true })
    expect(exception["exception.type"]).toBe("TypeError")
    expect(exception["exception.message"]).toBe("boom")
    expect(exception["exception.stacktrace"]).toContain("TypeError")
    const bare = toOtelAttributes(normalizeError(new Error("x"), { diagnostics: "off" }), {
      exception: true,
    })
    expect(bare).toEqual({ "error.type": "CORE.UNKNOWN" })
    expect(
      toOtelAttributes({ identity: { code: "EVIL.X" } } as never, { exception: true }),
    ).toEqual({ "error.type": "CORE.UNKNOWN" })
  })
})

describe("error report plan", () => {
  it("lists every document as data, the same each time", () => {
    const input = {
      package: "surf",
      version: "1.2.3",
      sources: [Missing],
      baseUrl: "https://docs.example/errors/",
    }
    const plan = planErrorReport(input)
    const paths = plan.files.map((f) => f.path)
    expect(paths).toContain("ERRORS.md")
    expect(paths).toContain("errors.json")
    expect(paths).toContain("problem-details.schema.json")
    expect(paths).toContain("errors/SURF.MISSING.md")
    expect(paths).toContain("errors/CORE.TIMEOUT.md")
    expect([...paths].sort()).toEqual(paths)
    expect(planErrorReport(input)).toEqual(plan)
    const page = plan.files.find((f) => f.path === "errors/CORE.TIMEOUT.md")?.text ?? ""
    expect(page).toContain("HTTP status | 504")
    const schema = plan.files.find((f) => f.path === "problem-details.schema.json")?.text ?? ""
    expect(JSON.parse(schema)).toEqual(problemDetailsSchema)
  })
})

describe("the report command", () => {
  it("writes, then checks, then finds drift", async () => {
    const dir = tempDir("ec-report-")
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    try {
      const definitions = join(dir, "defs.mjs")
      writeFileSync(definitions, "export default []\n")
      const out = join(dir, "out")
      const run = (mode: string): Promise<number> =>
        runCli(["report", "--definitions", definitions, "--out", out, mode, "--name", "demo"])
      expect(await run("--check")).toBe(1)
      expect(await run("--write")).toBe(0)
      expect(readFileSync(join(out, "errors/CORE.TIMEOUT.md"), "utf8")).toContain("CORE.TIMEOUT")
      expect(await run("--check")).toBe(0)
      writeFileSync(join(out, "ERRORS.md"), "edited\n")
      expect(await run("--check")).toBe(1)
      expect(log.mock.calls.some(([line]) => String(line) === "drift: ERRORS.md")).toBe(true)
    } finally {
      vi.restoreAllMocks()
      rmSync(dir, { recursive: true, force: true })
    }
    expect(error).toBeDefined()
  })

  it("needs a definitions module, an output folder and exactly one mode", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    try {
      expect(await runCli(["report", "--definitions", "x.mjs"])).toBe(2)
      expect(
        await runCli(["report", "--definitions", "x.mjs", "--out", "o", "--check", "--write"]),
      ).toBe(2)
      expect(
        await runCli(["report", "--definitions", "/nonexistent/x.mjs", "--out", "o", "--check"]),
      ).toBe(2)
    } finally {
      vi.restoreAllMocks()
    }
    expect(error).toBeDefined()
  })
})
