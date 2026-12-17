import { types } from "node:util"
import { describe, expect, it } from "vitest"
import * as root from "../src/index.js"
import * as result from "../src/result-entry/index.js"
import * as http from "../src/http/index.js"
import * as stripe from "../src/stripe/index.js"
import * as fetchEntry from "../src/fetch/index.js"
import * as database from "../src/database/index.js"
import * as conformance from "../src/conformance/index.js"
import * as standardSchema from "../src/standard-schema/index.js"
import * as valibot from "../src/valibot/index.js"
import * as tooling from "../src/tooling/index.js"
import * as node from "../src/node/index.js"
import * as docs from "../src/docs/index.js"
import { READ } from "./pollution-names.js"

// Every exported function that takes a caller's value is run here while `Object.prototype` holds one more name.
const entries: Record<string, object> = {
  root,
  result,
  http,
  stripe,
  fetch: fetchEntry,
  database,
  conformance,
  "standard-schema": standardSchema,
  valibot,
  tooling,
  node,
  docs,
}

const APP = root.defineError({
  namespace: "APP",
  code: "LISTED",
  category: "validation",
  publicMessage: "Check {count} fields.",
  parameters: { count: { type: "integer" } },
  troubleshooting: { text: "Fix them.", action: "fix-input" },
})
const CATALOG = root.defineErrors({
  namespace: "SHOP",
  errors: {
    EMPTY: { category: "not-found", publicMessage: "Nothing here.", troubleshooting: null },
  },
})
const sample = (): root.NormalizedError =>
  root.fail(APP, { parameters: { count: 2 }, metadata: { row: 1 } })[1]
const report = (): root.ErrorReport => root.createErrorReport({ package: "p", sources: [APP] })
const thrownError = (): never => {
  throw new Error("thrown words")
}
const issues = [{ message: "bad", path: ["a"] }]
const at = (): root.NormalizedError => {
  const failed = new Error("x")
  failed.stack = "Error: x\n    at run (/app/a.ts:1:2)"
  return root.normalizeError(failed)
}

