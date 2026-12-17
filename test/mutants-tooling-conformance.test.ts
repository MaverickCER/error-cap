import { describe, expect, it } from "vitest"
import {
  DATABASE_DRIVER_CASES,
  ERROR_PARSER_CASES,
  ERROR_STORE_CASES,
  MESSAGE_RESOLVER_CASES,
  redactionCases,
  runCases,
  SOURCE_READER_CASES,
  type ConformanceCase,
  type DatabaseDriverSubject,
  type ErrorParserSubject,
} from "../src/conformance/index.js"
import { databaseErrors } from "../src/database/index.js"
import { defineError } from "../src/definitions/index.js"
import {
  createErrorStore,
  createMessageResolver,
  type ErrorParser,
  type ErrorStore,
  type MessageResolver,
} from "../src/index.js"
import type { ParserContext } from "../src/parsers/index.js"

async function failuresOf<S>(
  cases: readonly ConformanceCase<S>[],
  id: string,
  subject: S,
): Promise<readonly string[]> {
  const found = cases.filter((c) => c.id === id)
  expect(found).toHaveLength(1)
  const report = await runCases(found, () => subject)
  expect(report.passed).toBe(report.failures.length === 0)
  return report.failures.map((f) => f.message)
}

const define = (code: string) =>
  defineError({
    namespace: "MUTC",
    code,
    category: "unknown",
    publicMessage: "Failed.",
    troubleshooting: null,
  })
const A = define("A")
const B = define("B")

const parser = (over: Partial<Record<keyof ErrorParser, unknown>> = {}): ErrorParser =>
  ({
    contract: 1,
    id: "mutc.parser",
    priority: 1,
    produces: [A, B],
    match: (value: unknown) => typeof value === "object" && value !== null && "mine" in value,
    parse: () => ({ definition: A }),
    ...over,
  }) as ErrorParser

const sample = { mine: true }
const run = (
  id: string,
  over: Partial<Record<keyof ErrorParser, unknown>> = {},
  accepts: readonly unknown[] = [sample],
) => failuresOf<ErrorParserSubject>(ERROR_PARSER_CASES, id, { parser: parser(over), accepts })

describe("runCases", () => {
  it("fails an empty list with one exact failure", async () => {
    const report = await runCases([], () => undefined)
    expect(report).toStrictEqual({
      passed: false,
      failures: [{ check: "no-cases", message: "no cases" }],
    })
  })

  it("says 'it threw' for a thrown value that is not an Error, and passes a clean run", async () => {
    const one = {
      id: "odd",
      title: "t",
      run: (): void => {
        throw "plain text"
      },
    }
    expect((await runCases([one], () => 0)).failures).toStrictEqual([
      { check: "odd", message: "it threw" },
    ])
    const fine = { id: "fine", title: "t", run: (): void => undefined }
    expect(await runCases([fine], () => 0)).toStrictEqual({ passed: true, failures: [] })
  })
})

