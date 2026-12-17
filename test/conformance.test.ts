import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  DATABASE_DRIVER_CASES,
  ERROR_PARSER_CASES,
  ERROR_STORE_CASES,
  MESSAGE_RESOLVER_CASES,
  runCases,
  SOURCE_READER_CASES,
  type ConformanceReport,
} from "../src/conformance/index.js"
import {
  createErrorStore,
  createMessageResolver,
  createNormalizer,
  type NormalizedError,
} from "../src/index.js"
import { createDatabaseErrorParser, type DatabaseErrorDriver } from "../src/database/index.js"
import { createFetchErrorParser } from "../src/fetch/index.js"
import {
  defineError,
  type ErrorParser,
  type ErrorStore,
  type MessageResolver,
} from "../src/index.js"
import { readSource } from "./repo-source.js"

const DEFINITION = defineError({
  namespace: "APP",
  code: "THING_FAILED",
  category: "unknown",
  publicMessage: "The thing failed.",
  troubleshooting: null,
})
const good: ErrorParser = {
  contract: 1,
  id: "app.thing",
  priority: 10,
  produces: [DEFINITION],
  match: (input) => input === "thing",
  parse: () => ({ definition: DEFINITION }),
}
const names = (report: ConformanceReport) => report.failures.map((f) => f.check)
const parserRun = (parser: ErrorParser, accepts: readonly unknown[]) =>
  runCases(ERROR_PARSER_CASES, () => ({ parser, accepts }))

describe("parser contract", () => {
  it.each([
    ["a correct parser", good, "thing"],
    [
      "the database parser",
      createDatabaseErrorParser({ driver: "postgres" }),
      { code: "23505", severity: "ERROR" },
    ],
    ["the fetch parser", createFetchErrorParser(), new TypeError("Failed to fetch")],
  ])("passes %s", async (_name, parser, sample) => {
    expect((await parserRun(parser, [sample])).failures).toEqual([])
  })
  it.each([
    ["contract", { ...good, contract: 2 as never }],
    ["id", { ...good, id: "Not An Id" }],
    ["priority", { ...good, priority: Number.NaN }],
    ["unusual-values", { ...good, match: (input: unknown) => (input as { a: unknown }).a === 1 }],
    ["unusual-values", { ...good, match: () => "yes" as never }],
    ["accepts", { ...good, parse: () => ({}) as never }],
    ["accepts", { ...good, produces: [] }],
    ["registers", { ...good, contract: undefined as never }],
  ])("reports a broken %s", async (check, parser) => {
    expect(names(await parserRun(parser as ErrorParser, ["thing"]))).toContain(check)
  })
  it("needs a sample the parser accepts", async () => {
    expect(names(await parserRun(good, ["other"]))).toContain("accepts")
    expect(names(await parserRun(good, []))).toContain("accepts")
  })
  it("a normalizer refuses a parser that lacks a member, naming it", () => {
    expect(() =>
      createNormalizer({ parsers: [{ ...good, contract: undefined as never }] }),
    ).toThrow(/^CORE\.INVALID_INPUT: parser "app\.thing" is missing contract: 1\.$/)
  })
})

const duckdb: DatabaseErrorDriver = {
  contract: 1,
  name: "duckdb",
  errorName: (code) => (code === "DUCK_DUPLICATE" ? "UNIQUE_VIOLATION" : undefined),
}

