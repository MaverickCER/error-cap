import { createNormalizer } from "./full.js"
import { describe, expect, it } from "vitest"
import {
  createMessageResolver,
  fieldMessageMap,
  fromLocaleMaps,
  mergeCatalogs,
  toClientError,
} from "../src/index.js"
import {
  createValibotParser,
  normalizeValibotIssues,
  valibotMessages,
} from "../src/valibot/index.js"

// The shape Valibot's safeParse returns (valibot.dev/guides/issues), without importing Valibot.
const issues = [
  {
    kind: "validation",
    type: "min_value",
    input: 12,
    expected: ">=13",
    received: "12",
    message: "Invalid value: Expected >=13 but received 12",
    requirement: 13,
    path: [{ type: "object", origin: "value", input: {}, key: "age", value: 12 }],
  },
  {
    kind: "schema",
    type: "string",
    input: 5,
    expected: "string",
    received: "5",
    message: "Invalid type: Expected string but received 5",
    path: [{ type: "object", origin: "value", input: {}, key: "name", value: 5 }],
  },
  {
    kind: "validation",
    type: "email",
    input: "bob@",
    expected: null,
    received: '"bob@"',
    message: 'Invalid email: Received "bob@"',
    requirement: /x/,
    path: [{ key: "contact" }, { key: 0 }],
  },
  {
    kind: "validation",
    type: "brand_new_check",
    input: 1,
    expected: null,
    received: "1",
    message: "m",
    path: [{ key: "z" }],
  },
]

describe("valibot", () => {
  const e = normalizeValibotIssues(issues, { diagnostics: "full" })
  it("maps each issue to a problem code and its path; no echoed input or requirement", () => {
    expect(e.identity.code).toBe("VALIDATION.INVALID_INPUT")
    expect(e.public.fields).toEqual([
      { path: ["age"], code: "min_value" },
      { path: ["name"], code: "string" },
      { path: ["contact", 0], code: "email" },
      { path: ["z"], code: "invalid" },
    ])
    const pub = JSON.stringify(e.public)
    expect(pub).not.toMatch(/bob@|Expected|received/)
    expect(JSON.stringify(e.diagnostics)).toContain("Invalid value: Expected >=13")
  })
  it("shows the problem text in every supported language, with fallback", () => {
    const resolver = createMessageResolver({
      messages: mergeCatalogs(
        valibotMessages,
        fromLocaleMaps({
          fr: { "validation.min_value": "Saisissez une valeur plus grande." },
          de: { "validation.min_value": "Geben Sie einen größeren Wert ein." },
        }),
      ),
      defaultLocale: "en",
    })
    const text = (al: string) => fieldMessageMap(resolver.resolve(e, { acceptLanguage: al }).fields)
    expect(text("en-GB")["age"]).toBe("Enter a larger value.")
    expect(text("fr-CA,fr;q=0.9")["age"]).toBe("Saisissez une valeur plus grande.")
    expect(text("de")["age"]).toBe("Geben Sie einen größeren Wert ein.")
    expect(text("ja")["age"]).toBe("Enter a larger value.")
    expect(text("fr")["name"]).toBe("Enter text.")
    expect(text("en")["z"]).toBe("Check this value and try again.")
    expect(text("en")["contact.0"]).toContain("email")
  })
  it("also works in a client that only has the serialized public error", () => {
    const client = toClientError(e)
    expect(client.fields?.[0]).toEqual({
      path: ["age"],
      code: "min_value",
      messageId: "validation.min_value",
    })
    expect(client.troubleshooting?.action).toBe("fix-input")
  })
  it("only claims issues with Valibot's exact shape", () => {
    const n = createNormalizer({ parsers: [createValibotParser()] })
    for (const bad of [
      { issues: [{ message: "x" }] },
      { issues: [{ kind: "nope", type: "string", message: "m" }] },
      { issues: [{ kind: "schema", type: "Bad Type", message: "m" }] },
      { issues: [{ kind: "schema", type: "string" }] },
      { issues: [] },
      { issues: [null] },
    ]) {
      expect(n.normalize(bad).category).toBe("unknown")
    }
  })
  it("bounds issues and records truncation", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      kind: "schema",
      type: "string",
      message: "m",
      path: [{ key: i }],
    }))
    const r = normalizeValibotIssues(many)
    expect(r.public.fields?.length).toBe(50)
    expect(r.truncated).toContainEqual({ kind: "validation-issues", omitted: 30 })
  })
})