describe("parser cases: exact messages", () => {
  it.each([
    ["contract", { contract: 2 }, "contract is not 1"],
    ["id", { id: "Bad" }, "the id is not a lower-case dotted name"],
    ["priority", { priority: Number.POSITIVE_INFINITY }, "the priority is not a finite number"],
    ["unusual-values", { match: () => 1 }, "match returned something else than a boolean"],
    ["unrelated", { match: () => true }, "it matched an unrelated value"],
  ])("%s", async (id, over, message) => {
    expect(await run(id, over)).toStrictEqual([message])
  })

  it("parses exactly the unusual values that match accepted", async () => {
    const boom = () => {
      throw new Error("parse ran")
    }
    expect(await run("unusual-values", { match: () => true, parse: boom })).toStrictEqual([
      "parse ran",
    ])
    expect(await run("unusual-values", { match: () => false, parse: boom })).toStrictEqual([])
  })

  it("needs a sample, a match, a code and a listed definition", async () => {
    expect(await run("accepts", {}, [])).toStrictEqual(["no sample was given"])
    expect(await run("accepts", {}, ["other"])).toStrictEqual(["match refused a sample"])
    for (const result of [undefined, {}, { definition: {} }, { definition: { identity: {} } }])
      expect(await run("accepts", { parse: () => result })).toStrictEqual([
        "parse gave no definition for a sample",
      ])
    expect(await run("accepts", { produces: undefined, parse: () => ({}) })).toStrictEqual([
      "parse gave no definition for a sample",
    ])
    expect(await run("accepts", { produces: [A], parse: () => ({ definition: B }) })).toStrictEqual(
      ["a returned definition is not listed in produces"],
    )
    expect(await run("accepts", { produces: undefined })).toStrictEqual([])
    expect(await run("accepts", { parse: () => ({ definition: B }) })).toStrictEqual([])
  })

  it.each(["unusual-values", "accepts", "unrelated", "public-text"])(
    "%s hands a context that finds definitions by code among produces",
    async (id) => {
      for (const produces of [[A, B], undefined]) {
        const seen: unknown[] = []
        const match = (value: unknown, context: ParserContext): boolean => {
          seen.push(context.findDefinition("MUTC.B"))
          return typeof value === "object" && value !== null && "mine" in value
        }
        expect(await run(id, { produces, match })).toStrictEqual([])
        expect(seen.length).toBeGreaterThan(0)
        for (const found of seen) expect(found).toBe(produces === undefined ? undefined : B)
      }
    },
  )

  it("tries these unrelated values", async () => {
    const seen: unknown[] = []
    await run("unrelated", {
      match: (value: unknown) => {
        seen.push(value)
        return false
      },
    })
    const others = seen.slice(-5) as Record<string, unknown>[]
    expect((others[0] as unknown as Error).message).toBe("an unrelated failure")
    expect(others.slice(1)).toStrictEqual([
      { code: "E_UNRELATED" },
      { status: 500 },
      { response: {} },
      { name: "Error" },
    ])
  })
})

const LEAK = ["a public value holds thrown text"]
const leaks = (thrown: unknown, parameters: unknown) =>
  run("public-text", { match: () => true, parse: () => ({ definition: A, parameters }) }, [thrown])
const nest = (levels: number, leaf: unknown): unknown =>
  levels === 0 ? leaf : { a: nest(levels - 1, leaf) }
const chain = (levels: number, message: string): unknown =>
  levels === 0 ? { message } : { cause: chain(levels - 1, message) }

describe("public-text", () => {
  it.each([
    ["equal short texts", "abc", "ABC", true],
    ["both empty", "", "", true],
    ["a long thrown text inside a value", "12345678", "xx12345678yy", true],
    ["a short thrown text inside a value", "1234567", "x1234567y", false],
    ["a long value inside the thrown text", "xx abcdefgh yy", "abcdefgh", true],
    ["a short value inside the thrown text", "xx abcdefg yy", "abcdefg", false],
    ["a long value not in the thrown text", "something thrown", "unrelated value", false],
    ["a long thrown text not in the value", "something thrown", "ok", false],
  ])("%s", async (_name, message, value, leaked) => {
    const empty = message === "" && value === ""
    expect(await leaks({ message }, { value })).toStrictEqual(leaked && !empty ? LEAK : [])
  })

  it("reads parameters down to six levels and no further", async () => {
    const thrown = { message: "secret text" }
    expect(await leaks(thrown, nest(6, "secret text"))).toStrictEqual(LEAK)
    expect(await leaks(thrown, nest(7, "secret text"))).toStrictEqual([])
  })

  it("reads causes down to four levels and no further", async () => {
    expect(await leaks(chain(4, "secret text"), { v: "secret text" })).toStrictEqual(LEAK)
    expect(await leaks(chain(5, "secret text"), { v: "secret text" })).toStrictEqual([])
    expect(await leaks({ message: "m", cause: null }, { v: "other" })).toStrictEqual([])
    expect(await leaks({ stack: "secret text" }, { v: "secret text" })).toStrictEqual(LEAK)
  })

  it("invents no text for values that are not strings or objects", async () => {
    expect(await leaks({ message: "Stryker was here" }, { n: 1 })).toStrictEqual([])
    expect(await leaks("not an object", { v: "Stryker was here" })).toStrictEqual([])
    expect(await leaks({ message: "m" }, null)).toStrictEqual([])
  })

  it("reads field paths, and copes with no result or an unmatched sample", async () => {
    const thrown = { message: "secret text" }
    const parse = () => ({ definition: A, fields: [{ path: "secret text" }] })
    expect(await run("public-text", { match: () => true, parse }, [thrown])).toStrictEqual(LEAK)
    expect(
      await run("public-text", { match: () => true, parse: () => undefined }, [thrown]),
    ).toStrictEqual([])
    const boom = () => {
      throw new Error("parsed an unmatched sample")
    }
    expect(await run("public-text", { match: () => false, parse: boom })).toStrictEqual([])
  })
})

