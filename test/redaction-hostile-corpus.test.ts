import { inspect } from "node:util"
import { describe, expect, it } from "vitest"
import {
  normalizeError,
  serializeError,
  stringifyError,
  toClientError,
  toLogProperties,
} from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

// Secrets are written in pieces so that no scanner reads this file as holding one.
const j = (...parts: string[]): string => parts.join("")
const B = "A1b2C3d4E5F6g7H8i9J0k1L2"
const STRIPE = j("sk_", "live_", B)
const JWT = j(
  "eyJ",
  "hbGciOiJIUzI1NiJ9.eyJ",
  "zdWIiOiIxMjM0NTY3ODkwIn0.",
  "dBjftJeZ4CVPmB92K27uhbUJU1p1r",
)
const b64 = (text: string): string => Buffer.from(text).toString("base64")

/** Every place a hostile string can enter, as a function building the thrown value. */
const ENTRIES: Record<string, (s: string) => unknown> = {
  message: (s) => new Error(`failed with ${s} and more`),
  bareMessage: (s) => new Error(s),
  name: (s) => Object.assign(new Error("x"), { name: s }),
  property: (s) => Object.assign(new Error("x"), { note: s }),
  cause: (s) => new Error("outer", { cause: new Error(s) }),
  aggregate: (s) => new AggregateError([new Error(s)], "agg"),
}

/** Every output the package makes from the built error, as one text each. */
function outputs(thrown: unknown): string[] {
  const e = normalizeError(thrown, { diagnostics: "full" })
  return [
    JSON.stringify(e),
    inspect(e, { depth: 12, showHidden: true }),
    JSON.stringify(serializeError(e)),
    stringifyError(e),
    JSON.stringify(toClientError(e)),
    JSON.stringify(toLogProperties(e)),
    JSON.stringify(toProblemDetails(e, { status: 500 })),
    JSON.stringify(toHttpResponse(e, { status: 500 })),
  ]
}

const CASES: ReadonlyArray<readonly [label: string, text: string, needle: string]> = [
  ["plain stripe key", `${STRIPE}`, B],
  ["glued after a letter", `x${STRIPE}`, B],
  ["glued after a key=", `id=e0${STRIPE}`, B],
  ["glued after digits", `1234${STRIPE}`, B],
  ["glued after underscore", `app_${STRIPE}`, B],
  ["glued github token", j("zzghp_", "A1b2C3d4E5F6g7H8i9J0k1L2"), B],
  ["glued aws key id", j("qAKIA", "ABCDEFGHIJKLMNOP"), "ABCDEFGHIJKLMNOP"],
  ["base64 jwt", `blob ${b64(JWT)} end`, b64(JWT).slice(0, 24)],
  ["url userinfo without scheme", "//user:pwsecret99@db.example.net/x", "pwsecret99"],
  [
    "url userinfo with scheme",
    ["postgres:", "//user:pwsecret99", "@db.example.net/x"].join(""),
    "pwsecret99",
  ],
  ["dotted card", "card 4111.1111.1111.1111 end", "4111.1111.1111.1111"],
  ["slash card", "card 4111/1111/1111/1111 end", "4111/1111/1111/1111"],
  ["underscore card", "card 4111_1111_1111_1111 end", "4111_1111_1111_1111"],
  [
    "fullwidth card",
    "card \uff14\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11\uff11",
    "4111111111111111",
  ],
  ["ssn with spaces", "SSN 123 45 6789 end", "123 45 6789"],
  ["ssn dotted", "ssn 123.45.6789", "123.45.6789"],
  ["email bracket at", "john [at] example.com", "john"],
  ["email paren at", "john (at) example.com", "john"],
  [
    "twilio api key",
    j("SK", "0123456789abcdef0123456789abcdef"),
    "0123456789abcdef0123456789abcdef",
  ],
  [
    "hugging face",
    j("hf_", "abcdefghijklmnopqrstuvwxyzABCDEFGH"),
    "abcdefghijklmnopqrstuvwxyzABCDEFGH",
  ],
  ["shopify", j("shpat_", "0123456789abcdef0123456789abcdef"), "0123456789abcdef0123456789abcdef"],
  [
    "digitalocean",
    j("dop_v1_", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
    "0123456789abcdef0123456789abcdef",
  ],
  [
    "telegram bot token",
    j("123456789:", "AAH0123456789abcdefghijklmnopqrstuvwx"),
    "AAH0123456789abcdefghijklmnopqrstuvwx",
  ],
  [
    "discord webhook",
    j(
      "https://discord.com/api/webhooks/",
      "123456789012345678/",
      "abcDEF_ghiJKL-mnoPQR0123456789abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG",
    ),
    "abcDEF_ghiJKL",
  ],
  ["split secret", j("sk_", "live_", "4eC39HqLy jWDarjtT1zdp7dc"), "jWDarjtT1zdp7dc"],
  ["split secret with newline", j("sk_", "live_", "4eC39HqLy\njWDarjtT1zdp7dc"), "jWDarjtT1zdp7dc"],
  ["case-folded prefix", STRIPE.toUpperCase().replace("SK_LIVE_", "SK_LIVE_"), B.toUpperCase()],
]

describe("a hostile secret reaches no output from any entry point", () => {
  for (const [label, text, needle] of CASES)
    for (const [entry, build] of Object.entries(ENTRIES))
      it(`${label} through ${entry}`, () => {
        for (const out of outputs(build(text))) expect(out).not.toContain(needle)
      })
})

describe("what stays readable", () => {
  it("keeps a git commit id that has no secret word beside it", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567"
    const built = normalizeError(new Error(`at commit ${sha}`), { diagnostics: "full" })
    expect(JSON.stringify(built)).toContain(sha)
    expect(JSON.stringify(toLogProperties(built))).toContain(sha)
  })
})