/** One run of each export, with a plain caller value. */
const cases: Record<string, () => unknown> = {
  DefinitionRegistry: () => new root.DefinitionRegistry([APP, CATALOG]).find("SHOP.EMPTY"),
  ParserRegistry: () => new root.ParserRegistry().snapshot(),
  all: () => root.all([root.ok(1), root.ok(2)]),
  buildDefaultCatalog: () => root.buildDefaultCatalog([APP]),
  catalogFromReport: () => root.catalogFromReport(report()),
  containsSecret: () => root.containsSecret("Bearer abcDEF123456ghiJKL789"),
  createCancellationParser: () => {
    const parser = root.createCancellationParser({
      id: "app.cancel",
      isCancellation: (input) => input === "stop",
    })
    return root.createNormalizer({ parsers: [parser] }).normalize("stop")
  },
  createErrorReport: () => report(),
  createErrorStore: () => {
    const store = root.createErrorStore({})
    store.onNormalized(sample())
    return [store.total(), store.entries({}).map((entry) => [entry.count, entry.error.public])]
  },
  createMessageResolver: () => {
    const resolver = root.createMessageResolver({ defaultLocale: "en", messages: {} })
    return [resolver.resolve(sample()), resolver.text("app.listed")]
  },
  createNormalizer: () => root.createNormalizer({}).normalize(new Error("thrown words")),
  createParserRegistry: () => root.createParserRegistry().snapshot(),
  createRedactionPolicy: () => root.containsSecret("kept", root.createRedactionPolicy({})),
  defineError: () =>
    root.defineError({
      namespace: "A",
      code: "B",
      category: "unknown",
      publicMessage: "m",
      troubleshooting: null,
    }),
  defineErrorCatalog: () => root.defineErrorCatalog({ namespace: "APP", errors: { LISTED: APP } }),
  defineErrors: () =>
    root.defineErrors({
      namespace: "B",
      errors: { C: { category: "unknown", publicMessage: "m", troubleshooting: null } },
    }),
  definitionsFromReport: () => root.definitionsFromReport(report()),
  deserializeError: () => root.deserializeError(root.stringifyError(sample())),
  enrichError: () => root.enrichError(sample(), { requestId: "r1" }),
  err: () => root.err(sample()),
  errorDocsUrl: () => root.errorDocsUrl("A.B", "https://example.test"),
  extractSnippet: () => root.extractSnippet("one\ntwo", 1, 1),
  fail: () => root.fail(APP, { parameters: { count: 1 } }),
  fieldMessageMap: () => root.fieldMessageMap([{ path: ["a"], code: "required", messageId: "x" }]),
  fieldProblems: () => root.fieldProblems(sample()),
  fingerprintOf: () => root.fingerprintOf(sample()),
  fromLocaleMaps: () => root.fromLocaleMaps({ en: { a: "b" } }),
  fromProblemDetails: () => root.fromProblemDetails({ code: "APP.LISTED" }, [APP]),
  guard: () => root.guard(thrownError, {}),
  hasCode: () => root.hasCode({ code: "APP.LISTED" }, APP),
  internalDefect: () => root.internalDefect(new Error("thrown words")),
  invalidInput: () => root.invalidInput("limit", "a number"),
  isAnyError: () => root.isAnyError(sample(), [APP]),
  isBuiltError: () => [root.isBuiltError(sample()), root.isBuiltError({})],
  isErr: () => root.isErr(root.ok(1)),
  isError: () => root.isError(sample(), APP),
  isErrorCode: () => root.isErrorCode("A.B", ["A.B"]),
  isErrorDefinition: () => [root.isErrorDefinition(APP), root.isErrorDefinition({})],
  isNormalizedError: () => [root.isNormalizedError(sample()), root.isNormalizedError({})],
  isOk: () => root.isOk(root.ok(1)),
  logLevelOf: () => root.logLevelOf(sample()),
  match: () => root.match(root.ok(1), { ok: (data) => data, err: () => 0 }),
  matchLocale: () => root.matchLocale(["fr-CA"], ["fr", "en"], { defaultLocale: "en" }),
  mergeCatalogs: () => root.mergeCatalogs({ a: { en: "b" } }, {}),
  mergeReports: () => root.mergeReports("m", report()),
  normalizeError: () => root.normalizeError(new Error("thrown words")),
  normalizeErrorsBaseUrl: () => root.normalizeErrorsBaseUrl("https://example.test/"),
  ok: () => root.ok(1),
  parseAcceptLanguage: () => root.parseAcceptLanguage("fr-CA, en;q=0.5"),
  parseOrigin: () => root.parseOrigin("Error: x\n    at run (/app/a.ts:1:2)"),
  planErrorReport: () => root.planErrorReport({ package: "p", sources: [APP] }),
  rebuildError: () => root.rebuildError({ code: "APP.LISTED" }, [APP]),
  renderErrorReportMarkdown: () => root.renderErrorReportMarkdown(report()),
  renderSnippet: () => root.renderSnippet(root.extractSnippet("one\ntwo", 1, 1) as never),
  reportDrift: () => root.reportDrift(report(), report()),
  resolveLimits: () => root.resolveLimits({}),
  serializeError: () => root.serializeError(sample()),
  stringifyError: () => root.stringifyError(sample()),
  toClientError: () => root.toClientError(sample()),
  toLogProperties: () => root.toLogProperties(sample()),
  toOtelAttributes: () => root.toOtelAttributes(sample()),
  tryCatch: () => root.tryCatch(thrownError),
  unwrapOr: () => root.unwrapOr(root.ok(1), 0),
  verifyCatalog: () =>
    root.verifyCatalog({ messages: {}, definitions: [APP], defaultLocale: "en" }),
  withSnippet: () => root.withSnippet(at(), "one\ntwo"),
  httpStatusFrom: () => http.httpStatusFrom([APP], 500)(sample()),
  isProblemDetails: () => http.isProblemDetails(http.toProblemDetails(sample())),
  toHttpResponse: () => http.toHttpResponse(sample()),
  toProblemDetails: () => http.toProblemDetails(sample()),
  toProblemResponse: () => http.toProblemResponse(http.toProblemDetails(sample())),
  createStripeErrorParser: () =>
    root
      .createNormalizer({ parsers: [stripe.createStripeErrorParser()] })
      .normalize({ type: "card_error", code: "card_declined" }),
  createFetchErrorParser: () =>
    root
      .createNormalizer({ parsers: [fetchEntry.createFetchErrorParser()] })
      .normalize(new TypeError("Failed to fetch")),
  normalizeHttpResponse: () => fetchEntry.normalizeHttpResponse({ status: 500, body: {} }),
  createDatabaseErrorParser: () =>
    root
      .createNormalizer({ parsers: [database.createDatabaseErrorParser({ driver: "postgres" })] })
      .normalize({ code: "23505", severity: "ERROR" }),
  redactionCases: () =>
    conformance
      .redactionCases({ version: 1, about: "a", mustHide: [], mustKeep: [], limits: [] } as never)
      .map((one) => one.id),
  runCases: () =>
    conformance.runCases(
      [{ id: "one", title: "t", run: (subject: number) => void subject }],
      () => 1,
    ),
  createStandardSchemaParser: () =>
    root
      .createNormalizer({ parsers: [standardSchema.createStandardSchemaParser()] })
      .normalize({ issues }),
  normalizeValidationIssues: () => standardSchema.normalizeValidationIssues(issues),
  createValibotParser: () =>
    root.createNormalizer({ parsers: [valibot.createValibotParser()] }).normalize({ issues }),
  isMessageId: () => valibot.isMessageId("a.b"),
  normalizeValibotIssues: () => valibot.normalizeValibotIssues(issues),
  compareReportPlan: () => tooling.compareReportPlan({ files: [] }, () => undefined),
  parseReportArguments: () => tooling.parseReportArguments(["--definitions", "d.js", "--out", "o"]),
  unsafeReportPaths: () => tooling.unsafeReportPaths({ files: [{ path: "a.md", text: "" }] }),
  attachSourceSnippet: () =>
    node.attachSourceSnippet(at(), { read: () => Promise.resolve("one\ntwo") }),
  updateComment: () => docs.updateComment("/** Text. */", [], () => undefined, false),
  // The compiler that `syncDocs` runs reads inherited names as its own options, so this case stops before it
  // loads: the project has no TypeScript. SECURITY.md says so.
  syncDocs: () =>
    docs.syncDocs({ project: "/nowhere/tsconfig.json", definitions: [], mode: "check" }),
}

