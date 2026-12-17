import { describe, expect, it } from "vitest"
import { normalizeError, serializeError } from "../src/index.js"
import { DEFAULT_REDACTION, shouldRedactValue } from "../src/redaction/index.js"

/** Whether the baseline hides a value stored under `key`. */
const hides = (key: string): boolean =>
  shouldRedactValue(DEFAULT_REDACTION, ["details", key], "v", () => undefined)

// Names that carry a secret or personal data. Every one is hidden.
const HIDDEN = [
  "password",
  "passwd",
  "passphrase",
  "userPassword",
  "newPassword",
  "secret",
  "clientSecret",
  "client_secret",
  "appSecret",
  "apiKey",
  "api_key",
  "x-api-key",
  "accessKey",
  "secretAccessKey",
  "privateKey",
  "private_key",
  "token",
  "accessToken",
  "refreshToken",
  "idToken",
  "authToken",
  "csrfToken",
  "bearerToken",
  "sessionToken",
  "sessionId",
  "session_id",
  "session",
  "authorization",
  "Authorization",
  "cookie",
  "setCookie",
  "credential",
  "credentials",
  "cardNumber",
  "creditCard",
  "cvv",
  "cvc",
  "pin",
  "ssn",
  "otp",
  "jwt",
  "email",
  "emailAddress",
  "userEmail",
  "phone",
  "phoneNumber",
  "mobile",
  "address",
  "ipAddress",
  "clientIp",
  "birthDate",
  "dateOfBirth",
  "firstName",
  "lastName",
  "fullName",
  "surname",
  "latitude",
  "longitude",
  "iban",
  "accountNumber",
  "routingNumber",
  "connectionString",
  "databaseUrl",
  "signingKey",
  "encryptionKey",
  "passportNumber",
  "passport",
  "signature",
  "nationalId",
  "taxId",
  "driverLicense",
  "postalCode",
  "zipCode",
  "auth",
  "dsn",
  "pwd",
]
// Plausible names that carry neither. Every one stays readable, so a log keeps what it needs to be useful.
const VISIBLE = [
  "tokenCount",
  "tokenType",
  "tokenLimit",
  "tokenExpiry",
  "tokenizer",
  "design",
  "assign",
  "hash",
  "salt",
  "apiVersion",
  "clientId",
  "cacheKey",
  "primaryKey",
  "foreignKey",
  "keyId",
  "state",
  "age",
  "location",
  "company",
  "userAgent",
  "secretary",
  "name",
  "id",
  "userId",
  "requestId",
  "status",
  "code",
  "count",
  "type",
  "url",
  "path",
  "method",
  "timestamp",
  "duration",
  "retryCount",
  "sortKey",
  "partitionKey",
  "idempotencyKey",
  "publicKey",
  "keyName",
  "passenger",
  "compass",
  "bypass",
  "author",
  "authority",
  "authenticated",
  "oauthProvider",
  "hotKey",
  "keyboard",
  "monkey",
  "turkey",
  "sessionCount",
  "sessionDuration",
  "isMobile",
  "pinned",
  "pinCount",
  "ipc",
  "tripId",
  "mobileApp",
  "phoneModel",
  "emailVerified",
]

describe("key names are matched by their words", () => {
  it.each(HIDDEN)("hides %s", (key) => {
    expect(hides(key)).toBe(true)
  })
  it.each(VISIBLE)("keeps %s readable", (key) => {
    expect(hides(key)).toBe(false)
  })
  it("states the readable share of the plausible names", () => {
    const shown = VISIBLE.filter((key) => !hides(key)).length
    expect(shown / VISIBLE.length).toBe(1)
    expect(HIDDEN.filter(hides).length / HIDDEN.length).toBe(1)
  })
  it("applies the same rule to details of a built error", () => {
    const thrown = Object.assign(new Error("x"), { tokenCount: 7, accessToken: "abcDEF123456" })
    const text = JSON.stringify(
      serializeError(normalizeError(thrown, { diagnostics: "full" }), { diagnostics: true }),
    )
    expect(text).not.toContain("abcDEF123456")
  })
})