const driver = (
  errorName: (code: string) => unknown,
  name = "my-db2",
  accepts: readonly Record<string, unknown>[] = [{ code: "1" }],
): DatabaseDriverSubject =>
  ({ driver: { contract: 1, name, errorName }, accepts }) as unknown as DatabaseDriverSubject
const db = (id: string, subject: DatabaseDriverSubject) =>
  failuresOf(DATABASE_DRIVER_CASES, id, subject)

describe("database driver cases", () => {
  const KNOWN = Object.keys(databaseErrors)[0] as string
  const none = () => undefined

  it("states the contract and name rules", async () => {
    const wrong = { driver: { contract: 2 }, accepts: [] } as unknown as DatabaseDriverSubject
    expect(await db("contract", wrong)).toStrictEqual(["contract is not 1"])
    expect(await db("name", driver(none))).toStrictEqual([])
    for (const name of ["1abc", "abc!", "Abc", ""])
      expect(await db("name", driver(none, name))).toStrictEqual([
        "the name is not a lower-case word",
      ])
  })

  it("asks about exactly these unknown codes", async () => {
    const seen: string[] = []
    await db(
      "unknown-codes",
      driver((code) => void seen.push(code)),
    )
    expect(seen).toStrictEqual([
      "",
      "not-a-code",
      "__proto__",
      "constructor",
      "ENOENT",
      "99999",
      "Z9999",
    ])
    expect(
      await db(
        "unknown-codes",
        driver((code) => (code === "Z9999" ? KNOWN : undefined)),
      ),
    ).toStrictEqual(['it named the code "Z9999"'])
  })

  it("needs a sample that gets the name of a database definition", async () => {
    const bad = ["a sample got no name of a database definition"]
    expect(
      await db(
        "accepts",
        driver(() => KNOWN),
      ),
    ).toStrictEqual([])
    expect(
      await db(
        "accepts",
        driver(() => KNOWN, "db", []),
      ),
    ).toStrictEqual(["no sample was given"])
    for (const name of [undefined, "nothing", [KNOWN]])
      expect(
        await db(
          "accepts",
          driver(() => name),
        ),
      ).toStrictEqual(bad)
  })
})

const base = createMessageResolver({ messages: {}, defaultLocale: "en" })
const resolver = (over: Record<string, unknown>): MessageResolver =>
  ({
    contract: 1,
    supportedLocales: ["en"],
    text: () => undefined,
    resolve: (error: Parameters<MessageResolver["resolve"]>[0]) => base.resolve(error),
    ...over,
  }) as unknown as MessageResolver
const msg = (id: string, over: Record<string, unknown>) =>
  failuresOf(MESSAGE_RESOLVER_CASES, id, resolver(over))

