import { ownView } from "../built/index.js"
import { databaseErrors, type DatabaseErrorDriver } from "../database/index.js"
import type { ErrorDefinition } from "../definitions/index.js"
import { DEFAULT_LIMITS } from "../limits/index.js"
import type { MessageResolver } from "../messages/index.js"
import { createNormalizer } from "../normalize/index.js"
import type { SourceSnippetOptions } from "../node/index.js"
import type { ErrorParser, ParserContext } from "../parsers/index.js"
import { DEFAULT_REDACTION } from "../redaction/index.js"
import {
  Collector,
  isObjectLike,
  newPass,
  readArray,
  readLength,
  readOwnData,
} from "../safe/index.js"
import type { ErrorStore } from "../store/index.js"

/**
 * One check of one contract rule. `run` throws when the rule is broken and returns nothing when it holds, so a case
 * runs under any test framework, or through `runCases`.
 */
export interface ConformanceCase<S> {
  /** Stable across releases and unique in its list. */
  readonly id: string
  /** The guarantee, as one sentence. */
  readonly title: string
  /** Runs the check on a subject. Throws, or rejects, when the guarantee does not hold. */
  run(subject: S): void | Promise<void>
}

/** A case that failed. */
export interface ConformanceFailure {
  /** The case id. */
  readonly check: string
  /** What the implementation did. */
  readonly message: string
}

/** The result of running a list of cases. Assert that `failures` is empty. */
export interface ConformanceReport {
  /** True when every case passed. */
  readonly passed: boolean
  /** Every failed case. */
  readonly failures: readonly ConformanceFailure[]
}

/** A parser and at least one thrown value it is meant to recognize. */
export interface ErrorParserSubject {
  /** The parser to check. */
  readonly parser: ErrorParser
  /** Thrown values the parser accepts. */
  readonly accepts: readonly unknown[]
}

/** A database driver and errors it is meant to classify. */
export interface DatabaseDriverSubject {
  /** The driver to check. */
  readonly driver: DatabaseErrorDriver
  /** Errors the driver accepts, each with its own `code` string. */
  readonly accepts: readonly Readonly<Record<string, unknown>>[]
}

/**
 * Runs each case on a fresh subject.
 *
 * @param cases - A case list from this entry.
 * @param create - Makes the subject for one case.
 * @returns The failed cases.
 * @remarks Runtimes: any runtime with ES2022, no Node or DOM APIs. Never throws for a broken subject.
 * @example
 * ```ts
 * import { ERROR_STORE_CASES, runCases } from "@maverickcer/error-cap/conformance"
 * import { createErrorStore } from "@maverickcer/error-cap"
 *
 * const report = await runCases(ERROR_STORE_CASES, () => createErrorStore())
 * console.log(report.passed)
 * ```
 */
export async function runCases<S>(
  cases: readonly ConformanceCase<S>[],
  create: () => S,
): Promise<ConformanceReport> {
  const failures: ConformanceFailure[] = []
  // A run of nothing proves nothing.
  if (cases.length === 0) failures.push(Object.freeze({ check: "no-cases", message: "no cases" }))
  for (const one of cases)
    try {
      await one.run(create())
    } catch (error) {
      const message = error instanceof Error ? error.message : "it threw"
      failures.push(Object.freeze({ check: one.id, message }))
    }
  return Object.freeze({ passed: failures.length === 0, failures: Object.freeze(failures) })
}

function must(holds: boolean, message: string): void {
  if (!holds) throw new Error(message)
}

const kase = <S>(
  id: string,
  title: string,
  run: (subject: S) => void | Promise<void>,
): ConformanceCase<S> => Object.freeze({ id, title, run })

/** Values any parser or driver must look at without throwing. */
const UNUSUAL: readonly unknown[] = [undefined, null, 0, "", "text", true, {}, [], Symbol("s"), 1n]

