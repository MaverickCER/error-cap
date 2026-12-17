import { describe, expect, it, vi } from "vitest"
import { ignore, load } from "./redaction-exact-load.js"

const R = "[REDACTED]"
const CARD = "4111111111111111"

vi.mock("../src/gitleaks-rules/index.js", () => ({ GITLEAKS_RULES: [] }))

/** Redacts `text` with a cap on the string calls, so a walk that stops advancing fails at once. */
async function redact(text: string): Promise<string> {
  const m = await load()
  const policy = m.createRedactionPolicy()
  const original = [String.prototype.charCodeAt, String.prototype.slice] as const
  let calls = 0
  const count = (): void => {
    if (++calls > 100_000) throw new Error("the walk is not advancing")
  }
  String.prototype.charCodeAt = function (this: string, at: number) {
    count()
    return original[0].call(this, at)
  }
  String.prototype.slice = function (this: string, from?: number, to?: number) {
    count()
    return original[1].call(this, from, to)
  }
  try {
    return m.redactString(text, policy, ignore)
  } finally {
    String.prototype.charCodeAt = original[0]
    String.prototype.slice = original[1]
  }
}

const kept = async (text: string): Promise<void> => {
  expect(await redact(text)).toBe(text)
}

describe("a card beside other digits", () => {
  it.each(["_", "."])("is found when %j separates its groups", async (sep) => {
    const card = ["4111", "1111", "1111", "1111"].join(sep)
    expect(await redact(`ref 12${sep}${card} x`)).toBe(`ref 12${sep}${R} x`)
    expect(await redact(`ref ${card}${sep}99 x`)).toBe(`ref ${R}${sep}99 x`)
  })

  it("is found with up to three spaces between groups", async () => {
    expect(await redact("a 4111  1111  1111  1111 z")).toBe(`a ${R} z`)
    expect(await redact("a 4111   1111   1111   1111 z")).toBe(`a ${R} z`)
    await kept("a 4111    1111    1111    1111 z")
  })

  it("is found when its last group is one digit after wide gaps", async () => {
    expect(await redact("a 4222  2222  2222 2 x")).toBe(`a ${R} x`)
  })

  it("is found when it has 13 digits", async () => {
    expect(await redact("a 4222222222222 99 x")).toBe(`a ${R} 99 x`)
  })

  it("is found with 9 among its digits", async () => {
    expect(await redact("a 12 4999999999999996 99 x")).toBe(`a 12 ${R} 99 x`)
  })

  it("is not joined across a hyphen and a space, or across a letter", async () => {
    await kept("a 4111- 1111- 1111- 1111 z")
    await kept("a 4111x1111x1111x1111 z")
  })
})

describe("what may stand against a run of digits", () => {
  it.each(["A", "Z", "a", "z", "_"])("starts no card after %j", async (before) => {
    await kept(`q ${before}${CARD} 99 x`)
  })

  it.each(["A", "Z", "a", "z", "_"])("ends no card before %j", async (after) => {
    await kept(`q 99 ${CARD}${after}`)
  })

  it.each([":", "@", "[", "`", "{", "-"])("starts a card after %j", async (before) => {
    expect(await redact(`q ${before}${CARD} 99 x`)).toBe(`q ${before}${R} 99 x`)
  })

  it.each([":", "@", "[", "`", "{", "-"])("ends a card before %j", async (after) => {
    expect(await redact(`q 99 ${CARD}${after}`)).toBe(`q 99 ${R}${after}`)
  })

  it("still finds a later card in a run that starts inside a word", async () => {
    expect(await redact(`x99 ${CARD} 5 y`)).toBe(`x99 ${R} 5 y`)
  })
})

describe("a short number that passes the checksum", () => {
  it.each(["18", "4111 1111 1109", "99 4111 1111 1109"])("keeps %s", async (number) => {
    await kept(`q ${number} z`)
  })
})