describe("message resolver cases", () => {
  it("states each rule exactly", async () => {
    expect(await msg("contract", { contract: 2 })).toStrictEqual(["contract is not 1"])
    expect(await msg("locales", { supportedLocales: ["en", "FR"] })).toStrictEqual([
      "a locale is not lower-case",
    ])
    expect(await msg("unknown-id", { text: () => "x" })).toStrictEqual([
      "text answered for an id nothing defines",
    ])
    expect(
      await msg("private-text", {
        resolve: (error: unknown) => ({ message: String(JSON.stringify(error)) + " CANARY" }),
      }),
    ).toStrictEqual(["diagnostic text was resolved"])
    expect(await msg("distinct", { resolve: () => ({ message: "same" }) })).toStrictEqual([
      "two different errors got the same text",
    ])
    for (const result of [undefined, {}, { message: "" }, { message: 5 }])
      expect(await msg("resolve", { resolve: () => result })).toStrictEqual([
        "resolve gave no text",
      ])
  })

  it("asks text for an unknown id with unusual locales", async () => {
    const seen: unknown[] = []
    await msg("unknown-id", { text: (...args: unknown[]) => void seen.push(args) })
    expect(seen).toStrictEqual([["no.such.message.id", { locales: ["zz", ""] }]])
  })
})

/** A real store whose members a test can replace. */
const store = (over: (real: ErrorStore) => Partial<ErrorStore>): ErrorStore => {
  const real = createErrorStore()
  return { ...real, ...over(real) }
}
const kept = (id: string, subject: ErrorStore) => failuresOf(ERROR_STORE_CASES, id, subject)
const entry = (code: string, count: number) =>
  ({ count, error: { identity: { code } } }) as unknown as ReturnType<ErrorStore["entries"]>[number]

/** A store that tells only the listeners `tells` picks, by the order they subscribed in. */
const listening = (tells: (index: number) => boolean, stopAll = false, ignoreStop = false) => {
  const listeners: ((() => void) | undefined)[] = []
  return store(() => ({
    subscribe: (listener: () => void) => {
      const at = listeners.push(listener) - 1
      return () => {
        if (ignoreStop) return
        if (stopAll) listeners.length = 0
        else listeners[at] = undefined
      }
    },
    onNormalized: () => listeners.forEach((l, i) => (tells(i) ? l?.() : undefined)),
  }))
}