describe("database driver contract", () => {
  const run = (driver: DatabaseErrorDriver) =>
    runCases(DATABASE_DRIVER_CASES, () => ({ driver, accepts: [{ code: "DUCK_DUPLICATE" }] }))
  it("passes a driver for another database, which the parser then uses", async () => {
    expect((await run(duckdb)).failures).toEqual([])
    const normalizer = createNormalizer({
      parsers: [createDatabaseErrorParser({ driver: duckdb })],
    })
    const error = normalizer.normalize(Object.assign(new Error("x"), { code: "DUCK_DUPLICATE" }))
    expect(error.identity.code).toBe("DATABASE.UNIQUE_VIOLATION")
  })
  it.each([
    ["contract", { ...duckdb, contract: 0 as never }],
    ["name", { ...duckdb, name: "Duck DB" }],
    ["unknown-codes", { ...duckdb, errorName: () => "UNIQUE_VIOLATION" as const }],
    ["accepts", { ...duckdb, errorName: () => undefined }],
  ])("reports a broken %s", async (check, driver) => {
    expect(names(await run(driver))).toContain(check)
  })
  it("the parser refuses a driver that lacks a member, naming it", () => {
    expect(() => createDatabaseErrorParser({ driver: { name: "x" } as never })).toThrow(
      "CORE.INVALID_INPUT: the database driver is missing contract: 1, errorName.",
    )
  })
})

describe("message resolver contract", () => {
  const made = createMessageResolver({ defaultLocale: "en", messages: { a: { en: "A" } } })
  it("passes the built-in resolver", async () => {
    expect((await runCases(MESSAGE_RESOLVER_CASES, () => made)).failures).toEqual([])
  })
  it.each([
    ["contract", { ...made, contract: 2 }],
    ["locales", { ...made, supportedLocales: ["EN"] }],
    ["unknown-id", { ...made, text: () => ({ text: "x", locale: "en", via: "default" }) }],
    ["resolve", { ...made, resolve: () => ({ message: "" }) }],
  ])("reports a broken %s", async (check, resolver) => {
    const report = await runCases(
      MESSAGE_RESOLVER_CASES,
      () => resolver as unknown as MessageResolver,
    )
    expect(names(report)).toContain(check)
  })
})

describe("error store contract", () => {
  it("passes the built-in store", async () => {
    expect((await runCases(ERROR_STORE_CASES, () => createErrorStore())).failures).toEqual([])
  })
  it.each([
    ["contract", (s: ErrorStore) => ({ ...s, contract: 2 as never })],
    ["counts", (s: ErrorStore) => ({ ...s, total: () => 0 })],
    [
      "subscribers",
      (s: ErrorStore) => ({
        ...s,
        subscribe: (l: () => void) => (s.subscribe(l), () => undefined),
      }),
    ],
    [
      "broken-listener",
      (s: ErrorStore) => ({ ...s, subscribe: (l: () => void) => (l(), () => undefined) }),
    ],
    ["clear", (s: ErrorStore) => ({ ...s, clear: () => undefined })],
  ])("reports a broken %s", async (check, breakIt) => {
    const report = await runCases(ERROR_STORE_CASES, () => breakIt(createErrorStore()))
    expect(names(report)).toContain(check)
  })
})

describe("source reader contract", () => {
  it("passes a reader that answers with text or nothing", async () => {
    const report = await runCases(
      SOURCE_READER_CASES,
      () => async (file: string) => (file === "a.ts" ? "x" : undefined),
    )
    expect(report.failures).toEqual([])
  })
  it.each([
    ["rejects", async () => Promise.reject(new Error("x"))],
    ["answers a number", async () => 4 as never],
  ])("reports a reader that %s", async (_name, read) => {
    expect(names(await runCases(SOURCE_READER_CASES, () => read))).toContain("missing-file")
  })
})

