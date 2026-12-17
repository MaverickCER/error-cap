import { normalizeError } from "./full.js"
import { inspect } from "node:util"
import { describe, expect, it } from "vitest"
import { serializeError, stringifyError, toClientError, toLogProperties } from "../src/index.js"
import { toHttpResponse, toProblemDetails } from "../src/http/index.js"

// Secrets are written in pieces so that no scanner reads this file as holding one.
const j = (...parts: string[]): string => parts.join("")
const BODY = "A1b2C3d4E5F6g7H8i9J0k1L2"

interface Shape {
  /** The text that carries the secret. */
  readonly text: string
  /** The part of it an encoding changes. The rest stays as written. */
  readonly secret: string
  readonly before?: string
}
const SHAPES: Readonly<Record<string, Shape>> = {
  stripe: { text: j("sk_", "live_", BODY), secret: j("sk_", "live_", BODY) },
  github: { text: j("ghp_", BODY, "x9Y8z7W6v5U4"), secret: j("ghp_", BODY, "x9Y8z7W6v5U4") },
  awsId: { text: j("AKIA", "ABCDEFGHIJKLMNOP"), secret: j("AKIA", "ABCDEFGHIJKLMNOP") },
  jwt: {
    text: j(
      "eyJ",
      "hbGciOiJIUzI1NiJ9.eyJ",
      "zdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r",
    ),
    secret: j(
      "eyJ",
      "hbGciOiJIUzI1NiJ9.eyJ",
      "zdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r",
    ),
  },
  slack: {
    text: j("xox", "b-1234567890-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx"),
    secret: j("xox", "b-1234567890-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx"),
  },
  openai: {
    text: j("sk-", "proj", BODY, "mNoPqRsTuVwXyZ0123456789"),
    secret: j("sk-", "proj", BODY, "mNoPqRsTuVwXyZ0123456789"),
  },
  email: { text: "jane.doe@example.com", secret: "jane.doe@example.com" },
  card: { text: "4111 1111 1111 1111", secret: "4111 1111 1111 1111" },
}

/** Rewrites that leave a secret in its own format. */
const ENCODINGS: Readonly<Record<string, (secret: string) => string>> = {
  plain: (s) => s,
  escapedJson: (s) => JSON.stringify(JSON.stringify(s)).slice(1, -1),
  upper: (s) => s.toUpperCase(),
}

/** Places a secret can stand in a message. */
const POSITIONS: Readonly<Record<string, (text: string) => string>> = {
  alone: (t) => t,
  start: (t) => `${t} and then some text`,
  middle: (t) => `some text before ${t} and some after`,
  end: (t) => `some text before ${t}`,
  parenthesis: (t) => `failed (${t}) twice`,
  quoted: (t) => `value "${t}" rejected`,
  url: (t) => `https://api.example.com/x?q=${t}&z=1`,
  json: (t) => `{"a":{"b":"${t}"}}`,
  line: (t) => `line one\n${t}\nline three`,
}

/** Combinations the technique cannot read, each with the reason. A listed case must still leak, so that the list stays true. */
const LIMITS: ReadonlyArray<readonly [shape: string, encoding: string, why: string]> = []

function outputs(message: string): string[] {
  const built = normalizeError(new Error(message), { diagnostics: "full" })
  return [
    JSON.stringify(built),
    inspect(built, { depth: 12, showHidden: true }),
    JSON.stringify(serializeError(built, { diagnostics: true })),
    stringifyError(built, { diagnostics: true }),
    JSON.stringify(toClientError(built)),
    JSON.stringify(toLogProperties(built)),
    JSON.stringify(toProblemDetails(built, { status: 500 })),
    JSON.stringify(toHttpResponse(built, { status: 500 })),
  ]
}

/** A slice from the middle of the encoded secret that must not survive. */
function needleOf(encoded: string): string {
  const at = Math.max(0, Math.floor(encoded.length / 2) - 6)
  return encoded.slice(at, at + 12)
}

const limited = new Set(LIMITS.map(([shape, encoding]) => `${shape}/${encoding}`))
describe("every secret shape, in every position and encoding, reaches no output", () => {
  for (const [shape, def] of Object.entries(SHAPES))
    for (const [encoding, encode] of Object.entries(ENCODINGS)) {
      if (limited.has(`${shape}/${encoding}`)) continue
      for (const [position, place] of Object.entries(POSITIONS))
        it(`${shape} as ${encoding}, ${position}`, () => {
          const encoded = encode(def.secret)
          const text = place(`${def.before ?? ""}${encoded}`)
          const needle = needleOf(encoded)
          for (const out of outputs(text)) expect(out).not.toContain(needle)
        })
    }
})