describe("error store cases", () => {
  it("contract and counts", async () => {
    expect(
      await kept(
        "contract",
        store(() => ({ contract: 2 as never })),
      ),
    ).toStrictEqual(["contract is not 1"])
    expect(
      await kept(
        "counts",
        store(() => ({ total: () => 1 })),
      ),
    ).toStrictEqual(["total does not count every error"])
    for (const entries of [[], [entry("A", 1)], [entry("A", 2), entry("B", 2)]])
      expect(
        await kept(
          "counts",
          store(() => ({ total: () => 2, entries: () => entries })),
        ),
      ).toStrictEqual(["the same error is not one entry"])
  })

  it("subscribers", async () => {
    const all = () => true
    expect(await kept("subscribers", listening(all))).toStrictEqual([])
    for (const only of [0, 1])
      expect(
        await kept(
          "subscribers",
          listening((i) => i === only),
        ),
      ).toStrictEqual(["a subscriber was not told of a change"])
    expect(await kept("subscribers", listening(all, false, true))).toStrictEqual([
      "a subscriber was told after it unsubscribed",
    ])
    expect(await kept("subscribers", listening(all, true))).toStrictEqual([
      "unsubscribing one stopped another",
    ])
  })

  it("keeps two different errors apart", async () => {
    for (const entries of [
      [entry("A", 1), entry("A", 1)],
      [entry("A", 1), entry("B", 1), entry("B", 1)],
    ])
      expect(
        await kept(
          "keeps-apart",
          store(() => ({ entries: () => entries })),
        ),
      ).toStrictEqual(["different errors were merged"])
  })

  it("filters: asks for each level and clears in between", async () => {
    const calls: unknown[] = []
    const logged = store((real) => ({
      clear: () => {
        calls.push("clear")
        real.clear()
      },
      entries: (filter) => {
        calls.push(filter)
        return real.entries(filter)
      },
    }))
    expect(await kept("filters", logged)).toStrictEqual([])
    expect(calls).toStrictEqual([
      { minLevel: "error" },
      "clear",
      { minLevel: "error" },
      { minLevel: "fatal" },
    ])
    const answers = (...lengths: number[]) => {
      let at = 0
      return store(() => ({
        entries: () => Array.from({ length: lengths[at++] ?? 0 }, () => entry("A", 1)),
      }))
    }
    expect(await kept("filters", answers(1))).toStrictEqual(["a lower level passed the filter"])
    expect(await kept("filters", answers(0, 0))).toStrictEqual(["an error level was filtered out"])
    expect(await kept("filters", answers(0, 1, 1))).toStrictEqual(["the filter was ignored"])
  })

  it("broken listener and clear", async () => {
    let thrown: unknown
    const subject = store(() => ({
      subscribe: (listener: () => void) => {
        try {
          listener()
        } catch (error) {
          thrown = error
        }
        return () => undefined
      },
      total: () => 0,
    }))
    expect(await kept("broken-listener", subject)).toStrictEqual(["the error was not counted"])
    expect((thrown as Error).message).toBe("listener")
    const left = ["clear left entries"]
    expect(
      await kept(
        "clear",
        store(() => ({ total: () => 1, entries: () => [] })),
      ),
    ).toStrictEqual(left)
    expect(
      await kept(
        "clear",
        store(() => ({ total: () => 0, entries: () => [entry("A", 1)] })),
      ),
    ).toStrictEqual(left)
  })
})

describe("source reader case", () => {
  it("reads exactly the two missing files", async () => {
    const seen: string[] = []
    const read = (file: string) => {
      seen.push(file)
      return Promise.resolve(undefined)
    }
    expect(await failuresOf(SOURCE_READER_CASES, "missing-file", read)).toStrictEqual([])
    expect(seen).toStrictEqual(["no/such/file.ts", ""])
    expect(
      await failuresOf(SOURCE_READER_CASES, "missing-file", () => Promise.resolve([] as never)),
    ).toStrictEqual(["it answered for a file that does not exist"])
  })
})

describe("redaction cases", () => {
  const build = () =>
    redactionCases({
      mustHide: [
        { id: "two", rule: "r", text: "a b", hidden: ["aaa", ["bb", "b"]] },
        { id: "none", rule: "r", text: "plain" },
      ],
      mustKeep: [
        { id: "keep", rule: "r", text: ["kee", "p"], values: ["v"] },
        { id: "bare", rule: "r", text: "bare" },
      ],
    })

  it("titles each family", () => {
    expect(build().map((c) => c.title)).toStrictEqual([
      "Every listed secret is gone.",
      "Every listed secret is gone.",
      "Ordinary text is unchanged.",
      "Ordinary text is unchanged.",
    ])
  })

  it("fails when any one secret is left, and hides nothing by default", async () => {
    expect(await failuresOf(build(), "two", () => "has bbb")).toStrictEqual(["a secret is left"])
    expect(await failuresOf(build(), "none", () => "Stryker was here")).toStrictEqual([])
  })

  it("passes the values through and fails changed text", async () => {
    const seen: unknown[] = []
    const same = (text: string, values: readonly string[]) => {
      seen.push(values)
      return text
    }
    expect(await failuresOf(build(), "keep", same)).toStrictEqual([])
    expect(await failuresOf(build(), "bare", same)).toStrictEqual([])
    expect(seen).toStrictEqual([["v"], []])
    expect(await failuresOf(build(), "bare", () => "changed")).toStrictEqual([
      "ordinary text was changed",
    ])
  })
})
