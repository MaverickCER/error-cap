// What each converted gitleaks rule hides and what it leaves alone, read by the engine with that rule alone.
//
// The samples in fixtures/mutants-gitleaks/cases.json are recipes, so that no secret scanner reads a fake
// secret in the file: a part is either a few literal characters, or [alphabet, count], a run that is built
// here. `secrets` are the stretches of the built text that the rule has to hide, and `ignore` holds near
// misses: a value cut short, a value under another name, a text without the rule's keyword.
import { afterEach, describe, expect, it, vi } from "vitest"
import type { GitleaksRule } from "../src/gitleaks-rules/index.js"
import cases from "./fixtures/mutants-gitleaks/cases.json" with { type: "json" }
import { readSource } from "./repo-source.js"

type Part = string | (string | number)[]
interface Case {
  readonly id: string
  readonly detect: readonly { readonly parts: Part[]; readonly secrets: number[][] }[]
  readonly ignore: readonly Part[][]
}
const CASES = cases as unknown as readonly Case[]

/** The text of a recipe. A step of 7 walks an alphabet without repeating it early, which keeps entropy up. */
function build(parts: readonly Part[]): string {
  let out = ""
  let at = 0
  for (const part of parts) {
    if (typeof part === "string") {
      out += part
      continue
    }
    const [alphabet, count] = part as [string, number]
    for (let k = 0; k < count; k++) out += alphabet[(at + k * 7) % alphabet.length]
    at += count + 3
  }
  return out
}

/**
 * Evaluated again inside the running test, so that a change to the generated table is seen by the test that
 * runs it.
 */
async function load() {
  vi.resetModules()
  const table = await import("../src/gitleaks-rules/index.js")
  const redaction = await import("../src/redaction/index.js")
  return { table, redaction }
}

const ignoreFailure = (): void => undefined

/**
 * The engine with the rule `id` as its only converted rule, and with the built-in shapes silenced: the
 * converted rules are the only patterns that ask for match indices.
 */
async function only(id: string, ran: RegExp[] = []) {
  const { table, redaction } = await load()
  const rules = table.GITLEAKS_RULES as GitleaksRule[]
  const rule = rules.find((candidate) => candidate.id === id)
  expect(rule, id).toBeDefined()
  rules.splice(0, rules.length, rule as GitleaksRule)
  const matchAll = String.prototype.matchAll
  vi.spyOn(String.prototype, "matchAll").mockImplementation(function (this: string, pattern) {
    if (pattern.hasIndices) ran.push(pattern)
    return matchAll.call(this, pattern.hasIndices ? pattern : /(?!)/g)
  })
  // A whole-pattern rule also runs on text the application wrote, where the URL rule does not scan by
  // itself. A keyword rule does not run there.
  const authored = rule?.names === undefined
  return (text: string) =>
    redaction
      .findSecrets(text, redaction.DEFAULT_REDACTION, ignoreFailure, authored)
      .map((span) => [...span])
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("each converted rule on its own", () => {
  for (const sample of CASES) {
    it(`reads ${sample.id}`, async () => {
      const find = await only(sample.id)
      for (const { parts, secrets } of sample.detect) {
        const text = build(parts)
        expect(find(text), text).toEqual(secrets)
      }
      for (const parts of sample.ignore) {
        const text = build(parts)
        expect(find(text), text).toEqual([])
      }
    })
  }
})

// No rule has a keyword inside this text, and it is long enough to be read.
const NO_KEYWORD = "############"

// Reading with a rule's pattern is the costly step, so a text without one of the rule's keywords is never
// read with it. The result alone cannot show this: such a text holds no match either.
describe("the keyword gate of each converted rule", () => {
  for (const sample of CASES) {
    it(`runs the pattern of ${sample.id} only beside a keyword`, async () => {
      const ran: RegExp[] = []
      const find = await only(sample.id, ran)
      find(NO_KEYWORD)
      expect(ran).toEqual([])
      const { GITLEAKS_RULES } = await import("../src/gitleaks-rules/index.js")
      for (const keyword of GITLEAKS_RULES[0]?.keywords ?? []) {
        ran.length = 0
        find(`${keyword} ${NO_KEYWORD}`)
        expect(ran, keyword).not.toEqual([])
      }
    })
  }
})

describe("the converted table as a whole", () => {
  it("has a sample for every rule, and no sample without one", async () => {
    const { table } = await load()
    expect(table.GITLEAKS_RULES.map((rule) => rule.id)).toEqual(CASES.map((sample) => sample.id))
  })

  it("names the commit that the generator is pinned to", async () => {
    const { table } = await load()
    const pinned = /const PINNED_COMMIT = "([0-9a-f]{40})"/.exec(
      readSource("scripts/gitleaks-rules-sync.mjs"),
    )
    expect(table.GITLEAKS_COMMIT).toBe(pinned?.[1])
  })

  it("hides every sample when the whole engine reads it", async () => {
    const { redaction } = await load()
    const left: string[] = []
    for (const sample of CASES)
      for (const { parts, secrets } of sample.detect) {
        const text = build(parts)
        const out = redaction.redactString(text, redaction.DEFAULT_REDACTION, ignoreFailure)
        for (const [from, to] of secrets)
          if (out.includes(text.slice(from, to))) left.push(sample.id)
      }
    expect(left).toEqual([])
  })
})
