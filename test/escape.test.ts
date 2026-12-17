import { describe, expect, it } from "vitest"
import { createMessageResolver, defineError, fail, verifyCatalog } from "../src/index.js"
import { fillPlaceholders, placeholderNames } from "../src/fill/index.js"

describe("brace escapes in message text", () => {
  it("writes {{ and }} as literal braces", () => {
    expect(fillPlaceholders("a {{b}} c")).toBe("a {b} c")
    expect(fillPlaceholders("{{name}} is {name}", { name: "x" })).toBe("{name} is x")
    expect(fillPlaceholders("{{{name}}}", { name: "x" })).toBe("{x}")
  })

  it("leaves a lone brace as it is", () => {
    expect(fillPlaceholders("a { b } c {1} {")).toBe("a { b } c {1} {")
  })

  it("never reads an escape inside a filled value", () => {
    expect(fillPlaceholders("v={name}", { name: "{{x}} {y}" })).toBe("v={{x}} {y}")
  })

  it("lists only real placeholders", () => {
    expect(placeholderNames("{{a}} {b} {$c} {{{d}}}")).toEqual(["b", "c", "d"])
  })

  const Echo = defineError({
    namespace: "ESC",
    code: "ECHO",
    category: "validation",
    publicMessage: "Cannot read {{{value}}}: {{braces}} stay.",
    troubleshooting: null,
    parameters: { value: { type: "text", reason: "test" } },
  })

  it("applies to definition text, with the value filled once", () => {
    const [, error] = fail(Echo, { parameters: { value: "{other}" } })
    expect(error.public.message).toBe("Cannot read {{other}}: {braces} stay.")
  })

  it("applies to translated text and to the drift check", () => {
    const catalog = { "esc.echo": { en: "Say {{value}} and {value}" } }
    const resolver = createMessageResolver({
      messages: catalog,
      defaultLocale: "en",
      definitions: [Echo],
    })
    expect(resolver.text("esc.echo", { values: { value: "v" } })?.text).toBe("Say {value} and v")
    const result = verifyCatalog({
      definitions: [Echo],
      messages: catalog,
      defaultLocale: "en",
      locales: ["en"],
    })
    expect(result).toEqual({ ok: true, problems: [] })
  })
})