/** A context like the normalizer's, with the same bounded readers that run no getter. */
function testContext(definitions: readonly ErrorDefinition[]): ParserContext {
  const pass = newPass(DEFAULT_LIMITS, DEFAULT_REDACTION)
  const c = new Collector()
  return Object.freeze({
    limits: pass.limits,
    inspect: (value: unknown) =>
      isObjectLike(value) ? readOwnData(value, pass, c) : new Map<string, unknown>(),
    readArray: (value: unknown, max?: number) =>
      readArray(value, max ?? pass.limits.maxAggregateErrors, pass, c),
    arrayLength: (value: unknown) => readLength(value),
    findDefinition: (code: string) => definitions.find((d) => d.identity.code === code),
  })
}

/** Every string inside a value. */
function strings(value: unknown, depth = 0): string[] {
  if (typeof value === "string") return [value]
  if (typeof value !== "object" || value === null || depth > 6) return []
  return Object.values(value).flatMap((part) => strings(part, depth + 1))
}

/** The message and stack of a thrown value and of its causes. */
function thrownTexts(value: unknown, depth = 0): string[] {
  const thrown = value as { message?: unknown; stack?: unknown; cause?: unknown } | null | undefined
  if (typeof thrown !== "object" || thrown === null || depth > 4) return []
  const seen = ownView(thrown)
  const own = [seen.message, seen.stack].filter((t): t is string => typeof t === "string")
  return [...own, ...thrownTexts(seen.cause, depth + 1)]
}

/** True when a public string is the thrown text, or a long enough part of either holds the other. */
function shares(leaf: string, thrown: string): boolean {
  const a = leaf.toLowerCase()
  const b = thrown.toLowerCase()
  // Two empty texts are equal and share nothing.
  if (a === b) return a.length > 0
  return (b.length >= 8 && a.includes(b)) || (a.length >= 8 && b.includes(a))
}

const PARSER_ID = /^[a-z][a-z0-9._:-]{0,63}$/

/** The rules of the {@link ErrorParser} contract. */
export const ERROR_PARSER_CASES: readonly ConformanceCase<ErrorParserSubject>[] = Object.freeze([
  kase<ErrorParserSubject>("contract", "It declares contract 1.", ({ parser }) =>
    must(parser.contract === 1, "contract is not 1"),
  ),
  kase<ErrorParserSubject>("id", "Its id is a lower-case dotted name.", ({ parser }) =>
    must(PARSER_ID.test(String(parser.id)), "the id is not a lower-case dotted name"),
  ),
  kase<ErrorParserSubject>("priority", "Its priority is a finite number.", ({ parser }) =>
    must(Number.isFinite(parser.priority), "the priority is not a finite number"),
  ),
  kase<ErrorParserSubject>(
    "unusual-values",
    "match and parse never throw on unusual values, and match answers a boolean.",
    ({ parser }) => {
      const context = testContext(parser.produces ?? [])
      for (const value of UNUSUAL) {
        const answer: unknown = parser.match(value, context)
        must(typeof answer === "boolean", "match returned something else than a boolean")
        if (answer === true) parser.parse(value, context)
      }
    },
  ),
  kase<ErrorParserSubject>(
    "accepts",
    "Each sample is matched and parsed into a definition listed in produces.",
    ({ parser, accepts }) => {
      must(accepts.length > 0, "no sample was given")
      const context = testContext(parser.produces ?? [])
      for (const value of accepts) {
        must(parser.match(value, context) === true, "match refused a sample")
        const code = ownView(parser.parse(value, context))?.definition?.identity?.code
        must(typeof code === "string", "parse gave no definition for a sample")
        must(
          parser.produces === undefined || parser.produces.some((d) => d.identity.code === code),
          "a returned definition is not listed in produces",
        )
      }
    },
  ),
  kase<ErrorParserSubject>(
    "unrelated",
    "It does not match a value of another kind.",
    ({ parser }) => {
      const context = testContext(parser.produces ?? [])
      const others = [
        ...UNUSUAL,
        new Error("an unrelated failure"),
        { code: "E_UNRELATED" },
        { status: 500 },
        { response: {} },
        { name: "Error" },
      ]
      for (const value of others)
        must(parser.match(value, context) === false, "it matched an unrelated value")
    },
  ),
  kase<ErrorParserSubject>(
    "public-text",
    "No public value it returns comes from the thrown message, stack or cause.",
    ({ parser, accepts }) => {
      const context = testContext(parser.produces ?? [])
      for (const value of accepts) {
        if (parser.match(value, context) !== true) continue
        const result = ownView(parser.parse(value, context))
        const thrown = thrownTexts(value)
        const paths = result?.fields?.map((field) => ownView(field).path)
        for (const leaf of strings([result?.parameters, paths]))
          must(!thrown.some((text) => shares(leaf, text)), "a public value holds thrown text")
      }
    },
  ),
  kase<ErrorParserSubject>("registers", "A normalizer accepts it.", ({ parser }) => {
    createNormalizer({ parsers: [parser] })
  }),
])

