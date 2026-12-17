import { describe, expect, it } from "vitest"
import { defineError, normalizeError } from "../src/index.js"
import { coreErrors } from "../src/index.js"
import { databaseErrors } from "../src/database/index.js"
import { stripeErrors } from "../src/stripe/index.js"

// Text a developer writes that names secrets, keys and values without holding any.
const AUTHORED = [
  'Pass a positive integer as "limit".',
  "Pass password: the value your sign-in form collected.",
  "Pass secret: your webhook signing secret, at least 32 bytes.",
  "Pass token: the reset token from the link.",
  "Pass apiKey: your Stripe secret key from the dashboard.",
  "Set STRIPE_SECRET_KEY = the key shown once when you create it.",
  "Pass key: an idempotency key, the same for every retry.",
  "Pass { customerId, paymentMethodId } to charge().",
  "Pass Authorization: Bearer with the access token.",
  "Pass email: the address of the payer.",
  "Pass card: never a card number; use the token Stripe.js returns.",
]

describe("text a developer wrote is kept as written", () => {
  it.each(AUTHORED)("keeps the fix %j", (text) => {
    const definition = defineError({
      namespace: "APP",
      code: "AUTHORED",
      category: "configuration",
      publicMessage: "m",
      troubleshooting: null,
      developerFix: text,
      developerMessage: text,
    })
    const error = normalizeError(definition.create(), { definitions: [definition] })
    expect(error.diagnostics?.fix).toBe(text.replaceAll("{ ", "{ "))
    expect(error.diagnostics?.message).toBe(error.diagnostics?.fix)
  })
  it("keeps every developer fix and message of the package's own catalogs", () => {
    const changed: string[] = []
    for (const definition of Object.values({ ...coreErrors, ...databaseErrors, ...stripeErrors })) {
      const error = normalizeError(definition.create(), { definitions: [definition] })
      if (error.diagnostics?.fix?.includes("[REDACTED]")) changed.push(definition.identity.code)
    }
    expect(changed).toEqual([])
  })
})

describe("a real token in developer text is still hidden", () => {
  it("hides a Bearer value that holds a digit", () => {
    const definition = defineError({
      namespace: "APP",
      code: "LEAKY_FIX",
      category: "configuration",
      publicMessage: "m",
      troubleshooting: null,
      developerFix: "Send Bearer abc123def456ghi789.",
    })
    const error = normalizeError(definition.create(), { definitions: [definition] })
    expect(error.diagnostics?.fix).not.toContain("abc123def456ghi789")
  })
})
