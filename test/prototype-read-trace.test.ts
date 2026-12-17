// Finds the reads of `Object.prototype` itself: a getter for every name in the source is put there, each exported
// function is called, and a getter that runs because the package's code read the name is a hit.
import { readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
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
import { REPO } from "./repo-source.js"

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

/**
 * Reads of names the package does not own, each with its reason. `syncDocs` runs the TypeScript compiler, which
 * reads inherited names as its own options; SECURITY.md says so, and no call here loads it.
 */
const ALLOWED: ReadonlySet<string> = new Set<string>([])

/** Every name the source writes as a word: each property it can read is among them. */
function sourceNames(): string[] {
  const names = new Set<string>()
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (!entry.name.endsWith(".generated.ts")) {
        const code = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
        for (const [word] of code.matchAll(/\b[A-Za-z_$][\w$]*\b/g)) names.add(word)
      }
    }
  }
  // The committed source, also when the test runs from an instrumented copy.
  walk(resolve(REPO, "src"))
  // `then` would make every object a thenable for the test runner itself.
  // `return` is the iterator protocol, which array destructuring asks for in any code; the package declares no such name.
  return [...names].filter(
    (name) => !(name in Object.prototype) && name !== "then" && name !== "return",
  )
}

/** The calls under `read`, with what read each inherited name. */
async function trace(
  names: readonly string[],
  calls: Record<string, () => unknown>,
  owned = /\/src\/[^ ]+\.ts/,
) {
  const hits = new Map<string, string>()
  const failed: string[] = []
  let current = ""
  for (const name of names) {
    const descriptor = Object.setPrototypeOf(
      {
        configurable: true,
        get() {
          const caller = (new Error().stack ?? "").split("\n").slice(2, 4)
          const here = caller.find((line) => owned.test(line))
          if (here !== undefined) {
            const at = here.replace(/^.*\/src\//, "").replace(/\)$/, "")
            if (!hits.has(`${name} @ ${at}`)) hits.set(`${name} @ ${at}`, current)
          }
          return undefined
        },
        set(this: object, value: unknown) {
          Object.defineProperty(
            this,
            name,
            Object.setPrototypeOf(
              { value, writable: true, enumerable: true, configurable: true },
              null,
            ) as PropertyDescriptor,
          )
        },
      },
      null,
    ) as PropertyDescriptor
    Reflect.defineProperty(Object.prototype, name, descriptor)
  }
  try {
    for (const [called, one] of Object.entries(calls)) {
      current = called
      try {
        await one()
      } catch (error) {
        failed.push(
          `${called}: ${String((error as Error).message).slice(0, 90)} ${String(
            (error as Error).stack,
          )
            .split("\n")
            .slice(1, 6)
            .join(" | ")}`,
        )
      }
    }
  } finally {
    for (const name of names) Reflect.deleteProperty(Object.prototype, name)
  }
  return { hits, failed }
}

const bad = root.defineError({
  namespace: "APP",
  code: "BAD",
  category: "validation",
  publicMessage: "bad {n}",
  parameters: { n: { type: "integer" } },
  troubleshooting: { text: "t {n}", action: "fix-input" },
})
const plain = root.defineError({
  namespace: "APP",
  code: "PL",
  category: "payment",
  publicMessage: "plain",
  troubleshooting: null,
})
const thrown = (): Error => Object.assign(new Error("boom"), { code: "E1" })
const boom = (): never => {
  throw thrown()
}
const issues = [{ message: "m", path: ["a"] }]
const vIssues = [{ message: "m", type: "string", kind: "schema", path: [{ key: "a" }] }]
const at = (): root.NormalizedError => {
  const failed = new Error("x")
  failed.stack = "Error: x\n    at run (/app/a.ts:1:2)"
  return root.normalizeError(failed)
}
const e = root.normalizeError(thrown())
const f = root.fail(bad, { parameters: { n: 1 } })[1]
const resolver = root.createMessageResolver({
  defaultLocale: "en",
  messages: { "app.bad": { en: "hi {n}" }, "validation.invalid": { en: "bad field" } },
})
const full = root.createMessageResolver({
  defaultLocale: "en",
  fallbacks: { "fr-CA": ["fr"] },
  messages: { "app.bad": { en: "hi {n}", fr: "salut {n}" } },
})
const bareResolver: root.MessageResolver = {
  contract: 1,
  supportedLocales: [],
  text: () => undefined,
  resolve: (error) => ({
    message: "m",
    messageId: error.public.messageId,
    locale: "en",
    via: "exact",
  }),
}
// Made here: the runtime loads its fetch classes on first use, which the getters below would break.
const headers = new Headers()
// An option that is an accessor is dropped, which the error records.
const accessorOptions = Object.defineProperty({}, "limits", { get: () => 1, enumerable: true })
const report = root.createErrorReport({ package: "p", sources: [bad] })
const reader = { read: (): Promise<string> => Promise.resolve("a\nb\nc") }
const through = (input: unknown, parsers: readonly root.ErrorParser[]): unknown =>
  root.createNormalizer({ parsers }).normalize(input)
const parse = (result: object): root.ErrorParser => ({
  contract: 1,
  id: "t.one",
  priority: 1,
  match: () => true,
  parse: () => result as never,
})

/** Each export, with each optional argument omitted, `{}` and filled. */
const calls: Record<string, () => unknown> = {
  DefinitionRegistry: () => [
    new root.DefinitionRegistry().find("APP.BAD"),
    new root.DefinitionRegistry([bad]).find("APP.BAD", 1),
  ],
  ParserRegistry: () => [
    new root.ParserRegistry(),
    new root.ParserRegistry([parse({})]).snapshot(),
  ],
  all: () => [root.all([]), root.all([root.ok(1), root.err(f)])],
  buildDefaultCatalog: () => [
    root.buildDefaultCatalog([bad]),
    root.buildDefaultCatalog([bad, plain], "fr"),
  ],
  catalogFromReport: () => [root.catalogFromReport(report), root.catalogFromReport(report, "fr")],
  containsSecret: () => [
    root.containsSecret("password=x"),
    root.containsSecret('{"a":1}', root.createRedactionPolicy()),
  ],
  createCancellationParser: () => [
    through(thrown(), [root.createCancellationParser({ id: "a.c", isCancellation: () => true })]),
    through(thrown(), [
      root.createCancellationParser({ id: "a.d", priority: 1, isCancellation: () => false }),
    ]),
  ],
  createErrorReport: () => [
    root.createErrorReport({ package: "p", sources: [] }),
    root.createErrorReport({ package: "p", version: "1", sources: [bad, plain], omitCore: true }),
  ],
  createErrorStore: () =>
    [
      root.createErrorStore(),
      root.createErrorStore({}),
      root.createErrorStore({ maxEntries: 1, now: () => 1 }),
    ].map((store) => {
      store.subscribe(() => {})()
      store.onNormalized(e)
      store.onNormalized(f)
      const found = [
        store.entries(),
        store.entries({}),
        store.entries({ group: "a", minLevel: "info" }),
      ]
      store.clear()
      return [found, store.total()]
    }),
  createMessageResolver: () =>
    [resolver, full].flatMap((one) => [
      one.resolve(f),
      one.resolve(f, {}),
      one.resolve(f, { locales: ["fr-CA"], acceptLanguage: "fr", values: { n: 2 } }),
      one.resolve(e),
      one.text("app.bad"),
      one.text("app.bad", {}),
      one.text("app.bad", { locales: ["fr"], values: { n: 2 } }),
    ]),
  createNormalizer: () => [
    root.createNormalizer().normalize(thrown()),
    root.createNormalizer({}).normalize(thrown(), {}),
    root.createNormalizer({ hooks: {} }).normalize(thrown()),
    root
      .createNormalizer({
        definitions: [bad],
        parsers: [],
        limits: {},
        groups: ["a"],
        context: {},
        includeStack: false,
        diagnostics: "full",
        redaction: root.createRedactionPolicy(),
        hooks: { onNormalized: () => {}, onParserFailure: () => {} },
      })
      .normalize(thrown(), { context: { requestId: "r" } }),
    through("x", [parse({ definition: bad })]),
    through("x", [parse({ definition: bad, diagnostics: {}, retry: { retryable: true } })]),
    through("x", [parse({})]),
    root.createNormalizer({ diagnostics: "full", hooks: {} }).normalize({ a: 1 }),
    root.createNormalizer({ diagnostics: "off" }).normalize(new AggregateError([thrown()], "x")),
    root.createNormalizer().normalize(new Error("x", { cause: thrown() })),
    root.createNormalizer().normalize(new DOMException("x", "AbortError")),
    root.createNormalizer({ definitions: [bad] }).normalize(bad.create()),
    root
      .createNormalizer({ definitions: [bad] })
      .normalize(bad.create({ parameters: { n: 1 }, fields: [], cause: 1, fix: "f" })),
  ],
  createParserRegistry: () => [
    root.createParserRegistry(),
    root.createParserRegistry([parse({})]).snapshot(),
  ],
  createRedactionPolicy: () => [
    root.createRedactionPolicy(),
    root.createRedactionPolicy({}),
    root.containsSecret(
      '{"a":"kept"}',
      root.createRedactionPolicy({
        keys: ["a"],
        paths: ["b.c"],
        patterns: [/x/],
        values: ["secret"],
        shouldRedact: () => false,
        replacement: "-",
      }),
    ),
  ],
  defineError: () => [
    root
      .defineError({
        namespace: "A",
        code: "B",
        category: "runtime",
        publicMessage: "m",
        troubleshooting: null,
      })
      .create(),
    root.defineError({
      namespace: "A",
      code: "C",
      category: "runtime",
      audience: "maintainer",
      developerFix: "f",
    } as never),
    bad.create({}),
  ],
  defineErrorCatalog: () => root.defineErrorCatalog({ namespace: "APP", errors: { PL: plain } }),
  defineErrors: () => [
    root.defineErrors({
      namespace: "A",
      errors: { B: { category: "runtime", publicMessage: "m", troubleshooting: null } },
    }),
    root.defineErrors({
      namespace: "A",
      docsBase: "https://example.test",
      groups: ["a"],
      owner: "o",
      errors: { B: { category: "runtime", publicMessage: "m", troubleshooting: null } },
    }),
  ],
  definitionsFromReport: () => root.definitionsFromReport(report),
  deserializeError: () => [
    root.deserializeError(root.serializeError(f)),
    root.deserializeError(root.stringifyError(f), {}),
    root.deserializeError(root.stringifyError(e), {
      limits: {},
      redaction: root.createRedactionPolicy(),
    }),
    root.deserializeError("{}"),
  ],
  enrichError: () => [
    root.enrichError(e, { requestId: "r" }),
    root.enrichError(e, {}, {}),
    root.enrichError(f, { traceId: "t" }, { conflict: "replace", limits: {} }),
  ],
  err: () => root.err(f),
  errorDocsUrl: () => root.errorDocsUrl("A.B", "https://example.test"),
  extractSnippet: () => [
    root.extractSnippet("abc\ndef", 1, 1),
    root.extractSnippet("abc\ndef", 1, 1, root.createRedactionPolicy(), 1),
  ],
  fail: () => [
    root.fail(bad),
    root.fail(bad, {}, {}),
    root.fail(
      bad,
      {
        parameters: { n: 1 },
        fields: [],
        metadata: {},
        details: {},
        cause: thrown(),
        fix: "f",
        retry: { retryable: true },
        aggregate: [e],
      },
      {
        context: {},
        groups: ["a"],
        redaction: root.createRedactionPolicy(),
        limits: {},
        diagnostics: "authored",
        normalizeCause: () => e,
        onError: () => {},
      },
    ),
    root.fail(plain, { cause: 1 }, { diagnostics: "off" }),
  ],
  fieldMessageMap: () => [
    root.fieldMessageMap(undefined),
    root.fieldMessageMap([{ path: ["a"], code: "invalid", messageId: "m" }]),
    root.fieldMessageMap([{ path: ["a"], code: "invalid", messageId: "m", message: "t" }]),
  ],
  fieldProblems: () => [root.fieldProblems(f), root.fieldProblems(e)],
  fingerprintOf: () => [root.fingerprintOf(f), root.fingerprintOf(e), root.fingerprintOf(at())],
  fromLocaleMaps: () => root.fromLocaleMaps({ en: { a: "b" } }),
  fromProblemDetails: () => [
    root.fromProblemDetails({}),
    root.fromProblemDetails({ code: "APP.BAD" }, [bad]),
    root.fromProblemDetails(
      {
        code: "APP.BAD",
        parameters: { n: 1 },
        errors: [{ path: ["a"] }],
        retryable: true,
        retryAfterSeconds: 1,
      },
      [bad],
    ),
  ],
  guard: () => [
    root.guard(boom),
    root.guard(boom, {}),
    root.guard(() => 1, {
      definition: bad,
      onError: () => {},
      context: {},
      groups: ["a"],
      limits: {},
      redaction: root.createRedactionPolicy(),
      diagnostics: "off",
    }),
    root.guard(() => Promise.reject(thrown()), {
      timeoutMs: 1000,
      signal: new AbortController().signal,
    }),
  ],
  hasCode: () => [
    root.hasCode({ code: "APP.BAD" }, bad),
    root.hasCode({}, bad),
    root.hasCode(f, bad),
  ],
  internalDefect: () => [
    root.internalDefect(),
    root.internalDefect(thrown(), {}),
    root.internalDefect(1, { onError: () => {} }),
  ],
  invalidInput: () => [
    root.invalidInput("a", "b"),
    root.invalidInput("a", "b", {}),
    root.invalidInput("a", "b", { diagnostics: "off" }),
  ],
  isAnyError: () => root.isAnyError(f, [bad, plain]),
  isBuiltError: () => [root.isBuiltError(f), root.isBuiltError({})],
  isErr: () => root.isErr(root.err(f)),
  isError: () => [root.isError(f, bad), root.isError(e, bad)],
  isErrorCode: () => root.isErrorCode("A.B", ["A.B"]),
  isErrorDefinition: () => [root.isErrorDefinition(bad), root.isErrorDefinition({})],
  isNormalizedError: () => [root.isNormalizedError(f), root.isNormalizedError({})],
  isOk: () => root.isOk(root.ok(1)),
  logLevelOf: () => root.logLevelOf(f),
  match: () => [
    root.match(root.ok(1), { ok: (v) => v, err: (x) => x }),
    root.match(root.err(f), { ok: (v) => v, err: () => 1 }),
  ],
  matchLocale: () => [
    root.matchLocale(["en"], ["en"], { defaultLocale: "en" }),
    root.matchLocale(["fr-CA"], ["fr", "en"], {
      defaultLocale: "en",
      fallbacks: { "fr-CA": ["fr"] },
    }),
  ],
  mergeCatalogs: () => [root.mergeCatalogs(), root.mergeCatalogs({ a: { en: "b" } }, {})],
  mergeReports: () => [root.mergeReports("m"), root.mergeReports("m", report, report)],
  normalizeError: () => [
    root.normalizeError(thrown()),
    root.normalizeError("x", {}),
    root.normalizeError(null, { limits: {}, diagnostics: "full" }),
    root.normalizeError(new TypeError("x"), { definitions: [bad], context: { requestId: "u" } }),
  ],
  normalizeErrorsBaseUrl: () => root.normalizeErrorsBaseUrl("https://example.test/"),
  ok: () => root.ok(1),
  parseAcceptLanguage: () => root.parseAcceptLanguage("en, fr;q=0.5"),
  parseOrigin: () => [
    root.parseOrigin("Error: x\n    at run (/app/a.ts:1:2)"),
    root.parseOrigin("", root.createRedactionPolicy()),
  ],
  planErrorReport: () => [
    root.planErrorReport({ package: "p", sources: [bad] }),
    root.planErrorReport({
      package: "p",
      version: "1",
      sources: [plain],
      baseUrl: "https://example.test",
    }),
  ],
  rebuildError: () => [
    root.rebuildError({}),
    root.rebuildError({ code: "APP.BAD" }, [bad]),
    root.rebuildError(root.serializeError(f), [bad]),
  ],
  renderErrorReportMarkdown: () => root.renderErrorReportMarkdown(report),
  renderSnippet: () => root.renderSnippet(root.extractSnippet("a\nb", 1, 1) as never),
  reportDrift: () =>
    root.reportDrift(report, root.createErrorReport({ package: "p", sources: [] })),
  resolveLimits: () => [
    root.resolveLimits(),
    root.resolveLimits({}),
    root.resolveLimits({ maxCauseDepth: 1 }),
  ],
  serializeError: () => [
    root.serializeError(f),
    root.serializeError(e, {}),
    root.serializeError(e, {
      diagnostics: true,
      limits: {},
      redaction: root.createRedactionPolicy(),
    }),
  ],
  stringifyError: () => [root.stringifyError(f), root.stringifyError(e, {})],
  toClientError: () => [
    root.toClientError(e),
    root.toClientError(f, {}),
    root.toClientError(f, { resolver }),
    root.toClientError(f, { resolver: bareResolver }),
    root.toClientError(f, {
      resolver: full,
      locales: ["fr"],
      acceptLanguage: "fr",
      values: { n: 1 },
      keepMessageId: true,
    }),
    root.toClientError({} as never),
  ],
  toLogProperties: () => [
    root.toLogProperties(e),
    root.toLogProperties(f, {}),
    root.toLogProperties({} as never, { redaction: root.createRedactionPolicy() }),
    root.toLogProperties(root.fail(bad, { aggregate: [e] })[1]),
  ],
  toOtelAttributes: () => [
    root.toOtelAttributes(e),
    root.toOtelAttributes(f, {}),
    root.toOtelAttributes(e, { exception: true }),
    root.toOtelAttributes({} as never),
  ],
  tryCatch: () => [
    root.tryCatch(boom),
    root.tryCatch(boom, {}),
    root.tryCatch(() => 1),
    root.tryCatch(boom, {
      serialize: {},
      definitions: [bad],
      timeoutMs: 1000,
      signal: new AbortController().signal,
    }),
    root.tryCatch(Promise.reject(thrown()), { serialize: { diagnostics: true } }),
  ],
  unwrapOr: () => [root.unwrapOr(root.ok(1), 2), root.unwrapOr(root.err(f), 2)],
  verifyCatalog: () => [
    root.verifyCatalog({ messages: {}, definitions: [bad], defaultLocale: "en" }),
    root.verifyCatalog({
      messages: { "app.bad": { en: "x" } },
      definitions: [bad],
      defaultLocale: "en",
      locales: ["fr"],
      requireDeveloperFix: true,
    }),
  ],
  withSnippet: () => [
    root.withSnippet(at(), "one\ntwo"),
    root.withSnippet(f, "x", root.createRedactionPolicy()),
  ],
  httpStatusFrom: () => [
    http.httpStatusFrom([bad], 500)(f),
    http.httpStatusFrom([], 500)({} as never),
  ],
  isProblemDetails: () => [
    http.isProblemDetails(http.toProblemDetails(f)),
    http.isProblemDetails({}),
  ],
  toHttpResponse: () => [
    http.toHttpResponse(e),
    http.toHttpResponse(f, {}),
    http.toHttpResponse(f, {
      status: () => 500,
      definitions: [bad],
      correlationHeader: "x-id",
      retryAfter: true,
      limits: {},
      redaction: root.createRedactionPolicy(),
      cacheControl: "no-store",
      strictTransportSecurity: "max-age=1",
    }),
  ],
  toProblemDetails: () => [
    http.toProblemDetails(f),
    http.toProblemDetails(e, {}),
    http.toProblemDetails(f, {
      resolver,
      typeBase: "https://example.test",
      titles: () => undefined,
      instance: "/a",
      definitions: [bad],
      extensions: { a: 1 },
      status: 500,
    }),
    http.toProblemDetails(f, { resolver: bareResolver }),
  ],
  toProblemResponse: () => [
    http.toProblemResponse(http.toProblemDetails(f)),
    http.toProblemResponse(http.toProblemDetails(f), {}),
    http.toProblemResponse(http.toProblemDetails(f), { locale: "en", cacheControl: "no-store" }),
  ],
  createStripeErrorParser: () => [
    through({ type: "card_error", code: "card_declined", statusCode: 402 }, [
      stripe.createStripeErrorParser(),
    ]),
    through({ type: "invalid_request_error", param: "a" }, [stripe.createStripeErrorParser({})]),
    through({ type: "api_error" }, [
      stripe.createStripeErrorParser({ id: "a.s", priority: 1, overrides: {} }),
    ]),
  ],
  createFetchErrorParser: () => [
    through(new TypeError("fetch failed"), [fetchEntry.createFetchErrorParser()]),
    through({ cause: { code: "ECONNRESET" } }, [fetchEntry.createFetchErrorParser({})]),
    through(new DOMException("x", "TimeoutError"), [
      fetchEntry.createFetchErrorParser({ id: "a.f", priority: 1 }),
    ]),
  ],
  normalizeHttpResponse: () => [
    fetchEntry.normalizeHttpResponse({} as never),
    fetchEntry.normalizeHttpResponse({ status: 500 }, {}),
    fetchEntry.normalizeHttpResponse(
      { status: 429, statusText: "x", headers: { "retry-after": "1" }, body: {} },
      { diagnostics: "full", now: () => 1, normalizer: root.createNormalizer() },
    ),
    fetchEntry.normalizeHttpResponse({ status: 500, headers }),
  ],
  createDatabaseErrorParser: () => [
    through({ code: "23505", severity: "ERROR" }, [
      database.createDatabaseErrorParser({ driver: "postgres" }),
    ]),
    through({ code: "ER_DUP_ENTRY", errno: 1 }, [
      database.createDatabaseErrorParser({ driver: "mysql", id: "a.m", priority: 1 }),
    ]),
    through({ code: "SQLITE_BUSY" }, [database.createDatabaseErrorParser({ driver: "sqlite" })]),
  ],
  redactionCases: () => [
    conformance.redactionCases({ version: 1, about: "a", mustHide: [], mustKeep: [] } as never),
    conformance.redactionCases(
      {
        version: 1,
        about: "a",
        mustHide: [{ id: "a", rule: "r", text: "x" }],
        mustKeep: [],
      } as never,
      ["r"],
    ),
  ],
  runCases: () => [
    conformance.runCases([], () => 1),
    conformance.runCases([{ id: "one", title: "t", run: () => {} }], () => 1),
    conformance.runCases(conformance.ERROR_STORE_CASES, () => root.createErrorStore()),
    conformance.runCases(conformance.MESSAGE_RESOLVER_CASES, () => resolver),
    conformance.runCases(conformance.ERROR_PARSER_CASES, () => ({
      parser: fetchEntry.createFetchErrorParser(),
      accepts: [new TypeError("fetch failed")],
    })),
    conformance.runCases(conformance.DATABASE_DRIVER_CASES, () => ({
      driver: { contract: 1 as const, name: "a", errorName: () => undefined },
      accepts: [],
    })),
  ],
  createStandardSchemaParser: () => [
    through({ issues }, [standardSchema.createStandardSchemaParser()]),
    through({ issues }, [standardSchema.createStandardSchemaParser({})]),
    through({ issues }, [
      standardSchema.createStandardSchemaParser({
        id: "a.v",
        priority: 1,
        problemCode: () => "invalid",
      }),
    ]),
  ],
  normalizeValidationIssues: () => [
    standardSchema.normalizeValidationIssues(issues),
    standardSchema.normalizeValidationIssues([], {}),
    standardSchema.normalizeValidationIssues(issues, { diagnostics: "full" }),
  ],
  createValibotParser: () => [
    through({ issues: vIssues }, [valibot.createValibotParser()]),
    through({ issues: vIssues }, [valibot.createValibotParser({})]),
    through(vIssues, [valibot.createValibotParser({ id: "a.v", priority: 1 })]),
  ],
  isMessageId: () => valibot.isMessageId("a.b"),
  normalizeValibotIssues: () => [
    valibot.normalizeValibotIssues(vIssues),
    valibot.normalizeValibotIssues([], {}),
    valibot.normalizeValibotIssues(vIssues, { diagnostics: "full" }),
  ],
  compareReportPlan: () => [
    tooling.compareReportPlan({ files: [] }, () => undefined),
    tooling.compareReportPlan(tooling.planErrorReport({ package: "p", sources: [] }), () => ""),
  ],
  parseReportArguments: () => [
    tooling.parseReportArguments([]),
    tooling.parseReportArguments(["--definitions", "a", "--out", "b", "--check"], {}),
    tooling.parseReportArguments(["--definitions", "a", "--out", "b"], { reportNeedsFlags: "x" }),
  ],
  unsafeReportPaths: () => tooling.unsafeReportPaths({ files: [{ path: "a.md", text: "" }] }),
  attachSourceSnippet: () => [
    node.attachSourceSnippet(at(), reader),
    node.attachSourceSnippet(e, { ...reader, redaction: root.createRedactionPolicy() }),
    node.attachSourceSnippet(f, {} as never),
  ],
  updateComment: () => [
    docs.updateComment("/** Text. */", [], () => undefined, false),
    docs.updateComment("/**\n * Text.\n */", ["APP.BAD"], () => bad, true),
  ],
  "conformance: parsers, redaction and large or unusual input": async () => {
    const fields = parse({
      definition: bad,
      fields: [{ path: ["a"], code: "invalid" }],
      truncations: [{ kind: "validation-issues" }],
      diagnostics: { message: "m" },
    })
    await conformance.runCases(conformance.ERROR_PARSER_CASES, () => ({
      parser: { ...fields, produces: [bad] },
      accepts: [new Error("x", { cause: new Error("y") })],
    }))
    for (const one of conformance.redactionCases({
      version: 1,
      about: "a",
      mustHide: [{ id: "a", rule: "r", text: ["x"] }],
      mustKeep: [{ id: "b", rule: "r", text: "y" }],
    } as never))
      await one.run(((text: string) => (text === "x" ? "-" : text)) as never)
    through("x", [fields])
    root.createMessageResolver({ defaultLocale: "en", messages: {}, definitions: [bad, plain] })
    const long = root.fail(bad, {
      metadata: { a: "word ".repeat(400) },
      aggregate: [f, e],
      cause: thrown(),
    })[1]
    for (const maxSerializedBytes of [200, 700, 1500, 3000])
      root.serializeError(long, { diagnostics: true, limits: { maxSerializedBytes } })
    root.normalizeError(thrown(), accessorOptions)
    root.tryCatch(
      boom,
      new Proxy(
        {},
        {
          ownKeys: () => {
            throw new Error("no keys")
          },
        },
      ),
    )
    root.toClientError(f, {
      resolver: {
        ...bareResolver,
        resolve: () => ({
          message: "m",
          messageId: "x",
          locale: "en",
          via: "exact",
          troubleshooting: { id: "t", action: "retry" },
          fields: [],
        }),
      },
    })
    root
      .createNormalizer({ definitions: [bad], diagnostics: "full" })
      .normalize({ code: "E", message: "m", errors: [thrown()], name: "N" })
  },
  // The project has no TypeScript, so the compiler never loads.
  syncDocs: () => {
    try {
      return docs.syncDocs({ project: "/nowhere/tsconfig.json", definitions: [], mode: "check" })
    } catch {
      return undefined
    }
  },
}

describe("reads of Object.prototype", () => {
  it("has a call for every export", () => {
    const missing = Object.entries(entries).flatMap(([entry, made]) =>
      Object.entries(made)
        .filter(([name, value]) => typeof value === "function" && !(name in calls))
        .map(([name]) => `${entry} ${name}`),
    )
    expect(missing).toEqual([])
  })

  it("makes none, for any name in the source", { timeout: 600_000 }, async () => {
    const names = sourceNames()
    expect(names).toContain("diagnostics")
    const { hits, failed } = await trace(names, calls)
    const found = [...hits].filter(([key]) => !ALLOWED.has(key)).map(([key, by]) => `${by}: ${key}`)
    expect(failed).toEqual([])
    expect(found).toEqual([])
  })

  it("finds a read, so an empty list means something", async () => {
    const read = (): unknown => ({}) as { inheritedName?: unknown }
    const { hits } = await trace(
      ["inheritedName"],
      { probe: () => (read() as { inheritedName?: unknown }).inheritedName },
      /prototype-read-trace/,
    )
    expect([...hits.values()]).toEqual(["probe"])
  })
})