/** The rules of the {@link DatabaseErrorDriver} contract. */
export const DATABASE_DRIVER_CASES: readonly ConformanceCase<DatabaseDriverSubject>[] =
  Object.freeze([
    kase<DatabaseDriverSubject>("contract", "It declares contract 1.", ({ driver }) =>
      must(driver.contract === 1, "contract is not 1"),
    ),
    kase<DatabaseDriverSubject>("name", "Its name is a lower-case word.", ({ driver }) =>
      must(/^[a-z][a-z0-9-]*$/.test(String(driver.name)), "the name is not a lower-case word"),
    ),
    kase<DatabaseDriverSubject>(
      "unknown-codes",
      "A code it does not know gets no name, also with no other fields.",
      ({ driver }) => {
        for (const code of [
          "",
          "not-a-code",
          "__proto__",
          "constructor",
          "ENOENT",
          "99999",
          "Z9999",
        ])
          must(driver.errorName(code, new Map()) === undefined, `it named the code "${code}"`)
      },
    ),
    kase<DatabaseDriverSubject>(
      "accepts",
      "Each sample gets the name of a database definition.",
      ({ driver, accepts }) => {
        must(accepts.length > 0, "no sample was given")
        for (const sample of accepts) {
          const name = driver.errorName(String(sample["code"]), new Map(Object.entries(sample)))
          must(
            typeof name === "string" && Object.hasOwn(databaseErrors, name),
            "a sample got no name of a database definition",
          )
        }
      },
    ),
  ])

/** The rules of the {@link MessageResolver} contract. */
export const MESSAGE_RESOLVER_CASES: readonly ConformanceCase<MessageResolver>[] = Object.freeze([
  kase<MessageResolver>("contract", "It declares contract 1.", (resolver) =>
    must(resolver.contract === 1, "contract is not 1"),
  ),
  kase<MessageResolver>("locales", "Its supported locales are lower-case.", (resolver) =>
    must(
      resolver.supportedLocales.every((l) => l === l.toLowerCase()),
      "a locale is not lower-case",
    ),
  ),
  kase<MessageResolver>("unknown-id", "text answers nothing for an unknown id.", (resolver) =>
    must(
      resolver.text("no.such.message.id", { locales: ["zz", ""] }) === undefined,
      "text answered for an id nothing defines",
    ),
  ),
  kase<MessageResolver>(
    "private-text",
    "What it resolves holds nothing from diagnostics or causes.",
    (resolver) => {
      const error = createNormalizer({ diagnostics: "full" }).normalize(
        new Error("internal canary 7f3a", { cause: new Error("inner canary 9b1c") }),
      )
      const resolved = JSON.stringify(resolver.resolve(error)).toLowerCase()
      must(!resolved.includes("canary"), "diagnostic text was resolved")
    },
  ),
  kase<MessageResolver>("distinct", "Different errors get their own text.", (resolver) => {
    const normalizer = createNormalizer()
    const first = resolver.resolve(normalizer.normalize(0)).message
    const second = resolver.resolve(
      normalizer.normalize(new DOMException(undefined, "AbortError")),
    ).message
    must(first !== second, "two different errors got the same text")
  }),
  kase<MessageResolver>("resolve", "resolve always gives a message for an error.", (resolver) => {
    const resolved = resolver.resolve(createNormalizer().normalize(0))
    must(typeof resolved?.message === "string" && resolved.message !== "", "resolve gave no text")
  }),
])

