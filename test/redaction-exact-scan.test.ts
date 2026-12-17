import { afterEach, describe, expect, it, vi } from "vitest"
import { body, ignore, load, redact } from "./redaction-exact-load.js"

const R = "[REDACTED]"
/** Passes the card checksum; 13 digits, the fewest a card has. */
const SHORT_CARD = "4222222222222"
const CARD = "4111 1111 1111 1111"

describe("card numbers", () => {
  it("hides 13 digits, spaced one by one or in one piece", async () => {
    expect(await redact(`a ${[...SHORT_CARD].join(" ")} z`)).toBe(`a ${R} z`)
    expect(await redact(`a ${[...SHORT_CARD].join("-")} z`)).toBe(`a ${R} z`)
    expect(await redact(`a ${SHORT_CARD[0]} ${SHORT_CARD.slice(1)} z`)).toBe(`a ${R} z`)
    expect(await redact(`a ${SHORT_CARD} z`)).toBe(`a ${R} z`)
  })

  it.each(["5500000000000004", "5105105105105100"])("adds both digits of %s", async (card) => {
    expect(await redact(`a ${card} z`)).toBe(`a ${R} z`)
  })

  it("keeps a 12 digit number that passes the checksum", async () => {
    expect(await redact("a 000000000000 z")).toBe("a 000000000000 z")
  })

  it("keeps a number that fails the checksum", async () => {
    expect(await redact("a 4 2 2 2 2 2 2 2 2 2 2 2 3 z")).toBe("a 4 2 2 2 2 2 2 2 2 2 2 2 3 z")
  })

  it("finds a card followed by other digits", async () => {
    expect(await redact(`ref ${CARD} 99 x`)).toBe(`ref ${R} 99 x`)
    expect(await redact(`ref ${CARD.replaceAll(" ", "-")}-99 x`)).toBe(`ref ${R}-99 x`)
  })

  it("finds a card preceded by other digits", async () => {
    expect(await redact(`ref 12 ${CARD} x`)).toBe(`ref 12 ${R} x`)
  })

  it("finds a card at the very start and end of the text", async () => {
    expect(await redact(`${CARD} 99`)).toBe(`${R} 99`)
    expect(await redact(`12 ${CARD}`)).toBe(`12 ${R}`)
  })

  it("does not start a card inside a word", async () => {
    const text = `a${CARD} 99 x`
    expect(await redact(text)).toBe(text)
  })

  it("does not end a card inside a word", async () => {
    expect(await redact("4111111111111111abc")).toBe("4111111111111111abc")
    expect(await redact("99 4111111111111111abc")).toBe("99 4111111111111111abc")
  })

  it("finds a card before a group that runs into a word", async () => {
    expect(await redact("12 4111111111111111 99abc")).toBe(`12 ${R} 99abc`)
  })

  it("finds 19 digits beside other digits and never 20", async () => {
    expect(await redact("10 4444 4444 4444 4444 442 x")).toBe(`10 ${R} x`)
    // All 20 digits pass the checksum; neither run of three groups does.
    const twenty = "a 16438 92737 79036 65335 z"
    expect(await redact(twenty)).toBe(twenty)
  })
})

describe("web tokens", () => {
  const head = `ey${"J"}${body(8)}`
  const jwt = `${head}.${body(8)}.sig`

  it("hides a token with the shortest head and payload", async () => {
    expect(await redact(`t ${jwt} end`)).toBe(`t ${R} end`)
  })

  it.each([
    ["a short head", `${head.slice(0, 10)}.${body(8)}.sig`],
    ["a short payload", `${head}.${body(7)}.sig`],
    ["two parts", `${head}.${body(8)}`],
    ["an empty second part of three", `${head}..${body(9)}`],
    ["an empty second part of four", `${head}..${body(9)}.ct`],
    ["a head that starts late", `abcdef-${head.slice(0, 5)}.${body(8)}.sig`],
    ["long dotted words", "configuration.properties.value.of.application"],
  ])("keeps %s", async (_label, text) => {
    expect(await redact(`t ${text} end`)).toBe(`t ${text} end`)
  })

  it("starts at the marker inside its part", async () => {
    expect(await redact(`t id-${jwt} end`)).toBe(`t id-${R} end`)
    expect(await redact(`t a${jwt} end`)).toBe(`t a${R} end`)
  })

  it("counts the parts before it", async () => {
    expect(await redact(`t ab.cd.${jwt} end`)).toBe(`t ab.cd.${R} end`)
  })

  it("takes three parts and leaves the rest", async () => {
    expect(await redact(`t ${jwt}.a.b end`)).toBe(`t ${R}.a.b end`)
  })

  it("takes five parts of an encrypted token", async () => {
    expect(await redact(`t ${head}..iv.ct.tag.x end`)).toBe(`t ${R}.x end`)
  })

  it("finds two tokens in one run", async () => {
    expect(await redact(`t ${jwt}.${jwt}.x end`)).toBe(`t ${R}.${R}.x end`)
  })

  it("does not start another token inside one", async () => {
    expect(await redact(`t ${head}.${head}.sig.json end`)).toBe(`t ${R}.json end`)
  })
})

describe("the work done", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** How often each pattern whose source holds `part` is run over the text. */
  const runs = async (text: string, part: string): Promise<number> => {
    const m = await load()
    const policy = m.createRedactionPolicy()
    const spy = vi.spyOn(String.prototype, "matchAll")
    m.findSecrets(text, policy, ignore)
    const count = spy.mock.calls.filter(([pattern]) => pattern.source.includes(part)).length
    spy.mockRestore()
    return count
  }

  it("reads text with nothing to hide once, and other text twice", async () => {
    expect(await runs("plain words", "BEGIN")).toBe(1)
    expect(await runs("ssn 123-45-6789", "BEGIN")).toBe(2)
  })

  it("walks token runs only when the text holds the token marker", async () => {
    const runPattern = "[A-Za-z0-9_.-]+"
    expect(await runs("plain words", runPattern)).toBe(0)
    expect(await runs(`ey${"J"} words`, runPattern)).toBeGreaterThan(0)
  })
})
