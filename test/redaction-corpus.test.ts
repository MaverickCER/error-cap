import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { redactionCases, runCases, type RedactionCorpus } from "../src/conformance/index.js"
import { containsSecret, createRedactionPolicy, normalizeError } from "../src/index.js"
import { redactString } from "../src/redaction/index.js"

interface Limit {
  readonly id: string
  readonly why: string
  readonly text: readonly string[]
  readonly shown: readonly (string | readonly string[])[]
}

const corpus = JSON.parse(
  readFileSync(new URL("../redaction-corpus.json", import.meta.url), "utf8"),
) as RedactionCorpus & { readonly limits: readonly Limit[] }

const joined = (text: string | readonly string[]): string =>
  typeof text === "string" ? text : text.join("")

const redact = (text: string, values: readonly string[] = []): string =>
  redactString(text, createRedactionPolicy({ values }), () => undefined)

describe("the redaction corpus", () => {
  it.each(redactionCases(corpus).map((one) => [one.id, one] as const))("%s", async (_id, one) => {
    await one.run(redact)
  })

  it.each(corpus.mustHide.map((one) => [one.id, one] as const))(
    "%s is found by containsSecret and left out of full diagnostics",
    (_id, one) => {
      const redaction = createRedactionPolicy({ values: one.values ?? [] })
      expect(containsSecret(joined(one.text), redaction)).toBe(true)
      const error = normalizeError(new Error(joined(one.text)), {
        diagnostics: "full",
        redaction,
      })
      for (const part of one.hidden ?? [])
        expect(error.diagnostics?.message).not.toContain(joined(part))
    },
  )

  it.each(corpus.limits.map((one) => [one.id, one] as const))(
    "%s stays outside every family",
    (_id, one) => {
      for (const part of one.shown) expect(redact(joined(one.text))).toContain(joined(part))
    },
  )

  it("has unique ids, and a runner reports a redaction that does nothing", async () => {
    const cases = redactionCases(corpus)
    expect(new Set(cases.map((one) => one.id)).size).toBe(cases.length)
    const report = await runCases(cases, () => (text: string) => text)
    expect(report.failures).toHaveLength(corpus.mustHide.length)
  })

  it("can be narrowed to some families", () => {
    const some = redactionCases(corpus, ["url"])
    expect(some.length).toBeGreaterThan(0)
    expect(some.every((one) => /url|frame|dns/.test(one.id))).toBe(true)
  })
})

describe("the policy's values", () => {
  const value = "correct-horse-battery"

  it("hides a value in structured data, as text and as a number", () => {
    const redaction = createRedactionPolicy({ values: [value, "48151623"] })
    const error = normalizeError(Object.assign(new Error("x"), { a: value, b: 48151623, c: 7 }), {
      diagnostics: "full",
      redaction,
    })
    const text = JSON.stringify(error)
    expect(text).not.toContain(value)
    expect(text).not.toContain("48151623")
  })

  it("hides occurrences that overlap, once", () => {
    expect(redact("x ababab y", ["abab"])).toBe("x [REDACTED] y")
  })

  it("takes a value with a lone surrogate, and a short one without base64 forms", () => {
    expect(redact("a \ud800zzz b", ["\ud800zzz"])).toBe("a [REDACTED] b")
    expect(redact("a xyz b eHl6", ["xyz"])).toBe("a [REDACTED] b eHl6")
  })

  it.each([5 as unknown as string, ""])("rejects %j", (bad) => {
    expect(() => createRedactionPolicy({ values: [bad] })).toThrow(
      /^values must be non-empty strings\.$/,
    )
  })

  it("does not write a value out when the policy is serialized", () => {
    expect(JSON.stringify(createRedactionPolicy({ values: [value] }))).not.toContain(value)
  })
})

describe("containsSecret", () => {
  it("answers false for ordinary text", () => {
    expect(containsSecret("the token expired")).toBe(false)
  })
  it("answers true for text too long to read whole", () => {
    expect(containsSecret("a ".repeat(33_000))).toBe(true)
  })
  it("answers true when a rule of the app throws", () => {
    const pattern = /x/g
    Object.defineProperty(pattern, Symbol.replace, {
      value: () => {
        throw new Error("no")
      },
    })
    expect(containsSecret("x", { ...createRedactionPolicy(), patterns: [pattern] })).toBe(true)
  })
})

describe("the length cap", () => {
  it("replaces text past 65,536 characters", () => {
    const out = redact(`${"a ".repeat(32_768)}the tail`)
    expect(out).toBe(`${"a ".repeat(32_768)}[REDACTED]`)
  })
})

describe("JSON that is nested too deeply to walk", () => {
  it("is replaced past the walked levels", () => {
    const deep = `${"[".repeat(40)}{"a":"deepvalue","b":[1,2]}${"]".repeat(40)}`
    const out = redact(deep)
    expect(out).not.toContain("deepvalue")
    expect(out.startsWith("[[[[")).toBe(true)
  })
})