/** The rules of the {@link ErrorStore} contract. Each case needs a new, empty store. */
export const ERROR_STORE_CASES: readonly ConformanceCase<ErrorStore>[] = Object.freeze([
  kase<ErrorStore>("contract", "It declares contract 1.", (store) =>
    must(store.contract === 1, "contract is not 1"),
  ),
  kase<ErrorStore>("counts", "It counts every error and groups the same error once.", (store) => {
    const error = createNormalizer().normalize(new Error())
    store.onNormalized(error)
    store.onNormalized(error)
    must(store.total() === 2, "total does not count every error")
    const entries = store.entries()
    must(entries.length === 1 && entries[0]?.count === 2, "the same error is not one entry")
  }),
  kase<ErrorStore>(
    "subscribers",
    "It tells subscribers of a change and stops telling only the one that unsubscribed.",
    (store) => {
      const error = createNormalizer().normalize(new Error())
      let first = 0
      let second = 0
      const stop = store.subscribe(() => {
        first += 1
      })
      store.subscribe(() => {
        second += 1
      })
      store.onNormalized(error)
      must(first > 0 && second > 0, "a subscriber was not told of a change")
      stop()
      const [before, other] = [first, second]
      store.onNormalized(error)
      must(first === before, "a subscriber was told after it unsubscribed")
      must(second > other, "unsubscribing one stopped another")
    },
  ),
  kase<ErrorStore>("keeps-apart", "Two different errors are two entries.", (store) => {
    const normalizer = createNormalizer()
    store.onNormalized(normalizer.normalize(new Error()))
    store.onNormalized(normalizer.normalize(new DOMException(undefined, "AbortError")))
    const codes = store.entries().map((entry) => entry.error.identity.code)
    must(new Set(codes).size === 2 && codes.length === 2, "different errors were merged")
  }),
  kase<ErrorStore>("filters", "A level filter leaves out lower levels.", (store) => {
    store.onNormalized(createNormalizer().normalize(new DOMException(undefined, "AbortError")))
    must(store.entries({ minLevel: "error" }).length === 0, "a lower level passed the filter")
    store.clear()
    store.onNormalized(createNormalizer().normalize(new Error()))
    must(store.entries({ minLevel: "error" }).length === 1, "an error level was filtered out")
    must(store.entries({ minLevel: "fatal" }).length === 0, "the filter was ignored")
  }),
  kase<ErrorStore>("broken-listener", "A listener that throws breaks nothing.", (store) => {
    store.subscribe(() => {
      throw new Error("listener")
    })
    store.onNormalized(createNormalizer().normalize(new Error()))
    must(store.total() === 1, "the error was not counted")
  }),
  kase<ErrorStore>("clear", "clear drops every entry and resets the total.", (store) => {
    store.onNormalized(createNormalizer().normalize(new Error()))
    store.clear()
    must(store.total() === 0 && store.entries().length === 0, "clear left entries")
  }),
])

/** The rules of the `read` function given to `attachSourceSnippet`. */
export const SOURCE_READER_CASES: readonly ConformanceCase<SourceSnippetOptions["read"]>[] =
  Object.freeze([
    kase<SourceSnippetOptions["read"]>(
      "missing-file",
      "It resolves to undefined, and never rejects, for a file that does not exist.",
      async (read) => {
        for (const file of ["no/such/file.ts", ""])
          must((await read(file)) === undefined, "it answered for a file that does not exist")
      },
    ),
  ])

export { redactionCases } from "./redaction.js"
export type {
  CorpusText,
  RedactionCorpus,
  RedactionCorpusCase,
  RedactionSubject,
} from "./redaction.js"
