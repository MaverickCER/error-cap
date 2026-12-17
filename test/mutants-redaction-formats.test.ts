import { afterEach, describe, expect, it, vi } from "vitest"
import { body, load, redact, redactAuthored, upper } from "./redaction-exact-load.js"

const R = "[REDACTED]"

// The converted gitleaks rules are left out, so what is hidden here is hidden by the built-in formats alone.
vi.mock("../src/gitleaks-rules/index.js", () => ({ GITLEAKS_RULES: [] }))

afterEach(() => vi.restoreAllMocks())

const hidden = async (token: string): Promise<void> => {
  expect(await redact(`a ${token} z`)).toBe(`a ${R} z`)
}
const kept = async (text: string): Promise<void> => {
  expect(await redact(text)).toBe(text)
}

const hex = (length: number): string => "0af9".repeat(length).slice(0, length)

type Case = readonly [name: string, token: string, wordStart: boolean, anyCase: boolean]

const FORMATS: readonly Case[] = [
  ["github", `ghp_${body(16)}`, false, true],
  ["github pat", `github_pat_${body(22)}`, false, true],
  ["aws", `AKIA${upper(16)}`, false, false],
  ["google key", `AIza${body(30)}`, false, false],
  ["google access", `ya29.${body(20)}`, false, false],
  ["google client", `GOCSPX-${body(20)}`, false, false],
  ["slack", `xoxb-${body(10)}`, false, true],
  ["slack app", `xapp-1-${body(10)}`, false, true],
  ["npm", `npm_${body(20)}`, false, true],
  ["gitlab", `glpat-${body(16)}`, false, true],
  ["hugging face", `hf_${body(30)}`, false, true],
  ["shopify", `shpat_${hex(32)}`, false, true],
  ["digitalocean", `dop_v1_${hex(64)}`, false, true],
  ["stripe", `sk_live_${body(8)}`, false, true],
  ["webhook secret", `whsec_${body(16)}`, false, true],
  ["twilio", `SK${hex(32)}`, false, false],
  ["telegram", `12345678:AA${body(33)}`, true, false],
  ["openai", `sk-${body(20)}`, true, true],
  ["sendgrid", `SG.${body(16)}.${body(16)}`, true, false],
]

const otherCase = (token: string): string =>
  token.replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))

describe.each(FORMATS)("the %s format", (_name, token, wordStart, anyCase) => {
  it("is hidden on its own", async () => {
    await hidden(token)
  })

  it(wordStart ? "needs a word start" : "is found glued to what stands before it", async () => {
    if (wordStart) await kept(`a qq${token} z`)
    else expect(await redact(`a qq${token} z`)).toBe(`a qq${R} z`)
  })

  it(anyCase ? "is found in another case" : "is read in its own case only", async () => {
    if (anyCase) await hidden(otherCase(token))
    else await kept(`a ${otherCase(token)} z`)
  })
})

describe("the shortest length of a format", () => {
  it.each([
    `hf_${body(29)}`,
    `shpat_${hex(31)}`,
    `dop_v1_${hex(63)}`,
    `SK${hex(31)}`,
    `1234567:AA${body(33)}`,
    `12345678:AA${body(32)}`,
    `SG.${body(15)}.${body(16)}`,
    `SG.${body(16)}.${body(15)}`,
  ])("keeps %s, one short", async (token) => {
    await kept(`a ${token} z`)
  })
})

describe("a Stripe key cut in two", () => {
  const head = `sk_live_${body(8)}`
  const tail = `7${body(7)}`

  it.each([" ", "  ", "\t", "\n", "\r\n", " \n  ", "\n\t"])(
    "hides both parts around %j",
    async (gap) => {
      await hidden(`${head}${gap}${tail}`)
    },
  )

  it("takes a first part of 23 characters and not of 24", async () => {
    await hidden(`sk_live_${body(23)} ${tail}`)
    expect(await redact(`a sk_live_${body(24)} ${tail} z`)).toBe(`a ${R} ${tail} z`)
  })

  it("looks for the digit after up to 40 letters", async () => {
    await hidden(`${head} ${"q".repeat(40)}7`)
    await hidden(`${head} qqqq7qqq`)
    expect(await redact(`a ${head} ${"q".repeat(41)}7 z`)).toBe(`a ${R} ${"q".repeat(41)}7 z`)
  })

  it("keeps a second part without a digit, or shorter than 8", async () => {
    expect(await redact(`a ${head} qqqqqqqq z`)).toBe(`a ${R} qqqqqqqq z`)
    expect(await redact(`a ${head} 7qqqqqq z`)).toBe(`a ${R} 7qqqqqq z`)
    expect(await redact(`a ${head}-7qqqqqqq`)).toBe(`a ${R}`)
    expect(await redact(`a ${head}.7qqqqqqq`)).toBe(`a ${R}.7qqqqqqq`)
  })
})