describe("implementations that keep the shape and break the guarantee", () => {
  const PUBLISHES = defineError({
    namespace: "APP",
    code: "LEAKY",
    category: "unknown",
    publicMessage: "m {v}",
    parameters: { v: { type: "text", reason: "test" } },
    troubleshooting: null,
  })
  it("a parser that publishes the thrown message", async () => {
    const leaky: ErrorParser = {
      ...good,
      produces: [PUBLISHES],
      match: (input) => input instanceof Error,
      parse: (input) => ({
        definition: PUBLISHES,
        parameters: { v: (input as Error).message },
      }),
    }
    const report = await parserRun(leaky, [new Error("thrown words here")])
    expect(names(report)).toContain("public-text")
  })
  it("a parser that matches every error", async () => {
    const greedy: ErrorParser = { ...good, match: (input) => input instanceof Error }
    expect(names(await parserRun(greedy, [new Error("x")]))).toContain("unrelated")
  })
  it("a driver that answers a name no definition has", async () => {
    const report = await runCases(DATABASE_DRIVER_CASES, () => ({
      driver: {
        ...duckdb,
        errorName: (c: string) => (c === "D" ? ("BANANA" as never) : undefined),
      },
      accepts: [{ code: "D" }],
    }))
    expect(names(report)).toContain("accepts")
  })
  it("a store that keeps one bucket for everything", async () => {
    const report = await runCases(ERROR_STORE_CASES, (): ErrorStore => {
      const made = createErrorStore()
      let last: Parameters<ErrorStore["onNormalized"]>[0] | undefined
      return {
        ...made,
        onNormalized: (error) => {
          last = error
          made.onNormalized(error)
        },
        entries: () => (last ? [{ fingerprint: "a", error: last, count: made.total() }] : []),
      }
    })
    expect(names(report)).toEqual(expect.arrayContaining(["keeps-apart", "filters"]))
  })
  it("a resolver that shows the diagnostic message", async () => {
    const made = createMessageResolver({ defaultLocale: "en", messages: {} })
    const report = await runCases(MESSAGE_RESOLVER_CASES, (): MessageResolver => ({
      ...made,
      resolve: (error) => ({
        ...made.resolve(error),
        message: error.diagnostics?.message ?? error.public.message,
      }),
    }))
    expect(names(report)).toContain("private-text")
  })
})

describe("public signatures name no third-party type", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
    )
  it("every emitted declaration imports only from this package", () => {
    const foreign: string[] = []
    const declarations = files("dist/.dts").filter((f) => f.endsWith(".d.ts"))
    expect(declarations.length).toBeGreaterThan(10)
    for (const file of declarations) {
      const source = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
      for (const [, from = ""] of source.matchAll(/(?:\bfrom\s+|\bimport\()["']([^"']+)["']/g))
        if (!from.startsWith(".") && !from.startsWith("node:")) foreign.push(`${file}: ${from}`)
    }
    expect(foreign).toEqual([])
  })
})

describe("every replaceable object declares a number and has cases", () => {
  const source = (file: string): string => readSource(join("src", file))
  it.each([
    ["parsers/parsers.ts", "ErrorParser", "ERROR_PARSER_CASES"],
    ["messages/messages.ts", "MessageResolver", "MESSAGE_RESOLVER_CASES"],
    ["store/store.ts", "ErrorStore", "ERROR_STORE_CASES"],
    ["database/index.ts", "DatabaseErrorDriver", "DATABASE_DRIVER_CASES"],
  ])("%s: %s", (file, name, cases) => {
    const declared = source(file)
    const at = declared.search(new RegExp(`export interface ${name}\\b`))
    expect(at).toBeGreaterThan(-1)
    expect(declared.slice(at, declared.indexOf("\n}", at))).toContain("readonly contract: 1\n")
    expect(source("conformance/index.ts")).toContain(`export const ${cases}:`)
  })
  it("the root entry pulls in no conformance code", () => {
    const seen = new Set<string>()
    const walk = (file: string): void => {
      if (seen.has(file)) return
      seen.add(file)
      const text = readFileSync(join("dist", file), "utf8")
      expect(text, file).not.toContain("ERROR_STORE_CASES")
      for (const [, next = ""] of text.matchAll(/from "\.\/([^"]+\.js)"/g)) walk(next)
    }
    walk("index.js")
  })
})

