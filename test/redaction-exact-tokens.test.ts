import { describe, expect, it } from "vitest"
import { body, redact, redactAuthored, upper } from "./redaction-exact-load.js"

const R = "[REDACTED]"

/** A label, the fixed start, the shortest body that counts and the alphabet used for it. */
const PREFIXED: readonly (readonly [string, string, number, (length: number) => string])[] = [
  ["GitHub", "ghp_", 16, body],
  ["GitHub fine-grained", "github_pat_", 22, body],
  ["AWS legacy", "A3TB", 16, upper],
  ["AWS", "AKIA", 16, upper],
  ["Google key", "AIza", 30, body],
  ["Google OAuth", "ya29.", 20, body],
  ["Google secret", "GOCSPX-", 20, body],
  ["Slack", `${"xox"}b-`, 10, body],
  ["Slack app", "xapp-1-", 10, body],
  ["npm", "npm_", 20, body],
  ["GitLab", "glpat-", 16, body],
  ["Stripe", "sk_live_", 8, body],
  ["Stripe webhook", "whsec_", 16, body],
  ["OpenAI", "sk-", 20, body],
]

describe("provider tokens at their shortest", () => {
  it.each(PREFIXED)("%s", async (_label, prefix, length, alphabet) => {
    expect(await redact(`x ${prefix}${alphabet(length)} y`)).toBe(`x ${R} y`)
    const short = `x ${prefix}${alphabet(length - 1)} y`
    expect(await redact(short)).toBe(short)
  })

  it("hides an AWS id with a character glued after it", async () => {
    expect(await redact(`x AKIA${upper(17)} y`)).toBe(`x ${R} y`)
  })

  it("takes the dotted tail of a GitLab token", async () => {
    expect(await redact(`x glpat-${body(16)}.ab1.cd2 y`)).toBe(`x ${R} y`)
  })
})

describe("where a token starts", () => {
  const token = `ghp_${body(16)}`

  it("finds a long distinctive prefix glued to a word", async () => {
    expect(await redact(`X${token}`)).toBe(`X${R}`)
  })

  it("does not start a short prefix inside a word", async () => {
    const short = `sk-${body(24)}`
    expect(await redact(`a${short}`)).toBe(`a${short}`)
    expect(await redact(`a ${short}`)).toBe(`a ${R}`)
  })

  it.each(["%2F", "\\n", "\\r", "\\t", "_", " "])("starts after %j", async (before) => {
    expect(await redact(`a${before}${token}`)).toBe(`a${before}${R}`)
  })

  it("is found when written straight after another value", async () => {
    expect(await redact(`AKIA${upper(16)}+123456789 end`)).toBe(`${R}${R} end`)
  })
})

describe("URL credentials", () => {
  it("hides all of the user information", async () => {
    expect(await redact("x redis://abc:def@localhost y")).toBe(`x redis://${R}@localhost y`)
  })

  it("hides up to the last at sign of a run, a path included", async () => {
    expect(await redact("x http://host/path@x y")).toBe(`x http://${R}@x y`)
  })

  it.each(["x http://example y", "x http://@host y", "x ://a b@c y", "x file:///a/@b y"])(
    "keeps %j",
    async (text) => {
      expect(await redact(text)).toBe(text)
    },
  )

  it("does not read a user name as a key whose value runs into the host", async () => {
    expect(await redact("https://token:abc@github.com")).toBe(`https://${R}@github.com`)
    expect(await redact("https://x-access-token:abc@github.com")).toBe(`https://${R}@github.com`)
  })

  it("hides a value that starts where the user information ends", async () => {
    expect(await redact("x redis://password:@localhost y")).toBe(`x redis://${R}@localhost y`)
  })

  it("leaves the host of authored text readable", async () => {
    expect(await redactAuthored("mail a@b.co or ftp://u@host.example")).toBe(
      `mail a@b.co or ftp://${R}@host.example`,
    )
  })
})

describe("bearer and basic", () => {
  it.each(["Bearer", "Basic", "bearer"])("hides what follows %s", async (scheme) => {
    expect(await redact(`x ${scheme} abc123def y`)).toBe(`x ${scheme} ${R} y`)
  })

  it("allows several spaces and trailing padding", async () => {
    expect(await redact("x Bearer  abc== y")).toBe(`x Bearer  ${R} y`)
  })

  it.each(["x xBearer abc y", "x Bearerabc y"])("keeps %j", async (text) => {
    expect(await redact(text)).toBe(text)
  })
})