/** A result as text, without what differs with the caller's position. */
async function run(one: () => unknown): Promise<string> {
  try {
    const value = await one()
    return (
      JSON.stringify(value, (_key, item: unknown) => {
        if (typeof item === "function") return "function"
        return item instanceof Set || item instanceof Map ? [...item] : item
      })
        ?.replace(/\\n\s+at .*?(?=\\n|")/g, "")
        .replace(/:\d+:\d+/g, ":0:0") ?? "undefined"
    )
  } catch (error) {
    return `threw ${String(error instanceof Error ? error.message : error)}`
  }
}

describe("every exported function and a polluted Object.prototype", () => {
  it("has a case for every export", () => {
    const missing = Object.entries(entries).flatMap(([entry, made]) =>
      Object.entries(made)
        .filter(([name, value]) => typeof value === "function" && !(name in cases))
        .map(([name]) => `${entry} ${name}`),
    )
    expect(missing).toEqual([])
  })

  it("answers the same whatever listed name is inherited", { timeout: 600_000 }, async () => {
    const clean: Record<string, string> = {}
    for (const [name, one] of Object.entries(cases)) clean[name] = await run(one)
    const changed = new Set<string>()
    for (const name of new Set(READ)) {
      if (name in Object.prototype) continue
      for (const value of [true, "full", () => "polluted", { code: "ATTACK" }, ["ATTACK"]])
        for (const [called, one] of Object.entries(cases)) {
          if (changed.has(`${called} ${name}`)) continue
          Reflect.set(Object.prototype, name, value)
          let got: string
          try {
            got = await run(one)
          } finally {
            Reflect.deleteProperty(Object.prototype, name)
          }
          if (got !== clean[called]) changed.add(`${called} ${name}`)
        }
    }
    expect([...changed]).toEqual([])
  })
})

/** The path of every proxy in `value`: a value of the library's own would be one only if a view had left it. */
function proxies(value: unknown, path = "value", seen = new Set<unknown>()): string[] {
  if (types.isProxy(value)) return [path]
  if (typeof value !== "object" || value === null || seen.has(value)) return []
  seen.add(value)
  const inner =
    value instanceof Map || value instanceof Set
      ? [...value].map((item, i) => [String(i), item] as const)
      : Reflect.ownKeys(value).map((key) => {
          const held = Reflect.getOwnPropertyDescriptor(value, key)?.value as unknown
          return [String(key), held] as const
        })
  return inner.flatMap(([key, item]) => proxies(item, `${path}.${key}`, seen))
}

describe("no view leaves the library", () => {
  it("returns no view from any export", async () => {
    const found: string[] = []
    for (const [name, one] of Object.entries(cases)) {
      // What is thrown leaves the library too.
      const value = await Promise.resolve()
        .then(one)
        .catch((thrown: unknown) => thrown)
      found.push(...proxies(value).map((path) => `${name} ${path}`))
    }
    expect(found).toEqual([])
  })

  it("returns plain records that structuredClone takes", () => {
    const error = sample()
    for (const record of [
      root.toClientError(error),
      root.toLogProperties(error),
      root.toOtelAttributes(error),
      root.serializeError(error),
      root.createErrorReport({ package: "p", sources: [APP] }),
      http.toProblemDetails(error),
      http.toHttpResponse(error),
      http.toProblemResponse(http.toProblemDetails(error)),
    ])
      expect(() => structuredClone(record)).not.toThrow()
  })

  it("hands every callback the app's own objects", async () => {
    const seen: unknown[] = []
    /** Records what a callback was given and what it was called on. */
    function watch<T>(answer: T): (this: unknown, ...given: unknown[]) => T {
      return function (this: unknown, ...given: unknown[]): T {
        seen.push(this, ...given)
        return answer
      }
    }
    const resolver = {
      contract: 1 as const,
      supportedLocales: [],
      text: watch(undefined),
      resolve: watch({ message: "m", messageId: "x", locale: "en", via: "exact" as const }),
    }
    const clientOptions = { resolver }
    const error = sample()
    root.toClientError(error, clientOptions)
    expect(seen).toContain(error)
    expect(seen).toContain(clientOptions)

    const failOptions = { onError: watch(undefined), normalizeCause: watch(error) }
    root.fail(APP, { cause: new Error("x") }, failOptions)
    expect(seen).toContain(failOptions)

    const problemOptions = {
      titles: watch("t"),
      typeBase: "https://example.test",
      status: watch(500),
      resolver,
    }
    seen.length = 0
    http.toProblemDetails(error, problemOptions)
    // `titles` is called on the options, and the resolver is given them: both get the app's own object.
    expect(seen.filter((value) => value === problemOptions)).toHaveLength(2)

    const cancel = { id: "app.cancel", isCancellation: watch(true) }
    const parser = root.createCancellationParser(cancel)
    const hooks = { onNormalized: watch(undefined), onParserFailure: watch(undefined) }
    root.createNormalizer({ parsers: [parser], hooks }).normalize("stop")
    expect(seen).toContain(cancel)

    const storeOptions = { now: watch(1) }
    const store = root.createErrorStore(storeOptions)
    store.subscribe(watch(undefined))
    store.onNormalized(error)
    expect(seen).toContain(storeOptions)

    const reader = { read: watch(Promise.resolve("one")) }
    await node.attachSourceSnippet(at(), reader)
    expect(seen).toContain(reader)

    const guardOptions = { onError: watch(undefined) }
    root.guard(thrownError, guardOptions)
    root.match(root.err(error), { ok: watch(1), err: watch(2) })
    expect(seen.filter((value) => types.isProxy(value))).toEqual([])
    expect(seen.flatMap((value) => proxies(value))).toEqual([])
  })
})

describe("options a view reads through", () => {
  it("may be frozen", () => {
    const options = Object.freeze({
      diagnostics: "full" as const,
      redaction: root.createRedactionPolicy(),
    })
    const made = root.createNormalizer(options).normalize(new Error("kept"))
    expect(made.diagnostics?.message).toBe("kept")
    const frozen = Object.freeze({ onError: Object.freeze((): void => {}) })
    expect(root.fail(APP, {}, frozen)[1].identity.code).toBe("APP.LISTED")
  })

  it("may be a revoked or a throwing proxy, without a throw where none is promised", () => {
    const revoked = Proxy.revocable({}, {})
    revoked.revoke()
    const throwing = new Proxy(
      {},
      {
        get(): never {
          throw new Error("trap")
        },
        getPrototypeOf(): never {
          throw new Error("trap")
        },
      },
    )
    for (const options of [revoked.proxy, throwing]) {
      expect(() => root.normalizeError(new Error("x"), options)).not.toThrow()
      expect(() => root.fail(APP, {}, options)).not.toThrow()
      expect(() => root.guard(thrownError, options)).not.toThrow()
    }
  })
})