describe("webhook addresses", () => {
  it.each([
    "discord.com/api/webhooks/",
    "discordapp.com/api/webhooks/",
    "discord.com/api/v10/webhooks/",
  ])("keeps %s and hides what follows", async (prefix) => {
    expect(await redact(`${prefix}123456/${body(12)}`)).toBe(`${prefix}${R}`)
  })
})

/**
 * Redacts with a cap on the searches the walk may make, so a walk that stops advancing fails at once instead of
 * running until a time limit.
 */
async function bounded(text: string): Promise<string> {
  const m = await load()
  const policy = m.createRedactionPolicy()
  const original = String.prototype.indexOf
  let calls = 0
  String.prototype.indexOf = function (this: string, search: string, from?: number) {
    if (++calls > 100_000) throw new Error("the walk is not advancing")
    return original.call(this, search, from)
  }
  try {
    return m.redactString(text, policy, () => undefined)
  } finally {
    String.prototype.indexOf = original
  }
}
const boundedKept = async (text: string): Promise<void> => {
  expect(await bounded(text)).toBe(text)
}

describe("a URL in the application's own text", () => {
  it("hides the whole user information", async () => {
    expect(await redactAuthored("see //user:word@host/x")).toBe(`see //${R}@host/x`)
  })

  it("adds nothing where the user information is empty", async () => {
    expect(await redactAuthored("see //@host/x")).toBe("see //@host/x")
  })
})

describe("a URL in other text", () => {
  it.each(["https://", "file://", "///", "x //"])("hides the password after %s", async (start) => {
    const out = start === "///" ? "//" : start
    expect(await bounded(`${start}user:word@host`)).toBe(`${out}${R}@host`)
  })

  it("keeps a package name in a file path", async () => {
    await boundedKept("file:///a/node_modules/@scope/x.js")
  })

  it("stops at white space", async () => {
    expect(await bounded("//user:word@host and more@")).toBe(`//${R}@host and more@`)
    await boundedKept("//host and more@")
  })

  it("still hides an address that follows a path or query", async () => {
    expect(await bounded("//a.test/?to=bob@x.test")).toBe(`//${R}`)
  })
})

describe("web tokens wrapped over lines", () => {
  const first = `eyJ${body(6)}`
  const part = body(6)

  it.each([
    [" ", ""],
    ["\n", ""],
    ["    ", ""],
    [" ", " "],
    [" ", "    "],
  ])("hides gaps %j and %j", async (one, two) => {
    const token = `${first}.${one}${part}.${two}${part}`
    await hidden(token)
    expect(await redact(token)).toBe(R)
  })

  it.each([
    `eyJ${body(5)}. ${part}.${part}`,
    `${first}. ${body(5)}.${part}`,
    `${first}. ${part}.${body(5)}`,
    `${first}.     ${part}.${part}`,
    `${first}. ${part}.     ${part}`,
    `q${first}. ${part}.${part}`,
  ])("keeps %j", async (text) => {
    await kept(`a ${text} z`)
  })

  it("does not read a run without the header start as a token", async () => {
    await kept(`eyJ ${body(11)}.${body(8)}.${body(3)}`)
  })
})

describe("social security numbers", () => {
  it.each(["900-12-3456", "912-12-3456", "999-12-3456"])("keeps %s", async (number) => {
    await kept(`a ${number} z`)
  })
})

describe("email addresses", () => {
  it("does not take an underscore as part of the domain", async () => {
    await kept("a user@ex_ample.test z")
    expect(await redact("a user@ex.co_m.test z")).toBe(`a ${R}_m.test z`)
  })

  it.each([
    "john (at) example.test",
    "john(at)example.test",
    "john   (at)   example.test",
    "john ( at ) example.test",
    "john [  at  ] mail.example.test",
    "j{at}e.io",
    "a.b+c <at> ex-ample.test",
  ])("hides %j, written around its at", async (address) => {
    expect(await redact(address)).toBe(R)
    await hidden(address)
  })

  it.each([
    "john    (at) example.test",
    "john (   at) example.test",
    "john (at   ) example.test",
    "john (at)    example.test",
    "john at example.test",
    "john (at) example",
  ])("keeps %j", async (text) => {
    await kept(`a ${text} z`)
  })
})

describe("more than one URL", () => {
  it("hides the password of each", async () => {
    expect(await bounded("//a:b@h x //c:d@h")).toBe(`//${R}@h x //${R}@h`)
    expect(await bounded("//h //c:d@h")).toBe(`//h //${R}@h`)
  })

  it("reads a second // inside one run as part of it", async () => {
    expect(await bounded("//a.test/?next=//bob@x.test")).toBe(`//${R}`)
  })

  it("adds nothing where the user information is empty", async () => {
    await boundedKept("see //@host/x")
  })
})