describe("webhooks", () => {
  it.each(["services", "workflows", "triggers"])("hides a %s path", async (kind) => {
    expect(await redact(`x hooks.slack.com/${kind}/T0/B0/abc+d y`)).toBe(
      `x hooks.slack.com/${kind}/${R} y`,
    )
  })
})

describe("private keys", () => {
  const mark = (edge: string, kind: string, block = ""): string =>
    `-----${edge} ${kind}${"PRIVATE"} KEY${block}-----`

  it.each(["", "RSA ", "ENCRYPTED "])("hides a key of kind %j and keeps the rest", async (kind) => {
    const key = `${mark("BEGIN", kind)}\nabc def\n${mark("END", kind)}`
    expect(await redact(`a ${key} z`)).toBe(`a ${R} z`)
  })

  it("hides an armored block", async () => {
    const key = `${mark("BEGIN", "PGP ", " BLOCK")}\nabc def\n${mark("END", "PGP ", " BLOCK")}`
    expect(await redact(`a ${key} z`)).toBe(`a ${R} z`)
  })

  it("hides an unfinished key to the end", async () => {
    expect(await redact(`a ${mark("BEGIN", "")}\nabc def`)).toBe(`a ${R}`)
  })
})

describe("email addresses", () => {
  it.each([
    "john@example.com",
    "a.b+c_d%e-f@example.com",
    "j@x.co",
    "john@example.co.uk",
    "john@a.b",
  ])("hides %s", async (address) => {
    expect(await redact(`to ${address} now`)).toBe(`to ${R} now`)
  })

  it.each(["to john@localhost now", "to @example.com now"])("keeps %j", async (text) => {
    expect(await redact(text)).toBe(text)
  })
})

describe("addresses of hosts", () => {
  it.each(["10.0.0.255", "192.168.100.200", "1.2.3.4"])("hides %s", async (address) => {
    expect(await redact(`from ${address} now`)).toBe(`from ${R} now`)
  })

  it.each(["v 1.2 and 3.4.5 x", "a 1.2.3.x b"])("keeps %j", async (text) => {
    expect(await redact(text)).toBe(text)
  })

  it.each(["fe80::1", "2001:db8:0:0:0:0:2:1", "::1"])("hides %s", async (address) => {
    expect(await redact(`from ${address} now`)).toBe(`from ${R} now`)
  })

  it("hides an address after a label ending in a letter", async () => {
    expect(await redact("addr:fe80::1 now")).toBe(`addr:${R} now`)
  })

  it.each(["x xfe80::1 y", "x fe80::1x y", "x 12:30 y", "x ab:cd y"])("keeps %j", async (text) => {
    expect(await redact(text)).toBe(text)
  })

  it("accepts ten colon groups and no more", async () => {
    expect(await redact("a 1::2:3:4:5:6:7:8:9 b")).toBe(`a ${R} b`)
    expect(await redact("a 1::2:3:4:5:6:7:8:9:a b")).toBe("a 1::2:3:4:5:6:7:8:9:a b")
  })
})

describe("numbers that identify", () => {
  it("hides a US social security number", async () => {
    expect(await redact("ssn is 123-45-6789 ok")).toBe(`ssn is ${R} ok`)
  })

  it.each(["x 12-45-6789 y", "x 123-4-6789 y", "x 123-45-678 y"])("keeps %j", async (text) => {
    expect(await redact(text)).toBe(text)
  })

  it.each(["GB82 WEST 1234 5698 7654 32", "DE89370400440532013000", "DE89 3704 0044"])(
    "hides the IBAN %s",
    async (iban) => {
      expect(await redact(`to ${iban} now`)).toBe(`to ${R} now`)
    },
  )

  it.each(["x AB1CDEFGHIJ y", "x AB12 3456 y", "x gb82west12345698765432 y"])(
    "keeps %j",
    async (text) => {
      expect(await redact(text)).toBe(text)
    },
  )

  it.each(["+123456789", "+44 (20) 7946.09-58"])("hides the phone %s", async (phone) => {
    expect(await redact(`call ${phone} now`)).toBe(`call ${R} now`)
  })

  it.each(["x +12345678 y", "x a+123456789 y", "x .+123456789 y"])("keeps %j", async (text) => {
    expect(await redact(text)).toBe(text)
  })
})
