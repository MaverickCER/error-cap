// Exact behaviour of small branches: the own-property view, context timestamps, the definition
// factory and the other helpers.
import { describe, expect, it, vi } from "vitest"
import { defineError, fromProblemDetails } from "../src/index.js"
import { ownView } from "../src/built/index.js"
import { createDefinitionFactory } from "../src/definition-factory/index.js"
import { hasCode } from "../src/identify/index.js"
import { redactionCases, ERROR_STORE_CASES, runCases } from "../src/conformance/index.js"
import { markdownText } from "../src/report/report.js"
import { readInheritedString, Collector, newPass } from "../src/safe/index.js"
import { resolveLimits } from "../src/limits/index.js"

const bad = <T = never>(value: unknown): T => value as T

describe("the own-property view", () => {
  it("binds a class method to the object it came from", () => {
    class Counter {
      #count = 3
      read(): number {
        return this.#count
      }
    }
    expect(ownView(new Counter()).read()).toBe(3)
  })
  it("leaves an own function and a value as they are", () => {
    const own = function (this: unknown): unknown {
      return this
    }
    const view = ownView({ own, n: 1 })
    expect(view.own).toBe(own)
    expect(view.n).toBe(1)
  })
})

describe("context timestamps", () => {
  const read = async (timestamp: string): Promise<unknown> => {
    vi.resetModules()
    const { parseContext } = await import("../src/context/index.js")
    const { DEFAULT_REDACTION } = await import("../src/redaction/index.js")
    return parseContext({ timestamp }, newPass(resolveLimits(), DEFAULT_REDACTION), new Collector())
  }
  it.each([
    "2024-01-02",
    "2024-01-02T03:04Z",
    "2024-01-02T03:04:05Z",
    "2024-01-02T03:04:05.1Z",
    "2024-01-02T03:04:05.123456789Z",
    "2024-01-02T03:04:05+01:30",
    "2024-01-02T03:04:05-0130",
  ])("keeps %s", async (timestamp) => {
    expect(await read(timestamp)).toEqual({ timestamp })
  })
  it.each(["junk 2024-01-02", "2024-01-02 junk", "2024-13-45", "yesterday", "2024-01-02T03:04:05"])(
    "refuses %s",
    async (timestamp) => {
      expect(await read(timestamp)).toBeUndefined()
    },
  )
})

describe("the definition factory", () => {
  const base = {
    namespace: "FACT",
    groups: ["fact"],
    owner: "owner",
    fallbackTroubleshooting: { text: "Try again.", action: "retry" },
  } as const

  it("uses the defaults when no status, fix or level is given", () => {
    const made = createDefinitionFactory(base)("ONE", "unavailable", "Down.")
    expect(made.httpStatus).toBe(500)
    expect(made.docs?.endsWith("/FACT.ONE")).toBe(true)
    expect(made.developerFix).toBeUndefined()
    expect(made.level).toBe("warning")
  })
  it("uses the status, fix and level given for the code", () => {
    const def = createDefinitionFactory({
      ...base,
      statuses: { ONE: 404 },
      fixes: { ONE: "Fix it." },
    })
    const made = def("ONE", "unavailable", "Down.", undefined, undefined, "fatal")
    expect([made.httpStatus, made.developerFix, made.level]).toEqual([404, "Fix it.", "fatal"])
    const other = def("TWO", "unavailable", "Down.")
    expect([other.httpStatus, other.developerFix]).toEqual([500, undefined])
  })
})

describe("small guards", () => {
  const definition = defineError({
    namespace: "SMALL",
    code: "ONE",
    category: "unavailable",
    publicMessage: "Down.",
    troubleshooting: null,
  })

  it("answers false when the code cannot be read", () => {
    const hostile = {
      get code(): string {
        throw new Error("unreadable")
      },
    }
    expect(hasCode(hostile, definition)).toBe(false)
  })
  it("passes an empty list to a subject when a corpus case names no values", async () => {
    const seen: unknown[] = []
    const cases = redactionCases(
      bad({ mustHide: [{ id: "a", rule: "r", text: "t" }], mustKeep: [] }),
    )
    await runCases(cases, () => (_text: string, values: readonly string[]) => {
      seen.push(values)
      return ""
    })
    expect(seen).toEqual([[]])
  })
  it("says the error is not one entry when a store lists an empty one", async () => {
    let total = 0
    const report = await runCases(
      ERROR_STORE_CASES.filter((one) => one.id === "counts"),
      () => bad({ onNormalized: () => total++, total: () => total, entries: () => [undefined] }),
    )
    expect(report.failures.map((failure) => failure.message)).toEqual([
      "the same error is not one entry",
    ])
  })
  it("escapes line breaks and Markdown characters", () => {
    expect(markdownText("a\r\nb\nc|<d>")).toBe("a b c\\|\\<d\\>")
  })
  it("reads an own string of an object with no prototype", () => {
    const target = Object.assign(Object.create(null) as object, { name: "n" })
    expect(readInheritedString(target, "name")).toBe("n")
  })
  it("reads a listed problem's code only from a validation message id", () => {
    const user = defineError({
      namespace: "SMALL",
      code: "FORM",
      category: "validation",
      publicMessage: "Check the form.",
      troubleshooting: null,
    })
    const code = (messageId: string): unknown =>
      fromProblemDetails({ code: "SMALL.FORM", errors: [{ path: ["a"], messageId }] }, [user])
        .public.fields?.[0]?.code
    expect(code("validation.required")).toBe("required")
    expect(code("elsewhere__required")).toBe("invalid")
  })
})
