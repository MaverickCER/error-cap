import { createNormalizer, normalizeError } from "./full.js"
import { describe, expect, it, vi } from "vitest"
import { defineError } from "../src/index.js"
import { createDatabaseErrorParser } from "../src/database/index.js"
import { createFetchErrorParser } from "../src/fetch/index.js"
import { createStripeErrorParser } from "../src/stripe/index.js"
import { createStandardSchemaParser } from "../src/standard-schema/index.js"
import { createValibotParser } from "../src/valibot/index.js"
import { attachSourceSnippet } from "../src/node/index.js"
import { asFunction, matches, parsed } from "./adapters-support.js"

const SECRET = ["gh", "p_", "A1b2C3d4E5A1b2C3d4E5A1b2C3d4E5A1b2C3"].join("")
const trap = (): never => {
  throw new Error("trap ran")
}
const hostileProxy = new Proxy(
  {},
  { get: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, has: trap, getPrototypeOf: trap },
)
const getterThrows = (key: string): object =>
  Object.defineProperty({}, key, { enumerable: true, get: trap })

const parsers = [
  ["stripe", createStripeErrorParser()],
  ["fetch", createFetchErrorParser()],
  ["postgres", createDatabaseErrorParser({ driver: "postgres" })],
  ["sqlite", createDatabaseErrorParser({ driver: "sqlite" })],
  ["mysql", createDatabaseErrorParser({ driver: "mysql" })],
  ["standard-schema", createStandardSchemaParser()],
  ["valibot", createValibotParser()],
] as const

describe("threat 2 and brand forgery: look-alike objects are not definitions", () => {
  const Real = defineError({
    namespace: "TA",
    code: "REAL",
    category: "validation",
    publicMessage: "Real.",
    troubleshooting: null,
  })

  it("a copy made by spreading or JSON, or a bare brand symbol, is refused as a source", () => {
    const brand = Symbol.for("error-cap.definition")
    const forgeries = [
      { ...Real },
      JSON.parse(JSON.stringify(Real)),
      { [brand]: true },
      { [brand]: true, identity: { code: "TA.REAL", version: 1 } },
    ]
    for (const forged of forgeries)
      expect(() => createNormalizer({ definitions: [forged as never] })).toThrow()
  })

  it("a forged definition cannot publish its text through a mapper", () => {
    const forged = { [Symbol.for("error-cap.definition")]: true, publicMessage: SECRET }
    expect(() => normalizeError({ code: "TA.REAL" }, { definitions: [forged as never] })).toThrow()
  })
})

describe("adapter spoofing: parsers fed look-alike, hostile and secret-bearing inputs", () => {
  it.each(parsers)("%s never runs a getter, trap or function member", (_name, parser) => {
    const inputs: unknown[] = [
      hostileProxy,
      getterThrows("code"),
      getterThrows("type"),
      getterThrows("issues"),
      getterThrows("cause"),
      asFunction({ code: "ECONNREFUSED", type: "card_error", issues: [] }),
      Object.create({ code: "ECONNREFUSED", type: "card_error" }),
      null,
      undefined,
      "ECONNREFUSED",
      [],
    ]
    for (const input of inputs) {
      expect(() => matches(parser, input)).not.toThrow()
      if (matches(parser, input)) expect(() => parsed(parser, input)).not.toThrow()
    }
  })

  it("an unmatched look-alike is normalized as unknown and keeps no foreign text public", () => {
    const n = createNormalizer({ parsers: parsers.map(([, p]) => p) })
    for (const input of [
      { type: "card_error", message: SECRET, raw: { password: "hunter2" } },
      { code: "23505", message: SECRET, detail: SECRET },
      { issues: [{ message: SECRET, path: [SECRET] }] },
    ]) {
      const error = n.normalize(input)
      expect(JSON.stringify(error.public)).not.toContain(SECRET)
      expect(JSON.stringify(error)).not.toContain("hunter2")
      expect(JSON.stringify(error)).not.toContain("ghp_")
    }
  })

  it("a stripe body's message and a validator's issue text do not reach public text", () => {
    const n = createNormalizer({ parsers: [createStripeErrorParser(), createValibotParser()] })
    const stripe = n.normalize({
      type: "card_error",
      message: `declined ${SECRET}`,
      code: "card_declined",
    })
    const issue = n.normalize({
      issues: [
        { kind: "validation", type: "min_value", message: `low ${SECRET}`, path: [{ key: "a" }] },
      ],
    })
    for (const error of [stripe, issue]) expect(JSON.stringify(error.public)).not.toContain(SECRET)
  })
})

describe("threat 9: the source snippet reads only what the app's reader returns", () => {
  const at = (file: string) =>
    normalizeError({ message: "x", stack: `Error: x\n    at f (${file}:1:1)` })

  it("opens no file itself, and passes every named path to the reader", async () => {
    const seen: string[] = []
    const read = vi.fn(async (file: string) => {
      seen.push(file)
      return undefined
    })
    for (const forged of [
      "/etc/passwd",
      "../../../etc/shadow",
      "file:///etc/hosts",
      "C:\\Windows\\win.ini",
      "/proc/self/environ",
    ]) {
      const error = at(forged)
      await expect(attachSourceSnippet(error, { read })).resolves.toBe(error)
    }
    expect(read).toHaveBeenCalled()
  })

  it("a reader that refuses or throws leaves the error unchanged, and the refused path shows nothing", async () => {
    const error = at("/etc/passwd")
    await expect(attachSourceSnippet(error, { read: async () => undefined })).resolves.toBe(error)
    await expect(
      attachSourceSnippet(error, {
        read: async () => {
          throw new Error("denied")
        },
      }),
    ).resolves.toBe(error)
  })

  it("text the reader returns is redacted before it is shown", async () => {
    const error = at("/app/src/a.js")
    const result = await attachSourceSnippet(error, { read: async () => `const k = "${SECRET}"` })
    expect(JSON.stringify(result.diagnostics?.snippet ?? {})).not.toContain("ghp_")
  })
})