describe("broken variants a case list must not accept", () => {
  const driver = (errorName: DatabaseErrorDriver["errorName"]) =>
    runCases(DATABASE_DRIVER_CASES, () => ({
      driver: { contract: 1 as const, name: "x", errorName },
      accepts: [{ code: "23505" }],
    }))
  it("a driver that names every five digit code", async () => {
    const report = await driver((code) => (/^\d{5}$/.test(code) ? "UNIQUE_VIOLATION" : undefined))
    expect(names(report)).toContain("unknown-codes")
  })
  const wrapped = (over: (store: ErrorStore) => Partial<ErrorStore>) =>
    runCases(ERROR_STORE_CASES, () => {
      const made = createErrorStore()
      return { ...made, ...over(made) }
    })
  it("a store whose unsubscribe drops every listener", async () => {
    const report = await wrapped((made) => {
      const all = new Set<() => void>()
      made.subscribe(() => all.forEach((listener) => listener()))
      return { subscribe: (l) => (all.add(l), () => all.clear()) }
    })
    expect(names(report)).toContain("subscribers")
  })
  it("a store that filters only the fatal level", async () => {
    const report = await wrapped((made) => ({
      entries: (filter) => (filter?.minLevel === "fatal" ? [] : made.entries()),
    }))
    expect(names(report)).toContain("filters")
  })
  const base = createMessageResolver({ defaultLocale: "en", messages: {} })
  it.each([
    ["the stack", "private-text", (e: NormalizedError) => e.diagnostics?.stack ?? ""],
    [
      "the message upper-cased",
      "private-text",
      (e: NormalizedError) => String(e.diagnostics?.message).toUpperCase(),
    ],
    ["the cause", "private-text", (e: NormalizedError) => e.causes[0]?.diagnostics?.message ?? ""],
  ])("a resolver that shows %s", async (_what, check, extra) => {
    const report = await runCases(MESSAGE_RESOLVER_CASES, (): MessageResolver => ({
      ...base,
      resolve: (e) => ({ ...base.resolve(e), message: e.public.message + extra(e) }),
    }))
    expect(names(report)).toContain(check)
  })
  it("a resolver that answers the same text for everything", async () => {
    const report = await runCases(MESSAGE_RESOLVER_CASES, (): MessageResolver => ({
      ...base,
      resolve: (e) => ({ ...base.resolve(e), message: "x" }),
    }))
    expect(names(report)).toContain("distinct")
  })
  const DEFINITION_V = defineError({
    namespace: "APP",
    code: "VALUE",
    category: "unknown",
    publicMessage: "m {v}",
    parameters: { v: { type: "text", reason: "test" } },
    troubleshooting: null,
  })
  const thrown = () =>
    new Error('DB: user "bob" secret hunter2zz', { cause: new Error("inner words of the cause") })
  const publishing = (value: (e: Error) => unknown): ErrorParser => ({
    ...good,
    produces: [DEFINITION_V],
    match: (input) => input instanceof Error && input.message.startsWith("DB:"),
    parse: (input) => ({ definition: DEFINITION_V, parameters: { v: value(input as Error) } }),
  })
  it.each([
    ["part of the message", (e: Error) => e.message.slice(4)],
    ["the message upper-cased", (e: Error) => e.message.toUpperCase()],
    ["the message nested with quotes", (e: Error) => ({ list: [e.message] })],
    ["the stack", (e: Error) => e.stack],
    ["the cause message", (e: Error) => (e.cause as Error).message],
  ])("a parser that publishes %s", async (_what, value) => {
    expect(names(await parserRun(publishing(value), [thrown()]))).toContain("public-text")
  })
  it("a parser whose match answers a promise", async () => {
    const report = await parserRun({ ...good, match: (async () => false) as never }, ["thing"])
    expect(names(report)).toContain("accepts")
  })
  it("a parser that throws on another kind of object", async () => {
    const report = await parserRun(
      {
        ...good,
        match: (input) => {
          if (typeof input === "object" && input !== null && "status" in input) throw new Error("x")
          return input === "thing"
        },
      },
      ["thing"],
    )
    expect(names(report)).toContain("unrelated")
  })
  it("a reader that answers text for a file that does not exist", async () => {
    const report = await runCases(SOURCE_READER_CASES, () => async () => "root:x:0:0")
    expect(names(report)).toContain("missing-file")
  })
  it("an empty case list proves nothing", async () => {
    expect((await runCases([], () => ({}))).passed).toBe(false)
  })
})
